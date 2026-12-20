import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, ListTodo } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ReportStatusBadge, TaskStatusBadge } from "@/components/ui/status-badges";
import { requireActiveViewer } from "@/lib/auth";
import type { TaskStatus } from "@/lib/database.types";
import { addDays, formatDay, formatMinutes, todayIn } from "@/lib/dates";
import { TASK_STATUS, TASK_STATUS_ORDER } from "@/lib/labels";
import { getCompanySettings } from "@/lib/settings";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My tasks" };

const WINDOW_DAYS = 30;
type Filter = "open" | "all" | TaskStatus;

/** Every task from the employee's own daily reports in the last 30 days, by status. */
export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const viewer = await requireActiveViewer();
  const params = await searchParams;
  const filter: Filter =
    params.status === "all" || TASK_STATUS_ORDER.includes(params.status as TaskStatus) ? (params.status as Filter) : "open";
  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const supabase = await createClient();

  const { data: reports, error } = await supabase
    .from("daily_reports")
    .select("id, report_date, status")
    .eq("employee_id", viewer.userId)
    .gte("report_date", addDays(today, -(WINDOW_DAYS - 1)))
    .order("report_date", { ascending: false });
  if (error) throw new Error(`Could not load your reports: ${error.message}`);
  const reportIds = (reports ?? []).map((r) => r.id);

  const { data: tasks, error: taskError } = reportIds.length
    ? await supabase
        .from("work_tasks")
        .select("id, report_id, title, description, status, project_id, minutes_spent, deliverable_url, position")
        .in("report_id", reportIds)
        .order("position")
    : { data: [], error: null };
  if (taskError) throw new Error(`Could not load your tasks: ${taskError.message}`);

  const projectIds = [...new Set((tasks ?? []).map((t) => t.project_id).filter((p): p is string => Boolean(p)))];
  const { data: projects } = projectIds.length ? await supabase.from("projects").select("id, name").in("id", projectIds) : { data: [] };
  const projectName = new Map((projects ?? []).map((p) => [p.id, p.name]));

  const all = tasks ?? [];
  const counts = Object.fromEntries(TASK_STATUS_ORDER.map((s) => [s, all.filter((t) => t.status === s).length])) as Record<TaskStatus, number>;
  const visible = all.filter((t) => (filter === "all" ? true : filter === "open" ? t.status !== "completed" : t.status === filter));
  const byReport = (reports ?? [])
    .map((r) => ({ report: r, tasks: visible.filter((t) => t.report_id === r.id) }))
    .filter((g) => g.tasks.length);

  const filters: { key: Filter; label: string; count: number }[] = [
    { key: "open", label: "Open", count: all.length - counts.completed },
    ...TASK_STATUS_ORDER.map((s) => ({ key: s as Filter, label: TASK_STATUS[s].label, count: counts[s] })),
    { key: "all", label: "All", count: all.length },
  ];

  return (
    <>
      <PageHeader
       
        title="My tasks"
        description={`Tasks from your daily reports in the last ${WINDOW_DAYS} days. Update a task's status in that day's report.`}
        actions={
          <LinkButton href="/daily" variant="secondary">
            <ListTodo className="size-4" aria-hidden /> Today&apos;s report
          </LinkButton>
        }
      />

      <div className="mb-6 flex flex-wrap gap-2">
        {filters.map((f) => (
          <Link
            key={f.key}
            href={`/tasks?status=${f.key}`}
            className={cn("rounded-full border px-3 py-1 text-sm", filter === f.key ? "border-accent bg-accent/10 text-accent" : "border-ink-700 text-ink-400 hover:text-ink-100")}
          >
            {f.label} <span className="text-ink-500">{f.count}</span>
          </Link>
        ))}
      </div>

      {!byReport.length ? (
        <EmptyState icon={<ListTodo className="size-8" />} title={all.length ? "Nothing in this filter" : "No tasks yet"}>
          {all.length ? "Try another status." : "Tasks you add to your daily reports show up here."}
        </EmptyState>
      ) : (
        <div className="space-y-4">
          {byReport.map(({ report, tasks: group }) => (
            <Card key={report.id}>
              <CardHeader
                title={formatDay(report.report_date, { weekday: true })}
                action={
                  <span className="flex items-center gap-2">
                    <ReportStatusBadge status={report.status} />
                    <Link href={`/daily/${report.id}`} className="text-xs text-accent hover:underline">
                      Open report
                    </Link>
                  </span>
                }
              />
              <CardBody className="p-0">
                <ul className="divide-y divide-ink-800">
                  {group.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-ink-100">{t.title}</p>
                        {t.description ? <p className="mt-0.5 line-clamp-2 text-xs text-ink-400">{t.description}</p> : null}
                        <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-500">
                          {t.project_id ? <span>{projectName.get(t.project_id) ?? "Project"}</span> : null}
                          {formatMinutes(t.minutes_spent) ? <span>{formatMinutes(t.minutes_spent)}</span> : null}
                          {t.deliverable_url ? (
                            <a href={t.deliverable_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                              Deliverable <ExternalLink className="size-3" aria-hidden />
                            </a>
                          ) : null}
                        </p>
                      </div>
                      <TaskStatusBadge status={t.status} />
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
