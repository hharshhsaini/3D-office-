import { CircleAlert, CircleCheck } from "lucide-react";
import { cn } from "./cn";

export type FormState = { ok?: boolean; message?: string; fieldErrors?: Record<string, string[] | undefined> } | null;

export function FormMessage({ state, className }: { state: FormState; className?: string }) {
  if (!state?.message) return null;
  const Icon = state.ok ? CircleCheck : CircleAlert;
  return (
    <p
      role={state.ok ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
        state.ok ? "border-ok/30 bg-ok/10 text-ok" : "border-bad/30 bg-bad/10 text-bad",
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{state.message}</span>
    </p>
  );
}
