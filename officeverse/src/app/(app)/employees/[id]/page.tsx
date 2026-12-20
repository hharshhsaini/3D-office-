import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Box, Settings2, UserPen } from "lucide-react";
import { PlayerCard } from "@/components/profile/player-card";
import { LinkButton, buttonClass } from "@/components/ui/button";
import { requireActiveViewer } from "@/lib/auth";
import { loadPlayerCard } from "@/lib/queries/player-card";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Profile" };

export default async function EmployeePage({ params }: PageProps<"/employees/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const viewer = await requireActiveViewer();
  const supabase = await createClient();
  const data = await loadPlayerCard(supabase, viewer, id);
  if (!data) notFound();

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href="/directory" className={buttonClass("ghost")}>
          <ArrowLeft className="size-4" aria-hidden /> Directory
        </Link>
        <div className="flex flex-wrap gap-2">
          {data.viewerIsAdmin ? (
            <LinkButton href={`/office?focus=${data.id}`} variant="secondary">
              <Box className="size-4" aria-hidden /> Find in 3D office
            </LinkButton>
          ) : null}
          {data.isSelf ? (
            <LinkButton href="/profile" variant="secondary">
              <UserPen className="size-4" aria-hidden /> Edit my profile
            </LinkButton>
          ) : null}
          {data.viewerIsAdmin ? (
            <LinkButton href={`/admin/people/${data.id}`} variant="secondary">
              <Settings2 className="size-4" aria-hidden /> Manage
            </LinkButton>
          ) : null}
        </div>
      </div>
      <PlayerCard data={data} />
    </>
  );
}
