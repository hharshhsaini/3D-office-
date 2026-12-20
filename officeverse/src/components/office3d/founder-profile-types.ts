import type { AppRole, ProjectStatus, ReportHealth, TaskStatus } from "@/lib/database.types";

/**
 * What the founder sees after clicking an employee in the 3D office. Built from the database on
 * every request (GET /api/office/employees/<id>); only submitted reports carry content, a draft
 * only shows that one was started.
 */
export type FounderTask = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  project: { id: string; name: string } | null;
  minutes: number | null;
  deliverableUrl: string | null;
};

export type FounderAttachment = { id: string; name: string; sizeBytes: number | null; mimeType: string | null; url: string | null };

export type FounderReport = {
  id: string;
  date: string;
  submittedAt: string;
  updatedAt: string;
  overall: ReportHealth;
  summary: string | null;
  blockers: string | null;
  planTomorrow: string | null;
  links: string[];
  tasks: FounderTask[];
  attachments: FounderAttachment[];
};

export type FounderHistoryDay = { date: string; state: "submitted" | "draft"; reportId: string; submittedAt: string | null };

export type FounderProfile = {
  person: {
    id: string;
    name: string;
    photoUrl: string | null;
    jobTitle: string | null;
    department: { name: string; color: string | null } | null;
    manager: { id: string; name: string } | null;
    role: AppRole;
    email: string;
    joinedOn: string | null;
    bio: string | null;
    responsibilities: string[];
    skills: string[];
  };
  projects: { id: string; name: string; status: ProjectStatus; memberRole: string | null; owner: boolean }[];
  timezone: string;
  today: string;
  todayState: "submitted" | "draft" | "missing";
  /** when today's draft was last saved (its content stays private until submitted) */
  draftUpdatedAt: string | null;
  latestSubmitted: { date: string; submittedAt: string } | null;
  /** submitted reports in the history window, newest first */
  reports: FounderReport[];
  /** every report in the window, submitted or draft, newest first */
  history: FounderHistoryDay[];
  historyDays: number;
  loadedAt: string;
};
