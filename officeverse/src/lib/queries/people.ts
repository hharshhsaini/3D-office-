import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { AvatarGender, Department } from "@/lib/database.types";

export type PersonSummary = {
  id: string;
  full_name: string;
  job_title: string | null;
  department_id: string | null;
  avatar_path: string | null;
  role: "employee" | "admin";
  avatar_gender: AvatarGender | null;
  manager_id: string | null;
};

const PERSON_COLUMNS = "id, full_name, job_title, department_id, avatar_path, role, avatar_gender, manager_id";

/** Active colleagues (row-level security already limits what the viewer can see). */
export async function listActivePeople(supabase: ServerSupabase): Promise<PersonSummary[]> {
  const { data, error } = await supabase.from("profiles").select(PERSON_COLUMNS).eq("status", "active").order("full_name");
  if (error) throw new Error(`Could not load people: ${error.message}`);
  return data ?? [];
}

export async function listDepartments(supabase: ServerSupabase): Promise<Department[]> {
  const { data, error } = await supabase.from("departments").select("*").order("sort_order").order("name");
  if (error) throw new Error(`Could not load departments: ${error.message}`);
  return data ?? [];
}

export function byId<T extends { id: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((r) => [r.id, r]));
}
