import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Armchair, Box, CircleCheck, ClipboardList, FilePen } from "lucide-react";
import { DayStrip, type DayState } from "@/components/reports/day-strip";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { TaskStatusBadge } from "@/components/ui/status-badges";
import { isAdmin, requireActiveViewer } from "@/lib/auth";
import type { TaskStatus } from "@/lib/database.types";
import { addDays, formatDay, timeAgo, todayIn } from "@/lib/dates";
import { needsOnboarding } from "@/lib/landing";
import { readOfficeLayout } from "@/lib/office3d/layout-file";
import { editState } from "@/lib/queries/reports";
import { getCompanySettings } from "@/lib/settings";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Dashboard" };

/** Kept short on purpose: today's report, the week, what's still open, and where you sit. */
export default async function DashboardPage() {
  const viewer = await requireActiveViewer();
  if (needsOnboarding(viewer.profile)) redirect("/welcome");
  const admin = isAdmin(viewer);
  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const supabase = await createClient();

  const [reportsRes, seatRes, teamTodayRes, activeCountRes] = await Promise.all([
    supabase
      .from("daily_reports")
      .select("id, report_date, status, submitted_at, updated_at, work_tasks(id, title, status, position)")
      .eq("employee_id", viewer.userId)
      .gte("report_date", addDays(today, -6))
      .order("report_date", { ascending: false }),
    admin ? Promise.resolve({ data: null }) : supabase.from("seat_assignments").select("seat_id").eq("employee_id", viewer.userId).maybeSingle(),
    admin ? supabase.from("daily_reports").select("status").eq("report_date", today) : Promise.resolve({ data: null }),
    admin ? supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "active") : Promise.resolve({ count: null }),
  ]);
  // employees choose their seat before anything else: the 3D office needs to know where they sit
  if (!admin && !seatRes.data) redirect("/seat?first=1");

  const reports = reportsRes.data ?? [];
  const todayReport = reports.find((r) => r.report_date === today) ?? null;
  const mode = editState(todayReport, settings);
  const latest = reports[0] ?? null;
  const openTasks = (latest?.work_tasks ?? []).filter((t) => t.status !== "completed").sort((a, b) => a.position - b.position);
  const byDate: Record<string, DayState> = Object.fromEntries(reports.map((r) => [r.report_date, { id: r.id, status: r.status }]));
  const seatLabel = seatRes.data ? (await readOfficeLayout())?.seats.find((s) => s.id === seatRes.data!.seat_id)?.label ?? null : null;
  const submittedToday = (teamTodayRes.data ?? []).filter((r) => r.status === "submitted").length;

  const report =
    mode.mode === "new"
      ? { icon: <ClipboardList className="size-5 text-ink-400" />, title: "You haven't written today's report", cta: "Write report" }
      : mode.mode === "draft"
        ? { icon: <FilePen className="size-5 text-warn" />, title: "Today's report is saved as a draft", cta: "Finish and submit" }
        : { icon: <CircleCheck className="size-5 text-ok" />, title: "Today's report is submitted", cta: mode.mode === "submitted-editable" ? "Edit" : "View" };

  return (
    <>
      <PageHeader
        eyebrow={formatDay(today, { year: true })}
        title={`Hi, ${viewer.profile.full_name.split(" ")[0] || "there"}`}
        actions={
          admin ? (
            <LinkButton href="/office" variant="secondary">
              <Box className="size-4" aria-hidden /> Open 3D office
            </LinkButton>
          ) : null
        }
      />

      <div className="max-w-3xl space-y-5">
        <Card>
          <CardBody className="flex flex-wrap items-center gap-4 py-5">
            <span className="grid size-10 place-items-center rounded-lg bg-ink-800">{report.icon}</span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{report.title}</p>
              <p className="text-sm text-ink-400">
                {todayReport
                  ? `${todayReport.work_tasks.length} task${todayReport.work_tasks.length === 1 ? "" : "s"} · updated ${timeAgo(todayReport.updated_at)}`
                  : "A short message about your day, with links or files."}
              </p>
            </div>
            <LinkButton href={mode.mode === "locked" && todayReport ? `/daily/${todayReport.id}` : "/daily"}>
              {report.cta} <ArrowRight className="size-4" aria-hidden />
            </LinkButton>
          </CardBody>
        </Card>

        {admin ? (
          <Card>
            <CardBody className="flex items-center justify-between gap-4">
              <p className="text-sm text-ink-300">
                <span className="text-xl font-semibold text-ink-100">{submittedToday}</span> of {activeCountRes.count ?? 0} people submitted today
              </p>
              <Link href="/admin" className="text-sm text-accent hover:underline">
                See reports
              </Link>
            </CardBody>
          </Card>
        ) : null}

        <Card>
          <CardHeader title="This week" action={<Link href="/daily/history" className="text-sm text-accent hover:underline">All reports</Link>} />
          <CardBody>
            <DayStrip
              today={today}
              days={7}
              byDate={byDate}
              hrefFor={(d, s) => (s ? `/daily/${s.id}` : d >= addDays(today, -settings.report_backfill_days) ? `/daily?date=${d}` : null)}
            />
          </CardBody>
        </Card>

        {openTasks.length ? (
          <Card>
            <CardHeader
              title="Still open"
              description={latest ? `From your report on ${formatDay(latest.report_date)}` : undefined}
              action={<Link href="/tasks" className="text-sm text-accent hover:underline">All tasks</Link>}
            />
            <CardBody className="p-0">
              <ul className="divide-y divide-ink-800">
                {openTasks.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-5 py-2.5">
                    <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                    <TaskStatusBadge status={t.status as TaskStatus} />
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        ) : null}

        {!admin ? (
          <p className="flex items-center gap-2 text-sm text-ink-400">
            <Armchair className="size-4" aria-hidden />
            You sit at {seatLabel ?? "your seat"}.
            <Link href="/seat" className="text-accent hover:underline">
              Change
            </Link>
          </p>
        ) : null}
      </div>
    </>
  );
}
