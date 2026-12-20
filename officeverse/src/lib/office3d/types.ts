/**
 * 3D office integration contract. Coordinates are metres in the office scene's frame, the same
 * frame as blender/office-layout.json and the Blender glTF export (+Y up):
 *   x = east, y = up, z = south, origin = north-west inner corner of the office.
 * Employee records stay in the database; this layer only knows ids, model URLs and placements.
 */
export type Vec3 = [number, number, number];

/** An employee standing in the office, from the avatar registry joined with their profile. */
export type AvatarPlacement = {
  employeeId: string;
  /** GLB of the employee; null until their model exists (the office shows a labelled placeholder) */
  modelUrl: string | null;
  /** clip to loop; null = the model's first clip, if any */
  animation: string | null;
  position: Vec3;
  /** degrees, applied in XYZ order; a glTF model faces +Z at rotation 0 */
  rotationDeg: Vec3;
  scale: number;
  /** sitting on a chair (seated GLB): the name tag floats lower */
  seated: boolean;
  label: { name: string; title: string | null; department: string | null; color: string | null; photoUrl: string | null };
  /** today's daily report, shown on the name tag above them */
  today: "submitted" | "draft" | "missing";
};

/** Someone on the founder's roster: every active employee, placed in the office or not. */
export type RosterEntry = {
  id: string;
  name: string;
  title: string | null;
  department: string | null;
  color: string | null;
  photoUrl: string | null;
  placed: boolean;
  /** today's report in the company time zone; drafts count as not submitted */
  today: "submitted" | "draft" | "missing";
  submittedAt: string | null;
};

/** Axis-aligned rectangles on the floor plan nobody can walk through. */
export type PlanCollider = { x0: number; x1: number; z0: number; z1: number };

/** A chair from the office layout, used to place an employee at their real desk. */
export type Seat = { id: string; label: string; x: number; z: number; facingDeg: number };

export type OfficeArea = { id: string; name: string; rect: PlanCollider };

/** Facing: 0 = north, 90 = west, 180 = south, -90 = east (same as office-layout.json). */
export type Viewpoint = { x: number; z: number; yawDeg: number };

export type OfficeLayout = {
  colliders: PlanCollider[];
  seats: Seat[];
  areas: OfficeArea[];
  ceilingHeight: number;
  /** area shortcuts from the layout's navigation hotspots */
  viewpoints: { label: string; view: Viewpoint }[];
};

export type OfficeSceneConfig = {
  /** GLB of the office exported from Blender (blender/export_glb.py) */
  sceneUrl: string;
  /** office-layout.json: colliders, seats and area shortcuts */
  layoutUrl: string;
  /** office-collision.json: furniture measured from office.glb (scripts/office-collision.mjs; optional) */
  collisionUrl: string;
  /** office-lightmap.json: Cycles lighting baked by export_glb.py --lightmap (optional) */
  lightmapUrl: string;
  /** the founder's playable character: a rigged GLB with Idle / Walk / Run clips (blender/rig_founder.py) */
  founderModelUrl: string;
  /** where the founder starts (third person, so with room behind for the camera) */
  spawn: Viewpoint;
  /** body radius (the capsule on the floor plan) and top speeds in m/s (Shift runs) */
  player: { radius: number; walkSpeed: number; runSpeed: number };
  /** how close the founder must be for the "view profile" prompt */
  interactDistance: number;
};
