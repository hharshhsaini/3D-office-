-- Spacewire Officeverse: helper functions, sign-up handling and server-side guards.
-- Guards run as triggers, so the rules hold no matter which client writes the row.
-- A missing auth.uid() means a trusted server context (SQL editor, service role).

-- ---------------------------------------------------------------------------
-- Role helpers used by row-level security policies
-- ---------------------------------------------------------------------------
create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.status = 'active'
  )
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.status = 'active' and p.role = 'admin'
  )
$$;

create or replace function public.reports_visible_to_employees()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.report_visibility = 'all_employees' from public.company_settings s where s.id
$$;

-- today's date in the company time zone
create or replace function public.company_today()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone s.timezone)::date from public.company_settings s where s.id
$$;

-- lets the sign-up form check the email domain before calling Supabase Auth
create or replace function public.signup_email_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when cardinality(s.allowed_email_domains) = 0 then true
    else lower(split_part(btrim(p_email), '@', 2)) = any (s.allowed_email_domains)
  end
  from public.company_settings s
  where s.id
$$;

-- ---------------------------------------------------------------------------
-- Company settings validation
-- ---------------------------------------------------------------------------
create or replace function public.guard_company_settings()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform now() at time zone new.timezone; -- raises for an unknown time zone
  new.allowed_email_domains := coalesce(array(
    select distinct lower(btrim(d)) from unnest(new.allowed_email_domains) as d where btrim(d) <> ''
  ), '{}');
  if exists (
    select 1 from unnest(new.allowed_email_domains) as d
    where d !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
  ) then
    raise exception 'Invalid email domain in the allowed list' using errcode = '22023';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger company_settings_guard
  before insert or update on public.company_settings
  for each row execute function public.guard_company_settings();

-- ---------------------------------------------------------------------------
-- Sign-up: every auth user gets a profile. New accounts stay "pending" until
-- an admin approves them, unless an open invitation exists for the email, in
-- which case the invitation is applied once the email address is confirmed.
-- ---------------------------------------------------------------------------
create or replace function public.apply_invitation(p_user_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite public.invitations%rowtype;
begin
  select * into v_invite
  from public.invitations i
  where lower(i.email) = lower(btrim(p_email))
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  order by i.created_at desc
  limit 1;

  if v_invite.id is null then
    return;
  end if;

  update public.profiles p
  set role = v_invite.role,
      status = 'active',
      department_id = coalesce(p.department_id, v_invite.department_id),
      job_title = coalesce(p.job_title, v_invite.job_title),
      approved_at = now(),
      approved_by = v_invite.invited_by
  where p.id = p_user_id and p.status = 'pending';

  update public.invitations
  set accepted_at = now(), accepted_by = p_user_id
  where id = v_invite.id;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(new.email));
begin
  if v_email is null or v_email = '' then
    raise exception 'An email address is required' using errcode = '22023';
  end if;
  if not public.signup_email_allowed(v_email) then
    raise exception 'Sign-up is limited to company email addresses' using errcode = '22023';
  end if;

  insert into public.profiles (id, work_email, full_name)
  values (new.id, v_email, left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120));

  insert into public.profile_private (profile_id) values (new.id);

  -- only a confirmed email address may claim an invitation
  if new.email_confirmed_at is not null then
    perform public.apply_invitation(new.id, v_email);
  end if;
  return new;
end;
$$;

create or replace function public.handle_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    if not public.signup_email_allowed(new.email) then
      raise exception 'Only company email addresses are allowed' using errcode = '22023';
    end if;
    update public.profiles set work_email = lower(btrim(new.email)) where id = new.id;
  end if;
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    perform public.apply_invitation(new.id, new.email);
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger on_auth_user_updated
  after update of email, email_confirmed_at on auth.users
  for each row execute function public.handle_user_updated();

-- ---------------------------------------------------------------------------
-- Profiles: employees edit only their own professional basics; role, status,
-- title, department, manager and joining date belong to founders/admins.
-- ---------------------------------------------------------------------------
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  new.id := old.id;
  new.created_at := old.created_at;

  if new.avatar_path is not null and new.avatar_path not like old.id::text || '/%' then
    raise exception 'Profile picture must be stored in the owner''s folder' using errcode = '22023';
  end if;

  if v_uid is null then
    return new; -- trusted server context
  end if;

  if new.work_email is distinct from old.work_email then
    raise exception 'The work email follows the sign-in email and cannot be edited here' using errcode = '42501';
  end if;

  if public.is_admin() then
    if old.role = 'admin' and old.status = 'active'
       and (new.role <> 'admin' or new.status <> 'active')
       and not exists (
         select 1 from public.profiles p
         where p.role = 'admin' and p.status = 'active' and p.id <> old.id
       ) then
      raise exception 'At least one active founder/admin is required' using errcode = '42501';
    end if;
    if new.status = 'active' and old.status <> 'active' then
      new.approved_at := now();
      new.approved_by := v_uid;
    else
      new.approved_at := old.approved_at;
      new.approved_by := old.approved_by;
    end if;
    return new;
  end if;

  if v_uid <> old.id then
    raise exception 'You can only edit your own profile' using errcode = '42501';
  end if;

  if new.role is distinct from old.role
     or new.status is distinct from old.status
     or new.job_title is distinct from old.job_title
     or new.department_id is distinct from old.department_id
     or new.manager_id is distinct from old.manager_id
     or new.date_of_joining is distinct from old.date_of_joining
     or new.approved_at is distinct from old.approved_at
     or new.approved_by is distinct from old.approved_by then
    raise exception 'Only a founder/admin can change this field' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- ---------------------------------------------------------------------------
-- Daily reports: own reports only, no future dates, limited backfill, and a
-- submitted report locks after the configured edit window.
-- ---------------------------------------------------------------------------
create or replace function public.guard_daily_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_settings public.company_settings%rowtype;
  v_today date;
begin
  select * into v_settings from public.company_settings where id;
  v_today := (now() at time zone v_settings.timezone)::date;

  if tg_op = 'INSERT' then
    if v_uid is not null and new.employee_id <> v_uid then
      raise exception 'You can only create your own reports' using errcode = '42501';
    end if;
    if new.report_date > v_today then
      raise exception 'Reports cannot be created for future dates' using errcode = '22023';
    end if;
    if v_uid is not null and new.report_date < v_today - v_settings.report_backfill_days then
      raise exception 'Reports older than % days cannot be created', v_settings.report_backfill_days using errcode = '22023';
    end if;
    new.submitted_at := case when new.status = 'submitted' then now() end;
    return new;
  end if;

  if new.employee_id <> old.employee_id or new.report_date <> old.report_date then
    raise exception 'A report''s owner and date cannot be changed' using errcode = '42501';
  end if;

  if v_uid is not null then
    if old.employee_id <> v_uid then
      raise exception 'You can only edit your own reports' using errcode = '42501';
    end if;
    if old.status = 'submitted' then
      if new.status = 'draft' then
        raise exception 'A submitted report cannot be moved back to draft' using errcode = '42501';
      end if;
      if now() > old.submitted_at + make_interval(hours => v_settings.report_edit_window_hours) then
        raise exception 'This report is locked: submitted reports can be edited for % hours', v_settings.report_edit_window_hours
          using errcode = '42501';
      end if;
    end if;
  end if;

  -- trusted server context may set the submission time explicitly (data fixes)
  if v_uid is null and new.status = 'submitted' and new.submitted_at is not null then
    return new;
  end if;
  -- the edit window always counts from the first submission
  if new.status = 'submitted' and old.status = 'draft' then
    new.submitted_at := now();
  elsif new.status = 'submitted' then
    new.submitted_at := coalesce(old.submitted_at, now());
  else
    new.submitted_at := null;
  end if;
  return new;
end;
$$;

create trigger daily_reports_guard
  before insert or update on public.daily_reports
  for each row execute function public.guard_daily_report();

-- Tasks and attachments follow their report: same owner, same edit rules.
create or replace function public.guard_report_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_report public.daily_reports%rowtype;
  v_hours integer;
  v_report_id uuid;
begin
  if tg_op = 'UPDATE' and new.report_id <> old.report_id then
    raise exception 'Items cannot be moved between reports' using errcode = '42501';
  end if;
  v_report_id := case when tg_op = 'DELETE' then old.report_id else new.report_id end;

  select * into v_report from public.daily_reports where id = v_report_id;
  if not found then
    if tg_op = 'DELETE' then
      return old; -- the report itself is being deleted (cascade)
    end if;
    raise exception 'Report not found' using errcode = '23503';
  end if;

  if v_uid is not null then
    if v_report.employee_id <> v_uid then
      raise exception 'You can only change your own reports' using errcode = '42501';
    end if;
    if v_report.status = 'submitted' then
      select report_edit_window_hours into v_hours from public.company_settings where id;
      if now() > v_report.submitted_at + make_interval(hours => v_hours) then
        raise exception 'This report is locked: submitted reports can be edited for % hours', v_hours using errcode = '42501';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  new.employee_id := v_report.employee_id;
  return new;
end;
$$;

create trigger work_tasks_guard
  before insert or update or delete on public.work_tasks
  for each row execute function public.guard_report_item();

create trigger report_attachments_guard
  before insert or update or delete on public.report_attachments
  for each row execute function public.guard_report_item();

create or replace function public.guard_attachment_path()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.storage_path not like new.employee_id::text || '/' || new.report_id::text || '/%' then
    raise exception 'Attachment path must be "<employee>/<report>/<file>"' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- runs after report_attachments_guard (alphabetical), once employee_id is set
create trigger report_attachments_path_guard
  before insert or update on public.report_attachments
  for each row execute function public.guard_attachment_path();

-- ---------------------------------------------------------------------------
-- Save a whole daily report (header + tasks) atomically. Runs with the
-- caller's rights, so row-level security and the guards above all apply.
-- p_tasks: [{ id?, title, description?, project_id?, status, minutes_spent?, deliverable_url? }]
-- ---------------------------------------------------------------------------
create or replace function public.save_daily_report(
  p_report_date date,
  p_summary text,
  p_blockers text,
  p_plan_tomorrow text,
  p_overall_status public.report_health,
  p_links text[],
  p_tasks jsonb,
  p_submit boolean
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_status public.report_status;
  v_task jsonb;
  v_task_id uuid;
  v_keep uuid[] := '{}';
  v_pos integer := 0;
  v_tasks jsonb := coalesce(p_tasks, '[]'::jsonb);
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(v_tasks) <> 'array' then
    raise exception 'Tasks must be a list' using errcode = '22023';
  end if;
  if jsonb_array_length(v_tasks) > 30 then
    raise exception 'A report can have at most 30 tasks' using errcode = '22023';
  end if;

  select r.id, r.status into v_id, v_status
  from public.daily_reports r
  where r.employee_id = v_uid and r.report_date = p_report_date
  for update;

  if v_id is null then
    insert into public.daily_reports (employee_id, report_date, status, overall_status, summary, blockers, plan_tomorrow, links)
    values (
      v_uid, p_report_date,
      case when p_submit then 'submitted' else 'draft' end::public.report_status,
      coalesce(p_overall_status, 'on_track'),
      nullif(btrim(p_summary), ''), nullif(btrim(p_blockers), ''), nullif(btrim(p_plan_tomorrow), ''),
      coalesce(p_links, '{}')
    )
    returning id into v_id;
  else
    update public.daily_reports
    set status = case when p_submit or v_status = 'submitted' then 'submitted' else 'draft' end::public.report_status,
        overall_status = coalesce(p_overall_status, 'on_track'),
        summary = nullif(btrim(p_summary), ''),
        blockers = nullif(btrim(p_blockers), ''),
        plan_tomorrow = nullif(btrim(p_plan_tomorrow), ''),
        links = coalesce(p_links, '{}')
    where id = v_id;
  end if;

  for v_task in select value from jsonb_array_elements(v_tasks) loop
    v_task_id := nullif(v_task ->> 'id', '')::uuid;
    if v_task_id is not null and exists (select 1 from public.work_tasks t where t.id = v_task_id and t.report_id = v_id) then
      update public.work_tasks
      set title = btrim(v_task ->> 'title'),
          description = nullif(btrim(v_task ->> 'description'), ''),
          project_id = nullif(v_task ->> 'project_id', '')::uuid,
          status = coalesce(nullif(v_task ->> 'status', ''), 'in_progress')::public.task_status,
          minutes_spent = nullif(v_task ->> 'minutes_spent', '')::integer,
          deliverable_url = nullif(btrim(v_task ->> 'deliverable_url'), ''),
          position = v_pos
      where id = v_task_id;
    else
      insert into public.work_tasks (report_id, employee_id, project_id, title, description, status, minutes_spent, deliverable_url, position)
      values (
        v_id, v_uid,
        nullif(v_task ->> 'project_id', '')::uuid,
        btrim(v_task ->> 'title'),
        nullif(btrim(v_task ->> 'description'), ''),
        coalesce(nullif(v_task ->> 'status', ''), 'in_progress')::public.task_status,
        nullif(v_task ->> 'minutes_spent', '')::integer,
        nullif(btrim(v_task ->> 'deliverable_url'), ''),
        v_pos
      )
      returning id into v_task_id;
    end if;
    v_keep := v_keep || v_task_id;
    v_pos := v_pos + 1;
  end loop;

  delete from public.work_tasks t where t.report_id = v_id and not (t.id = any (v_keep));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- One-time bootstrap: promote the first founder. Run from the SQL editor
-- (it is not callable through the API): select public.bootstrap_first_admin('you@company.com');
-- ---------------------------------------------------------------------------
create or replace function public.bootstrap_first_admin(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles where role = 'admin' and status = 'active') then
    raise exception 'An active founder/admin already exists; use the app to manage roles';
  end if;
  update public.profiles
  set role = 'admin', status = 'active', approved_at = now()
  where lower(work_email) = lower(btrim(p_email));
  if not found then
    raise exception 'No profile found for %; sign up with that email first', p_email;
  end if;
end;
$$;
