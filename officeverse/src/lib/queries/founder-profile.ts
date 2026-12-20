import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { FounderProfile, FounderReport, FounderTask } from "@/components/office3d/founder-profile-types";
import type { DailyReport, ProjectStatus, TaskStatus } from "@/lib/database.types";
import { addDays, todayIn } from "@/lib/dates";
import { getCompanySettings } from "@/lib/settings";
import { BUCKETS, signedUrls } from "@/lib/storage";

const HISTORY_DAYS = 60;

type ReportRow = Pick<
  DailyReport,
  "id" | "report_date" | "status" | "overall_status" | "summary" | "blockers" | "plan_tomorrow" | "links" | "submitted_at" | "updated_at"
> & {
  work_tasks: {
    id: string;
    title: string;
    description: string | null;
    status: TaskStatus;
    project_id: string | null;
    minutes_spent: number | null;
    deliverable_url: string | null;
    position: number;
  }[];
  report_attachments: { id: string; storage_path: string; file_name: string; mime_type: string | null; size_bytes: number | null }[];
};

/**
 * The founder's view of one employee for the 3D office panel. Read with the founder's own
 * session, so row-level security still applies; callers must check the viewer is an admin.
 * Draft reports are reported as "not submitted" and their content is never returned.
 */
export async function loadFounderProfile(supabase: ServerSupabase, id: string): Promise<FounderProfile | null> {
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
  if (!profile) return null;

  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const since = addDays(today, -(HISTORY_DAYS - 1));

  const [deptRes, managerRes, membershipRes, ownedRes, reportsRes, latestRes] = await Promise.all([
    profile.department_id ? supabase.from("departments").select("name, color").eq("id", profile.department_id).maybeSingle() : Promise.resolve({ data: null }),
    profile.manager_id ? supabase.from("profiles").select("id, full_name").eq("id", profile.manager_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("project_members").select("project_id, member_role").eq("profile_id", id),
    supabase.from("projects").select("id").eq("owner_id", id),
    supabase
      .from("daily_reports")
      .select(
        "id, report_date, status, overall_status, summary, blockers, plan_tomorrow, links, submitted_at, updated_at, " +
          "work_tasks(id, title, description, status, project_id, minutes_spent, deliverable_url, position), " +
          "report_attachments(id, storage_path, file_name, mime_type, size_bytes)",
      )
      .eq("employee_id", id)
      .gte("report_date", since)
      .order("report_date", { ascending: false })
      .limit(HISTORY_DAYS),
    supabase
      .from("daily_reports")
      .select("report_date, submitted_at")
      .eq("employee_id", id)
      .eq("status", "submitted")
      .order("report_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (reportsRes.error) throw new Error(`Could not load reports: ${reportsRes.error.message}`);

  const rows = (reportsRes.data ?? []) as unknown as ReportRow[];
  const submitted = rows.filter((r) => r.status === "submitted" && r.submitted_at);

  const memberships = membershipRes.data ?? [];
  const ownedIds = (ownedRes.data ?? []).map((p) => p.id);
  const taskProjectIds = submitted.flatMap((r) => r.work_tasks.map((t) => t.project_id)).filter((p): p is string => Boolean(p));
  const projectIds = [...new Set([...memberships.map((m) => m.project_id), ...ownedIds, ...taskProjectIds])];
  const [{ data: projects }, photoUrls, attachmentUrls] = await Promise.all([
    projectIds.length
      ? supabase.from("projects").select("id, name, status").in("id", projectIds)
      : Promise.resolve({ data: [] as { id: string; name: string; status: ProjectStatus }[] }),
    signedUrls(supabase, BUCKETS.avatars, [profile.avatar_path]),
    signedUrls(
      supabase,
      BUCKETS.attachments,
      submitted.flatMap((r) => r.report_attachments.map((a) => a.storage_path)),
    ),
  ]);
  const projectById = new Map((projects ?? []).map((p) => [p.id, p]));

  const toTask = (t: ReportRow["work_tasks"][number]): FounderTask => {
    const project = t.project_id ? projectById.get(t.project_id) : null;
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      status: t.status,
      project: project ? { id: project.id, name: project.name } : null,
      minutes: t.minutes_spent,
      deliverableUrl: t.deliverable_url,
    };
  };

  const reports: FounderReport[] = submitted.map((r) => ({
    id: r.id,
    date: r.report_date,
    submittedAt: r.submitted_at as string,
    updatedAt: r.updated_at,
    overall: r.overall_status,
    summary: r.summary,
    blockers: r.blockers,
    planTomorrow: r.plan_tomorrow,
    links: r.links,
    tasks: r.work_tasks.slice().sort((a, b) => a.position - b.position).map(toTask),
    attachments: r.report_attachments.map((a) => ({
      id: a.id,
      name: a.file_name,
      sizeBytes: a.size_bytes,
      mimeType: a.mime_type,
      url: attachmentUrls[a.storage_path] ?? null,
    })),
  }));

  const todayRow = rows.find((r) => r.report_date === today);
  const current: ProjectStatus[] = ["planned", "active", "on_hold"];

  return {
    person: {
      id: profile.id,
      name: profile.full_name || "Unnamed",
      photoUrl: profile.avatar_path ? photoUrls[profile.avatar_path] ?? null : null,
      jobTitle: profile.job_title,
      department: deptRes.data ? { name: deptRes.data.name, color: deptRes.data.color } : null,
      manager: managerRes.data ? { id: managerRes.data.id, name: managerRes.data.full_name || "Unnamed" } : null,
      role: profile.role,
      email: profile.work_email,
      joinedOn: profile.date_of_joining,
      bio: profile.bio,
      responsibilities: profile.responsibilities,
      skills: profile.skills,
    },
    projects: [...new Set([...memberships.map((m) => m.project_id), ...ownedIds])].flatMap((pid) => {
      const p = projectById.get(pid);
      if (!p || !current.includes(p.status)) return [];
      return [{ id: p.id, name: p.name, status: p.status, memberRole: memberships.find((m) => m.project_id === pid)?.member_role ?? null, owner: ownedIds.includes(pid) }];
    }),
    timezone: settings.timezone,
    today,
    todayState: !todayRow ? "missing" : todayRow.status === "submitted" ? "submitted" : "draft",
    draftUpdatedAt: todayRow && todayRow.status === "draft" ? todayRow.updated_at : null,
    latestSubmitted: latestRes.data?.submitted_at ? { date: latestRes.data.report_date, submittedAt: latestRes.data.submitted_at } : null,
    reports,
    history: rows.map((r) => ({ date: r.report_date, state: r.status === "submitted" ? "submitted" : "draft", reportId: r.id, submittedAt: r.submitted_at })),
    historyDays: HISTORY_DAYS,
    loadedAt: new Date().toISOString(),
  };
}
