import Link from "next/link";
import { AlertTriangle, ExternalLink, Link2, ListChecks, Sunrise } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ReportHealthBadge, ReportStatusBadge, TaskStatusBadge } from "@/components/ui/status-badges";
import { formatDateTime, formatDay, formatMinutes } from "@/lib/dates";
import { AttachmentList } from "./attachments-panel";
import type { EditorReport } from "./types";
import { LinkedText } from "@/components/ui/linked-text";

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
        <CardBody className="space-y-4">
          {report.summary ? (
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink-200">
              <LinkedText text={report.summary} />
            </p>
          ) : (
            <p className="text-sm text-ink-500">No message.</p>
          )}
          {report.attachments.length ? <AttachmentList items={report.attachments} /> : null}
        </CardBody>
      </Card>

      {/* older reports may have tasks, blockers, a plan or links: shown only when they do */}
      {report.tasks.length ? (
      <Card>
        <CardHeader
          title="Tasks"
          icon={<ListChecks className="size-4" />}
          description={report.tasks.length ? `${report.tasks.length} task${report.tasks.length === 1 ? "" : "s"}${totalMinutes ? ` · ${formatMinutes(totalMinutes)} logged` : ""}` : undefined}
        />
        <CardBody>
          {(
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
      ) : null}
      {report.blockers ? (
        <Card>
          <CardHeader title="Blockers" icon={<AlertTriangle className="size-4" />} />
          <CardBody>
            <p className="whitespace-pre-wrap text-sm text-ink-200">{report.blockers}</p>
          </CardBody>
        </Card>
      ) : null}
      {report.plan_tomorrow ? (
        <Card>
          <CardHeader title="Plan for tomorrow" icon={<Sunrise className="size-4" />} />
          <CardBody>
            <p className="whitespace-pre-wrap text-sm text-ink-200">{report.plan_tomorrow}</p>
          </CardBody>
        </Card>
      ) : null}
      {report.links.length ? (
        <Card>
          <CardHeader title="Links" icon={<Link2 className="size-4" />} />
          <CardBody>
            <ul className="space-y-1.5">
              {report.links.map((l) => (
                <li key={l} className="truncate">
                  <a href={l} target="_blank" rel="noreferrer" className="text-sm text-accent hover:underline">
                    {l}
                  </a>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
