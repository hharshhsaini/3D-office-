import type { OfficeArea, OfficeLayout, PlanCollider, Seat, Vec3, Viewpoint } from "./types";

/**
 * Reads blender/office-layout.json (copied to public/office/ by `npm run office:export`).
 * Only what the 3D office needs: colliders, chairs, areas and area shortcuts.
 * Nothing here invents geometry; unknown or malformed entries are skipped.
 */
export function parseOfficeLayout(json: unknown): OfficeLayout {
  const root = isRecord(json) ? json : {};
  const derived = isRecord(root.derived) ? root.derived : {};
  const navigation = isRecord(root.navigation) ? root.navigation : {};
  const shell = isRecord(root.shell) ? root.shell : {};

  const colliders = asArray(derived.colliders).filter(isRect);
  const areas: OfficeArea[] = asArray(root.areas).flatMap((a) =>
    isRecord(a) && typeof a.id === "string" && isRect(a.rect) ? [{ id: a.id, name: typeof a.name === "string" ? a.name : a.id, rect: a.rect }] : [],
  );
  const benches = asArray(root.benches).flatMap((b) => (isRecord(b) && typeof b.id === "string" ? [{ id: b.id, group: typeof b.group === "string" ? b.group : b.id }] : []));
  const benchRects = asArray(derived.benchRects).flatMap((r) => {
    const id = isRecord(r) && typeof r.id === "string" ? r.id : null;
    return id && isRect(r) ? [{ id, x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 }] : [];
  });
  const planter = isRect(derived.planterTables) ? derived.planterTables : null;

  const chairs = asArray(derived.chairs).filter(
    (c): c is { x: number; z: number; facingDeg: number } => isRecord(c) && num(c.x) && num(c.z) && num(c.facingDeg),
  );
  const counters = new Map<string, number>();
  const seats: Seat[] = chairs.map((c) => {
    const area = areas.find((a) => inside(a.rect, c.x, c.z, 0));
    const bench = benchRects.find((r) => inside(r, c.x, c.z, 0.9));
    let group: string;
    let key: string;
    if (bench) {
      const meta = benches.find((b) => b.id === bench.id);
      const n = benches.filter((b) => b.group === meta?.group).findIndex((b) => b.id === bench.id) + 1;
      group = `${meta?.group ?? "Bench"} · bench ${n}`;
      key = bench.id;
    } else if (planter && inside(planter, c.x, c.z, 0.9)) {
      group = "Planter workstation";
      key = "planter";
    } else {
      group = area?.name ?? "Office";
      key = area?.id ?? "office";
    }
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    return { id: `${key}-${String(n).padStart(2, "0")}`, label: `${group} · seat ${n}`, x: c.x, z: c.z, facingDeg: c.facingDeg };
  });

  const viewpoints = asArray(navigation.hotspots).flatMap((h) =>
    isRecord(h) && typeof h.label === "string" && isViewpoint(h.view) ? [{ label: h.label, view: h.view }] : [],
  );

  return {
    colliders,
    seats,
    areas,
    ceilingHeight: num(shell.ceilingHeight) ? shell.ceilingHeight : 2.85,
    viewpoints,
  };
}

/**
 * Where an employee stands for a seat: just behind the chair, facing the desk the way the
 * chair does, moved closer to the chair when a wall or desk is in the way. A glTF model faces
 * +Z at rotation 0, so its yaw is the layout facing + 180°.
 */
export function placementForSeat(seat: Seat, colliders: PlanCollider[] = [], radius = 0.25): { position: Vec3; rotationYDeg: number } {
  const rad = (seat.facingDeg * Math.PI) / 180;
  // facing 0 = north (-z), 90 = west (-x)
  const fx = -Math.sin(rad);
  const fz = -Math.cos(rad);
  const yaw = normalizeDeg(seat.facingDeg + 180);
  const clear = (x: number, z: number) => !colliders.some((c) => inside(c, x, z, radius));
  const behind = [0.55, 0.45, 0.35].find((d) => clear(seat.x - fx * d, seat.z - fz * d)) ?? 0;
  return { position: [round(seat.x - fx * behind), 0, round(seat.z - fz * behind)], rotationYDeg: yaw };
}

export function normalizeDeg(deg: number): number {
  const d = ((((deg + 180) % 360) + 360) % 360) - 180;
  return d === -180 ? 180 : d;
}

function round(v: number) {
  return Math.round(v * 100) / 100;
}

function inside(r: PlanCollider, x: number, z: number, margin: number) {
  return x >= r.x0 - margin && x <= r.x1 + margin && z >= r.z0 - margin && z <= r.z1 + margin;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function num(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isRect(v: unknown): v is PlanCollider {
  return isRecord(v) && num(v.x0) && num(v.x1) && num(v.z0) && num(v.z1);
}

function isViewpoint(v: unknown): v is Viewpoint {
  return isRecord(v) && num(v.x) && num(v.z) && num(v.yawDeg);
}
