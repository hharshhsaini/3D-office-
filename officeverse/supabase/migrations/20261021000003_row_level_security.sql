-- Spacewire Officeverse: row-level security. Every app table is private:
-- anonymous visitors get nothing, pending/suspended accounts see only their own
-- profile, and the guards in the previous migration enforce field-level rules.

alter table public.company_settings enable row level security;
alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.profile_private enable row level security;
alter table public.invitations enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.daily_reports enable row level security;
alter table public.work_tasks enable row level security;
alter table public.report_attachments enable row level security;
alter table public.avatar_registry enable row level security;

-- ---------------------------------------------------------------------------
-- Privileges: Supabase's default privileges grant everything to the API roles,
-- including EXECUTE on every function (e.g. apply_invitation would let a user
-- activate themselves). Start from nothing and grant back only what is needed.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
-- functions added by later migrations are not callable through the API unless granted
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant select, update on public.company_settings to authenticated;
grant select, insert, update, delete on public.departments to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.profile_private to authenticated;
grant select, insert, update, delete on public.invitations to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.project_members to authenticated;
grant select, insert, update, delete on public.daily_reports to authenticated;
grant select, insert, update, delete on public.work_tasks to authenticated;
grant select, insert, delete on public.report_attachments to authenticated;
grant select, insert, update, delete on public.avatar_registry to authenticated;

grant execute on function public.signup_email_allowed(text) to anon, authenticated;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.reports_visible_to_employees() to authenticated;
grant execute on function public.company_today() to authenticated;
grant execute on function public.valid_http_urls(text[]) to authenticated;
grant execute on function public.save_daily_report(date, text, text, text, public.report_health, text[], jsonb, boolean) to authenticated;
-- bootstrap_first_admin, apply_invitation and the trigger functions stay
-- server-only: no API role can call them.

-- ---------------------------------------------------------------------------
-- company_settings
-- ---------------------------------------------------------------------------
create policy "settings: signed-in users read"
  on public.company_settings for select to authenticated
  using (true);

create policy "settings: admins update"
  on public.company_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- departments
-- ---------------------------------------------------------------------------
create policy "departments: members read"
  on public.departments for select to authenticated
  using (public.is_active_member());

create policy "departments: admins insert"
  on public.departments for insert to authenticated
  with check (public.is_admin());

create policy "departments: admins update"
  on public.departments for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "departments: admins delete"
  on public.departments for delete to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- profiles: everyone reads their own row (also while pending); active members
-- read active colleagues; admins read everyone. No inserts or deletes through
-- the API: profiles are created by the sign-up trigger.
-- ---------------------------------------------------------------------------
create policy "profiles: read own, active colleagues, or as admin"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or (status = 'active' and public.is_active_member())
    or public.is_admin()
  );

create policy "profiles: update own or as admin"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());

-- ---------------------------------------------------------------------------
-- profile_private: the employee and admins only
-- ---------------------------------------------------------------------------
create policy "private profile: owner or admin reads"
  on public.profile_private for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_admin());

create policy "private profile: owner inserts"
  on public.profile_private for insert to authenticated
  with check (profile_id = (select auth.uid()));

create policy "private profile: owner updates"
  on public.profile_private for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- invitations: admins only
-- ---------------------------------------------------------------------------
create policy "invitations: admins manage"
  on public.invitations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- projects and members: members read; admins manage; owners edit their own
-- project and its membership
-- ---------------------------------------------------------------------------
create policy "projects: members read"
  on public.projects for select to authenticated
  using (public.is_active_member());

create policy "projects: admins create"
  on public.projects for insert to authenticated
  with check (public.is_admin());

create policy "projects: admins or owner update"
  on public.projects for update to authenticated
  using (public.is_admin() or (owner_id = (select auth.uid()) and public.is_active_member()))
  with check (public.is_admin() or (owner_id = (select auth.uid()) and public.is_active_member()));

create policy "projects: admins delete"
  on public.projects for delete to authenticated
  using (public.is_admin());

create policy "project members: members read"
  on public.project_members for select to authenticated
  using (public.is_active_member());

create policy "project members: admins or owner add"
  on public.project_members for insert to authenticated
  with check (
    public.is_admin()
    or exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid()) and public.is_active_member()
    )
  );

create policy "project members: admins or owner update"
  on public.project_members for update to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
  )
  with check (
    public.is_admin()
    or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
  );

create policy "project members: admins or owner remove"
  on public.project_members for delete to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- daily_reports: write only your own; read your own, everything as admin, and
-- colleagues' submitted reports when the company shares them (never drafts)
-- ---------------------------------------------------------------------------
create policy "reports: read own, shared submitted, or as admin"
  on public.daily_reports for select to authenticated
  using (
    employee_id = (select auth.uid())
    or public.is_admin()
    or (status = 'submitted' and public.is_active_member() and public.reports_visible_to_employees())
  );

create policy "reports: create own"
  on public.daily_reports for insert to authenticated
  with check (employee_id = (select auth.uid()) and public.is_active_member());

create policy "reports: update own"
  on public.daily_reports for update to authenticated
  using (employee_id = (select auth.uid()) and public.is_active_member())
  with check (employee_id = (select auth.uid()));

create policy "reports: delete own drafts"
  on public.daily_reports for delete to authenticated
  using (employee_id = (select auth.uid()) and status = 'draft');

-- ---------------------------------------------------------------------------
-- work_tasks and report_attachments: readable with their report, writable by
-- the report's owner while the report is editable
-- ---------------------------------------------------------------------------
create policy "tasks: read with report"
  on public.work_tasks for select to authenticated
  using (exists (select 1 from public.daily_reports r where r.id = report_id));

create policy "tasks: owner inserts"
  on public.work_tasks for insert to authenticated
  with check (employee_id = (select auth.uid()) and public.is_active_member());

create policy "tasks: owner updates"
  on public.work_tasks for update to authenticated
  using (employee_id = (select auth.uid()) and public.is_active_member())
  with check (employee_id = (select auth.uid()));

create policy "tasks: owner deletes"
  on public.work_tasks for delete to authenticated
  using (employee_id = (select auth.uid()) and public.is_active_member());

create policy "attachments: read with report"
  on public.report_attachments for select to authenticated
  using (exists (select 1 from public.daily_reports r where r.id = report_id));

create policy "attachments: owner inserts"
  on public.report_attachments for insert to authenticated
  with check (employee_id = (select auth.uid()) and public.is_active_member());

create policy "attachments: owner deletes"
  on public.report_attachments for delete to authenticated
  using (employee_id = (select auth.uid()) and public.is_active_member());

-- ---------------------------------------------------------------------------
-- avatar_registry: members read (the 3D office needs it); admins manage
-- ---------------------------------------------------------------------------
create policy "avatars: members read"
  on public.avatar_registry for select to authenticated
  using (public.is_active_member());

create policy "avatars: admins insert"
  on public.avatar_registry for insert to authenticated
  with check (public.is_admin());

create policy "avatars: admins update"
  on public.avatar_registry for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "avatars: admins delete"
  on public.avatar_registry for delete to authenticated
  using (public.is_admin());
