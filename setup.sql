-- Paste into Supabase > SQL Editor and press Run. Safe to run again.
create table if not exists public.admins (user_id uuid primary key references auth.users on delete cascade);
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.admins where user_id = (select auth.uid())) $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text, name text, provider text, joined timestamptz default now()
);
create table if not exists public.apps (
  id uuid primary key default gen_random_uuid(),
  name text not null, description text not null default '',
  image_url text, file_path text, link text,
  created timestamptz default now()
);
create table if not exists public.banner (
  id int primary key default 1 check (id = 1),
  title text not null, subtitle text not null default '', image_url text
);
insert into public.banner (id, title, subtitle) values (1, 'Project London', 'Step into a reimagined city.') on conflict do nothing;

create or replace function public.add_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$ begin
  insert into public.profiles (id, email, name, provider)
  values (new.id, new.email, new.raw_user_meta_data->>'full_name', new.raw_app_meta_data->>'provider')
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists add_profile on auth.users;
create trigger add_profile after insert on auth.users for each row execute function public.add_profile();
insert into public.profiles (id, email, name, provider, joined)
select id, email, raw_user_meta_data->>'full_name', raw_app_meta_data->>'provider', created_at from auth.users
on conflict (id) do nothing;

alter table public.profiles enable row level security;
alter table public.apps enable row level security;
alter table public.banner enable row level security;
revoke all on public.admins, public.profiles, public.apps, public.banner from anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.apps to authenticated;
grant select, update on public.banner to authenticated;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "own or admin" on public.profiles;
create policy "own or admin" on public.profiles for select to authenticated using (id = (select auth.uid()) or public.is_admin());
drop policy if exists "read" on public.apps;
create policy "read" on public.apps for select to authenticated using (true);
drop policy if exists "admin write" on public.apps;
create policy "admin write" on public.apps for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "read" on public.banner;
create policy "read" on public.banner for select to authenticated using (true);
drop policy if exists "admin write" on public.banner;
create policy "admin write" on public.banner for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- File storage: signed-in users can download builds; only admins can change anything.
insert into storage.buckets (id, name, public) values ('builds', 'builds', false), ('images', 'images', true) on conflict do nothing;
drop policy if exists "download builds" on storage.objects;
create policy "download builds" on storage.objects for select to authenticated using (bucket_id = 'builds');
drop policy if exists "admin files" on storage.objects;
create policy "admin files" on storage.objects for all to authenticated
using (bucket_id in ('builds','images') and public.is_admin())
with check (bucket_id in ('builds','images') and public.is_admin());

-- Fingerprint used to check downloaded games.
alter table public.apps add column if not exists sha256 text;
