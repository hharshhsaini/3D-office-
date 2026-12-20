import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="lobby-backdrop flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <p className="text-sm text-ink-500">404</p>
      <h1 className="mt-2 text-2xl font-semibold">Nothing here</h1>
      <p className="mt-2 max-w-sm text-sm text-ink-400">This page doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <Link href="/dashboard" className={buttonClass("secondary", "md", "mt-6")}>
        Back to the dashboard
      </Link>
    </main>
  );
}
