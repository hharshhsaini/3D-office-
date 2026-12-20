"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import type { AccountStatus } from "@/lib/database.types";
import { friendlyError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import {
  adminProfileSchema,
  avatarSchema,
  departmentSchema,
  fieldErrors,
  invitationSchema,
  settingsSchema,
} from "@/lib/validation";
import type { FormState } from "@/components/ui/form-message";

// Every action re-checks the admin role here, and row-level security plus the database guards
// enforce it again: a hidden button is never the only protection.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function setAccountStatus(profileId: string, status: AccountStatus): Promise<void> {
  await requireAdmin();
  if (!UUID_RE.test(profileId) || !["pending", "active", "suspended"].includes(status)) return;
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ status }).eq("id", profileId);
  if (error) throw new Error(friendlyError(error));
  revalidatePath("/admin", "layout");
  revalidatePath("/directory");
}

export async function updateEmployeeAdminFields(profileId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireAdmin();
  const parsed = adminProfileSchema.safeParse({
    job_title: formData.get("job_title") ?? "",
    department_id: formData.get("department_id") ?? "",
    manager_id: formData.get("manager_id") ?? "",
    date_of_joining: formData.get("date_of_joining") ?? "",
    role: formData.get("role"),
    status: formData.get("status"),
    responsibilities: formData.get("responsibilities") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  if (parsed.data.manager_id === profileId) return { ok: false, message: "Someone can't report to themselves.", fieldErrors: { manager_id: ["Choose someone else"] } };
  if (profileId === viewer.userId && (parsed.data.role !== "admin" || parsed.data.status !== "active")) {
    // the database also refuses to remove the last active admin
    return { ok: false, message: "Ask another founder/admin to change your own role or status." };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ ...parsed.data, job_title: parsed.data.job_title ?? null })
    .eq("id", profileId);
  if (error) return { ok: false, message: friendlyError(error) };
  revalidatePath("/admin", "layout");
  revalidatePath(`/employees/${profileId}`);
  revalidatePath("/directory");
  return { ok: true, message: "Employee updated." };
}

export async function createInvitation(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireAdmin();
  const parsed = invitationSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
    department_id: formData.get("department_id") ?? "",
    job_title: formData.get("job_title") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { data: allowed } = await supabase.rpc("signup_email_allowed", { p_email: parsed.data.email });
  if (allowed === false) return { ok: false, message: "That email domain isn't in the allowed company domains (Settings).", fieldErrors: { email: ["Not a company domain"] } };
  const { error } = await supabase.from("invitations").insert({ ...parsed.data, job_title: parsed.data.job_title ?? null, invited_by: viewer.userId });
  if (error) return { ok: false, message: error.code === "23505" ? "There's already an open invitation for this email." : friendlyError(error) };
  revalidatePath("/admin/people");
  return {
    ok: true,
    message: `Invitation recorded for ${parsed.data.email}. Ask them to sign up with this email: they get access as soon as they confirm it.`,
  };
}

export async function revokeInvitation(id: string): Promise<void> {
  await requireAdmin();
  if (!UUID_RE.test(id)) return;
  const supabase = await createClient();
  await supabase.from("invitations").update({ revoked_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/admin/people");
}

function readDepartment(formData: FormData) {
  return departmentSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") ?? "",
    color: formData.get("color") ?? "",
    sort_order: formData.get("sort_order") ?? 0,
  });
}

export async function createDepartment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const parsed = readDepartment(formData);
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("departments").insert({ ...parsed.data, description: parsed.data.description ?? null });
  if (error) return { ok: false, message: error.code === "23505" ? "A department with this name already exists." : friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Department added." };
}

export async function updateDepartment(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const parsed = readDepartment(formData);
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("departments").update({ ...parsed.data, description: parsed.data.description ?? null }).eq("id", id);
  if (error) return { ok: false, message: error.code === "23505" ? "A department with this name already exists." : friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved." };
}

export async function deleteDepartment(id: string): Promise<void> {
  await requireAdmin();
  if (!UUID_RE.test(id)) return;
  const supabase = await createClient();
  // people and projects in it keep their records; their department becomes "not set"
  await supabase.from("departments").delete().eq("id", id);
  revalidatePath("/", "layout");
}

export async function updateCompanySettings(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const parsed = settingsSchema.safeParse({
    company_name: formData.get("company_name"),
    allowed_email_domains: formData.get("allowed_email_domains") ?? "",
    timezone: formData.get("timezone"),
    report_visibility: formData.get("report_visibility"),
    report_edit_window_hours: formData.get("report_edit_window_hours"),
    report_backfill_days: formData.get("report_backfill_days"),
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  if (!Intl.supportedValuesOf("timeZone").includes(parsed.data.timezone) && parsed.data.timezone !== "UTC") {
    return { ok: false, message: "Choose a time zone from the list.", fieldErrors: { timezone: ["Unknown time zone"] } };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("company_settings").update(parsed.data).eq("id", true);
  if (error) return { ok: false, message: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Settings saved." };
}

export async function saveAvatarEntry(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireAdmin();
  const parsed = avatarSchema.safeParse({
    employee_id: formData.get("employee_id"),
    model_url: formData.get("model_url") ?? "",
    animation: formData.get("animation") ?? "",
    seat_id: formData.get("seat_id") ?? "",
    position_x: formData.get("position_x") || 0,
    position_y: formData.get("position_y") || 0,
    position_z: formData.get("position_z") || 0,
    rotation_x_deg: formData.get("rotation_x_deg") || 0,
    rotation_y_deg: formData.get("rotation_y_deg") || 0,
    rotation_z_deg: formData.get("rotation_z_deg") || 0,
    scale: formData.get("scale") || 1,
    enabled: formData.get("enabled") === "on",
    notes: formData.get("notes") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase
    .from("avatar_registry")
    .upsert(
      {
        ...parsed.data,
        animation: parsed.data.animation ?? null,
        seat_id: parsed.data.seat_id ?? null,
        notes: parsed.data.notes ?? null,
        updated_by: viewer.userId,
      },
      { onConflict: "employee_id" },
    );
  if (error) return { ok: false, message: friendlyError(error) };
  revalidatePath("/admin/avatars");
  revalidatePath("/office");
  return { ok: true, message: "Avatar placement saved." };
}

export async function deleteAvatarEntry(id: string): Promise<void> {
  await requireAdmin();
  if (!UUID_RE.test(id)) return;
  const supabase = await createClient();
  await supabase.from("avatar_registry").delete().eq("id", id);
  revalidatePath("/admin/avatars");
  revalidatePath("/office");
}
