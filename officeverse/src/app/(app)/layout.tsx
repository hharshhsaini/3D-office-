import { connection } from "next/server";
import { AppShell } from "@/components/shell/app-shell";
import { SetupRequired } from "@/components/setup-required";
import { requireActiveViewer } from "@/lib/auth";
import { supabaseEnv } from "@/lib/env";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  await connection(); // per-user pages: always rendered at request time
  if (!supabaseEnv()) {
    return (
      <main className="lobby-backdrop flex min-h-screen items-center justify-center px-4">
        <SetupRequired />
      </main>
    );
  }
  const viewer = await requireActiveViewer();
  const supabase = await createClient();
  const urls = await signedUrls(supabase, BUCKETS.avatars, [viewer.profile.avatar_path]);
  const p = viewer.profile;
  return (
    <AppShell viewer={{ id: p.id, name: p.full_name, title: p.job_title, role: p.role, avatarUrl: p.avatar_path ? urls[p.avatar_path] ?? null : null }}>
      {children}
    </AppShell>
  );
}
