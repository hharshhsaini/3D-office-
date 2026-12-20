"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Link2, ListPlus, LoaderCircle, Lock, Plus, Send, Trash2, X } from "lucide-react";
import { saveDailyReport, type SaveReportResult } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import type { ReportHealth, TaskStatus } from "@/lib/database.types";
import { REPORT_HEALTH, REPORT_HEALTH_ORDER, TASK_STATUS, TASK_STATUS_ORDER } from "@/lib/labels";
import type { EditorMode, EditorReport, EditorTask } from "./types";

type TaskDraft = {
  key: string;
  id: string;
  title: string;
  description: string;
  project_id: string;
  status: TaskStatus;
  hours: string;
  deliverable_url: string;
  open: boolean;
};

const healthStyles: Record<ReportHealth, string> = {
  on_track: "border-ok/50 bg-ok/10 text-ok",
  needs_attention: "border-warn/50 bg-warn/10 text-warn",
  blocked: "border-bad/50 bg-bad/10 text-bad",
  day_off: "border-ink-500 bg-ink-800 text-ink-200",
};
const statusStyles: Record<TaskStatus, string> = {
  not_started: "border-ink-500 bg-ink-800 text-ink-200",
  in_progress: "border-warn/50 bg-warn/10 text-warn",
  completed: "border-ok/50 bg-ok/10 text-ok",
  blocked: "border-bad/50 bg-bad/10 text-bad",
};

let keySeed = 0;
const newKey = () => `t${Date.now().toString(36)}${(keySeed++).toString(36)}`;

function toDraft(t: EditorTask): TaskDraft {
  return {
    key: t.id,
    id: t.id,
    title: t.title,
    description: t.description ?? "",
    project_id: t.project_id ?? "",
    status: t.status,
    hours: t.minutes_spent == null ? "" : String(Math.round((t.minutes_spent / 60) * 100) / 100),
    deliverable_url: t.deliverable_url ?? "",
    open: Boolean(t.description || t.deliverable_url),
  };
}

const blankTask = (): TaskDraft => ({
  key: newKey(),
  id: "",
  title: "",
  description: "",
  project_id: "",
  status: "in_progress",
  hours: "",
  deliverable_url: "",
  open: false,
});

function fromReport(report: EditorReport | null) {
  return {
    overall: report?.overall_status ?? ("on_track" as ReportHealth),
    summary: report?.summary ?? "",
    blockers: report?.blockers ?? "",
    plan: report?.plan_tomorrow ?? "",
    links: report?.links.length ? report.links : [],
    tasks: report?.tasks.length ? report.tasks.map(toDraft) : [blankTask()],
  };
}

export function ReportEditor({
  reportDate,
  report,
  mode,
  projects,
}: {
  reportDate: string;
  report: EditorReport | null;
  mode: EditorMode;
  projects: { id: string; name: string }[];
}) {
  const router = useRouter();
  const readOnly = mode.mode === "locked";
  const submitted = report?.status === "submitted";

  // re-sync from the server after each save (derived state, see React docs "storing information from previous renders")
  const version = `${reportDate}:${report?.updated_at ?? "new"}`;
  const [syncedVersion, setSyncedVersion] = useState(version);
  const [form, setForm] = useState(() => fromReport(report));
  const [dirty, setDirty] = useState(false);
  if (version !== syncedVersion) {
    setSyncedVersion(version);
    setForm(fromReport(report));
    setDirty(false);
  }

  const [result, setResult] = useState<SaveReportResult | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const issuesByPath = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of result?.issues ?? []) if (!map.has(i.path)) map.set(i.path, i.message);
    return map;
  }, [result]);

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  }
  function updateTask(key: string, patch: Partial<TaskDraft>) {
    setForm((f) => ({ ...f, tasks: f.tasks.map((t) => (t.key === key ? { ...t, ...patch } : t)) }));
    setDirty(true);
  }
  function moveTask(index: number, delta: number) {
    setForm((f) => {
      const tasks = [...f.tasks];
      const [t] = tasks.splice(index, 1);
      tasks.splice(index + delta, 0, t);
      return { ...f, tasks };
    });
    setDirty(true);
  }

  function save(submit: boolean) {
    setResult(null);
    const tasks = form.tasks
      .filter((t) => t.title.trim() || t.description.trim() || t.deliverable_url.trim())
      .map((t) => {
        const hours = t.hours.trim() === "" ? null : Number(t.hours);
        return {
          id: t.id,
          title: t.title,
          description: t.description,
          project_id: t.project_id,
          status: t.status,
          minutes_spent: hours == null || Number.isNaN(hours) ? null : Math.round(hours * 60),
          deliverable_url: t.deliverable_url,
        };
      });
    startTransition(async () => {
      const res = await saveDailyReport({
        report_date: reportDate,
        overall_status: form.overall,
        summary: form.summary,
        blockers: form.blockers,
        plan_tomorrow: form.plan,
        links: form.links.map((l) => l.trim()).filter(Boolean),
        tasks,
        submit,
      });
      setResult(res);
      if (res.ok) {
        setDirty(false);
        router.refresh();
      }
    });
  }

  const taskError = (i: number, field: string) => issuesByPath.get(`tasks.${i}.${field}`);
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name;

  return (
    <div className="space-y-6">
      {readOnly ? (
        <div className="flex items-start gap-3 rounded-xl border border-ink-700 bg-ink-900 px-4 py-3 text-sm text-ink-300">
          <Lock className="mt-0.5 size-4 shrink-0 text-ink-400" aria-hidden />
          This report is locked: submitted reports can only be edited for a limited time after submission. Ask a founder/admin if something important is missing.
        </div>
      ) : null}

      <Card>
        <CardHeader title="How did the day go?" description="Your overall status for the day." />
        <CardBody>
          <div role="radiogroup" aria-label="Overall status" className="grid gap-2 sm:grid-cols-4">
            {REPORT_HEALTH_ORDER.map((h) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={form.overall === h}
                disabled={readOnly}
                onClick={() => update("overall", h)}
                className={cn(
                  "rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-default",
                  form.overall === h ? healthStyles[h] : "border-ink-700 bg-ink-850 text-ink-300 hover:border-ink-500",
                )}
              >
                <span className="block text-sm font-medium">{REPORT_HEALTH[h].label}</span>
                <span className="block text-xs opacity-75">{REPORT_HEALTH[h].hint}</span>
              </button>
            ))}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Work completed today" description="A short summary in your own words." />
        <CardBody>
          <Textarea
            aria-label="Work completed today"
            value={form.summary}
            onChange={(e) => update("summary", e.target.value)}
            readOnly={readOnly}
            maxLength={5000}
            rows={4}
            placeholder="What did you finish or move forward today?"
          />
          {issuesByPath.get("summary") ? <p className="mt-1 text-xs text-bad">{issuesByPath.get("summary")}</p> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Tasks"
          description="One entry per task you worked on. Add more updates during the day: it's all one report."
          action={
            readOnly ? null : (
              <Button type="button" size="sm" variant="secondary" onClick={() => update("tasks", [...form.tasks, blankTask()])} disabled={form.tasks.length >= 30}>
                <ListPlus className="size-4" aria-hidden />
                Add task
              </Button>
            )
          }
        />
        <CardBody className="space-y-3">
          {form.tasks.length === 0 ? <p className="text-sm text-ink-500">No tasks recorded.</p> : null}
          {form.tasks.map((t, i) => (
            <div key={t.key} className="rounded-xl border border-ink-700 bg-ink-850/60 p-4">
              <div className="flex flex-wrap items-start gap-3">
                <span className="mt-2 font-mono text-xs text-ink-500">{String(i + 1).padStart(2, "0")}</span>
                <div className="min-w-[14rem] flex-1">
                  <Input
                    aria-label={`Task ${i + 1} title`}
                    value={t.title}
                    onChange={(e) => updateTask(t.key, { title: e.target.value })}
                    readOnly={readOnly}
                    maxLength={200}
                    placeholder="Task title"
                    className={taskError(i, "title") ? "border-bad" : undefined}
                  />
                  {taskError(i, "title") ? <p className="mt-1 text-xs text-bad">{taskError(i, "title")}</p> : null}
                </div>
                {readOnly ? null : (
                  <div className="flex items-center gap-1">
                    <button type="button" className="rounded-md p-2 text-ink-500 hover:bg-ink-800 hover:text-ink-100 disabled:opacity-30" disabled={i === 0} onClick={() => moveTask(i, -1)} title="Move up">
                      <ArrowUp className="size-4" aria-hidden />
                      <span className="sr-only">Move task up</span>
                    </button>
                    <button
                      type="button"
                      className="rounded-md p-2 text-ink-500 hover:bg-ink-800 hover:text-ink-100 disabled:opacity-30"
                      disabled={i === form.tasks.length - 1}
                      onClick={() => moveTask(i, 1)}
                      title="Move down"
                    >
                      <ArrowDown className="size-4" aria-hidden />
                      <span className="sr-only">Move task down</span>
                    </button>
                    <button
                      type="button"
                      className="rounded-md p-2 text-ink-500 hover:bg-ink-800 hover:text-bad"
                      onClick={() => update("tasks", form.tasks.filter((x) => x.key !== t.key))}
                      title="Remove task"
                    >
                      <Trash2 className="size-4" aria-hidden />
                      <span className="sr-only">Remove task</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5 pl-7" role="radiogroup" aria-label={`Task ${i + 1} status`}>
                {TASK_STATUS_ORDER.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={t.status === s}
                    disabled={readOnly}
                    onClick={() => updateTask(t.key, { status: s })}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-default",
                      t.status === s ? statusStyles[s] : "border-ink-700 text-ink-400 hover:border-ink-500",
                    )}
                  >
                    {TASK_STATUS[s].label}
                  </button>
                ))}
              </div>

              <div className="mt-3 grid gap-3 pl-7 sm:grid-cols-[1fr_9rem]">
                <Field label="Project or app" htmlFor={`project-${t.key}`}>
                  {readOnly ? (
                    <p className="text-sm text-ink-300">{projectName(t.project_id) ?? "None"}</p>
                  ) : (
                    <Select id={`project-${t.key}`} value={t.project_id} onChange={(e) => updateTask(t.key, { project_id: e.target.value })}>
                      <option value="">No project</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Hours (optional)" htmlFor={`hours-${t.key}`} error={taskError(i, "minutes_spent")}>
                  <Input
                    id={`hours-${t.key}`}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={24}
                    step={0.25}
                    value={t.hours}
                    readOnly={readOnly}
                    onChange={(e) => updateTask(t.key, { hours: e.target.value })}
                    placeholder="e.g. 1.5"
                  />
                </Field>
              </div>

              {t.open ? (
                <div className="mt-3 grid gap-3 pl-7">
                  <Field label="Details" htmlFor={`desc-${t.key}`} error={taskError(i, "description")}>
                    <Textarea
                      id={`desc-${t.key}`}
                      rows={2}
                      maxLength={4000}
                      value={t.description}
                      readOnly={readOnly}
                      onChange={(e) => updateTask(t.key, { description: e.target.value })}
                    />
                  </Field>
                  <Field label="Deliverable link" htmlFor={`link-${t.key}`} error={taskError(i, "deliverable_url")}>
                    <Input
                      id={`link-${t.key}`}
                      type="url"
                      value={t.deliverable_url}
                      readOnly={readOnly}
                      onChange={(e) => updateTask(t.key, { deliverable_url: e.target.value })}
                      placeholder="https://"
                    />
                  </Field>
                </div>
              ) : readOnly ? null : (
                <button type="button" className="mt-3 ml-7 inline-flex items-center gap-1 text-xs text-ink-400 hover:text-accent" onClick={() => updateTask(t.key, { open: true })}>
                  <Plus className="size-3.5" aria-hidden />
                  Add details or a deliverable link
                </button>
              )}
            </div>
          ))}
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Blockers or challenges" description="Anything slowing you down that someone could help with." />
          <CardBody>
            <Textarea aria-label="Blockers or challenges" value={form.blockers} onChange={(e) => update("blockers", e.target.value)} readOnly={readOnly} rows={4} maxLength={4000} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Plan for tomorrow" />
          <CardBody>
            <Textarea aria-label="Plan for tomorrow" value={form.plan} onChange={(e) => update("plan", e.target.value)} readOnly={readOnly} rows={4} maxLength={4000} />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Links to deliverables"
          description="Drive folders, Figma, PRs, published videos…"
          icon={<Link2 className="size-4" />}
          action={
            readOnly ? null : (
              <Button type="button" size="sm" variant="ghost" onClick={() => update("links", [...form.links, ""])} disabled={form.links.length >= 20}>
                <Plus className="size-4" aria-hidden />
                Add link
              </Button>
            )
          }
        />
        <CardBody className="space-y-2">
          {form.links.length === 0 ? <p className="text-sm text-ink-500">No links added.</p> : null}
          {form.links.map((link, i) => (
            <div key={i} className="flex items-center gap-2">
              {readOnly ? (
                <a href={link} target="_blank" rel="noreferrer" className="truncate text-sm text-accent hover:underline">
                  {link}
                </a>
              ) : (
                <>
                  <Input
                    aria-label={`Link ${i + 1}`}
                    type="url"
                    value={link}
                    placeholder="https://"
                    onChange={(e) => update("links", form.links.map((l, j) => (j === i ? e.target.value : l)))}
                    className={issuesByPath.get(`links.${i}`) ? "border-bad" : undefined}
                  />
                  <button type="button" className="rounded-md p-2 text-ink-500 hover:text-bad" onClick={() => update("links", form.links.filter((_, j) => j !== i))} title="Remove link">
                    <X className="size-4" aria-hidden />
                    <span className="sr-only">Remove link</span>
                  </button>
                </>
              )}
            </div>
          ))}
        </CardBody>
      </Card>

      {readOnly ? null : (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-700 bg-ink-900/95 px-4 py-3 shadow-xl shadow-black/40 backdrop-blur">
          <div className="min-w-0 flex-1">
            {result ? (
              <FormMessage state={{ ok: result.ok, message: result.message }} />
            ) : (
              <p className="text-sm text-ink-400">
                {dirty ? "Unsaved changes." : submitted ? "Submitted. You can still correct it while the edit window is open." : "Drafts are private until you submit."}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            {submitted ? null : (
              <Button type="button" variant="secondary" disabled={pending} onClick={() => save(false)}>
                {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
                Save draft
              </Button>
            )}
            <Button type="button" disabled={pending} onClick={() => save(true)}>
              {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
              {submitted ? "Save changes" : "Submit report"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
