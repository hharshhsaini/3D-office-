import { Database } from "lucide-react";

/** Shown instead of the app when the Supabase environment variables are missing. */
export function SetupRequired() {
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-warn/30 bg-ink-900 p-8">
      <div className="flex items-center gap-3 text-warn">
        <Database className="size-5" aria-hidden />
        <h1 className="text-lg font-semibold">Connect Supabase to start</h1>
      </div>
      <ol className="mt-5 list-decimal space-y-3 pl-5 text-sm text-ink-300">
        <li>Create a Supabase project and run the SQL files in <code className="text-ink-100">supabase/migrations/</code> in order (SQL editor or <code className="text-ink-100">supabase db push</code>).</li>
        <li>
          Copy <code className="text-ink-100">.env.example</code> to <code className="text-ink-100">.env.local</code> and set <code className="text-ink-100">NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
          <code className="text-ink-100">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> and <code className="text-ink-100">NEXT_PUBLIC_SITE_URL</code>.
        </li>
        <li>Restart the dev server, sign up with your company email, then promote yourself once in the SQL editor: <code className="text-ink-100">select public.bootstrap_first_admin(&apos;you@company.com&apos;);</code></li>
      </ol>
      <p className="mt-5 text-xs text-ink-500">Full steps are in the README. The service-role key is never needed by this app.</p>
    </div>
  );
}
