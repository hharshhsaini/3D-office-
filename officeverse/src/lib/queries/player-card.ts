import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { ActiveViewer } from "@/lib/auth";
import type { PlayerCardData, PlayerTask } from "@/components/profile/player-card-types";
import type { DailyReport, TaskStatus } from "@/lib/database.types";
import { addDays, todayIn } from "@/lib/dates";
import { getCompanySettings } from "@/lib/settings";
import { BUCKETS, signedUrls } from "@/lib/storage";

type ReportRow = Pick<DailyReport, "id" | "report_date" | "status" | "overall_status" | "summary" | "blockers" | "submitted_at"> & {
  work_tasks: { id: string; title: string; status: TaskStatus; project_id: string | null; position: number }[];
};

/**
 * Everything the game-lobby profile shows, read with the viewer's session: row-level security
 * decides which reports and private details come back, so nothing here can over-share.
 */
export async function loadPlayerCard(supabase: ServerSupabase, viewer: ActiveViewer, id: string): Promise<PlayerCardData | null> {
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
  if (!profile || (profile.status !== "active" && viewer.profile.role !== "admin" && viewer.userId !== id)) return null;

  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const since = addDays(today, -27);
  const isSelf = viewer.userId === id;
  const viewerIsAdmin = viewer.profile.role === "admin";
  const reportsVisible = isSelf || viewerIsAdmin || settings.report_visibility === "all_employees";

  const [deptRes, managerRes, membershipRes, ownedRes, reportsRes, avatarRes, privateRes, urls] = await Promise.all([
    profile.department_id ? supabase.from("departments").select("name, color").eq("id", profile.department_id).maybeSingle() : Promise.resolve({ data: null }),
    profile.manager_id ? supabase.from("profiles").select("id, full_name").eq("id", profile.manager_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("project_members").select("project_id").eq("profile_id", id),
    supabase.from("projects").select("id").eq("owner_id", id),
    supabase
      .from("daily_reports")
      .select("id, report_date, status, overall_status, summary, blockers, submitted_at, work_tasks(id, title, status, project_id, position)")
      .eq("employee_id", id)
      .gte("report_date", addDays(today, -60))
      .order("report_date", { ascending: false })
      .limit(60),
    supabase.from("avatar_registry").select("model_url").eq("employee_id", id).maybeSingle(),
    isSelf || viewerIsAdmin ? supabase.from("profile_private").select("*").eq("profile_id", id).maybeSingle() : Promise.resolve({ data: null }),
    signedUrls(supabase, BUCKETS.avatars, [profile.avatar_path]),
  ]);

  const projectIds = [...new Set([...(membershipRes.data ?? []).map((m) => m.project_id), ...(ownedRes.data ?? []).map((p) => p.id)])];
  const reports = (reportsRes.data ?? []) as ReportRow[];
  const taskProjectIds = reports.flatMap((r) => r.work_tasks.map((t) => t.project_id)).filter((p): p is string => Boolean(p));
  const allProjectIds = [...new Set([...projectIds, ...taskProjectIds])];
  const { data: projects } = allProjectIds.length
    ? await supabase.from("projects").select("id, name, status").in("id", allProjectIds)
    : { data: [] as { id: string; name: string; status: "planned" | "active" | "on_hold" | "completed" | "archived" }[] };
  const projectName = new Map((projects ?? []).map((p) => [p.id, p.name]));

  const todayReport = reports.find((r) => r.report_date === today) ?? null;
  // the latest report the viewer can see (own drafts included; colleagues only see submitted ones)
  const latest = todayReport ?? reports[0] ?? null;
  const toTask = (t: ReportRow["work_tasks"][number]): PlayerTask => ({ id: t.id, title: t.title, status: t.status, project: t.project_id ? projectName.get(t.project_id) ?? null : null });
  const latestTasks = (latest?.work_tasks ?? []).slice().sort((a, b) => a.position - b.position).map(toTask);

  const recentSubmitted = reports.filter((r) => r.status === "submitted").slice(0, 6);
  const last30 = reports.filter((r) => r.report_date >= addDays(today, -29));

  return {
    id: profile.id,
    fullName: profile.full_name || "Unnamed",
    avatarUrl: profile.avatar_path ? urls[profile.avatar_path] ?? null : null,
    jobTitle: profile.job_title,
    department: deptRes.data ? { name: deptRes.data.name, color: deptRes.data.color } : null,
    role: profile.role,
    status: profile.status,
    manager: managerRes.data ? { id: managerRes.data.id, name: managerRes.data.full_name } : null,
    dateOfJoining: profile.date_of_joining,
    bio: profile.bio,
    skills: profile.skills,
    responsibilities: profile.responsibilities,
    workEmail: profile.work_email,
    avatarModelUrl: avatarRes.data?.model_url ?? null,
    projects: (projects ?? []).filter((p) => projectIds.includes(p.id) && p.status !== "archived").map((p) => ({ id: p.id, name: p.name, status: p.status })),
    today,
    reportsVisible,
    todayReport: todayReport
      ? { id: todayReport.id, status: todayReport.status, overall: todayReport.overall_status, summary: todayReport.summary, taskCount: todayReport.work_tasks.length }
      : null,
    latestReport: latest ? { id: latest.id, date: latest.report_date, status: latest.status, blockers: latest.blockers, tasks: latestTasks } : null,
    recent: recentSubmitted.map((r) => ({
      id: r.id,
      date: r.report_date,
      overall: r.overall_status,
      summary: r.summary,
      completed: r.work_tasks.filter((t) => t.status === "completed").length,
      total: r.work_tasks.length,
    })),
    history: Object.fromEntries(reports.filter((r) => r.report_date >= since).map((r) => [r.report_date, { id: r.id, status: r.status }])),
    stats: {
      reports30: last30.filter((r) => r.status === "submitted").length,
      tasksDone30: last30.filter((r) => r.status === "submitted").reduce((n, r) => n + r.work_tasks.filter((t) => t.status === "completed").length, 0),
      projects: projectIds.length,
    },
    privateDetails: privateRes.data
      ? {
          personalEmail: privateRes.data.personal_email,
          phone: privateRes.data.phone,
          emergencyName: privateRes.data.emergency_contact_name,
          emergencyPhone: privateRes.data.emergency_contact_phone,
          address: privateRes.data.address,
        }
      : null,
    isSelf,
    viewerIsAdmin,
  };
}
