"use server";

import { revalidatePath } from "next/cache";
import { requireActiveViewer } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { BUCKETS } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { reportSchema, type ReportInput } from "@/lib/validation";

export type SaveReportResult = {
  ok: boolean;
  message: string;
  reportId?: string;
  issues?: { path: string; message: string }[];
};

function revalidateReports() {
  for (const path of ["/daily", "/daily/history", "/dashboard", "/admin", "/directory"]) revalidatePath(path);
}

/** Saves the whole report (header + tasks) in one database transaction. */
export async function saveDailyReport(input: ReportInput): Promise<SaveReportResult> {
  const viewer = await requireActiveViewer();
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Some fields need attention.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  }
  const r = parsed.data;
  const supabase = await createClient();
  if (r.submit && !r.summary && r.tasks.length === 0 && r.overall_status !== "day_off") {
    // a report can be just files (a screenshot of the day's work)
    const { data: existing } = await supabase
      .from("daily_reports")
      .select("id")
      .eq("employee_id", viewer.userId)
      .eq("report_date", r.report_date)
      .maybeSingle();
    const { count } = existing
      ? await supabase.from("report_attachments").select("id", { count: "exact", head: true }).eq("report_id", existing.id)
      : { count: 0 };
    if (!count) return { ok: false, message: "Write a message or attach a file before submitting." };
  }

  const { data, error } = await supabase.rpc("save_daily_report", {
    p_report_date: r.report_date,
    p_summary: r.summary,
    p_blockers: r.blockers,
    p_plan_tomorrow: r.plan_tomorrow,
    p_overall_status: r.overall_status,
    p_links: r.links,
    p_tasks: r.tasks.map((t) => ({
      id: t.id || null,
      title: t.title,
      description: t.description,
      project_id: t.project_id || null,
      status: t.status,
      minutes_spent: t.minutes_spent,
      deliverable_url: t.deliverable_url,
    })),
    p_submit: r.submit,
  });
  if (error) return { ok: false, message: friendlyError(error, "Could not save the report. Please try again.") };

  revalidateReports();
  return { ok: true, message: r.submit ? "Report submitted." : "Draft saved.", reportId: data };
}

const ATTACHMENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "video/mp4",
  "video/quicktime",
]);

/** Records a file the browser already uploaded to "<user>/<report>/<file>" in the attachments bucket. */
export async function addReportAttachment(input: {
  reportId: string;
  path: string;
  fileName: string;
  mimeType: string;
  size: number;
}): Promise<{ ok: boolean; message?: string }> {
  const viewer = await requireActiveViewer();
  const supabase = await createClient();
  const prefix = `${viewer.userId}/${input.reportId}/`;
  const valid =
    input.path.startsWith(prefix) &&
    !input.path.includes("..") &&
    input.fileName.length > 0 &&
    input.fileName.length <= 255 &&
    ATTACHMENT_TYPES.has(input.mimeType) &&
    input.size > 0 &&
    input.size <= 20 * 1024 * 1024;
  if (!valid) {
    await supabase.storage.from(BUCKETS.attachments).remove([input.path]);
    return { ok: false, message: "That file type or size is not allowed (max 20 MB)." };
  }
  const { error } = await supabase.from("report_attachments").insert({
    report_id: input.reportId,
    employee_id: viewer.userId,
    storage_path: input.path,
    file_name: input.fileName,
    mime_type: input.mimeType,
    size_bytes: input.size,
  });
  if (error) {
    await supabase.storage.from(BUCKETS.attachments).remove([input.path]);
    return { ok: false, message: friendlyError(error) };
  }
  revalidateReports();
  return { ok: true };
}

export async function removeReportAttachment(id: string): Promise<{ ok: boolean; message?: string }> {
  const viewer = await requireActiveViewer();
  const supabase = await createClient();
  const { data: row } = await supabase.from("report_attachments").select("storage_path, employee_id").eq("id", id).maybeSingle();
  if (!row || row.employee_id !== viewer.userId) return { ok: false, message: "Attachment not found." };
  const { error } = await supabase.from("report_attachments").delete().eq("id", id);
  if (error) return { ok: false, message: friendlyError(error) };
  await supabase.storage.from(BUCKETS.attachments).remove([row.storage_path]);
  revalidateReports();
  return { ok: true };
}
