-- Sign in to the app once first. Then put your email below and Run.
insert into public.admins (user_id)
select id from auth.users where email = 'YOUR-EMAIL'
on conflict do nothing;

-- This should show your email. If it shows nothing, the email did not match.
select u.email from public.admins a join auth.users u on u.id = a.user_id;
