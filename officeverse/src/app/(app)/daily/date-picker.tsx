"use client";

import { useRouter } from "next/navigation";
import { inputClass } from "@/components/ui/field";
import { cn } from "@/components/ui/cn";

export function DatePicker({ value, min, max }: { value: string; min: string; max: string }) {
  const router = useRouter();
  return (
    <input
      type="date"
      aria-label="Report date"
      value={value}
      max={max}
      min={min}
      onChange={(e) => e.target.value && router.push(`/daily?date=${e.target.value}`)}
      className={cn(inputClass, "h-10 w-auto py-0")}
    />
  );
}
