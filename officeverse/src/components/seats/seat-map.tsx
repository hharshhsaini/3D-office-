"use client";

import { useActionState, useState } from "react";
import { Armchair, LogOut, UserX } from "lucide-react";
import { chooseSeat, clearSeat, leaveSeat } from "@/app/actions/seats";
import { AvatarGenderChoice } from "@/components/profile/avatar-gender-choice";
import { cn } from "@/components/ui/cn";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import type { AvatarGender } from "@/lib/database.types";
import type { OfficeArea, PlanCollider } from "@/lib/office3d/types";

export type MapSeat = { id: string; label: string; x: number; z: number };
export type Occupant = { name: string; initials: string; color: string | null; isMe: boolean };

/** Part of the floor plan with chairs: cabins, corridor, open workspace, eating area. */
const VIEW = { x0: -0.3, z0: -0.3, x1: 13.5, z1: 14.3 };

/**
 * The office floor plan, north at the top, with every chair: free ones can be taken, taken
 * ones show who sits there. Data comes from office-layout.json and the seat_assignments table.
 */
export function SeatMap({
  areas,
  walls,
  furniture,
  seats,
  occupants,
  mySeat,
  myGender,
  isAdmin,
  first = false,
}: {
  areas: OfficeArea[];
  walls: PlanCollider[];
  furniture: PlanCollider[];
  seats: MapSeat[];
  occupants: Record<string, Occupant>;
  mySeat: string | null;
  myGender: AvatarGender | null;
  isAdmin: boolean;
  /** joining: after taking a seat, carry on to the dashboard */
  first?: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [state, action] = useActionState(chooseSeat, null);
  const seat = seats.find((s) => s.id === selected) ?? null;
  const occupant = seat ? occupants[seat.id] : null;
  const mine = seats.find((s) => s.id === mySeat) ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="overflow-hidden rounded-xl border border-ink-800 bg-ink-950">
        <svg viewBox={`${VIEW.x0} ${VIEW.z0} ${VIEW.x1 - VIEW.x0} ${VIEW.z1 - VIEW.z0}`} className="h-auto w-full" role="img" aria-label="Office seating map">
          {areas
            .filter((a) => a.rect.z1 <= VIEW.z1)
            .map((a) => (
              <g key={a.id}>
                <rect x={a.rect.x0} y={a.rect.z0} width={a.rect.x1 - a.rect.x0} height={a.rect.z1 - a.rect.z0} className="fill-ink-900 stroke-ink-800" strokeWidth={0.03} />
                <text x={(a.rect.x0 + a.rect.x1) / 2} y={a.rect.z1 - 0.18} textAnchor="middle" className="fill-ink-500" fontSize={0.26}>
                  {a.name}
                </text>
              </g>
            ))}
          {furniture.map((c, i) => (
            <rect key={`f${i}`} x={c.x0} y={c.z0} width={c.x1 - c.x0} height={c.z1 - c.z0} rx={0.05} className="fill-ink-700/70" />
          ))}
          {walls.map((c, i) => (
            <rect key={`w${i}`} x={c.x0} y={c.z0} width={Math.max(c.x1 - c.x0, 0.06)} height={Math.max(c.z1 - c.z0, 0.06)} className="fill-ink-500" />
          ))}
          {seats.map((s) => {
            const who = occupants[s.id];
            const isSelected = s.id === selected;
            return (
              <g key={s.id} onClick={() => setSelected(s.id)} className="cursor-pointer">
                <title>{`${s.label}: ${who ? who.name : "free"}`}</title>
                <circle
                  cx={s.x}
                  cy={s.z}
                  r={0.24}
                  strokeWidth={isSelected ? 0.07 : 0.035}
                  className={cn(
                    who?.isMe ? "fill-accent stroke-accent" : who ? "fill-ink-600 stroke-ink-400" : "fill-ok/20 stroke-ok hover:fill-ok/40",
                    isSelected && "stroke-ink-50",
                  )}
                  style={who && !who.isMe && who.color ? { fill: who.color } : undefined}
                />
                {who ? (
                  <text x={s.x} y={s.z + 0.07} textAnchor="middle" fontSize={0.19} fontWeight={600} className={who.isMe ? "fill-ink-950" : "fill-ink-50"} pointerEvents="none">
                    {who.initials}
                  </text>
                ) : null}
              </g>
            );
          })}
          <text x={VIEW.x1 - 0.4} y={0.05} textAnchor="end" fontSize={0.26} className="fill-ink-500">
            N ↑
          </text>
        </svg>
        <p className="flex flex-wrap gap-x-5 gap-y-1 border-t border-ink-800 px-4 py-2.5 text-xs text-ink-400">
          <Legend className="border-ok bg-ok/20">Free</Legend>
          <Legend className="border-ink-400 bg-ink-600">Taken</Legend>
          <Legend className="border-accent bg-accent">Your seat</Legend>
        </p>
      </div>

      <div className="space-y-4">
        <div className="rounded-2xl border border-ink-700 bg-ink-900/80 p-5">
          {!seat ? (
            <>
              <p className="flex items-center gap-2 font-medium text-ink-100">
                <Armchair className="size-4 text-accent" aria-hidden /> {mine ? "Your seat" : "Pick your seat"}
              </p>
              <p className="mt-1 text-sm text-ink-400">
                {mine ? `You sit at ${mine.label}. Click a free (green) seat to move.` : "Click a free (green) seat on the map where you sit in the office."}
              </p>
            </>
          ) : occupant && !occupant.isMe ? (
            <>
              <p className="font-medium text-ink-100">{seat.label}</p>
              <p className="mt-1 text-sm text-ink-400">{occupant.name} sits here.</p>
              {isAdmin ? (
                <form action={clearSeat.bind(null, seat.id)} className="mt-4">
                  <SubmitButton size="sm" variant="secondary" pendingLabel="Clearing…">
                    <UserX className="size-4" aria-hidden /> Free this seat
                  </SubmitButton>
                </form>
              ) : null}
            </>
          ) : occupant?.isMe ? (
            <>
              <p className="font-medium text-ink-100">{seat.label}</p>
              <p className="mt-1 text-sm text-ink-400">This is your seat. Your avatar sits here in the 3D office.</p>
              <form action={leaveSeat} className="mt-4">
                <SubmitButton size="sm" variant="secondary" pendingLabel="Leaving…">
                  <LogOut className="size-4" aria-hidden /> Leave this seat
                </SubmitButton>
              </form>
            </>
          ) : (
            <form action={action} className="space-y-4">
              <input type="hidden" name="seat_id" value={seat.id} />
              {first ? <input type="hidden" name="first" value="1" /> : null}
              <div>
                <p className="font-medium text-ink-100">{seat.label}</p>
                <p className="mt-1 text-sm text-ink-400">{mine ? `You'll move here from ${mine.label}.` : "This seat is free."}</p>
              </div>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-ink-200">Your avatar</legend>
                <AvatarGenderChoice key={seat.id} name="avatar_gender" defaultValue={myGender} />
                <p className="mt-1.5 text-xs text-ink-500">Your avatar sits at your desk in the 3D office; its outfit is picked for you.</p>
              </fieldset>
              <FormMessage state={state} />
              <SubmitButton size="sm" pendingLabel="Saving…">
                <Armchair className="size-4" aria-hidden /> Sit here
              </SubmitButton>
            </form>
          )}
          {state?.ok && !seat ? <FormMessage state={state} /> : null}
        </div>
        {selected ? (
          <button type="button" onClick={() => setSelected(null)} className="text-xs text-ink-500 hover:text-ink-200">
            Clear selection
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Legend({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-3 rounded-full border", className)} aria-hidden />
      {children}
    </span>
  );
}
