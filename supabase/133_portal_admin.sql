-- Portal admin: a login that does the SFE Team's work on list requests (progress / complete / reject, follow, export)
-- and nothing else. is_admin() stays false for it, so the Hub, its tables and its functions stay closed.
-- Checked in a rolled-back transaction 2026-12-26: rep, manager actions, planner, roles and tables stay closed to it.
-- Run after 107-132. If 107-115 are run again, run this again.

alter table user_roles drop constraint if exists user_roles_role_check;
alter table user_roles add constraint user_roles_role_check check (role in ('admin', 'dm', 'rep', 'portal_admin'));

create or replace function is_portal_admin() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from user_roles where user_id = auth.uid() and role in ('admin', 'portal_admin'))
$$;
revoke all on function is_portal_admin() from public, anon;
grant execute on function is_portal_admin() to authenticated;

-- The functions behind the SFE Team screen ask is_portal_admin() instead of is_admin(). Nothing else in them changes.
do $$
declare f text; d text;
begin
  foreach f in array array['portal_me', 'portal_requests_list', 'portal_status_history', 'portal_sfe_decide', 'portal_export_rows', 'portal_actor_name'] loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f;
    if d !~ '\mis_admin\(\)' and d !~ '\mis_portal_admin\(\)' then raise exception '% has no admin check', f; end if;
    d := regexp_replace(d, '\mis_admin\(\)', 'is_portal_admin()', 'g');
    if f = 'portal_me' and d !~ '''hub''' then
      -- the screen shows the Hub button only to a real admin
      d := replace(d, 'jsonb_build_object(''role'',''admin'',''name'',''SFE Team'')', 'jsonb_build_object(''role'',''admin'',''name'',''SFE Team'',''hub'',is_admin())');
      if d !~ '''hub''' then raise exception 'portal_me changed: add hub by hand'; end if;
    end if;
    execute d;
  end loop;
end $$;

-- The account: username Admin, first PIN 1234 (change it from the key button in the portal).
do $$
declare v_id uuid := gen_random_uuid(); v_email text := 'admin@portal.cira.app';
begin
  if exists (select 1 from auth.users where email = v_email) then return; end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt('cira-1234', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '');
  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', false), 'email', v_id::text, now(), now(), now());
  insert into user_roles (user_id, role) values (v_id, 'portal_admin');
end $$;
