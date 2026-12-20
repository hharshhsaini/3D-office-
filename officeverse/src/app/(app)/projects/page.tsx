import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, FolderKanban, Plus, Users } from "lucide-react";
import { createProject } from "@/app/actions/projects";
import { ProjectForm } from "@/components/projects/project-form";
import { Avatar } from "@/components/ui/avatar";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ProjectStatusBadge } from "@/components/ui/status-badges";
import { isAdmin, requireActiveViewer } from "@/lib/auth";
import type { ProjectStatus } from "@/lib/database.types";
import { formatDay } from "@/lib/dates";
import { PROJECT_STATUS, PROJECT_STATUS_ORDER } from "@/lib/labels";
import { listActivePeople, listDepartments } from "@/lib/queries/people";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Projects" };

const OPEN: ProjectStatus[] = ["planned", "active", "on_hold"];

export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const viewer = await requireActiveViewer();
  const admin = isAdmin(viewer);
  const params = await searchParams;
  const status = typeof params.status === "string" && (params.status === "all" || PROJECT_STATUS_ORDER.includes(params.status as ProjectStatus)) ? params.status : "open";
  const dept = typeof params.department === "string" ? params.department : "";
  const onlyMine = params.mine === "1";

  const supabase = await createClient();
  let query = supabase
    .from("projects")
    .select("*, project_members(profile_id)")
    .order("status")
    .order("name");
  if (status === "open") query = query.in("status", OPEN);
  else if (status !== "all") query = query.eq("status", status as ProjectStatus);
  if (dept) query = query.eq("department_id", dept);

  const [{ data: projects, error }, departments, people] = await Promise.all([query, listDepartments(supabase), listActivePeople(supabase)]);
  if (error) throw new Error(`Could not load projects: ${error.message}`);
  const deptMap = new Map(departments.map((d) => [d.id, d]));
  const peopleMap = new Map(people.map((p) => [p.id, p]));
  const urls = await signedUrls(supabase, BUCKETS.avatars, people.map((p) => p.avatar_path));
  const mine = new Set((projects ?? []).filter((p) => p.owner_id === viewer.userId || p.project_members.some((m) => m.profile_id === viewer.userId)).map((p) => p.id));
  const shown = (projects ?? []).filter((p) => !onlyMine || mine.has(p.id));

  const filters: { key: string; label: string }[] = [
    { key: "open", label: "Open" },
    ...PROJECT_STATUS_ORDER.map((s) => ({ key: s, label: PROJECT_STATUS[s].label })),
    { key: "all", label: "All" },
  ];
  const href = (s: string, mineOnly = onlyMine) => `/projects?status=${s}${dept ? `&department=${dept}` : ""}${mineOnly ? "&mine=1" : ""}`;

  return (
    <>
      <PageHeader title="Projects" description="What the company is working on, who owns it, and who's on it." />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        {filters.map((f) => (
          <Link key={f.key} href={href(f.key)} className={cn("rounded-full border px-3 py-1 text-sm", status === f.key ? "border-accent bg-accent/10 text-accent" : "border-ink-700 text-ink-400 hover:text-ink-100")}>
            {f.label}
          </Link>
        ))}
        <Link href={href(status, !onlyMine)} className={cn("rounded-full border px-3 py-1 text-sm", onlyMine ? "border-accent bg-accent/10 text-accent" : "border-ink-700 text-ink-400 hover:text-ink-100")}>
          My projects
        </Link>
        <form className="ml-auto" action="/projects">
          <input type="hidden" name="status" value={status} />
          {onlyMine ? <input type="hidden" name="mine" value="1" /> : null}
          <select name="department" defaultValue={dept} className="h-9 rounded-lg border border-ink-700 bg-ink-850 px-2 text-sm text-ink-200" aria-label="Filter by department">
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button type="submit" className={buttonClass("ghost", "sm", "ml-1")}>
            Filter
          </button>
        </form>
      </div>

      {admin ? (
        <details className="group mb-6 rounded-2xl border border-ink-700 bg-ink-900/90">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-sm font-medium text-accent">
            <Plus className="size-4" aria-hidden /> New project
          </summary>
          <div className="border-t border-ink-800 px-5 py-5">
            <ProjectForm
              action={createProject}
              departments={departments.map((d) => ({ id: d.id, name: d.name }))}
              people={people.map((p) => ({ id: p.id, name: p.full_name || "Unnamed" }))}
              submitLabel="Create project"
            />
          </div>
        </details>
      ) : null}

      {!shown.length ? (
        <EmptyState icon={<FolderKanban className="size-8" />} title="No projects here yet">
          {admin ? "Create the first project above." : "Founders/admins add projects. Check back soon."}
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => {
            const d = p.department_id ? deptMap.get(p.department_id) : null;
            const owner = p.owner_id ? peopleMap.get(p.owner_id) : null;
            return (
              <Link key={p.id} href={`/projects/${p.id}`} className="group">
                <Card className="h-full transition-colors group-hover:border-ink-500">
                  <CardHeader
                    title={<span className="group-hover:text-accent">{p.name}</span>}
                    description={d ? <span style={{ color: d.color ?? undefined }}>{d.name}</span> : "No department"}
                    action={<ProjectStatusBadge status={p.status} />}
                  />
                  <CardBody className="space-y-3">
                    {p.description ? <p className="line-clamp-2 text-sm text-ink-400">{p.description}</p> : null}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-400">
                      {owner ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Avatar size="xs" name={owner.full_name} src={owner.avatar_path ? urls[owner.avatar_path] : null} />
                          {owner.full_name}
                        </span>
                      ) : null}
                      <span className="inline-flex items-center gap-1">
                        <Users className="size-3.5" aria-hidden /> {p.project_members.length}
                      </span>
                      {p.deadline ? (
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="size-3.5" aria-hidden /> due {formatDay(p.deadline, { weekday: false, year: true })}
                        </span>
                      ) : null}
                      {mine.has(p.id) ? <span className="text-accent">You&apos;re on this</span> : null}
                    </div>
                  </CardBody>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
