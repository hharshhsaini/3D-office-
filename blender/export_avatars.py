"""
Seated avatars for the web app: every avatar in avatars/ posed at a desk (avatar_pose.py) and
exported in several outfit colours, plus a manifest the app picks from by gender.

    blender -b --python blender/export_avatars.py [-- --previews <dir>]

Writes officeverse/public/avatars/seated/<gender>-<nn>.glb and manifest.json (replacing what
was there). Each GLB is static
(the pose is baked, no skeleton), its origin is the middle of the chair on the floor and it faces
+Z, so the app only has to put it on a chair. The originals in avatars/ are never changed.
To add an avatar: put the rigged GLB or FBX under avatars/ and add it to AVATARS below.
"""

import json
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import avatar_pose as ap  # noqa: E402

SRC = os.path.join(ROOT, "avatars")
OUT = os.path.join(ROOT, "officeverse", "public", "avatars", "seated")
MAX_TEXTURE = 1024
# faces are what people look at: their colour map keeps 2048 px (body, hair and normal maps 1024)
MAX_FACE_TEXTURE = 2048

# Microsoft Rocketbox avatars (MIT licence, github.com/microsoft/Microsoft-Rocketbox), only
# everyday clothes as the client asked: shirts, t-shirts, sweaters, hoodies and casual jackets
# with trousers or jeans. No suits, blazers, dresses, skirts or party/religious wear. Sources live
# in avatars/rocketbox/<name>/ (Export/<name>.fbx + Textures/), which git ignores.
MEN = [2, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18, 20]
WOMEN = [1, 3, 4, 8, 13, 17]
AVATARS = [
    *({"file": f"rocketbox/Male_Adult_{n:02d}/Export/Male_Adult_{n:02d}.fbx", "gender": "male"} for n in MEN),
    *({"file": f"rocketbox/Female_Adult_{n:02d}/Export/Female_Adult_{n:02d}.fbx", "gender": "female"} for n in WOMEN),
]
# Each entry can also set "height" (metres; default: the model's own) and "outfits": a list of
# recolours. A recolour's "main" key recolours the suit/dress of a one-texture outfit (Avaturn)
# with an optional "shirt"; material names tint whole garments (Ready Player Me). Without
# "outfits" the avatar is exported once, as it is.


def arg(name):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else None


def build_avatar(spec):
    """Pose one avatar and return its static parts, placed on a chair at the origin."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    root, arm, imported = ap.import_avatar(os.path.join(SRC, spec["file"]))
    meshes = [o for o in imported if o.type == "MESH" and not any(s.material and s.material.name.startswith("glasses") for s in o.material_slots)]
    hips = ap.seat(root, arm, meshes, spec.get("height"))
    parts = ap.baked_parts(meshes, "")
    # hips over the middle of the seat, a little back from the centre (front is -Y)
    offset = Vector((0, 0.03, ap.SEAT_TOP + ap.HIP_ABOVE_SEAT)) - hips
    for mesh, _ in parts:
        mesh.transform(Matrix.Translation(offset))
    for ob in imported:
        bpy.data.objects.remove(ob, do_unlink=True)
    objects = []
    for mesh, mats in parts:
        ob = bpy.data.objects.new(mesh.name or "part", mesh)
        bpy.context.scene.collection.objects.link(ob)
        objects.append((ob, mats))
    for img in bpy.data.images:
        limit = MAX_FACE_TEXTURE if "head_color" in os.path.basename(img.filepath).lower() else MAX_TEXTURE
        if img.size[0] > limit:
            img.scale(limit, limit * img.size[1] // img.size[0])
    return objects


def dress(objects, outfit, tag):
    """Point each object's clothing materials at recoloured copies for this outfit."""
    for ob, mats in objects:
        for i, mat in enumerate(mats):
            if not mat:
                continue
            new = None
            if "main" in outfit and mat.name.startswith("outfit"):
                node = ap.base_color_image(mat)
                new = mat.copy()
                ap.base_color_image(new).image = ap.recolour_main(node.image, outfit["main"], f"{mat.name}_{tag}", outfit.get("shirt"))
            elif mat.name in outfit:
                new = mat.copy()
                node = ap.base_color_image(new)
                node.image = ap.tint(node.image, outfit[mat.name], f"{mat.name}_{tag}")
            ob.material_slots[i].material = new or mat


def preview(path):
    scene = bpy.context.scene
    cam = bpy.data.objects.new("PreviewCam", bpy.data.cameras.new("PreviewCam"))
    scene.collection.objects.link(cam)
    cam.location = (1.1, -1.9, 1.25)
    cam.rotation_euler = (Vector((0, 0, 0.75)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 40
    scene.camera = cam
    try:
        scene.render.engine = "BLENDER_WORKBENCH"
    except TypeError:
        pass
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "TEXTURE"
    scene.render.resolution_x, scene.render.resolution_y = 300, 380
    scene.render.film_transparent = True
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    # start clean so avatars taken off the list disappear from the app too
    for f in os.listdir(OUT):
        if f.endswith(".glb"):
            os.remove(os.path.join(OUT, f))
    previews = arg("--previews")
    manifest = {"seatTop": ap.SEAT_TOP, "male": [], "female": []}
    counters = {"male": 0, "female": 0}
    for spec in AVATARS:
        objects = build_avatar(spec)
        for n, outfit in enumerate(spec.get("outfits") or [{}]):
            counters[spec["gender"]] += 1
            name = f"{spec['gender']}-{counters[spec['gender']]:02d}"
            dress(objects, outfit, name)
            bpy.ops.object.select_all(action="DESELECT")
            for ob, _ in objects:
                ob.select_set(True)
            target = os.path.join(OUT, f"{name}.glb")
            bpy.ops.export_scene.gltf(
                filepath=target,
                export_format="GLB",
                use_selection=True,
                export_yup=True,
                export_apply=True,
                export_animations=False,
                export_cameras=False,
                export_lights=False,
                export_image_format="WEBP",
                export_image_quality=82,
            )
            manifest[spec["gender"]].append(f"/avatars/seated/{name}.glb")
            print(f"{name}: {os.path.basename(spec['file'])} outfit {n + 1} -> {os.path.getsize(target) / 1e6:.1f} MB")
            if previews:
                os.makedirs(previews, exist_ok=True)
                preview(os.path.join(previews, f"{name}.png"))
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print(f"manifest: {len(manifest['male'])} male, {len(manifest['female'])} female")


main()
