import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ListChecks, Pencil, UserMinus, Users } from "lucide-react";
import { addProjectMember, removeProjectMember, updateProject } from "@/app/actions/projects";
import { AddMemberForm, ProjectForm } from "@/components/projects/project-form";
import { Avatar } from "@/components/ui/avatar";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";
import { ProjectStatusBadge, TaskStatusBadge } from "@/components/ui/status-badges";
import { isAdmin, requireActiveViewer } from "@/lib/auth";
import type { ReportStatus, TaskStatus } from "@/lib/database.types";
import { addDays, formatDay, formatMinutes, todayIn } from "@/lib/dates";
import { listActivePeople, listDepartments } from "@/lib/queries/people";
import { getCompanySettings } from "@/lib/settings";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Project" };

type UpdateRow = {
  id: string;
  title: string;
  status: TaskStatus;
  minutes_spent: number | null;
  deliverable_url: string | null;
  employee_id: string;
  report: { id: string; report_date: string; status: ReportStatus } | null;
};

export default async function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const viewer = await requireActiveViewer();
  const supabase = await createClient();
  const settings = await getCompanySettings();
  const since = addDays(todayIn(settings.timezone), -30);

  const { data: project } = await supabase.from("projects").select("*").eq("id", id).maybeSingle();
  if (!project) notFound();

  const [membersRes, people, departments, tasksRes] = await Promise.all([
    supabase.from("project_members").select("profile_id, member_role, added_at").eq("project_id", id).order("added_at"),
    listActivePeople(supabase),
    listDepartments(supabase),
    // only tasks in reports the viewer may read (row-level security)
    supabase
      .from("work_tasks")
      .select("id, title, status, minutes_spent, deliverable_url, employee_id, report:daily_reports!work_tasks_report_id_fkey(id, report_date, status)")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  const peopleMap = new Map(people.map((p) => [p.id, p]));
  const urls = await signedUrls(supabase, BUCKETS.avatars, people.map((p) => p.avatar_path));
  const members = membersRes.data ?? [];
  const canManage = isAdmin(viewer) || project.owner_id === viewer.userId;
  const owner = project.owner_id ? peopleMap.get(project.owner_id) : null;
  const department = departments.find((d) => d.id === project.department_id);

  const updates = ((tasksRes.data ?? []) as UpdateRow[]).filter((t) => t.report && t.report.report_date >= since);
  const byDate = new Map<string, UpdateRow[]>();
  for (const t of updates) {
    const d = t.report!.report_date;
    byDate.set(d, [...(byDate.get(d) ?? []), t]);
  }
  const dates = [...byDate.keys()].sort().reverse();
  const count = (s: TaskStatus) => updates.filter((t) => t.status === s).length;
  const minutes = updates.reduce((sum, t) => sum + (t.minutes_spent ?? 0), 0);

  const memberIds = new Set(members.map((m) => m.profile_id));
  const candidates = people.filter((p) => !memberIds.has(p.id)).map((p) => ({ id: p.id, name: p.full_name || "Unnamed" }));

  return (
    <>
      <PageHeader
        eyebrow={department?.name ?? "Project"}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {project.name} <ProjectStatusBadge status={project.status} />
          </span>
        }
        description={project.description ?? undefined}
        actions={
          <Link href="/projects" className={buttonClass("ghost")}>
            <ArrowLeft className="size-4" aria-hidden /> All projects
          </Link>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Completed (30 days)" value={count("completed")} tone="ok" />
        <StatTile label="In progress" value={count("in_progress")} tone="warn" />
        <StatTile label="Blocked" value={count("blocked")} tone={count("blocked") ? "bad" : "idle"} />
        <StatTile label="Time logged" value={formatMinutes(minutes) ?? "0m"} detail="from tasks with hours filled in" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title="Work updates" description="Tasks logged against this project in daily reports (last 30 days)." icon={<ListChecks className="size-4" />} />
          <CardBody>
            {dates.length === 0 ? (
              <EmptyState title="No updates yet">When someone logs a task against this project in their daily report, it shows up here.</EmptyState>
            ) : (
              <ol className="space-y-5">
                {dates.map((d) => (
                  <li key={d}>
                    <p className="mb-2 text-sm font-medium text-ink-400">{formatDay(d, { year: true })}</p>
                    <ul className="space-y-2">
                      {byDate.get(d)!.map((t) => {
                        const who = peopleMap.get(t.employee_id);
                        return (
                          <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-ink-800 bg-ink-850/60 px-3 py-2">
                            <Avatar size="xs" name={who?.full_name} src={who?.avatar_path ? urls[who.avatar_path] : null} />
                            <Link href={`/daily/${t.report!.id}`} className="min-w-0 flex-1 truncate text-sm hover:text-accent">
                              {t.title}
                            </Link>
                            <span className="text-xs text-ink-500">{who?.full_name ?? "Former member"}</span>
                            {t.minutes_spent != null ? <span className="font-mono text-xs text-ink-500">{formatMinutes(t.minutes_spent)}</span> : null}
                            <TaskStatusBadge status={t.status} />
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ol>
            )}
          </CardBody>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <dl className="divide-y divide-ink-800 text-sm">
                <div className="flex justify-between py-2"><dt className="text-ink-400">Owner</dt><dd>{owner?.full_name ?? <span className="text-ink-500">Not set</span>}</dd></div>
                <div className="flex justify-between py-2"><dt className="text-ink-400">Team</dt><dd>{department?.name ?? <span className="text-ink-500">Not set</span>}</dd></div>
                <div className="flex justify-between py-2"><dt className="text-ink-400">Start date</dt><dd>{project.start_date ? formatDay(project.start_date, { year: true }) : <span className="text-ink-500">Not set</span>}</dd></div>
                <div className="flex justify-between py-2"><dt className="text-ink-400">Deadline</dt><dd>{project.deadline ? formatDay(project.deadline, { year: true }) : <span className="text-ink-500">None</span>}</dd></div>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Members" description={`${members.length} people`} icon={<Users className="size-4" />} />
            <CardBody className="space-y-4">
              {members.length === 0 ? <p className="text-sm text-ink-500">No members yet.</p> : null}
              <ul className="space-y-2">
                {members.map((m) => {
                  const p = peopleMap.get(m.profile_id);
                  return (
                    <li key={m.profile_id} className="flex items-center gap-3">
                      <Avatar size="sm" name={p?.full_name} src={p?.avatar_path ? urls[p.avatar_path] : null} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/employees/${m.profile_id}`} className="block truncate text-sm hover:text-accent">
                          {p?.full_name ?? "Inactive account"}
                        </Link>
                        <p className="truncate text-xs text-ink-500">{m.member_role ?? p?.job_title ?? ""}</p>
                      </div>
                      {canManage ? (
                        <form action={removeProjectMember.bind(null, id, m.profile_id)}>
                          <button type="submit" className="rounded-md p-1.5 text-ink-500 hover:bg-ink-800 hover:text-bad" title="Remove from project">
                            <UserMinus className="size-4" aria-hidden />
                            <span className="sr-only">Remove {p?.full_name}</span>
                          </button>
                        </form>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {canManage ? <AddMemberForm action={addProjectMember.bind(null, id)} candidates={candidates} /> : null}
            </CardBody>
          </Card>

          {canManage ? (
            <details className="rounded-2xl border border-ink-700 bg-ink-900/90">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-sm font-medium text-ink-200">
                <Pencil className="size-4 text-accent" aria-hidden /> Edit project
              </summary>
              <div className="border-t border-ink-800 px-5 py-5">
                <ProjectForm
                  action={updateProject.bind(null, id)}
                  project={project}
                  departments={departments.map((d) => ({ id: d.id, name: d.name }))}
                  people={people.map((p) => ({ id: p.id, name: p.full_name || "Unnamed" }))}
                  submitLabel="Save project"
                />
              </div>
            </details>
          ) : null}
        </div>
      </div>
    </>
  );
}
