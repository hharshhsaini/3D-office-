"use client";

import dynamic from "next/dynamic";
import { LoaderCircle } from "lucide-react";

// WebGL only runs in the browser
const OfficeGame = dynamic(() => import("@/components/office3d/office-game"), {
  ssr: false,
  loading: () => (
    <div className="flex h-dvh items-center justify-center bg-[#0b0e12] text-ink-400">
      <LoaderCircle className="size-5 animate-spin" aria-hidden />
      <span className="ml-2 text-sm">Loading the 3D office…</span>
    </div>
  ),
});

export { OfficeGame };
