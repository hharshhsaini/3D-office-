import Link from "next/link";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/dashboard" className="group inline-flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-lg bg-ink-100 text-sm font-bold text-ink-950">S</span>
      {compact ? null : (
        <span className="leading-tight">
          <span className="block text-sm font-semibold text-ink-100">Spacewire</span>
          <span className="block text-xs text-ink-500">Office</span>
        </span>
      )}
    </Link>
  );
}
