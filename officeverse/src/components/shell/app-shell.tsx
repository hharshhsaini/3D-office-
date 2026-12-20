import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { Brand } from "@/components/brand";
import { Avatar } from "@/components/ui/avatar";
import { ROLE_LABEL } from "@/lib/labels";
import type { AppRole } from "@/lib/database.types";
import { ADMIN_NAV, WORKSPACE_NAV } from "./nav-config";
import { NavLinks } from "./nav-links";

export type ShellViewer = { id: string; name: string; title: string | null; role: AppRole; avatarUrl: string | null };

export function AppShell({ viewer, children }: { viewer: ShellViewer; children: ReactNode }) {
  const admin = viewer.role === "admin";
  return (
    <div className="lobby-backdrop min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="hidden border-r border-ink-800 bg-ink-950/80 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="px-5 py-5">
          <Brand />
        </div>
        <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
          <div>
            <p className="px-3 pb-2 text-xs font-medium text-ink-500">Workspace</p>
            <NavLinks items={WORKSPACE_NAV} />
          </div>
          {admin ? (
            <div>
              <p className="px-3 pb-2 text-xs font-medium text-ink-500">Founders</p>
              <NavLinks items={ADMIN_NAV} />
            </div>
          ) : null}
        </nav>
        <div className="border-t border-ink-800 p-3">
          <div className="flex items-center gap-3 rounded-xl px-2 py-2">
            <Avatar src={viewer.avatarUrl} name={viewer.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{viewer.name || "New teammate"}</p>
              <p className="truncate text-xs text-ink-500">{viewer.title ?? ROLE_LABEL[viewer.role]}</p>
            </div>
            <form action={signOut}>
              <button type="submit" className="rounded-lg p-2 text-ink-500 hover:bg-ink-800 hover:text-ink-100" title="Sign out">
                <LogOut className="size-4" aria-hidden />
                <span className="sr-only">Sign out</span>
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 border-b border-ink-800 bg-ink-950/90 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <Brand />
            <form action={signOut}>
              <button type="submit" className="rounded-lg p-2 text-ink-400 hover:text-ink-100" title="Sign out">
                <LogOut className="size-4" aria-hidden />
                <span className="sr-only">Sign out</span>
              </button>
            </form>
          </div>
          <nav aria-label="Main" className="overflow-x-auto px-2 pb-2">
            <NavLinks items={admin ? [...WORKSPACE_NAV, ...ADMIN_NAV] : WORKSPACE_NAV} orientation="horizontal" />
          </nav>
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-10">{children}</main>
      </div>
    </div>
  );
}
