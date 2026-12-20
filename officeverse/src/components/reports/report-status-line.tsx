import { CircleDashed, CircleCheck, FilePen, Lock } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import type { EditorMode } from "./types";

export function ReportStatusLine({ mode, submittedAt, updatedAt, timeZone }: { mode: EditorMode; submittedAt: string | null; updatedAt: string | null; timeZone: string }) {
  if (mode.mode === "new") {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-ink-400">
        <CircleDashed className="size-4" aria-hidden /> Not started
      </span>
    );
  }
  if (mode.mode === "draft") {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-info">
        <FilePen className="size-4" aria-hidden /> Draft · saved {updatedAt ? formatDateTime(updatedAt, timeZone) : ""} · not submitted
      </span>
    );
  }
  if (mode.mode === "submitted-editable") {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-ok">
        <CircleCheck className="size-4" aria-hidden /> Submitted {submittedAt ? formatDateTime(submittedAt, timeZone) : ""} · editable until {formatDateTime(mode.locksAt, timeZone)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-300">
      <Lock className="size-4" aria-hidden /> Submitted {submittedAt ? formatDateTime(submittedAt, timeZone) : ""} · locked
    </span>
  );
}
