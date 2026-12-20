import type { Profile } from "@/lib/database.types";

/** New employees say what their role is and who they report to before anything else. */
export function needsOnboarding(profile: Pick<Profile, "role" | "job_title"> | null | undefined): boolean {
  return Boolean(profile && profile.role !== "admin" && !profile.job_title);
}

/**
 * Where someone lands after signing in: new joiners first describe their job (/welcome),
 * unapproved accounts wait (/pending), founders/admins go straight into the 3D office and
 * employees to their dashboard (which asks for a seat first if they haven't picked one).
 */
export function landingPath(profile: Pick<Profile, "role" | "status" | "job_title"> | null | undefined): string {
  if (needsOnboarding(profile)) return "/welcome";
  if (!profile || profile.status !== "active") return "/pending";
  return profile.role === "admin" ? "/office" : "/dashboard";
}
