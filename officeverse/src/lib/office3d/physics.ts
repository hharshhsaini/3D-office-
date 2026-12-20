import type { PlanCollider } from "./types";

/** Floor-plan physics for the 3D office: a walking circle against axis-aligned rectangles. */

type Point3 = { x: number; y: number; z: number };

/** Pushes a circle out of every rectangle it overlaps; repeating handles corners. */
export function resolveCollisions(p: { x: number; z: number }, r: number, colliders: PlanCollider[]) {
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const c of colliders) {
      const qx = Math.min(Math.max(p.x, c.x0), c.x1);
      const qz = Math.min(Math.max(p.z, c.z0), c.z1);
      const dx = p.x - qx;
      const dz = p.z - qz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        p.x = qx + (dx / d) * r;
        p.z = qz + (dz / d) * r;
      } else {
        // centre inside the box: leave by the nearest side
        const left = p.x - c.x0;
        const right = c.x1 - p.x;
        const top = p.z - c.z0;
        const bottom = c.z1 - p.z;
        const m = Math.min(left, right, top, bottom);
        if (m === left) p.x = c.x0 - r;
        else if (m === right) p.x = c.x1 + r;
        else if (m === top) p.z = c.z0 - r;
        else p.z = c.z1 + r;
      }
      moved = true;
    }
    if (!moved) break;
  }
}

/** How far the camera can sit from the target along `dir` before a wall, the ceiling or the floor. */
export function cameraReach(target: Point3, dir: Point3, max: number, walls: PlanCollider[], ceiling: number) {
  let reach = max;
  if (dir.y > 1e-4) reach = Math.min(reach, (ceiling - 0.15 - target.y) / dir.y);
  if (dir.y < -1e-4) reach = Math.min(reach, (0.25 - target.y) / dir.y);
  for (const c of walls) {
    const t = rayBox2D(target.x, target.z, dir.x, dir.z, c);
    if (t !== null && t < reach) reach = t;
  }
  // never past the wall: when it is close, the caller lifts the camera instead (see PlayerController)
  return Math.max(0, reach - 0.18);
}

function rayBox2D(ox: number, oz: number, dx: number, dz: number, c: PlanCollider): number | null {
  let tMin = 0;
  let tMax = Infinity;
  for (const [o, d, lo, hi] of [
    [ox, dx, c.x0, c.x1],
    [oz, dz, c.z0, c.z1],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  // starting inside a wall box (shouldn't happen) doesn't count as a hit
  return tMin > 0 ? tMin : null;
}
