import type { OfficeSceneConfig } from "./types";

/**
 * The office files ship with the app in public/office/ (see docs/3D_INTEGRATION.md); the
 * environment variables point somewhere else, e.g. a CDN.
 */
export function officeSceneConfig(): OfficeSceneConfig {
  return {
    sceneUrl: process.env.NEXT_PUBLIC_OFFICE_SCENE_URL?.trim() || "/office/office.glb",
    layoutUrl:
      process.env.NEXT_PUBLIC_OFFICE_LAYOUT_URL?.trim() ||
      // older name of the same setting
      process.env.NEXT_PUBLIC_OFFICE_COLLIDERS_URL?.trim() ||
      "/office/office-layout.json",
    collisionUrl: process.env.NEXT_PUBLIC_OFFICE_COLLISION_URL?.trim() || "/office/office-collision.json",
    lightmapUrl: process.env.NEXT_PUBLIC_OFFICE_LIGHTMAP_URL?.trim() || "/office/office-lightmap.json",
    founderModelUrl: process.env.NEXT_PUBLIC_FOUNDER_MODEL_URL?.trim() || "/avatars/founder.glb",
    // inside the reception, facing the desk and logo wall (the layout's own spawn is a
    // first-person point right at the door, which leaves no room for a camera behind you)
    spawn: { x: 4.3, z: 17.7, yawDeg: 90 },
    // an office walk and a light jog. The feet stay planted at any speed (the step cycle follows
    // the distance moved); near the clips' own speeds (walk 1.12, jog 4.6 m/s) the cadence looks right
    player: { radius: 0.24, walkSpeed: 1.3, runSpeed: 4.2 },
    interactDistance: 2.4,
  };
}
