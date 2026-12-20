import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Clock, ShieldOff } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { Brand } from "@/components/brand";
import { SetupRequired } from "@/components/setup-required";
import { Button } from "@/components/ui/button";
import { getViewer } from "@/lib/auth";
import { supabaseEnv } from "@/lib/env";
import { landingPath, needsOnboarding } from "@/lib/landing";

export const metadata: Metadata = { title: "Awaiting access" };

export default async function PendingPage() {
  await connection();
  if (!supabaseEnv()) {
    return (
      <main className="lobby-backdrop flex min-h-screen items-center justify-center px-4">
        <SetupRequired />
      </main>
    );
  }
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (viewer.profile?.status === "active" || needsOnboarding(viewer.profile)) redirect(landingPath(viewer.profile));
  const suspended = viewer.profile?.status === "suspended";
  const Icon = suspended ? ShieldOff : Clock;

  return (
    <main className="lobby-backdrop flex min-h-screen flex-col items-center justify-center px-4">
      <div className="mb-8">
        <Brand />
      </div>
      <div className="w-full max-w-md rounded-2xl border border-ink-700 bg-ink-900/95 p-8 text-center">
        <Icon className={suspended ? "mx-auto size-8 text-bad" : "mx-auto size-8 text-warn"} aria-hidden />
        <h1 className="mt-4 text-xl font-semibold">{suspended ? "Access paused" : "Waiting for approval"}</h1>
        <p className="mt-2 text-sm text-ink-400">
          {suspended
            ? "Your account has been suspended. Contact a founder or admin if you think this is a mistake."
            : "Your account is set up. A founder or admin needs to approve it before you can enter the office."}
        </p>
        <p className="mt-4 font-mono text-xs text-ink-500">{viewer.email}</p>
        <form action={signOut} className="mt-6">
          <Button variant="secondary" type="submit">
            Sign out
          </Button>
        </form>
      </div>
    </main>
  );
}
