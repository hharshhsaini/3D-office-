import { NextResponse } from "next/server";
import { getViewer, isAdmin } from "@/lib/auth";
import { loadFounderProfile } from "@/lib/queries/founder-profile";
import { createClient } from "@/lib/supabase/server";

/**
 * Employee profile and work reports for the founder's 3D office panel. Founders/admins only
 * (checked here from the database profile, and again by row-level security on every read).
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/office/employees/[id]">) {
  const { id } = await ctx.params;
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!isAdmin(viewer)) return NextResponse.json({ error: "Founders and admins only" }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const supabase = await createClient();
  const data = await loadFounderProfile(supabase, id);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
