/**
 * Writes blender/office-layout.json from the office config (src/config/office.ts),
 * so the Blender build uses exactly the same numbers as the web app.
 *   npm run export:layout
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(root, 'blender/office-layout.json')

const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
try {
  const o = await server.ssrLoadModule('/src/config/office.ts')
  const a = await server.ssrLoadModule('/src/config/appearance.ts')
  const p = await server.ssrLoadModule('/src/scene/placements.ts')
  const { COLLIDERS } = await server.ssrLoadModule('/src/nav/colliders.ts')

  const layout = {
    meta: {
      name: 'Spacewire Tech office',
      units: 'metres',
      axes: 'x = east, z = south, y = up; origin = north-west inner corner of the office',
      blender: 'X = x, Y = -z, Z = y (glTF export with +Y up gives back these coordinates)',
      facingDeg: '0 = faces north, 90 = west, 180 = south, -90 = east',
      source: 'src/config/office.ts (regenerate with: npm run export:layout)',
    },
    shell: {
      ceilingHeight: o.CEILING_HEIGHT,
      exteriorWall: o.EXTERIOR_WALL,
      interiorWall: o.INTERIOR_WALL,
      office: o.OFFICE,
      grid: o.GRID,
    },
    areas: o.AREAS,
    excludedStairs: o.EXCLUDED_STAIRS,
    cabins: o.CABINS,
    cabinDoor: o.CABIN_DOOR,
    walls: o.WALLS,
    glass: o.GLASS,
    mainEntrance: o.MAIN_ENTRANCE,
    washroomDoor: o.WASHROOM_DOOR,
    reception: o.RECEPTION,
    smallCabin: o.SMALL_CABIN,
    actorsStudio: o.ACTORS_STUDIO,
    teamRooms: o.TEAM_ROOMS,
    teamRoomStyle: o.TEAM_ROOM_STYLE,
    cabinFurniture: o.CABIN_FURNITURE,
    benches: o.BENCHES,
    bench: o.BENCH,
    planterWorkstation: o.PLANTER_WORKSTATION,
    eatingArea: o.EATING_AREA,
    workspacePlants: o.WORKSPACE_PLANTS,
    whiteboard: o.WHITEBOARD,
    northTable: o.NORTH_TABLE,
    decorShelf: o.DECOR_SHELF,
    mural: o.MURAL,
    eastPillar: o.EAST_PILLAR,
    cupboards: o.CUPBOARDS,
    ceiling: o.CEILING,
    navigation: {
      eyeHeight: o.EYE_HEIGHT,
      playerRadius: o.PLAYER_RADIUS,
      walkSpeed: o.WALK_SPEED,
      spawn: o.SPAWN,
      overviewCamera: o.OVERVIEW_CAMERA,
      hotspots: o.HOTSPOTS,
    },
    appearance: {
      colors: a.COLORS,
      floorTileSize: a.FLOOR_TILE_SIZE,
      woodFloorRepeat: a.WOOD_FLOOR_REPEAT,
      chevronRepeat: a.CHEVRON_REPEAT,
    },
    derived: {
      benchRects: o.BENCHES.map((b) => ({ id: b.id, ...p.benchRect(b) })),
      cabinDesks: p.DESK_CABINS.map((c) => ({ id: c.id, ...p.cabinDesk(c) })),
      studio: p.STUDIO_RECTS,
      teamDesks: p.TEAM_CABINS.flatMap((c) => p.teamDesks(c).map((d) => ({ cabin: c.id, ...d }))),
      planterTables: p.PLANTER_TABLES,
      chairs: p.OFFICE_CHAIRS,
      monitors: p.MONITORS,
      pottedPlants: p.POTTED_PLANTS,
      eating: p.EATING,
      receptionDesk: p.RECEPTION_DESK_RECT,
      redWall: p.RED_WALL_RECT,
      cupboards: p.CUPBOARD_RECTS,
      /** walls, glass, closed doors and furniture the visitor cannot walk through (plan rectangles) */
      colliders: COLLIDERS,
    },
  }

  // 4 decimals (0.1 mm) keeps the file readable without float noise
  const json = JSON.stringify(layout, (_, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v), 2)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, json + '\n')
  console.log(`wrote ${out} (${COLLIDERS.length} colliders, ${p.OFFICE_CHAIRS.length} chairs)`)
} finally {
  await server.close()
}
