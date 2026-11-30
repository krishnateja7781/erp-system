\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.check(cond boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAIL: %', label; end if;
  raise notice 'ok  %', label;
end $$;

-- Data protection (06_privacy.sql): consent evidence, privacy requests, erasure, retention purge.
-- Uses its own users so it does not depend on, or disturb, the other test files.
insert into auth.users (id, email) values
  ('6a000000-0000-0000-0000-000000000001', 'priv.student@x.edu'),
  ('6a000000-0000-0000-0000-000000000002', 'priv.admin@x.edu');
insert into profiles (id, role, full_name, email, id_code, phone) values
  ('6a000000-0000-0000-0000-000000000001', 'student', 'Priya Private', 'priv.student@x.edu', 'PRV26CS00001', '9999999999'),
  ('6a000000-0000-0000-0000-000000000002', 'super_admin', 'Privacy Officer', 'priv.admin@x.edu', 'ADM26SA09999', null);
insert into students (id, profile_id, college_id, program, branch, section, current_semester, address, parent_name, parent_phone, blood_group) values
  ('6b000000-0000-0000-0000-000000000001', '6a000000-0000-0000-0000-000000000001', 'PRV26CS00001', 'B.Tech', 'CSE', 'A', 1, '12 Some Street', 'Parent Name', '8888888888', 'O+');
insert into resumes (student_id, data) values ('6b000000-0000-0000-0000-000000000001', '{"name": "Priya"}');
insert into notifications (user_id, title, message) values ('6a000000-0000-0000-0000-000000000001', 'Hello', 'msg');

-- ---------- consent records ----------
insert into consents (user_id, notice_version, granted, method) values ('6a000000-0000-0000-0000-000000000001', '2026-11-26', true, 'signup');
select pg_temp.check((select count(*) = 1 from consents where user_id = '6a000000-0000-0000-0000-000000000001'), 'consent evidence stored');
do $$ begin
  insert into consents (user_id, notice_version, granted, method) values ('6a000000-0000-0000-0000-000000000001', '2026-11-26', true, 'guardian');
  raise exception 'FAIL: guardian consent without guardian details was accepted';
exception when check_violation then raise notice 'ok  guardian consent requires name, relation, contact and recorder';
end $$;
insert into consents (user_id, notice_version, granted, method, guardian_name, guardian_relation, guardian_contact, verification_note, recorded_by)
values ('6a000000-0000-0000-0000-000000000001', '2026-11-26', true, 'guardian', 'G Name', 'Mother', '7777777777', 'Signed form at desk', '6a000000-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) = 1 from consents where method = 'guardian'), 'complete guardian consent stored');

-- ---------- privacy requests ----------
insert into data_requests (user_id, request_type, details) values ('6a000000-0000-0000-0000-000000000001', 'correction', 'Phone number is wrong');
select pg_temp.check((select due_at between now() + interval '29 days' and now() + interval '31 days' from data_requests where request_type = 'correction'), 'request due in 30 days (legal limit 90)');
do $$ begin
  insert into data_requests (user_id, request_type) values ('6a000000-0000-0000-0000-000000000001', 'correction');
  raise exception 'FAIL: duplicate open request accepted';
exception when unique_violation then raise notice 'ok  one open request per type (repeat clicks do not pile up)';
end $$;
do $$ begin
  update data_requests set status = 'Completed' where request_type = 'correction';
  raise exception 'FAIL: request closed without a reply';
exception when check_violation then raise notice 'ok  a request cannot be closed without a reply';
end $$;
update data_requests set status = 'Completed', response = 'Corrected.' where request_type = 'correction';
select pg_temp.check((select resolved_at is not null and updated_at >= created_at from data_requests where request_type = 'correction'), 'resolved_at stamped on completion');
insert into data_requests (user_id, request_type, details) values ('6a000000-0000-0000-0000-000000000001', 'correction', 'Another fix');
select pg_temp.check((select count(*) = 2 from data_requests where request_type = 'correction'), 'a new request allowed once the old one is closed');

-- ---------- erasure ----------
do $$ begin
  perform erase_personal_data('6a000000-0000-0000-0000-000000000001', current_date - 1, null);
  raise exception 'FAIL: retention date in the past accepted';
exception when raise_exception then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  retention date must be today or later';
end $$;
do $$ begin
  perform erase_personal_data('6a000000-0000-0000-0000-000000000002', current_date + 1, null);
  raise exception 'FAIL: super admin erased';
exception when raise_exception then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  super admin accounts cannot be erased from the desk';
end $$;

select pg_temp.check((erase_personal_data('6a000000-0000-0000-0000-000000000001', current_date + 30, '6a000000-0000-0000-0000-000000000002')->>'success')::boolean, 'erase_personal_data succeeds');
select pg_temp.check((select phone is null and profile_picture_url is null and not notification_enabled and erased_at is not null and retain_until = current_date + 30
                      from profiles where id = '6a000000-0000-0000-0000-000000000001'), 'contact details scrubbed, retention date set');
select pg_temp.check((select address is null and parent_name is null and parent_phone is null and blood_group is null and status = 'Inactive'
                      from students where id = '6b000000-0000-0000-0000-000000000001'), 'student personal fields scrubbed, status Inactive');
select pg_temp.check((select full_name = 'Priya Private' and email = 'priv.student@x.edu' from profiles where id = '6a000000-0000-0000-0000-000000000001'), 'name, email and IDs kept for legally required records');
select pg_temp.check(not exists (select 1 from resumes where student_id = '6b000000-0000-0000-0000-000000000001'), 'resume deleted');
select pg_temp.check(not exists (select 1 from notifications where user_id = '6a000000-0000-0000-0000-000000000001'), 'notifications deleted');
select pg_temp.check(exists (select 1 from students where id = '6b000000-0000-0000-0000-000000000001'), 'student record kept until the retention date');
select pg_temp.check(exists (select 1 from access_log where action = 'personal_data.erased' and target_id = '6a000000-0000-0000-0000-000000000001'), 'erasure written to the access log');

-- ---------- retention purge ----------
select pg_temp.check(purge_expired_personal_data() = 0, 'nothing purged before the retention date');
update profiles set retain_until = current_date - 1 where id = '6a000000-0000-0000-0000-000000000001';
select pg_temp.check(purge_expired_personal_data() = 1, 'purged once the retention date has passed');
select pg_temp.check(not exists (select 1 from auth.users where id = '6a000000-0000-0000-0000-000000000001')
                     and not exists (select 1 from profiles where id = '6a000000-0000-0000-0000-000000000001')
                     and not exists (select 1 from students where id = '6b000000-0000-0000-0000-000000000001'), 'login, profile and records deleted');
select pg_temp.check(exists (select 1 from access_log where action = 'personal_data.purged' and target_id = '6a000000-0000-0000-0000-000000000001'), 'purge written to the access log');
select pg_temp.check((select count(*) >= 2 from consents where user_id = '6a000000-0000-0000-0000-000000000001')
                     and (select count(*) = 2 from data_requests where user_id = '6a000000-0000-0000-0000-000000000001'), 'consent and request history kept as evidence');

-- ---------- daily maintenance (log retention + purge hook) ----------
insert into login_events (user_id, role, created_at) values ('6a000000-0000-0000-0000-000000000002', 'super_admin', now() - interval '200 days');
insert into access_log (action, created_at) values ('old.entry', now() - interval '800 days'), ('recent.entry', now() - interval '400 days');
select run_daily_maintenance();
select pg_temp.check(exists (select 1 from login_events where user_id = '6a000000-0000-0000-0000-000000000002'), 'sign-in logs kept for at least a year (200-day-old row kept)');
select pg_temp.check(not exists (select 1 from access_log where action = 'old.entry') and exists (select 1 from access_log where action = 'recent.entry'), 'access log kept 2 years, older rows removed');

-- ---------- forced password change ----------
select pg_temp.check(require_password_change('6a000000-0000-0000-0000-000000000002') >= 1, 'require_password_change flags accounts');
select pg_temp.check(coalesce((select raw_app_meta_data->>'must_change_password' from auth.users where id = '6a000000-0000-0000-0000-000000000002'), 'false') <> 'true', 'the officer who ran it is not flagged');
select pg_temp.check((select bool_and(raw_app_meta_data->>'must_change_password' = 'true') from auth.users u
                      where u.id <> '6a000000-0000-0000-0000-000000000002' and exists (select 1 from profiles p where p.id = u.id)), 'every other account is flagged');
select pg_temp.check((select raw_app_meta_data ? 'role' from auth.users where id = '00000000-0000-0000-0000-000000000002'), 'existing claims (role) are kept');

-- ---------- browser access ----------
select pg_temp.check(not has_table_privilege('authenticated', 'public.consents', 'select')
                     and not has_table_privilege('authenticated', 'public.data_requests', 'select')
                     and not has_table_privilege('authenticated', 'public.access_log', 'select')
                     and not has_table_privilege('anon', 'public.access_log', 'select'), 'privacy tables unreadable from the browser');
select pg_temp.check(not has_function_privilege('authenticated', 'public.erase_personal_data(uuid, date, uuid)', 'execute')
                     and not has_function_privilege('authenticated', 'public.purge_expired_personal_data()', 'execute'), 'erasure functions not callable from the browser');
select pg_temp.check(not has_function_privilege('authenticated', 'public.require_password_change(uuid)', 'execute'), 'forced password change not callable from the browser');
