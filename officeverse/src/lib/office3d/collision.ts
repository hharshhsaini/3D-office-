import type { PlanCollider } from "./types";

/**
 * What the founder collides with, in the office frame (metres; x east, y up, z south).
 *
 * - The body is a vertical capsule: on the floor plan a circle, blocked by every rectangle that
 *   has something solid between ankle and head height.
 * - The arms (and the camera) are kept out of 3D boxes.
 *
 * Furniture comes from office-collision.json, measured from the furniture's own geometry in
 * office.glb (scripts/office-collision.mjs); walls and glass from office-layout.json.
 */

/** A solid box: furniture measured from office.glb, or a wall. */
export type SolidBox = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };

export type Vec3Like = { x: number; y: number; z: number };

/** Heights the founder's body fills: anything solid in between stops it walking. */
export const BODY_HEIGHT = { from: 0.06, to: 1.7 };

/** Furniture at least this tall (m) can hide the character from the camera. */
const TALL = 1.6;

/** Reads office-collision.json: furniture boxes as [x0, z0, x1, z1, y0, y1, ...]. */
export function parseCollisionFile(json: unknown): SolidBox[] {
  const boxes = typeof json === "object" && json !== null && Array.isArray((json as { boxes?: unknown }).boxes) ? (json as { boxes: unknown[] }).boxes : [];
  return boxes.flatMap((b) => {
    if (!Array.isArray(b) || b.length < 6 || !b.slice(0, 6).every((v) => typeof v === "number" && Number.isFinite(v))) return [];
    const [x0, z0, x1, z1, y0, y1] = b as number[];
    return x1 > x0 && z1 > z0 && y1 >= y0 ? [{ x0, x1, y0, y1, z0, z1 }] : [];
  });
}

/** Boxes bucketed on a 1 m floor grid, so a query only looks at what is nearby. */
export class BoxIndex<T extends { x0: number; x1: number; z0: number; z1: number }> {
  readonly items: T[];
  private readonly size: number;
  private cells = new Map<number, number[]>();
  private stamp: number[] = [];
  private visit = 0;

  constructor(items: T[], size = 1) {
    this.items = items;
    this.size = size;
    items.forEach((b, i) => {
      for (let cx = Math.floor(b.x0 / size); cx <= Math.floor(b.x1 / size); cx++)
        for (let cz = Math.floor(b.z0 / size); cz <= Math.floor(b.z1 / size); cz++) {
          const key = cellKey(cx, cz);
          const list = this.cells.get(key);
          if (list) list.push(i);
          else this.cells.set(key, [i]);
        }
      this.stamp.push(0);
    });
  }

  /** Items whose floor rectangle comes within `r` of (x, z); `out` is cleared and filled. */
  near(x: number, z: number, r: number, out: T[] = []): T[] {
    out.length = 0;
    this.visit++;
    const s = this.size;
    for (let cx = Math.floor((x - r) / s); cx <= Math.floor((x + r) / s); cx++)
      for (let cz = Math.floor((z - r) / s); cz <= Math.floor((z + r) / s); cz++) {
        const list = this.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (const i of list) {
          if (this.stamp[i] === this.visit) continue;
          this.stamp[i] = this.visit;
          const b = this.items[i];
          if (b.x1 >= x - r && b.x0 <= x + r && b.z1 >= z - r && b.z0 <= z + r) out.push(b);
        }
      }
    return out;
  }
}

function cellKey(cx: number, cz: number) {
  return (cx + 512) * 4096 + (cz + 512);
}

export type CollisionWorld = {
  /** floor-plan rectangles that stop the body */
  body: BoxIndex<PlanCollider>;
  /** boxes the arms stay out of: walls and all the furniture */
  solids: BoxIndex<SolidBox>;
  /** furniture tall enough to hide a standing person (cupboards, shelves, pillars): the camera moves in front of it */
  tall: BoxIndex<SolidBox>;
  /** whether furniture was measured from the model (office-collision.json) or only the layout is known */
  measured: boolean;
};

/**
 * Walls and glass are the layout's long thin rectangles; they stand floor to ceiling. The
 * layout's furniture rectangles (drawn from the same config as the model) still stop the body,
 * and the measured furniture adds what they miss: chairs are twice the size of their layout
 * squares, plants spread past their pots.
 */
export function buildCollisionWorld(layout: PlanCollider[], furniture: SolidBox[], ceiling: number): CollisionWorld {
  const walls: SolidBox[] = layout
    .filter((c) => Math.min(c.x1 - c.x0, c.z1 - c.z0) <= 0.35 && Math.max(c.x1 - c.x0, c.z1 - c.z0) >= 0.5)
    .map((c) => ({ ...c, y0: 0, y1: ceiling }));
  const body: PlanCollider[] = [
    ...layout,
    ...furniture
      .filter((b) => b.y1 > BODY_HEIGHT.from && b.y0 < BODY_HEIGHT.to)
      .map(({ x0, x1, z0, z1 }) => ({ x0, x1, z0, z1 })),
  ];
  return {
    body: new BoxIndex(body),
    solids: new BoxIndex([...walls, ...furniture]),
    // chairs (1.3 m), plants and desks leave the head and shoulders in view: the camera looks over them
    tall: new BoxIndex(furniture.filter((b) => b.y1 >= TALL)),
    measured: furniture.length > 0,
  };
}

/** True if a circle of radius r at (x, z) overlaps any rectangle. */
export function circleBlocked(x: number, z: number, r: number, rects: PlanCollider[]) {
  for (const c of rects) {
    const dx = x - Math.min(Math.max(x, c.x0), c.x1);
    const dz = z - Math.min(Math.max(z, c.z0), c.z1);
    if (dx * dx + dz * dz < r * r - 1e-9) return true;
  }
  return false;
}

/**
 * The nearest place to (x, z) where a circle of radius r fits, searching outward in rings
 * (for a jump to a shortcut, or a body somehow left inside furniture). Null if nothing within
 * 3 m is free.
 */
export function freeSpot(x: number, z: number, r: number, near: (x: number, z: number, reach: number) => PlanCollider[]): { x: number; z: number } | null {
  const fits = (px: number, pz: number) => !circleBlocked(px, pz, r, near(px, pz, r + 0.05));
  if (fits(x, z)) return { x, z };
  for (let ring = 0.08; ring <= 3; ring += 0.08) {
    const steps = Math.max(12, Math.round((ring * Math.PI * 2) / 0.08));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const px = x + Math.cos(a) * ring;
      const pz = z + Math.sin(a) * ring;
      if (fits(px, pz)) return { x: px, z: pz };
    }
  }
  return null;
}

/**
 * How a sphere (centre p, radius r) has to move to leave a box: zero if it is clear. From inside,
 * it leaves sideways or over the top, whichever is shortest (never down through the floor).
 */
export function sphereOutOfBox(p: Vec3Like, r: number, b: SolidBox, out: Vec3Like): boolean {
  const qx = Math.min(Math.max(p.x, b.x0), b.x1);
  const qy = Math.min(Math.max(p.y, b.y0), b.y1);
  const qz = Math.min(Math.max(p.z, b.z0), b.z1);
  const dx = p.x - qx;
  const dy = p.y - qy;
  const dz = p.z - qz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2);
    const k = (r - d) / d;
    out.x = dx * k;
    out.y = dy * k;
    out.z = dz * k;
    return true;
  }
  const moves: [number, number, number][] = [
    [b.x0 - r - p.x, 0, 0],
    [b.x1 + r - p.x, 0, 0],
    [0, 0, b.z0 - r - p.z],
    [0, 0, b.z1 + r - p.z],
    [0, b.y1 + r - p.y, 0],
  ];
  let best = moves[0];
  for (const m of moves) if (Math.abs(m[0]) + Math.abs(m[1]) + Math.abs(m[2]) < Math.abs(best[0]) + Math.abs(best[1]) + Math.abs(best[2])) best = m;
  out.x = best[0];
  out.y = best[1];
  out.z = best[2];
  return true;
}

/**
 * Distance along a ray (origin o, unit direction d) to the first solid box, up to max. Used to
 * keep the camera on this side of walls and tall furniture.
 */
export function rayToSolids(o: Vec3Like, d: Vec3Like, max: number, index: BoxIndex<SolidBox>, scratch: SolidBox[] = []): number {
  const ex = o.x + d.x * max;
  const ez = o.z + d.z * max;
  const cx = (o.x + ex) / 2;
  const cz = (o.z + ez) / 2;
  const reach = Math.hypot(ex - o.x, ez - o.z) / 2 + 0.01;
  let best = max;
  for (const b of index.near(cx, cz, reach, scratch)) {
    const t = rayBox(o, d, b);
    if (t !== null && t < best) best = t;
  }
  return best;
}

function rayBox(o: Vec3Like, d: Vec3Like, b: SolidBox): number | null {
  let t0 = 0;
  let t1 = Infinity;
  const axes: [number, number, number, number][] = [
    [o.x, d.x, b.x0, b.x1],
    [o.y, d.y, b.y0, b.y1],
    [o.z, d.z, b.z0, b.z1],
  ];
  for (const [p, v, lo, hi] of axes) {
    if (Math.abs(v) < 1e-9) {
      if (p < lo || p > hi) return null;
      continue;
    }
    let a = (lo - p) / v;
    let c = (hi - p) / v;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return null;
  }
  // a ray that starts inside a box (the camera target inside a tall plant, say) ignores it
  return t0 > 0 ? t0 : null;
}
