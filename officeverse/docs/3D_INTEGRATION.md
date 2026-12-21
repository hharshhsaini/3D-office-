# 3D office

`/office` is the founders' view: a walkable third-person game in the real Spacewire office, with
every employee sitting at the desk they picked. Clicking someone (or pressing **E** next to them)
opens their game-lobby profile with today's work, recent updates and work history. Founders and
admins land here after signing in; employees can't open it (the server sends them to their
dashboard) and never need it.

## Where everything comes from

| Piece | Source | Made by |
| --- | --- | --- |
| Office geometry | `public/office/office.glb` | `blender/export_glb.py` from `blender/office.blend` |
| Walls, desks, chairs, areas | `public/office/office-layout.json` | copy of `blender/office-layout.json` (from `../src/config/office.ts`) |
| Furniture collision | `public/office/office-collision.json` | `scripts/office-collision.mjs`, measured from `office.glb` |
| Seated avatars | `public/avatars/seated/*.glb` + `manifest.json` | `blender/export_avatars.py` from the rigged GLBs in `../avatars/` |
| The founder's character | `public/avatars/founder.glb` | `blender/rig_founder.py` from `../avatars/founder.glb` (see below) |
| Who sits where | `seat_assignments` table | each employee, on **My seat** (`/seat`) |
| Male / female avatar | `profiles.avatar_gender` | asked at sign-up; changeable on My seat and My profile |
| Hand-placed avatars (optional) | `avatar_registry` table | Admin → Avatar registry; overrides a picked seat |

`npm run office:export` re-exports the office GLB, copies the layout and measures the furniture
collision (`npm run office:collision` does only the last step). Run
`blender -b --python ../blender/export_avatars.py` after adding or changing avatars. Neither
step changes `office.blend` or the files in `avatars/`.

## Seats and avatars

- **My seat** shows the office floor plan (north up) with every chair from the layout. Free
  chairs are green; taken ones show who sits there. Employees take a free chair, move, or leave
  theirs; a seat holds one person and a person has one seat (enforced in the database). Founders
  can free any seat.
- Seat ids are stable names for the chairs, e.g. `ve-1-02` = Video Editors bench 1, seat 2,
  `tech-04`, `planter-07` (`src/lib/office3d/layout.ts`).
- In the 3D office each seated person is a seated GLB of their gender, put on the chair and
  facing its desk. The outfit is chosen from their id: different across the team, always the same
  for one person. With no gender chosen yet they appear as a labelled stand-in behind the chair.
- Avatars available now: 21 everyday-clothes people (15 men, 6 women: shirts, t-shirts,
  sweaters, hoodies and casual jackets with trousers or jeans; no suits, blazers or dresses) from
  the Microsoft Rocketbox library (MIT licence). The sources are fetched into
  `../avatars/rocketbox/` (git-ignored, ~1 GB) and `blender/export_avatars.py` seats them;
  `blender/avatar_pose.py` poses Mixamo-style and 3ds Max Biped rigs alike. More avatars = more
  rigged GLB/FBX files added to `AVATARS` there.

## Baked lighting (Cycles in the browser)

The look of the Cycles renders comes from light baked in Blender:

```bash
npm run office:export -- --lightmap            # 4096 px atlas, 128 samples (~15 min on an M4 GPU)
npm run office:export -- --lightmap 2048 --samples 64   # quicker test bake
```

- `blender/export_glb.py --lightmap` gives every big, still, opaque surface (walls, floors,
  ceilings, desks, cupboards: 104 of the 196 objects) a second "Lightmap" UV set packed into one
  atlas, and bakes Cycles' diffuse light (lamps, daylight, bounces, shadows; no surface colour)
  into it. The still furnishings (chairs, plants, bean bags, monitors, pendants: dense small
  things that would crowd that atlas) get a second atlas of their own; glass, windows, the
  moving doors and glowing lamps stay live. It writes `public/office/office-lightmap.webp`
  (the building), `office-lightmap-props.webp` (chairs, plants, bean bags, monitors, pendants;
  light ÷ scale, sRGB) and `office-lightmap.json` (each atlas's scale, and which objects use the
  second one).
- `scene-source.tsx` applies it to the meshes that carry the second UV set (lightMap ×
  π × scale, so albedo × light matches Cycles), and with a lightmap present the live lights step
  back: the room environment only lights the unbaked things and adds faint reflections. AgX tone
  mapping, the view transform office.blend renders with, rolls off highlights the same way.
- Matched against `blender/renders/reception_desk.png` from the same camera (`?view=` on the dev
  preview): floor, ceiling, marble and oak within ~5% of the Cycles brightness.
- Re-bake whenever the office geometry or its lights change. `npm run office:export` without
  `--lightmap` removes the old lightmap, since it would no longer fit.

## Previewing without signing in

In development, `/dev/office-preview` shows the office with sample seated avatars on the Video
Editors benches and no employee data (`?spawn=x,z,facing` picks the start, e.g.
`?spawn=9.5,3.6,0`; `?view=x,y,z,dx,dy,dz,fov` fixes the camera, e.g. at a Blender render
camera). It returns 404 in production builds.

## The founder's character

The founder plays as their own model. `../avatars/founder.glb` (the original: one static mesh,
1.3 M triangles, 65 MB, no skeleton and no animation) is turned into
`public/avatars/founder.glb` (5.7 MB) by

    /Applications/Blender.app/Contents/MacOS/Blender -b -P ../blender/rig_founder.py

which keeps its look (same shape and textures) and:

- scales it to 1.80 m with the feet on the floor, facing glTF +Z;
- decimates it to 95 k triangles and saves the textures at 2048 / 1024 px as WebP;
- adds a humanoid skeleton (Mixamo-style bone names: `Hips`, `Spine`, `LeftUpLeg`, …) fitted to
  this model's joints, skinned with automatic weights;
- retargets motion capture onto that skeleton (`blender/founder_anim.py`): **Idle**, **Walk** and
  **Run** from Quaternius' *Universal Animation Library* (CC0, in
  `../avatars/animations/quaternius-ual/`). Each joint copies the source joint's rotation in
  world space; the legs are then solved with two-bone IK to where the source's ankles are
  (scaled to this model's leg length), and the soles are kept on the floor and never below it.
  The run's stride is shortened for an office (4.6 m/s) with the pelvis raised so the support
  leg stays as straight as in the original, and it is shifted so its feet pass each other at
  the same point of the cycle as the walk's;
- measures each clip's ground speed from the soles (walk 1.12 m/s, run 4.60 m/s) and the points
  where the feet pass, and writes them to the rig's glTF extras (`walkSpeed`, `walkPasses`, …).

Re-run with `-- --rigged FILE.blend` to skip the rigging step (about 30 s instead of minutes).

In the game (`playable-character.tsx`):

- Idle, Walk and Run are blended by ground speed. Walk and Run share one step phase that advances
  with the distance actually travelled at the clips' measured stride, so a planted foot stays
  planted at any speed (and stops when a wall stops the body).
- Starting puts the legs at a foot pass; letting go brakes so the character comes to rest with
  its feet side by side (`stopDistance` in `lib/office3d/locomotion.ts`): it never stops
  mid-stride and slides a foot into the standing pose.
- On top of the clips: the body leans into turns, the chest and head turn toward where it is
  going before the hips do, and the arms swing in about the shoulder rather than through
  furniture or walls (each frame, elbows, forearms, wrists and fingertips are checked against the
  measured furniture boxes).
- Lighting: a small cube camera captures the baked office around the character a few times a
  second while it moves and lights its materials with that, so it gets brighter by the windows
  and warmer near the wood (`CharacterProbe`). Its shadow on the floor is drawn every frame from
  its real silhouette, from below, faded with height and blurred (`CharacterShadow`).

Clips are found by name (`idle`, `walk`, `run`), so a re-rigged model with other clips can
replace the file as it is. `NEXT_PUBLIC_FOUNDER_MODEL_URL` serves it from somewhere else. The
joint positions in `rig_founder.py` are measured on this model: re-measure them if the model
changes.

There are no turn-in-place, start or stop clips in the CC0 library: turning is the body
rotating while the legs walk or idle, and starts and stops come from the phase matching above.
For dedicated clips, download them from Mixamo (Adobe account) as FBX "without skin" — *Left
Turn 90*, *Right Turn 90*, *Start Walking*, *Walking Stop* — into `../avatars/animations/mixamo/`
and add them to `CLIPS` in `founder_anim.py` (the Mixamo bone names need a `MAP` of their own).

## Controls and game rules

| | |
| --- | --- |
| Walk | W / S or Up / Down forward and back, A / D or Left / Right left and right, relative to the camera; Shift runs (walk 1.3 m/s, run 4.2 m/s). The character turns to where it walks (quickly from a standstill, in wider arcs when running); it speeds up and brakes like a person, frame-rate independent; diagonals are no faster |
| Camera | drag to orbit, scroll to zoom; it follows smoothly, swings back behind you after a moment of keyboard-only walking, never goes through a wall or glass (a ray to either side of it too, so door frames don't cut into the view) and moves in front of tall furniture that would hide you |
| Mouse lock | **L** locks the pointer to the view and the mouse turns the camera; L (or Esc) frees it for clicking people and the HUD. It is released while a profile is open. Browsers allow it only in a normal, focused tab (not in embedded previews); if refused, a short message says so |
| Interact | walk up to someone: a ring and an **E** prompt appear; E or click opens the profile |
| Find people | **Team** lists everyone with today's report status; click to jump to them |
| Areas | **Team → Go to an area** jumps to the reception, cabins, benches, eating area… |

- Collision (`lib/office3d/collision.ts`): the founder's body is a capsule, 0.24 m radius on the
  floor plan, against the walls and glass (layout), shut doors, the seated people and every
  piece of furniture with something solid between ankle and head height, as measured from the
  model (`office-collision.json`: 2002 boxes from 110 objects, in height bands). Chairs are
  0.67 × 0.77 m there, not the 0.38 m squares of the layout, which is why the body and arms used
  to go into them. Moves are split into 8 cm steps so nothing thin is skipped, and if the body
  ever ends up overlapping something it goes to the nearest free spot, so it can't get stuck.
  The floor is flat (y = 0); the model has no stairs or ramps.
- With the real furniture sizes, three small pockets can no longer be walked into: behind the
  reception desk (its returns leave a 32 cm gap at each end) and the two corners of the Founders
  cabin behind the chairs (their backs are 30 cm from the wall). Everywhere else reachable
  before is reachable now.
- Doors are solid while shut: walking up to a cabin door slides (or swings) it open, the doorway
  is free once it is mostly open, and it shuts again behind you (`scene-source.tsx`). The sliding
  glass doors get a dark frame so they read as doors. The main entrance and the washroom stay
  shut.
- Movement keys are ignored while typing in a field, and released when the tab loses focus.

## The profile panel

`GET /api/office/employees/<id>` (founders/admins only, checked on the server and again by
row-level security) returns the profile, current projects and the last 60 days of reports.
Only submitted reports carry content: a draft shows as "Report not submitted (draft in
progress)", no report as "Report not submitted". The panel reloads every time it opens and has
a refresh button; there is no live push.

## Coordinate frame

Metres, **x = east, y = up, z = south**, origin at the north-west inner corner, the same as
`office-layout.json`. A glTF export from Blender with +Y up produces this frame (Blender X = x,
Blender Y = −z). Facing in the layout: 0 = north, 90 = west, 180 = south, −90 = east; a glTF
model faces +Z, so its yaw is facing + 180°.

## Not done yet

- Unbaked things (chairs, plants, monitors, glass, seated people) are lit by the room environment
  and ambient occlusion only, so they don't get Cycles shadows. (The founder is lit by the baked
  office around it, see above.)
- Rocketbox faces are a mix of ethnicities; Indian-looking avatars need other models.
- Seated avatars are static (no breathing or typing animation).
- Touch controls for phones.
- The founder's hands have no finger bones, and there are no turn-in-place, start or stop clips
  (see "The founder's character" for where to put them).
