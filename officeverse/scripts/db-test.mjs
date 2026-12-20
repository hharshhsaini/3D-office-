/**
 * Database security tests: applies supabase/migrations/*.sql to an in-process
 * Postgres (PGlite) with minimal stand-ins for Supabase's `auth` and `storage`
 * schemas, then exercises the policies and guards as the `authenticated` role.
 *
 *   npm run db:test             (applies supabase/migrations/*.sql one by one)
 *   npm run db:test -- --bundle (applies the bundled supabase/setup.sql instead)
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const migrationsDir = join(root, 'supabase', 'migrations')

// What Supabase provides before any project migration runs (simplified).
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}',
    email_confirmed_at timestamptz,
    created_at timestamptz not null default now()
  );
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;

  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid,
    created_at timestamptz default now(),
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to authenticated;
  grant select on storage.buckets to authenticated;
  grant execute on function storage.foldername(text) to authenticated;
`

const db = new PGlite()
let passed = 0
const failures = []

async function check(name, fn) {
  try {
    await fn()
    passed++
    console.log(`  ok   ${name}`)
  } catch (err) {
    failures.push(name)
    console.log(`  FAIL ${name}\n       ${err.message}`)
  }
}

/** Run `fn(tx)` inside a transaction as the given user (role `authenticated`), then roll back unless `commit`. */
async function asUser(userId, fn, { commit = true } = {}) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ''])
    await tx.exec('set local role authenticated')
    const result = await fn(tx)
    if (!commit) await tx.rollback()
    return result
  })
}

async function expectError(promise, pattern) {
  try {
    await promise
  } catch (err) {
    if (pattern && !pattern.test(err.message)) throw new Error(`wrong error: ${err.message}`)
    return
  }
  throw new Error(`expected an error matching ${pattern}`)
}

function assertEqual(actual, expected, label = '') {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}

async function signUp(email, fullName, { confirmed = true } = {}) {
  const r = await db.query(
    `insert into auth.users (email, raw_user_meta_data, email_confirmed_at)
     values ($1, jsonb_build_object('full_name', $2::text), case when $3 then now() end) returning id`,
    [email, fullName, confirmed],
  )
  return r.rows[0].id
}

async function main() {
  await db.exec(SUPABASE_STUB)
  if (process.argv.includes('--bundle')) {
    // the one-paste file people run in the Supabase SQL editor
    await db.exec(readFileSync(join(root, 'supabase', 'setup.sql'), 'utf8'))
    console.log('applied supabase/setup.sql')
  } else {
    const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
    for (const f of files) {
      await db.exec(readFileSync(join(migrationsDir, f), 'utf8'))
    }
    console.log(`applied ${files.length} migrations`)
  }

  // ---------------------------------------------------------------- sign-up
  console.log('\nsign-up and approval')
  await db.exec(`update public.company_settings set allowed_email_domains = '{spacewire.tech}'`)

  await check('non-company email is rejected', () =>
    expectError(signUp('someone@gmail.com', 'Someone'), /company email/))

  const founder = await signUp('founder@spacewire.tech', 'Founder One')
  await check('new account starts pending', async () => {
    const r = await db.query(`select role, status from public.profiles where id = $1`, [founder])
    assertEqual(r.rows[0], { role: 'employee', status: 'pending' })
  })

  await check('API roles cannot call the bootstrap function', () =>
    expectError(asUser(founder, (tx) => tx.query(`select public.bootstrap_first_admin('founder@spacewire.tech')`)), /permission denied/))

  await check('API roles cannot call apply_invitation', () =>
    expectError(asUser(founder, (tx) => tx.query(`select public.apply_invitation($1, 'x@spacewire.tech')`, [founder])), /permission denied/))

  await db.query(`select public.bootstrap_first_admin('founder@spacewire.tech')`)
  await check('bootstrap makes the first founder an active admin', async () => {
    const r = await db.query(`select role, status from public.profiles where id = $1`, [founder])
    assertEqual(r.rows[0], { role: 'admin', status: 'active' })
  })
  await check('bootstrap refuses once an admin exists', () =>
    expectError(db.query(`select public.bootstrap_first_admin('founder@spacewire.tech')`), /already exists/))

  const tech = (await db.query(`select id from public.departments where name = 'Tech'`)).rows[0].id
  await asUser(founder, (tx) =>
    tx.query(`insert into public.invitations (email, role, department_id, job_title, invited_by) values ('dev@spacewire.tech', 'employee', $1, 'Developer', $2)`, [tech, founder]))

  const devUnconfirmed = await signUp('dev@spacewire.tech', 'Dev One', { confirmed: false })
  await check('an invitation is not applied before the email is confirmed', async () => {
    const r = await db.query(`select status from public.profiles where id = $1`, [devUnconfirmed])
    assertEqual(r.rows[0].status, 'pending')
  })
  await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [devUnconfirmed])
  const dev = devUnconfirmed
  await check('confirming the email applies the invitation', async () => {
    const r = await db.query(`select role, status, job_title, department_id from public.profiles where id = $1`, [dev])
    assertEqual(r.rows[0], { role: 'employee', status: 'active', job_title: 'Developer', department_id: tech })
  })

  const newbie = await signUp('newbie@spacewire.tech', 'New Person')

  // --------------------------------------------------------------- profiles
  console.log('\nprofiles')
  await check('a pending user sees only their own profile', async () => {
    const r = await asUser(newbie, (tx) => tx.query(`select id from public.profiles`))
    assertEqual(r.rows.map((x) => x.id), [newbie])
  })
  await check('an active employee sees active colleagues but not pending ones', async () => {
    const r = await asUser(dev, (tx) => tx.query(`select work_email from public.profiles order by work_email`))
    assertEqual(r.rows.map((x) => x.work_email), ['dev@spacewire.tech', 'founder@spacewire.tech'])
  })
  await check('an admin sees pending accounts too', async () => {
    const r = await asUser(founder, (tx) => tx.query(`select count(*)::int as n from public.profiles`))
    assertEqual(r.rows[0].n, 3)
  })
  await check('an employee cannot make themselves admin', () =>
    expectError(asUser(dev, (tx) => tx.query(`update public.profiles set role = 'admin' where id = $1`, [dev])), /founder\/admin/))
  await check('a pending user cannot activate themselves', () =>
    expectError(asUser(newbie, (tx) => tx.query(`update public.profiles set status = 'active' where id = $1`, [newbie])), /founder\/admin/))
  await check('an employee cannot change their own job title', () =>
    expectError(asUser(dev, (tx) => tx.query(`update public.profiles set job_title = 'CTO' where id = $1`, [dev])), /founder\/admin/))
  await check('an employee can edit their bio and skills', async () => {
    const r = await asUser(dev, (tx) =>
      tx.query(`update public.profiles set bio = 'Builds things', skills = '{TypeScript,Blender}' where id = $1 returning bio`, [dev]))
    assertEqual(r.rows.length, 1)
  })
  await check("an employee cannot edit a colleague's profile", async () => {
    const r = await asUser(dev, (tx) => tx.query(`update public.profiles set bio = 'hacked' where id = $1 returning id`, [founder]))
    assertEqual(r.rows.length, 0)
  })
  await check('the profile picture must live in the owner folder', () =>
    expectError(asUser(dev, (tx) => tx.query(`update public.profiles set avatar_path = $2 where id = $1`, [dev, `${founder}/x.png`])), /owner/))
  await check("private contact details are hidden from colleagues", async () => {
    await asUser(founder, (tx) => tx.query(`update public.profile_private set phone = '+91 99999' where profile_id = $1`, [founder]))
    const r = await asUser(dev, (tx) => tx.query(`select * from public.profile_private`))
    assertEqual(r.rows.map((x) => x.profile_id), [dev])
  })
  await check('an admin can read private contact details', async () => {
    const r = await asUser(founder, (tx) => tx.query(`select count(*)::int as n from public.profile_private`))
    assertEqual(r.rows[0].n, 3)
  })
  await check('an admin approves a pending account', async () => {
    const r = await asUser(founder, (tx) =>
      tx.query(`update public.profiles set status = 'active' where id = $1 returning approved_by`, [newbie]))
    assertEqual(r.rows[0].approved_by, founder)
  })
  await check('the last active admin cannot demote themselves', () =>
    expectError(asUser(founder, (tx) => tx.query(`update public.profiles set role = 'employee' where id = $1`, [founder])), /At least one/))
  await check('nobody can create profiles through the API', () =>
    expectError(asUser(dev, (tx) => tx.query(`insert into public.profiles (id, work_email) values (gen_random_uuid(), 'x@spacewire.tech')`)), /permission denied/))

  // ---------------------------------------------------------------- reports
  console.log('\ndaily reports')
  const tasks = JSON.stringify([
    { title: 'Office scene lighting', status: 'completed', minutes_spent: 120, deliverable_url: 'https://example.com/render.png' },
    { title: 'Reception desk', status: 'in_progress' },
  ])
  let reportId
  await check('an employee saves a draft with tasks', async () => {
    const r = await asUser(dev, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today(), 'Did things', null, 'More things', 'on_track', '{}', $1::jsonb, false) as id`, [tasks]))
    reportId = r.rows[0].id
    const t = await db.query(`select count(*)::int as n, min(employee_id::text) as e from public.work_tasks where report_id = $1`, [reportId])
    assertEqual(t.rows[0], { n: 2, e: dev })
  })
  await check('saving again updates the same report (no duplicate)', async () => {
    const one = JSON.stringify([{ title: 'Only task', status: 'blocked' }])
    const r = await asUser(dev, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today(), 'Updated', 'Waiting on assets', null, 'blocked', '{}', $1::jsonb, false) as id`, [one]))
    assertEqual(r.rows[0].id, reportId)
    const t = await db.query(`select title from public.work_tasks where report_id = $1`, [reportId])
    assertEqual(t.rows.map((x) => x.title), ['Only task'])
  })
  await check('a second report for the same date is rejected', () =>
    expectError(asUser(dev, (tx) =>
      tx.query(`insert into public.daily_reports (employee_id, report_date) values ($1, public.company_today())`, [dev])), /daily_reports_one_per_day/))
  await check('reports cannot be dated in the future', () =>
    expectError(asUser(dev, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today() + 1, 'x', null, null, 'on_track', '{}', '[]', false)`)), /future/))
  await check('reports older than the backfill window are rejected', () =>
    expectError(asUser(dev, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today() - 30, 'x', null, null, 'on_track', '{}', '[]', false)`)), /older than/))
  await check('invalid deliverable links are rejected', () =>
    expectError(asUser(dev, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today(), 'x', null, null, 'on_track', '{}', $1::jsonb, false)`,
        [JSON.stringify([{ title: 'Bad link', status: 'completed', deliverable_url: 'javascript:alert(1)' }])])), /check constraint/))
  await check("colleagues cannot see a draft", async () => {
    const r = await asUser(newbie, (tx) => tx.query(`select id from public.daily_reports`))
    assertEqual(r.rows.length, 0)
  })
  await check('a pending (unapproved) account cannot create reports', async () => {
    const pending = await signUp('pending@spacewire.tech', 'Still Pending')
    await expectError(asUser(pending, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today(), 'x', null, null, 'on_track', '{}', '[]', false)`)), /row-level security/)
  })
  await check("an employee cannot edit a colleague's report", async () => {
    const r = await asUser(newbie, (tx) => tx.query(`update public.daily_reports set summary = 'x' where id = $1 returning id`, [reportId]))
    assertEqual(r.rows.length, 0)
  })
  await check("an employee cannot add tasks to a colleague's report", () =>
    expectError(asUser(newbie, (tx) =>
      tx.query(`insert into public.work_tasks (report_id, employee_id, title) values ($1, $2, 'sneaky')`, [reportId, newbie])), /own reports/))

  await asUser(dev, (tx) =>
    tx.query(`select public.save_daily_report(public.company_today(), 'Final', null, null, 'on_track', '{}', $1::jsonb, true)`, [tasks]))
  await check('submitting sets the submission time', async () => {
    const r = await db.query(`select status, submitted_at is not null as has_time from public.daily_reports where id = $1`, [reportId])
    assertEqual(r.rows[0], { status: 'submitted', has_time: true })
  })
  await check('colleagues read submitted reports when the company shares them', async () => {
    const r = await asUser(newbie, (tx) => tx.query(`select count(*)::int as n from public.work_tasks`))
    assertEqual(r.rows[0].n, 2)
  })
  await check('with "admins only" visibility colleagues see nothing', async () => {
    await db.exec(`update public.company_settings set report_visibility = 'admins_only'`)
    const r = await asUser(newbie, (tx) => tx.query(`select id from public.daily_reports`))
    const a = await asUser(founder, (tx) => tx.query(`select id from public.daily_reports`))
    await db.exec(`update public.company_settings set report_visibility = 'all_employees'`)
    assertEqual([r.rows.length, a.rows.length], [0, 1])
  })
  await check('a submitted report can be edited inside the window', async () => {
    const r = await asUser(dev, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today(), 'Typo fixed', null, null, 'on_track', '{}', $1::jsonb, false) as id`, [tasks]))
    assertEqual(r.rows[0].id, reportId)
    const s = await db.query(`select status from public.daily_reports where id = $1`, [reportId])
    assertEqual(s.rows[0].status, 'submitted')
  })
  await check('a submitted report cannot go back to draft', () =>
    expectError(asUser(dev, (tx) => tx.query(`update public.daily_reports set status = 'draft' where id = $1`, [reportId])), /back to draft/))

  await db.query(`update public.daily_reports set submitted_at = now() - interval '25 hours' where id = $1`, [reportId])
  await check('after the window the report is locked', () =>
    expectError(asUser(dev, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today(), 'Late edit', null, null, 'on_track', '{}', '[]', false)`)), /locked/))
  await check('after the window its tasks are locked too', () =>
    expectError(asUser(dev, (tx) => tx.query(`update public.work_tasks set title = 'changed' where report_id = $1`, [reportId])), /locked/))
  await check('submitted reports cannot be deleted', async () => {
    const r = await asUser(dev, (tx) => tx.query(`delete from public.daily_reports where id = $1 returning id`, [reportId]))
    assertEqual(r.rows.length, 0)
  })

  // ---------------------------------------------------------------- projects
  console.log('\nprojects')
  await check('employees cannot create projects', () =>
    expectError(asUser(dev, (tx) => tx.query(`insert into public.projects (name) values ('Rogue')`)), /row-level security/))
  let projectId
  await check('admins create projects and add members', async () => {
    const r = await asUser(founder, (tx) =>
      tx.query(`insert into public.projects (name, owner_id, created_by) values ('Officeverse', $1, $2) returning id`, [dev, founder]))
    projectId = r.rows[0].id
    await asUser(founder, (tx) => tx.query(`insert into public.project_members (project_id, profile_id) values ($1, $2)`, [projectId, newbie]))
  })
  await check('the project owner may edit their project', async () => {
    const r = await asUser(dev, (tx) => tx.query(`update public.projects set description = 'mine' where id = $1 returning id`, [projectId]))
    assertEqual(r.rows.length, 1)
  })
  await check('other employees cannot edit it', async () => {
    const r = await asUser(newbie, (tx) => tx.query(`update public.projects set description = 'theirs' where id = $1 returning id`, [projectId]))
    assertEqual(r.rows.length, 0)
  })

  // ---------------------------------------------------------------- storage
  console.log('\nstorage')
  await check('users upload profile pictures into their own folder only', async () => {
    await asUser(dev, (tx) => tx.query(`insert into storage.objects (bucket_id, name) values ('profile-pictures', $1)`, [`${dev}/me.png`]))
    await expectError(asUser(dev, (tx) =>
      tx.query(`insert into storage.objects (bucket_id, name) values ('profile-pictures', $1)`, [`${founder}/me.png`])), /row-level security/)
  })
  await check("attachments are readable only with their report", async () => {
    const draft = await asUser(newbie, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today(), 'Mine', null, null, 'on_track', '{}', '[]', false) as id`))
    const rid = draft.rows[0].id
    const path = `${newbie}/${rid}/notes.pdf`
    await asUser(newbie, async (tx) => {
      await tx.query(`insert into storage.objects (bucket_id, name) values ('report-attachments', $1)`, [path])
      await tx.query(`insert into public.report_attachments (report_id, employee_id, storage_path, file_name) values ($1, $2, $3, 'notes.pdf')`, [rid, newbie, path])
    })
    const before = await asUser(dev, (tx) => tx.query(`select name from storage.objects where bucket_id = 'report-attachments'`))
    await asUser(newbie, (tx) =>
      tx.query(`select public.save_daily_report(public.company_today(), 'Mine', null, null, 'on_track', '{}', '[]', true)`))
    const after = await asUser(dev, (tx) => tx.query(`select name from storage.objects where bucket_id = 'report-attachments'`))
    assertEqual([before.rows.length, after.rows.length], [0, 1])
  })
  await check('attachment rows must point into the owner/report folder', () =>
    expectError(asUser(newbie, async (tx) => {
      const r = await tx.query(`select id from public.daily_reports where employee_id = $1`, [newbie])
      await tx.query(`insert into public.report_attachments (report_id, employee_id, storage_path, file_name) values ($1, $2, 'elsewhere/x.pdf', 'x.pdf')`, [r.rows[0].id, newbie])
    }), /Attachment path/))

  // --------------------------------------------------------------- avatars
  console.log('\navatar registry')
  await check('employees cannot place avatars', () =>
    expectError(asUser(dev, (tx) =>
      tx.query(`insert into public.avatar_registry (employee_id, model_url) values ($1, '/avatars/dev.glb')`, [dev])), /row-level security/))
  await check('admins place avatars and members read them', async () => {
    await asUser(founder, (tx) =>
      tx.query(`insert into public.avatar_registry (employee_id, model_url, position_x, position_z) values ($1, '/avatars/dev.glb', 8.2, 4.1)`, [dev]))
    const r = await asUser(newbie, (tx) => tx.query(`select model_url from public.avatar_registry`))
    assertEqual(r.rows.length, 1)
  })
  await check('admins place an employee before their model exists (placeholder)', async () => {
    await asUser(founder, (tx) =>
      tx.query(`insert into public.avatar_registry (employee_id, seat_id, animation, position_x, position_z) values ($1, 'workspace-03', 'Idle', 6.3, 1.2)`, [newbie]))
    const r = await asUser(dev, (tx) => tx.query(`select model_url, seat_id from public.avatar_registry where employee_id = $1`, [newbie]))
    assertEqual(r.rows[0].model_url, null)
    assertEqual(r.rows[0].seat_id, 'workspace-03')
  })
  await check('employees cannot move avatars, not even their own', async () => {
    await asUser(dev, (tx) => tx.query(`update public.avatar_registry set position_x = 0 where employee_id = $1`, [dev]))
    const r = await asUser(founder, (tx) => tx.query(`select position_x from public.avatar_registry where employee_id = $1`, [dev]))
    assertEqual(r.rows[0].position_x, 8.2)
  })

  // --------------------------------------------------------------- seats and avatar gender
  console.log('\nseats and avatar gender')
  await check('sign-up stores the avatar gender (and ignores anything else)', async () => {
    const r = await db.query(
      `insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values
         ('she@spacewire.tech', '{"full_name":"She","avatar_gender":"female"}', now()),
         ('odd@spacewire.tech', '{"full_name":"Odd","avatar_gender":"robot"}', now())
       returning id`,
    )
    const p = await db.query(`select avatar_gender from public.profiles where id = any($1) order by work_email desc`, [r.rows.map((x) => x.id)])
    assertEqual(p.rows.map((x) => x.avatar_gender), ['female', null])
  })
  await check('employees set their own avatar gender, not anyone else\'s', async () => {
    await asUser(dev, (tx) => tx.query(`update public.profiles set avatar_gender = 'male' where id = $1`, [dev]))
    await asUser(dev, (tx) => tx.query(`update public.profiles set avatar_gender = 'male' where id = $1`, [newbie]))
    const r = await db.query(`select id, avatar_gender from public.profiles where id = any($1)`, [[dev, newbie]])
    assertEqual(Object.fromEntries(r.rows.map((x) => [x.id, x.avatar_gender])), { [dev]: 'male', [newbie]: null })
  })
  await check('an employee takes a free seat', () => asUser(dev, (tx) => tx.query(`insert into public.seat_assignments (seat_id, employee_id) values ('ve-1-01', $1)`, [dev])))
  await check('a taken seat cannot be taken again', () =>
    expectError(asUser(newbie, (tx) => tx.query(`insert into public.seat_assignments (seat_id, employee_id) values ('ve-1-01', $1)`, [newbie])), /duplicate key|unique/))
  await check('nobody takes a seat for someone else', () =>
    expectError(asUser(newbie, (tx) => tx.query(`insert into public.seat_assignments (seat_id, employee_id) values ('ve-1-03', $1)`, [dev])), /row-level security|duplicate key/))
  await check('a pending account cannot take a seat', async () => {
    const pending = await signUp('waiting@spacewire.tech', 'Waiting')
    await expectError(asUser(pending, (tx) => tx.query(`insert into public.seat_assignments (seat_id, employee_id) values ('ve-1-04', $1)`, [pending])), /row-level security/)
  })
  await check('members see who sits where', async () => {
    const r = await asUser(newbie, (tx) => tx.query(`select seat_id, employee_id from public.seat_assignments`))
    assertEqual(r.rows, [{ seat_id: 've-1-01', employee_id: dev }])
  })
  await check('an employee moves to another seat', async () => {
    await asUser(dev, (tx) => tx.query(`update public.seat_assignments set seat_id = 've-1-02' where employee_id = $1`, [dev]))
    const r = await db.query(`select seat_id from public.seat_assignments where employee_id = $1`, [dev])
    assertEqual(r.rows[0].seat_id, 've-1-02')
  })
  await check('colleagues cannot move or remove someone\'s seat', async () => {
    await asUser(newbie, (tx) => tx.query(`update public.seat_assignments set seat_id = 've-2-01' where employee_id = $1`, [dev]))
    await asUser(newbie, (tx) => tx.query(`delete from public.seat_assignments where employee_id = $1`, [dev]))
    const r = await db.query(`select seat_id from public.seat_assignments where employee_id = $1`, [dev])
    assertEqual(r.rows[0]?.seat_id, 've-1-02')
  })
  await check('a seat cannot be handed to someone else', () =>
    expectError(asUser(dev, (tx) => tx.query(`update public.seat_assignments set employee_id = $2 where employee_id = $1`, [dev, newbie])), /handed|row-level security/))
  await check('admins can clear a seat', async () => {
    await asUser(founder, (tx) => tx.query(`delete from public.seat_assignments where employee_id = $1`, [dev]))
    const r = await db.query(`select count(*)::int as n from public.seat_assignments`)
    assertEqual(r.rows[0].n, 0)
  })

  // ---------------------------------------------------------------- onboarding
  console.log('\njoining: role and manager')
  const joiner = await signUp('joiner@spacewire.tech', 'Joiner')
  await check('a pending joiner can list active colleagues as managers (not themselves)', async () => {
    const r = await asUser(joiner, (tx) => tx.query(`select id from public.manager_choices()`))
    const ids = r.rows.map((x) => x.id)
    if (!ids.includes(founder) || ids.includes(joiner)) throw new Error(`unexpected list ${JSON.stringify(ids)}`)
  })
  await check('anonymous visitors cannot list managers', () =>
    expectError(db.transaction(async (tx) => {
      await tx.exec('set local role anon')
      await tx.query(`select * from public.manager_choices()`)
    }), /permission denied/))
  await check('a joiner sets their own title and manager once', async () => {
    const r = await asUser(joiner, (tx) =>
      tx.query(`update public.profiles set job_title = 'Video editor', manager_id = $2, responsibilities = '{Edit reels}' where id = $1 returning job_title, manager_id`, [joiner, founder]))
    assertEqual(r.rows[0], { job_title: 'Video editor', manager_id: founder })
  })
  await check('after that, only a founder can change the title', () =>
    expectError(asUser(joiner, (tx) => tx.query(`update public.profiles set job_title = 'Head of video' where id = $1`, [joiner])), /founder\/admin/))
  await check('after that, only a founder can change the manager', () =>
    expectError(asUser(joiner, (tx) => tx.query(`update public.profiles set manager_id = $2 where id = $1`, [joiner, dev])), /founder\/admin/))
  await check('the manager must be an active colleague', async () => {
    const other = await signUp('other@spacewire.tech', 'Other')
    await expectError(asUser(other, (tx) => tx.query(`update public.profiles set manager_id = $2 where id = $1`, [other, joiner])), /active team/)
  })

  console.log(`\n${passed} passed, ${failures.length} failed`)
  if (failures.length) process.exitCode = 1
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
