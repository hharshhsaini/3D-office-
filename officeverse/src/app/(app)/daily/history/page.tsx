import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardList, History } from "lucide-react";
import { DayStrip, type DayState } from "@/components/reports/day-strip";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ReportHealthBadge, ReportStatusBadge } from "@/components/ui/status-badges";
import { requireActiveViewer } from "@/lib/auth";
import { addDays, formatDay, timeAgo, todayIn } from "@/lib/dates";
import { countTasks } from "@/lib/queries/reports";
import { getCompanySettings } from "@/lib/settings";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Report history" };

export default async function HistoryPage() {
  const viewer = await requireActiveViewer();
  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("daily_reports")
    .select("id, report_date, status, overall_status, submitted_at, updated_at, work_tasks(status)")
    .eq("employee_id", viewer.userId)
    .gte("report_date", addDays(today, -120))
    .order("report_date", { ascending: false });
  if (error) throw new Error(`Could not load your reports: ${error.message}`);
  const reports = data ?? [];
  const byDate: Record<string, DayState> = Object.fromEntries(reports.map((r) => [r.report_date, { status: r.status, id: r.id }]));
  const earliest = addDays(today, -settings.report_backfill_days);

  return (
    <>
      <PageHeader
        eyebrow="Daily report"
        title="Report history"
        description="Every report you've written. Days without a report are shown as “no report”, not as days without work."
        actions={
          <LinkButton href="/daily">
            <ClipboardList className="size-4" aria-hidden />
            Today&apos;s report
          </LinkButton>
        }
      />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Last 28 days" />
          <CardBody>
            <DayStrip
              today={today}
              days={28}
              byDate={byDate}
              hrefFor={(d, s) => (s ? `/daily/${s.id}` : d >= earliest ? `/daily?date=${d}` : null)}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="All reports" description="Last 120 days" icon={<History className="size-4" />} />
          <CardBody className="p-0">
            {reports.length === 0 ? (
              <div className="p-5">
                <EmptyState title="No reports yet" action={<LinkButton href="/daily">Write today&apos;s report</LinkButton>}>
                  Your submitted and draft reports will appear here.
                </EmptyState>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs font-medium text-ink-500">
                    <tr className="border-b border-ink-800">
                      <th className="px-5 py-3 font-medium">Date</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium">Day</th>
                      <th className="px-5 py-3 font-medium">Tasks</th>
                      <th className="px-5 py-3 font-medium">Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((r) => {
                      const c = countTasks(r.work_tasks);
                      const total = r.work_tasks.length;
                      return (
                        <tr key={r.id} className="border-b border-ink-850 last:border-0 hover:bg-ink-850/60">
                          <td className="px-5 py-3">
                            <Link href={`/daily/${r.id}`} className="font-medium hover:text-accent">
                              {formatDay(r.report_date, { year: true })}
                            </Link>
                          </td>
                          <td className="px-5 py-3"><ReportStatusBadge status={r.status} /></td>
                          <td className="px-5 py-3"><ReportHealthBadge status={r.overall_status} /></td>
                          <td className="px-5 py-3 text-ink-300">
                            {total === 0 ? (
                              <span className="text-ink-500">No tasks recorded</span>
                            ) : (
                              <span className="font-mono text-xs">
                                {total} · <span className="text-ok">{c.completed} done</span> · <span className="text-warn">{c.in_progress} active</span>
                                {c.blocked ? <> · <span className="text-bad">{c.blocked} blocked</span></> : null}
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3 text-ink-500">{timeAgo(r.updated_at)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
