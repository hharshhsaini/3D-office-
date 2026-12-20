import { connection } from "next/server";
import { SetupRequired } from "@/components/setup-required";
import { supabaseEnv } from "@/lib/env";

/** Full-screen, immersive pages (the founder's 3D office): no workspace sidebar. */
export default async function GameLayout({ children }: LayoutProps<"/">) {
  await connection(); // per-user pages: always rendered at request time
  if (!supabaseEnv()) {
    return (
      <main className="lobby-backdrop flex min-h-screen items-center justify-center px-4">
        <SetupRequired />
      </main>
    );
  }
  return children;
}
