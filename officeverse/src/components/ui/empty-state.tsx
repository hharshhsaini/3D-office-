import type { ReactNode } from "react";

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-ink-700 px-6 py-10 text-center">
      {icon ? <div className="mb-3 text-ink-500">{icon}</div> : null}
      <p className="text-sm font-medium text-ink-200">{title}</p>
      {children ? <div className="mt-1 max-w-md text-sm text-ink-400">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
