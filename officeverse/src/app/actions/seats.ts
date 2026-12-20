"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/ui/form-message";
import { requireActiveViewer, requireAdmin } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { readOfficeLayout } from "@/lib/office3d/layout-file";
import { createClient } from "@/lib/supabase/server";
import { fieldErrors, seatChoiceSchema } from "@/lib/validation";

function refresh() {
  revalidatePath("/seat");
  revalidatePath("/dashboard");
  revalidatePath("/office");
}

/** Take a free seat (or move to one) and set how the 3D avatar looks. Only for yourself. */
export async function chooseSeat(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireActiveViewer();
  const parsed = seatChoiceSchema.safeParse({ seat_id: formData.get("seat_id"), avatar_gender: formData.get("avatar_gender") });
  if (!parsed.success) return { ok: false, message: "Pick a seat and your avatar.", fieldErrors: fieldErrors(parsed.error) };

  const layout = await readOfficeLayout();
  const seat = layout?.seats.find((s) => s.id === parsed.data.seat_id);
  if (!seat) return { ok: false, message: "That seat isn't on the office map." };

  const supabase = await createClient();
  if (viewer.profile.avatar_gender !== parsed.data.avatar_gender) {
    const { error } = await supabase.from("profiles").update({ avatar_gender: parsed.data.avatar_gender }).eq("id", viewer.userId);
    if (error) return { ok: false, message: friendlyError(error) };
  }
  const { error } = await supabase
    .from("seat_assignments")
    .upsert({ seat_id: seat.id, employee_id: viewer.userId }, { onConflict: "employee_id" });
  if (error) {
    return { ok: false, message: error.code === "23505" ? "Someone has just taken that seat. Pick another one." : friendlyError(error) };
  }
  refresh();
  if (formData.get("first") === "1") redirect("/dashboard");
  return { ok: true, message: `You sit at ${seat.label}.` };
}

export async function leaveSeat(): Promise<void> {
  const viewer = await requireActiveViewer();
  const supabase = await createClient();
  await supabase.from("seat_assignments").delete().eq("employee_id", viewer.userId);
  refresh();
}

/** Founders/admins can free a seat someone left behind. */
export async function clearSeat(seatId: string): Promise<void> {
  await requireAdmin();
  if (!/^[a-z0-9-]{1,40}$/.test(seatId)) return;
  const supabase = await createClient();
  await supabase.from("seat_assignments").delete().eq("seat_id", seatId);
  refresh();
}
