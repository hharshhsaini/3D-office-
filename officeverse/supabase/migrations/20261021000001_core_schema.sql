-- Spacewire Officeverse: core schema (tables, enums, indexes, updated_at triggers).
-- Security (functions, triggers, RLS, storage) lives in the following migrations.

create type public.app_role as enum ('employee', 'admin');
create type public.account_status as enum ('pending', 'active', 'suspended');
create type public.report_status as enum ('draft', 'submitted');
create type public.report_health as enum ('on_track', 'needs_attention', 'blocked', 'day_off');
create type public.task_status as enum ('not_started', 'in_progress', 'completed', 'blocked');
create type public.project_status as enum ('planned', 'active', 'on_hold', 'completed', 'archived');
create type public.report_visibility as enum ('admins_only', 'all_employees');

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- true when every entry is an http(s) URL of sane length
create or replace function public.valid_http_urls(urls text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(u ~* '^https?://\S+$' and char_length(u) <= 2000), true)
  from unnest(urls) as u
$$;

-- ---------------------------------------------------------------------------
-- Company-wide settings (exactly one row)
-- ---------------------------------------------------------------------------
create table public.company_settings (
  id boolean primary key default true constraint company_settings_singleton check (id),
  company_name text not null default 'Spacewire Tech' check (char_length(btrim(company_name)) between 1 and 120),
  -- sign-up is limited to these email domains; empty = not restricted (approval still required)
  allowed_email_domains text[] not null default '{}',
  -- "today" for reports is computed in this time zone
  timezone text not null default 'Asia/Kolkata',
  -- who may read other employees' submitted reports (drafts are never shared)
  report_visibility public.report_visibility not null default 'all_employees',
  -- a submitted report stays editable for this many hours after its first submission
  report_edit_window_hours integer not null default 24 check (report_edit_window_hours between 0 and 168),
  -- how many days back an employee may create a missing report
  report_backfill_days integer not null default 7 check (report_backfill_days between 0 and 60),
  updated_at timestamptz not null default now()
);

insert into public.company_settings (id) values (true);

-- ---------------------------------------------------------------------------
-- Departments / teams (configurable by admins)
-- ---------------------------------------------------------------------------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index departments_name_key on public.departments (lower(name));

create trigger departments_set_updated_at
  before update on public.departments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Employee profiles (one per auth user). Professional data only: personal
-- contact details live in profile_private, 3D assets in avatar_registry.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  work_email text not null check (char_length(work_email) <= 320),
  full_name text not null default '' check (char_length(full_name) <= 120),
  -- object path inside the private "profile-pictures" bucket, always "<id>/..."
  avatar_path text check (char_length(avatar_path) <= 500),
  job_title text check (char_length(job_title) <= 120),
  department_id uuid references public.departments (id) on delete set null,
  manager_id uuid references public.profiles (id) on delete set null,
  date_of_joining date,
  bio text check (char_length(bio) <= 2000),
  skills text[] not null default '{}' check (cardinality(skills) <= 40),
  responsibilities text[] not null default '{}' check (cardinality(responsibilities) <= 30),
  role public.app_role not null default 'employee',
  status public.account_status not null default 'pending',
  approved_at timestamptz,
  approved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_manager_not_self check (manager_id is null or manager_id <> id)
);

create unique index profiles_work_email_key on public.profiles (lower(work_email));
create index profiles_department_idx on public.profiles (department_id);
create index profiles_manager_idx on public.profiles (manager_id);
create index profiles_status_idx on public.profiles (status);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Personal / sensitive details: visible to the employee and admins only.
create table public.profile_private (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  personal_email text check (char_length(personal_email) <= 320),
  phone text check (char_length(phone) <= 40),
  emergency_contact_name text check (char_length(emergency_contact_name) <= 120),
  emergency_contact_phone text check (char_length(emergency_contact_phone) <= 40),
  address text check (char_length(address) <= 500),
  updated_at timestamptz not null default now()
);

create trigger profile_private_set_updated_at
  before update on public.profile_private
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Invitations: an invited email is activated automatically once confirmed
-- ---------------------------------------------------------------------------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 320),
  role public.app_role not null default 'employee',
  department_id uuid references public.departments (id) on delete set null,
  job_title text check (char_length(job_title) <= 120),
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '14 days'),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz
);

create unique index invitations_open_email_key
  on public.invitations (lower(email))
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------------
-- Projects and membership
-- ---------------------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (char_length(description) <= 4000),
  department_id uuid references public.departments (id) on delete set null,
  owner_id uuid references public.profiles (id) on delete set null,
  status public.project_status not null default 'active',
  start_date date,
  deadline date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_deadline_after_start check (deadline is null or start_date is null or deadline >= start_date)
);

create unique index projects_name_key on public.projects (lower(name));
create index projects_department_idx on public.projects (department_id);
create index projects_owner_idx on public.projects (owner_id);
create index projects_status_idx on public.projects (status);

create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  member_role text check (char_length(member_role) <= 60),
  added_by uuid references public.profiles (id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (project_id, profile_id)
);

create index project_members_profile_idx on public.project_members (profile_id);

-- ---------------------------------------------------------------------------
-- Daily work reports: one per employee per date, many tasks per report
-- ---------------------------------------------------------------------------
create table public.daily_reports (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete cascade,
  report_date date not null,
  status public.report_status not null default 'draft',
  overall_status public.report_health not null default 'on_track',
  summary text check (char_length(summary) <= 5000),
  blockers text check (char_length(blockers) <= 4000),
  plan_tomorrow text check (char_length(plan_tomorrow) <= 4000),
  links text[] not null default '{}' check (cardinality(links) <= 20 and public.valid_http_urls(links)),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daily_reports_one_per_day unique (employee_id, report_date),
  constraint daily_reports_submitted_at check ((status = 'submitted') = (submitted_at is not null))
);

create index daily_reports_date_idx on public.daily_reports (report_date);
create index daily_reports_employee_date_idx on public.daily_reports (employee_id, report_date desc);
create index daily_reports_submitted_idx on public.daily_reports (submitted_at desc) where status = 'submitted';

create trigger daily_reports_set_updated_at
  before update on public.daily_reports
  for each row execute function public.set_updated_at();

create table public.work_tasks (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.daily_reports (id) on delete cascade,
  -- copied from the report by a trigger; kept for indexing and row-level security
  employee_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (char_length(description) <= 4000),
  status public.task_status not null default 'in_progress',
  minutes_spent integer check (minutes_spent between 0 and 1440),
  deliverable_url text check (deliverable_url is null or public.valid_http_urls(array[deliverable_url])),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index work_tasks_report_idx on public.work_tasks (report_id, position);
create index work_tasks_project_idx on public.work_tasks (project_id);
create index work_tasks_employee_status_idx on public.work_tasks (employee_id, status);

create trigger work_tasks_set_updated_at
  before update on public.work_tasks
  for each row execute function public.set_updated_at();

create table public.report_attachments (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.daily_reports (id) on delete cascade,
  employee_id uuid not null references public.profiles (id) on delete cascade,
  -- object path inside the private "report-attachments" bucket: "<employee>/<report>/<file>"
  storage_path text not null unique check (char_length(storage_path) <= 600),
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text check (char_length(mime_type) <= 120),
  size_bytes bigint check (size_bytes between 0 and 20971520),
  created_at timestamptz not null default now()
);

create index report_attachments_report_idx on public.report_attachments (report_id);

-- ---------------------------------------------------------------------------
-- 3D avatar registry: where an employee's GLB avatar stands in the office.
-- Kept apart from the employee record on purpose.
-- ---------------------------------------------------------------------------
create table public.avatar_registry (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null unique references public.profiles (id) on delete cascade,
  model_url text not null check (char_length(model_url) between 1 and 1000),
  -- metres, in the office scene's frame (glTF, +Y up): x = east, z = south
  position_x double precision not null default 0,
  position_y double precision not null default 0,
  position_z double precision not null default 0,
  -- degrees
  rotation_x_deg double precision not null default 0 check (rotation_x_deg between -360 and 360),
  rotation_y_deg double precision not null default 0 check (rotation_y_deg between -360 and 360),
  rotation_z_deg double precision not null default 0 check (rotation_z_deg between -360 and 360),
  scale double precision not null default 1 check (scale > 0 and scale <= 100),
  enabled boolean not null default true,
  notes text check (char_length(notes) <= 500),
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger avatar_registry_set_updated_at
  before update on public.avatar_registry
  for each row execute function public.set_updated_at();
