"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getViewer, requireActiveViewer } from "@/lib/auth";
import { landingPath } from "@/lib/landing";
import { friendlyError } from "@/lib/errors";
import { BUCKETS } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { fieldErrors, onboardingSchema, ownProfileSchema, privateProfileSchema } from "@/lib/validation";
import type { FormState } from "@/components/ui/form-message";

export async function updateOwnProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireActiveViewer();
  const parsed = ownProfileSchema.safeParse({
    full_name: formData.get("full_name"),
    avatar_gender: formData.get("avatar_gender") || null,
    bio: formData.get("bio") ?? "",
    responsibilities: formData.get("responsibilities") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ ...parsed.data, bio: parsed.data.bio ?? null })
    .eq("id", viewer.userId);
  if (error) return { ok: false, message: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile saved." };
}

export async function updatePrivateProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireActiveViewer();
  const parsed = privateProfileSchema.safeParse({
    personal_email: formData.get("personal_email") ?? "",
    phone: formData.get("phone") ?? "",
    emergency_contact_name: formData.get("emergency_contact_name") ?? "",
    emergency_contact_phone: formData.get("emergency_contact_phone") ?? "",
    address: formData.get("address") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const values = {
    personal_email: parsed.data.personal_email,
    phone: parsed.data.phone ?? null,
    emergency_contact_name: parsed.data.emergency_contact_name ?? null,
    emergency_contact_phone: parsed.data.emergency_contact_phone ?? null,
    address: parsed.data.address ?? null,
  };
  const { error } = await supabase.from("profile_private").upsert({ profile_id: viewer.userId, ...values }, { onConflict: "profile_id" });
  if (error) return { ok: false, message: friendlyError(error) };
  revalidatePath("/profile");
  return { ok: true, message: "Private details saved." };
}

/** Called after the browser uploaded a new picture into the user's own storage folder. */
export async function setProfilePicture(path: string | null): Promise<{ ok: boolean; message?: string }> {
  const viewer = await requireActiveViewer();
  if (path !== null && (!path.startsWith(`${viewer.userId}/`) || path.length > 500 || path.includes(".."))) {
    return { ok: false, message: "Invalid file location." };
  }
  const supabase = await createClient();
  const previous = viewer.profile.avatar_path;
  const { error } = await supabase.from("profiles").update({ avatar_path: path }).eq("id", viewer.userId);
  if (error) return { ok: false, message: friendlyError(error) };
  if (previous && previous !== path) {
    await supabase.storage.from(BUCKETS.avatars).remove([previous]); // best effort clean-up
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Right after sign-up: the new joiner's role, manager, responsibilities and a short bio. Works
 * before approval too; the database lets people set their title and manager only while empty.
 */
export async function completeOnboarding(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (!viewer.profile) return { ok: false, message: "Your profile isn't ready yet. Sign out and in again." };
  const parsed = onboardingSchema.safeParse({
    job_title: formData.get("job_title") ?? "",
    manager_id: formData.get("manager_id") ?? "",
    responsibilities: formData.get("responsibilities") ?? "",
    bio: formData.get("bio") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({
      job_title: parsed.data.job_title,
      manager_id: parsed.data.manager_id,
      responsibilities: parsed.data.responsibilities,
      bio: parsed.data.bio ?? null,
    })
    .eq("id", viewer.userId);
  if (error) return { ok: false, message: friendlyError(error) };
  revalidatePath("/", "layout");
  redirect(landingPath({ ...viewer.profile, job_title: parsed.data.job_title }));
}
