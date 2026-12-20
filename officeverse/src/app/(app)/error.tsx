"use client";

import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-bad/30 bg-ink-900 p-8 text-center">
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-ink-400">{error.message || "The page could not be loaded."}</p>
      <Button className="mt-6" variant="secondary" onClick={reset}>
        <RotateCcw className="size-4" aria-hidden /> Try again
      </Button>
    </div>
  );
}
