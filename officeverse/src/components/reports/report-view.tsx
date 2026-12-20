import Link from "next/link";
import { AlertTriangle, ExternalLink, Link2, ListChecks, Paperclip, Sunrise } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ReportHealthBadge, ReportStatusBadge, TaskStatusBadge } from "@/components/ui/status-badges";
import { formatDateTime, formatDay, formatMinutes } from "@/lib/dates";
import { AttachmentList } from "./attachments-panel";
import type { EditorReport } from "./types";

export type ReportPerson = { id: string; full_name: string; job_title: string | null; avatarUrl: string | null };

/** Read-only daily report (own history, colleagues, founder dashboard). */
export function ReportView({
  report,
  reportDate,
  person,
  projectNames,
  timeZone,
}: {
  report: EditorReport;
  reportDate: string;
  person?: ReportPerson;
  projectNames: Record<string, string>;
  timeZone: string;
}) {
  const totalMinutes = report.tasks.reduce((sum, t) => sum + (t.minutes_spent ?? 0), 0);
  return (
    <div className="space-y-6">
      <Card>
        <CardBody className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {person ? (
              <Link href={`/employees/${person.id}`} className="flex items-center gap-3 hover:opacity-90">
                <Avatar src={person.avatarUrl} name={person.full_name} />
                <div>
                  <p className="font-medium">{person.full_name}</p>
                  <p className="text-xs text-ink-400">{person.job_title ?? "No title"}</p>
                </div>
              </Link>
            ) : null}
            <div className={person ? "border-l border-ink-700 pl-4" : undefined}>
              <p className="text-xs text-ink-500">Report date</p>
              <p className="font-medium">{formatDay(reportDate, { year: true })}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ReportStatusBadge status={report.status} />
            <ReportHealthBadge status={report.overall_status} />
            {report.submitted_at ? <span className="text-xs text-ink-500">submitted {formatDateTime(report.submitted_at, timeZone)}</span> : null}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Work completed" />
        <CardBody>
          {report.summary ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-200">{report.summary}</p> : <p className="text-sm text-ink-500">No summary written.</p>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Tasks"
          icon={<ListChecks className="size-4" />}
          description={report.tasks.length ? `${report.tasks.length} task${report.tasks.length === 1 ? "" : "s"}${totalMinutes ? ` · ${formatMinutes(totalMinutes)} logged` : ""}` : undefined}
        />
        <CardBody>
          {report.tasks.length === 0 ? (
            <p className="text-sm text-ink-500">No tasks recorded in this report.</p>
          ) : (
            <ul className="divide-y divide-ink-800">
              {report.tasks.map((t) => (
                <li key={t.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-ink-100">{t.title}</p>
                    <TaskStatusBadge status={t.status} />
                    {t.project_id && projectNames[t.project_id] ? (
                      <Link href={`/projects/${t.project_id}`} className="rounded-full border border-ink-700 px-2 py-0.5 text-xs text-ink-300 hover:border-accent hover:text-accent">
                        {projectNames[t.project_id]}
                      </Link>
                    ) : null}
                    {t.minutes_spent != null ? <span className="font-mono text-xs text-ink-500">{formatMinutes(t.minutes_spent)}</span> : null}
                  </div>
                  {t.description ? <p className="mt-1 whitespace-pre-wrap text-sm text-ink-400">{t.description}</p> : null}
                  {t.deliverable_url ? (
                    <a href={t.deliverable_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline">
                      <ExternalLink className="size-3" aria-hidden /> Deliverable
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className={report.blockers ? "border-bad/40" : undefined}>
          <CardHeader title="Blockers or challenges" icon={<AlertTriangle className="size-4" />} />
          <CardBody>
            {report.blockers ? <p className="whitespace-pre-wrap text-sm text-ink-200">{report.blockers}</p> : <p className="text-sm text-ink-500">None reported.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Plan for tomorrow" icon={<Sunrise className="size-4" />} />
          <CardBody>
            {report.plan_tomorrow ? <p className="whitespace-pre-wrap text-sm text-ink-200">{report.plan_tomorrow}</p> : <p className="text-sm text-ink-500">Not written.</p>}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Links" icon={<Link2 className="size-4" />} />
          <CardBody>
            {report.links.length ? (
              <ul className="space-y-1.5">
                {report.links.map((l) => (
                  <li key={l} className="truncate">
                    <a href={l} target="_blank" rel="noreferrer" className="text-sm text-accent hover:underline">
                      {l}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-500">No links.</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Attachments" icon={<Paperclip className="size-4" />} />
          <CardBody>
            <AttachmentList items={report.attachments} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
