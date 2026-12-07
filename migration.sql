-- United Studios moderation migration. Run once in Supabase > SQL Editor.
-- IP data: only an HMAC-SHA256 hash (keyed by a secret held in the Edge Function) of each user's
-- most recent IP is stored in user_ips. Raw IPs are never stored. No client can read these tables.

-- 1. Admin roles (existing admins become plain 'admin')
alter table public.admins add column if not exists role text not null default 'admin' check (role in ('admin','super_admin'));
alter table public.admins add column if not exists granted_by uuid;
alter table public.admins add column if not exists granted_at timestamptz not null default now();
create unique index if not exists admins_user_id_uidx on public.admins(user_id);

-- 2. Tables
create table if not exists public.bans(
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
  user_id uuid not null,
  display_name text,
  ban_type text not null check (ban_type in ('temporary','permanent')),
  reason text not null check (length(reason) between 3 and 1000),
  issued_at timestamptz not null default now(),
  expires_at timestamptz,
  issued_by uuid,
  issued_by_name text,
  revoked_at timestamptz, revoked_by uuid, revoke_reason text,
  ip_hash text,                       -- set only on IP-restricted bans
  parent_id uuid references public.bans(id),  -- set on accounts caught by an IP restriction
  check ((ban_type='temporary' and expires_at is not null) or (ban_type='permanent' and expires_at is null))
);
create index if not exists bans_user_idx on public.bans(user_id);
create index if not exists bans_ip_idx on public.bans(ip_hash) where ip_hash is not null;

create table if not exists public.mod_log(
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid, actor_name text, action text not null,
  target_id uuid, target_name text, ban_id uuid, details jsonb
);
create table if not exists public.user_ips(
  user_id uuid primary key, ip_hash text not null, last_seen timestamptz not null default now()
);

create or replace function public.mod_log_readonly() returns trigger language plpgsql as $$
begin raise exception 'mod_log is append-only'; end $$;
drop trigger if exists mod_log_ro on public.mod_log;
create trigger mod_log_ro before update or delete on public.mod_log for each row execute function public.mod_log_readonly();

alter table public.bans enable row level security;
alter table public.mod_log enable row level security;
alter table public.user_ips enable row level security;
revoke all on public.bans, public.mod_log, public.user_ips from anon, authenticated;
grant select on public.bans, public.mod_log to authenticated;
drop policy if exists "admins read bans" on public.bans;
create policy "admins read bans" on public.bans for select to authenticated using (public.is_admin());
drop policy if exists "admins read log" on public.mod_log;
create policy "admins read log" on public.mod_log for select to authenticated using (public.is_admin());
-- user_ips: RLS on, no policies = unreadable by clients. Only ip_gate() (service role) touches it.

-- 3. Helpers
create or replace function public.is_banned() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bans where user_id=(select auth.uid()) and revoked_at is null and (expires_at is null or expires_at>now())) $$;

-- A banned account loses admin powers too.
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.admins where user_id=(select auth.uid())) and not public.is_banned() $$;

create or replace function public.is_super_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.admins where user_id=(select auth.uid()) and role='super_admin') and not public.is_banned() $$;

create or replace function public.active_ban_json(p uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(x) from (select ref,ban_type,reason,issued_at,expires_at from public.bans
   where user_id=p and revoked_at is null and (expires_at is null or expires_at>now()) order by issued_at desc limit 1) x $$;

create or replace function public.my_ban() returns jsonb language sql stable security definer set search_path='' as $$
  select public.active_ban_json((select auth.uid())) $$;

-- 4. Moderation RPCs (the only way to write bans / roles)
create or replace function public.issue_ban(p_user uuid,p_type text,p_reason text,p_expires timestamptz default null,p_ip boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=(select auth.uid()); v_an text; v_tn text; v_ip text; b public.bans;
begin
  if not public.is_admin() then raise exception 'Not authorised' using errcode='42501'; end if;
  if p_user=v_actor then raise exception 'You cannot ban yourself'; end if;
  if exists(select 1 from public.admins where user_id=p_user) then raise exception 'Remove admin rights from this user before banning them'; end if;
  select coalesce(name,email,id::text) into v_tn from public.profiles where id=p_user;
  if not found then raise exception 'User not found'; end if;
  p_reason:=btrim(coalesce(p_reason,''));
  if length(p_reason) not between 3 and 1000 then raise exception 'Reason must be 3 to 1000 characters'; end if;
  if p_type='temporary' then
    if p_expires is null or p_expires<=now()+interval '1 minute' then raise exception 'Expiry must be in the future'; end if;
  elsif p_type='permanent' then p_expires:=null;
  else raise exception 'Invalid ban type'; end if;
  if p_ip then
    select ip_hash into v_ip from public.user_ips where user_id=p_user;
    if v_ip is null then raise exception 'No IP on record for this user yet (they must open the launcher once with check-access deployed)'; end if;
  end if;
  select coalesce(name,email) into v_an from public.profiles where id=v_actor;
  update public.bans set revoked_at=now(),revoked_by=v_actor,revoke_reason='Replaced by a new ban'
    where user_id=p_user and revoked_at is null and (expires_at is null or expires_at>now());
  insert into public.bans(user_id,display_name,ban_type,reason,expires_at,issued_by,issued_by_name,ip_hash)
    values(p_user,v_tn,p_type,p_reason,p_expires,v_actor,v_an,v_ip) returning * into b;
  insert into public.mod_log(actor_id,actor_name,action,target_id,target_name,ban_id,details)
    values(v_actor,v_an,'ban',p_user,v_tn,b.id,jsonb_build_object('type',p_type,'reason',p_reason,'expires_at',p_expires,'ip_restricted',p_ip,'ref',b.ref));
  return jsonb_build_object('id',b.id,'ref',b.ref);
end $$;

create or replace function public.revoke_ban(p_ban uuid,p_reason text default null) returns void
language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=(select auth.uid()); v_an text; b public.bans; root uuid;
begin
  if not public.is_admin() then raise exception 'Not authorised' using errcode='42501'; end if;
  select * into b from public.bans where id=p_ban;
  if not found then raise exception 'Ban not found'; end if;
  root:=coalesce(b.parent_id,b.id);   -- lifting an IP-derived ban lifts the IP restriction itself
  select coalesce(name,email) into v_an from public.profiles where id=v_actor;
  update public.bans set revoked_at=now(),revoked_by=v_actor,revoke_reason=nullif(btrim(coalesce(p_reason,'')),'')
    where (id=root or parent_id=root) and revoked_at is null;
  insert into public.mod_log(actor_id,actor_name,action,target_id,target_name,ban_id,details)
    values(v_actor,v_an,'unban',b.user_id,b.display_name,root,jsonb_build_object('reason',p_reason));
end $$;

create or replace function public.set_admin_role(p_user uuid,p_role text) returns void
language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=(select auth.uid()); v_an text; v_tn text;
begin
  if not public.is_super_admin() then raise exception 'Only super admins can manage admins' using errcode='42501'; end if;
  if p_role not in ('admin','super_admin','none') then raise exception 'Invalid role'; end if;
  perform 1 from public.admins where role='super_admin' for update;
  select coalesce(name,email) into v_tn from public.profiles where id=p_user;
  if not found then raise exception 'User not found'; end if;
  if p_role<>'super_admin' and exists(select 1 from public.admins where user_id=p_user and role='super_admin')
     and (select count(*) from public.admins where role='super_admin')<=1 then
    raise exception 'You cannot remove the last super admin'; end if;
  if p_role<>'none' and exists(select 1 from public.bans where user_id=p_user and revoked_at is null and (expires_at is null or expires_at>now())) then
    raise exception 'Unban this user before making them an admin'; end if;
  if p_role='none' then delete from public.admins where user_id=p_user;
  else insert into public.admins(user_id,role,granted_by,granted_at) values(p_user,p_role,v_actor,now())
       on conflict (user_id) do update set role=excluded.role,granted_by=excluded.granted_by,granted_at=now(); end if;
  select coalesce(name,email) into v_an from public.profiles where id=v_actor;
  insert into public.mod_log(actor_id,actor_name,action,target_id,target_name,details)
    values(v_actor,v_an,'role_change',p_user,v_tn,jsonb_build_object('role',p_role));
end $$;

create or replace function public.list_admins()
returns table(a_user_id uuid,a_email text,a_name text,a_role text,a_granted_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Not authorised' using errcode='42501'; end if;
  return query select a.user_id,p.email,p.name,a.role,a.granted_at from public.admins a left join public.profiles p on p.id=a.user_id order by a.granted_at;
end $$;

create or replace function public.search_users(p_query text default '',p_limit int default 25)
returns table(u_id uuid,u_name text,u_email text,u_provider text,u_joined timestamptz,u_role text,u_ban_id uuid,u_ban_type text,u_ban_expires timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Not authorised' using errcode='42501'; end if;
  return query select p.id,p.name,p.email,p.provider,p.joined,a.role,b.id,b.ban_type,b.expires_at
    from public.profiles p left join public.admins a on a.user_id=p.id
    left join lateral (select x.id,x.ban_type,x.expires_at from public.bans x where x.user_id=p.id and x.revoked_at is null
      and (x.expires_at is null or x.expires_at>now()) order by x.issued_at desc limit 1) b on true
    where coalesce(btrim(p_query),'')='' or p.id::text=btrim(p_query)
      or strpos(lower(coalesce(p.email,'')),lower(btrim(p_query)))>0 or strpos(lower(coalesce(p.name,'')),lower(btrim(p_query)))>0
    order by p.joined desc nulls last limit least(greatest(p_limit,1),100);
end $$;

-- Called only by the check-access Edge Function (service role). Records the hashed IP and applies IP restrictions.
create or replace function public.ip_gate(p_user uuid,p_ip_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare pb public.bans;
begin
  insert into public.user_ips(user_id,ip_hash,last_seen) values(p_user,p_ip_hash,now())
    on conflict (user_id) do update set ip_hash=excluded.ip_hash,last_seen=now();
  if public.active_ban_json(p_user) is null and not exists(select 1 from public.admins where user_id=p_user) then
    select * into pb from public.bans where ip_hash=p_ip_hash and parent_id is null and revoked_at is null
      and (expires_at is null or expires_at>now()) order by issued_at desc limit 1;
    if found then
      insert into public.bans(user_id,display_name,ban_type,reason,expires_at,issued_by,issued_by_name,parent_id)
        select p_user,coalesce(name,email),pb.ban_type,pb.reason||' (IP restriction, ref '||pb.ref||')',pb.expires_at,pb.issued_by,pb.issued_by_name,pb.id
        from public.profiles where id=p_user;
      insert into public.mod_log(actor_id,actor_name,action,target_id,ban_id,details)
        values(pb.issued_by,pb.issued_by_name,'ip_ban_applied',p_user,pb.id,jsonb_build_object('ref',pb.ref));
    end if;
  end if;
  return public.active_ban_json(p_user);
end $$;

create or replace function public.purge_stale_ips() returns void language sql security definer set search_path='' as $$
  delete from public.user_ips where last_seen<now()-interval '30 days' $$;

-- 5. Function permissions
revoke execute on function public.active_ban_json(uuid), public.ip_gate(uuid,text), public.purge_stale_ips() from public,anon,authenticated;
grant execute on function public.ip_gate(uuid,text), public.purge_stale_ips() to service_role;
revoke execute on function public.is_banned(),public.is_super_admin(),public.my_ban(),public.issue_ban(uuid,text,text,timestamptz,boolean),
  public.revoke_ban(uuid,text),public.set_admin_role(uuid,text),public.list_admins(),public.search_users(text,int) from public,anon;
grant execute on function public.is_banned(),public.is_super_admin(),public.my_ban(),public.issue_ban(uuid,text,text,timestamptz,boolean),
  public.revoke_ban(uuid,text),public.set_admin_role(uuid,text),public.list_admins(),public.search_users(text,int) to authenticated;

-- 6. Gate existing data behind "not banned" (the real enforcement; the ban screen is only the UI)
drop policy if exists "read" on public.apps;
create policy "read" on public.apps for select to authenticated using (not public.is_banned());
drop policy if exists "read" on public.banner;
create policy "read" on public.banner for select to authenticated using (not public.is_banned());

drop policy if exists "Users can remove their own hidden apps" on public.hidden_apps;
drop policy if exists "Users can update their own hidden apps" on public.hidden_apps;
drop policy if exists "Users can add their own hidden apps" on public.hidden_apps;
drop policy if exists "Users can read their own hidden apps" on public.hidden_apps;
drop policy if exists "own hidden apps" on public.hidden_apps;
create policy "own hidden apps" on public.hidden_apps for all to authenticated
  using ((select auth.uid())=user_id and not public.is_banned()) with check ((select auth.uid())=user_id and not public.is_banned());

drop policy if exists "own or admin" on public.profiles;
create policy "own or admin" on public.profiles for select to authenticated
  using (not public.is_banned() and (id=(select auth.uid()) or public.is_admin()));

drop policy if exists "download builds" on storage.objects;
create policy "download builds" on storage.objects for select to authenticated
  using (bucket_id='builds' and not public.is_banned());
-- "admin files" (storage) and the admin write policies already use is_admin(), which now excludes banned users.
