import {
  ACTORS_STUDIO,
  BENCH,
  BENCHES,
  CABIN_FURNITURE,
  CABINS,
  CUPBOARDS,
  DECOR_SHELF,
  EATING_AREA,
  GRID,
  INTERIOR_WALL,
  NORTH_TABLE,
  OFFICE,
  PLANTER_WORKSTATION as P,
  RECEPTION,
  SMALL_CABIN,
  TEAM_ROOM_STYLE as TS,
  TEAM_ROOMS,
  WORKSPACE_PLANTS,
  type Rect,
} from '../config/office'

/**
 * Derived furniture placements (world coordinates). Used by the 3D furniture,
 * the 2D floor plan and the collision map, so they always agree.
 * facingDeg: 0 = faces north, 90 = west, 180 = south, -90 = east.
 */
export interface Placement {
  x: number
  z: number
  facingDeg: number
}

const CHAIR_OFFSET = 0.38 // chair centre from the desk edge (chair tucked in)

// ---------------------------------------------------------------------------
// Bench desks (long axis north-south, chairs on west and east)
// ---------------------------------------------------------------------------
export function benchRect(b: (typeof BENCHES)[number]): Rect {
  const half = (b.seatsPerSide * BENCH.seatWidth) / 2
  return { x0: b.center[0] - BENCH.deskDepth, x1: b.center[0] + BENCH.deskDepth, z0: b.center[1] - half, z1: b.center[1] + half }
}

function benchSeats(b: (typeof BENCHES)[number]) {
  const r = benchRect(b)
  const seats: { chair: Placement; monitor: Placement }[] = []
  for (let i = 0; i < b.seatsPerSide; i++) {
    const z = r.z0 + BENCH.seatWidth * (i + 0.5)
    seats.push({
      chair: { x: r.x0 - CHAIR_OFFSET, z, facingDeg: -90 },
      monitor: { x: b.center[0] - 0.16, z, facingDeg: 90 },
    })
    seats.push({
      chair: { x: r.x1 + CHAIR_OFFSET, z, facingDeg: 90 },
      monitor: { x: b.center[0] + 0.16, z, facingDeg: -90 },
    })
  }
  return seats
}

// ---------------------------------------------------------------------------
// Central planter workstation
// ---------------------------------------------------------------------------
export const PLANTER_TABLES: Rect = {
  x0: P.planter.x0 - P.tables.west,
  x1: P.planter.x1 + P.tables.east,
  z0: P.planter.z0 - P.tables.north,
  z1: P.planter.z1 + P.tables.south,
}

function spread(a: number, b: number, n: number) {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n)
}

/** n seats `pitch` apart, centred between a and b (or spread over a..b when they don't fit) */
function centred(a: number, b: number, n: number, pitch: number) {
  if (n * pitch > b - a) return spread(a, b, n)
  const mid = (a + b) / 2
  return Array.from({ length: n }, (_, i) => mid + (i - (n - 1) / 2) * pitch)
}

function planterSeats() {
  const T = PLANTER_TABLES
  const seats: { chair: Placement; monitor: Placement }[] = []
  for (const z of spread(T.z0, T.z1, P.chairs.west))
    seats.push({ chair: { x: T.x0 - CHAIR_OFFSET, z, facingDeg: -90 }, monitor: { x: T.x0 + 0.2, z, facingDeg: 90 } })
  for (const z of spread(T.z0, T.z1, P.chairs.east))
    seats.push({ chair: { x: T.x1 + CHAIR_OFFSET, z, facingDeg: 90 }, monitor: { x: T.x1 - 0.2, z, facingDeg: -90 } })
  for (const x of centred(T.x0, T.x1, P.chairs.north, P.longSeatPitch))
    seats.push({ chair: { x, z: T.z0 - CHAIR_OFFSET, facingDeg: 180 }, monitor: { x, z: T.z0 + 0.18, facingDeg: 0 } })
  for (const x of centred(T.x0, T.x1, P.chairs.south, P.longSeatPitch))
    seats.push({ chair: { x, z: T.z1 + CHAIR_OFFSET, facingDeg: 0 }, monitor: { x, z: T.z1 - 0.25, facingDeg: 180 } })
  return seats
}

// ---------------------------------------------------------------------------
// Cabins: one desk, staff on the north side, visitor on the south side
// ---------------------------------------------------------------------------
export function cabinDesk(c: (typeof CABINS)[number]): Rect {
  const d = CABIN_FURNITURE.desk
  const cx = d.offsetX
  const cz = (c.z0 + c.z1) / 2 + d.offsetZ
  return { x0: cx - d.width / 2, x1: cx + d.width / 2, z0: cz - d.depth / 2, z1: cz + d.depth / 2 }
}

function cabinSeats(c: (typeof CABINS)[number]) {
  const r = cabinDesk(c)
  const cx = (r.x0 + r.x1) / 2
  const chairs: Placement[] = []
  const monitors: Placement[] = []
  for (const x of spread(r.x0, r.x1, CABIN_FURNITURE.staffChairs)) chairs.push({ x, z: r.z0 - CHAIR_OFFSET, facingDeg: 180 })
  for (const x of spread(r.x0 + 0.4, r.x1 - 0.4, CABIN_FURNITURE.visitorChairs)) chairs.push({ x, z: r.z1 + CHAIR_OFFSET, facingDeg: 0 })
  const span = 0.6
  for (let i = 0; i < c.monitors; i++) {
    const x = cx + (i - (c.monitors - 1) / 2) * span
    monitors.push({ x, z: (r.z0 + r.z1) / 2 + 0.1, facingDeg: 0 })
  }
  return { chairs, monitors }
}

// ---------------------------------------------------------------------------
// Team rooms (Tech, HR): desk rows against the side walls, seats facing the wall
// ---------------------------------------------------------------------------
const GLASS_HALF_DEPTH = 0.035 // half the depth of the black glazing profile
export const TEAM_CABINS = CABINS.filter((c) => c.kind === 'team')

/** Plan z of the room face of a team room's side wall (glass divider or exterior wall, plus any lining). */
export function teamWallFace(c: (typeof CABINS)[number], wall: 'north' | 'south'): number {
  const divider = wall === 'south' || c.z0 > 0 ? GLASS_HALF_DEPTH : 0
  const lining = TEAM_ROOMS[c.id].lining.includes(wall) ? TS.wallFinish : 0.012 // OSB + fabric, or skirting
  return wall === 'north' ? c.z0 + divider + lining : c.z1 - divider - lining
}

export function teamDesks(c: (typeof CABINS)[number]): { rect: Rect; wall: 'north' | 'south'; seats: number; monitors: boolean }[] {
  return TEAM_ROOMS[c.id].rows.map((r) => {
    const face = teamWallFace(c, r.wall)
    const z0 = r.z0 ?? (r.wall === 'north' ? face + 0.005 : face - 0.005 - TS.desk.depth)
    return { rect: { x0: r.x0, x1: r.x1, z0, z1: z0 + TS.desk.depth }, wall: r.wall, seats: r.seats, monitors: r.monitors }
  })
}

function teamSeats(c: (typeof CABINS)[number]) {
  const chairs: Placement[] = []
  const monitors: Placement[] = []
  for (const d of teamDesks(c)) {
    const north = d.wall === 'north'
    for (const x of spread(d.rect.x0, d.rect.x1, d.seats)) {
      chairs.push({ x, z: north ? d.rect.z1 + CHAIR_OFFSET : d.rect.z0 - CHAIR_OFFSET, facingDeg: north ? 0 : 180 })
      if (d.monitors) monitors.push({ x, z: north ? d.rect.z0 + 0.2 : d.rect.z1 - 0.2, facingDeg: north ? 180 : 0 })
    }
  }
  return { chairs, monitors }
}

// ---------------------------------------------------------------------------
// Everything together
// ---------------------------------------------------------------------------
const benchSeatList = BENCHES.flatMap(benchSeats)
const planterSeatList = planterSeats()
/** Cabins furnished with a desk (the Actors room is a studio). */
export const DESK_CABINS = CABINS.filter((c) => c.kind === 'office')
const cabinSeatList = [...DESK_CABINS.map(cabinSeats), ...TEAM_CABINS.map(teamSeats)]
/** Desk rows of the team rooms (plan rectangles). */
export const TEAM_DESK_RECTS: Rect[] = TEAM_CABINS.flatMap((c) => teamDesks(c).map((d) => d.rect))
/** Columns, bean bags and cabinets of the team rooms (plan rectangles, for the collision map). */
export const TEAM_FIXTURE_RECTS: Rect[] = TEAM_CABINS.flatMap((c) => {
  const r = TEAM_ROOMS[c.id]
  const bag = r.beanBag ? [{ x0: r.beanBag.x - r.beanBag.radius, x1: r.beanBag.x + r.beanBag.radius, z0: r.beanBag.z - r.beanBag.radius, z1: r.beanBag.z + r.beanBag.radius }] : []
  const cab = r.cabinet ? [{ x0: r.cabinet.x0, x1: r.cabinet.x1, z0: r.cabinet.z0, z1: r.cabinet.z1 }] : []
  return [...r.columns, ...bag, ...cab]
})

/** White table against the north wall (whiteboard), chairs facing the wall. */
export const NORTH_TABLE_RECT: Rect = { x0: NORTH_TABLE.x0, x1: NORTH_TABLE.x1, z0: NORTH_TABLE.z0, z1: NORTH_TABLE.z1 }
const northTableChairs: Placement[] = spread(NORTH_TABLE.x0, NORTH_TABLE.x1, NORTH_TABLE.chairs).map((x) => ({
  x,
  z: NORTH_TABLE.z1 + CHAIR_OFFSET,
  facingDeg: 0,
}))

/** Cupboard runs along the east wall. */
export const CUPBOARD_RECTS: Rect[] = CUPBOARDS.runs.map((r) => ({ x0: OFFICE.width - CUPBOARDS.depth, x1: OFFICE.width, z0: r.z0, z1: r.z1 }))

export const DECOR_SHELF_RECT: Rect = { x0: DECOR_SHELF.x0, x1: DECOR_SHELF.x1, z0: DECOR_SHELF.z0, z1: DECOR_SHELF.z1 }

export const OFFICE_CHAIRS: Placement[] = [
  ...benchSeatList.map((s) => s.chair),
  ...planterSeatList.map((s) => s.chair),
  ...cabinSeatList.flatMap((s) => s.chairs),
  ...northTableChairs,
]

export const MONITORS: Placement[] = [
  ...benchSeatList.map((s) => s.monitor),
  ...planterSeatList.map((s) => s.monitor),
  ...cabinSeatList.flatMap((s) => s.monitors),
]

export const CABIN_PLANTS = DESK_CABINS.map((c) => ({ x: CABIN_FURNITURE.plant.x, z: c.z0 + CABIN_FURNITURE.plant.fromNorth }))

/** Food area: white island (top incl. the overhang on the stool side), kitchenette along the washroom wall, stools. */
const ISLAND = EATING_AREA.island
export const EATING = {
  counter: { x0: ISLAND.x0, x1: ISLAND.x1, z0: ISLAND.z0, z1: ISLAND.z1 } as Rect,
  kitchenette: {
    x0: GRID.washroomWest - INTERIOR_WALL / 2 - EATING_AREA.kitchenette.depth,
    x1: GRID.washroomWest - INTERIOR_WALL / 2,
    z0: EATING_AREA.kitchenette.z0,
    z1: EATING_AREA.kitchenette.z1,
  } as Rect,
  stools: spread(ISLAND.z0, ISLAND.z1, EATING_AREA.stools).map((z) => ({ x: ISLAND.x0 - 0.3, z })),
}

/** Reception desk footprint. */
export const RECEPTION_DESK_RECT: Rect = {
  x0: RECEPTION.desk.center[0] - RECEPTION.desk.depth / 2,
  x1: RECEPTION.desk.center[0] + RECEPTION.desk.depth / 2,
  z0: RECEPTION.desk.center[1] - RECEPTION.desk.length / 2,
  z1: RECEPTION.desk.center[1] + RECEPTION.desk.length / 2,
}

/** Actors studio furniture footprints. */
export const STUDIO_RECTS: Rect[] = [
  ACTORS_STUDIO.sofa,
  { x0: ACTORS_STUDIO.beanBag.x - ACTORS_STUDIO.beanBag.radius, x1: ACTORS_STUDIO.beanBag.x + ACTORS_STUDIO.beanBag.radius, z0: ACTORS_STUDIO.beanBag.z - ACTORS_STUDIO.beanBag.radius, z1: ACTORS_STUDIO.beanBag.z + ACTORS_STUDIO.beanBag.radius },
  { x0: ACTORS_STUDIO.softbox.x - 0.35, x1: ACTORS_STUDIO.softbox.x + 0.35, z0: ACTORS_STUDIO.softbox.z - 0.35, z1: ACTORS_STUDIO.softbox.z + 0.35 },
]

export const RED_WALL_RECT: Rect = {
  x0: RECEPTION.redWall.x0,
  x1: RECEPTION.redWall.x1,
  z0: GRID.receptionNorth,
  z1: GRID.receptionNorth + RECEPTION.redWall.depth,
}

export const POTTED_PLANTS: { x: number; z: number; kind: 'floor' }[] = [
  ...RECEPTION.floorPlants.map(([x, z]) => ({ x, z, kind: 'floor' as const })),
  ...WORKSPACE_PLANTS.map(([x, z]) => ({ x, z, kind: 'floor' as const })),
  ...CABIN_PLANTS.map((p) => ({ ...p, kind: 'floor' as const })),
]

export { SMALL_CABIN }
