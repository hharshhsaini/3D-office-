/**
 * Re-exports the 3D office for the app from the Blender source of truth:
 *   ../blender/office.blend        -> public/office/office.glb   (blender/export_glb.py)
 *   ../blender/office-layout.json  -> public/office/office-layout.json (colliders, seats, areas)
 *   (measured from office.glb)     -> public/office/office-collision.json (furniture collision)
 *
 *   npm run office:export                       (geometry only, quick)
 *   npm run office:export -- --lightmap         (also bake Cycles lighting, 4096 px; ~12 min on an M4 GPU)
 *   npm run office:export -- --lightmap 2048 --samples 64 --cpu
 *
 * Needs Blender 4.2 or newer. Set BLENDER=/path/to/blender if it isn't on the PATH or in the
 * default macOS location.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { buildCollision } from './office-collision.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const repo = join(root, '..')
const blend = join(repo, 'blender', 'office.blend')
const script = join(repo, 'blender', 'export_glb.py')
const layout = join(repo, 'blender', 'office-layout.json')
const outDir = join(root, 'public', 'office')

for (const file of [blend, script, layout]) {
  if (!existsSync(file)) {
    console.error(`Missing ${file}`)
    process.exit(1)
  }
}

const candidates = [process.env.BLENDER, 'blender', '/Applications/Blender.app/Contents/MacOS/Blender'].filter(Boolean)
const blender = candidates.find((bin) => spawnSync(bin, ['--version'], { stdio: 'ignore' }).status === 0)
if (!blender) {
  console.error('Blender not found. Install it or set BLENDER=/path/to/blender.')
  process.exit(1)
}

mkdirSync(outDir, { recursive: true })
const glb = join(outDir, 'office.glb')
// extra flags (--lightmap [size], --samples N, --cpu) go straight to export_glb.py
// --draco: the app's copy has compressed geometry; office.raw.glb (plain) is measured below, then removed
const raw = join(outDir, 'office.raw.glb')
const run = spawnSync(blender, ['-b', blend, '--python', script, '--', glb, '--draco', ...process.argv.slice(2)], { stdio: 'inherit' })
if (run.status !== 0 || !existsSync(glb)) {
  console.error('Blender export failed.')
  process.exit(run.status || 1)
}
copyFileSync(layout, join(outDir, 'office-layout.json'))
// furniture collision, measured from the new geometry
const collision = buildCollision(raw)
writeFileSync(join(outDir, 'office-collision.json'), JSON.stringify(collision))
unlinkSync(raw)
// the Draco decoder three.js ships, served next to the app (no CDN)
const draco = join(root, 'public', 'draco')
mkdirSync(draco, { recursive: true })
for (const f of ['draco_decoder.wasm', 'draco_wasm_wrapper.js', 'draco_decoder.js']) {
  copyFileSync(join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf', f), join(draco, f))
}
console.log(`office-collision.json: ${collision.boxes.length} furniture boxes from ${collision.names.length} objects`)
const lightmap = join(outDir, 'office-lightmap.webp')
if (process.argv.includes('--lightmap')) {
  console.log(`office.glb ${(statSync(glb).size / 1e6).toFixed(1)} MB, office-lightmap.webp ${(statSync(lightmap).size / 1e6).toFixed(1)} MB and office-layout.json are in public/office/`)
} else {
  console.log(`office.glb ${(statSync(glb).size / 1e6).toFixed(1)} MB and office-layout.json are in public/office/`)
  // an old lightmap would no longer match the new geometry
  for (const f of ['office-lightmap.webp', 'office-lightmap-props.webp', 'office-lightmap.json']) if (existsSync(join(outDir, f))) unlinkSync(join(outDir, f))
}
