import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Department, ReportHealth, ReportStatus, TaskStatus } from "@/lib/database.types";
import { listActivePeople, listDepartments, type PersonSummary } from "./people";

export type DayTask = { id: string; title: string; status: TaskStatus; project_id: string | null; description: string | null };
export type DayReport = {
  id: string;
  employee_id: string;
  status: ReportStatus;
  overall_status: ReportHealth;
  summary: string | null;
  blockers: string | null;
  submitted_at: string | null;
  updated_at: string;
  work_tasks: DayTask[];
};

/** "missing" means no report exists for the day: it says nothing about whether work happened. */
export type DayState = "submitted" | "draft" | "missing";

export type TeamMemberDay = { person: PersonSummary; state: DayState; report: DayReport | null };

export type TaskCounts = Record<TaskStatus, number>;
const zero = (): TaskCounts => ({ not_started: 0, in_progress: 0, completed: 0, blocked: 0 });

export type DepartmentProgress = {
  department: Pick<Department, "id" | "name" | "color"> | null;
  members: number;
  submitted: number;
  drafts: number;
  tasks: TaskCounts;
};

export type TeamDay = {
  date: string;
  members: TeamMemberDay[];
  departments: Department[];
  activeCount: number;
  submittedCount: number;
  draftCount: number;
  missingCount: number;
  /** from submitted reports only: drafts are unfinished */
  tasks: TaskCounts;
  blockedTasks: { member: TeamMemberDay; task: DayTask }[];
  attention: TeamMemberDay[];
  byDepartment: DepartmentProgress[];
};

/**
 * Everyone's report status for one day. Called with an admin's session, row-level security lets
 * it read every report; with anyone else's it would only see what they may see.
 */
export async function loadTeamDay(supabase: ServerSupabase, date: string): Promise<TeamDay> {
  const [people, departments, reportsRes] = await Promise.all([
    listActivePeople(supabase),
    listDepartments(supabase),
    supabase
      .from("daily_reports")
      .select("id, employee_id, status, overall_status, summary, blockers, submitted_at, updated_at, work_tasks(id, title, status, project_id, description)")
      .eq("report_date", date),
  ]);
  if (reportsRes.error) throw new Error(`Could not load reports: ${reportsRes.error.message}`);
  const reports = new Map((reportsRes.data as DayReport[]).map((r) => [r.employee_id, r]));

  const members: TeamMemberDay[] = people.map((person) => {
    const report = reports.get(person.id) ?? null;
    return { person, report, state: report ? (report.status === "submitted" ? "submitted" : "draft") : "missing" };
  });

  const tasks = zero();
  const blockedTasks: TeamDay["blockedTasks"] = [];
  for (const m of members) {
    if (m.state !== "submitted" || !m.report) continue;
    for (const t of m.report.work_tasks) {
      tasks[t.status]++;
      if (t.status === "blocked") blockedTasks.push({ member: m, task: t });
    }
  }

  const attention = members.filter(
    (m) => m.state === "submitted" && m.report && (m.report.overall_status === "blocked" || m.report.overall_status === "needs_attention" || Boolean(m.report.blockers)),
  );

  const groups = new Map<string, DepartmentProgress>();
  const deptMap = new Map(departments.map((d) => [d.id, d]));
  for (const m of members) {
    const key = m.person.department_id ?? "none";
    if (!groups.has(key)) {
      const d = m.person.department_id ? deptMap.get(m.person.department_id) : null;
      groups.set(key, { department: d ? { id: d.id, name: d.name, color: d.color } : null, members: 0, submitted: 0, drafts: 0, tasks: zero() });
    }
    const g = groups.get(key)!;
    g.members++;
    if (m.state === "submitted") {
      g.submitted++;
      for (const t of m.report!.work_tasks) g.tasks[t.status]++;
    } else if (m.state === "draft") g.drafts++;
  }
  const order = new Map(departments.map((d, i) => [d.id, i]));
  const byDepartment = [...groups.values()].sort(
    (a, b) => (a.department ? order.get(a.department.id) ?? 999 : 1000) - (b.department ? order.get(b.department.id) ?? 999 : 1000),
  );

  return {
    date,
    members,
    departments,
    activeCount: members.length,
    submittedCount: members.filter((m) => m.state === "submitted").length,
    draftCount: members.filter((m) => m.state === "draft").length,
    missingCount: members.filter((m) => m.state === "missing").length,
    tasks,
    blockedTasks,
    attention,
    byDepartment,
  };
}

export type RecentUpdate = {
  id: string;
  employee_id: string;
  report_date: string;
  overall_status: ReportHealth;
  summary: string | null;
  submitted_at: string | null;
  work_tasks: { status: TaskStatus }[];
};

export async function loadRecentUpdates(supabase: ServerSupabase, limit = 8, excludeEmployee?: string): Promise<RecentUpdate[]> {
  let q = supabase
    .from("daily_reports")
    .select("id, employee_id, report_date, overall_status, summary, submitted_at, work_tasks(status)")
    .eq("status", "submitted")
    .order("submitted_at", { ascending: false })
    .limit(limit);
  if (excludeEmployee) q = q.neq("employee_id", excludeEmployee);
  const { data, error } = await q;
  if (error) throw new Error(`Could not load recent updates: ${error.message}`);
  return (data ?? []) as RecentUpdate[];
}
