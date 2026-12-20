import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { landingPath } from "@/lib/landing";

/** Signed-in visitors go to their landing page (founders: the 3D office); others sign in. */
export default async function Home() {
  const viewer = await getViewer();
  redirect(viewer ? landingPath(viewer.profile) : "/login");
}
