"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  Clock,
  ExternalLink,
  FileText,
  FolderKanban,
  Link2,
  LoaderCircle,
  Paperclip,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { ProjectStatusBadge, ReportHealthBadge, TaskStatusBadge } from "@/components/ui/status-badges";
import { addDays, formatDateTime, formatDay, formatMinutes } from "@/lib/dates";
import { TASK_STATUS } from "@/lib/labels";
import type { TaskStatus } from "@/lib/database.types";
import type { FounderProfile, FounderReport, FounderTask } from "./founder-profile-types";
import { LinkedText } from "@/components/ui/linked-text";

type Tab = "today" | "recent" | "history" | "profile";
type Load = { id: string; data: FounderProfile | null; error: string | null; loading: boolean };

const TABS: { id: Tab; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "recent", label: "Recent updates" },
  { id: "history", label: "Work history" },
  { id: "profile", label: "Profile" },
];

/**
 * Game-lobby style panel for the employee the founder clicked in the 3D office. Data is loaded
 * fresh every time it opens (and on refresh) from the database; nothing is cached or made up.
 */
export function FounderProfilePanel({ employeeId, onClose }: { employeeId: string; onClose: () => void }) {
  const [load, setLoad] = useState<Load>({ id: employeeId, data: null, error: null, loading: true });
  const [tab, setTab] = useState<Tab>("today");
  const [nonce, setNonce] = useState(0);
  if (load.id !== employeeId) {
    setLoad({ id: employeeId, data: null, error: null, loading: true });
    setTab("today");
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/office/employees/${employeeId}`, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? "This employee isn't available." : res.status === 403 ? "Only founders and admins can open this." : "Could not load the profile.");
        return (await res.json()) as FounderProfile;
      })
      .then((data) => setLoad({ id: employeeId, data, error: null, loading: false }))
      .catch((err: Error) => {
        if (err.name !== "AbortError") setLoad((prev) => ({ ...prev, id: employeeId, error: err.message, loading: false }));
      });
    return () => controller.abort();
  }, [employeeId, nonce]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const refresh = () => {
    setLoad((prev) => ({ ...prev, loading: true, error: null }));
    setNonce((n) => n + 1);
  };

  const data = load.data;
  const color = data?.person.department?.color ?? "#5ee6c8";

  return (
    <aside
      className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[36rem] flex-col border-l border-ink-700 bg-ink-950/95 shadow-2xl shadow-black/70 backdrop-blur-md panel-in"
      aria-label="Employee profile"
    >
      {/* header */}
      <div className="relative overflow-hidden border-b border-ink-800">
        <div className="pointer-events-none absolute inset-0 opacity-30" style={{ background: `radial-gradient(120% 90% at 0% 0%, ${color}55, transparent 60%)` }} />
        <div className="relative flex items-start gap-4 px-5 pb-4 pt-5">
          {data ? (
            <Avatar src={data.person.photoUrl} name={data.person.name} size="lg" ring={color} className="rounded-2xl" />
          ) : (
            <span className="size-16 shrink-0 animate-pulse rounded-2xl bg-ink-800" />
          )}
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Player profile</p>
            <h2 className="mt-1 truncate text-xl font-semibold text-ink-50">{data?.person.name ?? "Loading…"}</h2>
            <p className="truncate text-sm text-ink-300">{data?.person.jobTitle ?? (data ? "No job title yet" : "")}</p>
            {data ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {data.person.department ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-ink-600 bg-ink-900/80 px-2 py-0.5 text-xs text-ink-200">
                    <span className="size-2 rounded-full" style={{ background: data.person.department.color ?? "#8b96a3" }} aria-hidden />
                    {data.person.department.name}
                  </span>
                ) : (
                  <Badge>No department</Badge>
                )}
                {data.person.role === "admin" ? <Badge tone="accent">Founder / Admin</Badge> : null}
                <span className="text-xs text-ink-400">
                  {data.person.manager ? (
                    <>
                      Reports to <span className="text-ink-200">{data.person.manager.name}</span>
                    </>
                  ) : (
                    "No reporting manager set"
                  )}
                </span>
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton title="Refresh" onClick={refresh} disabled={load.loading}>
              <RotateCw className={cn("size-4", load.loading && "animate-spin")} aria-hidden />
            </IconButton>
            <Link href={`/employees/${employeeId}`} className="rounded-md p-2 text-ink-400 hover:bg-ink-800 hover:text-ink-100" title="Open full profile page">
              <ExternalLink className="size-4" aria-hidden />
              <span className="sr-only">Open full profile page</span>
            </Link>
            <IconButton title="Close (Esc)" onClick={onClose}>
              <X className="size-4" aria-hidden />
            </IconButton>
          </div>
        </div>
        {data ? <TodayStrip data={data} /> : null}
        <div role="tablist" aria-label="Profile sections" className="relative flex gap-1 px-4">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "-mb-px border-b-2 px-3 py-2.5 text-sm transition-colors",
                tab === t.id ? "border-accent text-ink-50" : "border-transparent text-ink-400 hover:text-ink-200",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* body */}
      <div className="flex-1 overflow-y-auto px-5 py-5" role="tabpanel">
        {load.error ? <p className="mb-4 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-sm text-bad">{load.error}</p> : null}
        {!data ? (
          load.loading ? (
            <div className="flex h-40 items-center justify-center text-ink-400">
              <LoaderCircle className="size-5 animate-spin" aria-hidden />
              <span className="sr-only">Loading profile</span>
            </div>
          ) : null
        ) : tab === "today" ? (
          <TodayTab data={data} />
        ) : tab === "recent" ? (
          <RecentTab data={data} />
        ) : tab === "history" ? (
          <HistoryTab data={data} />
        ) : (
          <ProfileTab data={data} />
        )}
        {data ? <p className="mt-8 text-center text-[11px] text-ink-600">Loaded {formatDateTime(data.loadedAt, data.timezone)} · refresh for the latest saved report</p> : null}
      </div>
    </aside>
  );
}

function IconButton({ title, onClick, disabled, children }: { title: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} className="rounded-md p-2 text-ink-400 hover:bg-ink-800 hover:text-ink-100 disabled:opacity-50">
      {children}
      <span className="sr-only">{title}</span>
    </button>
  );
}

function TodayStrip({ data }: { data: FounderProfile }) {
  const todayReport = data.reports.find((r) => r.date === data.today);
  return (
    <div className="relative mx-5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-ink-800 bg-ink-900/70 px-3 py-2 text-xs">
      <span className="font-mono uppercase tracking-[0.2em] text-ink-500">{formatDay(data.today)}</span>
      {data.todayState === "submitted" && todayReport ? (
        <Badge tone="ok" dot>
          Submitted {formatDateTime(todayReport.submittedAt, data.timezone)}
        </Badge>
      ) : data.todayState === "draft" ? (
        <Badge tone="warn" dot>
          Report not submitted · draft in progress
        </Badge>
      ) : (
        <Badge tone="bad" dot>
          Report not submitted
        </Badge>
      )}
      {data.todayState !== "submitted" ? (
        <span className="text-ink-400">
          {data.latestSubmitted
            ? `Last report: ${formatDay(data.latestSubmitted.date)}, submitted ${formatDateTime(data.latestSubmitted.submittedAt, data.timezone)}`
            : "No report submitted yet"}
        </span>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Today

function TodayTab({ data }: { data: FounderProfile }) {
  const report = data.reports.find((r) => r.date === data.today);
  if (report) return <ReportDetail report={report} timezone={data.timezone} />;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-dashed border-ink-700 bg-ink-900/40 px-5 py-8 text-center">
        <CalendarClock className="mx-auto size-7 text-ink-500" aria-hidden />
        <p className="mt-3 font-medium text-ink-100">Report not submitted</p>
        <p className="mt-1 text-sm text-ink-400">
          {data.todayState === "draft" && data.draftUpdatedAt
            ? `${data.person.name} started today's report (last saved ${formatDateTime(data.draftUpdatedAt, data.timezone)}) but hasn't submitted it. Drafts stay private until they're submitted.`
            : `${data.person.name} hasn't submitted a report for ${formatDay(data.today, { weekday: true })}.`}
        </p>
      </div>
      {data.reports[0] ? (
        <div>
          <SectionTitle icon={<Clock className="size-3.5" />}>Latest submitted report · {formatDay(data.reports[0].date, { weekday: true })}</SectionTitle>
          <ReportDetail report={data.reports[0]} timezone={data.timezone} />
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Recent updates

function RecentTab({ data }: { data: FounderProfile }) {
  const recent = data.reports.slice(0, 7);
  const [open, setOpen] = useState<string | null>(null);
  const byProject = useMemo(() => projectUpdates(data.reports.filter((r) => r.date >= addDays(data.today, -29))), [data]);

  if (!data.reports.length) return <Empty>No submitted reports in the last {data.historyDays} days.</Empty>;
  return (
    <div className="space-y-6">
      <div>
        <SectionTitle icon={<Sparkles className="size-3.5" />}>Latest reports</SectionTitle>
        <ul className="space-y-2">
          {recent.map((r) => {
            const counts = countByStatus(r.tasks);
            const isOpen = open === r.id;
            return (
              <li key={r.id} className="rounded-xl border border-ink-800 bg-ink-900/50">
                <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} className="w-full px-4 py-3 text-left" aria-expanded={isOpen}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-ink-100">{formatDay(r.date, { weekday: true })}</span>
                    <span className="flex items-center gap-2">
                      <ReportHealthBadge status={r.overall} />
                      <ChevronDown className={cn("size-4 text-ink-500 transition-transform", isOpen && "rotate-180")} aria-hidden />
                    </span>
                  </div>
                  {r.summary ? <p className={cn("mt-1.5 text-sm text-ink-300", !isOpen && "line-clamp-2")}><LinkedText text={r.summary} /></p> : null}
                  <p className="mt-1.5 text-xs text-ink-500">
                    {r.tasks.length} task{r.tasks.length === 1 ? "" : "s"}
                    {(["completed", "in_progress", "blocked"] as TaskStatus[]).map((s) => (counts[s] ? ` · ${counts[s]} ${TASK_STATUS[s].label.toLowerCase()}` : ""))}
                    {" · submitted "}
                    {formatDateTime(r.submittedAt, data.timezone)}
                  </p>
                </button>
                {isOpen ? (
                  <div className="border-t border-ink-800 px-4 py-4">
                    <ReportDetail report={r} timezone={data.timezone} compact />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <SectionTitle icon={<FolderKanban className="size-3.5" />}>Project-wise updates · last 30 days</SectionTitle>
        {byProject.length ? (
          <div className="space-y-3">
            {byProject.map((group) => (
              <div key={group.key} className="rounded-xl border border-ink-800 bg-ink-900/40 p-3">
                <p className="text-sm font-medium text-ink-100">{group.name}</p>
                <ul className="mt-2 space-y-1.5">
                  {group.items.map((item) => (
                    <li key={item.task.id} className="flex items-start justify-between gap-3 text-sm">
                      <span className="min-w-0 text-ink-300">
                        <span className="mr-2 font-mono text-[11px] text-ink-500">{formatDay(item.date, { weekday: false })}</span>
                        {item.task.title}
                      </span>
                      <TaskStatusBadge status={item.task.status} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No tasks in submitted reports in the last 30 days.</Empty>
        )}
      </div>
    </div>
  );
}

function projectUpdates(reports: FounderReport[]) {
  const groups = new Map<string, { key: string; name: string; items: { date: string; task: FounderTask }[] }>();
  for (const r of reports) {
    for (const t of r.tasks) {
      const key = t.project?.id ?? "none";
      const group = groups.get(key) ?? { key, name: t.project?.name ?? "No project", items: [] };
      group.items.push({ date: r.date, task: t });
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => (a.key === "none" ? 1 : b.key === "none" ? -1 : b.items.length - a.items.length));
}

// ---------------------------------------------------------------- Work history

function HistoryTab({ data }: { data: FounderProfile }) {
  const [open, setOpen] = useState<string | null>(null);
  const byDate = new Map(data.history.map((h) => [h.date, h]));
  const reportById = new Map(data.reports.map((r) => [r.id, r]));
  const days = Array.from({ length: 30 }, (_, i) => addDays(data.today, i - 29));
  const submittedCount = days.filter((d) => byDate.get(d)?.state === "submitted").length;

  return (
    <div className="space-y-6">
      <div>
        <SectionTitle icon={<CalendarClock className="size-3.5" />}>
          Last 30 days · {submittedCount} report{submittedCount === 1 ? "" : "s"} submitted
        </SectionTitle>
        <div className="grid grid-cols-10 gap-1.5">
          {days.map((d) => {
            const h = byDate.get(d);
            return (
              <button
                key={d}
                type="button"
                disabled={h?.state !== "submitted"}
                onClick={() => h && setOpen(h.reportId)}
                title={`${formatDay(d, { weekday: true })}: ${h ? (h.state === "submitted" ? "submitted" : "draft, not submitted") : "no report"}`}
                className={cn(
                  "aspect-square rounded-md border text-[10px] font-mono",
                  h?.state === "submitted" ? "border-ok/40 bg-ok/20 text-ok hover:bg-ok/30" : h ? "border-warn/40 bg-warn/10 text-warn" : "border-ink-800 bg-ink-900 text-ink-600",
                  d === data.today && "ring-1 ring-accent",
                )}
              >
                {Number(d.slice(8))}
              </button>
            );
          })}
        </div>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-500">
          <Legend className="bg-ok/40">Submitted</Legend>
          <Legend className="bg-warn/40">Draft, not submitted</Legend>
          <Legend className="bg-ink-800">No report</Legend>
        </p>
      </div>

      <div>
        <SectionTitle icon={<FileText className="size-3.5" />}>Reports · last {data.historyDays} days</SectionTitle>
        {data.history.length ? (
          <ul className="divide-y divide-ink-800 rounded-xl border border-ink-800 bg-ink-900/40">
            {data.history.map((h) => {
              const report = reportById.get(h.reportId);
              const isOpen = open === h.reportId && Boolean(report);
              return (
                <li key={h.reportId}>
                  <button
                    type="button"
                    disabled={!report}
                    onClick={() => setOpen(isOpen ? null : h.reportId)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left disabled:cursor-default"
                    aria-expanded={isOpen}
                  >
                    <span>
                      <span className="block text-sm text-ink-100">{formatDay(h.date, { weekday: true, year: h.date.slice(0, 4) !== data.today.slice(0, 4) })}</span>
                      <span className="block text-xs text-ink-500">
                        {report ? `Submitted ${formatDateTime(report.submittedAt, data.timezone)} · ${report.tasks.length} task${report.tasks.length === 1 ? "" : "s"}` : "Draft, not submitted"}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {report ? <ReportHealthBadge status={report.overall} /> : <Badge tone="warn">Not submitted</Badge>}
                      {report ? <ChevronDown className={cn("size-4 text-ink-500 transition-transform", isOpen && "rotate-180")} aria-hidden /> : null}
                    </span>
                  </button>
                  {isOpen && report ? (
                    <div className="border-t border-ink-800 px-4 py-4">
                      <ReportDetail report={report} timezone={data.timezone} compact />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>No reports in the last {data.historyDays} days.</Empty>
        )}
      </div>
    </div>
  );
}

function Legend({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2.5 rounded-sm", className)} aria-hidden />
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- Profile

function ProfileTab({ data }: { data: FounderProfile }) {
  const p = data.person;
  return (
    <div className="space-y-6">
      <div>
        <SectionTitle>Introduction</SectionTitle>
        {p.bio ? <p className="whitespace-pre-line text-sm leading-relaxed text-ink-200">{p.bio}</p> : <Empty>No introduction yet.</Empty>}
      </div>
      <div>
        <SectionTitle>Responsibilities</SectionTitle>
        {p.responsibilities.length ? (
          <ul className="space-y-1.5 text-sm text-ink-200">
            {p.responsibilities.map((r) => (
              <li key={r} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-accent" aria-hidden />
                {r}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No responsibilities listed.</Empty>
        )}
      </div>
      {p.skills.length ? (
        <div>
          <SectionTitle>Skills & tools</SectionTitle>
          <div className="flex flex-wrap gap-1.5">
            {p.skills.map((s) => (
              <span key={s} className="rounded-md border border-ink-700 bg-ink-900 px-2 py-1 text-xs text-ink-200">
                {s}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <div>
        <SectionTitle>Current projects</SectionTitle>
        {data.projects.length ? (
          <ul className="space-y-2">
            {data.projects.map((proj) => (
              <li key={proj.id} className="flex items-center justify-between gap-3 rounded-lg border border-ink-800 bg-ink-900/40 px-3 py-2">
                <span className="min-w-0">
                  <Link href={`/projects/${proj.id}`} className="block truncate text-sm text-ink-100 hover:text-accent">
                    {proj.name}
                  </Link>
                  <span className="text-xs text-ink-500">{proj.owner ? "Project owner" : proj.memberRole ?? "Member"}</span>
                </span>
                <ProjectStatusBadge status={proj.status} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Not on any current project.</Empty>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-ink-500">Work email</dt>
          <dd className="truncate text-ink-200">{p.email}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">Joined</dt>
          <dd className="text-ink-200">{p.joinedOn ? formatDay(p.joinedOn, { weekday: false, year: true }) : "Not set"}</dd>
        </div>
      </dl>
    </div>
  );
}

// ---------------------------------------------------------------- shared

function ReportDetail({ report, timezone, compact }: { report: FounderReport; timezone: string; compact?: boolean }) {
  return (
    <div className="space-y-5">
      {!compact ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-400">
          <ReportHealthBadge status={report.overall} />
          <span>
            Submitted {formatDateTime(report.submittedAt, timezone)}
            {report.updatedAt !== report.submittedAt && Date.parse(report.updatedAt) - Date.parse(report.submittedAt) > 60_000
              ? ` · edited ${formatDateTime(report.updatedAt, timezone)}`
              : ""}
          </span>
        </div>
      ) : null}
      {report.summary ? (
        <div>
          <SectionTitle>Update</SectionTitle>
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink-200"><LinkedText text={report.summary} /></p>
        </div>
      ) : null}
      <TaskGroups tasks={report.tasks} />
      {report.blockers ? (
        <div className="rounded-xl border border-bad/30 bg-bad/5 p-3">
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-bad">
            <AlertTriangle className="size-3.5" aria-hidden /> Blockers
          </p>
          <p className="mt-1.5 whitespace-pre-line text-sm text-ink-200">{report.blockers}</p>
        </div>
      ) : null}
      {report.planTomorrow ? (
        <div>
          <SectionTitle>Plan for tomorrow</SectionTitle>
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink-200">{report.planTomorrow}</p>
        </div>
      ) : null}
      {report.links.length ? (
        <div>
          <SectionTitle icon={<Link2 className="size-3.5" />}>Links</SectionTitle>
          <ul className="space-y-1">
            {report.links.map((l) => (
              <li key={l}>
                <ExternalAnchor href={l}>{l}</ExternalAnchor>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.attachments.length ? (
        <div>
          <SectionTitle icon={<Paperclip className="size-3.5" />}>Attachments</SectionTitle>
          <ul className="space-y-1.5">
            {report.attachments.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 rounded-lg border border-ink-800 bg-ink-900/40 px-3 py-2 text-sm">
                {a.url ? <ExternalAnchor href={a.url}>{a.name}</ExternalAnchor> : <span className="truncate text-ink-400">{a.name} (unavailable)</span>}
                {a.sizeBytes != null ? <span className="shrink-0 text-xs text-ink-500">{formatBytes(a.sizeBytes)}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

const GROUP_ORDER: TaskStatus[] = ["completed", "in_progress", "blocked", "not_started"];

function TaskGroups({ tasks }: { tasks: FounderTask[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!tasks.length) return null; // reports are a message and files now; tasks only on older ones
  return (
    <div className="space-y-4">
      {GROUP_ORDER.map((status) => {
        const group = tasks.filter((t) => t.status === status);
        if (!group.length) return null;
        return (
          <div key={status}>
            <p className="mb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-ink-500">
              <TaskStatusBadge status={status} /> {group.length}
            </p>
            <ul className="space-y-1.5">
              {group.map((t) => {
                const isOpen = open === t.id;
                const hasDetail = Boolean(t.description || t.deliverableUrl || t.minutes != null || t.project);
                return (
                  <li key={t.id} className="rounded-lg border border-ink-800 bg-ink-900/50">
                    <button
                      type="button"
                      onClick={() => hasDetail && setOpen(isOpen ? null : t.id)}
                      className={cn("flex w-full items-center justify-between gap-3 px-3 py-2 text-left", !hasDetail && "cursor-default")}
                      aria-expanded={hasDetail ? isOpen : undefined}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm text-ink-100">{t.title}</span>
                        {t.project || t.minutes != null ? (
                          <span className="block truncate text-xs text-ink-500">
                            {[t.project?.name, formatMinutes(t.minutes)].filter(Boolean).join(" · ")}
                          </span>
                        ) : null}
                      </span>
                      {hasDetail ? <ChevronDown className={cn("size-4 shrink-0 text-ink-500 transition-transform", isOpen && "rotate-180")} aria-hidden /> : null}
                    </button>
                    {isOpen ? (
                      <div className="space-y-2 border-t border-ink-800 px-3 py-2.5 text-sm">
                        {t.description ? <p className="whitespace-pre-line text-ink-300">{t.description}</p> : <p className="text-ink-500">No description.</p>}
                        <dl className="grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <dt className="text-ink-500">Project</dt>
                            <dd className="text-ink-200">{t.project ? <Link href={`/projects/${t.project.id}`} className="hover:text-accent">{t.project.name}</Link> : "None"}</dd>
                          </div>
                          <div>
                            <dt className="text-ink-500">Time spent</dt>
                            <dd className="text-ink-200">{formatMinutes(t.minutes) ?? "Not logged"}</dd>
                          </div>
                        </dl>
                        {t.deliverableUrl ? <ExternalAnchor href={t.deliverableUrl}>Deliverable</ExternalAnchor> : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function ExternalAnchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 truncate text-sm text-accent hover:underline">
      <span className="truncate">{children}</span>
      <ExternalLink className="size-3 shrink-0" aria-hidden />
    </a>
  );
}

function SectionTitle({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <p className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-500">
      {icon}
      {children}
    </p>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-ink-500">{children}</p>;
}

function countByStatus(tasks: FounderTask[]): Record<TaskStatus, number> {
  const out: Record<TaskStatus, number> = { not_started: 0, in_progress: 0, completed: 0, blocked: 0 };
  for (const t of tasks) out[t.status] += 1;
  return out;
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
