import { notFound } from "next/navigation";
import { todayIn } from "@/lib/dates";
import { officeSceneConfig } from "@/lib/office3d/config";
import { normalizeDeg } from "@/lib/office3d/layout";
import { readOfficeLayout, readSeatedAvatars } from "@/lib/office3d/layout-file";
import type { AvatarPlacement } from "@/lib/office3d/types";
import { OfficeGame } from "../../(game)/office/office-client";

/**
 * Development only: the 3D office without signing in, to check how the scene and the seated
 * avatars look. It shows no employee data; the people are sample avatars on the Video Editors
 * benches. Returns 404 in production.
 */
export default async function OfficePreviewPage({ searchParams }: PageProps<"/dev/office-preview">) {
  if (process.env.NODE_ENV !== "development") notFound();
  // ?spawn=x,z,facing starts somewhere else, e.g. ?spawn=9.5,3.2,0 (Video Editors, looking north);
  // ?view=x,y,z,dx,dy,dz,fov fixes the camera, e.g. at a Blender render camera to compare with it
  const query = await searchParams;
  const spawnParam = query.spawn;
  const viewParts = typeof query.view === "string" ? query.view.split(",").map(Number) : [];
  const fixedView =
    viewParts.length === 7 && viewParts.every(Number.isFinite)
      ? {
          position: viewParts.slice(0, 3) as [number, number, number],
          direction: viewParts.slice(3, 6) as [number, number, number],
          fov: viewParts[6],
        }
      : null;
  const [sx, sz, sy] = typeof spawnParam === "string" ? spawnParam.split(",").map(Number) : [];
  const config = officeSceneConfig();
  if ([sx, sz, sy].every(Number.isFinite)) config.spawn = { x: sx, z: sz, yawDeg: sy };
  const [layout, seated] = await Promise.all([readOfficeLayout(), readSeatedAvatars()]);
  const models = [...seated.male, ...seated.female];
  const seats = (layout?.seats ?? []).filter((s) => s.id.startsWith("ve-"));
  const avatars: AvatarPlacement[] = seats.flatMap((seat, i) =>
    models.length
      ? [
          {
            employeeId: `preview-${seat.id}`,
            modelUrl: models[(i * 5) % models.length],
            animation: null,
            position: [seat.x, 0, seat.z],
            rotationDeg: [0, normalizeDeg(seat.facingDeg + 180), 0],
            scale: 1,
            seated: true,
            today: (["submitted", "draft", "missing"] as const)[i % 3],
            label: { name: `Sample ${i + 1}`, title: "Preview only", department: null, color: null, photoUrl: null },
          },
        ]
      : [],
  );
  return (
    <OfficeGame
      config={config}
      avatars={avatars}
      roster={[]}
      focusId={null}
      viewer={{ name: "Preview", photoUrl: null }}
      today={todayIn("Asia/Kolkata")}
      timezone="Asia/Kolkata"
      fixedView={fixedView}
    />
  );
}
