import type { Metadata } from "next";
import { Box, PersonStanding, Trash2 } from "lucide-react";
import { deleteAvatarEntry, saveAvatarEntry } from "@/app/actions/admin";
import { AvatarForm, type SeatOption } from "@/components/admin/admin-forms";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/lib/auth";
import { placementForSeat } from "@/lib/office3d/layout";
import { readOfficeLayout } from "@/lib/office3d/layout-file";
import { listActivePeople } from "@/lib/queries/people";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Avatar registry" };

/** Chairs from the office layout that ships with the app, with where someone placed there stands. */
async function loadSeats(): Promise<Omit<SeatOption, "takenBy">[]> {
  const layout = await readOfficeLayout();
  return (layout?.seats ?? []).map((seat) => ({ id: seat.id, label: seat.label, ...placementForSeat(seat, layout?.colliders ?? []) }));
}

export default async function AvatarsPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: entries, error }, people, seatList] = await Promise.all([
    supabase.from("avatar_registry").select("*").order("created_at"),
    listActivePeople(supabase),
    loadSeats(),
  ]);
  if (error) throw new Error(error.message);
  const nameOf = new Map(people.map((p) => [p.id, p.full_name || "Unnamed"]));
  const placed = new Set((entries ?? []).map((e) => e.employee_id));
  const unplaced = people.filter((p) => !placed.has(p.id)).map((p) => ({ id: p.id, name: p.full_name || "Unnamed" }));
  const seatHolder = new Map((entries ?? []).filter((e) => e.seat_id).map((e) => [e.seat_id as string, nameOf.get(e.employee_id) ?? "inactive account"]));
  const seats: SeatOption[] = seatList.map((s) => ({ ...s, takenBy: seatHolder.get(s.id) ?? null }));

  return (
    <>
      <PageHeader
       
        title="Avatar registry"
        description="Where each employee stands in the founder's 3D office, and their GLB model once it exists. Pick their seat from the office layout; positions are fixed placements, not live presence. Coordinates are metres in the office scene's frame (x east, y up, z south)."
        actions={
          <LinkButton href="/office" variant="secondary">
            <Box className="size-4" aria-hidden /> Open 3D office
          </LinkButton>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          {!entries?.length ? (
            <EmptyState icon={<PersonStanding className="size-8" />} title="Nobody is placed in the office yet">
              Pick an employee and their seat on the right. Their GLB model is optional: until it exists the office shows a labelled placeholder. Put model
              files in <code>public/avatars/</code> or use an https:// URL.
            </EmptyState>
          ) : (
            entries.map((entry) => (
              <Card key={entry.id}>
                <CardHeader
                  title={nameOf.get(entry.employee_id) ?? "Inactive account"}
                  description={entry.notes ?? undefined}
                  action={
                    <div className="flex items-center gap-2">
                      {entry.model_url ? null : <Badge tone="warn">3D model pending</Badge>}
                      {entry.enabled ? <Badge tone="ok">Shown</Badge> : <Badge>Hidden</Badge>}
                      <form action={deleteAvatarEntry.bind(null, entry.id)}>
                        <button type="submit" className="rounded-md p-1.5 text-ink-500 hover:bg-ink-800 hover:text-bad" title="Remove from registry">
                          <Trash2 className="size-4" aria-hidden />
                          <span className="sr-only">Remove</span>
                        </button>
                      </form>
                    </div>
                  }
                />
                <CardBody>
                  <AvatarForm action={saveAvatarEntry} people={[]} entry={entry} seats={seats} />
                </CardBody>
              </Card>
            ))
          )}
        </div>
        <Card className="h-fit">
          <CardHeader title="Place an employee" icon={<PersonStanding className="size-4" />} />
          <CardBody>
            {unplaced.length ? <AvatarForm action={saveAvatarEntry} people={unplaced} seats={seats} /> : <p className="text-sm text-ink-500">Every active employee already has an entry.</p>}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
