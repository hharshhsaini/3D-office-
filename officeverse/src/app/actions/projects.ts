"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAdmin, requireActiveViewer } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { fieldErrors, projectSchema } from "@/lib/validation";
import type { FormState } from "@/components/ui/form-message";

function readProject(formData: FormData) {
  return projectSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") ?? "",
    department_id: formData.get("department_id") ?? "",
    owner_id: formData.get("owner_id") ?? "",
    status: formData.get("status"),
    start_date: formData.get("start_date") ?? "",
    deadline: formData.get("deadline") ?? "",
  });
}

export async function createProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireActiveViewer();
  if (!isAdmin(viewer)) return { ok: false, message: "Only founders/admins can create projects." };
  const parsed = readProject(formData);
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .insert({ ...parsed.data, description: parsed.data.description ?? null, created_by: viewer.userId })
    .select("id")
    .single();
  if (error) return { ok: false, message: error.code === "23505" ? "A project with this name already exists." : friendlyError(error) };
  revalidatePath("/projects");
  redirect(`/projects/${data.id}`);
}

export async function updateProject(projectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireActiveViewer();
  const parsed = readProject(formData);
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  // row-level security allows admins and the project owner
  const { data, error } = await supabase
    .from("projects")
    .update({ ...parsed.data, description: parsed.data.description ?? null })
    .eq("id", projectId)
    .select("id");
  if (error) return { ok: false, message: error.code === "23505" ? "A project with this name already exists." : friendlyError(error) };
  if (!data?.length) return { ok: false, message: "You can't edit this project." };
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  return { ok: true, message: "Project saved." };
}

const memberSchema = z.object({
  profile_id: z.string().uuid("Choose a person"),
  member_role: z.string().trim().max(60).optional().transform((v) => (v ? v : null)),
});

export async function addProjectMember(projectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireActiveViewer();
  const parsed = memberSchema.safeParse({ profile_id: formData.get("profile_id"), member_role: formData.get("member_role") ?? "" });
  if (!parsed.success) return { ok: false, message: "Choose a person to add.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("project_members").insert({ project_id: projectId, ...parsed.data, added_by: viewer.userId });
  if (error) return { ok: false, message: error.code === "23505" ? "Already a member." : friendlyError(error) };
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
  return { ok: true, message: "Member added." };
}

export async function removeProjectMember(projectId: string, profileId: string): Promise<void> {
  await requireActiveViewer();
  const supabase = await createClient();
  await supabase.from("project_members").delete().eq("project_id", projectId).eq("profile_id", profileId);
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
}
