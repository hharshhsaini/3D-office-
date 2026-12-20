The founder's 3D office loads these files:

  office.glb             exported from ../../../blender/office.blend by blender/export_glb.py
  office-layout.json     copy of ../../../blender/office-layout.json (colliders, seats, areas)
  office-collision.json  furniture boxes measured from office.glb by scripts/office-collision.mjs
                         (chairs, desks, tables, cupboards, plants: what the founder bumps into)
  office-lightmap.*      Cycles lighting, when exported with --lightmap

Regenerate them after changing the Blender scene:  npm run office:export
(only the collision file:  npm run office:collision)
Never edit them by hand; office.blend and src/config/office.ts are the source of truth.
See docs/3D_INTEGRATION.md.
