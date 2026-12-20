import { connection } from "next/server";
import { Brand } from "@/components/brand";
import { SetupRequired } from "@/components/setup-required";
import { supabaseEnv } from "@/lib/env";

export default async function AuthLayout({ children }: LayoutProps<"/">) {
  await connection(); // configuration and session are read per request
  return (
    <main className="lobby-backdrop flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <div className="mb-8">
        <Brand />
      </div>
      {supabaseEnv() ? <div className="w-full max-w-md">{children}</div> : <SetupRequired />}
      <p className="mt-10 text-xs text-ink-500">Private workspace for Spacewire Tech employees.</p>
    </main>
  );
}
