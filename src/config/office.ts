/**
 * ============================================================================
 *  SPACEWIRE TECH – OFFICE LAYOUT (single source of truth)
 * ============================================================================
 *  Every room, wall, opening, piece of furniture, light and camera position of
 *  the 3D office is defined here. The 3D scene, the 2D floor plan, the
 *  collision map and the area hotspots are all generated from this file.
 *
 *  Units: metres. Angles: degrees.
 *  Axes follow the annotated floor plan image:
 *      +X = east  (right on the plan)       -X = west (left, exterior windows)
 *      +Z = south (down on the plan)        -Z = north (top, Video Editors)
 *      +Y = up    (y = 0 is the finished floor)
 *  Origin = north-west inner corner of the office.
 *
 *          x=0          3.7     5.2   6.85                     13.2
 *     z=0  ┌────────────┬───────┬─────────────────────────────────┐
 *          │ HR&Finance │       │[table] Video Editors (2 benches)│ ← north wall: whiteboard + 2 windows
 *      3.5 ├────────────┤   c   │                                 │
 *          │ Founders   │   o   │   [ central planter workstation, │ ← east wall: 2 windows
 *      7.0 ├────────────┤   r   │     long axis north-south ]     │
 *          │ Tech       │   r   │                                 │
 *          │            │   i   │ AI Video Makers / Marketing     │
 *     10.5 ├────────────┤   d   ├░shelf░┬▒▒▒▒▒ leaf mural ▒▒▒▒▒▒▒▒▒┤
 *          │ Actors     │   o   │Eating │ Washroom                │
 *     14.0 ├▓▓red wall▓▓┘   r   ├───────┼─────────────────────────┤
 *          │            office  │ small │                         │
 *          │ reception  entr.   │ cabin │  STAIRS                 │
 *          │  [desk]             ───────┤  (not modelled)         │
 *          │                         ◄── main entrance            │
 *     19.4 └────────────────────────────┘
 *
 *  Workspace widened and re-arranged from the client's walkthrough video
 *  (2026-10-14): 1.5 m tiled corridor, desk rows running north-south with wide
 *  aisles, decorative shelf + leaf mural after the eating area.
 *
 *  Values marked ESTIMATE are proportions read from the annotated image;
 *  replace them with measured sizes when available.
 */

export type XZ = [number, number]
export type Rect = { x0: number; z0: number; x1: number; z1: number }
export type Vec3 = [number, number, number]

// ---------------------------------------------------------------------------
// Building shell
// ---------------------------------------------------------------------------
export const CEILING_HEIGHT = 2.85
export const EXTERIOR_WALL = 0.25
export const INTERIOR_WALL = 0.12

/** Modelled office, inner size. ESTIMATE */
export const OFFICE = { width: 13.2, length: 19.4 }

/** Key grid lines (ESTIMATE, proportional to the annotated image and the walkthrough video). */
export const GRID = {
  cabinsEast: 3.7, // cabin glass fronts
  corridorEast: 5.2, // 1.5 m tiled corridor (video) ends, wooden workspace floor begins
  eatingWest: 5.2, // west edge of eating area / small cabin
  serviceWest: 6.85, // stairs / reception east wall
  washroomWest: 8.45, // washroom west wall; the food area runs from eatingWest to here (client video)
  serviceNorth: 10.5, // north edge of eating area + washroom
  receptionNorth: 14.0, // red wall line / reception north edge
  smallCabinSouth: 15.75,
}

// ---------------------------------------------------------------------------
// Areas (used for floors, labels, hotspots and "you are here")
// ---------------------------------------------------------------------------
export type FloorKind = 'tile' | 'wood' | 'carpet'
export interface Area {
  id: string
  name: string
  rect: Rect
  floor: FloorKind
  /** Shown on the plan / as a hotspot. */
  label?: boolean
  /** First-person viewpoint used when the hotspot is clicked: x, z, yaw (0 = facing north). */
  view?: { x: number; z: number; yawDeg: number }
}

/**
 * kind 'office' = desk + chairs; 'team' = desk rows along the side walls (see TEAM_ROOMS);
 * 'studio' = the Actors recording room (see ACTORS_STUDIO).
 */
export interface Cabin {
  id: string
  name: string
  z0: number
  z1: number
  monitors: number
  kind: 'office' | 'team' | 'studio'
}
export const CABINS: readonly Cabin[] = [
  { id: 'hr', name: 'HR & Finance', z0: 0, z1: 3.5, monitors: 0, kind: 'team' },
  { id: 'founders', name: 'Founders', z0: 3.5, z1: 7.0, monitors: 0, kind: 'team' },
  { id: 'tech', name: 'Tech', z0: 7.0, z1: 10.5, monitors: 3, kind: 'team' },
  { id: 'actors', name: 'Actors', z0: 10.5, z1: GRID.receptionNorth, monitors: 0, kind: 'studio' },
]

/** Cabin door in the glass front: distance from the cabin's south edge. */
export const CABIN_DOOR = { width: 0.95, fromSouth: 0.2 }

/**
 * A desk row of a team room: x range, seats facing `wall` (north or south). The row stands against that wall,
 * or, with `z0`, anywhere (one half of a table in the middle of the room, the sitters facing its centre).
 */
export interface TeamRow {
  wall: 'north' | 'south'
  x0: number
  x1: number
  z0?: number
  seats: number
  /** monitor + keyboard per seat (otherwise an open laptop) */
  monitors: boolean
}
/**
 * Team rooms (client videos, 2026-10-16): white desks on slanted white legs in rows along the side walls, people
 * facing the wall; side walls lined with an OSB wainscot under grey woven acoustic fabric up to a perimeter
 * bulkhead, or plainly painted; boxed columns in the window-wall corners; split AC over the window; whiteboard;
 * black linear lights hung tight against the side walls; white conduit with a sprinkler across the ceiling;
 * green-flecked grey carpet; full-height frameless glass sliding door in the middle of the front, between the
 * desk rows (frosted lower part with a curved top, D pull handles).
 */
export interface TeamRoom {
  rows: TeamRow[]
  /** side walls lined with OSB + fabric (in front of the glass divider or the wall) */
  lining: ('north' | 'south')[]
  /** paint on the unlined walls of the room (west wall and unlined side walls) */
  paint?: string
  /** sliding door in the glass front: offset from the front's north end, width */
  door: { from: number; width: number }
  /** boxed columns (plan rectangles) */
  columns: Rect[]
  window: { z0: number; z1: number }
  /** roller blind pulled all the way down, and its colour (default: the cream blinds) */
  blindDown?: boolean
  blindColor?: string
  /** white casement window with a grille (otherwise the black-framed window) */
  casement?: boolean
  /** `table`: a ruled table drawn top left (Tech room) */
  whiteboard: { z0: number; z1: number; bottom: number; top: number; table?: boolean }
  splitAc: { z: number; y: number }
  /** white conduit across the ceiling (plan z) */
  conduitZ: number
  /** wall TV on the north wall (x range, bottom / top) with framed photos beside it */
  tv?: { x0: number; x1: number; bottom: number; top: number }
  photos?: { x: number; y: number; w: number; h: number }[]
  beanBag?: { x: number; z: number; radius: number }
  /** dark wood pedestal cabinet (plan rectangle, height) at the end of a row */
  cabinet?: Rect & { height: number }
  /** linear lights: along the side walls (default) or one over the middle of the room */
  lights?: 'walls' | 'centre'
  /** 24" curved LG UltraWide monitor on the table, just the monitor (plan x, z of its screen, facing) */
  ultrawide?: { x: number; z: number; facingDeg: number }
  /** marker writing on the glass front, room side (plan z range, heights) */
  glassWriting?: { z0: number; z1: number; bottom: number; top: number }
}
export const TEAM_ROOM_STYLE = {
  desk: { depth: 0.6, height: 0.74 },
  /** OSB + fabric lining thickness */
  wallFinish: 0.03,
  wainscotTop: 1.3,
  fabricTop: 2.7,
  /** lowered ceiling band around the room */
  bulkhead: { width: 0.35, drop: 0.15 },
  /** underside of the linear lights along the side walls */
  lightY: 2.45,
}
export const TEAM_ROOMS: Record<string, TeamRoom> = {
  // Tech room: OSB + fabric on both side walls, monitors on the north row, laptops on the south row
  tech: {
    rows: [
      { wall: 'north', x0: 0.06, x1: 3.62, seats: 3, monitors: true },
      { wall: 'south', x0: 0.36, x1: 3.62, seats: 3, monitors: false },
    ],
    lining: ['north', 'south'],
    door: { from: 1.25, width: 0.95 },
    columns: [{ x0: 0, x1: 0.32, z0: 10.12, z1: 10.5 }],
    window: { z0: 8.95, z1: 10.05 },
    casement: true,
    whiteboard: { z0: 7.2, z1: 8.85, bottom: 0.95, top: 2.1, table: true },
    splitAc: { z: 9.35, y: 2.48 },
    conduitZ: 8.75,
  },
  // HR room: grey painted north (exterior) and west walls with a wall TV and photos over the north row, OSB +
  // fabric on the south wall; big black-framed window with the roller blind down between two corner columns,
  // whiteboard north of it, brown leather bean bag, dark wood pedestal with a helmet at the end of the south row
  hr: {
    rows: [
      { wall: 'north', x0: 0.36, x1: 3.62, seats: 3, monitors: false },
      { wall: 'south', x0: 0.36, x1: 3.1, seats: 3, monitors: false },
    ],
    lining: ['south'],
    paint: '#c6c7c3',
    door: { from: 1.25, width: 0.95 },
    columns: [
      { x0: 0, x1: 0.32, z0: 0, z1: 0.34 },
      { x0: 0, x1: 0.22, z0: 3.12, z1: 3.5 },
    ],
    window: { z0: 1.6, z1: 3.0 },
    blindDown: true,
    blindColor: '#a3a5a1',
    whiteboard: { z0: 0.42, z1: 1.45, bottom: 1.05, top: 1.8 },
    splitAc: { z: 2.05, y: 2.48 },
    conduitZ: 1.75,
    tv: { x0: 1.05, x1: 2.28, bottom: 1.35, top: 2.06 },
    photos: [
      { x: 0.62, y: 1.88, w: 0.2, h: 0.27 },
      { x: 0.5, y: 1.55, w: 0.2, h: 0.27 },
    ],
    beanBag: { x: 0.45, z: 1.76, radius: 0.4 },
    cabinet: { x0: 3.15, x1: 3.6, z0: 2.99, z1: 3.44, height: 0.72 },
  },
  // Founders room: OSB + fabric on both side walls; one long white table in the middle (two back-to-back desk
  // rows, two seats a side, a 24" curved LG UltraWide on it); grey west wall with a whiteboard, a column, then the window
  // (cream roller blind down, split AC above); one linear light over the table; marker writing on the glass front
  founders: {
    rows: [
      { wall: 'south', x0: 0.75, x1: 3.0, z0: 4.65, seats: 2, monitors: false },
      { wall: 'north', x0: 0.75, x1: 3.0, z0: 5.25, seats: 2, monitors: false },
    ],
    lining: ['north', 'south'],
    paint: '#c6c7c3',
    door: { from: 1.25, width: 0.95 },
    columns: [{ x0: 0, x1: 0.3, z0: 5.1, z1: 5.45 }],
    window: { z0: 5.6, z1: 6.8 },
    blindDown: true,
    whiteboard: { z0: 3.72, z1: 4.98, bottom: 1.0, top: 1.95 },
    splitAc: { z: 6.2, y: 2.48 },
    conduitZ: 4.4,
    lights: 'centre',
    ultrawide: { x: 1.08, z: 5.33, facingDeg: 180 },
    glassWriting: { z0: 3.75, z1: 4.65, bottom: 1.45, top: 2.25 },
  },
}

export const AREAS: Area[] = [
  ...CABINS.map((c) => ({
    id: c.id,
    name: c.name,
    rect: { x0: 0, x1: GRID.cabinsEast, z0: c.z0, z1: c.z1 },
    floor: (c.kind === 'studio' ? 'wood' : c.kind === 'team' ? 'carpet' : 'tile') as FloorKind,
    label: true,
    view: { x: GRID.cabinsEast + 0.4, z: c.z1 - 0.7, yawDeg: 90 },
  })),
  {
    id: 'corridor',
    name: 'Cabin corridor',
    rect: { x0: GRID.cabinsEast, x1: GRID.corridorEast, z0: 0, z1: GRID.receptionNorth },
    floor: 'tile',
  },
  {
    id: 'workspace',
    name: 'Open workspace',
    rect: { x0: GRID.corridorEast, x1: OFFICE.width, z0: 0, z1: GRID.serviceNorth },
    floor: 'wood',
    view: { x: 4.45, z: 10.2, yawDeg: -25 },
  },
  {
    id: 'eating',
    name: 'Eating area',
    rect: { x0: GRID.eatingWest, x1: GRID.washroomWest, z0: GRID.serviceNorth, z1: GRID.receptionNorth },
    floor: 'tile',
    label: true,
    view: { x: 5.0, z: 11.0, yawDeg: -120 },
  },
  {
    id: 'washroom',
    name: 'Washroom',
    rect: { x0: GRID.washroomWest, x1: OFFICE.width, z0: GRID.serviceNorth, z1: GRID.receptionNorth },
    floor: 'tile',
    label: true,
  },
  {
    id: 'reception',
    name: 'Reception',
    rect: { x0: 0, x1: GRID.serviceWest, z0: GRID.receptionNorth, z1: OFFICE.length },
    floor: 'tile',
    label: true,
    view: { x: 6.3, z: 18.3, yawDeg: 90 },
  },
  {
    id: 'small-cabin',
    name: 'Small cabin',
    rect: { x0: GRID.eatingWest, x1: GRID.serviceWest, z0: GRID.receptionNorth, z1: GRID.smallCabinSouth },
    floor: 'tile',
    label: true,
    view: { x: 5.75, z: 16.5, yawDeg: 20 },
  },
]

/** Not part of the modelled office (kept empty on purpose). */
export const EXCLUDED_STAIRS: Rect = {
  x0: GRID.serviceWest,
  x1: OFFICE.width,
  z0: GRID.receptionNorth,
  z1: OFFICE.length,
}

// ---------------------------------------------------------------------------
// Walls. Each wall is an axis-aligned segment; openings are measured along the
// segment from `from`. `inner` = side the room is on ('+' = +x/+z side, '-' = other,
// 'both' for interior walls) – used for skirting and exterior wall offset.
// ---------------------------------------------------------------------------
export interface Opening {
  from: number
  to: number
  /** sill height (0 = door / passage) */
  bottom?: number
  top?: number
  kind: 'door' | 'window' | 'passage'
  /** venetian blinds on a window */
  blinds?: boolean
  /** roller blind rolled up (Actors studio video) */
  blindsUp?: boolean
  /** roller blind pulled all the way down (HR room video), its colour (default: the cream blinds) */
  blindsDown?: boolean
  blindColor?: string
  /** glazing divided into this many panes side by side (default 2) */
  panes?: number
  /** height of a horizontal transom bar across the glazing */
  transom?: number
  /** white casement frame with a security grille and a black granite sill (reception video) */
  casement?: boolean
}
export interface WallSpec {
  id: string
  from: XZ
  to: XZ
  thickness: number
  exterior?: boolean
  /** which side of the line the wall body sits on: 'center' for interior walls */
  body: 'center' | 'left' | 'right'
  openings?: Opening[]
}

const W = OFFICE.width
const L = OFFICE.length
const G = GRID
const EXT = EXTERIOR_WALL

/** Windows with blinds (exterior). ESTIMATE – confirm against photos. */
const westWindows: Opening[] = [
  ...CABINS.map((c) => ({
    // team rooms place their window themselves (videos); the others are centred
    from: TEAM_ROOMS[c.id]?.window.z0 ?? (c.z0 + c.z1) / 2 - 0.8,
    to: TEAM_ROOMS[c.id]?.window.z1 ?? (c.z0 + c.z1) / 2 + 0.8,
    bottom: 0.9,
    top: 2.3,
    kind: 'window' as const,
    blinds: true,
    blindsUp: c.kind === 'studio',
    blindsDown: TEAM_ROOMS[c.id]?.blindDown,
    blindColor: TEAM_ROOMS[c.id]?.blindColor,
    casement: TEAM_ROOMS[c.id]?.casement,
  })),
  // reception window north of the wood wall behind the desk, roller blind, split AC above (reception video)
  { from: 15.05, to: 16.25, bottom: 0.85, top: 2.15, kind: 'window', blinds: true, casement: true },
]

/**
 * Main entrance (reception video): one frameless glass door (free edge at the north end, by the exit button,
 * electromagnetic lock at its top) hinged next to a fixed glass side panel filling the rest of the opening.
 */
export const MAIN_ENTRANCE = { z0: 17.55, z1: 19.05, height: 2.4, leafWidth: 0.95 }

/** Washroom door, entered from the eating area. */
export const WASHROOM_DOOR = { z0: 13.0, z1: 13.85, height: 2.1 }

export const WALLS: WallSpec[] = [
  // exterior: body outside the office rectangle
  {
    id: 'north',
    from: [-EXT, 0],
    to: [W + EXT, 0],
    thickness: EXT,
    exterior: true,
    body: 'left', // walking east, "left" = north = outside
    openings: [
      { from: 7.5 + EXT, to: 8.7 + EXT, bottom: 0.9, top: 2.3, kind: 'window', blinds: true },
      { from: 10.95 + EXT, to: 12.15 + EXT, bottom: 0.9, top: 2.3, kind: 'window', blinds: true },
    ],
  },
  { id: 'west', from: [0, 0], to: [0, L], thickness: EXT, exterior: true, body: 'right', openings: westWindows },
  {
    // windows with orange roller blinds beside the workspace (walkthrough video)
    id: 'east',
    from: [W, 0],
    to: [W, G.receptionNorth],
    thickness: EXT,
    exterior: true,
    body: 'left',
    openings: [
      { from: 3.0, to: 4.2, bottom: 0.9, top: 2.3, kind: 'window', blinds: true },
      { from: 6.4, to: 7.6, bottom: 0.9, top: 2.3, kind: 'window', blinds: true },
    ],
  },
  {
    // reception: floor-to-ceiling glazing onto the trees, one pier in the middle (reception video)
    id: 'south',
    from: [-EXT, L],
    to: [G.serviceWest + EXT, L],
    thickness: EXT,
    exterior: true,
    body: 'right',
    openings: [
      { from: 0.45 + EXT, to: 3.15 + EXT, bottom: 0.45, top: 2.66, kind: 'window', panes: 2, transom: 1.3 },
      { from: 3.65 + EXT, to: 6.45 + EXT, bottom: 0.45, top: 2.66, kind: 'window', panes: 2, transom: 1.3 },
    ],
  },
  {
    // reception east wall – stairs landing beyond; main entrance in it
    id: 'reception-east',
    from: [G.serviceWest, G.receptionNorth],
    to: [G.serviceWest, L],
    thickness: EXT,
    exterior: true,
    body: 'left',
    openings: [
      { from: MAIN_ENTRANCE.z0 - G.receptionNorth, to: MAIN_ENTRANCE.z1 - G.receptionNorth, top: MAIN_ENTRANCE.height, kind: 'door' },
    ],
  },
  {
    // washroom block south wall (stairs beyond)
    id: 'washroom-south',
    from: [G.serviceWest, G.receptionNorth],
    to: [W, G.receptionNorth],
    thickness: EXT,
    exterior: true,
    body: 'right',
  },
  // interior solid walls
  {
    // Actors cabin ↔ reception; the red feature wall is mounted on its south face
    id: 'actors-reception',
    from: [0, G.receptionNorth],
    to: [G.cabinsEast, G.receptionNorth],
    thickness: INTERIOR_WALL,
    body: 'center',
  },
  {
    // eating area ↔ small cabin
    id: 'eating-smallcabin',
    from: [G.eatingWest, G.receptionNorth],
    to: [G.serviceWest, G.receptionNorth],
    thickness: INTERIOR_WALL,
    body: 'center',
  },
  {
    id: 'washroom-west',
    from: [G.washroomWest, G.serviceNorth],
    to: [G.washroomWest, G.receptionNorth],
    thickness: INTERIOR_WALL,
    body: 'center',
    openings: [
      { from: WASHROOM_DOOR.z0 - G.serviceNorth, to: WASHROOM_DOOR.z1 - G.serviceNorth, top: WASHROOM_DOOR.height, kind: 'door' },
    ],
  },
  { id: 'washroom-north', from: [G.serviceWest, G.serviceNorth], to: [W, G.serviceNorth], thickness: INTERIOR_WALL, body: 'center' },
]

// ---------------------------------------------------------------------------
// Black-framed glass partitions (cabin fronts, cabin dividers, small cabin)
// ---------------------------------------------------------------------------
export interface GlassDoor {
  from: number
  to: number
  hinge: 'from' | 'to'
  /** opens automatically when the visitor walks up to it */
  auto: boolean
  /** frosted botanical film on the lower part of the door leaf only */
  botanical?: boolean
  /** frameless glass leaf sliding on a top track instead of a hinged framed door (Tech room video) */
  sliding?: boolean
}
export interface GlassSpec {
  id: string
  from: XZ
  to: XZ
  /** frosted botanical film on the lower part of the glass */
  botanical?: boolean
  /** height of the top of that film (default 1.25 m) */
  filmTop?: number
  door?: GlassDoor
}

export const GLASS: GlassSpec[] = [
  // cabin fronts on the corridor, each with a door near its south end
  ...CABINS.map((c) => ({
    id: `${c.id}-front`,
    from: [G.cabinsEast, c.z0] as XZ,
    to: [G.cabinsEast, c.z1] as XZ,
    botanical: true,
    // the Actors studio front has the leaf film up to ~1.9 m (client photo)
    filmTop: c.kind === 'studio' ? 1.9 : undefined,
    door: {
      // team rooms have their door in the middle of the front, between the desk rows (videos)
      from: TEAM_ROOMS[c.id]?.door.from ?? c.z1 - c.z0 - CABIN_DOOR.fromSouth - CABIN_DOOR.width,
      to: TEAM_ROOMS[c.id] ? TEAM_ROOMS[c.id].door.from + TEAM_ROOMS[c.id].door.width : c.z1 - c.z0 - CABIN_DOOR.fromSouth,
      hinge: 'to' as const,
      auto: true,
      sliding: c.kind === 'team',
    },
  })),
  // dividers between cabins (frosted botanical film, as in the image)
  ...CABINS.slice(1).map((c) => ({
    id: `${c.id}-divider`,
    from: [0, c.z0] as XZ,
    to: [G.cabinsEast, c.z0] as XZ,
    botanical: true,
  })),
  // small cabin: west and south glass, door facing the reception
  {
    id: 'smallcabin-west',
    from: [G.eatingWest, G.receptionNorth],
    to: [G.eatingWest, G.smallCabinSouth],
  },
  {
    id: 'smallcabin-south',
    from: [G.eatingWest, G.smallCabinSouth],
    to: [G.serviceWest, G.smallCabinSouth],
    // leaf film on the door (food area video)
    door: { from: 0.15, to: 0.95, hinge: 'from', auto: true, botanical: true },
  },
]

// ---------------------------------------------------------------------------
// Reception (approved prototype, placed in the office: visitor enters facing west)
// ---------------------------------------------------------------------------
export const RECEPTION = {
  desk: {
    /** centre of the desk (x, z); the desk faces east, towards the main entrance */
    center: [1.2, 17.7] as XZ,
    length: 2.8,
    depth: 0.75,
    height: 1.1,
    workSurfaceHeight: 0.75,
    /** wooden end blocks, as seen by the visitor walking in (left = south end) */
    leftEndWidth: 0.32,
    rightEndWidth: 0.48,
    toeKickHeight: 0.09,
    toeKickRecess: 0.06,
  },
  /** Logo feature panel + window on the west wall behind the desk. */
  logoPanel: { centerZ: 17.7, width: 2.6, markHeight: 0.52, markY: 1.8, wordmarkCapHeight: 0.12, wordmarkY: 1.34 },
  // no pendants over the desk in the real reception (video): LED lines in the wood instead
  pendants: { count: 0, spacing: 0.7, distanceFromWall: 0.5, bottomY: 2.18 },
  /** Red feature wall on the south face of the Actors cabin wall. */
  redWall: { x0: 0.12, x1: 3.55, bottomY: 0.3, topY: 2.45, depth: 0.45, logoHeight: 1.0, logoY: 1.55, cushions: 3 },
  // pothos on moss poles at both ends of the desk (video): white pot at the north end, pink at the south end
  floorPlants: [
    [1.9, 16.05],
    [1.9, 19.12],
  ] as XZ[],
  plantPots: ['#efede8', '#e8a7b4'],
  /**
   * Real reception (client video, 2026-10-16): L-shaped desk with a black-marble upper band over white marble;
   * light birch-ply veneer on the wall behind it (faint large "S", two LED lines) wrapping onto a wood soffit
   * (underside ceilingY, sheet seams every `sheet` m) that spans the reception to the main-entrance wall, with a
   * white cove-lit lip on its north edge; veneer around the main entrance; CCTV dome in the soffit; split AC over
   * the window; light grey walls; grey floor tiles.
   */
  deskStyle: { upperBand: 0.3, returnTo: 0.35, returnDepth: 0.32 },
  woodWall: {
    z0: 16.3,
    ceilingTo: G.serviceWest,
    ceilingY: 2.66,
    ledZ: [16.62, 16.98],
    logoZ: 18.1,
    logoHeight: 1.4,
    logoY: 1.75,
    sheet: 1.22,
    coveWidth: 0.3,
    cctv: [3.4, 18.5] as XZ,
  },
  splitAc: { z: 15.65, y: 2.5 },
  wallPaint: '#c3c5c3',
  floorTile: '#a8a7a2',
  linearLed: { from: [6.2, 16.05] as XZ, to: [3.2, 16.05] as XZ },
  // none in the real reception: the wood soffit carries LED lines instead (video)
  downlights: [] as XZ[],
}

/**
 * Actors room = recording studio (client video, 2026-10-15): black pyramid acoustic foam on the walls, OSB
 * board above the foam on the window and south walls, white wall with an OSB wainscot by the door, grey
 * three-seat sofa against the foam wall, black leather bean bag, octagonal softbox light on a stand by the
 * window, wall-mounted split AC above the window (no ceiling cassette), wooden floor, no desk.
 */
export const ACTORS_STUDIO = {
  foamTop: 2.0,
  foamDepth: 0.05,
  /** the glass front onto the corridor is foam-covered on the inside too, except the door (client feedback) */
  frontFoam: true,
  southSplitX: 2.0,
  wainscotTop: 1.0,
  sofa: { x0: 0.95, x1: 3.05, z0: 10.62, z1: 11.47 },
  beanBag: { x: 0.6, z: 13.35, radius: 0.42 },
  softbox: { x: 0.55, z: 11.3, facingDeg: -115 },
  splitAc: { z: 12.95, y: 2.52 },
}

export const SMALL_CABIN = {
  table: { x: 6.35, z: 14.6, diameter: 0.55 },
  /** facingDeg uses the camera convention: 0 = faces north, 90 = west, -90 = east */
  chair: { x: 5.8, z: 14.85, facingDeg: -70 },
  /** inside finish of the two solid walls (food area video): white horizontal panelling with a red stripe */
  stripe: { bottom: 1.05, top: 1.6, color: '#a3122e' },
}

// ---------------------------------------------------------------------------
// Cabin furniture (from the annotated image: one desk, staff on the north side)
// ---------------------------------------------------------------------------
export const CABIN_FURNITURE = {
  desk: { width: 1.8, depth: 0.75, height: 0.75, offsetX: 1.85, offsetZ: 0.0 },
  staffChairs: 2,
  visitorChairs: 1,
  plant: { x: 0.45, fromNorth: 0.45 },
}

// ---------------------------------------------------------------------------
// Open workspace
// ---------------------------------------------------------------------------
/**
 * Double-sided bench desks (long axis north-south): 2 seats per side = 4 chairs, as in the office photo.
 * Two rows (x = 8.1 and x = 11.55; the Video Editors pair 0.3 m further west, clear of the cupboards;
 * AI-1 at x = 7.4, towards the shelf, leaving ~1.6 m to walk between the AI benches' chairs).
 * Every bench has one end against a wall (client videos): Video Editors against the north wall (VE-2 under
 * the north window), AI / Marketing against the mural wall.
 * Bench length = 2 seats x 0.78 m, so the centres sit 0.78 m from the wall faces (z = 0 and z = 10.44).
 */
export const BENCHES = [
  { id: 've-1', group: 'Video Editors', center: [7.8, 0.78] as XZ, seatsPerSide: 2 },
  { id: 've-2', group: 'Video Editors', center: [11.25, 0.78] as XZ, seatsPerSide: 2 },
  { id: 'ai-1', group: 'AI Video Makers / Marketing Team', center: [7.4, 9.66] as XZ, seatsPerSide: 2 },
  { id: 'ai-2', group: 'AI Video Makers / Marketing Team', center: [11.55, 9.66] as XZ, seatsPerSide: 2 },
]
export const BENCH = { seatWidth: 0.78, deskDepth: 0.6, height: 0.75 }

/**
 * Central planter workstation (client videos): raised white planter box, long axis east-west, green tables
 * on all four sides, between the bench rows (a little towards the cabins) with wide walkways all round.
 * Seats: 4 on each long side (north, south), 3 at each end.
 */
export const PLANTER_WORKSTATION = {
  planter: { x0: 8.425, x1: 10.625, z0: 4.6, z1: 5.8, rimHeight: 1.05, rimWidth: 0.06 },
  /** table depth on each side of the planter */
  tables: { north: 0.6, south: 0.6, west: 0.6, east: 0.6 },
  /** chairs per side */
  chairs: { north: 4, south: 4, west: 3, east: 3 },
  /**
   * centre-to-centre spacing of the long-side chairs (north, south), kept together around the middle: with 3 chairs
   * at each end, monitors spread over the whole long side would run into the end monitors at the corners
   */
  longSeatPitch: 0.78,
}

/**
 * Food area (client video): white quartz island running north-south with black bar stools on the corridor
 * side; kitchenette along the washroom wall (navy cabinets, white top, green tile splashback with under-cabinet
 * light, open shelf, sink, water dispenser, microwave, black under-counter fridge at the north end);
 * three sage-green cone pendants over the island.
 */
export const EATING_AREA = {
  island: { x0: 5.95, x1: 6.75, z0: 11.0, z1: 12.9, height: 1.0, overhang: 0.25 },
  stools: 3,
  kitchenette: { z0: 10.62, z1: 12.85, depth: 0.6, height: 0.9 },
  fridge: { z0: 10.62, z1: 11.22 },
  pendants: { x: 6.35, z: [11.45, 11.95, 12.45], bottomY: 1.95 },
}

export const WORKSPACE_PLANTS: XZ[] = [
  [9.82, 0.35],
  [9.47, 10.15],
]

/** Whiteboard on the north wall at the end of the corridor (walkthrough video). */
export const WHITEBOARD = { x0: 3.95, x1: 6.15, bottom: 0.95, top: 2.2 }

/** White table with two chairs against the north wall, below the whiteboard (walkthrough video). */
export const NORTH_TABLE = { x0: 4.25, x1: 5.85, z0: 0.05, z1: 0.75, height: 0.75, chairs: 2 }

/**
 * Tall open wooden shelf (decor, plants, books) closing the north end of the eating area,
 * with the leaf mural continuing on the bulkhead above it (walkthrough video).
 */
export const DECOR_SHELF = {
  x0: 5.25,
  x1: GRID.serviceWest,
  // flush with the mural wall's face (in the wall line, not sticking out into the workspace)
  z0: GRID.serviceNorth - INTERIOR_WALL / 2,
  z1: GRID.serviceNorth - INTERIOR_WALL / 2 + 0.36,
  height: 2.4,
}

/** Wall pillar on the east wall between the two windows (client video). */
export const EAST_PILLAR: Rect = { x0: OFFICE.width - 0.4, x1: OFFICE.width, z0: 5.05, z1: 5.55 }

/**
 * Low white storage cupboards along the east wall, from the north-east corner up to the pillar (none south
 * of it); everyone keeps their bags on top (client video + feedback, sized against the chairs).
 */
export const CUPBOARDS = {
  depth: 0.45,
  height: 0.8,
  unitWidth: 0.76,
  runs: [{ z0: 0, z1: EAST_PILLAR.z0 }],
}

/** Painted leaf mural (teal, banana leaves, pink / blue stripes, white birds) on the washroom's north wall. */
export const MURAL = { x0: GRID.eatingWest, x1: OFFICE.width, z: GRID.serviceNorth }

// ---------------------------------------------------------------------------
// Ceiling (confirm against ceiling photos)
// ---------------------------------------------------------------------------
export const CEILING = {
  /** Green painted ceiling sections over the open workspace. ESTIMATE */
  greenSections: [
    { x0: 5.6, x1: 12.8, z0: 0.35, z1: 3.4 },
    { x0: 6.6, x1: 12.0, z0: 3.7, z1: 7.2 },
    { x0: 5.6, x1: 12.8, z0: 7.6, z1: 10.2 },
  ] as Rect[],
  /** White spherical pendants, in clusters over the desks (walkthrough video). */
  spherePendants: [
    [7.5, 0.7],
    [8.1, 1.3],
    [10.95, 0.7],
    [11.55, 1.3],
    [9.0, 5.2],
    [10.05, 5.2],
    [7.4, 9.6],
    [11.55, 9.6],
  ] as XZ[],
  sphereBottomY: 2.25,
  /** 4-way cassette air conditioners. ESTIMATE (the team rooms and the reception have wall-mounted split ACs, videos) */
  acCassettes: [
    [9.8, 1.2],
    [9.8, 9.2],
    [12.4, 5.2],
  ] as XZ[],
  /** White linear LED strips (the team rooms have linear lights along their side walls instead). */
  linearLeds: [
    { from: [4.45, 0.4] as XZ, to: [4.45, 13.6] as XZ },
    ...CABINS.filter((c) => c.kind !== 'team').map((c) => ({
      from: [0.7, (c.z0 + c.z1) / 2 + 0.6] as XZ,
      to: [3.0, (c.z0 + c.z1) / 2 + 0.6] as XZ,
    })),
  ],
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
export const EYE_HEIGHT = 1.6
export const PLAYER_RADIUS = 0.22
export const WALK_SPEED = 1.6

/** First view: just inside the main entrance, facing west towards the reception desk. */
export const SPAWN = { x: 6.25, z: 18.3, yawDeg: 90 }

export const OVERVIEW_CAMERA = {
  position: [6.6, 23.0, 29.0] as Vec3,
  target: [6.6, 0, 9.0] as Vec3,
  fov: 45,
}

/** Helpers --------------------------------------------------------------- */
export const rectCenter = (r: Rect): XZ => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2]

// ---------------------------------------------------------------------------
// Hotspots: labels in the overview / 2D plan; clicking one walks you there.
// view: first-person spot (x, z) and yaw (0 = facing north, 90 = west, -90 = east, 180 = south)
// ---------------------------------------------------------------------------
export interface Hotspot {
  label: string
  at: XZ
  view?: { x: number; z: number; yawDeg: number }
}

export const HOTSPOTS: Hotspot[] = [
  ...AREAS.filter((a) => a.label).map((a) => ({ label: a.name, at: rectCenter(a.rect), view: a.view })),
  { label: 'Video Editors', at: [9.5, 0.9], view: { x: 9.5, z: 2.6, yawDeg: 0 } },
  { label: 'Central planter workstation', at: [9.5, 5.2], view: { x: 5.0, z: 5.2, yawDeg: -90 } },
  { label: 'AI Video Makers / Marketing Team', at: [9.5, 9.66], view: { x: 9.5, z: 7.9, yawDeg: 180 } },
  { label: 'Office entrance', at: [4.45, 14.0], view: { x: 4.45, z: 15.2, yawDeg: 0 } },
  { label: 'Main entrance', at: [GRID.serviceWest - 1.25, (MAIN_ENTRANCE.z0 + MAIN_ENTRANCE.z1) / 2 + 0.55], view: SPAWN },
]
