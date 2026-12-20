import type { AccountStatus, AppRole, ProjectStatus, ReportHealth, ReportStatus, TaskStatus } from "@/lib/database.types";

export type Tone = "ok" | "warn" | "bad" | "info" | "idle" | "accent";

export const TASK_STATUS: Record<TaskStatus, { label: string; tone: Tone }> = {
  not_started: { label: "Not started", tone: "idle" },
  in_progress: { label: "In progress", tone: "warn" },
  completed: { label: "Completed", tone: "ok" },
  blocked: { label: "Blocked", tone: "bad" },
};
export const TASK_STATUS_ORDER: TaskStatus[] = ["not_started", "in_progress", "completed", "blocked"];

export const REPORT_HEALTH: Record<ReportHealth, { label: string; tone: Tone; hint: string }> = {
  on_track: { label: "On track", tone: "ok", hint: "Work is moving as planned" },
  needs_attention: { label: "Needs attention", tone: "warn", hint: "Something may slip without help" },
  blocked: { label: "Blocked", tone: "bad", hint: "Work cannot continue without help" },
  day_off: { label: "Day off / leave", tone: "idle", hint: "Not working today" },
};
export const REPORT_HEALTH_ORDER: ReportHealth[] = ["on_track", "needs_attention", "blocked", "day_off"];

export const REPORT_STATUS: Record<ReportStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "info" },
  submitted: { label: "Submitted", tone: "ok" },
};

export const PROJECT_STATUS: Record<ProjectStatus, { label: string; tone: Tone }> = {
  planned: { label: "Planned", tone: "info" },
  active: { label: "Active", tone: "accent" },
  on_hold: { label: "On hold", tone: "warn" },
  completed: { label: "Completed", tone: "ok" },
  archived: { label: "Archived", tone: "idle" },
};
export const PROJECT_STATUS_ORDER: ProjectStatus[] = ["planned", "active", "on_hold", "completed", "archived"];

export const ROLE_LABEL: Record<AppRole, string> = { employee: "Employee", admin: "Founder / Admin" };

export const ACCOUNT_STATUS: Record<AccountStatus, { label: string; tone: Tone }> = {
  pending: { label: "Awaiting approval", tone: "warn" },
  active: { label: "Active", tone: "ok" },
  suspended: { label: "Suspended", tone: "bad" },
};
