import type { ReactNode } from "react";
import type { Tone } from "@/lib/labels";
import { cn } from "./cn";

const toneText: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", info: "text-info", idle: "text-ink-200", accent: "text-accent" };

export function StatTile({ label, value, detail, tone = "idle", icon }: { label: ReactNode; value: ReactNode; detail?: ReactNode; tone?: Tone; icon?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-900/90 px-5 py-4">
      <div className="flex items-center justify-between text-sm text-ink-400">
        <span>{label}</span>
        {icon ? <span className="text-ink-500">{icon}</span> : null}
      </div>
      <p className={cn("mt-2 text-3xl font-semibold tabular-nums", toneText[tone])}>{value}</p>
      {detail ? <p className="mt-1 text-xs text-ink-400">{detail}</p> : null}
    </div>
  );
}
