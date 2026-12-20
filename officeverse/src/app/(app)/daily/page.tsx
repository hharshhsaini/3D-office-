import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, ChevronLeft, ChevronRight, Paperclip } from "lucide-react";
import { AttachmentsPanel } from "@/components/reports/attachments-panel";
import { ReportEditor } from "@/components/reports/report-editor";
import { ReportStatusLine } from "@/components/reports/report-status-line";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireActiveViewer } from "@/lib/auth";
import { addDays, formatDay, isIsoDate, todayIn } from "@/lib/dates";
import { toEditorReport } from "@/lib/queries/editor";
import { editState, getOwnReportForDate, listSelectableProjects } from "@/lib/queries/reports";
import { getCompanySettings } from "@/lib/settings";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { DatePicker } from "./date-picker";

export const metadata: Metadata = { title: "My Daily Work" };

export default async function DailyWorkPage({ searchParams }: PageProps<"/daily">) {
  const viewer = await requireActiveViewer();
  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const earliest = addDays(today, -settings.report_backfill_days);

  const params = await searchParams;
  let date = typeof params.date === "string" && isIsoDate(params.date) ? params.date : today;
  if (date > today) date = today;

  const supabase = await createClient();
  const report = await getOwnReportForDate(supabase, viewer.userId, date);
  const tooOld = !report && date < earliest;
  const mode = editState(report, settings);

  const [projects, urls] = await Promise.all([
    listSelectableProjects(supabase),
    signedUrls(supabase, BUCKETS.attachments, report?.report_attachments.map((a) => a.storage_path) ?? []),
  ]);
  // keep projects referenced by existing tasks selectable even if they were archived since
  const missing = [...new Set(report?.work_tasks.map((t) => t.project_id).filter((id): id is string => Boolean(id)) ?? [])].filter(
    (id) => !projects.some((p) => p.id === id),
  );
  if (missing.length) {
    const { data } = await supabase.from("projects").select("id, name").in("id", missing);
    projects.push(...(data ?? []));
  }

  const editorReport = report ? toEditorReport(report, urls) : null;
  const prev = addDays(date, -1);
  const next = addDays(date, 1);

  return (
    <>
      <PageHeader
        eyebrow={date === today ? "Today" : "Past day"}
        title={`Daily report · ${formatDay(date)}`}
        actions={
          <div className="flex items-center gap-2">
            <Link href={`/daily?date=${prev}`} className={buttonClass("secondary", "md", "px-2.5")} aria-label="Previous day">
              <ChevronLeft className="size-4" aria-hidden />
            </Link>
            <DatePicker value={date} min={earliest} max={today} />
            {date < today ? (
              <Link href={`/daily?date=${next}`} className={buttonClass("secondary", "md", "px-2.5")} aria-label="Next day">
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            ) : null}
            {date !== today ? (
              <Link href="/daily" className={buttonClass("ghost")}>
                Today
              </Link>
            ) : null}
            <Link href="/daily/history" className={buttonClass("ghost")}>
              History
            </Link>
          </div>
        }
      />

      <div className="mb-6">
        <ReportStatusLine mode={mode} submittedAt={report?.submitted_at ?? null} updatedAt={report?.updated_at ?? null} timeZone={settings.timezone} />
      </div>

      {tooOld ? (
        <EmptyState icon={<CalendarClock className="size-8" />} title="This day is outside the reporting window">
          Reports can be created for the last {settings.report_backfill_days} days. Pick a more recent date.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          <ReportEditor reportDate={date} report={editorReport} mode={mode} projects={projects} />
          <Card>
            <CardHeader title="Attachments" description="Optional screenshots and files." icon={<Paperclip className="size-4" />} />
            <CardBody>
              <AttachmentsPanel userId={viewer.userId} reportId={report?.id ?? null} items={editorReport?.attachments ?? []} editable={mode.mode !== "locked"} />
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}
