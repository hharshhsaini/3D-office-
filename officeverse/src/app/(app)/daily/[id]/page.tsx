import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PencilLine } from "lucide-react";
import { ReportView } from "@/components/reports/report-view";
import { LinkButton, buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { requireActiveViewer } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { toEditorReport } from "@/lib/queries/editor";
import { editState, getReportById } from "@/lib/queries/reports";
import { getCompanySettings } from "@/lib/settings";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Daily report" };

export default async function ReportPage({ params }: PageProps<"/daily/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const viewer = await requireActiveViewer();
  const supabase = await createClient();
  // row-level security decides whether the viewer may read this report
  const report = await getReportById(supabase, id);
  if (!report) notFound();

  const settings = await getCompanySettings();
  const projectIds = [...new Set(report.work_tasks.map((t) => t.project_id).filter((p): p is string => Boolean(p)))];
  const [personRes, projectsRes, attachmentUrls] = await Promise.all([
    supabase.from("profiles").select("id, full_name, job_title, avatar_path").eq("id", report.employee_id).maybeSingle(),
    projectIds.length ? supabase.from("projects").select("id, name").in("id", projectIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    signedUrls(supabase, BUCKETS.attachments, report.report_attachments.map((a) => a.storage_path)),
  ]);
  const person = personRes.data;
  const avatarUrls = await signedUrls(supabase, BUCKETS.avatars, [person?.avatar_path]);
  const own = report.employee_id === viewer.userId;
  const mode = editState(report, settings);

  return (
    <>
      <PageHeader
        eyebrow={own ? "My report" : "Daily report"}
        title={`${own ? "My report" : person?.full_name ?? "Report"} · ${formatDay(report.report_date)}`}
        actions={
          <>
            <Link href={own ? "/daily/history" : `/employees/${report.employee_id}`} className={buttonClass("ghost")}>
              <ArrowLeft className="size-4" aria-hidden />
              Back
            </Link>
            {own && mode.mode !== "locked" ? (
              <LinkButton href={`/daily?date=${report.report_date}`}>
                <PencilLine className="size-4" aria-hidden />
                Edit
              </LinkButton>
            ) : null}
          </>
        }
      />
      <ReportView
        report={toEditorReport(report, attachmentUrls)}
        reportDate={report.report_date}
        person={!own && person ? { id: person.id, full_name: person.full_name, job_title: person.job_title, avatarUrl: person.avatar_path ? avatarUrls[person.avatar_path] ?? null : null } : undefined}
        projectNames={Object.fromEntries((projectsRes.data ?? []).map((p) => [p.id, p.name]))}
        timeZone={settings.timezone}
      />
    </>
  );
}
