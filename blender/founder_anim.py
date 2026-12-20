"""
Motion-captured clips for the founder, retargeted from the Universal Animation Library
(Quaternius, CC0: avatars/animations/quaternius-ual/, see License.txt there) onto the founder's
own skeleton (blender/rig_founder.py). Used by rig_founder.py; not run on its own.

How the retarget works, bone by bone, in armature space (both rigs face -Y, left = +X, z up):
- every founder bone takes the library bone's world rotation, through a fixed offset worked out
  from the two rest poses. Bones whose rest poses mean the same thing (spine, neck, head,
  shoulders, feet, toes) map rest to rest. Limb bones whose rest poses differ (the library is
  in a T-pose, the founder in an A-pose; the founder stands with its feet apart) are first
  turned to point the way the library bone points at rest, so arms and legs end up pointing the
  same way the library's do, frame by frame;
- the hips move like the library's, scaled to the founder's leg length;
- the legs then go through two-bone IK so each ankle lands where the library's does, scaled the
  same way, measured from the founder's own hip joints and ankles: planted feet stay on the
  floor and stride length matches leg length, so the clip's ground speed can be measured and
  the game can play it at exactly the speed the character moves (no foot sliding);
- the library's v1 files carry 24 fps timing for animation made at 30 fps, so frames are kept
  one for one and the clips are exported at 30 fps (the speed the animator intended).
"""

import math
import os

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LIBRARY = os.path.join(ROOT, "avatars", "animations", "quaternius-ual", "UAL_Standard.glb")
FPS = 30

# library clip -> (name in the game, ground speed to warp the stride to, or None to keep it).
# The game finds Idle / Walk / Run by name. The library's jog sweeps a planted foot back at
# ~6 m/s (on this character), a sprinter's speed, so its stride is shortened to 4.4 m/s at the
# same cadence ("stride warping"): the same arm pump with shorter steps.
CLIPS = {"Idle_Loop": ("Idle", None), "Walk_Loop": ("Walk", None), "Jog_Fwd_Loop": ("Run", 4.4)}
# a foot point this close to the floor counts as touching it
CONTACT = 0.03

# founder bone -> (library bone, how the rest poses correspond)
MAP = {
    "Hips": ("DEF-hips", "rest"),
    "Spine": ("DEF-spine.001", "rest"),
    "Spine1": ("DEF-spine.002", "rest"),
    "Spine2": ("DEF-spine.003", "rest"),
    "Neck": ("DEF-neck", "rest"),
    "Head": ("DEF-head", "rest"),
}
for _side, _s in (("Left", "L"), ("Right", "R")):
    MAP.update({
        _side + "Shoulder": (f"DEF-shoulder.{_s}", "rest"),
        _side + "Arm": (f"DEF-upper_arm.{_s}", "aim"),
        _side + "ForeArm": (f"DEF-forearm.{_s}", "aim"),
        _side + "Hand": (f"DEF-hand.{_s}", "aim"),
        _side + "UpLeg": (f"DEF-thigh.{_s}", "aim"),
        _side + "Leg": (f"DEF-shin.{_s}", "aim"),
        _side + "Foot": (f"DEF-foot.{_s}", "rest"),
        _side + "ToeBase": (f"DEF-toe.{_s}", "rest"),
    })


def load_library():
    """Import the library: its armature and every clip, by name. The mannequin mesh is dropped."""
    before = set(bpy.data.objects)
    before_actions = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=LIBRARY)
    new = [o for o in bpy.data.objects if o not in before]
    rig = next(o for o in new if o.type == "ARMATURE")
    for o in new:
        if o is not rig:
            bpy.data.objects.remove(o)
    rig.name = "LibraryRig"
    if rig.animation_data:
        for track in rig.animation_data.nla_tracks:
            track.mute = True
    actions = {a.name: a for a in bpy.data.actions if a not in before_actions}
    return rig, actions


def remove_library(rig, actions):
    for a in actions.values():
        bpy.data.actions.remove(a)
    data = rig.data
    bpy.data.objects.remove(rig)
    bpy.data.armatures.remove(data)


def _rot(m):
    return m.to_3x3().normalized()


def _swing(frm, to):
    """Smallest rotation taking direction frm to direction to."""
    return frm.normalized().rotation_difference(to.normalized()).to_matrix()


class Retarget:
    def __init__(self, src, tgt, mesh):
        self.src = src
        self.tgt = tgt
        self.stride = 1.0
        sb = src.data.bones
        tb = tgt.data.bones
        self.order = [b.name for b in tgt.data.bones if b.name in MAP]  # parents before children
        self.offset = {}
        for t, (s, mode) in MAP.items():
            rs = _rot(sb[s].matrix_local)
            rt = _rot(tb[t].matrix_local)
            if mode == "aim":
                rt = _swing(rt.col[1], rs.col[1]) @ rt
            self.offset[t] = rs.transposed() @ rt
        # rest of the founder's bones relative to their parents
        self.rest = {t: tb[t].matrix_local.copy() for t in self.order}
        self.rest_rel = {
            t: (tb[t].parent.matrix_local.inverted() @ tb[t].matrix_local) if tb[t].parent else tb[t].matrix_local.copy()
            for t in self.order
        }
        # leg length ratio (hip joint height): the library's stride and hip motion scale by it
        self.scale = tb["LeftUpLeg"].head_local.z / sb["DEF-thigh.L"].head_local.z
        self.src_rest = {s: sb[s].head_local.copy() for s, _ in MAP.values()}
        self.tgt_rest = {t: tb[t].head_local.copy() for t in self.order}
        self.legs = {}
        for side, s in (("Left", "L"), ("Right", "R")):
            self.legs[side] = {
                "thigh": tb[side + "UpLeg"].length,
                "shin": tb[side + "Leg"].length,
            }
        # where the founder's shoes meet the floor at rest: heel, ball (under the toe joint) and
        # toe tip, measured on the model; they move with the foot and toe bones
        sole = sole_extent(mesh)
        self.sole = {}
        for side in ("Left", "Right"):
            foot, toe = tb[side + "Foot"], tb[side + "ToeBase"]
            self.sole[side] = [
                (side + "Foot", foot.matrix_local.inverted() @ Vector((foot.head_local.x, sole[1], 0.0))),
                (side + "Foot", foot.matrix_local.inverted() @ Vector((toe.head_local.x, toe.head_local.y, 0.0))),
                (side + "ToeBase", toe.matrix_local.inverted() @ Vector((toe.tail_local.x, sole[0], 0.0))),
            ]
        print(f"retarget: leg scale {self.scale:.3f}, sole y {sole[0]:+.3f}..{sole[1]:+.3f}")

    def lowest(self, m, side):
        """The lowest point of a shoe's sole for the pose m."""
        return min(((m[bone] @ p) for bone, p in self.sole[side]), key=lambda v: v.z)

    def ankle_target(self, side, src_ankle, stride=None):
        """Where the founder's ankle goes for the library's ankle position."""
        stride = self.stride if stride is None else stride
        # a shorter stride lifts the feet less, as a slower runner does
        lift = math.sqrt(stride)
        s = "L" if side == "Left" else "R"
        k = self.scale
        hs = self.src_rest[f"DEF-thigh.{s}"]
        a_s = self.src_rest[f"DEF-foot.{s}"]
        ht = self.tgt_rest[side + "UpLeg"]
        a_t = self.tgt_rest[side + "Foot"]
        # across: under the founder's own hip joint, as the library's feet are under its hips
        # (the founder's model stands with its feet apart, which would make it walk astride);
        # along and up: from the founder's own ankle, so planted feet sit on the floor
        return Vector((
            ht.x + (src_ankle.x - hs.x) * k,
            a_t.y + (src_ankle.y - a_s.y) * k * stride,
            a_t.z + (src_ankle.z - a_s.z) * k * lift,
        ))

    def frame(self):
        """The founder's pose (armature-space matrices) for the library's current pose."""
        sp = self.src.pose.bones
        rot = {t: _rot(sp[s].matrix) @ self.offset[t] for t, (s, _) in MAP.items()}
        hips_src = sp["DEF-hips"].matrix.translation
        hips = self.tgt_rest["Hips"] + (hips_src - self.src_rest["DEF-hips"]) * self.scale
        feet = {side: sp[f"DEF-foot.{s}"].matrix.translation for side, s in (("Left", "L"), ("Right", "R"))}
        ankles = {side: self.ankle_target(side, feet[side]) for side in feet}

        def place(hips_pos):
            m = {}
            for t in self.order:
                parent = self.tgt.data.bones[t].parent
                head = hips_pos if parent is None else (m[parent.name] @ self.rest_rel[t]).translation
                m[t] = Matrix.LocRotScale(head, rot[t].to_quaternion(), None)
            return m

        m = place(hips)
        if self.stride != 1.0:
            # stride warping: with the feet brought in, raise the hips so the leg carrying the
            # weight is as straight as in the library's clip (or it crouches); the leg lower to
            # the floor is the one carrying it
            side = min(ankles, key=lambda k: ankles[k].z)
            hip = m[side + "UpLeg"].translation
            full = (self.ankle_target(side, feet[side], 1.0) - hip).length
            d = ankles[side] - hip
            flat = d.x * d.x + d.y * d.y
            if full * full > flat:
                raise_by = d.z + math.sqrt(full * full - flat)
                if raise_by > 0:
                    hips = hips + Vector((0, 0, raise_by))
                    m = place(hips)
        # a leg can't reach further than its length: lower the hips just enough
        drop = 0.0
        for side in ("Left", "Right"):
            leg = self.legs[side]
            reach = (leg["thigh"] + leg["shin"]) * 0.998
            d = ankles[side] - m[side + "UpLeg"].translation
            flat = d.x * d.x + d.y * d.y
            if d.length > reach and flat < reach * reach:
                drop = max(drop, -math.sqrt(reach * reach - flat) - d.z)
        if drop > 0:
            hips = hips - Vector((0, 0, drop))
            m = place(hips)
        for side in ("Left", "Right"):
            self.leg_ik(m, rot, side, ankles[side])
            # keep the shoe on the floor: never through it, and a sole that is nearly down is
            # eased onto it (the founder's feet are not shaped like the library's)
            z = self.lowest(m, side).z
            fix = ground(z) - z
            if abs(fix) > 1e-5:
                self.leg_ik(m, rot, side, ankles[side] + Vector((0, 0, fix)))
        return m

    def leg_ik(self, m, rot, side, ankle):
        up, low, foot, toe = side + "UpLeg", side + "Leg", side + "Foot", side + "ToeBase"
        a = self.legs[side]["thigh"]
        b = self.legs[side]["shin"]
        hip = m[up].translation
        knee_fk = hip + rot[up].col[1] * a
        to_t = ankle - hip
        d = min(to_t.length, (a + b) * 0.9995)
        u = to_t.normalized()
        x = (a * a - b * b + d * d) / (2 * d)
        h = math.sqrt(max(a * a - x * x, 0.0))
        pole = knee_fk - hip
        pole = pole - u * pole.dot(u)
        if pole.length < 1e-6:
            pole = Vector((0, -1, 0))  # straight leg: bend the knee forward
        pole.normalize()
        knee = hip + u * x + pole * h
        r_up = _swing(rot[up].col[1], knee - hip) @ rot[up]
        end = hip + u * d
        r_low = _swing(rot[low].col[1], end - knee) @ rot[low]
        m[up] = Matrix.LocRotScale(hip, r_up.to_quaternion(), None)
        m[low] = Matrix.LocRotScale(knee, r_low.to_quaternion(), None)
        m[foot] = Matrix.LocRotScale(end, rot[foot].to_quaternion(), None)
        m[toe] = Matrix.LocRotScale((m[foot] @ self.rest_rel[toe]).translation, rot[toe].to_quaternion(), None)

    def bake(self, action_src, name, shift=0):
        """Sample the library clip frame by frame and key the founder's bones into a new action.
        A looping clip can start `shift` frames later (wrapping round), to line its steps up
        with another clip's."""
        src, tgt = self.src, self.tgt
        src.animation_data_create()
        src.animation_data.action = action_src
        start, end = (int(round(v)) for v in action_src.frame_range)
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        tgt.animation_data_create()
        tgt.animation_data.action = action
        pbs = tgt.pose.bones
        for pb in pbs:
            pb.rotation_mode = "QUATERNION"
        previous = {}
        track = {"Left": [], "Right": []}
        sc = bpy.context.scene
        frames = end - start
        for f in range(start, end + 1):
            sc.frame_set(start + (f - start + shift) % frames if shift else f)
            m = self.frame()
            for t in self.order:
                parent = self.tgt.data.bones[t].parent
                local = (self.rest[t].inverted() @ m[t]) if parent is None else (self.rest_rel[t].inverted() @ m[parent.name].inverted() @ m[t])
                q = local.to_quaternion()
                if t in previous and previous[t].dot(q) < 0:
                    q.negate()  # one hemisphere, so interpolation never spins the long way
                previous[t] = q
                pb = pbs[t]
                pb.rotation_quaternion = q
                pb.keyframe_insert("rotation_quaternion", frame=f - start, group=t)
                if parent is None:
                    pb.location = local.translation
                    pb.keyframe_insert("location", frame=f - start, group=t)
            for side in track:
                track[side].append(self.lowest(m, side))
        print(f"clip {name} (from {action_src.name}): {frames} frames, {frames / FPS:.3f} s at {FPS} fps")
        return action, track


def ground(z):
    """Height of a sole point after easing it onto the floor: 0 at or below the floor, z from
    CONTACT up, and a smooth curve between (so a foot settles rather than snaps)."""
    if z >= CONTACT:
        return z
    t = max(z, 0.0) / CONTACT
    return CONTACT * t * t * (2 - t)


def sole_extent(mesh):
    """Back and front (y) of the founder's left shoe sole at rest."""
    pts = [v.co for v in mesh.data.vertices if v.co.z < 0.04 and v.co.x > 0.05]
    return min(p.y for p in pts), max(p.y for p in pts)


def measure(track, frames):
    """Ground speed of a clip (how fast a shoe on the floor moves back, m/s at FPS) and the
    cycle phases where the feet pass each other (the swinging foot beside the standing one).
    track: the lowest sole point of each foot, frame by frame."""
    speeds = []
    for side in ("Left", "Right"):
        pts = track[side]
        for i in range(frames):
            a, b = pts[i], pts[i + 1]
            if a.z < 0.004 and b.z < 0.004:
                speeds.append((b.y - a.y) * FPS)
    speed = sorted(speeds)[len(speeds) // 2] if speeds else 0.0
    passes = []
    l, r = track["Left"], track["Right"]
    for i in range(frames):
        d0 = l[i].y - r[i].y
        d1 = l[i + 1].y - r[i + 1].y
        if d0 == 0 or d0 * d1 < 0:
            t = 0 if d0 == d1 else d0 / (d0 - d1)
            # which foot is in the air: 0 = left, 1 = right
            swing = 0 if l[i].z > r[i].z else 1
            passes.append((round((i + t) / frames, 3), swing))
    lowest = min(min(p.z for p in track[side]) for side in track)
    return speed, passes, lowest


def make_clips(tgt, mesh):
    """Bake Idle, Walk and Run onto the founder's rig; their speeds go to the rig's glTF extras."""
    src, actions = load_library()
    rt = Retarget(src, tgt, mesh)
    bpy.context.scene.render.fps = FPS
    baked = []
    walk_passes = None
    for lib_name, (name, warp_to) in CLIPS.items():
        rt.stride = 1.0
        action, track = rt.bake(actions[lib_name], name)
        frames = int(round(action.frame_range[1]))
        speed, passes, lowest = measure(track, frames)
        if warp_to or (walk_passes and passes):
            # shorten the stride, and start the loop where its steps line up with the walk's
            # (the same foot passing the other at the same point of the cycle), so the game can
            # blend them on one shared step phase
            if warp_to and speed > 0:
                rt.stride = warp_to / speed
            shift = 0
            if walk_passes and passes:
                mine = next(p for p, foot in passes if foot == walk_passes[0][1])
                shift = round((mine - walk_passes[0][0]) * frames) % frames
            bpy.data.actions.remove(action)
            action, track = rt.bake(actions[lib_name], name, shift)
            speed, passes, lowest = measure(track, frames)
        print(f"  {name}: ground speed {speed:.3f} m/s (stride x{rt.stride:.2f}), feet pass at {passes}, lowest sole point {lowest:+.3f} m")
        if name == "Walk":
            walk_passes = passes
            tgt["walkSpeed"] = round(speed, 3)
            tgt["walkPasses"] = [p for p, _ in passes]
        elif name == "Run":
            tgt["runSpeed"] = round(speed, 3)
            tgt["runPasses"] = [p for p, _ in passes]
        baked.append(action)
    tgt.animation_data.action = None
    tgt["animationSource"] = "Universal Animation Library by Quaternius (CC0), retargeted"
    remove_library(src, actions)
    return baked
