"""
Seat people from avatars/*.glb on the office chairs, posed as if working at the desk.

    In the GUI: run this file from the Text Editor (or through the MCP add-on), then save.
    Headless:  blender -b blender/office.blend --python blender/place_people.py [-- --save]

Everything goes into its own "People" collection, which is rebuilt on every run, so the script
can be re-run safely; build_office.py only rebuilds the "Office" collection and leaves people
alone. Office geometry is never changed. Chairs are found by the same seat ids the web app
uses (Admin -> Avatar registry), e.g. "ve-1-01" = Video Editors bench 1, seat 1.

Each person is the avatar posed once (avatar_pose.py: thighs on the seat, feet flat, hands on
the desk) and baked to static meshes, so the copies share geometry and only differ in suit and
shirt colour.
"""

import importlib
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import avatar_pose as ap  # noqa: E402

importlib.reload(ap)  # pick up edits when re-run inside the same Blender session
LAYOUT = os.path.join(HERE, "office-layout.json")
COLLECTION = "People"

AVATAR = os.path.join(ROOT, "avatars", "indian_man_in_suit.glb")
HEIGHT = 1.75  # metres; the Sketchfab export is about 3.2 m tall at scale 1
KEEP_GLASSES = False  # it ships with sunglasses, which look odd indoors

# seat id -> suit colour and shirt colour (sRGB 0-255; None keeps the original white shirt)
PEOPLE = [
    ("ve-1-01", (24, 32, 58), None),  # navy
    ("ve-1-02", (52, 53, 56), None),  # charcoal
    ("ve-1-03", (96, 99, 104), (205, 220, 240)),  # mid grey, light blue shirt
    ("ve-1-04", (78, 56, 38), None),  # brown
    ("ve-2-01", (150, 132, 102), None),  # beige
    ("ve-2-02", (14, 14, 16), None),  # black
    ("ve-2-03", (36, 52, 88), (215, 225, 240)),  # blue
    ("ve-2-04", (58, 64, 46), None),  # olive
]


# --------------------------------------------------------------------------- seats


def seats_from_layout():
    """Chair positions with the web app's seat ids (see officeverse/src/lib/office3d/layout.ts)."""
    with open(LAYOUT) as f:
        d = json.load(f)
    derived = d["derived"]
    benches = d.get("benches", [])
    rects = derived.get("benchRects", [])
    planter = derived.get("planterTables")
    areas = d.get("areas", [])

    def inside(r, x, z, m):
        return r["x0"] - m <= x <= r["x1"] + m and r["z0"] - m <= z <= r["z1"] + m

    counters, seats = {}, {}
    for c in derived["chairs"]:
        x, z = c["x"], c["z"]
        bench = next((r for r in rects if inside(r, x, z, 0.9)), None)
        if bench:
            key = bench["id"]
        elif planter and inside(planter, x, z, 0.9):
            key = "planter"
        else:
            area = next((a for a in areas if inside(a["rect"], x, z, 0)), None)
            key = area["id"] if area else "office"
        counters[key] = counters.get(key, 0) + 1
        seats[f"{key}-{counters[key]:02d}"] = c
    return seats


def chair_at(x, z):
    """The Chair_* object at a layout position (Blender X = x, Y = -z) and its seat height."""
    chairs = [o for o in bpy.data.objects if o.name.startswith("Chair_")]
    ob = min(chairs, key=lambda o: (o.location.x - x) ** 2 + (o.location.y + z) ** 2)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    mesh = ev.to_mesh()
    mw = ob.matrix_world
    tops = [p.z for p in (mw @ v.co for v in mesh.vertices) if math.hypot(p.x - x, p.y + z) < 0.18 and p.z < 0.7]
    ev.to_mesh_clear()
    return ob, (max(tops) if tops else 0.45)


def main():
    old = bpy.data.collections.get(COLLECTION)
    if old:
        for ob in list(old.all_objects):
            bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.collections.remove(old)
    people = bpy.data.collections.new(COLLECTION)
    bpy.context.scene.collection.children.link(people)

    seats = seats_from_layout()
    root, arm, imported = ap.import_avatar(AVATAR)
    _, seat_top = chair_at(*(seats[PEOPLE[0][0]][k] for k in ("x", "z")))
    meshes = [o for o in imported if o.type == "MESH" and (KEEP_GLASSES or not any(s.material and s.material.name.startswith("glasses") for s in o.material_slots))]
    hips = ap.seat(root, arm, meshes, HEIGHT, seat_top=seat_top)
    parts = ap.baked_parts(meshes, "Person_")
    outfit_mat = next(m for _, mats in parts for m in mats if m and m.name.startswith("outfit"))
    base_img = ap.base_color_image(outfit_mat).image

    for seat_id, suit, shirt in PEOPLE:
        c = seats[seat_id]
        chair, top = chair_at(c["x"], c["z"])
        anchor = bpy.data.objects.new(f"Person_{seat_id}", None)
        people.objects.link(anchor)
        # the avatar faces -Y like the chairs at rotation 0; hips over the seat, just behind centre
        rot = Matrix.Rotation(chair.rotation_euler.z, 4, "Z")
        back = rot @ Vector((0, 0.03, 0, 0))
        anchor.matrix_world = Matrix.Translation(Vector((c["x"], -c["z"], top + ap.HIP_ABOVE_SEAT)) + back.to_3d()) @ rot @ Matrix.Translation(-hips)

        mat = outfit_mat.copy()
        mat.name = f"Person_outfit_{seat_id}"
        node = next(n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image == base_img)
        node.image = ap.recolour_main(base_img, suit, f"Person_outfit_{seat_id}", shirt)
        for mesh, mats in parts:
            ob = bpy.data.objects.new(f"{anchor.name}_{mesh.name[7:]}", mesh)
            people.objects.link(ob)
            ob.parent = anchor
            for i, m in enumerate(mats):
                if i >= len(ob.material_slots):
                    break
                if m is outfit_mat:
                    ob.material_slots[i].link = "OBJECT"
                    ob.material_slots[i].material = mat
        print(f"seated {seat_id} on {chair.name} (seat {top:.2f} m)")

    # the posed template is no longer needed
    for ob in imported:
        if ob.name in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[ob.name], do_unlink=True)
    for block in (bpy.data.armatures, bpy.data.meshes):
        for b in list(block):
            if b.users == 0:
                block.remove(b)

    if "--save" in sys.argv:
        bpy.ops.wm.save_mainfile()


main()
