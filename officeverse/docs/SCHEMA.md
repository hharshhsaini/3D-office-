# Database schema

The source of truth is `supabase/migrations/`, applied in order:

| File | Contents |
| --- | --- |
| `…001_core_schema.sql` | enums, tables, indexes, `updated_at` triggers |
| `…002_functions_and_guards.sql` | role helpers, sign-up handling, field and edit-rule guards, `save_daily_report`, `bootstrap_first_admin` |
| `…003_row_level_security.sql` | privileges and RLS policies for every table |
| `…004_storage.sql` | private buckets and storage policies |
| `…005_initial_departments.sql` | starter departments (editable examples) |

`npm run db:test` applies all of them to an in-process Postgres and checks the security rules.

## Enums

| Enum | Values |
| --- | --- |
| `app_role` | `employee`, `admin` |
| `account_status` | `pending`, `active`, `suspended` |
| `report_status` | `draft`, `submitted` |
| `report_health` (a report's overall status) | `on_track`, `needs_attention`, `blocked`, `day_off` |
| `task_status` | `not_started`, `in_progress`, `completed`, `blocked` |
| `project_status` | `planned`, `active`, `on_hold`, `completed`, `archived` |
| `report_visibility` | `admins_only`, `all_employees` |

## Tables

**`company_settings`** has exactly one row:
- `company_name`
- `allowed_email_domains` (empty = unrestricted)
- `timezone`
- `report_visibility`
- `report_edit_window_hours` (0–168)
- `report_backfill_days` (0–60)

A trigger validates the time zone and normalises the domains.

**`departments`**:
- `name` (unique, case-insensitive)
- `description`
- `color` (`#rrggbb`)
- `sort_order`

**`profiles`**: one per `auth.users` row, created by the sign-up trigger.
- `work_email` (follows the sign-in email)
- `full_name`
- `avatar_path` (private bucket path, must be `<id>/…`)
- `job_title`
- `department_id → departments`
- `manager_id → profiles` (not self)
- `date_of_joining`
- `bio`
- `skills[]` (≤ 40)
- `responsibilities[]` (≤ 30)
- `role`
- `status`
- `approved_at`, `approved_by`

**`profile_private`**: personal and sensitive details, visible to the owner and admins only.
- `personal_email`
- `phone`
- `emergency_contact_name`, `emergency_contact_phone`
- `address`

**`invitations`**:
- `email`
- `role`
- `department_id`
- `job_title`
- `invited_by`
- `expires_at` (14 days)
- `accepted_at`, `accepted_by`
- `revoked_at`

Only one open invitation per email is allowed.

**`projects`**:
- `name` (unique)
- `description`
- `department_id`
- `owner_id`
- `status`
- `start_date`
- `deadline` (≥ start)
- `created_by`

**`project_members`**: primary key `(project_id, profile_id)`, plus `member_role` and `added_by`.

**`daily_reports`**: unique `(employee_id, report_date)`.
- `status`
- `overall_status`
- `summary` (work completed)
- `blockers`
- `plan_tomorrow`
- `links[]` (http(s) only, ≤ 20)
- `submitted_at` (set if and only if submitted)

**`work_tasks`**: tasks inside a report.
- `report_id`
- `employee_id` (copied from the report by trigger)
- `project_id → projects` (optional)
- `title`
- `description`
- `status`
- `minutes_spent` (0–1440, optional)
- `deliverable_url` (http(s), optional)
- `position`

**`report_attachments`**:
- `report_id`
- `employee_id`
- `storage_path` (must be `<employee>/<report>/<file>`)
- `file_name`
- `mime_type`
- `size_bytes` (≤ 20 MB)

**`avatar_registry`**: optional hand placement per employee (overrides their picked seat).
- `model_url` (empty = labelled placeholder until a model exists)
- `position_x/y/z` (metres, office frame: x east, y up, z south)
- `rotation_x/y/z_deg`
- `scale`
- `animation` (clip to loop), `seat_id` (for reference)
- `enabled`
- `notes`

**`seat_assignments`**: where people sit, picked by themselves on the office map.
- `seat_id` (primary key: one person per seat), a chair id from `office-layout.json`, e.g. `ve-1-02`
- `employee_id` (unique: one seat per person)
- `chosen_at`

`profiles.avatar_gender` (`male` / `female`, asked at sign-up) picks the 3D avatar.

Indexes cover:
- foreign keys
- the report date
- `(employee_id, report_date desc)`
- recent submissions
- tasks by project and by `(employee, status)`

## Functions

| Function | Callable by | Purpose |
| --- | --- | --- |
| `is_active_member()`, `is_admin()` | authenticated | Role checks used inside policies (security definer, read `profiles`) |
| `reports_visible_to_employees()`, `company_today()` | authenticated | Settings helpers |
| `signup_email_allowed(email)` | anon, authenticated | Domain check for the sign-up form |
| `save_daily_report(...)` | authenticated | Upserts the caller's report for a date and replaces its tasks in one transaction. Runs with the caller's rights, so RLS and the guards apply |
| `bootstrap_first_admin(email)` | SQL editor only | One-time promotion of the first founder |
| `apply_invitation`, `handle_new_user`, `handle_user_updated`, guards | triggers only | Not callable through the API |

Supabase grants EXECUTE on new functions to the API roles by default. Migration 003 revokes it
everywhere and grants back only the functions listed above. It also changes the default
privileges, so functions added later aren't exposed unless they are granted explicitly.

## Guards (triggers)

**`guard_profile_update`**
- Non-admins can change only their own name, picture, bio, skills and responsibilities.
- Admins can change job title, department, manager, joining date, role and status.
- Nobody can remove the last active admin, and `work_email` can't be edited.

**`guard_daily_report`**
- Covers own reports only, no future dates and the back-fill limit.
- Owner and date can't change.
- A submitted report can't return to draft.
- Submitted reports lock after the edit window, which counts from the first submission.

**`guard_report_item`** (tasks and attachments)
- An item must belong to the caller's report.
- That report must still be editable.

**`guard_attachment_path`**: the storage path must be inside `<employee>/<report>/`.

**`guard_company_settings`**: validates the time zone and the domains.

**Sign-up triggers on `auth.users`**
- Enforce the company domain.
- Create `profiles` and `profile_private`.
- Apply a matching open invitation once the email is confirmed.
- Keep `work_email` in sync with the sign-in email.

## Row-level security summary

| Table | Read | Write |
| --- | --- | --- |
| `company_settings` | signed-in users | admins |
| `departments` | active members | admins |
| `profiles` | own row always; active colleagues if you are active; everyone for admins | own row (guarded) or admins |
| `profile_private` | owner, admins | owner |
| `invitations` | admins | admins |
| `projects` | active members | admins create/delete; admins or owner update |
| `project_members` | active members | admins or project owner |
| `daily_reports` | own; admins; others' submitted reports when visibility is `all_employees` | own (active members), guarded; delete own drafts |
| `work_tasks`, `report_attachments` | with their report | report owner while editable |
| `avatar_registry` | active members | admins |
| `seat_assignments` | active members | your own seat (take, move, leave); admins any |

## Storage

| Bucket | Limits | Path | Read | Write |
| --- | --- | --- | --- | --- |
| `profile-pictures` (private) | 5 MB; JPEG/PNG/WebP | `<user id>/…` | active members (and the owner) | owner's folder |
| `report-attachments` (private) | 20 MB; images, PDF, Office, text, zip, mp4/mov | `<user id>/<report id>/…` | the owner, or anyone who may read the matching `report_attachments` row (so it follows report visibility) | owner's folder |
