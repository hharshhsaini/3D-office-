import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { CompanySettings, DailyReport, ReportAttachment, TaskStatus, WorkTask } from "@/lib/database.types";

export type ReportWithItems = DailyReport & { work_tasks: WorkTask[]; report_attachments: ReportAttachment[] };

const REPORT_WITH_ITEMS = "*, work_tasks(*), report_attachments(*)";

function sortItems(report: ReportWithItems): ReportWithItems {
  report.work_tasks.sort((a, b) => a.position - b.position);
  report.report_attachments.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return report;
}

export async function getOwnReportForDate(supabase: ServerSupabase, userId: string, date: string): Promise<ReportWithItems | null> {
  const { data, error } = await supabase
    .from("daily_reports")
    .select(REPORT_WITH_ITEMS)
    .eq("employee_id", userId)
    .eq("report_date", date)
    .maybeSingle();
  if (error) throw new Error(`Could not load the report: ${error.message}`);
  return data ? sortItems(data as ReportWithItems) : null;
}

export async function getReportById(supabase: ServerSupabase, id: string): Promise<ReportWithItems | null> {
  const { data, error } = await supabase.from("daily_reports").select(REPORT_WITH_ITEMS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the report: ${error.message}`);
  return data ? sortItems(data as ReportWithItems) : null;
}

export type EditState =
  | { mode: "new" }
  | { mode: "draft" }
  | { mode: "submitted-editable"; locksAt: string }
  | { mode: "locked"; lockedAt: string };

/** Mirrors the database guard: drafts are editable; submitted reports until the window closes. */
export function editState(report: Pick<DailyReport, "status" | "submitted_at"> | null, settings: CompanySettings, now = Date.now()): EditState {
  if (!report) return { mode: "new" };
  if (report.status === "draft" || !report.submitted_at) return { mode: "draft" };
  const locksAt = new Date(Date.parse(report.submitted_at) + settings.report_edit_window_hours * 3_600_000).toISOString();
  return now < Date.parse(locksAt) ? { mode: "submitted-editable", locksAt } : { mode: "locked", lockedAt: locksAt };
}

export function countTasks(tasks: Pick<WorkTask, "status">[]): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = { not_started: 0, in_progress: 0, completed: 0, blocked: 0 };
  for (const t of tasks) counts[t.status]++;
  return counts;
}

export type ProjectOption = { id: string; name: string };

/** Projects people can log work against (not archived/completed). */
export async function listSelectableProjects(supabase: ServerSupabase): Promise<ProjectOption[]> {
  const { data, error } = await supabase.from("projects").select("id, name").in("status", ["planned", "active", "on_hold"]).order("name");
  if (error) throw new Error(`Could not load projects: ${error.message}`);
  return data ?? [];
}
