# Spacewire Officeverse

Spacewire Tech's private workspace: employee profiles, daily work reports, projects, a founder
dashboard, and a 3D office that the Blender-built scene and employee avatars plug into.

It lives next to the existing work in this repository and does not replace it:

| Folder | What it is |
| --- | --- |
| `../src`, `../index.html` | The original Vite + React Three Fiber office prototype |
| `../blender` | The Blender pipeline that builds the office scene (`office.blend`, `office-layout.json`) |
| `officeverse/` (this folder) | The Officeverse web app (Next.js) |

## Stack

Next.js 16 (App Router, TypeScript) · Tailwind CSS 4 · Supabase (Auth, Postgres with row-level
security, Storage) · React Three Fiber / three.js / drei · Lucide icons · zod.

## Setup

1. **Create a Supabase project.**
2. **Run the migrations** in `supabase/migrations/`, in file-name order: paste them into the SQL
   editor one by one, or link the project and run `npx supabase db push`.
3. **Auth settings** (Supabase → Authentication):
   - Keep **Confirm email** turned on. Invitations are only applied to a confirmed address.
   - **Site URL**: your app URL (e.g. `http://localhost:3000`).
   - **Redirect URLs**: add `<app URL>/auth/callback` and `<app URL>/auth/confirm`.
4. **Environment**: copy `.env.example` to `.env.local` and set:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (the publishable/anon key)
   - `NEXT_PUBLIC_SITE_URL`

   The service-role key is never used by this app. Don't add it.
5. **Install and run**: `npm install`, then `npm run dev`.
6. **First founder**: sign up with your company email, confirm it, then run this once in the SQL
   editor. It only works while no admin exists and cannot be called through the API:

   ```sql
   select public.bootstrap_first_admin('you@yourcompany.com');
   ```

7. **In the app**:
   - Admin → Settings: add your company email domain(s), check the time zone (default
     `Asia/Kolkata`) and the reporting rules.
   - Admin → Departments: adjust the starter teams.
   - Admin → People & access: invite or approve teammates.

## Accounts, roles and access

- **Sign-up** is limited to the company domains set in Settings. With no domain set, anyone can
  sign up but still needs approval. New accounts start as **pending** and can see only their
  own profile until approved.
- **Invitations** (Admin → People & access) pre-approve an email address with a role, department
  and title. The account becomes active as soon as that email address is confirmed. There's no
  manual approval step.
- **Roles**: `employee` and `admin` (Founder/Admin). Only an active admin can change a role or an
  account status. The database refuses self-promotion and refuses to remove the last active
  admin.

What each role can do:

| | Employee | Founder/Admin |
| --- | --- | --- |
| Own profile: name, picture, bio, skills, responsibilities, private contact details | edit | edit |
| Job title, department, manager, joining date, role, status | read | edit for anyone |
| Colleagues' private contact details | — | read |
| Own daily reports | create/edit (rules below) | create/edit (rules below) |
| Colleagues' submitted reports | read if Settings → visibility is "all employees" | read |
| Colleagues' drafts | — | read |
| Projects | read; edit if project owner | create/edit/manage members |
| Departments, settings, invitations, avatar registry | — | manage |

Every rule is enforced in Postgres (row-level security plus trigger guards), and checked again in
the server actions. Hiding a button is never the only protection.

## Daily reporting rules

- **One report per employee per day.** Multiple updates in a day are tasks inside the same
  report.
- **Dates:**
  - Future dates are refused.
  - Missing days can be back-filled up to *N* days (Settings, default 7).
  - "Today" is computed in the company time zone.
- **Drafts** are private to their author (admins can see them, clearly marked as drafts).
- **After submitting:**
  - A report stays editable for a window counted from its first submission (Settings, default
    24 h), then locks.
  - A submitted report can't go back to draft.
- **What the dashboards show:**
  - No report is shown as *not submitted*, never as "no work".
  - A submitted report with no tasks is shown as *submitted · no tasks recorded*.
  - A day off is shown as *day off*.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Route types + `tsc --noEmit` |
| `npm run db:test` | Applies the migrations to an in-process Postgres (PGlite) with stand-ins for Supabase's `auth`/`storage` schemas, and runs 62 security tests: sign-up and invitations, role escalation, field protection, private details, one-report-per-day, date window, edit lock, draft privacy, visibility setting, project permissions, storage folders, avatar registry, seats and avatar gender |
| `npm run db:bundle` | Writes `supabase/setup.sql` (all migrations in one file, for the SQL editor) |
| `npm run office:export` | Re-exports `public/office/office.glb` from `../blender/office.blend` and copies `office-layout.json` (needs Blender); add `-- --lightmap` to also bake the Cycles lighting ([details](docs/3D_INTEGRATION.md#baked-lighting-cycles-in-the-browser)) |

## Architecture

- **`src/app/(auth)`**: login, sign-up, password reset. **`src/app/(app)`**: everything behind
  sign-in.
- **`src/proxy.ts`** (Next 16's middleware) refreshes the Supabase session cookie and sends
  signed-out visitors to `/login`. It is an optimistic check only.
- **Access checks:**
  - `src/lib/auth.ts` checks the signed-in user and their profile on the server
    (`requireActiveViewer`, `requireAdmin`).
  - All data access goes through the user's own Supabase session, so row-level security applies
    to every query.
- **Server actions** (`src/app/actions/*`) validate input with zod (`src/lib/validation.ts`).
- **Saving a report** is one Postgres function (`save_daily_report`) that saves the report and
  its tasks atomically, with the caller's rights.
- **Files:**
  - Uploaded from the browser straight into private buckets with the user's session, under
    `<user id>/…` folders that storage policies enforce.
  - Read through short-lived signed URLs.
- **Rendering:** all pages render per request. Cache Components is not enabled because the whole
  app is per-user.
- **Database types:** written to match the migrations in `src/lib/database.types.ts`. Regenerate
  them with `npx supabase gen types typescript` once a project exists.

Details: [`docs/SCHEMA.md`](docs/SCHEMA.md) and [`docs/3D_INTEGRATION.md`](docs/3D_INTEGRATION.md).

## 3D office

`/office` is the founders' landing page: a third-person walk through the real office
(`public/office/office.glb`, exported from `../blender/office.blend`) where every employee sits
at the desk they picked on **My seat**, as a seated avatar of the gender they chose at sign-up.
The founder walks around as their own character (`public/avatars/founder.glb`, rigged and
animated by `../blender/rig_founder.py`): WASD / arrow keys, Shift to run, **L** to lock the mouse
for looking around. Clicking someone, or pressing **E** next to them, opens their profile with
today's report, recent updates and work history. Employees never need it; the server sends them to their
dashboard.

Details, controls and what's still open: [`docs/3D_INTEGRATION.md`](docs/3D_INTEGRATION.md).
