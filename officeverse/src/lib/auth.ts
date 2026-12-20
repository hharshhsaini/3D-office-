import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnv } from "@/lib/env";
import type { Profile } from "@/lib/database.types";

/** The signed-in user (verified JWT claims) and their profile, read once per request. */
export type Viewer = { userId: string; email: string | null; profile: Profile | null };
export type ActiveViewer = Viewer & { profile: Profile };

export const getViewer = cache(async (): Promise<Viewer | null> => {
  if (!supabaseEnv()) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", claims.sub).maybeSingle();
  return { userId: claims.sub, email: typeof claims.email === "string" ? claims.email : null, profile };
});

export function isAdmin(viewer: Viewer | null): boolean {
  return viewer?.profile?.role === "admin" && viewer.profile.status === "active";
}

/** Signed in and approved; otherwise redirects to /login or /pending. */
export async function requireActiveViewer(): Promise<ActiveViewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (!viewer.profile || viewer.profile.status !== "active") redirect("/pending");
  return viewer as ActiveViewer;
}

/** Founder/admin only; everyone else is sent back to their dashboard. */
export async function requireAdmin(): Promise<ActiveViewer> {
  const viewer = await requireActiveViewer();
  if (viewer.profile.role !== "admin") redirect("/dashboard");
  return viewer;
}
