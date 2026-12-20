"""
Shared by place_people.py (people in office.blend) and export_avatars.py (seated GLBs for the
web app): import a rigged avatar GLB, pose it seated at a desk, bake the pose and recolour its
clothes.

Works with Mixamo-style rigs (Avaturn / Ready Player Me exports) and 3ds Max Biped rigs
(Microsoft Rocketbox FBX); see Rig. Gotchas these handle:
- some Sketchfab exports are ~3.2 m tall at scale 1, so the root can be rescaled to a real height;
- their glTF bind pose can be lying down, so posing starts from the imported pose, never from
  identity, and the model's own one-frame clip is dropped so it can't override the pose;
- Avaturn forearms are split into twist bones, so the IK measures the forearm to the hand;
- the palm direction comes from the finger and thumb bones, not from a fixed bone axis.
The posed avatar faces -Y (glTF +Z), like the office chairs at rotation 0.
"""

import math
import os

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

SEAT_TOP = 0.405  # top of the office chairs' seat cushion (measured in office.blend)
DESK_HEIGHT = 0.75  # bench and cabin desks (office-layout.json "bench.height")
HIP_ABOVE_SEAT = 0.09  # hip joint above the cushion


def import_avatar(path):
    """Import a rigged GLB/glTF or FBX. Returns (root object, armature, imported objects)."""
    before = set(bpy.data.objects)
    if path.lower().endswith(".fbx"):
        # point each bone at its child, as the posing below assumes (3ds Max bones point along X)
        bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=True)
        relink_textures(path)
    else:
        bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    # the glTF importer adds a bone-display sphere; 3ds Max exports add a "Footsteps" helper
    extra = [o for o in new if (o.type == "MESH" and o.parent is None) or "Footsteps" in o.name]
    new = [o for o in new if o not in extra]
    for o in extra:
        bpy.data.objects.remove(o, do_unlink=True)
    arm = next(o for o in new if o.type == "ARMATURE")
    root = arm
    while root.parent:
        root = root.parent
    if arm.animation_data:
        arm.animation_data.action = None
    return root, arm, new


def relink_textures(fbx_path):
    """FBX files point at the textures where they were authored; use <avatar>/Textures/ instead
    and drop texture nodes whose files aren't there (e.g. normal and specular maps not fetched)."""
    tex_dir = os.path.join(os.path.dirname(os.path.dirname(fbx_path)), "Textures")
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        for node in list(mat.node_tree.nodes):
            if node.type != "TEX_IMAGE" or not node.image:
                continue
            local = os.path.join(tex_dir, os.path.basename(node.image.filepath.replace("\\", "/")))
            if os.path.exists(local):
                node.image.filepath = local
                node.image.reload()
            else:
                # a normal map node left without its image would only flatten the shading
                for link in list(node.outputs[0].links):
                    if link.to_node.type == "NORMAL_MAP":
                        mat.node_tree.nodes.remove(link.to_node)
                mat.node_tree.nodes.remove(node)


class Rig:
    """Finds bones by role in Mixamo-style rigs (Hips, LeftUpLeg, ...) and 3ds Max Biped rigs
    (Bip01 Pelvis, Bip01 L Thigh, ...)."""

    MIXAMO = {
        "hips": "Hips", "spine": "Spine_", "head": "Head_",
        "thigh": "{S}UpLeg", "shin": "{S}Leg", "foot": "{S}Foot",
        "upper_arm": "{S}Arm_", "forearm": "{S}ForeArm_", "hand": "{S}Hand_",
        "middle": "{S}HandMiddle1", "thumb": "{S}HandThumb1",
    }
    BIPED = {
        "hips": "Bip01 Pelvis", "spine": "Bip01 Spine", "head": "Bip01 Head",
        "thigh": "Bip01 {s} Thigh", "shin": "Bip01 {s} Calf", "foot": "Bip01 {s} Foot",
        "upper_arm": "Bip01 {s} UpperArm", "forearm": "Bip01 {s} Forearm", "hand": "Bip01 {s} Hand",
        "middle": "Bip01 {s} Finger2", "thumb": "Bip01 {s} Finger0",
    }

    def __init__(self, arm):
        self.arm = arm
        self.names = self.BIPED if any(b.name.startswith("Bip01") for b in arm.pose.bones) else self.MIXAMO

    def __call__(self, role, side=None):
        pattern = self.names[role].format(S=side or "", s=(side or " ")[0])
        bones = self.arm.pose.bones
        exact = bones.get(pattern)
        return exact or next(pb for pb in bones if pb.name.startswith(pattern))


def world_head(arm, pb):
    return arm.matrix_world @ pb.head


def point(arm, pb, world_dir):
    """Aim a pose bone along a world direction with the smallest turn from where it points now
    (so it keeps its roll)."""
    to_arm = arm.matrix_world.to_3x3().inverted()
    d = (to_arm @ Vector(world_dir)).normalized()
    cur = pb.matrix.to_3x3().normalized()
    rot = cur.col[1].normalized().rotation_difference(d).to_matrix() @ cur
    m = rot.to_4x4()
    m.translation = pb.matrix.translation
    pb.matrix = m
    bpy.context.view_layer.update()


def reach(arm, upper, lower, end, target, pole):
    """Two-bone IK: put the head of `end` (the hand) on `target`, bending toward `pole` (world)."""
    s = world_head(arm, upper)
    a = (world_head(arm, lower) - s).length
    b = (world_head(arm, end) - world_head(arm, lower)).length
    to_t = Vector(target) - s
    d = min(to_t.length, (a + b) * 0.999)
    u = to_t.normalized()
    x = (a * a - b * b + d * d) / (2 * d)
    h = math.sqrt(max(a * a - x * x, 0.0))
    v = Vector(pole) - u * Vector(pole).dot(u)
    v.normalize()
    elbow = s + u * x + v * h
    point(arm, upper, elbow - s)
    point(arm, lower, (s + u * d) - elbow)


def twist(arm, pb, angle):
    """Turn a pose bone about its own length."""
    axis = pb.matrix.to_3x3().col[1].normalized()
    m = Quaternion(axis, angle).to_matrix().to_4x4() @ pb.matrix
    m.translation = pb.matrix.translation
    pb.matrix = m
    bpy.context.view_layer.update()


def palm_normal(rig, side):
    """World direction the palm faces: left hand fingers x thumb, right hand thumb x fingers."""
    arm = rig.arm
    h = world_head(arm, rig("hand", side))
    f = (world_head(arm, rig("middle", side)) - h).normalized()
    t = world_head(arm, rig("thumb", side)) - h
    t = (t - f * t.dot(f)).normalized()
    return (f.cross(t) if side == "Left" else t.cross(f)).normalized()


def mesh_bounds(meshes):
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for ob in meshes:
        ev = ob.evaluated_get(dg)
        m = ev.to_mesh()
        step = max(1, len(m.vertices) // 3000)
        pts += [ob.matrix_world @ m.vertices[i].co for i in range(0, len(m.vertices), step)]
        ev.to_mesh_clear()
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def face_minus_y(root, rig):
    """Turn the model so its feet point to -Y, the front every pose below assumes."""
    arm = rig.arm
    toes = sum(((world_head(arm, rig("foot", s)) + (arm.matrix_world @ rig("foot", s).tail)) / 2 for s in ("Left", "Right")), Vector())
    ankles = sum((world_head(arm, rig("foot", s)) for s in ("Left", "Right")), Vector())
    fwd = toes - ankles
    fwd.z = 0
    if fwd.length < 1e-6:
        return
    angle = math.atan2(fwd.x, -fwd.y)  # 0 when it already faces -Y
    root.matrix_world = Matrix.Rotation(-angle, 4, "Z") @ root.matrix_world
    bpy.context.view_layer.update()


def seat(root, arm, meshes, height=None, seat_top=SEAT_TOP, desk_height=DESK_HEIGHT):
    """Face -Y, scale to `height` (None keeps the model's own size), then pose: thighs on the
    seat, feet flat, hands on the desk, palms down. Returns the hip joint (world) as it is now;
    it belongs at seat_top + HIP_ABOVE_SEAT."""
    rig = Rig(arm)
    face_minus_y(root, rig)
    if height:
        lo, hi = mesh_bounds(meshes)
        root.scale = root.scale * (height / (hi.z - lo.z))
        bpy.context.view_layer.update()

    to_world = arm.matrix_world.to_3x3()
    ankle_h = world_head(arm, rig("foot", "Left")).z - mesh_bounds(meshes)[0].z
    # feet stay flat and the head keeps its standing angle: remember where they point now
    foot_dirs = {s: to_world @ (rig("foot", s).tail - rig("foot", s).head) for s in ("Left", "Right")}
    head_dir = to_world @ (rig("head").tail - rig("head").head)

    point(arm, rig("spine"), (0, -0.10, 1))
    # ... tipped a little forward, looking at the screen
    point(arm, rig("head"), Matrix.Rotation(0.12, 3, "X") @ head_dir)
    hips = world_head(arm, rig("hips"))
    floor = hips.z - (seat_top + HIP_ABOVE_SEAT)  # where the floor will be once seated
    for side, sx in (("Left", 1), ("Right", -1)):
        thigh, shin, foot = rig("thigh", side), rig("shin", side), rig("foot", side)
        point(arm, thigh, (0.12 * sx, -1, -0.06))
        knee = world_head(arm, shin)
        length = (world_head(arm, foot) - knee).length
        c = max(-1.0, min(1.0, (knee.z - (floor + ankle_h)) / length))
        point(arm, shin, (0.02 * sx, -math.sqrt(1 - c * c), -c))
        point(arm, foot, foot_dirs[side])

    lift = seat_top + HIP_ABOVE_SEAT - hips.z  # how far the body moves when it is placed
    down = Vector((0, 0, -1))
    for side, sx in (("Left", 1), ("Right", -1)):
        upper, fore, hand = rig("upper_arm", side), rig("forearm", side), rig("hand", side)
        shoulder = world_head(arm, upper)
        target = Vector((hips.x + 0.15 * sx, shoulder.y - 0.34, desk_height + 0.04 - lift))
        reach(arm, upper, fore, hand, target, (0.5 * sx, 0.8, -0.6))
        point(arm, hand, (0.1 * -sx, -1, -0.1))
        # roll the forearm (the hand turns with it) until the palm faces the desk
        axis = (arm.matrix_world.to_3x3() @ fore.matrix.to_3x3().col[1]).normalized()
        n = palm_normal(rig, side)
        n_p = (n - axis * n.dot(axis)).normalized()
        w_p = (down - axis * down.dot(axis)).normalized()
        twist(arm, fore, math.atan2(axis.dot(n_p.cross(w_p)), n_p.dot(w_p)))
        point(arm, hand, (0.1 * -sx, -1, -0.1))
    return hips


def baked_parts(meshes, name_prefix):
    """Static copies of the posed meshes in world space, with their materials."""
    dg = bpy.context.evaluated_depsgraph_get()
    parts = []
    for ob in meshes:
        ev = ob.evaluated_get(dg)
        mesh = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
        mesh.transform(ob.matrix_world)
        mesh.name = f"{name_prefix}{ob.data.name}"
        parts.append((mesh, [s.material for s in ob.material_slots]))
    return parts


def base_color_image(mat):
    p = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    sock = p.inputs["Base Color"] if p else None
    node = sock.links[0].from_node if sock and sock.is_linked else None
    return node if node and node.type == "TEX_IMAGE" else None


def _pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(-1, 4)


def _new_image(name, size, px):
    img = bpy.data.images.new(name, size[0], size[1], alpha=True)
    img.pixels.foreach_set(np.ascontiguousarray(px, dtype=np.float32).ravel())
    img.pack()
    return img


def _lum(px):
    return px[:, 0] * 0.2126 + px[:, 1] * 0.7152 + px[:, 2] * 0.0722


def recolour_main(img, rgb, name, shirt=None):
    """Outfits in one texture (Avaturn): recolour the most common dark shade, i.e. the suit or
    dress fabric, keeping its shading; optionally tint near-white areas (the shirt)."""
    px = _pixels(img)
    lum = _lum(px)
    dark = lum[lum < 0.6]
    hist, edges = np.histogram(dark, bins=60, range=(0, 0.6))
    mode = (edges[hist.argmax()] + edges[hist.argmax() + 1]) / 2
    band = (lum > mode * 0.7) & (lum < mode * 1.35 + 0.01)
    out = px.copy()
    k = (lum[band] / max(mode, 1e-3))[:, None]
    out[band, :3] = np.clip(np.array(rgb, dtype=np.float32) / 255 * k, 0, 1)
    if shirt:
        light = lum >= 0.75
        out[light, :3] = np.clip(np.array(shirt, dtype=np.float32) / 255 * (lum[light] / 0.94)[:, None], 0, 1)
    return _new_image(name, img.size, out)


def tint(img, rgb, name):
    """A texture that is all one garment (Ready Player Me tops/bottoms): new colour, same shading."""
    px = _pixels(img)
    lum = _lum(px)
    ref = float(np.median(lum[px[:, 3] > 0.5])) if (px[:, 3] > 0.5).any() else float(np.median(lum))
    out = px.copy()
    out[:, :3] = np.clip(np.array(rgb, dtype=np.float32) / 255 * (lum / max(ref, 1e-3))[:, None], 0, 1)
    return _new_image(name, img.size, out)
