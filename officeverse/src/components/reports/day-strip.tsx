import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { addDays, formatDay } from "@/lib/dates";
import type { ReportStatus } from "@/lib/database.types";

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

export type DayState = { status: ReportStatus; id: string } | undefined;

/** Last N days, one cell per day: submitted, draft, or no report (not "no work"). */
export function DayStrip({
  today,
  days,
  byDate,
  hrefFor,
}: {
  today: string;
  days: number;
  byDate: Record<string, DayState>;
  hrefFor?: (date: string, state: DayState) => string | null;
}) {
  const dates = Array.from({ length: days }, (_, i) => addDays(today, i - days + 1));
  return (
    <div>
      <div className={cn("grid grid-cols-7 gap-1.5", days > 7 && "sm:grid-cols-14")}>
        {dates.map((d) => {
          const state = byDate[d];
          const href = hrefFor?.(d, state) ?? null;
          const cls = cn(
            "flex h-12 flex-col items-center justify-center rounded-md border text-xs font-medium transition-colors",
            state?.status === "submitted" && "border-ok/40 bg-ok/15 text-ok",
            state?.status === "draft" && "border-info/40 bg-info/10 text-info",
            !state && "border-ink-800 bg-ink-850 text-ink-400",
            href && "hover:border-accent",
            d === today && "ring-1 ring-accent/60",
          );
          const label = `${formatDay(d)}: ${state?.status === "submitted" ? "submitted" : state?.status === "draft" ? "draft, not submitted" : "no report"}`;
          const inner = (
            <>
              <span className="text-[10px] font-normal opacity-70">{WEEKDAY.format(new Date(`${d}T12:00:00Z`))}</span>
              <span className="tabular-nums">{Number(d.slice(8))}</span>
            </>
          );
          return href ? (
            <Link key={d} href={href} className={cls} title={label} aria-label={label}>
              {inner}
            </Link>
          ) : (
            <span key={d} className={cls} title={label} aria-label={label}>
              {inner}
            </span>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-ink-400">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-ok/60" />Submitted</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-info/50" />Draft (not submitted)</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm border border-ink-700 bg-ink-900" />No report</span>
      </div>
    </div>
  );
}
