import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { todayIn } from "@/lib/dates";
import { officeSceneConfig } from "@/lib/office3d/config";
import { normalizeDeg, placementForSeat } from "@/lib/office3d/layout";
import { pickSeatedAvatar, readOfficeLayout, readSeatedAvatars } from "@/lib/office3d/layout-file";
import type { AvatarPlacement, RosterEntry } from "@/lib/office3d/types";
import { listActivePeople, listDepartments } from "@/lib/queries/people";
import { getCompanySettings } from "@/lib/settings";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { OfficeGame } from "./office-client";

export const metadata: Metadata = { title: "3D Office" };

/**
 * The founder's landing page. Founders/admins only: everyone else is sent to their dashboard
 * (requireAdmin reads the role from the database, not from the client).
 */
export default async function OfficePage({ searchParams }: PageProps<"/office">) {
  const viewer = await requireAdmin();
  const params = await searchParams;
  const focusId = typeof params.focus === "string" && /^[0-9a-f-]{36}$/i.test(params.focus) ? params.focus : null;

  const supabase = await createClient();
  const settings = await getCompanySettings();
  const today = todayIn(settings.timezone);
  const [registryRes, people, departments, todayRes, seatsRes, layout, seatedAvatars, pendingRes] = await Promise.all([
    supabase.from("avatar_registry").select("*").eq("enabled", true),
    listActivePeople(supabase),
    listDepartments(supabase),
    supabase.from("daily_reports").select("employee_id, status, submitted_at").eq("report_date", today),
    supabase.from("seat_assignments").select("seat_id, employee_id"),
    readOfficeLayout(),
    readSeatedAvatars(),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  if (registryRes.error) throw new Error(`Could not load the avatar registry: ${registryRes.error.message}`);
  if (seatsRes.error) throw new Error(`Could not load seats: ${seatsRes.error.message}`);
  if (todayRes.error) throw new Error(`Could not load today's reports: ${todayRes.error.message}`);

  const photos = await signedUrls(supabase, BUCKETS.avatars, [viewer.profile.avatar_path, ...people.map((p) => p.avatar_path)]);
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const personById = new Map(people.map((p) => [p.id, p]));
  const reportBy = new Map((todayRes.data ?? []).map((r) => [r.employee_id, r]));
  const registry = registryRes.data ?? [];
  const todayOf = (id: string): AvatarPlacement["today"] => {
    const report = reportBy.get(id);
    return report?.status === "submitted" ? "submitted" : report ? "draft" : "missing";
  };

  const label = (person: (typeof people)[number]) => {
    const dept = person.department_id ? deptById.get(person.department_id) : null;
    return {
      name: person.full_name || "Unnamed",
      title: person.job_title,
      department: dept?.name ?? null,
      color: dept?.color ?? null,
      photoUrl: person.avatar_path ? photos[person.avatar_path] ?? null : null,
    };
  };

  // 1) placements a founder set by hand in the avatar registry
  const avatars: AvatarPlacement[] = registry.flatMap((r) => {
    const person = personById.get(r.employee_id);
    if (!person || person.id === viewer.userId) return [];
    return [
      {
        employeeId: r.employee_id,
        modelUrl: r.model_url,
        animation: r.animation,
        position: [r.position_x, r.position_y, r.position_z],
        rotationDeg: [r.rotation_x_deg, r.rotation_y_deg, r.rotation_z_deg],
        scale: r.scale,
        seated: false,
        label: label(person),
        today: todayOf(person.id),
      },
    ];
  });
  // 2) everyone else sits on the seat they picked, as a seated avatar of their gender
  const seatById = new Map((layout?.seats ?? []).map((s) => [s.id, s]));
  const byHand = new Set(avatars.map((a) => a.employeeId));
  for (const a of seatsRes.data ?? []) {
    const person = personById.get(a.employee_id);
    const seat = seatById.get(a.seat_id);
    if (!person || !seat || person.id === viewer.userId || byHand.has(person.id)) continue;
    const modelUrl = pickSeatedAvatar(seatedAvatars, person.avatar_gender, person.id);
    // no avatar yet (gender not chosen): a labelled stand-in waits behind the chair instead
    const standing = placementForSeat(seat, layout?.colliders ?? []);
    avatars.push({
      employeeId: person.id,
      modelUrl,
      animation: null,
      position: modelUrl ? [seat.x, 0, seat.z] : standing.position,
      rotationDeg: [0, modelUrl ? normalizeDeg(seat.facingDeg + 180) : standing.rotationYDeg, 0],
      scale: 1,
      seated: Boolean(modelUrl),
      label: label(person),
      today: todayOf(person.id),
    });
  }
  const placed = new Set(avatars.map((a) => a.employeeId));

  const roster: RosterEntry[] = people
    .filter((p) => p.id !== viewer.userId)
    .map((p) => {
      const dept = p.department_id ? deptById.get(p.department_id) : null;
      return {
        id: p.id,
        name: p.full_name || "Unnamed",
        title: p.job_title,
        department: dept?.name ?? null,
        color: dept?.color ?? null,
        photoUrl: p.avatar_path ? photos[p.avatar_path] ?? null : null,
        placed: placed.has(p.id),
        today: todayOf(p.id),
        submittedAt: todayOf(p.id) === "submitted" ? reportBy.get(p.id)!.submitted_at : null,
      };
    });

  const p = viewer.profile;
  return (
    <OfficeGame
      config={officeSceneConfig()}
      avatars={avatars}
      roster={roster}
      focusId={focusId}
      viewer={{ name: p.full_name, photoUrl: p.avatar_path ? photos[p.avatar_path] ?? null : null }}
      today={today}
      timezone={settings.timezone}
      pendingApprovals={pendingRes.count ?? 0}
    />
  );
}
