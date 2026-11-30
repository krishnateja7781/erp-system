-- =============================================================================
-- EduERP — 06_privacy.sql
-- Data protection: India's Digital Personal Data Protection Act, 2023 and the
-- DPDP Rules, 2025. See docs/privacy/DPDP_COMPLIANCE.md for how each duty is met.
--
--   consents       — who agreed to which privacy-notice version, when and how
--                    (including a parent/guardian's consent for students under 18)
--   data_requests  — access / correction / erasure / consent withdrawal / grievance
--                    requests from users, with the response deadline
--   access_log     — who did what to whose personal data (kept ≥ 1 year)
--   erase_personal_data()          — erasure that keeps legally required records
--   purge_expired_personal_data()  — final deletion once the retention date passes
--
-- Run after 01–05. Idempotent: safe to run again.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Retention markers on every person (students, teachers, employees, admins)
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists erased_at    timestamptz;  -- personal data scrubbed, login blocked
alter table public.profiles add column if not exists retain_until date;         -- legally required records deleted after this date

create index if not exists profiles_retain_until_idx on public.profiles (retain_until) where erased_at is not null;

-- ---------------------------------------------------------------------------
-- Consent records (Act s.6; Rules: consent must be provable)
-- No foreign key on user_id: the record must outlive the account as evidence.
-- ---------------------------------------------------------------------------
create table if not exists public.consents (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null,
  notice_version     text not null check (length(notice_version) between 1 and 40),
  purpose            text not null default 'core_services' check (purpose in ('core_services')),
  granted            boolean not null,
  method             text not null check (method in ('signup', 'first_login', 'notice_update', 'guardian', 'withdrawal')),
  -- Verifiable consent of a parent / lawful guardian for a user under 18 (Act s.9).
  guardian_name      text check (guardian_name is null or length(guardian_name) <= 120),
  guardian_relation  text check (guardian_relation is null or length(guardian_relation) <= 40),
  guardian_contact   text check (guardian_contact is null or length(guardian_contact) <= 120),
  verification_note  text check (verification_note is null or length(verification_note) <= 500),
  recorded_by        uuid,             -- staff member who recorded a guardian's consent; null when self-given
  ip_address         text,
  created_at         timestamptz not null default now(),
  constraint guardian_fields_required check (
    method <> 'guardian' or (guardian_name is not null and guardian_relation is not null and guardian_contact is not null and recorded_by is not null)
  )
);
create index if not exists consents_user_idx on public.consents (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Data principal requests and grievances (Act s.11–13; Rules: reply ≤ 90 days)
-- ---------------------------------------------------------------------------
create table if not exists public.data_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null,       -- no FK: the request history outlives the account
  request_type  text not null check (request_type in ('access', 'correction', 'erasure', 'withdraw_consent', 'grievance')),
  details       text not null default '' check (length(details) <= 4000),
  status        text not null default 'Open' check (status in ('Open', 'In Progress', 'Completed', 'Rejected')),
  response      text check (response is null or length(response) <= 4000),
  -- Internal target is 30 days; the legal ceiling is 90.
  due_at        timestamptz not null default now() + interval '30 days',
  handled_by    uuid,
  resolved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint resolution_has_response check (status not in ('Completed', 'Rejected') or (response is not null and length(trim(response)) > 0))
);
create index if not exists data_requests_user_idx on public.data_requests (user_id, created_at desc);
create index if not exists data_requests_open_idx on public.data_requests (status, due_at) where status in ('Open', 'In Progress');

-- One open request of each type per user: repeated clicks never pile up duplicates.
create unique index if not exists data_requests_one_open_per_type
  on public.data_requests (user_id, request_type) where status in ('Open', 'In Progress');

drop trigger if exists data_requests_touch on public.data_requests;
create or replace function public.tg_data_requests_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if new.status in ('Completed', 'Rejected') and old.status not in ('Completed', 'Rejected') then
    new.resolved_at := now();
  end if;
  return new;
end;
$$;
create trigger data_requests_touch before update on public.data_requests
  for each row execute function public.tg_data_requests_touch();

-- ---------------------------------------------------------------------------
-- Access log (Rules: logs to detect and investigate unauthorised access; ≥ 1 year)
-- ---------------------------------------------------------------------------
create table if not exists public.access_log (
  id           bigint generated always as identity primary key,
  actor_id     uuid,
  actor_role   text,
  action       text not null check (length(action) between 1 and 80),
  target_type  text check (target_type is null or length(target_type) <= 40),
  target_id    text check (target_id is null or length(target_id) <= 80),
  details      jsonb,
  ip_address   text,
  created_at   timestamptz not null default now()
);
create index if not exists access_log_created_idx on public.access_log (created_at desc);
create index if not exists access_log_actor_idx   on public.access_log (actor_id, created_at desc);
create index if not exists access_log_target_idx  on public.access_log (target_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Privileges: these tables are server-only (service role). RLS on, no policies.
-- ---------------------------------------------------------------------------
alter table public.consents      enable row level security;
alter table public.data_requests enable row level security;
alter table public.access_log    enable row level security;
revoke all on public.consents, public.data_requests, public.access_log from anon, authenticated;
grant all on public.consents, public.data_requests, public.access_log to service_role;
grant all on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Erasure (Act s.8(7), s.12). Removes personal data that no law requires the
-- institution to keep, blocks the account, and marks the legally required
-- records (marks, attendance, fees, receipts, results) for deletion on
-- p_retain_until. Those records stay readable only by staff until then.
-- Kept until p_retain_until: name, college/staff ID, email, DOB, academic and
-- financial records, access logs (≥ 1 year by rule).
-- ---------------------------------------------------------------------------
create or replace function public.erase_personal_data(p_profile_id uuid, p_retain_until date, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile  public.profiles%rowtype;
  v_posts    integer;
  v_notifs   integer;
begin
  if p_retain_until is null or p_retain_until < current_date then
    raise exception 'Choose a retention date that is today or later';
  end if;
  select * into v_profile from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception 'Account not found';
  end if;
  if v_profile.role = 'super_admin' then
    raise exception 'A super admin account cannot be erased this way';
  end if;

  -- Contact and profile details: not needed for any record the institution must keep.
  update public.profiles
     set phone = null, profile_picture_url = null, notification_enabled = false,
         erased_at = now(), retain_until = p_retain_until
   where id = p_profile_id;

  update public.students
     set address = null, parent_name = null, parent_phone = null, blood_group = null, status = 'Inactive'
   where profile_id = p_profile_id;
  update public.teachers  set phone = null, office_location = null, status = 'Inactive' where profile_id = p_profile_id;
  update public.employees set phone = null, office_location = null, status = 'Inactive' where profile_id = p_profile_id;

  -- Content that is not an academic or financial record.
  delete from public.resumes where student_id in (select id from public.students where profile_id = p_profile_id);
  delete from public.classroom_posts where author_id = p_profile_id;
  get diagnostics v_posts = row_count;
  delete from public.classroom_members where user_id = p_profile_id;
  delete from public.notifications where user_id = p_profile_id;
  get diagnostics v_notifs = row_count;

  insert into public.access_log (actor_id, action, target_type, target_id, details)
  values (p_actor, 'personal_data.erased', 'profile', p_profile_id::text,
          jsonb_build_object('retain_until', p_retain_until, 'posts_deleted', v_posts, 'notifications_deleted', v_notifs));

  return jsonb_build_object('success', true, 'retain_until', p_retain_until, 'posts_deleted', v_posts, 'notifications_deleted', v_notifs);
end;
$$;

-- ---------------------------------------------------------------------------
-- End of retention: delete the login, which cascades to the profile and every
-- record hanging off it. Runs from run_daily_maintenance().
-- ---------------------------------------------------------------------------
create or replace function public.purge_expired_personal_data()
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_ids    uuid[];
  v_count  integer := 0;
begin
  -- Bounded batch per run; the next daily run continues.
  select coalesce(array_agg(id), '{}') into v_ids
  from (
    select id from public.profiles
    where erased_at is not null and retain_until is not null and retain_until < current_date
    order by retain_until
    limit 500
  ) due;

  if array_length(v_ids, 1) is null then
    return 0;
  end if;

  insert into public.access_log (action, target_type, target_id, details)
  select 'personal_data.purged', 'profile', id::text, jsonb_build_object('retain_until', retain_until)
  from public.profiles where id = any (v_ids);

  delete from auth.users where id = any (v_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- New functions are server-only, like the rest (04_security.sql).
revoke execute on function public.erase_personal_data(uuid, date, uuid) from public, anon, authenticated;
revoke execute on function public.purge_expired_personal_data() from public, anon, authenticated;
revoke execute on function public.tg_data_requests_touch() from public, anon, authenticated;
grant execute on function public.erase_personal_data(uuid, date, uuid) to service_role;
grant execute on function public.purge_expired_personal_data() to service_role;
