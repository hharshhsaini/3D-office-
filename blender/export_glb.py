"""
Export the office for the web app (Officeverse /office) as one GLB.

    blender -b blender/office.blend --python blender/export_glb.py -- <out.glb> [--lightmap [size]] [--samples N] [--cpu] [--draco]

office.blend stays the source of truth: this script only changes the copy loaded in memory and
never saves the .blend. What it does to that copy:

- Procedural materials (wood/tile floors, marble, oak veneer, stone, panelling) cannot be
  expressed in glTF, so their base colour is baked to a texture on a fresh UV map first.
- With --lightmap, Cycles bakes the scene's lighting (lamps, daylight, bounced light, shadows)
  into one lightmap atlas on a second UV map of every object with an opaque surface, written
  next to the GLB as office-lightmap.webp + office-lightmap.json (the web app applies it), plus a
  second atlas, office-lightmap-props.webp, for the furnishings (chairs, plants, monitors...).
  Glass, film and glowing materials stay live. Without it the web scene lights the office itself.
- Exports every visible render mesh. Leaves out the Col_* collider boxes (the web app reads
  the same rectangles from office-layout.json), cameras and lights.
- glTF +Y up, so the GLB uses the layout frame: x = east, y = up, z = south.
- With --draco the GLB's geometry is Draco-compressed, and an uncompressed <out>.raw.glb is
  written beside it for tools that read the geometry (the collision measurement).
"""

import json
import math
import os
import sys
import tempfile
import time

import bmesh
import bpy
import numpy as np

PROCEDURAL = {"TEX_NOISE", "TEX_VORONOI", "TEX_BRICK", "TEX_WAVE", "TEX_MAGIC", "TEX_GRADIENT", "VALTORGB", "MIX", "MATH"}
BAKE_UV = "BakeUV"


LIGHTMAP_UV = "Lightmap"


def options():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    opts = {"out": None, "lightmap": 0, "samples": 128, "cpu": False, "draco": False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--lightmap":
            nxt = argv[i + 1] if i + 1 < len(argv) else ""
            opts["lightmap"] = int(nxt) if nxt.isdigit() else 4096
            i += 1 if nxt.isdigit() else 0
        elif a == "--samples":
            opts["samples"] = int(argv[i + 1])
            i += 1
        elif a == "--cpu":
            opts["cpu"] = True
        elif a == "--draco":
            opts["draco"] = True
        elif not a.startswith("--"):
            opts["out"] = os.path.abspath(a)
        i += 1
    if not opts["out"]:
        here = os.path.dirname(os.path.abspath(__file__))
        opts["out"] = os.path.join(here, "..", "officeverse", "public", "office", "office.glb")
    return opts


def principled(mat):
    if not mat or not mat.node_tree:
        return None
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def base_color_is_procedural(mat):
    p = principled(mat)
    if not p:
        return False
    sock = p.inputs["Base Color"]
    return sock.is_linked and sock.links[0].from_node.type in PROCEDURAL


def uses_images(mat):
    return bool(mat and mat.node_tree and any(n.type == "TEX_IMAGE" for n in mat.node_tree.nodes))


def export_objects():
    # the "People" collection (blender/place_people.py) stays out: in the web app people come from
    # the avatar registry, linked to real employee accounts, so they can be clicked
    people = bpy.data.collections.get("People")
    skip = set(people.all_objects) if people else set()
    return [
        o
        for o in bpy.context.scene.objects
        if o.type == "MESH" and not o.name.startswith("Col_") and not o.hide_render and o.visible_get() and o not in skip
    ]


def select_only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0] if objs else None


def bake_base_colour(obj, tmpdir):
    mats = [s.material for s in obj.material_slots if s.material]
    if any(uses_images(m) for m in mats):
        print(f"  skip {obj.name}: also uses image textures")
        return False

    # each material gets its own copy so objects sharing a material bake into their own image
    for slot in obj.material_slots:
        if slot.material and slot.material.users > 1:
            slot.material = slot.material.copy()
    mats = [s.material for s in obj.material_slots if s.material]

    # Patterns such as the floor planks and tiles read the object's own UVs (laid out in metres).
    # Keep that map for the bake and point those patterns at it by name, else they would follow
    # the new 0..1 bake UVs and come out the size of the whole floor. It is removed after baking.
    layers = obj.data.uv_layers
    source_uv = next((uv.name for uv in layers if uv.active_render), None)
    for uv in list(layers):
        if uv.name != source_uv:
            layers.remove(uv)
    if source_uv:
        for mat in mats:
            tree = mat.node_tree
            for node in [n for n in tree.nodes if n.type == "TEX_COORD"]:
                for link in list(node.outputs["UV"].links):
                    uvmap = tree.nodes.new("ShaderNodeUVMap")
                    uvmap.uv_map = source_uv
                    tree.links.new(uvmap.outputs["UV"], link.to_socket)
    bake_uv = layers.new(name=BAKE_UV)
    layers.active = bake_uv
    bake_uv.active_render = True
    select_only([obj])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=0.01)
    bpy.ops.object.mode_set(mode="OBJECT")

    # big floors need the texels: a 15 cm plank should be ~30 px wide, not a smear
    longest = max(obj.dimensions)
    size = 4096 if longest > 12 else 2048 if longest > 6 else 1024
    image = bpy.data.images.new(f"bake_{obj.name}", width=size, height=size)

    # Cycles needs a target image in every material of the object; only the procedural
    # ones are rewired afterwards (plain and metallic materials keep their own values)
    procedural = {m.name for m in mats if base_color_is_procedural(m)}
    nodes = []
    for mat in mats:
        tree = mat.node_tree
        tex = tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        uvnode = tree.nodes.new("ShaderNodeUVMap")
        uvnode.uv_map = BAKE_UV
        tree.links.new(uvnode.outputs["UV"], tex.inputs["Vector"])
        tree.nodes.active = tex
        nodes.append((mat, tex))

    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, margin=4, use_clear=True)

    path = os.path.join(tmpdir, f"bake_{obj.name}.jpg")
    image.filepath_raw = path
    image.file_format = "JPEG"
    image.save()
    image.source = "FILE"
    image.reload()

    for mat, tex in nodes:
        p = principled(mat)
        if p and mat.name in procedural:
            mat.node_tree.links.new(tex.outputs["Color"], p.inputs["Base Color"])
        else:
            mat.node_tree.nodes.remove(tex)
    if source_uv and source_uv in layers:
        layers.remove(layers[source_uv])  # the glTF keeps only the bake UVs (plus the lightmap's)
    print(f"  baked {obj.name} ({size}px, {len(procedural)} of {len(mats)} material(s))")
    return True


def is_see_through(mat):
    p = principled(mat)
    if not p:
        return False
    alpha = p.inputs["Alpha"]
    return alpha.is_linked or alpha.default_value < 0.99 or p.inputs["Transmission Weight"].default_value > 0.5


def is_glowing(mat):
    if not mat or not mat.node_tree:
        return False
    for n in mat.node_tree.nodes:
        if n.type == "EMISSION":
            return True
        if n.type == "BSDF_PRINCIPLED" and n.inputs["Emission Strength"].default_value > 0 and any(n.inputs["Emission Color"].default_value[:3]):
            return True
    return False


def worth_lightmapping(o):
    """Big, smooth, opaque, still surfaces (walls, floors, ceilings, desks, cupboards) carry
    the baked light. Glass, windows, moving doors, glowing lamps and dense small things (chairs,
    plants, pendants: thousands of faces per m2) stay live, or they'd eat the atlas."""
    if o.name.startswith(("Glass_", "Window_", "Door_")):
        return False
    if o.material_slots and not any(s.material and not is_see_through(s.material) and not is_glowing(s.material) for s in o.material_slots):
        return False
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.transform(o.matrix_world)
    area = sum(f.calc_area() for f in bm.faces)
    faces = len(bm.faces)
    bm.free()
    return area > 0.05 and faces / area <= 250


def worth_prop_lightmap(o):
    """Everything else that stands still and has an opaque surface: chairs, plants, bean bags,
    monitors, pendants... They get their own atlas, so they don't crowd the walls and floors."""
    if worth_lightmapping(o) or o.name.startswith(("Glass_", "Window_", "Door_")):
        return False
    return any(s.material and not is_see_through(s.material) and not is_glowing(s.material) for s in o.material_slots)


def web_name(name):
    """The node name three.js's GLTFLoader gives an object (PropertyBinding.sanitizeNodeName)."""
    return "".join("_" if c.isspace() else c for c in name if c not in "[].:/")


def smooth_lightmap(px, used, sigma=1.5):
    """Light is smooth, sampling noise isn't: blur within the baked texels only (normalised
    convolution), so neighbouring islands don't bleed into each other."""
    size = int(math.sqrt(len(px)))
    img = px.reshape(size, size, 3) * used.reshape(size, size, 1)
    mask = used.reshape(size, size).astype(np.float32)
    r = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()

    def blur(a):
        for axis in (0, 1):
            a = sum(np.roll(a, i - r, axis=axis) * w for i, w in enumerate(k))
        return a

    num = blur(img)
    den = blur(mask)[..., None]
    out = np.where(den > 1e-4, num / np.maximum(den, 1e-4), 0)
    return np.where(used.reshape(size, size, 1), out, 0).reshape(-1, 3)


def bake_lightmap(lit, size, samples, use_gpu, out_dir, filename):
    """Bake diffuse lighting (direct + indirect, no surface colour) of these objects into one
    atlas, saved as `filename`. Returns the scale the web app multiplies the image by."""
    print(f"Lightmap {filename}: {len(lit)} objects, {size}px, {samples} samples, {'GPU' if use_gpu else 'CPU'}")

    for o in lit:
        if o.data.users > 1:  # linked duplicates need their own lightmap UVs
            o.data = o.data.copy()
        uvs = o.data.uv_layers
        if not len(uvs):
            uvs.new(name="UVMap")
        first = uvs[0]
        lm = uvs.get(LIGHTMAP_UV) or uvs.new(name=LIGHTMAP_UV)
        first.active_render = True  # materials keep reading their own UVs
        uvs.active = lm  # the bake writes through the lightmap UVs

    # one atlas for everything, islands sized by their area in the scene
    select_only(lit)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.002, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.002)
    bpy.ops.object.mode_set(mode="OBJECT")

    image = bpy.data.images.new(f"Bake_{filename}", size, size, float_buffer=True, alpha=False)
    added = []
    for mat in {s.material for o in lit for s in o.material_slots if s.material}:
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        mat.node_tree.nodes.active = tex
        added.append((mat, tex))

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    if use_gpu:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type != "CPU"
        scene.cycles.device = "GPU"
    else:
        scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.render.bake.margin = 8
    started = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=8, use_clear=True)
    print(f"  baked in {time.time() - started:.0f} s")

    for mat, tex in added:
        mat.node_tree.nodes.remove(tex)

    # light can exceed 1.0 near lamps: store it scaled into 0..1 (sRGB 8-bit), keep the scale
    px = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(-1, 4)[:, :3]
    used = px.max(axis=1) > 1e-5
    # the same blur in metres whatever the atlas size (1.5 px suited 2048)
    px = smooth_lightmap(px, used, sigma=1.5 * size / 2048)
    scale = float(np.percentile(px[used].max(axis=1), 99.5)) if used.any() else 1.0
    lin = np.clip(px / scale, 0, 1)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    out = bpy.data.images.new(f"Out_{filename}", size, size, alpha=False)
    rgba = np.concatenate([srgb, np.ones((srgb.shape[0], 1), dtype=np.float32)], axis=1)
    out.pixels.foreach_set(rgba.astype(np.float32).ravel())
    path = os.path.join(out_dir, filename)
    out.filepath_raw = path
    out.file_format = "WEBP"
    scene.render.image_settings.quality = 90
    out.save(quality=90)
    print(f"  wrote {path} ({os.path.getsize(path) / 1e6:.1f} MB), scale {scale:.3f}")
    return scale


def bake_lightmaps(objs, size, samples, use_gpu, out_dir):
    """Two atlases: the building (walls, floors, ceilings, desks, cupboards) and the things in it
    (chairs, plants, bean bags, monitors, pendants). office-lightmap.json lists them; objects
    not named in an atlas's list use the first one."""
    shell = [o for o in objs if worth_lightmapping(o)]
    props = [o for o in objs if worth_prop_lightmap(o)]
    atlases = [{"image": "office-lightmap.webp", "size": size, "scale": bake_lightmap(shell, size, samples, use_gpu, out_dir, "office-lightmap.webp")}]
    if props:
        scale = bake_lightmap(props, size, samples, use_gpu, out_dir, "office-lightmap-props.webp")
        atlases.append({"image": "office-lightmap-props.webp", "size": size, "scale": scale, "objects": sorted(web_name(o.name) for o in props)})
    print(f"Lightmaps: {len(shell)} building + {len(props)} furnishing objects of {len(objs)}")
    with open(os.path.join(out_dir, "office-lightmap.json"), "w") as f:
        # image/scale at the top level: the first atlas, for older copies of the web app
        json.dump({"image": atlases[0]["image"], "scale": atlases[0]["scale"], "uv": 1, "samples": samples, "atlases": atlases}, f, indent=2)
        f.write("\n")


def main():
    opts = options()
    target = opts["out"]
    os.makedirs(os.path.dirname(target), exist_ok=True)
    scene = bpy.context.scene
    objs = export_objects()

    with tempfile.TemporaryDirectory() as tmpdir:
        to_bake = [o for o in objs if any(base_color_is_procedural(s.material) for s in o.material_slots)]
        if to_bake:
            scene.render.engine = "CYCLES"
            scene.cycles.device = "CPU"
            scene.cycles.samples = 1
            print(f"Baking base colour of {len(to_bake)} object(s) with procedural materials")
            for obj in to_bake:
                bake_base_colour(obj, tmpdir)
            # pack before the temporary folder disappears
            for img in bpy.data.images:
                if img.name.startswith("bake_") and img.filepath_raw.startswith(tmpdir):
                    img.pack()
        if opts["lightmap"]:
            bake_lightmaps(objs, opts["lightmap"], opts["samples"], not opts["cpu"], os.path.dirname(target))
        if opts["draco"]:
            # the collision measurement reads plain accessors: an uncompressed copy beside it
            run_export(objs, target[: -len(".glb")] + ".raw.glb")
        run_export(objs, target, draco=opts["draco"])


def run_export(objs, target, draco=False):
    select_only(objs)
    bpy.ops.export_scene.gltf(
        filepath=target,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_lights=False,
        export_cameras=False,
        export_extras=False,
        export_animations=False,
        export_image_format="AUTO",
        export_texcoords=True,
        export_materials="EXPORT",
        # Draco shrinks the geometry several times over (the app decodes it from /draco/). The
        # lightmap UVs keep 14 bits, enough to land on the right texel of a 4096 px atlas.
        export_draco_mesh_compression_enable=draco,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=14,
        export_draco_color_quantization=10,
        export_draco_generic_quantization=12,
    )
    print(f"Exported {len(objs)} objects to {target} ({os.path.getsize(target) / 1e6:.1f} MB)")


main()
