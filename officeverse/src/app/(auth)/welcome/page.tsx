import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/app/actions/auth";
import { AuthCard } from "@/components/auth/auth-card";
import { OnboardingForm } from "@/components/profile/onboarding-form";
import { getViewer } from "@/lib/auth";
import { landingPath, needsOnboarding } from "@/lib/landing";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Welcome" };

/** The one step after sign-up: what you do and who you report to. */
export default async function WelcomePage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (!needsOnboarding(viewer.profile)) redirect(landingPath(viewer.profile));

  const supabase = await createClient();
  const { data: managers } = await supabase.rpc("manager_choices");
  const firstName = viewer.profile?.full_name.split(" ")[0] || "there";

  return (
    <AuthCard
      title={`Welcome, ${firstName}`}
      subtitle="Tell the team what you do. Your manager and the founders see this on your profile."
      footer={
        <form action={signOut}>
          <button type="submit" className="text-ink-400 hover:text-ink-200">
            Not you? Sign out
          </button>
        </form>
      }
    >
      <OnboardingForm managers={managers ?? []} defaultBio={viewer.profile?.bio ?? ""} />
    </AuthCard>
  );
}
