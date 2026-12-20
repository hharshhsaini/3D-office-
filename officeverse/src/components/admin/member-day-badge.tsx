import { Badge } from "@/components/ui/badge";
import type { DayState } from "@/lib/queries/dashboard";

/** A missing report is "not submitted", never "no work". */
export function MemberDayBadge({ state, isToday, taskCount, dayOff }: { state: DayState; isToday: boolean; taskCount: number; dayOff?: boolean }) {
  if (state === "submitted") {
    if (dayOff) return <Badge tone="idle">Day off</Badge>;
    return <Badge tone="ok">{taskCount ? "Submitted" : "Submitted · no tasks recorded"}</Badge>;
  }
  if (state === "draft") return <Badge tone="info">Draft · not submitted</Badge>;
  return <Badge tone="idle">{isToday ? "Not submitted yet" : "No report submitted"}</Badge>;
}
