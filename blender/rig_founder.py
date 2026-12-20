"""
Turn the founder's own model (avatars/founder.glb: one static, unrigged mesh, 1.3 M triangles,
65 MB) into the playable character for the web office (officeverse/public/avatars/founder.glb).

  Blender -b -P blender/rig_founder.py [-- --preview DIR] [--rigged FILE.blend]

What it does, keeping the model's own look (same mesh shape, same textures):
- scales it to 1.80 m, feet on the floor (z = 0), facing -Y (glTF +Z, as the game expects);
- decimates it to ~95 k triangles and halves the textures (WebP), so the browser can load it;
- adds a humanoid skeleton (Mixamo-style bone names, no prefix) fitted to this model's joints,
  skinned with automatic weights;
- gives it motion-captured Idle, Walk and Run clips from the Universal Animation Library
  (Quaternius, CC0), retargeted onto this skeleton with the feet kept on the floor
  (blender/founder_anim.py). The clips' ground speeds are measured after the retarget and
  written to the armature's glTF extras (walkSpeed / runSpeed, and where the feet pass each
  other: walkPasses / runPasses), so the game plays them at the speed the character moves.
--preview DIR also renders contact sheets of the clips to DIR.
--rigged FILE.blend reuses (or saves) the rigged model, for quicker runs while working on clips.

The joint positions below are measured on this model (slices of the mesh + overlay renders);
re-measure them if the model changes.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import founder_anim  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SOURCE = os.path.join(ROOT, "avatars", "founder.glb")
OUTPUT = os.path.join(ROOT, "officeverse", "public", "avatars", "founder.glb")
HEIGHT = 1.80
TRIANGLES = 95_000

# ---- skeleton (armature space after normalising: faces -Y, character's left = +X, feet at z = 0)
J = {
    "Hips": (0, 0.05, 0.82), "Spine": (0, 0.06, 0.93), "Spine1": (0, 0.07, 1.05), "Spine2": (0, 0.07, 1.17),
    "Neck": (0, 0.06, 1.38), "Head": (0, 0.06, 1.47), "HeadTop_End": (0, 0.05, 1.80),
    "LeftShoulder": (0.035, 0.06, 1.33), "LeftArm": (0.18, 0.06, 1.285), "LeftForeArm": (0.335, 0.07, 1.07),
    "LeftHand": (0.475, 0.03, 0.94), "LeftHand_End": (0.575, 0.0, 0.76),
    "LeftUpLeg": (0.10, 0.04, 0.77), "LeftLeg": (0.13, 0.05, 0.45), "LeftFoot": (0.165, 0.08, 0.11),
    "LeftToeBase": (0.18, -0.06, 0.03), "LeftToe_End": (0.185, -0.165, 0.03),
}
for _k in list(J):
    if _k.startswith("Left"):
        _x, _y, _z = J[_k]
        J["Right" + _k[4:]] = (-_x, _y, _z)
CHAIN = {"Hips": "Spine", "Spine": "Spine1", "Spine1": "Spine2", "Spine2": "Neck", "Neck": "Head", "Head": "HeadTop_End"}
PARENT = {"Spine": "Hips", "Spine1": "Spine", "Spine2": "Spine1", "Neck": "Spine2", "Head": "Neck"}
for _s in ("Left", "Right"):
    CHAIN.update({_s + "Shoulder": _s + "Arm", _s + "Arm": _s + "ForeArm", _s + "ForeArm": _s + "Hand", _s + "Hand": _s + "Hand_End",
                  _s + "UpLeg": _s + "Leg", _s + "Leg": _s + "Foot", _s + "Foot": _s + "ToeBase", _s + "ToeBase": _s + "Toe_End"})
    PARENT.update({_s + "Shoulder": "Spine2", _s + "Arm": _s + "Shoulder", _s + "ForeArm": _s + "Arm", _s + "Hand": _s + "ForeArm",
                   _s + "UpLeg": "Hips", _s + "Leg": _s + "UpLeg", _s + "Foot": _s + "Leg", _s + "ToeBase": _s + "Foot"})
BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"] + [
    s + b for s in ("Left", "Right") for b in ("Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase")
]

# ------------------------------------------------------------------ model

def load_model():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SOURCE)
    mesh = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    for o in list(bpy.context.scene.objects):
        if o is not mesh:
            bpy.data.objects.remove(o)
    mesh.name = mesh.data.name = "Founder"
    n = len(mesh.data.vertices)
    co = np.empty(n * 3, dtype=np.float32)
    mesh.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) @ np.array(mesh.matrix_world.to_3x3()).T + np.array(mesh.matrix_world.translation)
    lo, hi = co.min(0), co.max(0)
    scale = HEIGHT / (hi[2] - lo[2])
    feet = co[co[:, 2] < lo[2] + 0.045 * (hi[2] - lo[2])]
    centre = np.array([(lo[0] + hi[0]) / 2, (feet[:, 1].min() + feet[:, 1].max()) / 2, lo[2]])
    co = (co - centre) * scale
    mesh.matrix_world = Matrix.Identity(4)
    mesh.data.vertices.foreach_set("co", co.astype(np.float32).ravel())
    mesh.data.update()
    select(mesh)
    # the export splits vertices along UV seams: weld them so the decimation keeps the surface whole
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0002)
    bpy.ops.object.mode_set(mode="OBJECT")
    dec = mesh.modifiers.new("decimate", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = min(1.0, TRIANGLES / len(mesh.data.polygons))
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=dec.name)
    bpy.ops.object.shade_smooth()
    print(f"founder: scale {scale:.4f}, {len(mesh.data.vertices)} vertices, {len(mesh.data.polygons)} triangles")
    return mesh


def shrink_textures(mesh):
    for mat in mesh.data.materials:
        for node in mat.node_tree.nodes:
            if node.type != "TEX_IMAGE" or not node.image:
                continue
            img = node.image
            # colour and normal maps at 2048, the metal/roughness map at 1024
            to_normal = any(l.to_node.type == "NORMAL_MAP" for l in node.outputs[0].links)
            to_colour = any(l.to_socket.name == "Base Color" for l in node.outputs[0].links)
            size = 2048 if (to_normal or to_colour) else 1024
            if img.size[0] > size:
                img.scale(size, size)
            print("texture", img.name, tuple(img.size))


def select(*objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[-1]


def build_rig(mesh):
    data = bpy.data.armatures.new("FounderRig")
    arm = bpy.data.objects.new("FounderRig", data)
    bpy.context.scene.collection.objects.link(arm)
    select(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for name in BONES:
        b = data.edit_bones.new(name)
        b.head = J[name]
        b.tail = J[CHAIN[name]]
        along = (b.tail - b.head).normalized()
        # local Z points forward, so knees and elbows hinge about local X
        b.align_roll(Vector((0, -1, 0)) if abs(along.y) < 0.9 else Vector((0, 0, 1)))
        eb[name] = b
    for name, parent in PARENT.items():
        eb[name].parent = eb[parent]
        eb[name].use_connect = (Vector(J[name]) - eb[parent].tail).length < 1e-5
    bpy.ops.object.mode_set(mode="OBJECT")
    select(mesh, arm)
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    fix_weights(mesh)
    return arm


def fix_weights(mesh):
    """Give the few vertices bone heat missed the weights of their nearest weighted neighbour;
    at most 4 bones per vertex, normalised (what the browser's skinning uses)."""
    verts = mesh.data.vertices
    done = [v for v in verts if sum(g.weight for g in v.groups) > 1e-4]
    missing = [v for v in verts if sum(g.weight for g in v.groups) <= 1e-4]
    if missing:
        tree = KDTree(len(done))
        for i, v in enumerate(done):
            tree.insert(v.co, i)
        tree.balance()
        for v in missing:
            _, i, _ = tree.find(v.co)
            for g in done[i].groups:
                mesh.vertex_groups[g.group].add([v.index], g.weight, "REPLACE")
    select(mesh)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    print(f"weights: {len(missing)} unweighted vertices filled from neighbours")


# ------------------------------------------------------------------ posing

def update():
    bpy.context.view_layer.update()


def reset(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    update()


def make_clips(arm, mesh):
    """Idle, Walk and Run: motion capture from the animation library, retargeted (founder_anim.py)."""
    mod = next(m for m in mesh.modifiers if m.type == "ARMATURE")
    mod.show_viewport = False  # posing is much faster without re-skinning the mesh each step
    clips = founder_anim.make_clips(arm, mesh)
    mod.show_viewport = True
    return clips


# ------------------------------------------------------------------ output

def export(arm, mesh):
    arm.animation_data.action = None
    reset(arm)
    select(mesh, arm)
    os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUTPUT,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_extras=True,
        export_skins=True,
        export_all_influences=False,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_frame_step=1,
        export_image_format="WEBP",
        export_image_quality=88,
        export_materials="EXPORT",
    )
    print(f"wrote {OUTPUT} ({os.path.getsize(OUTPUT) / 1e6:.1f} MB)")


def preview(arm, mesh, clips, folder):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    sc.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in engines else "BLENDER_EEVEE_NEXT"
    sc.render.resolution_x, sc.render.resolution_y = 300, 420
    world = bpy.data.worlds.new("preview")
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.77, 0.8, 1)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sc.collection.objects.link(sun)
    sun.rotation_euler = (0.8, 0.2, 0.6)
    sun.data.energy = 3
    bpy.ops.mesh.primitive_plane_add(size=4)
    floor = bpy.context.object
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.0
    for action in clips:
        arm.animation_data.action = action
        end = int(action.frame_range[1])
        for view, d in (("side", (1, 0, 0)), ("front", (0.35, -1, 0.1))):
            dv = Vector(d).normalized()
            cam.location = Vector((0, 0.04, 0.92)) + dv * 4
            cam.rotation_euler = (-dv).to_track_quat("-Z", "Y").to_euler()
            for i in range(8):
                sc.frame_set(round(i * end / 8))
                sc.render.filepath = os.path.join(folder, f"{action.name}_{view}_{i}.png")
                bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(floor)
    arm.animation_data.action = None


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    rigged = argv[argv.index("--rigged") + 1] if "--rigged" in argv else None
    if rigged and os.path.exists(rigged):
        bpy.ops.wm.open_mainfile(filepath=rigged)
        mesh = bpy.data.objects["Founder"]
        arm = bpy.data.objects["FounderRig"]
    else:
        mesh = load_model()
        shrink_textures(mesh)
        arm = build_rig(mesh)
        if rigged:
            for img in bpy.data.images:
                img.pack()
            bpy.ops.wm.save_as_mainfile(filepath=rigged)
    clips = make_clips(arm, mesh)
    if "--preview" in argv:
        preview(arm, mesh, clips, argv[argv.index("--preview") + 1])
    export(arm, mesh)


main()
