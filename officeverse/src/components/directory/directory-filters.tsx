"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, Search, X } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { inputBaseClass } from "@/components/ui/field";

/** Team filters that apply as you choose (search waits for a short pause in typing). */
export function DirectoryFilters({
  departments,
  admin,
  today,
}: {
  departments: { id: string; name: string }[];
  admin: boolean;
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const timer = useRef<number | null>(null);

  function apply(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    const query = next.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  }

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const control = cn(inputBaseClass, "h-9 py-0");
  const active = ["q", "department", "report", "date"].some((k) => params.get(k));

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <label className="relative min-w-56 flex-1 sm:max-w-xs">
        <span className="sr-only">Search</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-500" aria-hidden />
        <input
          value={q}
          onChange={(e) => {
            const value = e.target.value;
            setQ(value);
            if (timer.current) window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => apply("q", value.trim()), 300);
          }}
          placeholder="Search name or role"
          className={cn(control, "w-full pl-9")}
        />
      </label>
      <select defaultValue={params.get("department") ?? ""} onChange={(e) => apply("department", e.target.value)} aria-label="Team" className={control}>
        <option value="">All teams</option>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      {admin ? (
        <>
          <select defaultValue={params.get("report") ?? ""} onChange={(e) => apply("report", e.target.value)} aria-label="Report status" className={control}>
            <option value="">Any report</option>
            <option value="submitted">Submitted</option>
            <option value="draft">Draft only</option>
            <option value="missing">No report</option>
          </select>
          <input
            type="date"
            defaultValue={params.get("date") ?? today}
            max={today}
            onChange={(e) => apply("date", e.target.value === today ? "" : e.target.value)}
            aria-label="Report date"
            className={control}
          />
        </>
      ) : null}
      {pending ? <LoaderCircle className="size-4 animate-spin text-ink-500" aria-label="Updating" /> : null}
      {active ? (
        <button
          type="button"
          onClick={() => {
            setQ("");
            startTransition(() => router.replace(pathname, { scroll: false }));
          }}
          className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-sm text-ink-400 hover:bg-ink-800 hover:text-ink-100"
        >
          <X className="size-4" aria-hidden /> Clear
        </button>
      ) : null}
    </div>
  );
}
