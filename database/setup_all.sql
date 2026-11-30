-- EduERP complete database setup (generated from database/01..06). Paste into Supabase → SQL Editor → Run.

-- ================= database/01_schema.sql =================
-- =============================================================================
-- EduERP — 01_schema.sql
-- Tables, constraints and indexes.
--
-- Target: Supabase (PostgreSQL 15+). Run the files in order:
--   01_schema.sql → 02_functions.sql → 03_triggers.sql → 04_security.sql → 05_seed.sql → 06_privacy.sql
-- Every file is idempotent: re-running it on an existing database is safe.
--
-- Design notes
--  * Every row a user owns hangs off auth.users → profiles with ON DELETE CASCADE,
--    so deleting a login removes the person cleanly; academic records that must
--    outlive a class (attendance, marks) use RESTRICT on the class side.
--  * Uniqueness that the app relies on for idempotent upserts is declared here
--    (attendance, marks, submissions, memberships…), so retries and
--    thousands of simultaneous requests can never create duplicates.
--  * Indexes match the exact filter/sort patterns used by the server actions.
-- =============================================================================

create extension if not exists pgcrypto;   -- gen_random_uuid()
create extension if not exists pg_trgm;    -- fast ILIKE search on catalogues

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id                    uuid primary key references auth.users(id) on delete cascade,
  role                  text not null check (role in ('super_admin', 'employee', 'teacher', 'student')),
  full_name             text not null default '',
  first_name            text,
  last_name             text,
  email                 text,
  phone                 text,
  dob                   date,
  id_code               text,                       -- college id / staff code shown to users
  profile_picture_url   text,
  notification_enabled  boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create unique index if not exists profiles_email_key   on public.profiles (lower(email)) where email is not null;
create unique index if not exists profiles_id_code_key on public.profiles (upper(id_code)) where id_code is not null;
create index if not exists profiles_role_idx           on public.profiles (role);
create index if not exists profiles_email_idx          on public.profiles (email);
create index if not exists profiles_id_code_idx        on public.profiles (id_code);
create index if not exists profiles_created_idx        on public.profiles (created_at desc);

create table if not exists public.students (
  id                uuid primary key default gen_random_uuid(),
  profile_id        uuid not null unique references public.profiles(id) on delete cascade,
  college_id        text not null unique,
  program           text,
  branch            text,
  section           text not null default 'A',
  current_semester  smallint not null default 1 check (current_semester between 1 and 12),
  current_year      smallint not null default 1 check (current_year between 1 and 6),
  admitted_year     smallint,
  is_hosteler       boolean not null default false,
  is_graduated      boolean not null default false,             -- kept in sync with status = 'Graduated'
  status            text not null default 'Active',
  dob               date,
  gender            text check (gender in ('Male', 'Female', 'Other')),
  address           text,
  parent_name       text,
  parent_phone      text,
  blood_group       text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
-- The roster query used everywhere: program + branch + semester + section, active only.
-- Upgrade: add status to databases created before it existed.
alter table public.students add column if not exists status text not null default 'Active';
update public.students set status = 'Graduated' where is_graduated and status <> 'Graduated';
alter table public.students drop constraint if exists students_status_check;
alter table public.students add constraint students_status_check
  check (status in ('Active', 'Inactive', 'Graduated', 'Pending Approval', 'Suspended', 'Dropped Out'));
drop index if exists public.students_roster_idx;
create index if not exists students_active_roster_idx on public.students (program, branch, current_semester, section) where status = 'Active';
create index if not exists students_status_idx on public.students (status);
create index if not exists students_branch_idx   on public.students (program, branch, section);
create index if not exists students_hosteler_idx on public.students (id) where is_hosteler;

create table if not exists public.teachers (
  id               uuid primary key default gen_random_uuid(),
  profile_id       uuid not null unique references public.profiles(id) on delete cascade,
  employee_code    text not null unique,
  program          text,
  department       text,
  designation      text,
  dob              date,
  phone            text,
  date_of_joining  date,
  office_location  text,
  qualifications   text,
  specialization   text,
  status           text not null default 'Active',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.employees (
  id               uuid primary key default gen_random_uuid(),
  profile_id       uuid not null unique references public.profiles(id) on delete cascade,
  employee_code    text not null unique,
  employee_type    text not null check (employee_type in (
                     'super_admin', 'fee_management', 'hostel_management',
                     'student_staff_management', 'exam_marks_management', 'library_management')),
  department       text,
  designation      text,
  dob              date,
  phone            text,
  date_of_joining  date,
  office_location  text,
  qualifications   text,
  specialization   text,
  status           text not null default 'Active',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists employees_type_idx on public.employees (employee_type);

-- Staff status (matches the staff form). Re-declared so re-running upgrades older databases.
alter table public.teachers  drop constraint if exists teachers_status_check;
alter table public.teachers  add  constraint teachers_status_check  check (status in ('Active', 'Inactive', 'On Leave', 'Resigned', 'Terminated'));
alter table public.employees drop constraint if exists employees_status_check;
alter table public.employees add  constraint employees_status_check check (status in ('Active', 'Inactive', 'On Leave', 'Resigned', 'Terminated'));

-- ---------------------------------------------------------------------------
-- Academics
-- ---------------------------------------------------------------------------

create table if not exists public.academic_terms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  code        text not null unique,
  start_date  date not null,
  end_date    date not null,
  is_current  boolean not null default false,
  created_at  timestamptz not null default now(),
  check (end_date > start_date)
);
-- At most one current term.
create unique index if not exists academic_terms_one_current on public.academic_terms (is_current) where is_current;

create table if not exists public.courses (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  name         text not null,
  program      text not null,
  branch       text not null,
  semester     smallint not null check (semester between 1 and 12),
  credits      numeric(4,1) not null default 0 check (credits >= 0 and credits <= 30),
  description  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists courses_catalog_idx on public.courses (program, branch, semester);

create table if not exists public.classrooms (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(name) between 1 and 120),
  section       text not null default '',
  subject       text not null default '',
  owner_id      uuid not null references public.profiles(id) on delete cascade,
  owner_name    text not null default '',
  theme         text,
  invite_code   text not null unique check (invite_code ~ '^[A-Z0-9]{4,12}$'),
  member_count  integer not null default 0 check (member_count >= 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists classrooms_owner_idx on public.classrooms (owner_id);

-- A "class" = one course taught to one section in one term.
create table if not exists public.classes (
  id                uuid primary key default gen_random_uuid(),
  course_id         uuid not null references public.courses(id) on delete restrict,
  academic_term_id  uuid references public.academic_terms(id) on delete set null,
  teacher_id        uuid references public.teachers(id) on delete set null,
  classroom_id      uuid references public.classrooms(id) on delete set null,
  program           text not null,
  branch            text not null,
  section           text not null default 'A',
  year              smallint,                 -- year of study (1..6)
  academic_year     text not null,            -- label used by the UI filters
  semester          smallint not null check (semester between 1 and 12),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (course_id, program, branch, semester, section, academic_year)
);
create index if not exists classes_teacher_idx on public.classes (teacher_id);
create index if not exists classes_section_idx on public.classes (program, branch, semester, section);
create index if not exists classes_course_idx  on public.classes (course_id);

create table if not exists public.timetables (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.classes(id) on delete cascade,
  day_of_week  text not null check (day_of_week in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')),
  start_time   time not null,
  end_time     time not null,
  room         text,
  created_at   timestamptz not null default now(),
  check (end_time > start_time),
  unique (class_id, day_of_week, start_time)
);
create index if not exists timetables_slot_idx on public.timetables (day_of_week, start_time);

-- One row per student per period. Upserts key on the unique constraint.
create table if not exists public.attendance (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes(id) on delete restrict,
  student_id  uuid not null references public.students(id) on delete cascade,
  teacher_id  uuid references public.profiles(id) on delete set null,   -- who marked it
  date        date not null,
  period      smallint not null check (period between 1 and 12),
  status      text not null check (status in ('Present', 'Absent')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (class_id, student_id, date, period)
);
create index if not exists attendance_student_date_idx on public.attendance (student_id, date);
create index if not exists attendance_class_date_idx   on public.attendance (class_id, date, period);
create index if not exists attendance_date_idx         on public.attendance (date);

-- One row per taught period (maintained by trigger) — cheap "was attendance taken?" checks
-- and teacher session logs without scanning millions of attendance rows.
create table if not exists public.attendance_sessions (
  class_id       uuid not null references public.classes(id) on delete cascade,
  date           date not null,
  period         smallint not null,
  teacher_id     uuid references public.profiles(id) on delete set null,
  student_count  integer not null default 0,
  present_count  integer not null default 0,
  created_at     timestamptz not null default now(),
  primary key (class_id, date, period)
);
create index if not exists attendance_sessions_teacher_idx on public.attendance_sessions (teacher_id, date desc);
create index if not exists attendance_sessions_date_idx    on public.attendance_sessions (date);

-- Raw component marks; total & grade are computed by trigger (never trusted from clients).
create table if not exists public.marks (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students(id) on delete cascade,
  class_id    uuid not null references public.classes(id) on delete restrict,
  ia1         numeric(5,2) check (ia1   between 0 and 40),
  ia2         numeric(5,2) check (ia2   between 0 and 40),
  other       numeric(5,2) check (other between 0 and 20),
  see         numeric(5,2) check (see   between 0 and 100),
  total       numeric(5,2),
  grade       text check (grade in ('O','A+','A','B+','B','C+','C','P','F')),
  updated_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (student_id, class_id)
);
create index if not exists marks_class_idx on public.marks (class_id);

create table if not exists public.exams (
  id                  uuid primary key default gen_random_uuid(),
  course_id           uuid not null references public.courses(id) on delete restrict,
  program             text not null,
  branch              text not null,
  year                smallint,
  academic_year       text not null default to_char(now(), 'YYYY'),
  semester            smallint not null check (semester between 1 and 12),
  exam_type           text not null,
  exam_date           date,
  start_time          time,
  end_time            time,
  room                text,
  status              text not null default 'Scheduled' check (status in ('Scheduled', 'Completed', 'Cancelled', 'Postponed')),
  max_internal_marks  numeric(5,2),
  max_external_marks  numeric(5,2),
  created_by          uuid references public.profiles(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (end_time is null or start_time is null or end_time > start_time),
  unique (course_id, exam_type, academic_year, semester)
);
create index if not exists exams_section_idx on public.exams (program, branch, semester, exam_date);
create index if not exists exams_course_idx  on public.exams (course_id, status);


-- One row per published exam session (e.g. "SEE" for B.Tech CSE sem 3 in 2026):
-- the hall-ticket rules configured in the scheduling dialog.
create table if not exists public.exam_sessions (
  id                    uuid primary key default gen_random_uuid(),
  program               text not null,
  branch                text not null,
  semester              smallint not null check (semester between 1 and 12),
  exam_type             text not null,
  academic_year         text not null default to_char(now(), 'YYYY'),
  min_attendance        numeric(5,2) not null default 75 check (min_attendance between 0 and 100),
  min_fee_paid_percent  numeric(5,2) not null default 0  check (min_fee_paid_percent between 0 and 100),
  instructions          text,
  controller_signature  text,
  created_by            uuid references public.profiles(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (program, branch, semester, exam_type, academic_year)
);

create table if not exists public.promotions (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references public.students(id) on delete cascade,
  from_semester  smallint not null,
  to_semester    smallint,
  graduated      boolean not null default false,
  academic_year  text not null,
  promoted_by    uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists promotions_student_idx on public.promotions (student_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Finance
-- ---------------------------------------------------------------------------

-- Fees are billed per YEAR OF STUDY (1..6) — the unit the fee screens work in.
-- Configurable amounts: program NULL = institution-wide default; study_year NULL = every year.
create table if not exists public.fee_structures (
  id          uuid primary key default gen_random_uuid(),
  program     text,
  fee_type    text not null check (fee_type in ('college', 'hostel')),
  study_year  smallint check (study_year between 1 and 6),
  amount      numeric(12,2) not null check (amount >= 0),
  created_at  timestamptz not null default now()
);

create table if not exists public.fees (
  id                uuid primary key default gen_random_uuid(),
  student_id        uuid not null references public.students(id) on delete cascade,
  fee_type          text not null check (fee_type in ('college', 'hostel')),
  study_year        smallint not null check (study_year between 1 and 6),
  academic_term_id  uuid references public.academic_terms(id) on delete set null,
  total_amount      numeric(12,2) not null check (total_amount >= 0),
  paid_amount       numeric(12,2) not null default 0 check (paid_amount >= 0),
  balance           numeric(12,2) generated always as (total_amount - paid_amount) stored,
  status            text not null default 'Pending' check (status in ('Pending', 'Partial', 'Paid')),
  due_date          date,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (paid_amount <= total_amount)
);

-- Upgrade path for databases created with the earlier calendar-year column.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fee_structures' and column_name = 'academic_year') then
    drop index if exists public.fee_structures_key;
    alter table public.fee_structures drop column academic_year;
    alter table public.fee_structures add column if not exists study_year smallint check (study_year between 1 and 6);
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fees' and column_name = 'academic_year') then
    alter table public.fees add column if not exists study_year smallint;
    update public.fees f set study_year = case when f.academic_year ~ '^[1-6]$' then f.academic_year::smallint
                                               else coalesce(s.current_year, 1) end
      from public.students s where s.id = f.student_id;
    alter table public.fees drop column academic_year;
    alter table public.fees alter column study_year set not null;
    alter table public.fees add constraint fees_study_year_check check (study_year between 1 and 6);
  end if;
end;
$$;

create unique index if not exists fee_structures_key
  on public.fee_structures (coalesce(program, '*'), fee_type, coalesce(study_year, 0));
create unique index if not exists fees_student_type_year_key on public.fees (student_id, fee_type, study_year);
create index if not exists fees_status_idx on public.fees (fee_type, study_year, status);
create index if not exists fees_due_idx    on public.fees (student_id) where balance > 0;

create table if not exists public.fee_payments (
  id              uuid primary key default gen_random_uuid(),
  fee_id          uuid not null references public.fees(id) on delete cascade,
  amount          numeric(12,2) not null check (amount > 0),
  payment_method  text,
  payment_date    date not null default current_date,
  transaction_id  text not null unique,
  recorded_by     uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists fee_payments_fee_idx on public.fee_payments (fee_id, payment_date desc);

-- ---------------------------------------------------------------------------
-- Hostel
-- ---------------------------------------------------------------------------

create table if not exists public.hostels (
  id              uuid primary key default gen_random_uuid(),
  name            text not null unique,
  type            text check (type in ('Boys', 'Girls', 'Co-ed', 'Staff')),
  status          text not null default 'Operational' check (status in ('Operational', 'Under Maintenance', 'Closed')),
  capacity        integer not null default 0 check (capacity >= 0),
  warden_name     text,
  warden_contact  text,
  warden_email    text,
  warden_office   text,
  description     text,
  facilities      text[] not null default '{}',
  rules           text[] not null default '{}',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.hostel_rooms (
  id           uuid primary key default gen_random_uuid(),
  hostel_id    uuid not null references public.hostels(id) on delete cascade,
  room_number  text not null,
  room_type    text,
  block        text,
  floor        smallint,
  capacity     smallint not null check (capacity > 0),
  occupied     smallint not null default 0,       -- maintained by trigger
  created_at   timestamptz not null default now(),
  check (occupied between 0 and capacity),           -- over-allocation is impossible
  unique (hostel_id, room_number)
);

create table if not exists public.hostel_allocations (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.hostel_rooms(id) on delete cascade,
  student_id    uuid not null references public.students(id) on delete cascade,
  status        text not null default 'Active' check (status in ('Active', 'Vacated')),
  from_date     date not null default current_date,
  to_date       date,
  allocated_by  uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
-- A student can hold only one active bed.
create unique index if not exists hostel_allocations_one_active on public.hostel_allocations (student_id) where status = 'Active';
create index if not exists hostel_allocations_room_idx on public.hostel_allocations (room_id) where status = 'Active';

create table if not exists public.hostel_complaints (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references public.students(id) on delete cascade,
  hostel_id       uuid not null references public.hostels(id) on delete cascade,
  hostel_room_id  uuid references public.hostel_rooms(id) on delete set null,
  description     text not null check (length(description) between 1 and 2000),
  status          text not null default 'Pending' check (status in ('Pending', 'In Progress', 'Resolved')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists hostel_complaints_hostel_idx  on public.hostel_complaints (hostel_id, created_at desc);
create index if not exists hostel_complaints_student_idx on public.hostel_complaints (student_id, created_at desc);

create table if not exists public.hostel_menu (
  id              uuid primary key default gen_random_uuid(),
  hostel_id       uuid not null references public.hostels(id) on delete cascade,
  day_of_week     text not null check (day_of_week in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')),
  morning_slot    text,
  afternoon_slot  text,
  evening_slot    text,
  dinner_slot     text,
  updated_at      timestamptz not null default now(),
  unique (hostel_id, day_of_week)
);

-- ---------------------------------------------------------------------------
-- Library
-- ---------------------------------------------------------------------------

create table if not exists public.books (
  id                uuid primary key default gen_random_uuid(),
  isbn              text,
  title             text not null,
  author            text,
  category          text,
  description       text,
  cover_url         text,
  publisher         text,
  published_year    smallint,
  total_copies      integer not null default 1 check (total_copies >= 0),
  available_copies  integer not null default 1,
  digital_url       text,
  source            text not null default 'physical' check (source in ('physical', 'digital', 'both')),
  added_by          uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (available_copies between 0 and total_copies)
);
create unique index if not exists books_isbn_key on public.books (isbn) where isbn is not null and isbn <> '';
create index if not exists books_title_trgm  on public.books using gin (title gin_trgm_ops);
create index if not exists books_author_trgm on public.books using gin (author gin_trgm_ops);

create table if not exists public.book_issues (
  id           uuid primary key default gen_random_uuid(),
  book_id      uuid not null references public.books(id) on delete cascade,
  borrower_id  uuid not null references public.profiles(id) on delete cascade,
  issued_by    uuid references public.profiles(id) on delete set null,
  issued_at    timestamptz not null default now(),
  due_date     date not null,
  returned_at  timestamptz,
  status       text not null default 'Issued' check (status in ('Issued', 'Returned')),
  fine_amount  numeric(10,2) not null default 0 check (fine_amount >= 0),
  created_at   timestamptz not null default now()
);
-- One copy of the same title per borrower at a time.
create unique index if not exists book_issues_one_open on public.book_issues (book_id, borrower_id) where status = 'Issued';
create index if not exists book_issues_open_due_idx on public.book_issues (due_date) where status = 'Issued';
create index if not exists book_issues_borrower_idx on public.book_issues (borrower_id, issued_at desc);

-- Resume builder: one saved resume per student (form values as JSON).
create table if not exists public.resumes (
  student_id   uuid primary key references public.students(id) on delete cascade,
  template_id  text not null default 'modern-sidebar',
  show_photo   boolean not null default true,
  data         jsonb not null default '{}'::jsonb check (pg_column_size(data) < 200000),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  title       text not null check (length(title) between 1 and 200),
  message     text not null default '',
  type        text not null default 'info' check (type in ('info', 'alert', 'task', 'event')),
  link        text,
  is_read     boolean not null default false,
  sender_id   uuid,                                -- no FK: senders may be deleted, history stays
  created_at  timestamptz not null default now()
);
create index if not exists notifications_inbox_idx  on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications (user_id) where not is_read;
create index if not exists notifications_age_idx    on public.notifications (created_at);

-- ---------------------------------------------------------------------------
-- Virtual classroom
-- ---------------------------------------------------------------------------

create table if not exists public.classroom_members (
  classroom_id  uuid not null references public.classrooms(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  role          text not null default 'student' check (role in ('owner', 'student')),
  joined_at     timestamptz not null default now(),
  primary key (classroom_id, user_id)
);
create index if not exists classroom_members_user_idx on public.classroom_members (user_id);

create table if not exists public.classroom_posts (
  id            uuid primary key default gen_random_uuid(),
  classroom_id  uuid not null references public.classrooms(id) on delete cascade,
  author_id     uuid not null references public.profiles(id) on delete cascade,
  author_name   text not null default '',
  author_role   text not null default 'student' check (author_role in ('teacher', 'student', 'admin')),
  content       text not null check (length(content) between 1 and 5000),
  created_at    timestamptz not null default now()
);
create index if not exists classroom_posts_feed_idx on public.classroom_posts (classroom_id, created_at desc);

create table if not exists public.classroom_assignments (
  id            uuid primary key default gen_random_uuid(),
  classroom_id  uuid not null references public.classrooms(id) on delete cascade,
  author_id     uuid references public.profiles(id) on delete set null,
  author_name   text not null default '',
  title         text not null check (length(title) between 1 and 200),
  description   text not null default '',
  due_date      timestamptz,
  max_marks     integer not null default 100 check (max_marks between 1 and 1000),
  created_at    timestamptz not null default now()
);
create index if not exists classroom_assignments_room_idx on public.classroom_assignments (classroom_id, created_at desc);

create table if not exists public.classroom_submissions (
  id              uuid primary key default gen_random_uuid(),
  assignment_id   uuid not null references public.classroom_assignments(id) on delete cascade,
  classroom_id    uuid not null references public.classrooms(id) on delete cascade,
  student_id      uuid not null references public.profiles(id) on delete cascade,
  student_name    text not null default '',
  content         text not null default '',
  file_name       text,
  file_url        text,
  status          text not null default 'Submitted' check (status in ('Submitted', 'Graded')),
  marks_obtained  numeric(7,2) check (marks_obtained >= 0),
  submitted_at    timestamptz not null default now(),
  graded_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (assignment_id, student_id)
);
create index if not exists classroom_submissions_student_idx on public.classroom_submissions (classroom_id, student_id);

create table if not exists public.classroom_notes (
  id            uuid primary key default gen_random_uuid(),
  classroom_id  uuid not null references public.classrooms(id) on delete cascade,
  teacher_id    uuid references public.profiles(id) on delete set null,
  teacher_name  text not null default '',
  description   text not null default '',
  file_name     text not null,
  file_url      text not null,
  file_type     text,
  file_size     bigint not null default 0 check (file_size >= 0),
  created_at    timestamptz not null default now()
);
create index if not exists classroom_notes_room_idx on public.classroom_notes (classroom_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Infrastructure
-- ---------------------------------------------------------------------------

-- Successful sign-ins (admin dashboard "recent logins"; purged after 180 days).
create table if not exists public.login_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role        text,
  ip_address  text,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index if not exists login_events_recent_idx on public.login_events (created_at desc);
create index if not exists login_events_user_idx   on public.login_events (user_id, created_at desc);

-- Atomic counters for human-readable ids (college ids, staff codes, course codes).
create table if not exists public.counters (
  key         text primary key,
  value       bigint not null default 0,
  updated_at  timestamptz not null default now()
);

-- Fixed-window rate limiting for public endpoints (signup, login, password reset).
create table if not exists public.rate_limits (
  key           text not null,
  window_start  timestamptz not null,
  hits          integer not null default 0,
  primary key (key, window_start)
);
create index if not exists rate_limits_age_idx on public.rate_limits (window_start);

-- Short-lived cache for expensive dashboard aggregates (protects the DB from refresh storms).
create table if not exists public.dashboard_cache (
  key          text primary key,
  payload      jsonb not null,
  computed_at  timestamptz not null default now()
);

-- Append-only audit trail for sensitive changes (marks, payments, roles, student records).
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  record_id   text,
  action      text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor_id    uuid,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_log_record_idx on public.audit_log (table_name, record_id, created_at desc);
create index if not exists audit_log_time_idx   on public.audit_log (created_at);

-- ---------------------------------------------------------------------------
-- Foreign-key support indexes
-- Every FK column gets an index so ON DELETE CASCADE / SET NULL (e.g. deleting a
-- teacher login that marked millions of attendance rows) never scans a table.
-- ---------------------------------------------------------------------------
create index if not exists classes_term_idx                 on public.classes (academic_term_id);
create index if not exists classes_classroom_idx            on public.classes (classroom_id);
create index if not exists attendance_teacher_idx           on public.attendance (teacher_id);
create index if not exists marks_updated_by_idx             on public.marks (updated_by);
create index if not exists exams_created_by_idx             on public.exams (created_by);
create index if not exists exam_sessions_created_by_idx     on public.exam_sessions (created_by);
create index if not exists promotions_promoted_by_idx       on public.promotions (promoted_by);
create index if not exists fees_term_idx                    on public.fees (academic_term_id);
create index if not exists fee_payments_recorded_by_idx     on public.fee_payments (recorded_by);
create index if not exists hostel_allocations_student_idx   on public.hostel_allocations (student_id);
create index if not exists hostel_allocations_room_all_idx  on public.hostel_allocations (room_id);
create index if not exists hostel_allocations_by_idx        on public.hostel_allocations (allocated_by);
create index if not exists hostel_complaints_room_idx       on public.hostel_complaints (hostel_room_id);
create index if not exists books_added_by_idx               on public.books (added_by);
create index if not exists book_issues_book_idx             on public.book_issues (book_id);
create index if not exists book_issues_issued_by_idx        on public.book_issues (issued_by);
create index if not exists classroom_posts_author_idx       on public.classroom_posts (author_id);
create index if not exists classroom_assignments_author_idx on public.classroom_assignments (author_id);
create index if not exists classroom_submissions_user_idx   on public.classroom_submissions (student_id);
create index if not exists classroom_notes_teacher_idx      on public.classroom_notes (teacher_id);

-- ---------------------------------------------------------------------------
-- Backlogs (arrears)
-- One row per student per course that was failed. fail_count is the
-- subject's backlog count: 1 for the original failure + 1 per failed re-exam.
-- Created/cleared automatically from marks (03_triggers.sql); re-exam results
-- are recorded by the exam department through record_backlog_attempt().
-- ---------------------------------------------------------------------------
create table if not exists public.backlogs (
  id                uuid primary key default gen_random_uuid(),
  student_id        uuid not null references public.students(id) on delete cascade,
  course_id         uuid not null references public.courses(id) on delete restrict,
  class_id          uuid not null references public.classes(id) on delete restrict,   -- original class (internals live here)
  semester          smallint not null,
  study_year        smallint not null,
  fail_count        integer not null default 1 check (fail_count >= 1),
  status            text not null default 'Active' check (status in ('Active', 'Cleared')),
  first_failed_at   timestamptz not null default now(),
  last_attempt_at   timestamptz,
  cleared_at        timestamptz,
  cleared_grade     text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (student_id, course_id)
);
create index if not exists backlogs_active_idx  on public.backlogs (status, semester) where status = 'Active';
create index if not exists backlogs_student_idx on public.backlogs (student_id, status);
create index if not exists backlogs_course_idx  on public.backlogs (course_id);
create index if not exists backlogs_class_idx   on public.backlogs (class_id);

-- Every re-examination (supplementary) attempt with its outcome.
create table if not exists public.backlog_attempts (
  id            uuid primary key default gen_random_uuid(),
  attempt_no    text unique,                         -- SUP2026000001 (generated)
  backlog_id    uuid not null references public.backlogs(id) on delete cascade,
  exam_label    text not null default 'Supplementary',
  attempt_date  date not null default current_date,
  see           numeric(5,2) not null check (see between 0 and 100),
  total         numeric(5,2) not null,
  grade         text not null,
  passed        boolean not null,
  recorded_by   uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists backlog_attempts_backlog_idx on public.backlog_attempts (backlog_id, attempt_date desc);
create index if not exists backlog_attempts_by_idx      on public.backlog_attempts (recorded_by);

-- ---------------------------------------------------------------------------
-- Human-readable reference numbers (filled by BEFORE INSERT triggers).
-- Native sequences: lock-free, so thousands of concurrent payments or
-- complaints never queue on a counter row.
-- ---------------------------------------------------------------------------
create sequence if not exists public.receipt_no_seq;
create sequence if not exists public.allotment_no_seq;
create sequence if not exists public.complaint_no_seq;
create sequence if not exists public.issue_no_seq;
create sequence if not exists public.backlog_attempt_no_seq;

alter table public.fee_payments           add column if not exists receipt_no     text;
alter table public.exams                  add column if not exists exam_code      text;
alter table public.hostel_allocations     add column if not exists allotment_no   text;
alter table public.hostel_complaints      add column if not exists ticket_no      text;
alter table public.book_issues            add column if not exists issue_no       text;

create unique index if not exists fee_payments_receipt_no_key          on public.fee_payments (receipt_no);
create unique index if not exists exams_exam_code_key                  on public.exams (exam_code);
create unique index if not exists hostel_allocations_allotment_no_key  on public.hostel_allocations (allotment_no);
create unique index if not exists hostel_complaints_ticket_no_key      on public.hostel_complaints (ticket_no);
create unique index if not exists book_issues_issue_no_key             on public.book_issues (issue_no);

-- ================= database/02_functions.sql =================
-- =============================================================================
-- EduERP — 02_functions.sql
-- Business logic that must be atomic, race-free or set-based lives here.
-- All functions are SECURITY DEFINER with a pinned search_path and are only
-- executable by service_role (see 04_security.sql); the Next.js server actions
-- authorize the caller first and then invoke them.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Utilities
-- ---------------------------------------------------------------------------

-- Atomic, gap-tolerant sequence per key. Safe under any concurrency (row lock on upsert).
create or replace function public.next_sequence(p_key text)
returns bigint
language sql
security definer
set search_path = public
as $$
  insert into public.counters as c (key, value)
  values (p_key, 1)
  on conflict (key) do update set value = c.value + 1, updated_at = now()
  returning value;
$$;

-- Atomic fixed-window rate limit. Returns true while the caller is within the limit.
create or replace function public.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits   integer;
begin
  insert into public.rate_limits as r (key, window_start, hits) values (left(p_key, 200), v_window, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  return v_hits <= p_limit;
end;
$$;

-- Grade scale — mirrors src/lib/grading.ts.
create or replace function public.grade_for_total(p_total numeric)
returns text
language sql
immutable
as $$
  select case
    when p_total >= 90 then 'O'
    when p_total >= 80 then 'A+'
    when p_total >= 70 then 'A'
    when p_total >= 60 then 'B+'
    when p_total >= 55 then 'B'
    when p_total >= 50 then 'C+'
    when p_total >= 45 then 'C'
    when p_total >= 40 then 'P'
    else 'F'
  end;
$$;

create or replace function public.grade_point(p_grade text)
returns numeric
language sql
immutable
as $$
  select case p_grade
    when 'O' then 10 when 'A+' then 9 when 'A' then 8 when 'B+' then 7
    when 'B' then 6 when 'C+' then 5 when 'C' then 4 when 'P' then 3
    when 'F' then 0 else null end;
$$;

create or replace function public.program_max_semesters(p_program text)
returns smallint
language sql
immutable
as $$
  select (case
    when p_program in ('MBA', 'M.Tech', 'MCA', 'M.Sc', 'M.Com') then 4
    when p_program in ('B.Sc', 'B.Com', 'BBA', 'BCA', 'B.A')   then 6
    when p_program in ('Law', 'MBBS')                           then 10
    else 8 end)::smallint;
$$;

-- Returns the current academic term, creating one for the running academic year if none exists.
create or replace function public.ensure_current_term()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_start date := make_date(extract(year from current_date)::int - case when extract(month from current_date) < 6 then 1 else 0 end, 6, 1);
begin
  select id into v_id from public.academic_terms where is_current limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.academic_terms (name, code, start_date, end_date, is_current)
  values (
    format('Academic Year %s-%s', extract(year from v_start), extract(year from v_start) + 1),
    format('AY%s', extract(year from v_start)),
    v_start,
    (v_start + interval '1 year' - interval '1 day')::date,
    true
  )
  on conflict (code) do update set is_current = true
  returning id into v_id;
  return v_id;
exception when unique_violation then
  -- Another session created the current term concurrently.
  select id into v_id from public.academic_terms where is_current limit 1;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Identifier generators (single source of truth; the code tables are generated from
-- src/lib/academic-codes.ts by scripts/gen-id-code-sql.py).
--
--   Every person ID   CATEGORY(3) YY SUB(2) SERIAL(5)  ENG26CS00442 · TCH26CS00017 · EMP26FE00003 · ADM26SA00001
--   Course            PROGRAM(3) SEM BRANCH(2) SEQ(3)  ENG3CS001
--   Exam              COURSE-SESSION-YYYY              ENG3CS001-SEE-2026
--   Hall ticket       HT YY SESSION PERSON-ID          HT26SEEENG24CS00042
--   References        PFX YYYY SEQ                     RCP20260000123, HCT2026000017 …
--
-- Every generator verifies the candidate is unused across ALL roles, so manually
-- entered IDs can never cause a collision.
-- ---------------------------------------------------------------------------

-- >>> generated by scripts/gen-id-code-sql.py from src/lib/academic-codes.ts — do not edit by hand
create or replace function public.program_code(p_program text)
returns text
language sql
immutable
as $$
  select coalesce(case p_program
    when 'B.Tech' then 'ENG'
    when 'MBA' then 'MBA'
    when 'MCA' then 'MCA'
    when 'Law' then 'LAW'
    when 'MBBS' then 'MED'
    when 'B.Sc' then 'SCI'
    when 'B.Com' then 'COM'
    end,
    -- unknown program: first 3 letters, never one of the reserved staff categories
    (select case when x in ('TCH', 'EMP', 'ADM') then 'STU' else x end
       from (select rpad(left(upper(regexp_replace(coalesce(p_program, ''), '[^A-Za-z]', '', 'g')), 3), 3, 'X') as x) t));
$$;

create or replace function public.branch_code(p_program text, p_branch text)
returns text
language sql
immutable
as $$
  select coalesce(case p_program
      when 'B.Tech' then case p_branch when 'CSE' then 'CS' when 'ECE' then 'EC' when 'MECH' then 'ME' when 'IT' then 'IT' when 'AI&ML' then 'AI' when 'DS' then 'DS' when 'Cyber Security' then 'CY' when 'CIVIL' then 'CV' when 'Other' then 'OT' end
      when 'MBA' then case p_branch when 'Marketing' then 'MK' when 'Finance' then 'FN' when 'HR' then 'HR' when 'Operations' then 'OP' when 'General' then 'GN' when 'Other' then 'OT' end
      when 'MCA' then case p_branch when 'Computer Applications' then 'CA' when 'Other' then 'OT' end
      when 'Law' then case p_branch when 'Corporate Law' then 'CR' when 'Criminal Law' then 'CM' when 'Civil Law' then 'CL' when 'General' then 'GN' when 'Other' then 'OT' end
      when 'MBBS' then case p_branch when 'General Medicine' then 'GM' end
      when 'B.Sc' then case p_branch when 'Physics' then 'PH' when 'Chemistry' then 'CH' when 'Mathematics' then 'MA' when 'Computer Science' then 'CS' when 'Biotechnology' then 'BT' when 'Other' then 'OT' end
      when 'B.Com' then case p_branch when 'General' then 'GN' when 'Accounting & Finance' then 'AF' when 'Taxation' then 'TX' when 'Corporate Secretaryship' then 'SC' when 'Other' then 'OT' end
    end,
    rpad(left(upper(regexp_replace(coalesce(p_branch, ''), '[^A-Za-z]', '', 'g')), 2), 2, 'X'));
$$;

create or replace function public.department_code(p_department text)
returns text
language sql
immutable
as $$
  select case
    when p_department is null or trim(p_department) = '' then 'GN'
    else coalesce(case p_department
    when 'CSE' then 'CS'
    when 'Computer Science' then 'CS'
    when 'Computer Science & Engineering' then 'CS'
    when 'ECE' then 'EC'
    when 'Electronics & Communication Engineering' then 'EC'
    when 'MECH' then 'ME'
    when 'Mechanical Engineering' then 'ME'
    when 'IT' then 'IT'
    when 'Information Technology' then 'IT'
    when 'AI&ML' then 'AI'
    when 'Artificial Intelligence & Machine Learning' then 'AI'
    when 'DS' then 'DS'
    when 'Data Science' then 'DS'
    when 'Cyber Security' then 'CY'
    when 'CIVIL' then 'CV'
    when 'Civil Engineering' then 'CV'
    when 'Mathematics' then 'MA'
    when 'Physics' then 'PH'
    when 'Chemistry' then 'CH'
    when 'English' then 'EN'
    when 'Biotechnology' then 'BT'
    when 'Marketing' then 'MK'
    when 'Finance' then 'FN'
    when 'HR' then 'HR'
    when 'Operations' then 'OP'
    when 'General Management' then 'MG'
    when 'Computer Applications' then 'CA'
    when 'Corporate Law' then 'CR'
    when 'Criminal Law' then 'CM'
    when 'Civil Law' then 'CL'
    when 'Constitutional Law' then 'CN'
    when 'Anatomy' then 'AN'
    when 'Physiology' then 'PY'
    when 'Biochemistry' then 'BC'
    when 'General Medicine' then 'GM'
    when 'Surgery' then 'SG'
    when 'Pediatrics' then 'PD'
    when 'General' then 'GN'
    when 'Accounting & Finance' then 'AF'
    when 'Taxation' then 'TX'
    when 'Corporate Secretaryship' then 'SC'
    when 'Administration' then 'AD'
    when 'General Administration' then 'AD'
    when 'Accounts' then 'AC'
    when 'IT Support' then 'IS'
    when 'Library' then 'LB'
    when 'General Office' then 'GO'
    when 'Maintenance' then 'MT'
    when 'Security' then 'SE'
    when 'Other' then 'OT'
    end, rpad(left(upper(regexp_replace(p_department, '[^A-Za-z]', '', 'g')), 2), 2, 'X')) end;
$$;

create or replace function public.employee_type_code(p_type text)
returns text
language sql
immutable
as $$
  select coalesce(case p_type when 'fee_management' then 'FE' when 'hostel_management' then 'HM' when 'student_staff_management' then 'SS' when 'exam_marks_management' then 'EX' when 'library_management' then 'LB' end, 'GN');
$$;
-- <<< generated

create or replace function public.exam_session_code(p_exam_type text)
returns text
language sql
immutable
as $$
  select case
    when p_exam_type ilike 'IA-1%' or p_exam_type ilike 'IA1%' then 'IA1'
    when p_exam_type ilike 'IA-2%' or p_exam_type ilike 'IA2%' then 'IA2'
    when p_exam_type ilike 'SEE%' or p_exam_type ilike '%semester end%' then 'SEE'
    when p_exam_type ilike 'supp%' then 'SUP'
    else rpad(left(upper(regexp_replace(coalesce(p_exam_type, ''), '[^A-Za-z0-9]', '', 'g')), 3), 3, 'X') end;
$$;

-- Is this human-readable code already used anywhere (any role)?
create or replace function public.id_code_taken(p_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles  where upper(id_code) = upper(p_code))
      or exists (select 1 from public.students  where college_id = upper(p_code))
      or exists (select 1 from public.teachers  where employee_code = upper(p_code))
      or exists (select 1 from public.employees where employee_code = upper(p_code));
$$;

-- THE person-ID algorithm, shared by every role (12 characters):
--   CATEGORY(3) + YY(2) + SUBCATEGORY(2) + SERIAL(5)      e.g. ENG26CS00442
-- The serial is per (category, year, subcategory). The first time a prefix is used the
-- counter starts after the highest serial already present, so existing IDs are never
-- reused and the next person after ENG26CS00442 is ENG26CS00443. Atomic under concurrency.
create or replace function public.generate_user_id(p_category text, p_year integer, p_subcategory text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text := upper(rpad(left(p_category, 3), 3, 'X'))
                   || right(lpad(coalesce(p_year, extract(year from current_date)::int)::text, 4, '0'), 2)
                   || upper(rpad(left(p_subcategory, 2), 2, 'X'));
  v_key    text := 'UID:' || v_prefix;
  v_seed   integer;
  v_serial integer;
  v_code   text;
begin
  if not exists (select 1 from public.counters where key = v_key) then
    select coalesce(max(right(code, 5)::int), 0) into v_seed
    from (
      select college_id as code from public.students
      union all select employee_code from public.teachers
      union all select employee_code from public.employees
      union all select upper(id_code) from public.profiles where id_code is not null
    ) c
    where code ~ ('^' || v_prefix || '[0-9]{5}$');
  end if;

  loop
    insert into public.counters as c (key, value) values (v_key, coalesce(v_seed, 0) + 1)
    on conflict (key) do update set value = c.value + 1, updated_at = now()
    returning value into v_serial;
    if v_serial > 99999 then
      raise exception 'ID range % is full (99999 used)', v_prefix;
    end if;
    v_code := v_prefix || lpad(v_serial::text, 5, '0');
    exit when not public.id_code_taken(v_code);
  end loop;
  return v_code;
end;
$$;

-- Student: program + joining year + branch          ENG26CS00442
create or replace function public.generate_college_id(p_program text, p_branch text, p_admitted_year integer default null)
returns text
language sql
security definer
set search_path = public
as $$ select public.generate_user_id(public.program_code(p_program), p_admitted_year, public.branch_code(p_program, p_branch)); $$;

-- Staff, p_role 'teacher' | 'employee' | 'super_admin':
--   teacher      TCH + joining year + department        TCH26CS00017
--   employee     EMP + joining year + department type   EMP26FE00003
--   super admin  ADM + year + SA                        ADM26SA00001
create or replace function public.generate_staff_code(p_role text, p_department text default null,
                                                      p_employee_type text default null, p_join_year integer default null)
returns text
language sql
security definer
set search_path = public
as $$
  select public.generate_user_id(
    case p_role when 'teacher' then 'TCH' when 'super_admin' then 'ADM' else 'EMP' end,
    p_join_year,
    case p_role when 'teacher' then public.department_code(p_department)
                when 'super_admin' then 'SA'
                else public.employee_type_code(p_employee_type) end);
$$;

create or replace function public.generate_course_code(p_program text, p_branch text, p_semester integer)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text := public.program_code(p_program) || p_semester::text || public.branch_code(p_program, p_branch);
  v_code   text;
begin
  loop
    v_code := v_prefix || lpad(public.next_sequence('CRS:' || v_prefix)::text, 3, '0');
    exit when not exists (select 1 from public.courses where code = v_code);
  end loop;
  return v_code;
end;
$$;

-- PFX + YYYY + zero-padded sequence value, e.g. ref_number('RCP', 'receipt_no_seq', 7) → RCP20260000123
create or replace function public.ref_number(p_prefix text, p_sequence text, p_width integer default 6)
returns text
language sql
volatile
security definer
set search_path = public
as $$
  select p_prefix || to_char(current_date, 'YYYY') || lpad(nextval(('public.' || p_sequence)::regclass)::text, p_width, '0');
$$;

-- Stable per student per session: the same ticket number every time it is printed.
create or replace function public.hall_ticket_number(p_college_id text, p_exam_type text, p_academic_year text default null)
returns text
language sql
stable
as $$
  select 'HT' || right(coalesce(p_academic_year, to_char(current_date, 'YYYY')), 2) || public.exam_session_code(p_exam_type) || upper(p_college_id);
$$;

-- ---------------------------------------------------------------------------
-- Notifications (set-based fan-out)
-- ---------------------------------------------------------------------------

-- Notify a list of users in one INSERT … SELECT; respects each user's preference.
create or replace function public.notify_users(
  p_user_ids uuid[], p_title text, p_message text, p_type text default 'info', p_link text default null, p_sender uuid default null
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.notifications (user_id, title, message, type, link, sender_id)
  select p.id, left(p_title, 200), coalesce(p_message, ''), coalesce(p_type, 'info'), p_link, p_sender
  from public.profiles p
  where p.id = any(p_user_ids) and p.notification_enabled;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Broadcast to every user with one of the roles (NULL/empty = everyone).
create or replace function public.broadcast_notification(
  p_roles text[], p_title text, p_message text, p_type text default 'info', p_link text default null, p_sender uuid default null
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if coalesce(trim(p_title), '') = '' then
    raise exception 'Title is required';
  end if;
  insert into public.notifications (user_id, title, message, type, link, sender_id)
  select p.id, left(p_title, 200), coalesce(p_message, ''), coalesce(p_type, 'info'), p_link, p_sender
  from public.profiles p
  where p.notification_enabled
    and (p_roles is null or cardinality(p_roles) = 0 or p.role = any(p_roles))
    and p.id is distinct from p_sender;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Students / sections
-- ---------------------------------------------------------------------------

create or replace function public.get_section_student_counts()
returns table (program text, branch text, current_semester smallint, section text, student_count bigint)
language sql
stable
security definer
set search_path = public
as $$
  select s.program, s.branch, s.current_semester, s.section, count(*)
  from public.students s
  where s.status = 'Active'
  group by 1, 2, 3, 4;
$$;

create or replace function public.get_distinct_sections(p_program text, p_branch text)
returns table (section text)
language sql
stable
security definer
set search_path = public
as $$
  select distinct s.section from public.students s
  where s.program = p_program and s.branch = p_branch and s.section is not null
  order by 1;
$$;

-- ---------------------------------------------------------------------------
-- Attendance
-- ---------------------------------------------------------------------------

create or replace function public.get_student_attendance_totals(p_student_id uuid)
returns table (total_classes bigint, present_classes bigint)
language sql
stable
security definer
set search_path = public
as $$
  select count(*), count(*) filter (where status = 'Present')
  from public.attendance where student_id = p_student_id;
$$;

create or replace function public.get_student_monthly_attendance(p_student_id uuid, p_months integer default 12)
returns table (month_start date, month_label text, percentage numeric)
language sql
stable
security definer
set search_path = public
as $$
  select date_trunc('month', a.date)::date,
         to_char(date_trunc('month', a.date), 'Mon'),
         round(100.0 * count(*) filter (where a.status = 'Present') / count(*), 0)
  from public.attendance a
  where a.student_id = p_student_id
    and a.date >= (date_trunc('month', current_date) - make_interval(months => p_months - 1))::date
  group by 1, 2
  order by 1;
$$;

-- Institution roll-up Program → Branch → Year → Section, from the per-session summary table.
create or replace function public.get_attendance_rollup()
returns table (program text, branch text, year smallint, section text, total_records bigint, present_records bigint)
language sql
stable
security definer
set search_path = public
as $$
  select c.program, c.branch, coalesce(c.year, ceil(c.semester / 2.0)::smallint), c.section,
         sum(s.student_count)::bigint, sum(s.present_count)::bigint
  from public.attendance_sessions s
  join public.classes c on c.id = s.class_id
  group by 1, 2, 3, 4;
$$;

create or replace function public.get_teacher_attendance_sessions(p_teacher_profile_id uuid, p_limit integer default 100)
returns table (class_id uuid, date date, period smallint, course_name text, course_code text,
               program text, branch text, section text, student_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select s.class_id, s.date, s.period, co.name, co.code, c.program, c.branch, c.section, s.student_count
  from public.attendance_sessions s
  join public.classes c  on c.id = s.class_id
  join public.courses co on co.id = c.course_id
  where s.teacher_id = p_teacher_profile_id
     or c.teacher_id = (select t.id from public.teachers t where t.profile_id = p_teacher_profile_id)
  order by s.date desc, s.period desc
  limit least(greatest(p_limit, 1), 1000);
$$;

-- ---------------------------------------------------------------------------
-- Marks
-- ---------------------------------------------------------------------------

-- Students in the teacher's classes whose final grade is not yet recorded.
create or replace function public.get_teacher_pending_marks(p_teacher_profile_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int
  from public.classes c
  join public.teachers t on t.id = c.teacher_id and t.profile_id = p_teacher_profile_id
  join public.students s on s.program = c.program and s.branch = c.branch
                        and s.current_semester = c.semester and s.section = c.section
                        and s.status = 'Active'
  left join public.marks m on m.class_id = c.id and m.student_id = s.id
  where m.grade is null;
$$;

-- Institution-wide marks summary for the exam department dashboard.
create or replace function public.get_marks_overview()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'marks_entered', (select count(*) from public.marks where coalesce(ia1, ia2, other, see) is not null),
    'graded',        (select count(*) from public.marks where grade is not null),
    'failed',        (select count(*) from public.marks where grade = 'F'),
    'grade_distribution', coalesce((
      select jsonb_agg(jsonb_build_object('grade', grade, 'count', n) order by public.grade_point(grade) desc)
      from (select grade, count(*) as n from public.marks where grade is not null group by grade) g), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------------
-- Backlogs
-- ---------------------------------------------------------------------------

create or replace function public.student_active_backlog_count(p_student_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$ select count(*)::int from public.backlogs where student_id = p_student_id and status = 'Active'; $$;

-- Record a re-examination: original internals (IA-1, IA-2, Others) are kept, the new SEE
-- replaces the old one. Pass → marks updated (the marks trigger clears the backlog and the
-- grade flows into GPA/CGPA). Fail → the subject's backlog count goes up by one.
create or replace function public.record_backlog_attempt(
  p_backlog_id uuid, p_see numeric, p_exam_label text default 'Supplementary',
  p_attempt_date date default null, p_recorded_by uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_b      public.backlogs%rowtype;
  v_m      public.marks%rowtype;
  v_total  numeric;
  v_grade  text;
  v_passed boolean;
  v_no     text;
begin
  if p_see is null or p_see < 0 or p_see > 100 then
    return jsonb_build_object('success', false, 'error', 'SEE marks must be between 0 and 100.');
  end if;
  select * into v_b from public.backlogs where id = p_backlog_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Backlog not found.');
  end if;
  if v_b.status <> 'Active' then
    return jsonb_build_object('success', false, 'error', 'This backlog is already cleared.');
  end if;
  select * into v_m from public.marks where student_id = v_b.student_id and class_id = v_b.class_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Original marks record not found.');
  end if;

  v_total  := round(coalesce(v_m.ia1, 0) / 2 + coalesce(v_m.ia2, 0) / 2 + coalesce(v_m.other, 0) + p_see * 0.4);
  v_grade  := public.grade_for_total(v_total);
  v_passed := v_grade <> 'F';

  insert into public.backlog_attempts (backlog_id, exam_label, attempt_date, see, total, grade, passed, recorded_by)
  values (p_backlog_id, coalesce(nullif(trim(p_exam_label), ''), 'Supplementary'), coalesce(p_attempt_date, current_date),
          p_see, v_total, v_grade, v_passed, p_recorded_by)
  returning attempt_no into v_no;

  if v_passed then
    update public.backlogs set last_attempt_at = now() where id = p_backlog_id;
    -- Marks trigger recomputes total/grade and clears the backlog.
    update public.marks set see = p_see, updated_by = p_recorded_by where id = v_m.id;
  else
    update public.backlogs set fail_count = fail_count + 1, last_attempt_at = now() where id = p_backlog_id;
    insert into public.notifications (user_id, title, message, type, link)
    select s.profile_id, 'Re-exam result: ' || c.code,
           format('%s — total %s (grade F). This subject now has %s backlog attempt(s).', c.name, v_total, v_b.fail_count + 1),
           'alert', '/student/backlogs'
    from public.students s join public.courses c on c.id = v_b.course_id
    join public.profiles p on p.id = s.profile_id and p.notification_enabled
    where s.id = v_b.student_id;
  end if;

  return jsonb_build_object('success', true, 'attempt_no', v_no, 'total', v_total, 'grade', v_grade, 'passed', v_passed,
                            'fail_count', case when v_passed then v_b.fail_count else v_b.fail_count + 1 end);
end;
$$;

-- Overview for the exam department / admin backlog page.
create or replace function public.get_backlog_summary()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'active_backlogs',       (select count(*) from public.backlogs where status = 'Active'),
    'students_with_backlogs', (select count(distinct student_id) from public.backlogs where status = 'Active'),
    'cleared_backlogs',      (select count(*) from public.backlogs where status = 'Cleared'),
    'total_failed_attempts', (select coalesce(sum(fail_count), 0) from public.backlogs),
    'top_subjects', coalesce((
      select jsonb_agg(jsonb_build_object('code', t.code, 'name', t.name, 'active', t.n) order by t.n desc)
      from (select c.code, c.name, count(*) as n
            from public.backlogs b join public.courses c on c.id = b.course_id
            where b.status = 'Active' group by c.code, c.name order by n desc limit 5) t), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------------
-- Exams & eligibility
-- ---------------------------------------------------------------------------

-- Older signatures (upgrade path).
drop function if exists public.get_exam_eligibility(uuid, numeric);
drop function if exists public.get_student_exam_eligibility(uuid, numeric);
drop function if exists public.get_fee_amount(text, text, text);
drop function if exists public.record_fee_payment(uuid, text, text, numeric, text, text, date, uuid);

-- Hall-ticket rules for a session, falling back to institution defaults (75 % attendance, no fee rule).
create or replace function public.get_exam_session_rules(p_program text, p_branch text, p_semester integer, p_exam_type text)
returns table (min_attendance numeric, min_fee_paid_percent numeric, instructions text, controller_signature text)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(es.min_attendance, 75), coalesce(es.min_fee_paid_percent, 0), es.instructions, es.controller_signature
  from (select 1) as one_row
  left join lateral (
    select * from public.exam_sessions s
    where s.program = p_program and s.branch = p_branch and s.semester = p_semester and s.exam_type = p_exam_type
    order by s.academic_year desc
    limit 1
  ) es on true;
$$;

-- Per-student eligibility facts, set-based for any list of students:
--  * attendance % over the classes of the student's CURRENT semester section,
--  * fee % paid for the CURRENT year of study (unbilled = no fee rule applies).
create or replace function public.student_eligibility_facts(p_student_ids uuid[])
returns table (student_id uuid, attendance_pct numeric, fee_paid_pct numeric, fee_balance numeric)
language sql
stable
security definer
set search_path = public
as $$
  with st as (
    select s.id, s.program, s.branch, s.current_semester, s.section, s.current_year
    from public.students s where s.id = any(p_student_ids)
  ),
  att as (
    select a.student_id, count(*) as total, count(*) filter (where a.status = 'Present') as present
    from public.attendance a
    join st on st.id = a.student_id
    join public.classes c on c.id = a.class_id
     and c.program = st.program and c.branch = st.branch and c.semester = st.current_semester
    group by a.student_id
  ),
  fee as (
    select f.student_id, sum(f.total_amount) as total, sum(f.paid_amount) as paid, sum(f.balance) as balance
    from public.fees f
    join st on st.id = f.student_id and f.study_year = st.current_year
    group by f.student_id
  )
  select st.id,
         case when coalesce(att.total, 0) = 0 then 0 else round(100.0 * att.present / att.total, 0) end,
         case when coalesce(fee.total, 0) = 0 then 100 else round(100.0 * fee.paid / fee.total, 0) end,
         coalesce(fee.balance, 0)
  from st
  left join att on att.student_id = st.id
  left join fee on fee.student_id = st.id;
$$;

-- Eligibility of every student sitting an exam, using that session's configured rules.
create or replace function public.get_exam_eligibility(p_exam_id uuid, p_min_attendance numeric default null)
returns table (student_id uuid, full_name text, college_id text, section text,
               attendance_pct numeric, fee_balance numeric, fee_paid_pct numeric,
               is_eligible boolean, reasons text[])
language sql
stable
security definer
set search_path = public
as $$
  with ex as (select program, branch, semester, exam_type from public.exams where id = p_exam_id),
  rules as (
    select coalesce(p_min_attendance, r.min_attendance) as min_att, r.min_fee_paid_percent as min_fee
    from ex, public.get_exam_session_rules(ex.program, ex.branch, ex.semester, ex.exam_type) r
  ),
  st as (
    select s.id, s.college_id, s.section, p.full_name
    from public.students s
    join public.profiles p on p.id = s.profile_id
    join ex on s.program = ex.program and s.branch = ex.branch and s.current_semester = ex.semester
    where s.status = 'Active'
  ),
  facts as (select * from public.student_eligibility_facts(array(select id from st)))
  select st.id, st.full_name, st.college_id, st.section,
         f.attendance_pct, f.fee_balance, f.fee_paid_pct,
         (f.attendance_pct >= rules.min_att and f.fee_paid_pct >= rules.min_fee),
         array_remove(array[
           case when f.attendance_pct < rules.min_att then format('Attendance %s%% below required %s%%', f.attendance_pct, rules.min_att) end,
           case when f.fee_paid_pct < rules.min_fee then format('Only %s%% of fees paid (required %s%%); balance ₹%s', f.fee_paid_pct, rules.min_fee, f.fee_balance) end
         ], null)
  from st
  join facts f on f.student_id = st.id
  cross join rules
  order by st.college_id;
$$;

-- One student's eligibility for a session (defaults to the nearest upcoming session of their semester).
drop function if exists public.get_student_exam_eligibility(uuid, text);
create or replace function public.get_student_exam_eligibility(p_student_id uuid, p_exam_type text default null)
returns table (exam_type text, attendance_pct numeric, fee_balance numeric, fee_paid_pct numeric,
               min_attendance numeric, min_fee_paid_percent numeric,
               instructions text, controller_signature text, is_eligible boolean, reasons text[],
               hall_ticket_no text)
language sql
stable
security definer
set search_path = public
as $$
  with s as (select * from public.students where id = p_student_id),
  sess as (
    select coalesce(p_exam_type, (
      select e.exam_type from public.exams e, s
      where e.program = s.program and e.branch = s.branch and e.semester = s.current_semester
        and e.status <> 'Cancelled' and (e.exam_date is null or e.exam_date >= current_date)
      order by e.exam_date nulls last limit 1)) as exam_type
  ),
  r as (select r.* from s, sess, public.get_exam_session_rules(s.program, s.branch, s.current_semester, sess.exam_type) r),
  f as (select * from public.student_eligibility_facts(array[p_student_id]))
  select sess.exam_type, f.attendance_pct, f.fee_balance, f.fee_paid_pct, r.min_attendance, r.min_fee_paid_percent,
         r.instructions, r.controller_signature,
         (f.attendance_pct >= r.min_attendance and f.fee_paid_pct >= r.min_fee_paid_percent),
         array_remove(array[
           case when f.attendance_pct < r.min_attendance then format('Attendance %s%% below required %s%%', f.attendance_pct, r.min_attendance) end,
           case when f.fee_paid_pct < r.min_fee_paid_percent then format('Only %s%% of fees paid (required %s%%)', f.fee_paid_pct, r.min_fee_paid_percent) end
         ], null),
         public.hall_ticket_number(s.college_id, sess.exam_type)
  from s, sess, r, f;
$$;

-- ---------------------------------------------------------------------------
-- Fees (billed per year of study)
-- ---------------------------------------------------------------------------

-- Configured amount: program-specific beats institution default; year-specific beats any-year.
create or replace function public.get_fee_amount(p_program text, p_fee_type text, p_study_year integer)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select amount from public.fee_structures
  where fee_type = p_fee_type
    and (program = p_program or program is null)
    and (study_year = p_study_year or study_year is null)
  order by (program is not null) desc, (study_year is not null) desc
  limit 1;
$$;

-- Create (idempotently) the fee demands every active student owes for their current year of study:
-- a college fee for everyone, a hostel fee for hostelers. Set-based; safe to run repeatedly.
create or replace function public.generate_fee_demands(p_student_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_term  uuid := public.ensure_current_term();
begin
  insert into public.fees (student_id, fee_type, study_year, total_amount, academic_term_id, due_date)
  select s.id, t.fee_type, s.current_year, amt.amount, v_term, (current_date + 30)
  from public.students s
  cross join (values ('college'), ('hostel')) t(fee_type)
  cross join lateral (select public.get_fee_amount(s.program, t.fee_type, s.current_year) as amount) amt
  where s.status = 'Active'
    and (p_student_ids is null or s.id = any(p_student_ids))
    and (t.fee_type = 'college' or s.is_hosteler)
    and amt.amount is not null and amt.amount > 0
  on conflict (student_id, fee_type, study_year) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Atomic payment: ensure + lock the fee row, reject overpayment, insert the payment.
-- The fee_payments trigger applies the amount, so totals can never drift.
create or replace function public.record_fee_payment(
  p_student_id uuid, p_fee_type text, p_study_year integer, p_amount numeric,
  p_method text default null, p_transaction_id text default null,
  p_payment_date date default null, p_recorded_by uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fee     public.fees%rowtype;
  v_student public.students%rowtype;
  v_year    smallint;
  v_total   numeric;
  v_txn     text;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;
  if p_fee_type not in ('college', 'hostel') then
    raise exception 'Invalid fee type %', p_fee_type;
  end if;

  select * into v_student from public.students where id = p_student_id;
  if not found then
    raise exception 'Student not found';
  end if;
  v_year := coalesce(p_study_year, v_student.current_year);
  if v_year not between 1 and 6 then
    raise exception 'Year of study must be between 1 and 6';
  end if;

  v_total := coalesce(public.get_fee_amount(v_student.program, p_fee_type, v_year), 0);
  insert into public.fees (student_id, fee_type, study_year, total_amount, academic_term_id)
  values (p_student_id, p_fee_type, v_year, v_total, public.ensure_current_term())
  on conflict (student_id, fee_type, study_year) do nothing;

  select * into v_fee from public.fees
  where student_id = p_student_id and fee_type = p_fee_type and study_year = v_year
  for update;

  if v_fee.total_amount = 0 then
    raise exception 'No % fee amount is configured for % (year %). Add it to fee_structures first.',
      p_fee_type, coalesce(v_student.program, 'this program'), v_year;
  end if;
  if p_amount > v_fee.total_amount - v_fee.paid_amount then
    raise exception 'Payment of % exceeds the outstanding balance of %', p_amount, v_fee.total_amount - v_fee.paid_amount;
  end if;

  v_txn := coalesce(nullif(trim(p_transaction_id), ''),
                    upper(left(p_fee_type, 3)) || '-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(gen_random_uuid()::text, 1, 8));

  insert into public.fee_payments (fee_id, amount, payment_method, payment_date, transaction_id, recorded_by)
  values (v_fee.id, p_amount, p_method, coalesce(p_payment_date, current_date), v_txn, p_recorded_by);

  select * into v_fee from public.fees where id = v_fee.id;
  return jsonb_build_object(
    'success', true, 'fee_id', v_fee.id, 'transaction_id', v_txn, 'study_year', v_year,
    'total', v_fee.total_amount, 'paid', v_fee.paid_amount, 'balance', v_fee.balance, 'status', v_fee.status);
end;
$$;

-- ---------------------------------------------------------------------------
-- Hostel
-- ---------------------------------------------------------------------------

-- Locks the room row so concurrent allocations can never exceed capacity.
create or replace function public.allocate_hostel_room(p_room_id uuid, p_student_id uuid, p_allocated_by uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room   public.hostel_rooms%rowtype;
  v_status text;
begin
  select * into v_room from public.hostel_rooms where id = p_room_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Room not found.');
  end if;
  select h.status into v_status from public.hostels h where h.id = v_room.hostel_id;
  if v_status <> 'Operational' then
    return jsonb_build_object('success', false, 'error', 'This hostel is not accepting allocations.');
  end if;
  if v_room.occupied >= v_room.capacity then
    return jsonb_build_object('success', false, 'error', 'This room is already at full capacity.');
  end if;
  if exists (select 1 from public.hostel_allocations where student_id = p_student_id and status = 'Active') then
    return jsonb_build_object('success', false, 'error', 'Student is already allocated to a room. Remove them first.');
  end if;

  update public.students set is_hosteler = true where id = p_student_id and not is_hosteler;
  insert into public.hostel_allocations (room_id, student_id, status, allocated_by)
  values (p_room_id, p_student_id, 'Active', p_allocated_by);
  return jsonb_build_object('success', true);
exception
  when unique_violation then
    return jsonb_build_object('success', false, 'error', 'Student is already allocated to a room.');
  when foreign_key_violation then
    return jsonb_build_object('success', false, 'error', 'Student not found.');
end;
$$;

-- Students who can be given a bed in a hostel: hostelers, not graduated, no active
-- allocation anywhere, and the hostel's gender (Boys → Male, Girls → Female, Co-ed/Staff → any).
create or replace function public.get_allocatable_students(p_hostel_id uuid)
returns table (id uuid, college_id text, full_name text, program text, branch text, current_year smallint, gender text)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.college_id, p.full_name, s.program, s.branch, s.current_year, s.gender
  from public.students s
  join public.profiles p on p.id = s.profile_id
  cross join (select type from public.hostels where id = p_hostel_id) h
  where s.is_hosteler and s.status = 'Active'
    and (h.type not in ('Boys', 'Girls') or s.gender = case h.type when 'Boys' then 'Male' else 'Female' end)
    and not exists (select 1 from public.hostel_allocations a where a.student_id = s.id and a.status = 'Active')
  order by s.college_id;
$$;

-- ---------------------------------------------------------------------------
-- Library
-- ---------------------------------------------------------------------------

create or replace function public.issue_book(p_book_id uuid, p_borrower_id uuid, p_days integer default 14, p_issued_by uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_book public.books%rowtype;
  v_open integer;
begin
  select * into v_book from public.books where id = p_book_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Book not found.');
  end if;
  if v_book.source = 'digital' then
    return jsonb_build_object('success', false, 'error', 'Digital books are read online and cannot be issued.');
  end if;
  if v_book.available_copies <= 0 then
    return jsonb_build_object('success', false, 'error', 'No copies are currently available.');
  end if;
  select count(*) into v_open from public.book_issues where borrower_id = p_borrower_id and status = 'Issued';
  if v_open >= 5 then
    return jsonb_build_object('success', false, 'error', 'Borrower already has the maximum of 5 books.');
  end if;
  if exists (select 1 from public.book_issues where borrower_id = p_borrower_id and status = 'Issued' and due_date < current_date) then
    return jsonb_build_object('success', false, 'error', 'Borrower has an overdue book. Collect it before issuing another.');
  end if;

  update public.books set available_copies = available_copies - 1 where id = p_book_id;
  insert into public.book_issues (book_id, borrower_id, issued_by, due_date)
  values (p_book_id, p_borrower_id, p_issued_by, current_date + greatest(1, least(coalesce(p_days, 14), 90)));
  return jsonb_build_object('success', true);
exception when unique_violation then
  return jsonb_build_object('success', false, 'error', 'This borrower already has a copy of this book.');
end;
$$;

-- Fine: ₹5 per overdue day.
create or replace function public.return_book(p_issue_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_issue public.book_issues%rowtype;
  v_fine  numeric;
begin
  select * into v_issue from public.book_issues where id = p_issue_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Loan not found.');
  end if;
  if v_issue.status = 'Returned' then
    return jsonb_build_object('success', false, 'error', 'This book was already returned.');
  end if;
  v_fine := greatest(0, current_date - v_issue.due_date) * 5;
  update public.book_issues set status = 'Returned', returned_at = now(), fine_amount = v_fine where id = p_issue_id;
  update public.books set available_copies = least(total_copies, available_copies + 1) where id = v_issue.book_id;
  return jsonb_build_object('success', true, 'fine', v_fine);
end;
$$;

-- Change total copies while preserving copies currently on loan.
create or replace function public.set_book_total_copies(p_book_id uuid, p_total integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_book    public.books%rowtype;
  v_on_loan integer;
begin
  if p_total is null or p_total < 0 then
    return jsonb_build_object('success', false, 'error', 'Total copies cannot be negative.');
  end if;
  select * into v_book from public.books where id = p_book_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Book not found.');
  end if;
  v_on_loan := v_book.total_copies - v_book.available_copies;
  if p_total < v_on_loan then
    return jsonb_build_object('success', false, 'error', format('%s copies are on loan; total cannot be lower than that.', v_on_loan));
  end if;
  update public.books set total_copies = p_total, available_copies = p_total - v_on_loan where id = p_book_id;
  return jsonb_build_object('success', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Timetable
-- ---------------------------------------------------------------------------

-- Replace a section's weekly grid atomically and refuse teacher double-booking.
create or replace function public.replace_section_timetable(p_class_ids uuid[], p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clash record;
begin
  delete from public.timetables where class_id = any(p_class_ids);

  insert into public.timetables (class_id, day_of_week, start_time, end_time, room)
  select (r->>'class_id')::uuid, r->>'day_of_week', (r->>'start_time')::time, (r->>'end_time')::time, nullif(r->>'room', '')
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  where (r->>'class_id')::uuid = any(p_class_ids);

  -- Same teacher, same day, overlapping time in a different class → reject (rolls back everything).
  select t1.day_of_week, t1.start_time, pr.full_name into v_clash
  from public.timetables t1
  join public.classes c1 on c1.id = t1.class_id
  join public.timetables t2 on t2.day_of_week = t1.day_of_week and t2.id <> t1.id
                           and t2.start_time < t1.end_time and t1.start_time < t2.end_time
  join public.classes c2 on c2.id = t2.class_id and c2.teacher_id = c1.teacher_id
  join public.teachers te on te.id = c1.teacher_id
  join public.profiles pr on pr.id = te.profile_id
  where t1.class_id = any(p_class_ids) and c1.teacher_id is not null
  limit 1;

  if found then
    raise exception 'Teacher % is already teaching another class on % at %', v_clash.full_name, v_clash.day_of_week, v_clash.start_time;
  end if;

  -- Tell the section's students and the teachers involved that the weekly timetable changed.
  insert into public.notifications (user_id, title, message, type, link)
  select distinct u.user_id, 'Timetable updated',
         format('The weekly timetable for %s %s semester %s section %s has changed.', c.program, c.branch, c.semester, c.section),
         'info', null
  from (select * from public.classes where id = any(p_class_ids) limit 1) c
  cross join lateral (
    select s.profile_id as user_id from public.students s
    where s.program = c.program and s.branch = c.branch and s.current_semester = c.semester and s.section = c.section and s.status = 'Active'
    union
    select t.profile_id from public.classes c2 join public.teachers t on t.id = c2.teacher_id where c2.id = any(p_class_ids)
  ) u
  join public.profiles p on p.id = u.user_id and p.notification_enabled;

  return jsonb_build_object('success', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Promotion
-- ---------------------------------------------------------------------------

-- Promote one student: blocked while any course of the current semester is failed or ungraded.
create or replace function public.promote_student(p_student_id uuid, p_promoted_by uuid, p_academic_year text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_s       public.students%rowtype;
  v_max     smallint;
  v_pending text[];
  v_next    smallint;
begin
  select * into v_s from public.students where id = p_student_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Student not found.');
  end if;
  if v_s.is_graduated then
    return jsonb_build_object('success', false, 'error', 'Student has already graduated.');
  end if;
  if v_s.status <> 'Active' then
    return jsonb_build_object('success', false, 'error', format('Student is not active (status: %s).', v_s.status));
  end if;

  -- Ungraded courses block promotion; FAILED courses do not — they are carried forward as backlogs.
  select array_agg(co.code order by co.code) into v_pending
  from public.classes c
  join public.courses co on co.id = c.course_id
  left join public.marks m on m.class_id = c.id and m.student_id = v_s.id
  where c.program = v_s.program and c.branch = v_s.branch
    and c.semester = v_s.current_semester and c.section = v_s.section
    and m.grade is null;

  if v_pending is not null then
    return jsonb_build_object('success', false,
      'error', 'Cannot promote: some current-semester courses are not graded yet.',
      'courses', to_jsonb(v_pending));
  end if;

  v_max := public.program_max_semesters(v_s.program);
  if v_s.current_semester >= v_max and public.student_active_backlog_count(v_s.id) > 0 then
    select array_agg(co.code order by co.code) into v_pending
    from public.backlogs b join public.courses co on co.id = b.course_id
    where b.student_id = v_s.id and b.status = 'Active';
    return jsonb_build_object('success', false,
      'error', 'Cannot graduate: active backlogs must be cleared first.',
      'courses', to_jsonb(v_pending));
  end if;
  if v_s.current_semester >= v_max then
    update public.students set is_graduated = true where id = v_s.id;
    insert into public.promotions (student_id, from_semester, to_semester, graduated, academic_year, promoted_by)
    values (v_s.id, v_s.current_semester, null, true, p_academic_year, p_promoted_by);
    perform public.notify_users(array[v_s.profile_id], 'Congratulations, you have graduated!',
      'Your programme is complete. Best wishes for the road ahead.', 'event', '/student/marks');
    return jsonb_build_object('success', true, 'graduated', true, 'from_semester', v_s.current_semester);
  end if;

  v_next := v_s.current_semester + 1;
  update public.students
     set current_semester = v_next, current_year = ceil(v_next / 2.0)::smallint
   where id = v_s.id;
  insert into public.promotions (student_id, from_semester, to_semester, academic_year, promoted_by)
  values (v_s.id, v_s.current_semester, v_next, p_academic_year, p_promoted_by);
  perform public.notify_users(array[v_s.profile_id], 'Promoted to semester ' || v_next,
    'You have been promoted. Check your new timetable and courses.', 'event', '/student/dashboard');
  return jsonb_build_object('success', true, 'from_semester', v_s.current_semester, 'to_semester', v_next);
end;
$$;

-- Batch promotion in one call; each student is isolated in its own sub-transaction.
create or replace function public.promote_students(p_student_ids uuid[], p_promoted_by uuid, p_academic_year text)
returns table (student_id uuid, success boolean, error text, courses jsonb, to_semester smallint, graduated boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id  uuid;
  v_res jsonb;
begin
  foreach v_id in array p_student_ids loop
    begin
      v_res := public.promote_student(v_id, p_promoted_by, p_academic_year);
    exception when others then
      v_res := jsonb_build_object('success', false, 'error', sqlerrm);
    end;
    student_id  := v_id;
    success     := coalesce((v_res->>'success')::boolean, false);
    error       := v_res->>'error';
    courses     := v_res->'courses';
    to_semester := (v_res->>'to_semester')::smallint;
    graduated   := coalesce((v_res->>'graduated')::boolean, false);
    return next;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Classroom
-- ---------------------------------------------------------------------------

create or replace function public.join_classroom(p_invite_code text, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room uuid;
  v_rows integer;
begin
  select id into v_room from public.classrooms where invite_code = upper(trim(p_invite_code));
  if v_room is null then
    return jsonb_build_object('success', false, 'error', 'Invalid invite code.');
  end if;
  insert into public.classroom_members (classroom_id, user_id, role)
  values (v_room, p_user_id, 'student')
  on conflict (classroom_id, user_id) do nothing;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('success', true, 'classroom_id', v_room, 'already_member', v_rows = 0);
end;
$$;

-- Used by RLS policies (must be executable by `authenticated`).
create or replace function public.is_classroom_member(p_classroom_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.classroom_members m
                 where m.classroom_id = p_classroom_id and m.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Dashboards (cached for 60 s to absorb refresh storms)
-- ---------------------------------------------------------------------------

create or replace function public.get_admin_dashboard_stats(p_max_age_seconds integer default 60)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payload jsonb;
begin
  select payload into v_payload from public.dashboard_cache
  where key = 'admin' and computed_at > now() - make_interval(secs => p_max_age_seconds);
  if v_payload is not null then
    return v_payload;
  end if;

  select jsonb_build_object(
    'total_students',    (select count(*) from public.students where status = 'Active'),
    'total_teachers',    (select count(*) from public.teachers where status = 'Active'),
    'total_programs',    (select count(distinct program) from public.courses),
    'pending_approvals', (select count(*) from public.students where program is null or branch is null),
    'collection_rate',   (select coalesce(round(100.0 * sum(paid_amount) / nullif(sum(total_amount), 0)), 0) from public.fees),
    'attendance_trend',  coalesce((
        select jsonb_agg(jsonb_build_object('month', to_char(m, 'Mon'), 'attendance', pct) order by m)
        from (
          select date_trunc('month', date) as m,
                 round(100.0 * sum(present_count) / nullif(sum(student_count), 0)) as pct
          from public.attendance_sessions
          where date >= (date_trunc('month', current_date) - interval '5 months')
          group by 1
        ) t), '[]'::jsonb),
    'recent_logins', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'full_name', p.full_name, 'role', coalesce(l.role, p.role), 'created_at', l.created_at)
                         order by l.created_at desc)
        from (select * from public.login_events order by created_at desc limit 5) l
        join public.profiles p on p.id = l.user_id), '[]'::jsonb),
    'recent_users', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'role', role, 'created_at', created_at))
        from (select id, full_name, role, created_at from public.profiles order by created_at desc limit 5) r), '[]'::jsonb),
    'student_distribution', coalesce((
        select jsonb_agg(jsonb_build_object('branch', branch, 'count', n) order by n desc)
        from (select branch, count(*) as n from public.students
              where branch is not null and status = 'Active' group by branch) d), '[]'::jsonb)
  ) into v_payload;

  insert into public.dashboard_cache (key, payload, computed_at) values ('admin', v_payload, now())
  on conflict (key) do update set payload = excluded.payload, computed_at = excluded.computed_at;
  return v_payload;
end;
$$;

create or replace function public.get_employee_dashboard_stats(p_employee_type text, p_max_age_seconds integer default 60)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key     text := 'emp:' || p_employee_type;
  v_payload jsonb;
begin
  select payload into v_payload from public.dashboard_cache
  where key = v_key and computed_at > now() - make_interval(secs => p_max_age_seconds);
  if v_payload is not null then
    return v_payload;
  end if;

  if p_employee_type = 'fee_management' then
    select jsonb_build_object(
      'total_fees', coalesce(sum(total_amount), 0),
      'collected_fees', coalesce(sum(paid_amount), 0),
      'pending_fees', coalesce(sum(balance), 0),
      'collection_rate', coalesce(round(100.0 * sum(paid_amount) / nullif(sum(total_amount), 0)), 0))
    into v_payload from public.fees;
  elsif p_employee_type = 'hostel_management' then
    select jsonb_build_object(
      'total_rooms', count(*),
      'occupied_beds', coalesce(sum(occupied), 0),
      'available_beds', coalesce(sum(capacity - occupied), 0),
      'hostel_students', coalesce(sum(occupied), 0))
    into v_payload from public.hostel_rooms;
  elsif p_employee_type = 'exam_marks_management' then
    select jsonb_build_object(
      'total_exams', (select count(*) from public.exams),
      'scheduled_exams', (select count(*) from public.exams where status = 'Scheduled'),
      'total_classes', (select count(*) from public.classes),
      'total_courses', (select count(*) from public.courses),
      'marks_entered', (select count(*) from public.marks where grade is not null))
    into v_payload;
  elsif p_employee_type = 'library_management' then
    select jsonb_build_object(
      'total_books', coalesce(sum(total_copies), 0),
      'available_books', coalesce(sum(available_copies), 0),
      'issued_books', coalesce(sum(total_copies - available_copies), 0))
    into v_payload from public.books;
  else
    v_payload := '{}'::jsonb;
  end if;

  insert into public.dashboard_cache (key, payload, computed_at) values (v_key, v_payload, now())
  on conflict (key) do update set payload = excluded.payload, computed_at = excluded.computed_at;
  return v_payload;
end;
$$;

-- ---------------------------------------------------------------------------
-- Account security: every account except p_except must choose a new password at its
-- next sign-in (the app's proxy sends flagged users to /update-password). Used after a
-- suspected leak, or to retire weak passwords issued by older versions. One statement,
-- so it is instant even for thousands of accounts. Returns how many were flagged.
create or replace function public.require_password_change(p_except uuid)
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_count integer;
begin
  update auth.users u
     set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || '{"must_change_password": true}'::jsonb
   where u.id is distinct from p_except
     and exists (select 1 from public.profiles p where p.id = u.id and p.erased_at is null);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Scheduled maintenance (run daily — see 05_seed.sql for the pg_cron schedule)
-- ---------------------------------------------------------------------------

create or replace function public.run_daily_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_completed  integer;
  v_demands    integer;
  v_overdue    integer;
  v_due_soon   integer;
  v_hw_due     integer;
  v_feedue     integer := 0;
  v_lowatt     integer := 0;
  v_purged     integer;
begin
  -- 1. Exams whose date has passed are Completed.
  update public.exams set status = 'Completed'
  where status = 'Scheduled' and exam_date < current_date;
  get diagnostics v_completed = row_count;

  -- 2. Bill any missing fee demands for the current year of study (idempotent).
  v_demands := public.generate_fee_demands(null);

  -- 3. Library: overdue since yesterday, and due tomorrow.
  insert into public.notifications (user_id, title, message, type)
  select i.borrower_id, 'Library book overdue',
         format('"%s" was due on %s. A fine of ₹5/day applies until it is returned.', b.title, i.due_date), 'alert'
  from public.book_issues i
  join public.books b on b.id = i.book_id
  join public.profiles p on p.id = i.borrower_id and p.notification_enabled
  where i.status = 'Issued' and i.due_date = current_date - 1;
  get diagnostics v_overdue = row_count;

  insert into public.notifications (user_id, title, message, type)
  select i.borrower_id, 'Library book due tomorrow', format('Please return "%s" by %s to avoid a fine.', b.title, i.due_date), 'info'
  from public.book_issues i
  join public.books b on b.id = i.book_id
  join public.profiles p on p.id = i.borrower_id and p.notification_enabled
  where i.status = 'Issued' and i.due_date = current_date + 1;
  get diagnostics v_due_soon = row_count;

  -- 4. Classroom assignments due within 24 h that the student has not submitted.
  insert into public.notifications (user_id, title, message, type, link)
  select m.user_id, 'Assignment due soon: ' || left(a.title, 150),
         format('Due %s in %s.', to_char(a.due_date, 'DD Mon HH24:MI'), c.name), 'task', '/classrooms/' || a.classroom_id
  from public.classroom_assignments a
  join public.classrooms c on c.id = a.classroom_id
  join public.classroom_members m on m.classroom_id = a.classroom_id and m.role = 'student'
  join public.profiles p on p.id = m.user_id and p.notification_enabled
  where a.due_date >= now() and a.due_date < now() + interval '24 hours'
    and not exists (select 1 from public.classroom_submissions sb where sb.assignment_id = a.id and sb.student_id = m.user_id);
  get diagnostics v_hw_due = row_count;

  -- 5. Weekly (Mondays): fee dues and low-attendance alerts.
  if extract(isodow from current_date) = 1 then
    insert into public.notifications (user_id, title, message, type, link)
    select s.profile_id, 'Fee payment pending',
           format('You have an outstanding %s fee balance of ₹%s for year %s.', f.fee_type, f.balance, f.study_year), 'alert', '/student/fees'
    from public.fees f
    join public.students s on s.id = f.student_id and s.status = 'Active'
    join public.profiles p on p.id = s.profile_id and p.notification_enabled
    where f.balance > 0 and (f.due_date is null or f.due_date <= current_date + 14);
    get diagnostics v_feedue = row_count;

    insert into public.notifications (user_id, title, message, type, link)
    select s.profile_id, 'Low attendance warning',
           format('Your attendance this semester is %s%%. Check the minimum required to sit exams.', f.attendance_pct), 'alert', '/student/attendance'
    from public.students s
    join public.profiles p on p.id = s.profile_id and p.notification_enabled
    join public.student_eligibility_facts(array(select id from public.students where status = 'Active')) f on f.student_id = s.id
    where s.status = 'Active' and f.attendance_pct < 75
      and (select count(*) from public.attendance a where a.student_id = s.id and a.date >= current_date - 120) >= 10;
    get diagnostics v_lowatt = row_count;
  end if;

  -- 6. Housekeeping.
  delete from public.notifications where is_read and created_at < now() - interval '180 days';
  get diagnostics v_purged = row_count;
  -- DPDP Rules: logs of access to personal data are kept for at least one year.
  delete from public.login_events where created_at < now() - interval '400 days';
  if to_regclass('public.access_log') is not null then
    delete from public.access_log where created_at < now() - interval '730 days';
  end if;
  -- Erased accounts whose legal retention period has ended (06_privacy.sql).
  if to_regprocedure('public.purge_expired_personal_data()') is not null then
    perform public.purge_expired_personal_data();
  end if;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.dashboard_cache where computed_at < now() - interval '1 day';

  return jsonb_build_object(
    'completed_exams', v_completed, 'fee_demands_created', v_demands,
    'overdue_reminders', v_overdue, 'due_tomorrow_reminders', v_due_soon, 'assignment_reminders', v_hw_due,
    'fee_reminders', v_feedue, 'low_attendance_alerts', v_lowatt,
    'purged_notifications', v_purged);
end;
$$;

-- ================= database/03_triggers.sql =================
-- =============================================================================
-- EduERP — 03_triggers.sql
-- Derived data, integrity and event notifications.
--
-- High-volume events (marks upload, attendance, exam publishing, assignment
-- creation) use STATEMENT-level triggers with transition tables: one bulk
-- operation for 5,000 students runs the trigger body once, set-based, instead
-- of 5,000 times.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

create or replace function public.tg_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'students', 'teachers', 'employees', 'courses', 'classrooms', 'classes',
    'attendance', 'marks', 'exams', 'fees', 'hostels', 'hostel_complaints',
    'hostel_menu', 'books', 'classroom_submissions', 'exam_sessions', 'resumes', 'backlogs'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function public.tg_set_updated_at()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Identity: normalisation + mirror role into the JWT (app_metadata)
-- ---------------------------------------------------------------------------

create or replace function public.tg_profiles_normalize()
returns trigger
language plpgsql
as $$
begin
  new.email := lower(trim(new.email));
  new.id_code := nullif(upper(trim(new.id_code)), '');
  if coalesce(new.full_name, '') = '' then
    new.full_name := trim(coalesce(new.first_name, '') || ' ' || coalesce(new.last_name, ''));
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_normalize on public.profiles;
create trigger profiles_normalize before insert or update of email, id_code, full_name, first_name, last_name
  on public.profiles for each row execute function public.tg_profiles_normalize();

create or replace function public.tg_students_normalize()
returns trigger
language plpgsql
as $$
begin
  new.college_id := upper(trim(new.college_id));
  new.section := upper(coalesce(nullif(trim(new.section), ''), 'A'));
  return new;
end;
$$;
-- status and is_graduated always agree (either may be written).
create or replace function public.tg_students_status_sync()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and new.is_graduated is distinct from old.is_graduated and new.status is not distinct from old.status then
    new.status := case when new.is_graduated then 'Graduated' else 'Active' end;
  end if;
  new.is_graduated := (new.status = 'Graduated');
  return new;
end;
$$;
drop trigger if exists students_status_sync on public.students;
create trigger students_status_sync before insert or update of status, is_graduated on public.students
  for each row execute function public.tg_students_status_sync();

drop trigger if exists students_normalize on public.students;
create trigger students_normalize before insert or update of college_id, section
  on public.students for each row execute function public.tg_students_normalize();

-- Middleware reads role/employee_type from the JWT instead of querying per request.
create or replace function public.sync_auth_claims(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_type text;
  v_name text;
begin
  select role, full_name into v_role, v_name from public.profiles where id = p_user_id;
  select employee_type into v_type from public.employees where profile_id = p_user_id;
  -- role / department / name travel inside the JWT, so the app resolves the caller
  -- by verifying the token locally (getClaims) instead of querying on every request.
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                             || jsonb_build_object('role', v_role, 'employee_type', v_type, 'full_name', v_name)
   where id = p_user_id;
end;
$$;

create or replace function public.tg_sync_auth_claims()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- profiles rows carry the user id in "id"; employees rows in "profile_id".
  perform public.sync_auth_claims(coalesce((to_jsonb(new)->>'profile_id')::uuid, (to_jsonb(new)->>'id')::uuid));
  return new;
end;
$$;
drop trigger if exists profiles_sync_claims on public.profiles;
create trigger profiles_sync_claims after insert or update of role, full_name on public.profiles
  for each row execute function public.tg_sync_auth_claims();
drop trigger if exists employees_sync_claims on public.employees;
create trigger employees_sync_claims after insert or update of employee_type on public.employees
  for each row execute function public.tg_sync_auth_claims();

-- ---------------------------------------------------------------------------
-- Marks: authoritative total/grade + result notifications
-- ---------------------------------------------------------------------------

create or replace function public.tg_marks_compute()
returns trigger
language plpgsql
as $$
begin
  if new.ia1 is null and new.ia2 is null and new.other is null and new.see is null then
    new.total := null;
  else
    new.total := round(coalesce(new.ia1, 0) / 2 + coalesce(new.ia2, 0) / 2 + coalesce(new.other, 0) + coalesce(new.see, 0) * 0.4);
  end if;
  -- A grade is final only when every component (incl. SEE) is present.
  if new.ia1 is not null and new.ia2 is not null and new.other is not null and new.see is not null then
    new.grade := public.grade_for_total(new.total);
  else
    new.grade := null;
  end if;
  return new;
end;
$$;
drop trigger if exists marks_compute on public.marks;
create trigger marks_compute before insert or update on public.marks
  for each row execute function public.tg_marks_compute();

-- Notify each student once when a grade is first published or changes (set-based).
create or replace function public.tg_marks_notify_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, message, type, link)
  select s.profile_id, 'Result published: ' || co.code,
         format('%s — total %s, grade %s.', co.name, n.total, n.grade), 'event', '/student/marks'
  from new_rows n
  join public.students s on s.id = n.student_id
  join public.profiles p on p.id = s.profile_id and p.notification_enabled
  join public.classes c  on c.id = n.class_id
  join public.courses co on co.id = c.course_id
  where n.grade is not null;
  return null;
end;
$$;

create or replace function public.tg_marks_notify_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, message, type, link)
  select s.profile_id,
         case when o.grade is null then 'Result published: ' else 'Result updated: ' end || co.code,
         format('%s — total %s, grade %s.', co.name, n.total, n.grade), 'event', '/student/marks'
  from new_rows n
  join old_rows o on o.id = n.id
  join public.students s on s.id = n.student_id
  join public.profiles p on p.id = s.profile_id and p.notification_enabled
  join public.classes c  on c.id = n.class_id
  join public.courses co on co.id = c.course_id
  where n.grade is not null and n.grade is distinct from o.grade;
  return null;
end;
$$;
drop trigger if exists marks_notify_insert on public.marks;
create trigger marks_notify_insert after insert on public.marks
  referencing new table as new_rows for each statement execute function public.tg_marks_notify_insert();
drop trigger if exists marks_notify_update on public.marks;
create trigger marks_notify_update after update on public.marks
  referencing old table as old_rows new table as new_rows for each statement execute function public.tg_marks_notify_update();

-- ---------------------------------------------------------------------------
-- Attendance: maintain attendance_sessions (per period totals)
-- ---------------------------------------------------------------------------

create or replace function public.refresh_attendance_sessions(p_keys jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  with k as (
    select distinct (x->>'class_id')::uuid as class_id, (x->>'date')::date as date, (x->>'period')::smallint as period
    from jsonb_array_elements(p_keys) x
  ),
  agg as (
    select a.class_id, a.date, a.period,
           (array_agg(a.teacher_id order by a.updated_at desc))[1] as teacher_id,
           count(*) as n, count(*) filter (where a.status = 'Present') as present
    from public.attendance a
    join k on k.class_id = a.class_id and k.date = a.date and k.period = a.period
    group by 1, 2, 3
  ),
  upsert as (
    insert into public.attendance_sessions (class_id, date, period, teacher_id, student_count, present_count)
    select class_id, date, period, teacher_id, n, present from agg
    on conflict (class_id, date, period) do update
      set teacher_id = excluded.teacher_id, student_count = excluded.student_count, present_count = excluded.present_count
    returning class_id, date, period
  )
  delete from public.attendance_sessions s
  using k
  where s.class_id = k.class_id and s.date = k.date and s.period = k.period
    and not exists (select 1 from agg where agg.class_id = k.class_id and agg.date = k.date and agg.period = k.period);
$$;

create or replace function public.tg_attendance_sessions_new()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_attendance_sessions(
    (select coalesce(jsonb_agg(distinct jsonb_build_object('class_id', class_id, 'date', date, 'period', period)), '[]') from new_rows));
  return null;
end;
$$;

create or replace function public.tg_attendance_sessions_old()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_attendance_sessions(
    (select coalesce(jsonb_agg(distinct jsonb_build_object('class_id', class_id, 'date', date, 'period', period)), '[]') from old_rows));
  return null;
end;
$$;

drop trigger if exists attendance_sessions_ins on public.attendance;
create trigger attendance_sessions_ins after insert on public.attendance
  referencing new table as new_rows for each statement execute function public.tg_attendance_sessions_new();
drop trigger if exists attendance_sessions_upd on public.attendance;
create trigger attendance_sessions_upd after update on public.attendance
  referencing new table as new_rows for each statement execute function public.tg_attendance_sessions_new();
drop trigger if exists attendance_sessions_del on public.attendance;
create trigger attendance_sessions_del after delete on public.attendance
  referencing old table as old_rows for each statement execute function public.tg_attendance_sessions_old();

-- Attendance may not be recorded for future dates.
create or replace function public.tg_attendance_guard()
returns trigger
language plpgsql
as $$
begin
  if new.date > current_date then
    raise exception 'Attendance cannot be recorded for a future date (%).', new.date;
  end if;
  return new;
end;
$$;
drop trigger if exists attendance_guard on public.attendance;
create trigger attendance_guard before insert or update of date on public.attendance
  for each row execute function public.tg_attendance_guard();

-- ---------------------------------------------------------------------------
-- Exams: notify affected students once per published session
-- ---------------------------------------------------------------------------

create or replace function public.tg_exams_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, message, type, link)
  select s.profile_id, 'Exam schedule published: ' || x.exam_type,
         format('%s exam(s) scheduled from %s. Check the timetable and download your hall ticket.',
                x.n, coalesce(to_char(x.first_date, 'DD Mon YYYY'), 'TBA')),
         'event', '/student/exams'
  from (
    select program, branch, semester, exam_type, count(*) as n, min(exam_date) as first_date
    from new_rows where status = 'Scheduled'
    group by 1, 2, 3, 4
  ) x
  join public.students s on s.program = x.program and s.branch = x.branch
                        and s.current_semester = x.semester and s.status = 'Active'
  join public.profiles p on p.id = s.profile_id and p.notification_enabled;
  return null;
end;
$$;
drop trigger if exists exams_notify on public.exams;
create trigger exams_notify after insert on public.exams
  referencing new table as new_rows for each statement execute function public.tg_exams_notify();

-- Rescheduled / cancelled exams: one notice per affected section and session.
create or replace function public.tg_exams_changed_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, message, type, link)
  select s.profile_id,
         case when x.cancelled then 'Exam cancelled: ' else 'Exam schedule changed: ' end || x.exam_type,
         format('%s exam(s) were %s. Check the latest timetable.', x.n, case when x.cancelled then 'cancelled' else 'rescheduled' end),
         'alert', '/student/exams'
  from (
    select n.program, n.branch, n.semester, n.exam_type, bool_or(n.status = 'Cancelled') as cancelled, count(*) as n
    from new_rows n join old_rows o on o.id = n.id
    where (n.exam_date, n.start_time, n.end_time, n.room) is distinct from (o.exam_date, o.start_time, o.end_time, o.room)
       or (n.status = 'Cancelled' and o.status <> 'Cancelled')
    group by 1, 2, 3, 4
  ) x
  join public.students s on s.program = x.program and s.branch = x.branch and s.current_semester = x.semester and s.status = 'Active'
  join public.profiles p on p.id = s.profile_id and p.notification_enabled;
  return null;
end;
$$;
drop trigger if exists exams_changed_notify on public.exams;
create trigger exams_changed_notify after update on public.exams
  referencing old table as old_rows new table as new_rows for each statement execute function public.tg_exams_changed_notify();

-- Teacher assigned to a class.
create or replace function public.tg_class_teacher_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.teacher_id is not null and (tg_op = 'INSERT' or new.teacher_id is distinct from old.teacher_id) then
    insert into public.notifications (user_id, title, message, type, link)
    select t.profile_id, 'New class assigned: ' || co.code,
           format('You are teaching %s to %s %s semester %s section %s.', co.name, new.program, new.branch, new.semester, new.section),
           'task', '/teacher/dashboard'
    from public.teachers t
    join public.profiles p on p.id = t.profile_id and p.notification_enabled
    join public.courses co on co.id = new.course_id
    where t.id = new.teacher_id;
  end if;
  return null;
end;
$$;
drop trigger if exists class_teacher_notify on public.classes;
create trigger class_teacher_notify after insert or update of teacher_id on public.classes
  for each row execute function public.tg_class_teacher_notify();

-- New hostel complaint → hostel department staff.
create or replace function public.tg_complaint_created_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, message, type, link)
  select e.profile_id, 'New hostel complaint: ' || h.name,
         format('Room %s: %s', coalesce(r.room_number, 'N/A'), left(new.description, 120)), 'task',
         '/employee/hostel/' || new.hostel_id
  from public.employees e
  join public.profiles p on p.id = e.profile_id and p.notification_enabled
  join public.hostels h on h.id = new.hostel_id
  left join public.hostel_rooms r on r.id = new.hostel_room_id
  where e.employee_type = 'hostel_management';
  return null;
end;
$$;
drop trigger if exists complaint_created_notify on public.hostel_complaints;
create trigger complaint_created_notify after insert on public.hostel_complaints
  for each row execute function public.tg_complaint_created_notify();

-- New students: welcome note, fee demands, and an alert to admins when a
-- self-registered account still needs its program/branch completed.
create or replace function public.tg_students_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.generate_fee_demands(array(select id from new_rows));

  insert into public.notifications (user_id, title, message, type, link)
  select n.profile_id, 'Welcome to EduERP', format('Your student ID is %s.', n.college_id), 'info', '/student/dashboard'
  from new_rows n join public.profiles p on p.id = n.profile_id and p.notification_enabled;

  insert into public.notifications (user_id, title, message, type, link)
  select a.id, 'Student registrations awaiting approval',
         format('%s new self-registered student(s) are waiting for approval. Set their status to Active once verified.', x.n), 'task', '/admin/students'
  from (select count(*) as n from new_rows where status = 'Pending Approval' or program is null or branch is null) x
  join public.profiles a on a.notification_enabled
   and (a.role = 'super_admin'
        or exists (select 1 from public.employees e where e.profile_id = a.id and e.employee_type = 'student_staff_management'))
  where x.n > 0;
  return null;
end;
$$;
drop trigger if exists students_created on public.students;
create trigger students_created after insert on public.students
  referencing new table as new_rows for each statement execute function public.tg_students_created();

-- Year-of-study change (promotion) or becoming a hosteler → bill the new year's demands.
create or replace function public.tg_students_rebill()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  select array_agg(n.id) into v_ids
  from new_rows n join old_rows o on o.id = n.id
  where n.current_year <> o.current_year or (n.is_hosteler and not o.is_hosteler)
     or (n.program is distinct from o.program);
  if v_ids is not null then
    perform public.generate_fee_demands(v_ids);
  end if;
  return null;
end;
$$;
drop trigger if exists students_rebill on public.students;
create trigger students_rebill after update on public.students
  referencing old table as old_rows new table as new_rows for each statement execute function public.tg_students_rebill();

-- ---------------------------------------------------------------------------
-- Fees: apply payments atomically + derive status + receipt notification
-- ---------------------------------------------------------------------------

create or replace function public.tg_fees_status()
returns trigger
language plpgsql
as $$
begin
  new.status := case
    when new.paid_amount >= new.total_amount and new.total_amount > 0 then 'Paid'
    when new.paid_amount > 0 then 'Partial'
    else 'Pending' end;
  return new;
end;
$$;
drop trigger if exists fees_status on public.fees;
create trigger fees_status before insert or update of total_amount, paid_amount on public.fees
  for each row execute function public.tg_fees_status();

create or replace function public.tg_fee_payment_apply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student uuid;
  v_type    text;
  v_balance numeric;
begin
  if tg_op = 'INSERT' then
    update public.fees set paid_amount = paid_amount + new.amount
     where id = new.fee_id
    returning student_id, fee_type, balance into v_student, v_type, v_balance;

    insert into public.notifications (user_id, title, message, type, link)
    select s.profile_id, 'Payment received',
           format('₹%s received towards %s fees (txn %s). Remaining balance: ₹%s.', new.amount, v_type, new.transaction_id, v_balance),
           'info', '/student/fees'
    from public.students s join public.profiles p on p.id = s.profile_id and p.notification_enabled
    where s.id = v_student;
    return new;
  elsif tg_op = 'DELETE' then
    update public.fees set paid_amount = greatest(0, paid_amount - old.amount) where id = old.fee_id;
    return old;
  end if;
  return null;
end;
$$;
drop trigger if exists fee_payment_apply on public.fee_payments;
create trigger fee_payment_apply after insert or delete on public.fee_payments
  for each row execute function public.tg_fee_payment_apply();

-- Payments are immutable (correct by deleting and re-recording, which is audited).
create or replace function public.tg_fee_payment_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Fee payments cannot be edited. Delete and re-record the payment instead.';
end;
$$;
drop trigger if exists fee_payment_immutable on public.fee_payments;
create trigger fee_payment_immutable before update on public.fee_payments
  for each row execute function public.tg_fee_payment_immutable();

-- ---------------------------------------------------------------------------
-- Hostel: occupancy counter (enforces capacity via CHECK) + notifications
-- ---------------------------------------------------------------------------

create or replace function public.tg_hostel_occupancy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.status = 'Active' then
    update public.hostel_rooms set occupied = occupied - 1 where id = old.room_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.status = 'Active' then
    -- Fails with a CHECK violation if the room is full, even outside allocate_hostel_room().
    update public.hostel_rooms set occupied = occupied + 1 where id = new.room_id;
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists hostel_occupancy on public.hostel_allocations;
create trigger hostel_occupancy after insert or update of status, room_id or delete on public.hostel_allocations
  for each row execute function public.tg_hostel_occupancy();

create or replace function public.tg_hostel_allocation_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, message, type, link)
  select s.profile_id,
         case when new.status = 'Active' then 'Hostel room allocated' else 'Hostel room vacated' end,
         case when new.status = 'Active' then format('You have been allotted room %s in %s.', r.room_number, h.name)
              else format('Your allocation for room %s in %s has ended.', r.room_number, h.name) end,
         'info', '/student/hostel'
  from public.students s
  join public.profiles p on p.id = s.profile_id and p.notification_enabled
  join public.hostel_rooms r on r.id = new.room_id
  join public.hostels h on h.id = r.hostel_id
  where s.id = new.student_id;
  return null;
end;
$$;
drop trigger if exists hostel_allocation_notify on public.hostel_allocations;
create trigger hostel_allocation_notify after insert or update of status on public.hostel_allocations
  for each row execute function public.tg_hostel_allocation_notify();

create or replace function public.tg_complaint_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    insert into public.notifications (user_id, title, message, type, link)
    select s.profile_id, 'Complaint ' || lower(new.status),
           format('Your hostel complaint "%s" is now %s.', left(new.description, 60), new.status), 'info', '/student/hostel'
    from public.students s join public.profiles p on p.id = s.profile_id and p.notification_enabled
    where s.id = new.student_id;
  end if;
  return null;
end;
$$;
drop trigger if exists complaint_notify on public.hostel_complaints;
create trigger complaint_notify after update of status on public.hostel_complaints
  for each row execute function public.tg_complaint_notify();

-- ---------------------------------------------------------------------------
-- Library: keep available copies consistent if a borrower is deleted with books out
-- ---------------------------------------------------------------------------

create or replace function public.tg_book_issue_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'Issued' then
    update public.books set available_copies = least(total_copies, available_copies + 1) where id = old.book_id;
  end if;
  return old;
end;
$$;
drop trigger if exists book_issue_deleted on public.book_issues;
create trigger book_issue_deleted after delete on public.book_issues
  for each row execute function public.tg_book_issue_deleted();

create or replace function public.tg_book_issue_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, message, type)
  select new.borrower_id,
         case when tg_op = 'INSERT' then 'Book issued' else 'Book returned' end,
         case when tg_op = 'INSERT' then format('"%s" is due back on %s.', b.title, new.due_date)
              when new.fine_amount > 0 then format('"%s" returned late. Fine: ₹%s.', b.title, new.fine_amount)
              else format('"%s" returned. Thank you!', b.title) end,
         case when tg_op = 'UPDATE' and new.fine_amount > 0 then 'alert' else 'info' end
  from public.books b
  join public.profiles p on p.id = new.borrower_id and p.notification_enabled
  where b.id = new.book_id;
  return null;
end;
$$;
drop trigger if exists book_issue_notify_ins on public.book_issues;
create trigger book_issue_notify_ins after insert on public.book_issues
  for each row execute function public.tg_book_issue_notify();
drop trigger if exists book_issue_notify_ret on public.book_issues;
create trigger book_issue_notify_ret after update of status on public.book_issues
  for each row when (old.status = 'Issued' and new.status = 'Returned')
  execute function public.tg_book_issue_notify();

-- ---------------------------------------------------------------------------
-- Classroom: owner membership, member counter, classwork notifications
-- ---------------------------------------------------------------------------

create or replace function public.tg_classroom_add_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.classroom_members (classroom_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict do nothing;
  return null;
end;
$$;
drop trigger if exists classrooms_add_owner on public.classrooms;
create trigger classrooms_add_owner after insert on public.classrooms
  for each row execute function public.tg_classroom_add_owner();

-- Statement-level counter: a bulk join of N students updates the room row once.
create or replace function public.tg_classroom_member_count_ins()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.classrooms c set member_count = c.member_count + d.n
  from (select classroom_id, count(*) as n from new_rows group by 1) d
  where c.id = d.classroom_id;
  return null;
end;
$$;
create or replace function public.tg_classroom_member_count_del()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.classrooms c set member_count = greatest(0, c.member_count - d.n)
  from (select classroom_id, count(*) as n from old_rows group by 1) d
  where c.id = d.classroom_id;
  return null;
end;
$$;
drop trigger if exists classroom_member_count_ins on public.classroom_members;
create trigger classroom_member_count_ins after insert on public.classroom_members
  referencing new table as new_rows for each statement execute function public.tg_classroom_member_count_ins();
drop trigger if exists classroom_member_count_del on public.classroom_members;
create trigger classroom_member_count_del after delete on public.classroom_members
  referencing old table as old_rows for each statement execute function public.tg_classroom_member_count_del();

create or replace function public.tg_assignment_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, message, type, link)
  select m.user_id, 'New assignment: ' || left(n.title, 150),
         format('Posted in %s%s.', c.name, case when n.due_date is not null then ' · due ' || to_char(n.due_date, 'DD Mon YYYY HH24:MI') else '' end),
         'task', '/classrooms/' || n.classroom_id
  from new_rows n
  join public.classrooms c on c.id = n.classroom_id
  join public.classroom_members m on m.classroom_id = n.classroom_id and m.role = 'student'
  join public.profiles p on p.id = m.user_id and p.notification_enabled;
  return null;
end;
$$;
drop trigger if exists assignment_notify on public.classroom_assignments;
create trigger assignment_notify after insert on public.classroom_assignments
  referencing new table as new_rows for each statement execute function public.tg_assignment_notify();

create or replace function public.tg_submission_graded_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.marks_obtained is not null and new.marks_obtained is distinct from old.marks_obtained then
    insert into public.notifications (user_id, title, message, type, link)
    select new.student_id, 'Assignment graded: ' || left(a.title, 150),
           format('You scored %s / %s.', new.marks_obtained, a.max_marks), 'info', '/classrooms/' || new.classroom_id
    from public.classroom_assignments a
    join public.profiles p on p.id = new.student_id and p.notification_enabled
    where a.id = new.assignment_id;
  end if;
  return null;
end;
$$;
drop trigger if exists submission_graded_notify on public.classroom_submissions;
create trigger submission_graded_notify after update of marks_obtained on public.classroom_submissions
  for each row execute function public.tg_submission_graded_notify();

-- ---------------------------------------------------------------------------
-- Audit trail for sensitive tables
-- ---------------------------------------------------------------------------

create or replace function public.tg_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new   jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_old   jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_actor uuid;
begin
  begin
    v_actor := nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  exception when others then
    v_actor := null;
  end;
  v_actor := coalesce(v_actor, (coalesce(v_new, v_old)->>'recorded_by')::uuid, (coalesce(v_new, v_old)->>'updated_by')::uuid);

  insert into public.audit_log (table_name, record_id, action, actor_id, old_data, new_data)
  values (tg_table_name, coalesce(v_new, v_old)->>'id', tg_op, v_actor, v_old, v_new);
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['marks', 'fee_payments', 'fees', 'students', 'promotions'] loop
    execute format('drop trigger if exists audit on public.%I', t);
  end loop;
  -- marks: only real changes; others: every change.
  create trigger audit after insert or update or delete on public.fee_payments for each row execute function public.tg_audit();
  create trigger audit after update or delete on public.fees for each row execute function public.tg_audit();
  create trigger audit after update or delete on public.students for each row execute function public.tg_audit();
end;
$$;

-- Marks audit only when a component actually changes (bulk re-saves don't flood the log).
create or replace function public.tg_audit_marks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_log (table_name, record_id, action, actor_id, old_data, new_data)
  select 'marks', n.id::text, 'UPDATE', n.updated_by, to_jsonb(o), to_jsonb(n)
  from new_rows n join old_rows o on o.id = n.id
  where (n.ia1, n.ia2, n.other, n.see) is distinct from (o.ia1, o.ia2, o.other, o.see);
  return null;
end;
$$;
drop trigger if exists audit_marks on public.marks;
create trigger audit_marks after update on public.marks
  referencing old table as old_rows new table as new_rows for each statement execute function public.tg_audit_marks();

-- Invalidate dashboard cache on large structural changes is unnecessary: the cache TTL is 60 s.

-- ---------------------------------------------------------------------------
-- Identifiers: assign on insert when the caller did not supply one
-- ---------------------------------------------------------------------------

create or replace function public.tg_students_assign_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(trim(new.college_id), '') = '' then
    new.college_id := public.generate_college_id(new.program, new.branch, new.admitted_year);
  end if;
  return new;
end;
$$;
drop trigger if exists students_assign_id on public.students;   -- fires before students_normalize (alphabetical)
create trigger students_assign_id before insert on public.students
  for each row execute function public.tg_students_assign_id();

create or replace function public.tg_staff_assign_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  if coalesce(trim(new.employee_code), '') = '' then
    new.employee_code := public.generate_staff_code(
      case when tg_table_name = 'teachers' then 'teacher'
           when v_row->>'employee_type' = 'super_admin' then 'super_admin'
           else 'employee' end,
      new.department,
      v_row->>'employee_type',
      extract(year from coalesce(new.date_of_joining, current_date))::int);
  end if;
  new.employee_code := upper(trim(new.employee_code));
  return new;
end;
$$;
drop trigger if exists teachers_assign_code on public.teachers;
create trigger teachers_assign_code before insert on public.teachers
  for each row execute function public.tg_staff_assign_code();
drop trigger if exists employees_assign_code on public.employees;
create trigger employees_assign_code before insert on public.employees
  for each row execute function public.tg_staff_assign_code();

create or replace function public.tg_courses_assign_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(trim(new.code), '') = '' then
    new.code := public.generate_course_code(new.program, new.branch, new.semester);
  end if;
  new.code := upper(trim(new.code));
  return new;
end;
$$;
drop trigger if exists courses_assign_code on public.courses;
create trigger courses_assign_code before insert on public.courses
  for each row execute function public.tg_courses_assign_code();

-- Generic reference-number assigner: TG_ARGV = (column, prefix, sequence, width).
create or replace function public.tg_assign_reference()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_jsonb(new)->>tg_argv[0] is null then
    new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0],
             public.ref_number(tg_argv[1], tg_argv[2], tg_argv[3]::int)));
  end if;
  return new;
end;
$$;

drop trigger if exists assign_receipt_no on public.fee_payments;
create trigger assign_receipt_no before insert on public.fee_payments
  for each row execute function public.tg_assign_reference('receipt_no', 'RCP', 'receipt_no_seq', '7');
drop trigger if exists assign_allotment_no on public.hostel_allocations;
create trigger assign_allotment_no before insert on public.hostel_allocations
  for each row execute function public.tg_assign_reference('allotment_no', 'HAL', 'allotment_no_seq', '6');
drop trigger if exists assign_ticket_no on public.hostel_complaints;
create trigger assign_ticket_no before insert on public.hostel_complaints
  for each row execute function public.tg_assign_reference('ticket_no', 'HCT', 'complaint_no_seq', '6');
drop trigger if exists assign_issue_no on public.book_issues;
create trigger assign_issue_no before insert on public.book_issues
  for each row execute function public.tg_assign_reference('issue_no', 'LIB', 'issue_no_seq', '6');
drop trigger if exists assign_attempt_no on public.backlog_attempts;
create trigger assign_attempt_no before insert on public.backlog_attempts
  for each row execute function public.tg_assign_reference('attempt_no', 'SUP', 'backlog_attempt_no_seq', '6');

-- Exam code: COURSE-SESSION-YEAR (unique together with the exams uniqueness rule).
create or replace function public.tg_exams_assign_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.exam_code is null then
    select c.code || '-' || public.exam_session_code(new.exam_type) || '-' || new.academic_year
           || case when exists (select 1 from public.exams e
                                 where e.exam_code = c.code || '-' || public.exam_session_code(new.exam_type) || '-' || new.academic_year)
                   then '-' || new.semester else '' end
      into new.exam_code
    from public.courses c where c.id = new.course_id;
  end if;
  return new;
end;
$$;
drop trigger if exists exams_assign_code on public.exams;
create trigger exams_assign_code before insert on public.exams
  for each row execute function public.tg_exams_assign_code();

-- ---------------------------------------------------------------------------
-- Backlogs: kept in sync with marks (set-based, statement level)
--   grade F            → backlog created (or re-opened, count + 1, on a retake that fails)
--   F → pass grade     → backlog cleared with the passing grade
-- ---------------------------------------------------------------------------

create or replace function public.tg_marks_sync_backlogs()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- New / re-opened backlogs
  with failed as (
    select n.student_id, c.course_id, n.class_id, c.semester, greatest(1, ceil(c.semester / 2.0))::smallint as study_year
    from new_rows n join public.classes c on c.id = n.class_id
    where n.grade = 'F'
  ),
  upserted as (
    insert into public.backlogs as b (student_id, course_id, class_id, semester, study_year)
    select student_id, course_id, class_id, semester, study_year from failed
    on conflict (student_id, course_id) do update
      set status = 'Active', fail_count = b.fail_count + 1, class_id = excluded.class_id,
          semester = excluded.semester, cleared_at = null, cleared_grade = null, last_attempt_at = now()
      where b.status = 'Cleared' or b.class_id <> excluded.class_id
    returning b.student_id, b.course_id, b.fail_count
  )
  insert into public.notifications (user_id, title, message, type, link)
  select s.profile_id, 'Backlog recorded: ' || co.code,
         format('%s has been added to your backlogs (attempt count %s). Your exam department will schedule a re-exam.', co.name, u.fail_count),
         'alert', '/student/backlogs'
  from upserted u
  join public.students s on s.id = u.student_id
  join public.profiles p on p.id = s.profile_id and p.notification_enabled
  join public.courses co on co.id = u.course_id;

  -- Cleared backlogs
  with cleared as (
    update public.backlogs b
       set status = 'Cleared', cleared_at = now(), cleared_grade = n.grade
      from new_rows n
     where b.student_id = n.student_id and b.class_id = n.class_id and b.status = 'Active'
       and n.grade is not null and n.grade <> 'F'
    returning b.student_id, b.course_id, b.cleared_grade
  )
  insert into public.notifications (user_id, title, message, type, link)
  select s.profile_id, 'Backlog cleared: ' || co.code, format('%s cleared with grade %s. Well done!', co.name, c.cleared_grade),
         'event', '/student/marks'
  from cleared c
  join public.students s on s.id = c.student_id
  join public.profiles p on p.id = s.profile_id and p.notification_enabled
  join public.courses co on co.id = c.course_id;

  return null;
end;
$$;
drop trigger if exists marks_sync_backlogs_ins on public.marks;
create trigger marks_sync_backlogs_ins after insert on public.marks
  referencing new table as new_rows for each statement execute function public.tg_marks_sync_backlogs();
drop trigger if exists marks_sync_backlogs_upd on public.marks;
create trigger marks_sync_backlogs_upd after update on public.marks
  referencing new table as new_rows for each statement execute function public.tg_marks_sync_backlogs();

drop trigger if exists audit on public.backlog_attempts;
create trigger audit after insert or update or delete on public.backlog_attempts
  for each row execute function public.tg_audit();

-- ================= database/04_security.sql =================
-- =============================================================================
-- EduERP — 04_security.sql
-- Row Level Security, privileges, storage policies and realtime publication.
--
-- Model
--  * The server (Next.js server actions) uses the service_role key, which
--    bypasses RLS, and authorizes every call in src/lib/auth-guard.ts.
--  * The browser holds only the anon key + the user's JWT. RLS is enabled on
--    EVERY table, so the public key alone can read nothing; the few direct
--    browser reads (own profile in middleware, classroom realtime, storage
--    uploads) are opened by the narrow policies below.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere (deny-by-default)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'students', 'teachers', 'employees', 'academic_terms', 'courses', 'classrooms', 'classes',
    'timetables', 'attendance', 'attendance_sessions', 'marks', 'exams', 'promotions',
    'fee_structures', 'fees', 'fee_payments', 'hostels', 'hostel_rooms', 'hostel_allocations',
    'hostel_complaints', 'hostel_menu', 'books', 'book_issues', 'notifications', 'classroom_members', 'classroom_posts',
    'classroom_assignments', 'classroom_submissions', 'classroom_notes', 'counters',
    'dashboard_cache', 'audit_log', 'exam_sessions', 'login_events', 'rate_limits', 'resumes', 'backlogs', 'backlog_attempts'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Table privileges: browsers may only SELECT (plus the column-limited UPDATEs below).
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Users may change only safe columns of their own profile / notifications.
grant update (full_name, phone, profile_picture_url, notification_enabled) on public.profiles to authenticated;
grant update (is_read) on public.notifications to authenticated;

-- Sensitive tables are never readable from the browser, even with a policy mistake.
revoke select on public.audit_log, public.counters, public.dashboard_cache, public.login_events, public.rate_limits from authenticated;

-- ---------------------------------------------------------------------------
-- Function privileges: everything server-only, except helpers used by policies.
-- ---------------------------------------------------------------------------
-- Only our own functions (extension functions such as pg_trgm's are owned by the
-- platform and left alone, which also avoids "no privileges were granted" warnings).
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
grant execute on function public.is_classroom_member(uuid) to authenticated;

-- Future functions/tables created by migrations follow the same rule.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon;

-- ---------------------------------------------------------------------------
-- Policies (authenticated browser access)
-- ---------------------------------------------------------------------------

-- profiles: own row (middleware fallback, settings).
drop policy if exists profiles_self_select on public.profiles;
create policy profiles_self_select on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- employees / students / teachers: own row.
drop policy if exists employees_self_select on public.employees;
create policy employees_self_select on public.employees for select to authenticated using (profile_id = auth.uid());
drop policy if exists students_self_select on public.students;
create policy students_self_select on public.students for select to authenticated using (profile_id = auth.uid());
drop policy if exists teachers_self_select on public.teachers;
create policy teachers_self_select on public.teachers for select to authenticated using (profile_id = auth.uid());

-- notifications: own inbox (read + mark as read).
drop policy if exists notifications_self_select on public.notifications;
create policy notifications_self_select on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notifications_self_update on public.notifications;
create policy notifications_self_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Public catalogues for any signed-in user.
drop policy if exists courses_read on public.courses;
create policy courses_read on public.courses for select to authenticated using (true);
drop policy if exists books_read on public.books;
create policy books_read on public.books for select to authenticated using (true);
drop policy if exists academic_terms_read on public.academic_terms;
create policy academic_terms_read on public.academic_terms for select to authenticated using (true);

-- Classroom data: members only (this is what Supabase Realtime checks before streaming rows).
drop policy if exists classrooms_member_read on public.classrooms;
create policy classrooms_member_read on public.classrooms for select to authenticated using (public.is_classroom_member(id));
drop policy if exists classroom_members_read on public.classroom_members;
create policy classroom_members_read on public.classroom_members for select to authenticated using (public.is_classroom_member(classroom_id));
drop policy if exists classroom_posts_read on public.classroom_posts;
create policy classroom_posts_read on public.classroom_posts for select to authenticated using (public.is_classroom_member(classroom_id));
drop policy if exists classroom_assignments_read on public.classroom_assignments;
create policy classroom_assignments_read on public.classroom_assignments for select to authenticated using (public.is_classroom_member(classroom_id));
drop policy if exists classroom_notes_read on public.classroom_notes;
create policy classroom_notes_read on public.classroom_notes for select to authenticated using (public.is_classroom_member(classroom_id));
-- Students see only their own submissions; the owner sees all of their room's.
drop policy if exists classroom_submissions_read on public.classroom_submissions;
create policy classroom_submissions_read on public.classroom_submissions for select to authenticated
  using (student_id = auth.uid()
         or exists (select 1 from public.classrooms c where c.id = classroom_id and c.owner_id = auth.uid()));

-- Own academic records.
drop policy if exists attendance_self_read on public.attendance;
create policy attendance_self_read on public.attendance for select to authenticated
  using (student_id in (select id from public.students where profile_id = auth.uid()));
drop policy if exists marks_self_read on public.marks;
create policy marks_self_read on public.marks for select to authenticated
  using (student_id in (select id from public.students where profile_id = auth.uid()));
drop policy if exists fees_self_read on public.fees;
create policy fees_self_read on public.fees for select to authenticated
  using (student_id in (select id from public.students where profile_id = auth.uid()));
drop policy if exists backlogs_self_read on public.backlogs;
create policy backlogs_self_read on public.backlogs for select to authenticated
  using (student_id in (select id from public.students where profile_id = auth.uid()));
drop policy if exists backlog_attempts_self_read on public.backlog_attempts;
create policy backlog_attempts_self_read on public.backlog_attempts for select to authenticated
  using (backlog_id in (select b.id from public.backlogs b join public.students s on s.id = b.student_id where s.profile_id = auth.uid()));
drop policy if exists resumes_self_read on public.resumes;
create policy resumes_self_read on public.resumes for select to authenticated
  using (student_id in (select id from public.students where profile_id = auth.uid()));
drop policy if exists book_issues_self_read on public.book_issues;
create policy book_issues_self_read on public.book_issues for select to authenticated using (borrower_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Storage: bucket "submissions" (classroom notes + assignment uploads)
--   notes/{classroomId}/{file}                      — classroom owner uploads
--   {classroomId}/{assignmentId}/{userId}/{file}    — student uploads own work
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('submissions', 'submissions', true, 26214400, array[
      'application/pdf', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain', 'image/png', 'image/jpeg'])
    on conflict (id) do update
      set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

    execute 'drop policy if exists "submissions: owners upload notes" on storage.objects';
    execute $p$create policy "submissions: owners upload notes" on storage.objects for insert to authenticated
      with check (bucket_id = 'submissions'
                  and (storage.foldername(name))[1] = 'notes'
                  and exists (select 1 from public.classrooms c
                              where c.id::text = (storage.foldername(name))[2] and c.owner_id = auth.uid()))$p$;

    execute 'drop policy if exists "submissions: students upload own work" on storage.objects';
    execute $p$create policy "submissions: students upload own work" on storage.objects for insert to authenticated
      with check (bucket_id = 'submissions'
                  and (storage.foldername(name))[3] = auth.uid()::text
                  and public.is_classroom_member(((storage.foldername(name))[1])::uuid))$p$;

    -- Uploads never overwrite (unique names), but keep UPDATE for the uploader's own objects.
    execute 'drop policy if exists "submissions: uploader can replace" on storage.objects';
    execute $p$create policy "submissions: uploader can replace" on storage.objects for update to authenticated
      using (bucket_id = 'submissions' and owner = auth.uid())$p$;

    execute 'drop policy if exists "submissions: uploader can delete" on storage.objects';
    execute $p$create policy "submissions: uploader can delete" on storage.objects for delete to authenticated
      using (bucket_id = 'submissions' and owner = auth.uid())$p$;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Realtime: classroom stream (+ notifications for future live badges)
-- ---------------------------------------------------------------------------
alter table public.classroom_posts replica identity full;   -- DELETE events carry classroom_id for the channel filter

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'classroom_posts') then
      execute 'alter publication supabase_realtime add table public.classroom_posts';
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
      execute 'alter publication supabase_realtime add table public.notifications';
    end if;
  end if;
end;
$$;

-- ================= database/05_seed.sql =================
-- =============================================================================
-- EduERP — 05_seed.sql
-- Reference data and the daily maintenance schedule. Safe to re-run.
-- User accounts are NOT created here: create the first super admin from the
-- /admin-signup page (allowed only while no super admin exists).
-- =============================================================================

-- Current academic term.
select public.ensure_current_term();

-- Fee amounts are NOT seeded: set the institution's real amounts in fee_structures
-- (program / study_year null = applies to all), e.g.
--   insert into public.fee_structures (program, fee_type, study_year, amount) values (null, 'college', null, <amount>);
-- Fee demands are billed automatically once an amount exists.

-- Bill current-year fee demands for any existing students.
select public.generate_fee_demands(null);

-- Backlogs for failed marks recorded before the backlog trigger existed.
insert into public.backlogs (student_id, course_id, class_id, semester, study_year)
select m.student_id, c.course_id, m.class_id, c.semester, greatest(1, ceil(c.semester / 2.0))::smallint
from public.marks m join public.classes c on c.id = m.class_id
where m.grade = 'F'
on conflict (student_id, course_id) do nothing;

-- Reference numbers for rows created before the generators existed.
update public.fee_payments           set receipt_no     = public.ref_number('RCP', 'receipt_no_seq', 7)       where receipt_no is null;
update public.hostel_allocations     set allotment_no   = public.ref_number('HAL', 'allotment_no_seq', 6)     where allotment_no is null;
update public.hostel_complaints      set ticket_no      = public.ref_number('HCT', 'complaint_no_seq', 6)     where ticket_no is null;
update public.book_issues            set issue_no       = public.ref_number('LIB', 'issue_no_seq', 6)         where issue_no is null;
update public.exams e set exam_code = c.code || '-' || public.exam_session_code(e.exam_type) || '-' || e.academic_year || '-' || e.semester
  from public.courses c where c.id = e.course_id and e.exam_code is null;

-- Daily maintenance at 01:00 (completes past exams, overdue/fee/attendance reminders, cleanup).
-- Requires the pg_cron extension (Supabase: Database → Extensions → pg_cron).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    begin
      perform cron.unschedule('eduerp-daily-maintenance');
    exception when others then null;  -- not scheduled yet
    end;
    perform cron.schedule('eduerp-daily-maintenance', '0 1 * * *', 'select public.run_daily_maintenance()');
  else
    raise notice 'pg_cron not available — schedule "select public.run_daily_maintenance()" daily by other means.';
  end if;
exception when others then
  raise notice 'Could not schedule daily maintenance: %', sqlerrm;
end;
$$;

-- Back-fill JWT claims for any users that existed before 03_triggers.sql was applied.
do $$
declare
  r record;
begin
  for r in select id from public.profiles loop
    perform public.sync_auth_claims(r.id);
  end loop;
end;
$$;

-- ================= database/06_privacy.sql =================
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
