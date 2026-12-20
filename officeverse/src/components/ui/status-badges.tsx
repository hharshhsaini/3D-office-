import type { ProjectStatus, ReportHealth, ReportStatus, TaskStatus } from "@/lib/database.types";
import { PROJECT_STATUS, REPORT_HEALTH, REPORT_STATUS, TASK_STATUS } from "@/lib/labels";
import { Badge } from "./badge";

export const TaskStatusBadge = ({ status }: { status: TaskStatus }) => <Badge tone={TASK_STATUS[status].tone} dot>{TASK_STATUS[status].label}</Badge>;
// reports no longer ask for a status (it defaults to on track), so only a deliberate one shows
export const ReportHealthBadge = ({ status }: { status: ReportHealth }) =>
  status === "on_track" ? null : <Badge tone={REPORT_HEALTH[status].tone}>{REPORT_HEALTH[status].label}</Badge>;
export const ReportStatusBadge = ({ status }: { status: ReportStatus }) => <Badge tone={REPORT_STATUS[status].tone}>{REPORT_STATUS[status].label}</Badge>;
export const ProjectStatusBadge = ({ status }: { status: ProjectStatus }) => <Badge tone={PROJECT_STATUS[status].tone}>{PROJECT_STATUS[status].label}</Badge>;
