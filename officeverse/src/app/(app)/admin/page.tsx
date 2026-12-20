import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, CircleDot, ClipboardCheck, Clock3, Users } from "lucide-react";
import { MemberDayBadge } from "@/components/admin/member-day-badge";
import { Avatar } from "@/components/ui/avatar";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { inputClass } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";
import { ReportHealthBadge, TaskStatusBadge } from "@/components/ui/status-badges";
import { requireAdmin } from "@/lib/auth";
import { addDays, formatDateTime, formatDay, isIsoDate, timeAgo, todayIn } from "@/lib/dates";
import { loadRecentUpdates, loadTeamDay, type DayState } from "@/lib/queries/dashboard";
import { getCompanySettings } from "@/lib/settings";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Founder dashboard" };

export default async function FounderDashboardPage({ searchParams }: PageProps<"/admin">) {
  await requireAdmin();
  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const params = await searchParams;
  let date = typeof params.date === "string" && isIsoDate(params.date) ? params.date : today;
  if (date > today) date = today;
  const dept = typeof params.department === "string" ? params.department : "";
  const q = typeof params.q === "string" ? params.q.trim().toLowerCase() : "";
  const show = typeof params.show === "string" && ["submitted", "draft", "missing"].includes(params.show) ? (params.show as DayState) : null;

  const supabase = await createClient();
  const [day, recent] = await Promise.all([loadTeamDay(supabase, date), loadRecentUpdates(supabase, 8)]);
  const urls = await signedUrls(supabase, BUCKETS.avatars, day.members.map((m) => m.person.avatar_path));
  const personById = new Map(day.members.map((m) => [m.person.id, m.person]));
  const deptById = new Map(day.departments.map((d) => [d.id, d]));
  const isToday = date === today;

  const rows = day.members.filter(
    (m) => (!dept || m.person.department_id === dept) && (!q || m.person.full_name.toLowerCase().includes(q)) && (!show || m.state === show),
  );
  const rate = day.activeCount ? Math.round((day.submittedCount / day.activeCount) * 100) : 0;
  const link = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { date, department: dept, q, show: show ?? "", ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/admin?${p.toString()}`;
  };

  return (
    <>
      <PageHeader
       
        title={isToday ? "Today across the company" : `Company day · ${formatDay(date, { year: true })}`}
        description="Live from submitted daily reports. People without a report are shown as “not submitted”, which says nothing about whether they worked."
        actions={
          <form action="/admin" className="flex items-center gap-2">
            <input type="date" name="date" defaultValue={date} max={today} aria-label="Day" className={cn(inputClass, "h-10 w-auto py-0")} />
            {dept ? <input type="hidden" name="department" value={dept} /> : null}
            <button type="submit" className={buttonClass("secondary")}>
              Go
            </button>
            {!isToday ? (
              <Link href="/admin" className={buttonClass("ghost")}>
                Today
              </Link>
            ) : null}
          </form>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Active employees" value={day.activeCount} icon={<Users className="size-4" />} />
        <StatTile
          label="Reports submitted"
          value={`${rate}%`}
          tone={rate >= 80 ? "ok" : rate >= 50 ? "warn" : "idle"}
          detail={`${day.submittedCount} of ${day.activeCount} · ${day.draftCount} draft${day.draftCount === 1 ? "" : "s"} in progress`}
          icon={<ClipboardCheck className="size-4" />}
        />
        <StatTile label="Tasks completed" value={day.tasks.completed} tone="ok" detail={`${day.tasks.in_progress} in progress · from submitted reports`} icon={<CheckCircle2 className="size-4" />} />
        <StatTile
          label="Blocked tasks"
          value={day.tasks.blocked}
          tone={day.tasks.blocked ? "bad" : "idle"}
          detail={`${day.attention.length} report${day.attention.length === 1 ? "" : "s"} flag blockers or need attention`}
          icon={<AlertTriangle className="size-4" />}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.7fr_1fr]">
        <Card>
          <CardHeader title="People" description={`${rows.length} shown`} icon={<Users className="size-4" />} />
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-5 py-3">
            {([null, "submitted", "draft", "missing"] as const).map((s) => (
              <Link
                key={s ?? "all"}
                href={link({ show: s })}
                className={cn("rounded-full border px-3 py-1 text-xs", show === s ? "border-accent bg-accent/10 text-accent" : "border-ink-700 text-ink-400 hover:text-ink-100")}
              >
                {s === null ? `All (${day.activeCount})` : s === "submitted" ? `Submitted (${day.submittedCount})` : s === "draft" ? `Draft (${day.draftCount})` : `Not submitted (${day.missingCount})`}
              </Link>
            ))}
            <form action="/admin" className="ml-auto flex items-center gap-2">
              <input type="hidden" name="date" value={date} />
              {show ? <input type="hidden" name="show" value={show} /> : null}
              <input name="q" defaultValue={q} placeholder="Search name" aria-label="Search by name" className={cn(inputClass, "h-8 w-36 py-0 text-xs")} />
              <select name="department" defaultValue={dept} aria-label="Department" className={cn(inputClass, "h-8 w-auto py-0 text-xs")}>
                <option value="">All departments</option>
                {day.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button type="submit" className={buttonClass("ghost", "sm")}>
                Apply
              </button>
            </form>
          </div>
          {rows.length === 0 ? (
            <CardBody>
              <EmptyState title="Nobody matches these filters" />
            </CardBody>
          ) : (
            <ul className="divide-y divide-ink-850">
              {rows.map((m) => {
                const total = m.report?.work_tasks.length ?? 0;
                const done = m.report?.work_tasks.filter((t) => t.status === "completed").length ?? 0;
                const d = m.person.department_id ? deptById.get(m.person.department_id) : null;
                return (
                  <li key={m.person.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <Avatar size="sm" name={m.person.full_name} src={m.person.avatar_path ? urls[m.person.avatar_path] : null} />
                    <div className="min-w-[10rem] flex-1">
                      <Link href={`/employees/${m.person.id}`} className="text-sm font-medium hover:text-accent">
                        {m.person.full_name || "Unnamed"}
                      </Link>
                      <p className="text-xs text-ink-500">
                        {m.person.job_title ?? "No title"}
                        {d ? <> · <span style={{ color: d.color ?? undefined }}>{d.name}</span></> : null}
                      </p>
                    </div>
                    <MemberDayBadge state={m.state} isToday={isToday} taskCount={total} dayOff={m.report?.overall_status === "day_off"} />
                    {m.state === "submitted" && m.report && m.report.overall_status !== "on_track" && m.report.overall_status !== "day_off" ? (
                      <ReportHealthBadge status={m.report.overall_status} />
                    ) : null}
                    {m.report ? <span className="w-20 text-right font-mono text-xs text-ink-400">{total ? `${done}/${total} done` : "—"}</span> : <span className="w-20" />}
                    {m.report ? (
                      <Link href={`/daily/${m.report.id}`} className={buttonClass("ghost", "sm")}>
                        Open
                      </Link>
                    ) : (
                      <span className="w-[4.25rem]" />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card className={day.blockedTasks.length || day.attention.length ? "border-bad/30" : undefined}>
            <CardHeader title="Needs attention" description="Blocked tasks and reports that flag problems." icon={<AlertTriangle className="size-4" />} />
            <CardBody className="space-y-4">
              {day.blockedTasks.length === 0 && day.attention.length === 0 ? (
                <p className="text-sm text-ink-500">Nothing flagged in submitted reports for this day.</p>
              ) : null}
              {day.blockedTasks.map(({ member, task }) => (
                <div key={task.id} className="rounded-lg border border-bad/20 bg-bad/5 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{task.title}</p>
                    <TaskStatusBadge status="blocked" />
                  </div>
                  <p className="mt-0.5 text-xs text-ink-400">
                    <Link href={`/daily/${member.report!.id}`} className="hover:text-accent">
                      {member.person.full_name}
                    </Link>
                    {task.description ? ` · ${task.description.slice(0, 120)}` : ""}
                  </p>
                </div>
              ))}
              {day.attention
                .filter((m) => m.report?.blockers)
                .map((m) => (
                  <div key={m.person.id} className="rounded-lg border border-warn/20 bg-warn/5 px-3 py-2">
                    <p className="text-xs text-ink-400">
                      <Link href={`/daily/${m.report!.id}`} className="font-medium text-ink-200 hover:text-accent">
                        {m.person.full_name}
                      </Link>{" "}
                      reported:
                    </p>
                    <p className="mt-0.5 line-clamp-3 text-sm text-ink-200">{m.report!.blockers}</p>
                  </div>
                ))}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="By department" icon={<CircleDot className="size-4" />} />
            <CardBody className="space-y-4">
              {day.byDepartment.map((g) => {
                const pct = g.members ? Math.round((g.submitted / g.members) * 100) : 0;
                return (
                  <div key={g.department?.id ?? "none"}>
                    <div className="flex items-baseline justify-between text-sm">
                      <span style={{ color: g.department?.color ?? undefined }}>{g.department?.name ?? "No department"}</span>
                      <span className="font-mono text-xs text-ink-400">
                        {g.submitted}/{g.members} submitted
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-800" role="img" aria-label={`${pct}% submitted`}>
                      <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-ink-500">
                      {g.tasks.completed} done · {g.tasks.in_progress} in progress · {g.tasks.blocked} blocked
                      {g.drafts ? ` · ${g.drafts} draft${g.drafts === 1 ? "" : "s"}` : ""}
                    </p>
                  </div>
                );
              })}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Recent updates" icon={<Clock3 className="size-4" />} />
            <CardBody>
              {recent.length === 0 ? (
                <p className="text-sm text-ink-500">No submitted reports yet.</p>
              ) : (
                <ul className="space-y-3">
                  {recent.map((r) => {
                    const p = personById.get(r.employee_id);
                    return (
                      <li key={r.id}>
                        <Link href={`/daily/${r.id}`} className="group block">
                          <p className="text-sm">
                            <span className="font-medium group-hover:text-accent">{p?.full_name ?? "Former member"}</span>{" "}
                            <span className="text-ink-500">· {formatDay(r.report_date)}</span>
                          </p>
                          <p className="line-clamp-2 text-xs text-ink-400">{r.summary ?? `${r.work_tasks.length} tasks`}</p>
                          <p className="mt-0.5 text-[11px] text-ink-500">{r.submitted_at ? `${timeAgo(r.submitted_at)} · ${formatDateTime(r.submitted_at, settings.timezone)}` : ""}</p>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <p className="mt-6 text-xs text-ink-500">
        Showing {formatDay(date, { year: true })}. Earlier days: <Link href={link({ date: addDays(date, -1) })} className="text-accent hover:underline">previous day</Link>.
      </p>
    </>
  );
}
