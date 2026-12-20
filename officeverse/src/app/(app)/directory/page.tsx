import type { Metadata } from "next";
import Link from "next/link";
import { Search, Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { inputBaseClass } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { isAdmin, requireActiveViewer } from "@/lib/auth";
import { isIsoDate, todayIn } from "@/lib/dates";
import { readOfficeLayout } from "@/lib/office3d/layout-file";
import { listActivePeople, listDepartments } from "@/lib/queries/people";
import { getCompanySettings } from "@/lib/settings";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Team" };

/** Everyone in the company as one list: role, team, manager, seat and today's report. */
export default async function DirectoryPage({ searchParams }: PageProps<"/directory">) {
  const viewer = await requireActiveViewer();
  const admin = isAdmin(viewer);
  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const dept = typeof params.department === "string" ? params.department : "";
  const reportDate = typeof params.date === "string" && isIsoDate(params.date) && params.date <= today ? params.date : today;
  const reportFilter = admin && (params.report === "submitted" || params.report === "draft" || params.report === "missing") ? params.report : "";

  const supabase = await createClient();
  const [people, departments, reportsRes, seatsRes, layout] = await Promise.all([
    listActivePeople(supabase),
    listDepartments(supabase),
    // admins see drafts too; colleagues only see submitted reports the company shares
    supabase.from("daily_reports").select("employee_id, status").eq("report_date", reportDate),
    supabase.from("seat_assignments").select("seat_id, employee_id"),
    readOfficeLayout(),
  ]);
  const reportState = new Map((reportsRes.data ?? []).map((r) => [r.employee_id, r.status]));
  const deptMap = new Map(departments.map((d) => [d.id, d]));
  const nameOf = new Map(people.map((p) => [p.id, p.full_name || "Unnamed"]));
  const seatLabel = new Map((layout?.seats ?? []).map((s) => [s.id, s.label]));
  const seatOf = new Map((seatsRes.data ?? []).map((a) => [a.employee_id, seatLabel.get(a.seat_id) ?? null]));

  const needle = q.toLowerCase();
  const filtered = people.filter((p) => {
    if (needle && !p.full_name.toLowerCase().includes(needle) && !(p.job_title ?? "").toLowerCase().includes(needle)) return false;
    if (dept && p.department_id !== dept) return false;
    if (reportFilter) {
      const s = reportState.get(p.id);
      if (reportFilter === "missing" ? Boolean(s) : s !== reportFilter) return false;
    }
    return true;
  });
  const urls = await signedUrls(supabase, BUCKETS.avatars, filtered.map((p) => p.avatar_path));
  const filtering = Boolean(q || dept || reportFilter || reportDate !== today);
  const control = cn(inputBaseClass, "h-9 py-0");
  // when reports are founders-only, colleagues can't tell who reported: don't pretend nobody did
  const showReports = admin || settings.report_visibility !== "admins_only";

  return (
    <>
      <PageHeader title="Team" description={`${people.length} ${people.length === 1 ? "person" : "people"}`} />

      <form action="/directory" className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-56 flex-1 sm:max-w-xs">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-500" aria-hidden />
          <input name="q" defaultValue={q} placeholder="Search name or role" className={cn(control, "w-full pl-9")} />
        </label>
        <select name="department" defaultValue={dept} aria-label="Team" className={control}>
          <option value="">All teams</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        {admin ? (
          <>
            <select name="report" defaultValue={reportFilter} aria-label="Report status" className={control}>
              <option value="">Any report</option>
              <option value="submitted">Submitted</option>
              <option value="draft">Draft only</option>
              <option value="missing">No report</option>
            </select>
            <input type="date" name="date" defaultValue={reportDate} max={today} aria-label="Report date" className={control} />
          </>
        ) : null}
        <button type="submit" className={buttonClass("secondary", "sm", "h-9")}>
          Filter
        </button>
        {filtering ? (
          <Link href="/directory" className={buttonClass("ghost", "sm", "h-9")}>
            Clear
          </Link>
        ) : null}
      </form>

      {filtered.length === 0 ? (
        <EmptyState icon={<Users className="size-8" />} title="No one matches" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-ink-800 bg-ink-900">
          <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_8rem] gap-4 border-b border-ink-800 px-4 py-2 text-xs font-medium text-ink-500 md:grid">
            <span>Name</span>
            <span>Team</span>
            <span>Reports to</span>
            <span>Seat</span>
            <span>{showReports ? (reportDate === today ? "Today" : "That day") : ""}</span>
          </div>
          <ul className="divide-y divide-ink-800">
            {filtered.map((p) => {
              const d = p.department_id ? deptMap.get(p.department_id) : null;
              const s = reportState.get(p.id);
              const manager = p.manager_id ? nameOf.get(p.manager_id) ?? null : null;
              const seat = seatOf.get(p.id) ?? null;
              return (
                <li key={p.id}>
                  <Link
                    href={`/employees/${p.id}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-ink-850 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_8rem]"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Avatar size="sm" name={p.full_name} src={p.avatar_path ? urls[p.avatar_path] : null} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-ink-100">
                          {p.full_name || "Unnamed"}
                          {p.id === viewer.userId ? <span className="font-normal text-ink-500"> · you</span> : null}
                        </span>
                        <span className="block truncate text-sm text-ink-400">
                          {p.job_title ?? (p.role === "admin" ? "Founder" : "Role not set")}
                        </span>
                      </span>
                    </span>
                    <span className="hidden truncate text-sm md:block">
                      {d ? (
                        <span className="inline-flex items-center gap-1.5 text-ink-300">
                          <span className="size-2 shrink-0 rounded-full" style={{ background: d.color ?? "var(--color-ink-500)" }} />
                          {d.name}
                        </span>
                      ) : (
                        <span className="text-ink-600">—</span>
                      )}
                    </span>
                    <span className="hidden truncate text-sm text-ink-300 md:block">{manager ?? <span className="text-ink-600">—</span>}</span>
                    <span className="hidden truncate text-sm text-ink-300 md:block">{seat ?? <span className="text-ink-600">—</span>}</span>
                    {showReports ? <ReportCell state={s} admin={admin} /> : <span />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

function ReportCell({ state, admin }: { state: string | undefined; admin: boolean }) {
  if (state === "submitted") return <span className="text-sm text-ok">Submitted</span>;
  if (admin && state === "draft") return <span className="text-sm text-warn">Draft</span>;
  return <span className="text-sm text-ink-500">No report</span>;
}
