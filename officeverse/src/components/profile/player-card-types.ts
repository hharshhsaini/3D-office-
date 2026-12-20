import type { AccountStatus, AppRole, ProjectStatus, ReportHealth, ReportStatus, TaskStatus } from "@/lib/database.types";

/** Serializable data for the game-lobby profile (server page and 3D overlay). */
export type PlayerTask = { id: string; title: string; status: TaskStatus; project: string | null };

export type PlayerCardData = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  department: { name: string; color: string | null } | null;
  role: AppRole;
  status: AccountStatus;
  manager: { id: string; name: string } | null;
  dateOfJoining: string | null;
  bio: string | null;
  skills: string[];
  responsibilities: string[];
  workEmail: string;
  avatarModelUrl: string | null;
  projects: { id: string; name: string; status: ProjectStatus }[];
  today: string;
  /** false when company policy keeps this person's reports from the viewer */
  reportsVisible: boolean;
  todayReport: { id: string; status: ReportStatus; overall: ReportHealth; summary: string | null; taskCount: number } | null;
  latestReport: { id: string; date: string; status: ReportStatus; blockers: string | null; tasks: PlayerTask[] } | null;
  recent: { id: string; date: string; overall: ReportHealth; summary: string | null; completed: number; total: number }[];
  history: Record<string, { id: string; status: ReportStatus }>;
  stats: { reports30: number; tasksDone30: number; projects: number };
  privateDetails: {
    personalEmail: string | null;
    phone: string | null;
    emergencyName: string | null;
    emergencyPhone: string | null;
    address: string | null;
  } | null;
  isSelf: boolean;
  viewerIsAdmin: boolean;
};
