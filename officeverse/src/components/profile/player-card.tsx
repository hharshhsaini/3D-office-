import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, Briefcase, CalendarDays, CheckCircle2, CircleDot, Clock, FolderKanban, Lock, Mail, Sparkles, UserRound } from "lucide-react";
import { DayStrip } from "@/components/reports/day-strip";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { ProjectStatusBadge, ReportHealthBadge, TaskStatusBadge } from "@/components/ui/status-badges";
import { formatDay } from "@/lib/dates";
import { ROLE_LABEL } from "@/lib/labels";
import type { PlayerCardData, PlayerTask } from "./player-card-types";
import { LinkedText } from "@/components/ui/linked-text";

function Section({ title, icon, children, className }: { title: string; icon: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-ink-700 bg-ink-900/90 p-5", className)}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-medium text-ink-300">
        <span className="text-accent">{icon}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function TaskList({ tasks, empty }: { tasks: PlayerTask[]; empty: string }) {
  if (!tasks.length) return <p className="text-sm text-ink-500">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {tasks.map((t) => (
        <li key={t.id} className="flex items-start justify-between gap-2 text-sm">
          <span className="min-w-0">
            <span className="text-ink-100">{t.title}</span>
            {t.project ? <span className="ml-1.5 text-xs text-ink-500">· {t.project}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Game-lobby style profile. `variant="panel"` stacks everything in one column for the
 * 3D office overlay; the full page uses a two-column layout.
 */
export function PlayerCard({ data, variant = "page" }: { data: PlayerCardData; variant?: "page" | "panel" }) {
  const ring = data.department?.color ?? "var(--color-accent)";
  const tasks = data.latestReport?.tasks ?? [];
  const byStatus = (s: PlayerTask["status"]) => tasks.filter((t) => t.status === s);
  const latestIsToday = data.latestReport?.date === data.today;
  const panel = variant === "panel";

  const hero = (
    <section className="relative overflow-hidden rounded-2xl border border-ink-700 bg-ink-900">
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: ring }} aria-hidden />
      <div className={cn("flex gap-5 p-6", panel ? "flex-col items-start" : "flex-wrap items-center")}>
        <Avatar src={data.avatarUrl} name={data.fullName} size="xl" ring={ring} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold tracking-tight">{data.fullName}</h2>
            {data.role === "admin" ? <Badge tone="accent">{ROLE_LABEL.admin}</Badge> : null}
            {data.status !== "active" ? <Badge tone="warn">{data.status === "pending" ? "Awaiting approval" : "Suspended"}</Badge> : null}
          </div>
          <p className="mt-1 text-ink-300">{data.jobTitle ?? "No title set"}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-400">
            {data.department ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ background: ring }} aria-hidden />
                {data.department.name}
              </span>
            ) : null}
            {data.manager ? (
              <span>
                Reports to{" "}
                <Link href={`/employees/${data.manager.id}`} className="text-ink-200 hover:text-accent">
                  {data.manager.name}
                </Link>
              </span>
            ) : null}
            {data.dateOfJoining ? <span>Joined {formatDay(data.dateOfJoining, { weekday: false, year: true })}</span> : null}
            <span className="inline-flex items-center gap-1">
              <Mail className="size-3" aria-hidden />
              {data.workEmail}
            </span>
          </div>
        </div>
        <dl className={cn("grid grid-cols-3 gap-2 text-center", panel ? "w-full" : "")}>
          {[
            ["Reports", data.reportsVisible ? data.stats.reports30 : "—", "30 days"],
            ["Tasks done", data.reportsVisible ? data.stats.tasksDone30 : "—", "30 days"],
            ["Projects", data.stats.projects, "current"],
          ].map(([label, value, hint]) => (
            <div key={label as string} className="rounded-xl border border-ink-700 bg-ink-850 px-4 py-2">
              <dd className="text-xl font-semibold text-ink-100">{value}</dd>
              <dt className="text-xs text-ink-500">
                {label} · {hint}
              </dt>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );

  const todaySection = (
    <Section title="Today" icon={<CalendarDays className="size-3.5" />}>
      {!data.reportsVisible ? (
        <p className="flex items-center gap-2 text-sm text-ink-500">
          <Lock className="size-4" aria-hidden /> Daily reports are shared with founders/admins only.
        </p>
      ) : data.todayReport ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {data.todayReport.status === "submitted" ? <Badge tone="ok">Report submitted</Badge> : <Badge tone="info">Draft · not submitted</Badge>}
            <ReportHealthBadge status={data.todayReport.overall} />
          </div>
          {data.todayReport.summary ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-200"><LinkedText text={data.todayReport.summary} /></p> : <p className="text-sm text-ink-500">No message.</p>}
          <Link href={`/daily/${data.todayReport.id}`} className="inline-block text-xs text-accent hover:underline">
            Open full report
          </Link>
        </div>
      ) : (
        <p className="text-sm text-ink-400">No report for today yet. That only means it hasn&apos;t been submitted.</p>
      )}
    </Section>
  );

  const tasksSection = data.reportsVisible ? (
    <Section title={latestIsToday ? "Today's tasks" : data.latestReport ? `Latest tasks · ${formatDay(data.latestReport.date)}` : "Tasks"} icon={<CheckCircle2 className="size-3.5" />}>
      {!data.latestReport ? (
        <p className="text-sm text-ink-500">No reports to show yet.</p>
      ) : (
        <div className={cn("grid gap-4", panel ? "" : "md:grid-cols-3")}>
          <div>
            <div className="mb-2"><TaskStatusBadge status="completed" /></div>
            <TaskList tasks={byStatus("completed")} empty="None" />
          </div>
          <div>
            <div className="mb-2"><TaskStatusBadge status="in_progress" /></div>
            <TaskList tasks={[...byStatus("in_progress"), ...byStatus("not_started")]} empty="None" />
          </div>
          <div>
            <div className="mb-2"><TaskStatusBadge status="blocked" /></div>
            <TaskList tasks={byStatus("blocked")} empty="Nothing blocked" />
          </div>
        </div>
      )}
      {data.latestReport?.blockers ? (
        <div className="mt-4 rounded-lg border border-bad/30 bg-bad/5 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-bad">
            <AlertTriangle className="size-3.5" aria-hidden /> Blockers
          </p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-ink-200">{data.latestReport.blockers}</p>
        </div>
      ) : null}
    </Section>
  ) : null;

  // skills are no longer asked for (the bio covers them); older profiles still show theirs
  const skills = data.skills.length ? (
    <Section title="Skills" icon={<Sparkles className="size-3.5" />}>
      <ul className="flex flex-wrap gap-1.5">
        {data.skills.map((s) => (
          <li key={s} className="rounded-md border border-ink-600 bg-ink-850 px-2 py-1 text-xs text-ink-200">
            {s}
          </li>
        ))}
      </ul>
    </Section>
  ) : null;

  const about = (
    <Section title="Role & responsibilities" icon={<Briefcase className="size-3.5" />}>
      {data.bio ? <p className="mb-3 whitespace-pre-wrap text-sm leading-relaxed text-ink-300">{data.bio}</p> : null}
      {data.responsibilities.length ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-200 marker:text-accent">
          {data.responsibilities.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-500">No responsibilities listed.</p>
      )}
    </Section>
  );

  const projects = (
    <Section title="Current projects" icon={<FolderKanban className="size-3.5" />}>
      {data.projects.length ? (
        <ul className="space-y-2">
          {data.projects.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2">
              <Link href={`/projects/${p.id}`} className="truncate text-sm hover:text-accent">
                {p.name}
              </Link>
              <ProjectStatusBadge status={p.status} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-500">Not on any project yet.</p>
      )}
    </Section>
  );

  const recent = data.reportsVisible ? (
    <Section title="Recent updates" icon={<Clock className="size-3.5" />}>
      {data.recent.length ? (
        <ol className="relative space-y-4 border-l border-ink-700 pl-4">
          {data.recent.map((r) => (
            <li key={r.id} className="relative">
              <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-ink-900 bg-accent" aria-hidden />
              <Link href={`/daily/${r.id}`} className="group block">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium group-hover:text-accent">{formatDay(r.date)}</span>
                  <ReportHealthBadge status={r.overall} />
                  <span className="font-mono text-xs text-ink-500">{r.total ? `${r.completed}/${r.total} done` : "no tasks recorded"}</span>
                </p>
                {r.summary ? <p className="mt-0.5 line-clamp-2 text-sm text-ink-400">{r.summary}</p> : null}
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-ink-500">No submitted reports yet.</p>
      )}
    </Section>
  ) : null;

  const history = data.reportsVisible ? (
    <Section title="Work history · 28 days" icon={<CircleDot className="size-3.5" />}>
      <DayStrip today={data.today} days={28} byDate={data.history} hrefFor={(_, s) => (s ? `/daily/${s.id}` : null)} />
    </Section>
  ) : null;

  const privateSection = data.privateDetails ? (
    <Section title="Private details" icon={<Lock className="size-3.5" />}>
      <p className="mb-2 text-xs text-ink-500">Visible to {data.isSelf ? "you" : "this employee"} and founders/admins only.</p>
      <dl className="space-y-1 text-sm">
        {(
          [
            ["Personal email", data.privateDetails.personalEmail],
            ["Phone", data.privateDetails.phone],
            ["Emergency contact", [data.privateDetails.emergencyName, data.privateDetails.emergencyPhone].filter(Boolean).join(" · ") || null],
            ["Address", data.privateDetails.address],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="text-ink-400">{k}</dt>
            <dd className="text-right text-ink-200">{v || <span className="text-ink-500">Not given</span>}</dd>
          </div>
        ))}
      </dl>
    </Section>
  ) : null;

  const avatar3d = (
    <Section title="3D avatar" icon={<UserRound className="size-3.5" />}>
      {data.avatarModelUrl ? <p className="break-all font-mono text-xs text-ink-300">{data.avatarModelUrl}</p> : <p className="text-sm text-ink-500">No avatar model registered.</p>}
    </Section>
  );

  if (panel) {
    return (
      <div className="space-y-4">
        {hero}
        {todaySection}
        {tasksSection}
        {projects}
        {skills}
        {about}
        {recent}
        {history}
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {hero}
      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          {todaySection}
          {tasksSection}
          {recent}
          {history}
        </div>
        <div className="space-y-6">
          {about}
          {skills}
          {projects}
          {privateSection}
          {avatar3d}
        </div>
      </div>
    </div>
  );
}
