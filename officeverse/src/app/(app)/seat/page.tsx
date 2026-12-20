import type { Metadata } from "next";
import { Armchair } from "lucide-react";
import { SeatMap, type Occupant } from "@/components/seats/seat-map";
import { Avatar, initials } from "@/components/ui/avatar";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { isAdmin, requireActiveViewer } from "@/lib/auth";
import { readOfficeLayout } from "@/lib/office3d/layout-file";
import { listActivePeople, listDepartments } from "@/lib/queries/people";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My seat" };

/** Everyone picks where they sit; the 3D office seats their avatar there. */
export default async function SeatPage({ searchParams }: PageProps<"/seat">) {
  const viewer = await requireActiveViewer();
  const first = (await searchParams).first === "1";
  const supabase = await createClient();
  const [layout, assignmentsRes, people, departments] = await Promise.all([
    readOfficeLayout(),
    supabase.from("seat_assignments").select("seat_id, employee_id"),
    listActivePeople(supabase),
    listDepartments(supabase),
  ]);
  if (assignmentsRes.error) throw new Error(`Could not load seats: ${assignmentsRes.error.message}`);

  const header = (
    <PageHeader
      eyebrow={first ? "One last step" : undefined}
      title={first ? "Where do you sit?" : "My seat"}
      description={
        first
          ? "Click your chair on the map and confirm. Your avatar sits there in the 3D office."
          : "Click a free chair to move. Your avatar sits there in the 3D office."
      }
    />
  );
  if (!layout?.seats.length) {
    return (
      <>
        {header}
        <EmptyState icon={<Armchair className="size-8" />} title="The office map isn't available">
          public/office/office-layout.json is missing. Run <code>npm run office:export</code>.
        </EmptyState>
      </>
    );
  }

  const personById = new Map(people.map((p) => [p.id, p]));
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const seatById = new Map(layout.seats.map((s) => [s.id, s]));
  const assignments = (assignmentsRes.data ?? []).filter((a) => personById.has(a.employee_id) && seatById.has(a.seat_id));
  const occupants: Record<string, Occupant> = Object.fromEntries(
    assignments.map((a) => {
      const p = personById.get(a.employee_id)!;
      const dept = p.department_id ? deptById.get(p.department_id) : null;
      return [a.seat_id, { name: p.full_name || "Unnamed", initials: initials(p.full_name), color: dept?.color ?? null, isMe: p.id === viewer.userId }];
    }),
  );
  const mySeat = assignments.find((a) => a.employee_id === viewer.userId)?.seat_id ?? null;
  const urls = await signedUrls(supabase, BUCKETS.avatars, assignments.map((a) => personById.get(a.employee_id)?.avatar_path));
  const thin = (c: { x0: number; x1: number; z0: number; z1: number }) => Math.min(c.x1 - c.x0, c.z1 - c.z0) <= 0.35;
  const seated = assignments
    .map((a) => ({ seat: seatById.get(a.seat_id)!, person: personById.get(a.employee_id)! }))
    .sort((a, b) => a.seat.label.localeCompare(b.seat.label, undefined, { numeric: true }));

  return (
    <>
      {header}
      <SeatMap
        areas={layout.areas}
        walls={layout.colliders.filter(thin)}
        furniture={layout.colliders.filter((c) => !thin(c))}
        seats={layout.seats.map((s) => ({ id: s.id, label: s.label, x: s.x, z: s.z }))}
        occupants={occupants}
        mySeat={mySeat}
        myGender={viewer.profile.avatar_gender}
        isAdmin={isAdmin(viewer)}
        first={first}
      />
      <Card className="mt-6">
        <CardHeader title="Who sits where" description={`${seated.length} of ${layout.seats.length} seats taken`} />
        <CardBody className="p-0">
          {seated.length ? (
            <ul className="grid divide-y divide-ink-800 sm:grid-cols-2 sm:divide-y-0">
              {seated.map(({ seat, person }) => (
                <li key={seat.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar src={person.avatar_path ? urls[person.avatar_path] ?? null : null} name={person.full_name} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-ink-100">{person.full_name || "Unnamed"}</span>
                    <span className="block truncate text-xs text-ink-500">{seat.label}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-6 text-sm text-ink-500">Nobody has picked a seat yet.</p>
          )}
        </CardBody>
      </Card>
    </>
  );
}
