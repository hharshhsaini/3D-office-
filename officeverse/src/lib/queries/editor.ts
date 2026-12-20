import "server-only";
import type { EditorReport } from "@/components/reports/types";
import type { ReportWithItems } from "./reports";

/** Report + signed attachment URLs in the serializable shape the editor and viewer use. */
export function toEditorReport(report: ReportWithItems, attachmentUrls: Record<string, string>): EditorReport {
  return {
    id: report.id,
    status: report.status,
    overall_status: report.overall_status,
    summary: report.summary,
    blockers: report.blockers,
    plan_tomorrow: report.plan_tomorrow,
    links: report.links,
    submitted_at: report.submitted_at,
    updated_at: report.updated_at,
    tasks: report.work_tasks.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      project_id: t.project_id,
      status: t.status,
      minutes_spent: t.minutes_spent,
      deliverable_url: t.deliverable_url,
    })),
    attachments: report.report_attachments.map((a) => ({
      id: a.id,
      file_name: a.file_name,
      mime_type: a.mime_type,
      size_bytes: a.size_bytes,
      url: attachmentUrls[a.storage_path] ?? null,
    })),
  };
}
