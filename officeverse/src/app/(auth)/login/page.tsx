import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { getViewer } from "@/lib/auth";
import { landingPath } from "@/lib/landing";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const viewer = await getViewer();
  if (viewer) redirect(landingPath(viewer.profile));
  const next = typeof params.next === "string" ? params.next : undefined;
  const notice = params.error === "link" ? "That link is invalid or has expired. Sign in, or request a new link." : undefined;
  return (
    <AuthCard
      title="Enter the office"
      subtitle="Sign in with your work account."
      footer={
        <>
          New here?{" "}
          <Link href="/signup" className="text-accent hover:underline">
            Create your account
          </Link>
        </>
      }
    >
      <LoginForm next={next} notice={notice} />
    </AuthCard>
  );
}
