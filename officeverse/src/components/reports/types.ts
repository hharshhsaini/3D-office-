import type { ReportHealth, ReportStatus, TaskStatus } from "@/lib/database.types";

/** Serializable shapes passed from server pages to the report client components. */
export type EditorTask = {
  id: string;
  title: string;
  description: string | null;
  project_id: string | null;
  status: TaskStatus;
  minutes_spent: number | null;
  deliverable_url: string | null;
};

export type EditorAttachment = {
  id: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  url: string | null;
};

export type EditorReport = {
  id: string;
  status: ReportStatus;
  overall_status: ReportHealth;
  summary: string | null;
  blockers: string | null;
  plan_tomorrow: string | null;
  links: string[];
  submitted_at: string | null;
  updated_at: string;
  tasks: EditorTask[];
  attachments: EditorAttachment[];
};

export type EditorMode =
  | { mode: "new" }
  | { mode: "draft" }
  | { mode: "submitted-editable"; locksAt: string }
  | { mode: "locked"; lockedAt: string };
