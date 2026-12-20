"""
Spacewire Tech office: builds the whole office in Blender from office-layout.json.

Run it inside Blender (Scripting > Run Script), through the MCP for Blender add-on
    python3 blender/send_to_blender.py blender/build_office.py
or headless (optionally saving the .blend and rendering preview cameras to blender/renders/):
    blender -b -P blender/build_office.py -- --save blender/office.blend --render dollhouse,entrance --samples 64

Plan coordinates (x = east, z = south, y = up, metres) map to Blender as
X = x, Y = -z, Z = y, so a glTF export with +Y up gives back exactly the web
app's coordinates. The geometry follows the web prototype (src/scene/*) piece
by piece. Everything lives in the "Office" collection, which is rebuilt from
scratch on every run; cameras for the preview renders are in "Cameras".
"""
import json
import math
import os
import re
import sys
import time
from contextlib import contextmanager
from types import SimpleNamespace

import bpy
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
LAYOUT = json.load(open(os.path.join(HERE, "office-layout.json")))
LOGO_SVG = os.path.normpath(os.path.join(HERE, "..", "public", "assets", "spacewire-s-mark.svg"))
RENDER_DIR = os.path.join(HERE, "renders")

SHELL = LAYOUT["shell"]
CH = SHELL["ceilingHeight"]
INT = SHELL["interiorWall"]
EXT = SHELL["exteriorWall"]
GRID = SHELL["grid"]
OFFICE_W = SHELL["office"]["width"]
OFFICE_L = SHELL["office"]["length"]
COLORS = LAYOUT["appearance"]["colors"]
DER = LAYOUT["derived"]
REC = LAYOUT["reception"]

SKIRTING = 0.08
PROFILE = 0.05  # black aluminium glazing profile
PROFILE_DEPTH = 0.07
GLASS_T = 0.012
CABIN_FILM = (0.12, 1.25)  # frosted botanical film band on the cabin glass (bottom, top)
CABIN_DOOR_H = 2.25
COLLECTION_NAMES = [
    "Shell", "Reception", "Cabins", "Workspace", "Planter", "Eating",
    "Washroom_Exterior", "Ceiling", "Lights", "Colliders", "Cameras",
]

M = None  # materials, created by make_materials()
COLLS = {}
PARTS = {}
ANCHORS = {}  # positions computed while building geometry, used for the lights


# ---------------------------------------------------------------------------
# Coordinates and local frames
# ---------------------------------------------------------------------------
def to_bl(p):
    """Plan (x, y, z) -> Blender (X, Y, Z)."""
    return Vector((p[0], -p[2], p[1]))


def facing_ry(facing_deg):
    """Plan yaw for a model whose front faces local +z (0 = north, 90 = west, -90 = east)."""
    return math.radians(facing_deg) + math.pi


_frames = [Matrix.Identity(4)]


@contextmanager
def frame(pos=(0.0, 0.0, 0.0), rx=0.0, ry=0.0, rz=0.0, scale=None, order="XYZ"):
    """Nested local plan frame: translate, rotate (three.js Euler order), scale."""
    rot = {"X": Matrix.Rotation(rx, 4, "X"), "Y": Matrix.Rotation(ry, 4, "Y"), "Z": Matrix.Rotation(rz, 4, "Z")}
    m = Matrix.Translation(Vector(pos))
    for axis in order:
        m = m @ rot[axis]
    if scale is not None:
        m = m @ Matrix.Diagonal(Vector((scale[0], scale[1], scale[2], 1.0)))
    _frames.append(_frames[-1] @ m)
    try:
        yield
    finally:
        _frames.pop()


@contextmanager
def seg_frame(a, b):
    """Frame of a plan segment: local +x from a to b, local +z on the right-hand side. Yields its length."""
    dx, dz = b[0] - a[0], b[1] - a[1]
    with frame((a[0], 0.0, a[1]), ry=math.atan2(-dz, dx)):
        yield math.hypot(dx, dz)


def world(p):
    """Local plan point -> Blender world point."""
    v = _frames[-1] @ Vector((p[0], p[1], p[2]))
    return Vector((v.x, -v.z, v.y))


# ---------------------------------------------------------------------------
# Geometry accumulator: one Part = one Blender object (several materials)
# ---------------------------------------------------------------------------
class Part:
    def __init__(self, name, coll, pivot=None):
        self.name, self.coll, self.pivot = name, coll, pivot
        self.verts, self.faces, self.uvs, self.mat_ids, self.smooth, self.mats = [], [], [], [], [], []

    def add_verts(self, pts):
        base = len(self.verts)
        self.verts.extend(pts)
        return base

    def poly(self, idx, uvs, mat, ref=None, smooth=False):
        """Add a face; with `ref`, the winding is fixed so the normal points away from that point."""
        idx, uvs = list(idx), list(uvs)
        if ref is not None:
            pts = [self.verts[i] for i in idx]
            n = Vector()
            for k in range(len(pts)):  # Newell normal
                a, b = pts[k], pts[(k + 1) % len(pts)]
                n.x += (a.y - b.y) * (a.z + b.z)
                n.y += (a.z - b.z) * (a.x + b.x)
                n.z += (a.x - b.x) * (a.y + b.y)
            c = sum(pts, Vector()) / len(pts)
            if n.dot(c - ref) < 0:
                idx.reverse()
                uvs.reverse()
        if mat not in self.mats:
            self.mats.append(mat)
        self.faces.append(idx)
        self.uvs.append(uvs)
        self.mat_ids.append(self.mats.index(mat))
        self.smooth.append(smooth)

    def mesh(self):
        piv = self.pivot or Vector()
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([v - piv for v in self.verts], [], self.faces)
        for m in self.mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.mat_ids)
        sharp = me.attributes.get("sharp_face") or me.attributes.new("sharp_face", "BOOLEAN", "FACE")
        sharp.data.foreach_set("value", [not s for s in self.smooth])
        uv = me.uv_layers.new(name="UVMap")
        uv.data.foreach_set("uv", [c for f in self.uvs for p in f for c in p])
        me.update()
        return me

    def build(self):
        if not self.faces:
            return None
        ob = bpy.data.objects.new(self.name, self.mesh())
        ob.location = self.pivot or Vector()
        COLLS[self.coll].objects.link(ob)
        return ob


def part(name, coll, pivot=None):
    if name not in PARTS:
        PARTS[name] = Part(name, coll, pivot)
    return PARTS[name]


def camel(s):
    return "".join(w.capitalize() for w in s.replace("_", "-").split("-"))


# ---------------------------------------------------------------------------
# Primitives (local plan coordinates, current frame)
# ---------------------------------------------------------------------------
def box(p, mat, mn, mx):
    """Axis-aligned box between two corners (like BoxFromTo in the web app); UVs in metres."""
    x0, y0, z0 = mn
    x1, y1, z1 = mx
    if x1 - x0 <= 1e-4 or y1 - y0 <= 1e-4 or z1 - z0 <= 1e-4:
        return
    ref = world(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    faces = (
        [[(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)] for x in (x0, x1)]
        + [[(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)] for y in (y0, y1)]
        + [[(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)] for z in (z0, z1)]
    )
    for k, q in enumerate(faces):
        axis = k // 2
        uv = [(c[2], c[1]) if axis == 0 else (c[0], c[2]) if axis == 1 else (c[0], c[1]) for c in q]
        base = p.add_verts([world(c) for c in q])
        p.poly(range(base, base + 4), uv, mat, ref)


def box_c(p, mat, center, size):
    box(p, mat, tuple(c - s / 2 for c, s in zip(center, size)), tuple(c + s / 2 for c, s in zip(center, size)))


def quad(p, mat, corners, normal, uv=None):
    """Single quad; `normal` is the plan-space direction it should face."""
    c = [sum(v[i] for v in corners) / 4 for i in range(3)]
    ref = world(tuple(c[i] - normal[i] for i in range(3)))
    base = p.add_verts([world(v) for v in corners])
    p.poly(range(base, base + 4), uv or [(v[0], -v[2]) for v in corners], mat, ref)


def rect_quad(p, mat, r, y, normal):
    quad(p, mat, [(r["x0"], y, r["z0"]), (r["x1"], y, r["z0"]), (r["x1"], y, r["z1"]), (r["x0"], y, r["z1"])], normal)


def cylinder(p, mat, center, height, r_top, r_bottom=None, seg=16, top=True, bottom=True, smooth=True):
    """Cylinder along local y centred at `center` (like THREE.CylinderGeometry)."""
    rb = r_top if r_bottom is None else r_bottom
    cx, cy, cz = center
    y0, y1 = cy - height / 2, cy + height / 2
    ref = world(center)
    ang = [2 * math.pi * i / seg for i in range(seg)]

    def ring(r, y):
        return [(cx + r * math.cos(a), y, cz + r * math.sin(a)) for a in ang]

    lo = p.add_verts([world(q) for q in ring(rb, y0)])
    hi = p.add_verts([world(q) for q in ring(r_top, y1)])
    circ = 2 * math.pi * max(r_top, rb)
    for i in range(seg):
        j = (i + 1) % seg
        u0, u1 = circ * i / seg, circ * (i + 1) / seg
        p.poly([lo + i, lo + j, hi + j, hi + i], [(u0, y0), (u1, y0), (u1, y1), (u0, y1)], mat, ref, smooth)
    for r, y, on in ((rb, y0, bottom), (r_top, y1, top)):
        if on and r > 0:
            pts = ring(r, y)
            base = p.add_verts([world(q) for q in pts])
            p.poly(range(base, base + seg), [(q[0], q[2]) for q in pts], mat, ref)


def sphere(p, mat, center, r, seg=24, rings=12):
    cx, cy, cz = center
    ref = world(center)
    top = p.add_verts([world((cx, cy + r, cz))])
    rows = []
    for k in range(1, rings):
        th = math.pi * k / rings
        rows.append(p.add_verts([
            world((cx + r * math.sin(th) * math.cos(2 * math.pi * i / seg), cy + r * math.cos(th),
                   cz + r * math.sin(th) * math.sin(2 * math.pi * i / seg)))
            for i in range(seg)
        ]))
    bot = p.add_verts([world((cx, cy - r, cz))])
    for i in range(seg):
        j = (i + 1) % seg
        u0, u1 = i / seg, (i + 1) / seg
        p.poly([top, rows[0] + i, rows[0] + j], [(u0, 1), (u0, 1 - 1 / rings), (u1, 1 - 1 / rings)], mat, ref, True)
        for k in range(len(rows) - 1):
            a, b = rows[k], rows[k + 1]
            v0, v1 = 1 - (k + 1) / rings, 1 - (k + 2) / rings
            p.poly([a + i, b + i, b + j, a + j], [(u0, v0), (u0, v1), (u1, v1), (u1, v0)], mat, ref, True)
        p.poly([bot, rows[-1] + j, rows[-1] + i], [(u1, 0), (u1, 1 / rings), (u0, 1 / rings)], mat, ref, True)


def torus(p, mat, center, R, r, seg=24, tube=6):
    """Torus lying flat (in the local x/z plane)."""
    cx, cy, cz = center
    rows = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        rows.append(p.add_verts([
            world((cx + (R + r * math.cos(b)) * math.cos(a), cy + r * math.sin(b), cz + (R + r * math.cos(b)) * math.sin(a)))
            for b in (2 * math.pi * k / tube for k in range(tube))
        ]))
    for i in range(seg):
        i2 = (i + 1) % seg
        am = 2 * math.pi * (i + 0.5) / seg
        ref = world((cx + R * math.cos(am), cy, cz + R * math.sin(am)))  # centre of the tube
        for k in range(tube):
            k2 = (k + 1) % tube
            uv = [(i / seg, k / tube), ((i + 1) / seg, k / tube), ((i + 1) / seg, (k + 1) / tube), (i / seg, (k + 1) / tube)]
            p.poly([rows[i] + k, rows[i2] + k, rows[i2] + k2, rows[i] + k2], uv, mat, ref, True)


def leaf(p, mat, ny=6):
    """Unit leaf of the web prototype: length 1 along +y, width ~1, arching towards +z (scaled by the frame)."""
    base = p.add_verts([world((0.0, 0.0, 0.0))])
    rows = []
    for j in range(1, ny):
        t = j / ny
        w = max(0.0, math.sin(math.pi * min(1.0, t * 1.05))) ** 0.75 * (1 - t * 0.25)
        rows.append(p.add_verts([world((x * w, t, 0.45 * t * t + abs(x * w) * 0.25)) for x in (-0.5, 0.0, 0.5)]))
    tip = p.add_verts([world((0.0, 1.0, 0.45))])
    a = rows[0]
    for k in range(2):
        p.poly([base, a + k, a + k + 1], [(0.5, 0), (k / 2, 1 / ny), ((k + 1) / 2, 1 / ny)], mat, None, True)
    for j in range(len(rows) - 1):
        a, b = rows[j], rows[j + 1]
        v0, v1 = (j + 1) / ny, (j + 2) / ny
        for k in range(2):
            p.poly([a + k, a + k + 1, b + k + 1, b + k], [(k / 2, v0), ((k + 1) / 2, v0), ((k + 1) / 2, v1), (k / 2, v1)], mat, None, True)
    a = rows[-1]
    for k in range(2):
        p.poly([a + k, a + k + 1, tip], [(k / 2, 1 - 1 / ny), ((k + 1) / 2, 1 - 1 / ny), (0.5, 1)], mat, None, True)


def rng(seed):
    """Park-Miller generator, same sequence as the web prototype."""
    s = [seed]

    def r():
        s[0] = (s[0] * 16807) % 2147483647
        return (s[0] - 1) / 2147483646

    return r


# ---------------------------------------------------------------------------
# Materials (colours from src/config/appearance.ts)
# ---------------------------------------------------------------------------
def srgb(hex_color, alpha=1.0):
    """'#rrggbb' -> linear RGBA."""
    h = hex_color.lstrip("#")

    def lin(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (lin(int(h[0:2], 16)), lin(int(h[2:4], 16)), lin(int(h[4:6], 16)), alpha)


def material(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0, alpha=1.0, double_sided=False):
    m = bpy.data.materials.get("SW_" + name) or bpy.data.materials.new("SW_" + name)
    if bpy.app.version < (5, 0, 0):
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (320, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    inp = bsdf.inputs
    inp["Base Color"].default_value = srgb(color)
    inp["Roughness"].default_value = rough
    inp["Metallic"].default_value = metal
    if emit:
        inp["Emission Color"].default_value = srgb(emit)
        inp["Emission Strength"].default_value = strength
    if alpha < 1.0:
        inp["Alpha"].default_value = alpha
        try:
            m.surface_render_method = "BLENDED"
        except AttributeError:
            m.blend_method = "BLEND"
    # single-sided unless needed (exported to glTF as doubleSided = false)
    m.use_backface_culling = not double_sided
    m.diffuse_color = srgb(color, alpha)
    m.roughness = rough
    m.metallic = metal
    return m


def add_brick(m, c1, c2, mortar, width, height, mortar_size, offset=0.5):
    """Tile / plank pattern in metres (UVs are in metres)."""
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    tc.location = (-600, 0)
    br = nt.nodes.new("ShaderNodeTexBrick")
    br.location = (-300, 0)
    br.offset = offset
    br.offset_frequency = 2
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Color1"].default_value = srgb(c1)
    br.inputs["Color2"].default_value = srgb(c2)
    br.inputs["Mortar"].default_value = srgb(mortar)
    br.inputs["Mortar Size"].default_value = mortar_size
    br.inputs["Brick Width"].default_value = width
    br.inputs["Row Height"].default_value = height
    nt.links.new(tc.outputs["UV"], br.inputs["Vector"])
    nt.links.new(br.outputs["Color"], bsdf.inputs["Base Color"])


def image_material(name, path, rough=0.5, repeat=None, use_alpha=False):
    """Material with a colour image (UV mapped); `repeat` = metres per image when the UVs are in metres;
    `use_alpha` takes the transparency from the image (double-sided, blended)."""
    m = material(name, "#ffffff", rough, alpha=0.999 if use_alpha else 1.0, double_sided=use_alpha)
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.location = (-350, 0)
    tex.image = bpy.data.images.load(path, check_existing=True)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if use_alpha:
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    if repeat:
        tc, mp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeMapping")
        tc.location, mp.location = (-750, 0), (-550, 0)
        rx, ry = repeat if isinstance(repeat, tuple) else (repeat, repeat)
        mp.inputs["Scale"].default_value = (1 / rx, 1 / ry, 1)
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
        nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
    return m


def add_normal_map(m, path, repeat=None, strength=1.0):
    """Add a tangent-space normal map (UV mapped, `repeat` metres per image) to a material."""
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(path, check_existing=True)
    tex.image.colorspace_settings.name = "Non-Color"
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = strength
    if repeat:
        tc, mp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeMapping")
        rx, ry = repeat if isinstance(repeat, tuple) else (repeat, repeat)
        mp.inputs["Scale"].default_value = (1 / rx, 1 / ry, 1)
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
        nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])


def marble_material(name, base, vein, rough=0.2, scale=1.0, width=0.03, fine=0.4, warp=0.6):
    """Polished marble (procedural, object space): crackle veins = edges of a domain-warped Voronoi, plus a
    finer, fainter second network (Nero Marquina / Calacatta look of the reception video)."""
    m = material(name, base, rough)
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tc, nz = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 0.9
    nz.inputs["Detail"].default_value = 5.0
    sub, mul, add = (nt.nodes.new("ShaderNodeVectorMath") for _ in range(3))
    sub.operation, mul.operation, add.operation = "SUBTRACT", "SCALE", "ADD"
    sub.inputs[1].default_value = (0.5, 0.5, 0.5)
    mul.inputs["Scale"].default_value = warp
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Color"], sub.inputs[0])
    nt.links.new(sub.outputs["Vector"], mul.inputs[0])
    nt.links.new(tc.outputs["Object"], add.inputs[0])
    nt.links.new(mul.outputs["Vector"], add.inputs[1])
    # vein width wanders along the vein (0 .. 1x); clamped so tiny warped cells never fill in as blobs
    wn, wm = nt.nodes.new("ShaderNodeTexNoise"), nt.nodes.new("ShaderNodeMath")
    wn.inputs["Scale"].default_value = 2.5
    wn.inputs["Detail"].default_value = 2.0
    wm.operation, wm.use_clamp = "MULTIPLY_ADD", True
    wm.inputs[1].default_value, wm.inputs[2].default_value = 2.4, -0.6
    nt.links.new(tc.outputs["Object"], wn.inputs["Vector"])
    nt.links.new(wn.outputs["Fac"], wm.inputs[0])
    facs = []
    for sc, wd, strength in ((scale, width, 1.0), (scale * 2.7, width * 0.5, fine)):
        vor, mr, ws = nt.nodes.new("ShaderNodeTexVoronoi"), nt.nodes.new("ShaderNodeMapRange"), nt.nodes.new("ShaderNodeMath")
        vor.feature = "DISTANCE_TO_EDGE"
        vor.inputs["Scale"].default_value = sc
        ws.operation, ws.use_clamp = "MULTIPLY", False
        ws.inputs[1].default_value = wd
        mr.interpolation_type = "SMOOTHSTEP"
        mr.inputs["From Min"].default_value = 0.0
        mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = strength, 0.0
        nt.links.new(wm.outputs["Value"], ws.inputs[0])
        nt.links.new(ws.outputs["Value"], mr.inputs["From Max"])
        nt.links.new(add.outputs["Vector"], vor.inputs["Vector"])
        nt.links.new(vor.outputs["Distance"], mr.inputs["Value"])
        facs.append(mr)
    mx, ramp = nt.nodes.new("ShaderNodeMath"), nt.nodes.new("ShaderNodeValToRGB")
    mx.operation = "MAXIMUM"
    nt.links.new(facs[0].outputs["Result"], mx.inputs[0])
    nt.links.new(facs[1].outputs["Result"], mx.inputs[1])
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = srgb(base), srgb(vein)
    nt.links.new(mx.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def oak_material(name, light, dark, axis="Z"):
    """Light wood veneer: soft grain (noise stretched along the Blender `axis`: Z = vertical on walls,
    X = east-west on the ceiling soffit)."""
    m = material(name, light, 0.5)
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tc, mp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeMapping")
    nz, ramp = nt.nodes.new("ShaderNodeTexNoise"), nt.nodes.new("ShaderNodeValToRGB")
    mp.inputs["Scale"].default_value = {"Z": (30.0, 30.0, 1.2), "X": (1.2, 30.0, 30.0)}[axis]
    nz.inputs["Scale"].default_value = 1.0
    nz.inputs["Detail"].default_value = 6.0
    ramp.color_ramp.elements[0].color = srgb(dark)
    ramp.color_ramp.elements[1].color = srgb(light)
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.3, 0.7
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    return m


BEAN_BAG_UV_REPEAT = (1 / 4, 1 / 3)  # the bean bag's UVs run 0..1 around and up: 4 x 3 leather tiles


def leather_material(name, colour_png):
    """Faux leather of the bean bags: colour map + normal map (grain and creases), see tools/make_studio_textures.py."""
    m = image_material(name, os.path.join(HERE, "textures", colour_png), 0.55, repeat=BEAN_BAG_UV_REPEAT)
    add_normal_map(m, os.path.join(HERE, "textures", "leather_normal.png"), repeat=BEAN_BAG_UV_REPEAT, strength=0.6)
    return m


def stone_material(name):
    """Speckled grey stone-texture wall finish (food area, client video)."""
    m = material(name, "#b9b6b0", 0.85)
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tc, nz, ramp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeTexNoise"), nt.nodes.new("ShaderNodeValToRGB")
    nz.inputs["Scale"].default_value = 60.0
    nz.inputs["Detail"].default_value = 8.0
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.42, 0.62
    ramp.color_ramp.elements[0].color = srgb("#6f6c67")
    ramp.color_ramp.elements[1].color = srgb("#d3d0ca")
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def make_materials():
    C = COLORS
    m = SimpleNamespace()
    m.floor_tile = material("FloorTile", C["floorTile"], 0.35)
    add_brick(m.floor_tile, C["floorTile"], "#d5d1ca", C["floorGrout"], 0.8, 0.8, 0.004, offset=0.0)
    m.floor_wood = material("FloorWood", C["woodFloorLight"], 0.55)
    add_brick(m.floor_wood, C["woodFloorLight"], C["woodFloorDark"], "#6b4526", 1.2, 0.15, 0.0015)
    m.wall = material("Wall", C["wall"], 0.92)
    m.wall_grey = material("WallGrey", C["wallLightGrey"], 0.9)
    m.logo_panel = material("LogoPanel", C["logoPanel"], 0.85)
    m.skirting = material("Skirting", C["skirting"], 0.6)
    m.ceiling = material("Ceiling", C["ceiling"], 0.95)
    m.ceiling_green = material("CeilingGreen", C["ceilingGreen"], 0.9)
    m.frame = material("BlackFrame", C["frame"], 0.38, 0.55)
    m.handle = material("Handle", "#c9c9c9", 0.22, 1.0)
    m.glass = material("Glass", "#0f1413", 0.03, alpha=0.12, double_sided=True)  # dark base: reflections only, no milky veil
    m.film = image_material("BotanicalFilm", os.path.join(HERE, "textures", "botanical_film.png"), 0.7, repeat=(2.4, 2.0), use_alpha=True)
    m.blinds = material("Blinds", C["blinds"], 0.8, double_sided=True)
    m.marble = material("Marble", C["marbleBase"], 0.18)
    m.wood = material("Wood", C["woodLight"], 0.55)
    m.wood_across = material("WoodAcross", C["woodLight"], 0.55)
    m.desk_inner = material("DeskInner", "#efece6", 0.6)
    m.red_panel = material("RedPanel", C["red"], 0.82)
    m.red_cushion = material("RedCushion", C["redCushion"], 0.7)
    m.logo_dark = material("LogoDark", C["logoDark"], 0.45, 0.2)
    m.logo_white = material("LogoWhite", C["logoWhite"], 0.35)
    m.pot = material("Pot", C["potCharcoal"], 0.55)
    m.soil = material("Soil", "#3a2c22", 1.0)
    m.leaves = [material(f"Leaf{i + 1}", c, 0.55, double_sided=True) for i, c in enumerate(("#2f6a2c", "#3a7a32", "#285c26", "#447f37"))]
    m.fruit = material("Fruit", "#e0a23a", 0.5)
    m.chair_fabric = material("ChairFabric", C["chairFabric"], 0.85)
    m.table_top = material("TableTop", C["tableTop"], 0.5)
    m.plastic = material("Plastic", "#1b1b1d", 0.4, 0.1)
    m.green_table = material("GreenTable", C["greenTable"], 0.28)
    m.white_laminate = material("WhiteLaminate", C["whiteLaminate"], 0.5)
    # office chair (colours sampled from the office video)
    m.chair_frame = material("ChairFrame", "#7f898b", 0.55)
    m.chair_mesh = material("ChairMesh", "#8f8b8d", 0.8, alpha=0.85, double_sided=True)
    m.chair_seat = material("ChairSeatFabric", "#454f55", 0.95)
    m.chair_pad = material("ChairArmPad", "#2f3a41", 0.6)
    m.chair_black = material("ChairBlack", "#161718", 0.5)
    m.chair_metal = material("ChairBaseMetal", "#8e9599", 0.35, 0.6)
    m.chrome = material("Chrome", "#d0d4d6", 0.12, 1.0)
    m.office_chair_frame = material("OfficeChairFrame", C["officeChairFrame"], 0.4, 0.6)
    m.monitor = material("Monitor", C["monitor"], 0.35, 0.2)
    m.screen = material("Screen", "#0b0f18", 0.2, emit="#1b2a44", strength=0.6)
    m.planter_rim = material("PlanterRim", C["planterRim"], 0.5)
    m.desk_screen = material("DeskDivider", C["deskScreen"], 0.45, alpha=0.9)
    m.divider_clip = material("DividerClip", "#e2d9bf", 0.5)
    # decor from the walkthrough video
    m.mural = image_material("Mural", os.path.join(HERE, "textures", "mural.png"), 0.85)
    m.shelf_wood = material("ShelfWood", "#6a3520", 0.45)
    m.vase_dark = material("VaseDark", "#1d1c1c", 0.35, 0.2)
    m.flowers = [material(f"Flower{i + 1}", c, 0.7) for i, c in enumerate(("#f2c4d6", "#f7f3ea", "#f1d36b", "#c9a2e0"))]
    m.whiteboard = material("Whiteboard", "#f7f7f5", 0.12)
    m.cupboard_door = material("CupboardDoor", "#f3f3f0", 0.35)
    # food area (client video)
    m.cement_tile = image_material("CementTile", os.path.join(HERE, "textures", "cement_tile.png"), 0.45, repeat=0.2)
    m.stone = stone_material("StoneWall")
    m.quartz = material("Quartz", "#f2f1ee", 0.22)
    m.cabinet_navy = material("CabinetNavy", "#1f2b3d", 0.5)
    m.appliance_black = material("ApplianceBlack", "#121314", 0.35, 0.2)
    m.steel = material("Steel", "#b9bcbe", 0.3, 1.0)
    m.led_red = material("LedRed", "#ff2a2a", 0.5, emit="#ff2a2a", strength=6)
    m.sink_bowl = material("SinkBowl", "#6f7375", 0.35, 0.8)
    m.microwave = material("Microwave", "#d9d9d6", 0.4)
    m.microwave_door = material("MicrowaveDoor", "#222426", 0.15)
    m.cup_red = material("CupRed", "#d8263a", 0.4)
    m.bottle_blue = material("BottleBlue", "#1a3fbf", 0.15)
    m.green_tile = material("GreenTile", "#86c2a3", 0.25)
    add_brick(m.green_tile, "#86c2a3", "#7cb898", "#eef2ee", 0.15, 0.075, 0.003)
    m.shelf_grey = material("ShelfGrey", "#a9aaa8", 0.6)
    m.jar = material("Jar", "#d9cdb4", 0.5)
    m.shade_green = material("ShadeGreen", "#9db8a5", 0.45, double_sided=True)
    m.leather = material("BlackLeather", "#151515", 0.55)
    m.vision_glass = material("VisionGlass", "#2a2e33", 0.1)
    # real reception (client video)
    m.marble_white = marble_material("MarbleWhite", "#f0efeb", "#7d7e80", 0.2, scale=0.7, width=0.026, fine=0.25, warp=0.7)
    m.marble_black = marble_material("MarbleBlack", "#121315", "#e2e2de", 0.2, scale=1.8, width=0.036, fine=0.6, warp=0.6)
    m.oak = oak_material("OakVeneer", "#e3c9a0", "#d2b187")
    m.oak_ceiling = oak_material("OakVeneerCeiling", "#e3c9a0", "#d2b187", axis="X")
    m.oak_light = oak_material("OakVeneerLogo", "#ead5b1", "#dbc098")
    m.seam = material("VeneerSeam", "#7a6249", 0.7)
    m.granite_black = material("GraniteBlack", "#19191a", 0.25)
    m.moss_pole = material("MossPole", "#5c4a33", 0.95)
    m.pothos = [material(f"Pothos{i + 1}", c, 0.4, double_sided=True) for i, c in enumerate(("#3d7a2c", "#4f8c33", "#62983a", "#335f25"))]
    m.cctv = material("CctvDome", "#2a2c2f", 0.15, 0.3)
    m.wall_paint = material("ReceptionWallGrey", REC.get("wallPaint", COLORS["wall"]), 0.9)
    m.floor_tile_grey = material("FloorTileGrey", REC.get("floorTile", COLORS["floorTile"]), 0.35)
    add_brick(m.floor_tile_grey, REC.get("floorTile", COLORS["floorTile"]), "#a3a29d", "#8d8c88", 0.8, 0.8, 0.003, offset=0.0)
    m.film_plain = material("FrostedBand", "#f1f1ee", 0.6, alpha=0.75, double_sided=True)
    m.logo_pink = material("LogoPink", "#d4588a", 0.5)
    m.card_blue = material("CardReaderBlue", "#1e3fd0", 0.3, emit="#2a4dff", strength=1.5)
    m.pot_pink = material("PotPink", "#e8a7b4", 0.5)
    m.pots_reception = [material(f"PotReception{i + 1}", c, 0.45) for i, c in enumerate(REC.get("plantPots", []))]
    # actors studio (client video)
    m.foam = image_material("AcousticFoam", os.path.join(HERE, "textures", "foam_color.png"), 0.95, repeat=0.5)
    add_normal_map(m.foam, os.path.join(HERE, "textures", "foam_normal.png"), repeat=0.5)
    m.osb = image_material("OSB", os.path.join(HERE, "textures", "osb.png"), 0.6, repeat=1.2)
    m.fabric = image_material("AcousticFabric", os.path.join(HERE, "textures", "fabric.png"), 0.95, repeat=0.2)
    m.carpet = image_material("Carpet", os.path.join(HERE, "textures", "carpet.png"), 1.0, repeat=0.5)
    m.laptop = material("Laptop", "#6a6d71", 0.35, 0.6)
    m.film_door = material("FrostedFilmDoor", "#d3d9d7", 0.5, alpha=0.45, double_sided=True)
    m.team_paint = {rid: material(f"Paint_{camel(rid)}", r["paint"], 0.9) for rid, r in LAYOUT.get("teamRooms", {}).items() if r.get("paint")}
    m.tv_screen = material("TvScreen", "#08090b", 0.08)
    m.photo = [material("Photo1", "#7b6a5c", 0.6), material("Photo2", "#5e6f7c", 0.6)]
    m.leather_brown = leather_material("LeatherBrown", "leather_brown.png")
    m.dark_wood = material("DarkWood", "#3a2a23", 0.6)
    m.helmet_red = material("HelmetRed", "#c41f2c", 0.25, 0.1)
    m.marker = material("Marker", "#23324f", 0.6)
    m.sticky = material("StickyNote", "#e8e04a", 0.8)
    m.bottle_blue = material("BottleBlue", "#1f3f9c", 0.3)
    m.laptop_screen = material("LaptopScreen", "#0d0f12", 0.15)
    m.sofa_fabric = material("SofaFabric", "#aaa59c", 0.95)
    m.leather_bag = leather_material("BeanBagLeather", "leather_black.png")
    m.diffuser = material("SoftboxDiffuser", "#f7f7f5", 0.8, emit="#ffffff", strength=0.4)
    m.panelling = material("WhitePanelling", "#eeece6", 0.6)
    add_brick(m.panelling, "#eeece6", "#ebe9e2", "#c9c4bb", 20.0, 0.1, 0.004, offset=0.0)
    m.cabin_stripe = material("CabinStripe", LAYOUT["smallCabin"]["stripe"]["color"], 0.5)
    m.bag = material("BackpackFabric", "#161719", 0.9)
    m.bag_tag = material("BackpackTag", "#c0141f", 0.6)
    m.bag_logo = material("BackpackLogo", "#e9e6e1", 0.6)
    m.grommet = material("Grommet", "#eeefea", 0.4)
    m.grommet_cap = material("GrommetCap", "#ddd5c2", 0.5)
    m.fridge = material("Fridge", C["fridge"], 0.3, 0.5)
    m.washroom_door = material("WashroomDoor", C["washroomDoor"], 0.45)
    m.ac_unit = material("AcUnit", C["acUnit"], 0.5)
    m.ac_grille = material("AcGrille", "#d8d8d4", 0.6)
    m.led_white = material("LedWhite", "#ffffff", 0.5, emit=C["neutralLight"], strength=12)
    m.led_warm = material("LedWarm", "#ffffff", 0.5, emit=C["warmLight"], strength=12)
    m.sphere_lamp = material("SphereLamp", "#ffffff", 0.4, emit="#fff3e0", strength=5)
    m.downlight_trim = material("DownlightTrim", "#e8e8e6", 0.35, 0.3)
    return m


# ---------------------------------------------------------------------------
# Logo and lettering
# ---------------------------------------------------------------------------
def evaluated_mesh_data(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    verts = [v.co.copy() for v in me.vertices]
    faces = [list(pl.vertices) for pl in me.polygons]
    bpy.data.meshes.remove(me)
    return verts, faces


def add_mesh_data(p, mat, verts, faces, offset):
    base = p.add_verts([world((v.x + offset[0], v.y + offset[1], v.z + offset[2])) for v in verts])
    for f in faces:
        p.poly([base + i for i in f], [(verts[i].x, verts[i].y) for i in f], mat)


def svg_polygons():
    """Outline(s) of the Spacewire 'S' mark (the traced SVG only uses M / L / Z)."""
    txt = open(LOGO_SVG).read()
    polys = []
    for d in re.findall(r'\sd="([^"]+)"', txt):
        cur = None
        for cmd, args in re.findall(r"([MLZ])([^MLZ]*)", d):
            nums = [float(v) for v in re.findall(r"-?\d*\.?\d+(?:[eE][-+]?\d+)?", args)]
            pts = list(zip(nums[0::2], nums[1::2]))
            if cmd == "M":
                cur = list(pts)
                polys.append(cur)
            elif cmd == "L":
                cur.extend(pts)
    return [poly[:-1] if poly[0] == poly[-1] else poly for poly in polys]


def logo_mark(p, mat, height, depth):
    """Extruded 'S' mark centred on local x/y, back face at local z = 0 (wall faces +z)."""
    polys = svg_polygons()
    xs = [x for poly in polys for x, _ in poly]
    ys = [y for poly in polys for _, y in poly]
    s = height / (max(ys) - min(ys))
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    cu = bpy.data.curves.new("_logo", "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = depth / 2
    for poly in polys:
        sp = cu.splines.new("POLY")
        sp.points.add(len(poly) - 1)
        for pt, (x, y) in zip(sp.points, poly):
            pt.co = ((x - cx) * s, -(y - cy) * s, 0.0, 1.0)  # SVG is y-down
        sp.use_cyclic_u = True
    ob = bpy.data.objects.new("_logo", cu)
    bpy.context.scene.collection.objects.link(ob)
    verts, faces = evaluated_mesh_data(ob)
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    add_mesh_data(p, mat, verts, faces, (0.0, 0.0, depth / 2))


def load_font():
    """Inter, as bundled with Blender (the web app uses Inter Medium)."""
    f = bpy.data.fonts.get("SW_Inter")
    if f:
        return f
    try:
        f = bpy.data.fonts.load(os.path.join(bpy.utils.system_resource("DATAFILES"), "fonts", "Inter.woff2"), check_existing=True)
        f.name = "SW_Inter"
        return f
    except Exception:
        return None


def wordmark(p, mat, text, cap_height, depth):
    cu = bpy.data.curves.new("_text", "FONT")
    cu.body = text
    font = load_font()
    if font:
        cu.font = font
    cu.size = cap_height / 0.727  # Inter cap height / font size
    cu.extrude = depth / 2
    ob = bpy.data.objects.new("_text", cu)
    bpy.context.scene.collection.objects.link(ob)
    verts, faces = evaluated_mesh_data(ob)
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    xs, ys = [v.x for v in verts], [v.y for v in verts]
    add_mesh_data(p, mat, verts, faces, (-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, depth / 2))


# ---------------------------------------------------------------------------
# Shell: floors, walls, windows, doors, glass partitions
# ---------------------------------------------------------------------------
def build_floors():
    kinds = {"tile": ("Floor_Tiles", M.floor_tile), "wood": ("Floor_Wood", M.floor_wood), "carpet": ("Floor_Carpet", M.carpet)}
    for a in LAYOUT["areas"]:
        name, mat = kinds[a["floor"]]
        rect_quad(part(name, "Shell"), mat, a["rect"], 0.0, (0, 1, 0))


def wall_pieces(length, height, holes):
    pieces, cursor = [], 0.0
    for a, b, y0, y1 in sorted(holes):
        if a > cursor:
            pieces.append((cursor, a, 0.0, height))
        if y0 > 0:
            pieces.append((a, b, 0.0, y0))
        if y1 < height:
            pieces.append((a, b, y1, height))
        cursor = max(cursor, b)
    if cursor < length:
        pieces.append((cursor, length, 0.0, height))
    return pieces


def window_unit(name, coll, o, z0, z1, room):
    p = part(name, coll)
    y0, y1, f = o.get("bottom", 0.9), o.get("top", 2.2), 0.05
    a, b = o["from"], o["to"]
    zm = (z0 + z1) / 2
    room_face = z0 if room == -1 else z1
    into = -1 if room == -1 else 1
    mid, w = (a + b) / 2, b - a
    cas = o.get("casement")
    fm = M.white_laminate if cas else M.frame
    box(p, fm, (a, y0, z0), (a + f, y1, z1))
    box(p, fm, (b - f, y0, z0), (b, y1, z1))
    box(p, fm, (a, y0, z0), (b, y0 + f, z1))
    box(p, fm, (a, y1 - f, z0), (b, y1, z1))
    n = o.get("panes", 2)
    for k in range(1, n):
        xm = a + (b - a) * k / n
        box(p, fm, (xm - 0.02, y0, zm - 0.02), (xm + 0.02, y1, zm + 0.02))
    if o.get("transom"):
        box(p, fm, (a, o["transom"] - 0.02, zm - 0.02), (b, o["transom"] + 0.02, zm + 0.02))
    box(p, M.glass, (a + f, y0 + f, zm - 0.006), (b - f, y1 - f, zm + 0.006))
    if cas:  # security grille outside the glass: vertical bars, two rails
        gz = zm - into * 0.05
        k = max(2, round((w - 2 * f) / 0.13))
        for i in range(1, k):
            xg = a + f + (w - 2 * f) * i / k
            box(p, M.frame, (xg - 0.006, y0 + f, gz - 0.006), (xg + 0.006, y1 - f, gz + 0.006))
        for yg in (y0 + (y1 - y0) * 0.33, y0 + (y1 - y0) * 0.66):
            box(p, M.frame, (a + f, yg - 0.012, gz - 0.008), (b - f, yg + 0.012, gz + 0.008))
    s0, s1 = sorted((room_face, room_face + into * 0.06))
    sill = M.granite_black if cas else M.ceiling
    box(p, sill, (a - 0.04, y0 - 0.03, s0), (b + 0.04, y0, s1))  # interior sill
    if o.get("blinds"):
        h = 0.12 if o.get("blindsUp") else (y1 - y0 - 0.04) if o.get("blindsDown") else (y1 - y0) * 0.55
        bz, by = room_face + into * 0.045, y1 - h / 2
        bmat = material(f"Blinds_{o['blindColor'][1:]}", o["blindColor"], 0.85, double_sided=True) if o.get("blindColor") else M.blinds
        box_c(p, bmat, (mid, by, bz), (w - 0.04, h, 0.01))
        box_c(p, M.ceiling, (mid, by + h / 2 + 0.02, bz), (w, 0.05, 0.06))
        box_c(p, M.white_laminate, (mid, by - h / 2, bz), (w - 0.04, 0.025, 0.04))


def solid_door(name, coll, o, z0, z1):
    """Closed washroom door (food area video): white frame and leaf, narrow vision slit, lever handles."""
    p = part(name, coll)
    top, f = o.get("top", 2.1), 0.04
    a, b = o["from"], o["to"]
    zm = (z0 + z1) / 2
    box(p, M.white_laminate, (a, 0, z0 - 0.01), (a + f, top + f, z1 + 0.01))
    box(p, M.white_laminate, (b - f, 0, z0 - 0.01), (b, top + f, z1 + 0.01))
    box(p, M.white_laminate, (a, top, z0 - 0.01), (b, top + f, z1 + 0.01))
    box(p, M.washroom_door, (a + f, 0.01, zm - 0.022), (b - f, top, zm + 0.022))
    sx = a + (b - a) * 0.45
    box(p, M.vision_glass, (sx - 0.035, 0.75, zm - 0.024), (sx + 0.035, 1.85, zm + 0.024))
    for s in (-1, 1):
        box_c(p, M.handle, (b - 0.12, 1.02, zm + s * 0.045), (0.13, 0.018, 0.018))


def pane(p, x0, x1, y0, y1, z, film=None):
    box(p, M.glass, (x0, y0, z - GLASS_T / 2), (x1, y1, z + GLASS_T / 2))
    if film and film[1] > y0:
        box(p, M.film, (x0, max(y0, film[0]), z - GLASS_T / 2 - 0.001), (x1, min(y1, film[1]), z + GLASS_T / 2 + 0.001))


def lever_handle(p, x, y, z, side):
    for face in (1, -1):
        with frame((x, y, z + face * 0.03)):
            with frame(rx=math.pi / 2):
                cylinder(p, M.handle, (0, 0, 0), 0.015, 0.022, seg=16)
                cylinder(p, M.handle, (0, face * 0.02, 0), 0.04, 0.008, seg=8)
            box_c(p, M.handle, (side * 0.06, 0, face * 0.035), (0.13, 0.018, 0.018))


def bar_handle(p, x, z):
    for face in (1, -1):
        cylinder(p, M.handle, (x, 1.05, z + face * 0.07), 0.9, 0.014, seg=12)
        for dy in (-0.38, 0.38):
            with frame((x, 1.05 + dy, z + face * 0.04), rx=math.pi / 2):
                cylinder(p, M.handle, (0, 0, 0), 0.06, 0.008, seg=8)


def door_leaf(name, coll, frm, to, hinge, height, z, handle="lever", film=None):
    """Framed glass door leaf; the object's origin is on its hinge so the web app can swing it."""
    x0, x1, s = frm + 0.004, to - 0.004, 0.045
    hinge_x = to if hinge == "to" else frm
    p = part(name, coll, pivot=world((hinge_x, 0.0, z)))
    zmin, zmax = z - PROFILE_DEPTH / 2 + 0.01, z + PROFILE_DEPTH / 2 - 0.01
    box(p, M.frame, (x0, 0.005, zmin), (x0 + s, height, zmax))
    box(p, M.frame, (x1 - s, 0.005, zmin), (x1, height, zmax))
    box(p, M.frame, (x0, 0.005, zmin), (x1, 0.09, zmax))
    box(p, M.frame, (x0, height - s, zmin), (x1, height, zmax))
    pane(p, x0 + s, x1 - s, 0.09, height - s, z, film)
    hx = x0 + 0.09 if hinge == "to" else x1 - 0.09
    if handle == "bar":
        bar_handle(p, hx, z)
    else:
        lever_handle(p, hx, 1.05, z, 1 if hinge == "to" else -1)


def double_glass_door(frm, to, height, z, depth):
    """Main entrance: black-framed double glass door filling the wall opening."""
    p = part("Entrance_Frame", "Reception")
    zmin, zmax = z - (depth + 0.02) / 2, z + (depth + 0.02) / 2
    mid, f = (frm + to) / 2, 0.06
    box(p, M.frame, (frm, 0, zmin), (frm + f, height, zmax))
    box(p, M.frame, (to - f, 0, zmin), (to, height, zmax))
    box(p, M.frame, (frm, height - f, zmin), (to, height, zmax))
    box(p, M.frame, (frm, 0, zmin), (to, 0.006, zmax))  # threshold
    door_leaf("Door_Entrance_North", "Reception", frm + f, mid, "from", height - f, z, "bar")
    door_leaf("Door_Entrance_South", "Reception", mid, to - f, "to", height - f, z, "bar")


def glass_swing_door(frm, to, height, z, depth, room, leaf):
    """Main entrance (reception video): frameless glass door hinged next to a fixed glass side panel, slim black
    lining and mullion, electromagnetic lock under the head at the free edge, frosted lower part carrying the big
    pink half-ring logo, steel pull bar. The leaf is its own object (origin on the hinge) so the web app can
    swing it."""
    p = part("Entrance_Frame", "Reception")
    zr = z + room * depth / 2  # wall face on the room side
    lo, hi = z - depth / 2 - 0.01, z + depth / 2 + 0.01
    f, hx = 0.03, frm + leaf  # hx = hinge line, against the mullion
    frost = (0.05, 1.05)
    box(p, M.frame, (frm, 0, lo), (frm + f, height, hi))
    box(p, M.frame, (to - f, 0, lo), (to, height, hi))
    box(p, M.frame, (frm, height - f, lo), (to, height, hi))
    box(p, M.frame, (hx, 0, z - 0.03), (hx + 0.04, height - f, z + 0.03))  # mullion
    box(p, M.steel, (frm, 0, lo), (to, 0.006, hi))  # threshold
    box(p, M.glass, (hx + 0.04, 0.006, z - 0.006), (to - f, height - f, z + 0.006))  # fixed side panel
    box(p, M.film_plain, (hx + 0.04, frost[0], z - 0.007), (to - f, frost[1], z + 0.007))
    mz0, mz1 = sorted((z + room * 0.008, z + room * 0.065))
    box(p, M.steel, (frm + f + 0.02, height - f - 0.055, mz0), (frm + f + 0.3, height - f, mz1))  # maglock
    box_c(p, M.led_red, (frm + f + 0.25, height - f - 0.03, z + room * 0.066), (0.008, 0.008, 0.002))
    lp = part("Door_Entrance", "Reception", pivot=world((hx, 0.0, z)))
    a, b = frm + f + 0.003, hx - 0.003
    box(lp, M.glass, (a, 0.008, z - 0.006), (b, height - f - 0.004, z + 0.006))
    box(lp, M.film_plain, (a, frost[0], z - 0.007), (b, frost[1], z + 0.007))
    for y in (0.07, height - f - 0.06):  # patch fittings at the hinge
        box_c(lp, M.steel, (b - 0.1, y, z), (0.2, 0.06, 0.03))
    px = a + 0.08
    for face in (-1, 1):
        cylinder(lp, M.steel, (px, 1.0, z + face * 0.045), 0.6, 0.012, seg=12)
        for dy in (-0.25, 0.25):
            with frame((px, 1.0 + dy, z + face * 0.025), rx=math.pi / 2):
                cylinder(lp, M.steel, (0, 0, 0), 0.04, 0.007, seg=8)
    cx = (a + b) / 2
    for face in (-1, 1):  # big pink half ring + half disc hanging from the top of the frosted part (video)
        with frame((cx, frost[1], z + face * 0.0075), ry=math.pi / 2):
            panel(lp, M.logo_pink, half_ring(0.36, 0.27), 0.001)
            panel(lp, M.logo_pink, half_ring(0.2, 0.0), 0.001)


def half_ring(r_out, r_in, n=24):
    """(u, v) outline of the lower half of a ring (a half disc when r_in = 0), flat side on v = 0."""
    outer = [(r_out * math.cos(math.pi + math.pi * k / n), r_out * math.sin(math.pi + math.pi * k / n)) for k in range(n + 1)]
    if r_in <= 0:
        return outer
    inner = [(r_in * math.cos(math.pi + math.pi * k / n), r_in * math.sin(math.pi + math.pi * k / n)) for k in range(n, -1, -1)]
    return outer + inner


def paint_wall(name, wall_id, a, b, side, mat, coll="Reception"):
    """Thin paint layer on one face (side +1 / -1 = local +z / -z) of part of a wall (local range a..b),
    around its openings and above the skirting."""
    w = next(w for w in LAYOUT["walls"] if w["id"] == wall_id)
    t = w["thickness"]
    zb = {"left": (-t, 0.0), "right": (0.0, t)}.get(w["body"], (-t / 2, t / 2))
    face = zb[1] if side > 0 else zb[0]
    zz = (face, face + 0.002) if side > 0 else (face - 0.002, face)
    holes = [(o["from"], o["to"], o.get("bottom", 0.0), o.get("top", CH)) for o in w.get("openings", [])]
    p = part(name, coll)
    with seg_frame(w["from"], w["to"]) as length:
        for x0, x1, y0, y1 in wall_pieces(length, CH, holes):
            x0, x1 = max(x0, a), min(x1, b)
            if x1 - x0 > 1e-3:
                box(p, mat, (x0, SKIRTING if y0 == 0 else y0, zz[0]), (x1, y1, zz[1]))


def build_walls():
    for w in LAYOUT["walls"]:
        coll = "Washroom_Exterior" if w["id"].startswith("washroom") else "Shell"
        p = part("Wall_" + camel(w["id"]), coll)
        t = w["thickness"]
        z0, z1, room = {"left": (-t, 0.0, 1), "right": (0.0, t, -1)}.get(w["body"], (-t / 2, t / 2, 0))
        openings = w.get("openings", [])
        holes = [(o["from"], o["to"], o.get("bottom", 0.0), o.get("top", CH)) for o in openings]
        with seg_frame(w["from"], w["to"]) as length:
            pieces = wall_pieces(length, CH, holes)
            for a, b, y0, y1 in pieces:
                box(p, M.wall, (a, y0, z0), (b, y1, z1))
            for side in (["+"] if room == 1 else ["-"] if room == -1 else ["-", "+"]):
                zz = (z1, z1 + 0.012) if side == "+" else (z0 - 0.012, z0)
                for a, b, y0, y1 in pieces:
                    if y0 == 0 and y1 > SKIRTING:
                        box(p, M.skirting, (a, 0, zz[0]), (b, SKIRTING, zz[1]))
            for i, o in enumerate(openings):
                if o["kind"] == "window":
                    window_unit(f"Window_{camel(w['id'])}_{i + 1}", coll, o, z0, z1, room)
                elif o["kind"] == "door" and w.get("exterior") and LAYOUT["mainEntrance"].get("leafWidth"):
                    glass_swing_door(o["from"], o["to"], o.get("top", 2.4), (z0 + z1) / 2, z1 - z0, room,
                                     LAYOUT["mainEntrance"]["leafWidth"])
                elif o["kind"] == "door" and w.get("exterior"):
                    double_glass_door(o["from"], o["to"], o.get("top", 2.4), (z0 + z1) / 2, z1 - z0)
                elif o["kind"] == "door":
                    solid_door("Door_Washroom", coll, o, z0, z1)


def build_glass():
    """Black-framed glass partitions (cabin fronts and dividers, small cabin) with their doors."""
    for g in LAYOUT["glass"]:
        gid = g["id"]
        coll = "Reception" if gid.startswith("smallcabin") else "Cabins"
        p = part("Glass_" + camel(gid), coll)
        film = (CABIN_FILM[0], g.get("filmTop") or CABIN_FILM[1]) if g.get("botanical") else None
        door = g.get("door")
        with seg_frame(g["from"], g["to"]) as length:
            zmin, zmax = -PROFILE_DEPTH / 2, PROFILE_DEPTH / 2
            segments = []
            if door:
                if door["from"] > 0:
                    segments.append((0.0, door["from"], False))
                segments.append((door["from"], door["to"], True))
                if door["to"] < length:
                    segments.append((door["to"], length, False))
            else:
                segments.append((0.0, length, False))
            posts = {0.0: 0.0, round(length, 6): length}
            panes = []
            for a, b, is_door in segments:
                posts[round(a, 6)] = a
                posts[round(b, 6)] = b
                if is_door:
                    continue
                n = max(1, math.ceil((b - a) / 1.2 - 1e-9))
                w = (b - a) / n
                for i in range(n):
                    x = a + i * w
                    if i > 0:
                        posts[round(x, 6)] = x
                    panes.append((x, x + w))
            box(p, M.frame, (0, CH - PROFILE, zmin), (length, CH, zmax))  # head channel
            for a, b, is_door in segments:
                if not is_door:
                    box(p, M.frame, (a, 0, zmin), (b, PROFILE, zmax))  # floor channel
            for x in posts.values():
                box(p, M.frame, (max(0.0, x - PROFILE / 2), 0, zmin), (min(length, x + PROFILE / 2), CH, zmax))
            for a, b in panes:
                pane(p, a + PROFILE / 2, b - PROFILE / 2, PROFILE, CH - PROFILE, 0.0, film)
            if door and not door.get("sliding"):  # transom + glass over a hinged door
                box(p, M.frame, (door["from"], CABIN_DOOR_H, zmin), (door["to"], CABIN_DOOR_H + PROFILE, zmax))
                pane(p, door["from"] + PROFILE / 2, door["to"] - PROFILE / 2, CABIN_DOOR_H + PROFILE, CH - PROFILE, 0.0)
            if door:
                if door.get("sliding"):
                    sliding_cabin_door("Door_" + camel(gid), coll, door["from"], door["to"], door["hinge"])
                else:
                    door_leaf("Door_" + camel(gid), coll, door["from"] + PROFILE / 2, door["to"] - PROFILE / 2,
                              door["hinge"], CABIN_DOOR_H, 0.0, "lever", film or ((CABIN_FILM[0], g.get("filmTop") or CABIN_FILM[1]) if door.get("botanical") else None))


def sliding_cabin_door(name, coll, frm, to, hinge):
    """Full-height frameless glass leaf (slim silver edge profiles) hung from a silver top track under the head
    channel on the room side (local +z) of a cabin front, sliding open over the fixed glass away from its leading
    edge (`hinge` names the jamb it closes against); translucent frosted lower part whose top curves up to ~1.5 m
    at the leading edge; D pull handles on both faces (Tech room video). The leaf is its own object (origin at its
    centre) so the web app can slide it."""
    w = to - frm
    zc = PROFILE_DEPTH / 2 + 0.085  # leaf plane: clear of the fixed glass, room for the outer handle
    lead = 1 if hinge == "to" else -1  # +1: closes against the `to` jamb, opens towards `from`
    a, b = frm - 0.03, to + 0.03  # overlaps the jambs a little when closed
    y_track = CH - PROFILE - 0.07
    tp = part(name + "_Track", coll)
    t0, t1 = (a - w, b) if lead == 1 else (a, b + w)
    box(tp, M.steel, (t0, y_track, PROFILE_DEPTH / 2), (t1, CH - PROFILE, zc + 0.03))
    lp = part(name, coll, pivot=world(((a + b) / 2, 0.0, zc)))
    box(lp, M.glass, (a, 0.012, zc - GLASS_T / 2), (b, y_track - 0.01, zc + GLASS_T / 2))
    for x in (a, b - 0.018):  # silver edge profiles
        box(lp, M.steel, (x, 0.012, zc - 0.009), (x + 0.018, y_track - 0.01, zc + 0.009))
    for x in (a + 0.12, b - 0.12):  # roller hangers
        box_c(lp, M.steel, (x, y_track - 0.005, zc), (0.07, 0.04, 0.02))
    # frosted film: 0.85 m on the trailing side, curving up to 1.5 m at the leading edge
    xl, xt = (b - 0.02, a + 0.02) if lead == 1 else (a + 0.02, b - 0.02)
    arc = [(xl + (xt - xl) * math.sin(math.pi / 2 * k / 14), 0.85 + 0.65 * math.cos(math.pi / 2 * k / 14)) for k in range(15)]
    outline = [(xt, 0.03), (xl, 0.03)] + arc
    with frame((0, 0, zc - GLASS_T / 2 - 0.0006), ry=math.pi / 2):  # one film layer, on the corridor face
        panel(lp, M.film_door, outline, 0.001)
    hx = xl - lead * 0.09
    for face in (-1, 1):  # D pull handles: vertical bar on two rounded stand-offs
        zf = zc + face * (GLASS_T / 2 + 0.05)
        cylinder(lp, M.steel, (hx, 1.0, zf), 0.62, 0.013, seg=12)
        for y in (0.69, 1.31):
            sphere(lp, M.steel, (hx, y, zf), 0.013, seg=10, rings=6)
            with frame((hx, y, zc + face * (GLASS_T / 2 + 0.025)), rx=math.pi / 2):
                cylinder(lp, M.steel, (0, 0, 0), 0.05, 0.012, seg=10)


def build_outside():
    """Landing outside the main entrance (the stairs themselves are not modelled)."""
    me = LAYOUT["mainEntrance"]
    x0 = GRID["serviceWest"] + EXT
    p = part("Outside_Landing", "Shell")
    box(p, M.floor_tile, (x0, -0.01, me["z0"] - 1.2), (GRID["serviceWest"] + 2.4, 0.0, me["z1"] + 0.5))
    box(p, M.wall_grey, (GRID["serviceWest"] + 2.4, 0.0, me["z0"] - 1.2), (GRID["serviceWest"] + 2.5, CH, me["z1"] + 0.5))


# ---------------------------------------------------------------------------
# Ceiling
# ---------------------------------------------------------------------------
def linear_led(p, a, b, y=CH, width=0.05):
    length = math.hypot(b[0] - a[0], b[1] - a[1])
    with frame(((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2), ry=math.atan2(-(b[1] - a[1]), b[0] - a[0])):
        box_c(p, M.frame, (0, -0.004, 0), (length + 0.02, 0.008, width + 0.02))
        box_c(p, M.led_white, (0, -0.009, 0), (length, 0.004, width))


def downlight(p, x, z, y=CH, radius=0.05):
    cylinder(p, M.downlight_trim, (x, y - 0.002, z), 0.004, radius + 0.02, seg=24)
    cylinder(p, M.led_warm, (x, y - 0.0045, z), 0.002, radius, seg=24)


def build_ceiling():
    cfg = LAYOUT["ceiling"]
    white = part("Ceiling_White", "Ceiling")
    for a in LAYOUT["areas"]:
        if a["id"] != "washroom":
            rect_quad(white, M.ceiling, a["rect"], CH, (0, -1, 0))
    green = part("Ceiling_Green", "Ceiling")
    for r in cfg["greenSections"]:
        rect_quad(green, M.ceiling_green, r, CH - 0.004, (0, -1, 0))

    ac = part("Ceiling_AC_Units", "Ceiling")
    for x, z in cfg["acCassettes"]:
        with frame((x, CH, z)):
            box_c(ac, M.ac_unit, (0, -0.012, 0), (0.68, 0.024, 0.68))
            box_c(ac, M.ac_grille, (0, -0.026, 0), (0.36, 0.006, 0.36))
            for i in range(4):
                a = i * math.pi / 2
                with frame((math.sin(a) * 0.27, -0.026, math.cos(a) * 0.27), ry=a):
                    box_c(ac, M.plastic, (0, 0, 0), (0.5, 0.004, 0.05))

    leds = part("Ceiling_LinearLEDs", "Ceiling")
    for l in cfg["linearLeds"] + ([] if REC.get("woodWall") else [REC["linearLed"]]):
        linear_led(leds, l["from"], l["to"])

    sp = part("Ceiling_SpherePendants", "Ceiling")
    r = 0.13
    for x, z in cfg["spherePendants"]:
        cy = cfg["sphereBottomY"] + r
        cylinder(sp, M.plastic, (x, (CH + cy + r) / 2, z), CH - cy - r, 0.003, seg=6)
        sphere(sp, M.sphere_lamp, (x, cy, z), r)

    dl = part("Ceiling_Downlights", "Ceiling")
    for x, z in REC["downlights"]:
        downlight(dl, x, z)


# ---------------------------------------------------------------------------
# Plants
# ---------------------------------------------------------------------------
PLANT_PRESETS = {
    "floor": dict(potR=0.19, potH=0.42, leaves=22, len=(0.5, 0.95), wid=(0.09, 0.15), tilt=(8, 55)),
    "desk": dict(potR=0.085, potH=0.15, leaves=14, len=(0.24, 0.42), wid=(0.05, 0.085), tilt=(10, 60)),
    "deskSmall": dict(potR=0.065, potH=0.11, leaves=10, len=(0.15, 0.27), wid=(0.04, 0.065), tilt=(10, 60)),
}


def potted_plant(p, kind, pos, seed=1, pot=None):
    pr = PLANT_PRESETS[kind]
    r = rng(seed * 9973 + 17)

    def lerp(a, t):
        return a[0] + (a[1] - a[0]) * t

    with frame(pos):
        cylinder(p, pot or M.pot, (0, pr["potH"] / 2, 0), pr["potH"], pr["potR"], pr["potR"] * 0.8, seg=24, top=False)
        cylinder(p, M.soil, (0, pr["potH"] - 0.025, 0), 0.01, pr["potR"] * 0.94, seg=20, bottom=False)
        for i in range(pr["leaves"]):
            yaw = (i / pr["leaves"]) * math.pi * 2 * 2.618 + r() * 0.6
            tilt = math.radians(lerp(pr["tilt"], r()))
            ln, wd = lerp(pr["len"], r()), lerp(pr["wid"], r())
            mat = M.leaves[int(r() * len(M.leaves))]
            with frame((0, pr["potH"] - 0.03, 0), ry=yaw):
                with frame(rx=tilt, scale=(wd, ln, ln)):
                    leaf(p, mat)


def pothos(p, pos, seed, pot, pole_h=1.25):
    """Pothos climbing a moss pole in a round pot, a few vines trailing over the rim (reception video)."""
    r = rng(seed * 7919 + 3)
    pot_r, pot_h = 0.16, 0.3
    with frame(pos):
        cylinder(p, pot, (0, pot_h / 2, 0), pot_h, pot_r, pot_r * 0.74, seg=24, top=False)
        cylinder(p, M.soil, (0, pot_h - 0.025, 0), 0.01, pot_r * 0.95, seg=20, bottom=False)
        cylinder(p, M.moss_pole, (0, (pot_h - 0.05 + pole_h) / 2, 0), pole_h - pot_h + 0.05, 0.028, seg=10)
        n_up, n_trail = 56, 14
        for i in range(n_up + n_trail):
            yaw = i * 2.39996 + r() * 0.5
            if i < n_up:  # climbing the pole, smaller towards the top
                t = i / n_up
                at = (0.03 * math.sin(yaw), pot_h + 0.08 + t * (pole_h - pot_h - 0.06), 0.03 * math.cos(yaw))
                ln, tilt = (0.19 + 0.07 * r()) * (1 - 0.3 * t), math.radians(60 + 50 * r())
            else:  # trailing over the rim
                at = (pot_r * 0.85 * math.sin(yaw), pot_h + 0.01, pot_r * 0.85 * math.cos(yaw))
                ln, tilt = 0.16 + 0.06 * r(), math.radians(110 + 40 * r())
            with frame(at, ry=yaw):
                with frame(rx=tilt, scale=(ln * 0.85, ln, ln)):
                    leaf(p, M.pothos[int(r() * len(M.pothos))])


def build_plants():
    rec_plants = [tuple(xz) for xz in REC.get("floorPlants", [])]
    for i, pl in enumerate(DER["pottedPlants"]):
        x, z = pl["x"], pl["z"]
        coll = area_of(x, z)
        if coll == "Reception" and REC.get("woodWall") and (x, z) in rec_plants:  # pothos on moss poles (video)
            k = rec_plants.index((x, z))
            pots = M.pots_reception or [M.pot_pink]
            pothos(part("Plants_" + coll, coll), (x, 0, z), seed=i + 1, pot=pots[k % len(pots)])
            continue
        potted_plant(part("Plants_" + coll, coll), pl["kind"], (x, 0, z), seed=i + 1)


def greenery(p, fruit, x0, x1, z0, z1, y0, seed=7, bush_h=(0.6, 0.55)):
    """Planter bed: leaves grouped into dome-shaped bushes (same algorithm as the web prototype); fruit=None skips the fruit."""
    rnd = rng(seed)
    area = (x1 - x0) * (z1 - z0)
    leaf_count = round(area * 700)
    bushes = []
    for _ in range(max(6, round(area * 4))):
        bx = x0 + 0.15 + rnd() * (x1 - x0 - 0.3)
        bz = z0 + 0.15 + rnd() * (z1 - z0 - 0.3)
        bh = bush_h[0] + rnd() * bush_h[1]
        br = 0.26 + rnd() * 0.16
        bushes.append((bx, bz, bh, br))
    for i in range(leaf_count):
        bx, bz, bh, br = bushes[i % len(bushes)]
        a = rnd() * math.pi * 2
        t = math.sqrt(rnd())
        hy = rnd()
        rr = br * t * (1 - 0.55 * hy * hy)
        x = min(x1 - 0.03, max(x0 + 0.03, bx + math.cos(a) * rr))
        z = min(z1 - 0.03, max(z0 + 0.03, bz + math.sin(a) * rr))
        y = y0 + 0.04 + hy * bh
        rx = 0.5 + rnd() * 0.9
        ry = -a + math.pi / 2 + (rnd() - 0.5) * 0.8
        rz = (rnd() - 0.5) * 0.5
        sz = 0.09 + rnd() * 0.08
        rnd(), rnd()  # hue and saturation in the web version
        light = 0.15 + rnd() * 0.1
        mat = M.leaves[min(3, int((light - 0.15) / 0.1 * 4))]
        with frame((x, y, z), rx=rx, ry=ry, rz=rz, scale=(sz * 0.6, sz, sz), order="YXZ"):
            leaf(p, mat, ny=4)
    for i in range(round(leaf_count / 70) if fruit else 0):
        bx, bz, bh, br = bushes[i % len(bushes)]
        pos = (bx + (rnd() - 0.5) * br * 1.4, y0 + 0.25 + rnd() * bh * 0.85, bz + (rnd() - 0.5) * br * 1.4)
        sphere(fruit, M.fruit, pos, 0.016 * (0.8 + rnd() * 0.6), seg=8, rings=6)


# ---------------------------------------------------------------------------
# Furniture
# ---------------------------------------------------------------------------
def area_of(x, z):
    if z > GRID["receptionNorth"]:
        return "Reception"
    if x < GRID["cabinsEast"]:
        return "Cabins"
    t = DER["planterTables"]
    if t["x0"] - 1 < x < t["x1"] + 1 and t["z0"] - 1 < z < t["z1"] + 1:
        return "Planter"
    return "Workspace"


# --- shapes for the office chair ------------------------------------------------
def rounded_rect(w, h, rt, rb, n=5, counts=None, step=0.07):
    """CCW outline (seen from +z) of a w x h rectangle, x centred, y from 0, with top / bottom corner radii.
    Straight edges are subdivided (so the outline can be bent); pass `counts` to match another outline point for point."""
    hw = w / 2
    if counts is None:
        counts = (max(1, round((w - 2 * rb) / step)), max(1, round((h - rt - rb) / step)), max(1, round((w - 2 * rt) / step)))
    cb, cs, ct = counts

    def edge(a, b, k):
        return [(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k) for i in range(k)]

    def arc(cx, cy, r, a0):
        return [(cx + r * math.cos(a0 + math.pi / 2 * i / n), cy + r * math.sin(a0 + math.pi / 2 * i / n)) for i in range(n)]

    pts = edge((-hw + rb, 0), (hw - rb, 0), cb)
    pts += arc(hw - rb, rb, rb, -math.pi / 2)
    pts += edge((hw, rb), (hw, h - rt), cs)
    pts += arc(hw - rt, h - rt, rt, 0)
    pts += edge((hw - rt, h), (-hw + rt, h), ct)
    pts += arc(-hw + rt, h - rt, rt, math.pi / 2)
    pts += edge((-hw, h - rt), (-hw, rb), cs)
    pts += arc(-hw + rb, rb, rb, math.pi)
    return pts, counts


def frame_outlines(w, h, rt, rb, band, n=5):
    """Outer and inner outline of a frame band, point for point."""
    outer, counts = rounded_rect(w, h, rt, rb, n)
    inner, _ = rounded_rect(w - 2 * band, h - 2 * band, max(rt - band, 0.005), max(rb - band, 0.005), n, counts)
    return outer, [(u, v + band) for u, v in inner]


def bent_ring(p, mat, outer, inner, t, bend):
    """Frame band between two matching outlines, thickness t (w = 0 front .. t back), through bend(u, v, w)."""
    n = len(outer)
    fo = p.add_verts([world(bend(u, v, 0.0)) for u, v in outer])
    fi = p.add_verts([world(bend(u, v, 0.0)) for u, v in inner])
    bo = p.add_verts([world(bend(u, v, t)) for u, v in outer])
    bi = p.add_verts([world(bend(u, v, t)) for u, v in inner])
    uv = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for i in range(n):
        j = (i + 1) % n
        p.poly([fo + i, fo + j, fi + j, fi + i], uv, mat)  # front
        p.poly([bo + i, bi + i, bi + j, bo + j], uv, mat)  # back
        p.poly([fo + i, bo + i, bo + j, fo + j], uv, mat)  # outer edge
        p.poly([fi + i, fi + j, bi + j, bi + i], uv, mat)  # inner edge


def bent_sheet(p, mat, outline, center, w, bend, rings=(1.0, 0.5)):
    """Panel filling an outline (the chair mesh), through bend(u, v, w)."""
    cu, cv = center
    rows = [[(cu + s * (u - cu), cv + s * (v - cv)) for u, v in outline] for s in rings]
    ids = [p.add_verts([world(bend(u, v, w)) for u, v in row]) for row in rows]
    c = p.add_verts([world(bend(cu, cv, w))])
    n = len(outline)
    for k in range(len(rows) - 1):
        a, b = ids[k], ids[k + 1]
        for i in range(n):
            j = (i + 1) % n
            p.poly([a + i, a + j, b + j, b + i], [rows[k][i], rows[k][j], rows[k + 1][j], rows[k + 1][i]], mat)
    a = ids[-1]
    for i in range(n):
        j = (i + 1) % n
        p.poly([a + i, a + j, c], [rows[-1][i], rows[-1][j], center], mat)


def bent_slab(p, mat, u0, u1, v0, v1, w0, w1, bend, nu=10):
    """Box u0..u1 x v0..v1 x w0..w1 through bend(u, v, w) (the black lumbar band)."""
    us = [u0 + (u1 - u0) * i / nu for i in range(nu + 1)]
    fb = p.add_verts([world(bend(u, v0, w0)) for u in us])
    ft = p.add_verts([world(bend(u, v1, w0)) for u in us])
    bt = p.add_verts([world(bend(u, v1, w1)) for u in us])
    bb = p.add_verts([world(bend(u, v0, w1)) for u in us])
    uv = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for i in range(nu):
        j = i + 1
        p.poly([fb + i, fb + j, ft + j, ft + i], uv, mat)  # front
        p.poly([ft + i, ft + j, bt + j, bt + i], uv, mat)  # top
        p.poly([bb + i, bt + i, bt + j, bb + j], uv, mat)  # back
        p.poly([fb + i, bb + i, bb + j, fb + j], uv, mat)  # bottom
    p.poly([fb, ft, bt, bb], uv, mat)
    p.poly([fb + nu, bb + nu, bt + nu, ft + nu], uv, mat)


_rounded_boxes = {}


def rounded_box(p, mat, center, size, radius, seg=3):
    """Box with rounded edges and corners (bevelled cube), like drei's RoundedBox."""
    key = (tuple(round(v, 5) for v in size), round(radius, 5), seg)
    if key not in _rounded_boxes:
        hx, hy, hz = (v / 2 for v in size)
        me = bpy.data.meshes.new("_rbox")
        me.from_pydata([(x, y, z) for x in (-hx, hx) for y in (-hy, hy) for z in (-hz, hz)], [],
                       [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
        ob = bpy.data.objects.new("_rbox", me)
        bpy.context.scene.collection.objects.link(ob)
        mod = ob.modifiers.new("Bevel", "BEVEL")
        mod.width, mod.segments, mod.limit_method = radius, seg, "NONE"
        dg = bpy.context.evaluated_depsgraph_get()
        ev = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        _rounded_boxes[key] = ([v.co.copy() for v in ev.vertices],
                               [(list(pl.vertices), max(abs(c) for c in pl.normal) < 0.999) for pl in ev.polygons])
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
        bpy.data.meshes.remove(ev)
    verts, faces = _rounded_boxes[key]
    cx, cy, cz = center
    base = p.add_verts([world((v.x + cx, v.y + cy, v.z + cz)) for v in verts])
    for f, curved in faces:
        p.poly([base + i for i in f], [(verts[i].x, verts[i].y + verts[i].z) for i in f], mat, None, curved)


def hexa(p, mat, corners):
    """Convex 8-corner solid: 4 bottom corners then the 4 matching top corners."""
    ref = world(tuple(sum(c[i] for c in corners) / 8 for i in range(3)))
    for f in ((0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        base = p.add_verts([world(corners[i]) for i in f])
        p.poly(range(base, base + 4), [(0, 0), (1, 0), (1, 1), (0, 1)], mat, ref)


def chair_part():
    """Ergonomic office chair from the office video: curved light-grey frame back with a mesh panel and a
    black lumbar band, mesh headrest on a stem, dark grey fabric seat, height-adjustable arms with black
    pads, grey 5-star base with black twin-wheel casters and a chrome gas lift. Front faces local +z."""
    p = Part("Chair_Mesh", None)
    fr, mesh, black = M.chair_frame, M.chair_mesh, M.chair_black

    # base
    cylinder(p, black, (0, 0.105, 0), 0.06, 0.05, 0.055, seg=12)
    for i in range(5):
        with frame(ry=-math.pi / 2 + i * 2 * math.pi / 5):  # one leg points straight forward
            x0, x1, w0, w1 = 0.04, 0.30, 0.026, 0.017
            hexa(p, M.chair_metal, [(x0, 0.085, -w0), (x1, 0.072, -w1), (x1, 0.072, w1), (x0, 0.085, w0),
                                    (x0, 0.13, -w0), (x1, 0.098, -w1), (x1, 0.098, w1), (x0, 0.13, w0)])
            cylinder(p, black, (0.30, 0.0735, 0), 0.023, 0.009, seg=6)
            rounded_box(p, black, (0.31, 0.05, 0), (0.055, 0.03, 0.05), 0.012, seg=1)
            for side in (-1, 1):
                with frame((0.315, 0.029, side * 0.013), rx=math.pi / 2):
                    cylinder(p, black, (0, 0, 0), 0.014, 0.029, seg=8)
    cylinder(p, M.chrome, (0, 0.235, 0), 0.21, 0.022, seg=12)  # gas lift
    cylinder(p, black, (0, 0.355, 0), 0.03, 0.03, seg=12)

    # seat: mechanism, pan, fabric cushion
    rounded_box(p, black, (0, 0.385, -0.03), (0.2, 0.04, 0.22), 0.01, seg=1)
    box_c(p, black, (0.16, 0.38, 0.06), (0.12, 0.012, 0.018))  # height lever
    rounded_box(p, black, (0, 0.415, 0), (0.44, 0.02, 0.42), 0.008, seg=1)
    rounded_box(p, M.chair_seat, (0, 0.465, 0.0), (0.5, 0.085, 0.48), 0.035, seg=3)

    # adjustable arms: grey bracket + post, black pad
    for s in (-1, 1):
        rounded_box(p, fr, (s * 0.19, 0.385, -0.03), (0.19, 0.03, 0.06), 0.008, seg=1)
        rounded_box(p, fr, (s * 0.275, 0.52, -0.03), (0.04, 0.27, 0.065), 0.01, seg=1)
        box_c(p, black, (s * 0.275, 0.6, 0.0035), (0.018, 0.035, 0.008))
        rounded_box(p, M.chair_pad, (s * 0.272, 0.672, 0.01), (0.09, 0.034, 0.26), 0.014, seg=1)

    # back: curved, reclined frame with lumbar bulge, mesh panel, black lumbar band, link to the seat
    y0, h, wt, wb = 0.47, 0.62, 0.48, 0.42

    def back(u, v, w):
        x = u * (wb + (wt - wb) * v / h) / wt
        lumbar = 0.025 * math.exp(-(((v - 0.16) / 0.09) ** 2))
        return (x, y0 + v, -0.255 - 0.18 * v + lumbar + 0.55 * x * x - w)

    outer, inner = frame_outlines(wt, h, 0.06, 0.16, 0.05)
    bent_ring(p, fr, outer, inner, 0.038, back)
    bent_sheet(p, mesh, [(u * 1.02, (v - h / 2) * 1.02 + h / 2) for u, v in inner], (0.0, h / 2), 0.019, back)
    bent_slab(p, black, -0.2, 0.2, 0.13, 0.2, 0.03, 0.046, back, nu=6)
    rounded_box(p, fr, (0, 0.445, -0.29), (0.09, 0.15, 0.035), 0.012, seg=1)
    rounded_box(p, fr, (0, 0.385, -0.17), (0.09, 0.03, 0.24), 0.01, seg=1)

    # headrest on its stem
    def head(u, v, w):
        return (u, 1.15 + v, -0.38 - 0.05 * v + 0.9 * u * u - w)

    outer, inner = frame_outlines(0.32, 0.14, 0.045, 0.045, 0.028)
    bent_ring(p, fr, outer, inner, 0.025, head)
    bent_sheet(p, mesh, [(u * 1.03, (v - 0.07) * 1.06 + 0.07) for u, v in inner], (0.0, 0.07), 0.0125, head)
    rounded_box(p, fr, (0, 1.11, -0.41), (0.065, 0.16, 0.03), 0.01, seg=1)
    rounded_box(p, fr, (0, 1.07, -0.4), (0.085, 0.05, 0.04), 0.01, seg=1)
    return p


def monitor_part():
    """Desk monitor; screen faces local +z."""
    p = Part("Monitor_Mesh", None)
    box_c(p, M.monitor, (0, 0.33, 0), (0.56, 0.34, 0.03))
    box_c(p, M.monitor, (0, 0.12, -0.035), (0.05, 0.2, 0.025))
    box_c(p, M.monitor, (0, 0.006, -0.02), (0.22, 0.012, 0.17))
    quad(p, M.screen, [(-0.265, 0.18, 0.0155), (0.265, 0.18, 0.0155), (0.265, 0.49, 0.0155), (-0.265, 0.49, 0.0155)],
         (0, 0, 1), uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
    return p


def bevelled(me, width, segments=2):
    """Bake a bevel into a mesh (shared by many linked duplicates, so no per-object modifier)."""
    ob = bpy.data.objects.new("_bevel", me)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(40)
    dg = bpy.context.evaluated_depsgraph_get()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    name = me.name
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    out.name = name
    return out


def build_instances():
    """Chairs and monitors: one mesh each, placed as linked duplicates (GPU instancing on export)."""
    chair = bevelled(chair_part().mesh(), 0.005, segments=1)
    monitor = monitor_part().mesh()
    for i, c in enumerate(DER["chairs"]):
        ob = bpy.data.objects.new(f"Chair_{i + 1:03d}", chair)
        ob.location = (c["x"], -c["z"], 0.0)
        ob.rotation_euler = (0.0, 0.0, facing_ry(c["facingDeg"]))
        COLLS[area_of(c["x"], c["z"])].objects.link(ob)
    h = LAYOUT["bench"]["height"]
    for i, mo in enumerate(DER["monitors"]):
        ob = bpy.data.objects.new(f"Monitor_{i + 1:03d}", monitor)
        ob.location = (mo["x"], -mo["z"], h)
        ob.rotation_euler = (0.0, 0.0, facing_ry(mo["facingDeg"]))
        COLLS[area_of(mo["x"], mo["z"])].objects.link(ob)


def interview_chair(pf, pc, pos, ry):
    """Upholstered visitor chair with black metal frame (small interview cabin)."""
    with frame(pos, ry=ry):
        for x, z in ((-0.22, 0.2), (0.22, 0.2), (-0.22, -0.2), (0.22, -0.2)):
            cylinder(pf, M.frame, (x, 0.21, z), 0.42, 0.011, seg=10)
        box_c(pf, M.frame, (0, 0.425, 0), (0.47, 0.02, 0.43))
        box_c(pc, M.chair_fabric, (0, 0.47, 0.01), (0.5, 0.07, 0.48))
        with frame((0, 0.5, -0.22), rx=-0.14):
            box_c(pc, M.chair_fabric, (0, 0.27, 0), (0.47, 0.42, 0.06))
            for x in (-0.2, 0.2):
                box_c(pf, M.frame, (x, 0.08, -0.035), (0.02, 0.2, 0.015))
        for x in (-0.265, 0.265):
            box_c(pf, M.frame, (x, 0.66, -0.03), (0.035, 0.025, 0.42))
            box_c(pf, M.frame, (x, 0.55, 0.16), (0.02, 0.22, 0.02))


def round_table(p, pos, d, h):
    with frame(pos):
        cylinder(p, M.table_top, (0, h - 0.015, 0), 0.03, d / 2, seg=40)
        cylinder(p, M.frame, (0, (h - 0.03) / 2, 0), h - 0.03, 0.03, seg=16)
        for a in (0.0, math.pi / 2):
            with frame((0, 0.015, 0), ry=a + math.pi / 4):
                box_c(p, M.frame, (0, 0, 0), (0.5, 0.03, 0.05))


def reception_desk_marble():
    """Real reception desk (video): L-shaped, white marble body with a black-marble upper band and a white
    quartz top; the return at the north end runs back towards the wood wall. Faces the main entrance."""
    d, st = REC["desk"], REC["deskStyle"]
    p = part("Reception_Desk", "Reception")
    hd, H, ws = d["depth"] / 2, d["height"], d["workSurfaceHeight"]
    xl, xr = -d["length"] / 2, d["length"] / 2
    band, t = st["upperBand"], 0.04
    # return: from the desk's back edge to `returnTo` metres from the wall (local -z = towards the wall)
    zr0 = -(d["center"][0] - st["returnTo"])
    xr0 = xr - st["returnDepth"]
    with frame((d["center"][0], 0, d["center"][1]), ry=facing_ry(-90)):
        for (x0, x1, z0, z1) in ((xl, xr, hd - t, hd), (xr - t, xr, zr0 + t, hd - t), (xl, xl + t, -hd, hd - t)):
            box(p, M.marble_white, (x0, 0, z0), (x1, H - 0.04 - band, z1))
            box(p, M.marble_black, (x0, H - 0.04 - band, z0), (x1, H - 0.04, z1))
        box(p, M.marble_white, (xr0, 0, zr0 + t), (xr0 + t, H - 0.04 - band, -hd))  # inner face of the return
        box(p, M.marble_black, (xr0, H - 0.04 - band, zr0 + t), (xr0 + t, H - 0.04, -hd))
        box(p, M.marble_white, (xr0, 0, zr0), (xr, H - 0.04, zr0 + t))  # end of the return
        soft_slab(p, M.quartz, xl - 0.01, xr + 0.01, hd - 0.34, hd + 0.02, H - 0.04, t=0.04, radii=(0.01,) * 4, edge=0.003)
        soft_slab(p, M.quartz, xr0 - 0.01, xr + 0.01, zr0 - 0.01, hd - 0.34, H - 0.04, t=0.04, radii=(0.01,) * 4, edge=0.003)
        box(p, M.desk_inner, (xl + t, ws - 0.03, -hd), (xr0, ws, hd - t))  # work surface
        with frame((xl + 1.0, ws, -0.08)):  # receptionist monitor
            box_c(p, M.plastic, (0, 0.005, 0), (0.22, 0.01, 0.16))
            box_c(p, M.plastic, (0, 0.13, 0.03), (0.05, 0.24, 0.02))
            box_c(p, M.plastic, (0, 0.3, 0), (0.56, 0.33, 0.025))
        # small black ornament and a vase of white flowers on the south end of the top (video)
        sphere(p, M.plastic, (xl + 0.25, H + 0.1, 0.05), 0.11, seg=10, rings=6)
        cylinder(p, M.glass, (xl + 0.5, H + 0.08, 0.1), 0.16, 0.03, seg=12)
        for k in range(5):
            sphere(p, M.flowers[1], (xl + 0.5 + 0.03 * math.cos(k * 1.3), H + 0.2 + 0.02 * (k % 2), 0.1 + 0.03 * math.sin(k * 1.3)), 0.025, seg=8, rings=6)


def reception_wood():
    """Light birch-ply veneer (video): behind the desk on the west wall (faint large S, two LED lines) wrapping
    onto a wood soffit (sheet seams, LED lines, CCTV dome) that spans the reception to the main-entrance wall,
    a white lip with a hidden cove light along its north edge; veneer around the main entrance; split AC over
    the window; light grey paint on the other reception walls; grey floor tiles."""
    ww = REC["woodWall"]
    L, zs = OFFICE_L, OFFICE_L - 0.001
    x1, cy, z0 = min(ww["ceilingTo"], GRID["serviceWest"] - 0.012), ww["ceilingY"], ww["z0"]
    p = part("Reception_Wood", "Reception")
    box(p, M.oak, (0, 0, z0), (0.015, cy, zs))  # west wall, up to the soffit
    box(p, M.oak_ceiling, (0, cy, z0), (x1, CH, zs))  # soffit; its north face is the fascia
    sheet = ww.get("sheet", 1.22)
    xs = sheet
    while xs < x1 - 0.1:  # sheet joints across the soffit and one along it
        box(p, M.seam, (xs - 0.002, cy - 0.0005, z0), (xs + 0.002, cy, zs))
        xs += sheet
    box(p, M.seam, (0.015, cy - 0.0005, z0 + 2 * sheet - 0.002), (x1, cy, z0 + 2 * sheet + 0.002))
    if ww.get("cctv"):
        x, z = ww["cctv"]
        cylinder(p, M.ac_unit, (x, cy - 0.01, z), 0.02, 0.075, seg=20)
        sphere(p, M.cctv, (x, cy - 0.02, z), 0.055, seg=16, rings=8)
    lg = part("Reception_WoodLogo", "Reception")
    with frame((0.015, ww["logoY"], ww["logoZ"]), ry=math.pi / 2):
        logo_mark(lg, M.oak_light, ww["logoHeight"], 0.002)
    led = part("Reception_LEDLines", "Reception")
    deck = REC["desk"]["height"]
    ANCHORS["reception_leds"] = []
    for zl in ww["ledZ"]:
        box(led, M.led_white, (0.015, deck + 0.05, zl - 0.009), (0.019, cy, zl + 0.009))
        box(led, M.led_white, (0.015, cy - 0.004, zl - 0.009), (x1, cy, zl + 0.009))
        ANCHORS["reception_leds"].append((x1, cy, zl))
    cw = ww.get("coveWidth", 0.0)
    if cw:  # white lip on the soffit's north edge with an upstand hiding an LED strip that washes the ceiling
        lip = part("Reception_CoveLip", "Reception")
        box(lip, M.ceiling, (0, cy, z0 - cw), (x1, cy + 0.04, z0))
        box(lip, M.ceiling, (0, cy + 0.04, z0 - cw), (x1, cy + 0.07, z0 - cw + 0.015))
        box(led, M.led_white, (0.02, cy + 0.04, z0 - cw + 0.03), (x1 - 0.02, cy + 0.048, z0 - cw + 0.045))
        ANCHORS["reception_cove"] = (x1, cy + 0.06, z0 - cw + 0.04)
    # oak around the main entrance (reception side of the east wall)
    me, x = LAYOUT["mainEntrance"], GRID["serviceWest"]
    for z0, z1, y0 in ((GRID["smallCabinSouth"], me["z0"], 0.0), (me["z1"], L, 0.0), (me["z0"], me["z1"], me["height"])):
        box(p, M.oak, (x - 0.012, y0, z0), (x, CH, z1))
    box_c(p, M.plastic, (x - 0.02, 1.2, me["z0"] - 0.2), (0.015, 0.09, 0.09))  # card reader
    box_c(p, M.card_blue, (x - 0.028, 1.2, me["z0"] - 0.2), (0.002, 0.03, 0.03))
    # split AC over the window north of the wood wall
    ac = REC["splitAc"]
    rounded_box(p, M.ac_unit, (0.105, ac["y"], ac["z"]), (0.21, 0.28, 0.85), 0.03, seg=2)
    box(p, M.plastic, (0.2, ac["y"] - 0.13, ac["z"] - 0.38), (0.212, ac["y"] - 0.1, ac["z"] + 0.38))
    # light grey paint, grey floor tiles
    paint_wall("Reception_Paint", "south", EXT, GRID["serviceWest"] + EXT, -1, M.wall_paint)
    paint_wall("Reception_Paint", "west", GRID["receptionNorth"], ww["z0"], -1, M.wall_paint)
    paint_wall("Reception_Paint", "actors-reception", 0.0, GRID["cabinsEast"], 1, M.wall_paint)
    area = next(a for a in LAYOUT["areas"] if a["id"] == "reception")["rect"]
    rect_quad(part("Reception_Floor", "Reception"), M.floor_tile_grey, area, 0.001, (0, 1, 0))


def reception_desk():
    """White marble-style front between natural wood end blocks, warm LED plinth; faces the main entrance."""
    d = REC["desk"]
    p = part("Reception_Desk", "Reception")
    pl = part("Plants_Reception", "Reception")
    hd, H = d["depth"] / 2, d["height"]
    xl, xr = -d["length"] / 2, d["length"] / 2
    xml, xmr = xl + d["leftEndWidth"], xr - d["rightEndWidth"]
    front, ledge_d, ledge_t, panel_t = hd - 0.015, 0.36, 0.035, 0.04
    tk, ws = d["toeKickHeight"], d["workSurfaceHeight"]
    with frame((d["center"][0], 0, d["center"][1]), ry=facing_ry(-90)):
        box(p, M.wood, (xl, 0, -hd), (xml, H, hd))
        box(p, M.wood, (xmr, 0, -hd), (xr, H, hd + 0.02))
        box(p, M.marble, (xml, tk, front - panel_t), (xmr, H - ledge_t, front))
        box(p, M.marble, (xml, H - ledge_t, front - ledge_d), (xmr, H, front + 0.012))
        box(p, M.desk_inner, (xml, ws, front - ledge_d), (xmr, H - ledge_t, front - ledge_d + 0.025))
        box(p, M.frame, (xml, 0, front - panel_t - 0.3), (xmr, tk, front - d["toeKickRecess"]))
        box_c(p, M.led_warm, ((xml + xmr) / 2, tk - 0.006, front - 0.025), (xmr - xml - 0.02, 0.008, 0.012))
        box(p, M.desk_inner, (xml, ws - 0.03, -hd), (xmr, ws, front - panel_t))
        box(p, M.desk_inner, (xml, tk, front - panel_t - 0.02), (xmr, ws - 0.03, front - panel_t))
        with frame((xml + 0.75, ws, -0.08)):  # receptionist monitor
            box_c(p, M.plastic, (0, 0.005, 0), (0.22, 0.01, 0.16))
            box_c(p, M.plastic, (0, 0.13, 0.03), (0.05, 0.24, 0.02))
            box_c(p, M.plastic, (0, 0.3, 0), (0.56, 0.33, 0.025))
        potted_plant(pl, "desk", ((xl + xml) / 2, H, 0), seed=3)
        potted_plant(pl, "deskSmall", ((xmr + xr) / 2, H, 0.05), seed=5)
        ANCHORS["desk_glow"] = (world(((xml + xmr) / 2, tk - 0.012, front - 0.02)), xmr - xml - 0.05)


def logo_wall():
    """Logo feature panel on the west wall behind the desk ('S' mark + 'Spacewire Tech')."""
    L = REC["logoPanel"]
    p = part("Reception_LogoWall", "Reception")
    lg = part("Logo_Reception", "Reception")
    with frame((0, 0, L["centerZ"]), ry=math.pi / 2):
        box(p, M.logo_panel, (-L["width"] / 2, 0, 0), (L["width"] / 2, CH, 0.04))
        with frame((0, L["markY"], 0.04)):
            logo_mark(lg, M.logo_dark, L["markHeight"], 0.025)
        with frame((0, L["wordmarkY"], 0.04)):
            wordmark(lg, M.logo_dark, "Spacewire Tech", L["wordmarkCapHeight"], 0.015)


def reception_pendants():
    P = REC["pendants"]
    cz = REC["logoPanel"]["centerZ"]
    p = part("Reception_Pendants", "Reception")
    shade = 0.24
    ANCHORS["pendants"] = []
    for i in range(P["count"]):
        x, z, b = P["distanceFromWall"], cz + (i - (P["count"] - 1) / 2) * P["spacing"], P["bottomY"]
        cylinder(p, M.plastic, (x, (CH + b + shade) / 2, z), CH - b - shade, 0.003, seg=6)
        cylinder(p, M.frame, (x, CH - 0.01, z), 0.02, 0.045, seg=24)
        cylinder(p, M.frame, (x, b + shade / 2, z), shade, 0.045, seg=32)
        cylinder(p, M.led_warm, (x, b - 0.001, z), 0.002, 0.035, seg=24)
        ANCHORS["pendants"].append((x, b - 0.01, z))


def red_wall():
    """Red Spacewire feature wall on the south face of the Actors cabin wall."""
    R = REC["redWall"]
    t = 0.07
    fr = part("RedWall_Frame", "Reception")
    pan = part("RedWall_Panel", "Reception")
    cu = part("RedWall_Cushions", "Reception")
    lg = part("Logo_RedWall", "Reception")
    dl = part("RedWall_Downlights", "Reception")
    x0, x1, depth = R["x0"], R["x1"], R["depth"]
    ix0, ix1 = x0 + t, x1 - t
    iy0, iy1 = R["bottomY"] + t, R["topY"] - t
    inner_w = ix1 - ix0
    ANCHORS["redwall_spots"] = []
    with frame((0, 0, GRID["receptionNorth"] + INT / 2)):
        box(fr, M.wood_across, (x0, R["topY"] - t, 0), (x1, R["topY"], depth))
        box(fr, M.wood_across, (x0, R["bottomY"], 0), (x1, R["bottomY"] + t, depth))
        box(fr, M.wood, (x0, iy0, 0), (ix0, iy1, depth))  # sides fit between top and bottom: no overlaps
        box(fr, M.wood, (ix1, iy0, 0), (x1, iy1, depth))
        box(pan, M.red_panel, (ix0, iy0, 0), (ix1, iy1, 0.025))
        with frame(((x0 + x1) / 2, R["logoY"], 0.025)):
            logo_mark(lg, M.logo_white, R["logoHeight"], 0.03)
        n, gap = R["cushions"], 0.012
        cw, cd = (inner_w - gap * (n + 1)) / n, depth - 0.05
        for i in range(n):
            a = ix0 + gap + i * (cw + gap)
            box(cu, M.red_cushion, (a, iy0, 0.02), (a + cw, iy0 + 0.1, 0.02 + cd))
        for i in range(3):
            x = ix0 + (i + 0.5) / 3 * inner_w
            downlight(dl, x, depth * 0.42, y=iy1, radius=0.025)
            ANCHORS["redwall_spots"].append((world((x, iy1 - 0.03, depth * 0.42)), world((x, iy0, 0.05))))


def small_cabin_walls(stripe):
    """Small cabin, inside of its two solid walls (north and east): white horizontal panelling with a red stripe."""
    p = part("SmallCabin_WallFinish", "Reception")
    x0, x1 = GRID["eatingWest"], GRID["serviceWest"]
    z0, z1 = GRID["receptionNorth"] + INT / 2, GRID["smallCabinSouth"]
    b, t = stripe["bottom"], stripe["top"]
    # north wall (faces south) and east wall (faces west); the stripe sits 1 mm in front of the panelling
    for d, mat, y0, y1 in ((0.002, M.panelling, 0.0, CH), (0.003, M.cabin_stripe, b, t)):
        quad(p, mat, [(x0, y0, z0 + d), (x1 - d, y0, z0 + d), (x1 - d, y1, z0 + d), (x0, y1, z0 + d)], (0, 0, 1),
             uv=[(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
        quad(p, mat, [(x1 - d, y0, z0 + d), (x1 - d, y0, z1), (x1 - d, y1, z1), (x1 - d, y1, z0 + d)], (-1, 0, 0),
             uv=[(z0, y0), (z1, y0), (z1, y1), (z0, y1)])


def build_reception():
    if REC.get("woodWall"):  # the real reception (client video)
        reception_desk_marble()
        reception_wood()
        ANCHORS["pendants"] = []
    else:  # the original reception concept
        reception_desk()
        logo_wall()
        reception_pendants()
    red_wall()
    sc = LAYOUT["smallCabin"]
    small_cabin_walls(sc["stripe"])
    round_table(part("SmallCabin_Table", "Reception"), (sc["table"]["x"], 0, sc["table"]["z"]), sc["table"]["diameter"], 0.72)
    interview_chair(part("SmallCabin_Chair", "Reception"), part("SmallCabin_ChairFabric", "Reception"),
                    (sc["chair"]["x"], 0, sc["chair"]["z"]), facing_ry(sc["chair"]["facingDeg"]))


# --- green desks (office video): rounded corners, soft edges, white frame, slanted white legs --------
DESK_TOP_T = 0.025  # top thickness
DESK_CORNER_R = 0.07
DESK_EDGE_R = 0.008


def rect_outline(x0, x1, z0, z1, radii, n=6):
    """Plan outline of a rectangle with per-corner radii (nw, ne, se, sw); 0 = sharp corner."""
    pts = []
    for (cx, cz, r, a0) in ((x0 + radii[0], z0 + radii[0], radii[0], math.pi), (x1 - radii[1], z0 + radii[1], radii[1], 1.5 * math.pi),
                            (x1 - radii[2], z1 - radii[2], radii[2], 0.0), (x0 + radii[3], z1 - radii[3], radii[3], 0.5 * math.pi)):
        if r <= 0:
            pts.append((cx, cz))
        else:
            pts += [(cx + r * math.cos(a0 + math.pi / 2 * i / n), cz + r * math.sin(a0 + math.pi / 2 * i / n)) for i in range(n + 1)]
    return pts


def soft_slab(p, mat, x0, x1, z0, z1, y0, t=DESK_TOP_T, radii=(DESK_CORNER_R,) * 4, edge=DESK_EDGE_R, m=3):
    """Desk top: plan rectangle with rounded corners, every edge softened with radius `edge`."""
    ref = world(((x0 + x1) / 2, y0 + t / 2, (z0 + z1) / 2))
    prof = [(edge - edge * math.cos(a), y0 + edge - edge * math.sin(a)) for a in (math.pi / 2 * k / m for k in range(m, -1, -1))]
    prof += [(edge - edge * math.cos(a), y0 + t - edge + edge * math.sin(a)) for a in (math.pi / 2 * k / m for k in range(m + 1))]
    rings = []
    for d, y in prof:
        ring = rect_outline(x0 + d, x1 - d, z0 + d, z1 - d, [r - d if r > 0 else 0 for r in radii])
        rings.append((p.add_verts([world((x, y, z)) for x, z in ring]), ring))
    k = len(rings[0][1])
    for (a, ra), (b, rb) in zip(rings, rings[1:]):
        for i in range(k):
            j = (i + 1) % k
            p.poly([a + i, a + j, b + j, b + i], [ra[i], ra[j], rb[j], rb[i]], mat, ref, True)
    for base, ring in (rings[0], rings[-1]):
        p.poly(range(base, base + k), ring, mat, ref)


def slanted_leg(p, mat, top, bottom, y_top, size=(0.035, 0.07), size_bottom=(0.03, 0.06)):
    """Flat white leg from (x, z) under the top down to (x, z) on the floor; size = (along x, along z)."""
    (xt, zt), (xb, zb) = top, bottom
    (tx, tz), (bx, bz) = size, size_bottom
    hexa(p, mat, [(xb - bx / 2, 0, zb - bz / 2), (xb + bx / 2, 0, zb - bz / 2), (xb + bx / 2, 0, zb + bz / 2), (xb - bx / 2, 0, zb + bz / 2),
                  (xt - tx / 2, y_top, zt - tz / 2), (xt + tx / 2, y_top, zt - tz / 2), (xt + tx / 2, y_top, zt + tz / 2), (xt - tx / 2, y_top, zt + tz / 2)])


def panel(p, mat, outline, thickness):
    """Flat panel from a (u, v) outline drawn in the local z / y plane, `thickness` along local x."""
    n = len(outline)
    ref = world((0.0, sum(v for _, v in outline) / n, sum(u for u, _ in outline) / n))
    a = p.add_verts([world((-thickness / 2, v, u)) for u, v in outline])
    b = p.add_verts([world((thickness / 2, v, u)) for u, v in outline])
    p.poly(range(a, a + n), outline, mat, ref)
    p.poly(range(b, b + n), outline, mat, ref)
    for i in range(n):
        j = (i + 1) % n
        p.poly([a + i, a + j, b + j, b + i], [outline[i], outline[j], outline[j], outline[i]], mat, ref)


def wedge(p, mat, center, width, height, depth):
    """Divider clip: triangular prism (profile in the local x / y plane), `depth` along local z."""
    cx, cy, cz = center
    tri = [(cx - width / 2, cy), (cx + width / 2, cy), (cx, cy + height)]
    ref = world((cx, cy + height / 3, cz))
    a = p.add_verts([world((x, y, cz - depth / 2)) for x, y in tri])
    b = p.add_verts([world((x, y, cz + depth / 2)) for x, y in tri])
    p.poly([a, a + 1, a + 2], tri, mat, ref)
    p.poly([b, b + 1, b + 2], tri, mat, ref)
    for i in range(3):
        j = (i + 1) % 3
        p.poly([a + i, a + j, b + j, b + i], [(0, 0), (1, 0), (1, 1), (0, 1)], mat, ref)


def grommet(p, x, z, y):
    cylinder(p, M.grommet, (x, y + 0.0015, z), 0.003, 0.036, seg=24)
    cylinder(p, M.grommet_cap, (x, y + 0.0035, z), 0.001, 0.024, seg=20)


def build_cabins():
    p = part("Cabin_Desks", "Cabins")
    h = LAYOUT["cabinFurniture"]["desk"]["height"]
    t = DESK_TOP_T
    for r in DER["cabinDesks"]:
        x0, x1, z0, z1 = r["x0"], r["x1"], r["z0"], r["z1"]
        soft_slab(p, M.green_table, x0, x1, z0, z1, h - t)
        box(p, M.white_laminate, (x0 + 0.03, 0, z0 + 0.04), (x0 + 0.06, h - t, z1 - 0.04))
        box(p, M.white_laminate, (x1 - 0.06, 0, z0 + 0.04), (x1 - 0.03, h - t, z1 - 0.04))
        box(p, M.white_laminate, (x0 + 0.06, 0.25, z1 - 0.06), (x1 - 0.06, h - t, z1 - 0.04))  # modesty panel
        box(p, M.white_laminate, (x1 - 0.5, 0, z0 + 0.06), (x1 - 0.08, 0.6, z0 + 0.5))  # drawer pedestal


def bean_bag(p, mat, pos, radius, ry=0.0, seg=72, rings=30):
    """Classic XXL pear bean bag (look-alike of the Sketchfab "Classic XXL Bean Bag" the client picked; that model
    is not downloadable): wide flat base, the seat bulging forward low down, a fold where it meets the back, the
    body narrowing and leaning back to a soft rounded peak, light wrinkles up top. `radius` = half its width; the
    seat faces local +z. The object gets a Laplacian smooth in build()."""
    r, height = radius, radius * 2.0

    def point(th, ph):
        x, y, z = math.cos(ph) * math.cos(th), math.sin(ph), math.cos(ph) * math.sin(th)
        t = (max(y, -0.7) + 0.7) / 1.7  # 0 at the flat base .. 1 at the peak
        sc = (1 - 0.36 * t ** 2.2) * (1 + 0.15 * (1 - t))  # narrows to a rounded peak, slumps out low down
        sc *= 1 + 0.26 * max(0.0, z) * math.exp(-((t - 0.28) / 0.17) ** 2)  # seat roll bulging forward
        sc *= 1 - 0.15 * max(0.0, z) * math.exp(-((t - 0.55) / 0.07) ** 2)  # fold where seat meets back
        wr = math.sin(math.pi * t) ** 1.2 * (0.3 + t)  # wrinkles mostly on the upper body, none at base or peak
        sc *= 1 + wr * (0.045 * math.sin(5 * th + 14 * t) + 0.03 * math.sin(11 * th - 21 * t) + 0.018 * math.sin(19 * th + 33 * t))
        seams = sum(math.exp(-(((th - (k * math.pi / 3 + 0.35) + math.pi) % (2 * math.pi) - math.pi) / 0.07) ** 2) for k in range(6))
        sc *= 1 - 0.03 * seams * min(1.0, t / 0.1)  # six vertical panel seams
        sc *= 1 - 0.035 * math.exp(-((t - 0.9) / 0.025) ** 2)  # seam round the top panel
        return (x * r * sc + 0.08 * r * t ** 2, t * height, z * r * sc - 0.45 * r * t ** 1.7)  # leans back, flops aside

    with frame(pos, ry=ry):
        grid = []
        for i in range(rings + 1):
            ph = -math.pi / 2 + math.pi * (0.03 + 0.94 * i / rings)
            grid.append(p.add_verts([world(point(2 * math.pi * j / seg, ph)) for j in range(seg)]))
        bottom = p.add_verts([world((0.0, 0.0, 0.0))])
        top = p.add_verts([world(point(0.0, math.pi / 2))])
        centre = world((0.0, height * 0.4, -0.1 * r))
        for i in range(rings):
            for j in range(seg):
                j2 = (j + 1) % seg
                uv = [(j / seg, i / rings), ((j + 1) / seg, i / rings), ((j + 1) / seg, (i + 1) / rings), (j / seg, (i + 1) / rings)]
                p.poly([grid[i] + j, grid[i] + j2, grid[i + 1] + j2, grid[i + 1] + j], uv, mat, centre, True)
        for j in range(seg):
            j2 = (j + 1) % seg
            p.poly([bottom, grid[0] + j2, grid[0] + j], [(0.5, 0), (1, 0), (0, 0)], mat, centre, True)
            p.poly([top, grid[rings] + j, grid[rings] + j2], [(0.5, 1), (0, 1), (1, 1)], mat, centre, True)
        # small black label tab on the side seam (as on the reference model)
        lx, ly, lz = point(0.0, math.asin(0.45 * 1.7 - 0.7))
        with frame((lx + 0.004, ly, lz), ry=0.0):
            box_c(p, M.frame, (0, 0, 0), (0.012, 0.1, 0.028))


def ultrawide_monitor(p, width=0.575, height=0.255, bottom=0.11, radius=1.8):
    """24" 21:9 curved monitor (1800R) on a black neck and crescent base; origin on the desk under the screen's
    centre, screen facing local +z (concave towards the viewer)."""
    def bend(rad, z0=0.0):
        return lambda u, v, w: ((rad + w) * math.sin(u / rad), v, z0 + rad - (rad + w) * math.cos(u / rad))

    hw, top = width / 2, bottom + height
    bent_slab(p, M.plastic, -hw, hw, bottom, top, 0.0, 0.012, bend(radius), nu=16)  # panel
    bent_slab(p, M.tv_screen, -hw + 0.008, hw - 0.008, bottom + 0.014, top - 0.008, -0.0012, 0.0, bend(radius), nu=16)
    bent_slab(p, M.plastic, -0.15, 0.15, bottom + 0.04, top - 0.05, 0.012, 0.038, bend(radius), nu=8)  # back housing
    box(p, M.plastic, (-0.022, 0.006, -0.05), (0.022, bottom + 0.1, -0.034))  # neck
    bent_slab(p, M.plastic, -0.16, 0.16, 0.0, 0.008, 0.0, 0.05, bend(0.22, -0.06), nu=10)  # crescent base


def team_wall_face(c, wall):
    """Plan z of the room face of a team room's side wall (as teamWallFace in src/scene/placements.ts)."""
    divider = PROFILE_DEPTH / 2 if wall == "south" or c["z0"] > 0 else 0.0
    lining = LAYOUT["teamRoomStyle"]["wallFinish"] if wall in LAYOUT["teamRooms"][c["id"]]["lining"] else 0.012
    return c["z0"] + divider + lining if wall == "north" else c["z1"] - divider - lining


def build_team_rooms():
    """Team rooms (client videos: Tech, HR), see TEAM_ROOMS in src/config/office.ts: OSB wainscot under grey woven
    acoustic fabric lining the chosen side walls up to a perimeter bulkhead (switch plates, sticky notes), grey
    paint on the other walls; boxed corner columns; whiteboard with marker writing and split AC on the window wall;
    white desk rows on slanted white legs (monitors + keyboards, or laptops); black linear lights hung tight against
    the side walls; white conduit with a sprinkler and a smoke detector; HR: wall TV, photos, bean bag, pedestal
    with a helmet. Chairs and monitors come from the derived placements (instances)."""
    S = LAYOUT.get("teamRoomStyle")
    ANCHORS["team_lights"] = []
    if not S:
        return
    for c in (c for c in LAYOUT["cabins"] if c["kind"] == "team"):
        R, cid = LAYOUT["teamRooms"][c["id"]], camel(c["id"])
        p = part(f"{cid}_Walls", "Cabins")
        xf, f, wt, ft = GRID["cabinsEast"] - PROFILE_DEPTH / 2, S["wallFinish"], S["wainscotTop"], S["fabricTop"]
        bw, bd = S["bulkhead"]["width"], S["bulkhead"]["drop"]
        faces = {w: team_wall_face(c, w) for w in ("north", "south")}
        paint = M.team_paint.get(c["id"], M.wall)
        for wall in ("north", "south"):
            s = 1 if wall == "north" else -1  # into the room
            if wall in R["lining"]:
                z = faces[wall] - s * f  # lining back face (divider glass face)
                z0, z1 = sorted((z, z + s * f))
                box(p, M.osb, (0, 0, z0), (xf, wt - 0.006, z1))
                tz0, tz1 = sorted((z, z + s * (f + 0.004)))
                box(p, M.frame, (0, wt - 0.006, tz0), (xf, wt + 0.006, tz1))  # black trim between OSB and fabric
                box(p, M.fabric, (0, wt + 0.006, z0), (xf, ft, z1))
                box(p, M.wall, (0, ft, z0), (xf, CH, z1))
                pz0, pz1 = sorted((faces[wall], faces[wall] + s * 0.006))
                for x in (0.9, 2.1, 3.2):  # switch plates sitting on the trim line, sticky notes beside them
                    box(p, M.white_laminate, (x - 0.06, wt + 0.01, pz0), (x + 0.06, wt + 0.09, pz1))
                    for dx, dy in ((0.16, -0.12), (0.26, -0.1)):
                        box(p, M.sticky, (x + dx, wt + dy, pz0), (x + dx + 0.075, wt + dy + 0.075, pz1))
            elif wall == "north" and c["z0"] == 0 and R.get("paint"):  # painted exterior wall
                paint_wall(f"{cid}_Paint", "north", EXT, EXT + xf, 1, paint, "Cabins")
        if R.get("paint"):
            paint_wall(f"{cid}_Paint", "west", c["z0"], c["z1"], -1, paint, "Cabins")
        for col in R["columns"]:  # boxed columns, stopping at the side-wall faces
            box(p, paint, (col["x0"], 0, max(col["z0"], faces["north"])), (col["x1"], CH, min(col["z1"], faces["south"])))
        # perimeter bulkhead: lowered band around the room
        bk = part(f"{cid}_Bulkhead", "Cabins")
        zn, zs = faces["north"], faces["south"]
        yb = CH - bd
        box(bk, M.ceiling, (0, yb, zn), (xf, CH, zn + bw))
        box(bk, M.ceiling, (0, yb, zs - bw), (xf, CH, zs))
        box(bk, M.ceiling, (0, yb, zn + bw), (bw, CH, zs - bw))
        box(bk, M.ceiling, (xf - bw, yb, zn + bw), (xf, CH, zs - bw))
        # conduit with a sprinkler head, smoke detector
        cz = R["conduitZ"]
        with frame((bw, CH - 0.035, cz), rz=-math.pi / 2):
            cylinder(bk, M.white_laminate, (0, (xf - 2 * bw) / 2, 0), xf - 2 * bw, 0.02, seg=10)
        xm = xf / 2
        cylinder(bk, M.white_laminate, (xm, CH - 0.09, cz), 0.07, 0.012, seg=8)
        torus(bk, M.steel, (xm, CH - 0.13, cz), 0.018, 0.004, seg=12, tube=4)
        cylinder(bk, M.white_laminate, (xm - 0.7, CH - 0.02, cz + 0.6 if cz + 0.6 < zs - bw else cz - 0.6), 0.04, 0.06, seg=16)
        # window wall: whiteboard with marker writing, split AC
        wb = R["whiteboard"]
        box(p, M.handle, (0, wb["bottom"], wb["z0"]), (0.022, wb["top"], wb["z1"]))
        box(p, M.whiteboard, (0, wb["bottom"] + 0.02, wb["z0"] + 0.02), (0.025, wb["top"] - 0.02, wb["z1"] - 0.02))
        box(p, M.handle, (0.022, wb["bottom"] - 0.02, wb["z0"] + 0.1), (0.08, wb["bottom"], wb["z1"] - 0.1))  # marker tray
        mk, r = part(f"{cid}_WhiteboardWriting", "Cabins"), rng(31 + int(c["z0"] * 10))
        xw, lw = (0.025, 0.0262), 0.004
        yt = wb["top"] - 0.1
        blocks = []
        if wb.get("table"):  # a ruled table top left (south end, seen from the room), lines below and beside it
            tw, th = 0.8, 0.36
            za = wb["z1"] - 0.12 - tw
            for k in range(7):
                box(mk, M.marker, (xw[0], yt - th, za + tw * k / 6 - lw / 2), (xw[1], yt, za + tw * k / 6 + lw / 2))
            for k in range(5):
                box(mk, M.marker, (xw[0], yt - th * k / 4 - lw / 2, za), (xw[1], yt - th * k / 4 + lw / 2, za + tw))
            blocks = [(za, za + tw, wb["bottom"] + 0.12, yt - th - 0.08), (wb["z0"] + 0.12, za - 0.12, wb["bottom"] + 0.25, yt - 0.04)]
        else:  # a list of lines on the left, a few on the right
            mid = wb["z0"] + (wb["z1"] - wb["z0"]) * 0.35
            blocks = [(mid, wb["z1"] - 0.08, wb["bottom"] + 0.12, yt), (wb["z0"] + 0.08, mid - 0.06, wb["bottom"] + 0.3, yt - 0.12)]
        for z0_, z1_, y0_, y1_ in blocks:
            y = y1_
            while y > y0_:
                z = z0_ + r() * 0.06
                while z < z1_ - 0.08:
                    ln = min(0.04 + r() * 0.2, z1_ - z)
                    box(mk, M.marker, (xw[0], y - 0.003 - r() * 0.006, z), (xw[1], y + 0.003, z + ln))
                    z += ln + 0.03 + r() * 0.04
                    if r() < 0.25:
                        break
                y -= 0.06 + r() * 0.03
        ac = R["splitAc"]
        rounded_box(p, M.ac_unit, (0.105, ac["y"], ac["z"]), (0.21, 0.28, 0.85), 0.03, seg=2)
        box(p, M.plastic, (0.2, ac["y"] - 0.13, ac["z"] - 0.38), (0.212, ac["y"] - 0.1, ac["z"] + 0.38))
        box(p, M.white_laminate, (0, ac["y"] - 0.05, ac["z"] + 0.52), (0.03, ac["y"] + 0.05, ac["z"] + 0.62))  # socket box

        dk, lt, ld = part(f"{cid}_Desks", "Cabins"), part(f"{cid}_DeskProps", "Cabins"), part(f"{cid}_Lights", "Cabins")
        h, t = S["desk"]["height"], DESK_TOP_T
        yu = h - t
        for d in (d for d in DER["teamDesks"] if d["cabin"] == c["id"]):
            rr, n = d["rect"], d["seats"]
            x0, x1, z0, z1 = rr["x0"], rr["x1"], rr["z0"], rr["z1"]
            uw = (x1 - x0) / n
            north = d["wall"] == "north"
            front = z1 if north else z0  # the sitter's edge
            inward = 1 if north else -1  # from the wall towards the room
            for i in range(n):  # one desk per seat, butted together
                a, b = x0 + i * uw + 0.0015, x0 + (i + 1) * uw - 0.0015
                soft_slab(dk, M.white_laminate, a, b, z0, z1, yu, radii=(0.012,) * 4, edge=0.003)
                for z in (z0 + 0.06, z1 - 0.06):
                    box(dk, M.white_laminate, (a + 0.06, yu - 0.045, z - 0.015), (b - 0.06, yu, z + 0.015))
                for x, lean in ((a + 0.07, -0.05), (b - 0.07, 0.05)):  # legs splay out towards the desk ends
                    for z in (z0 + 0.06, z1 - 0.06):
                        slanted_leg(dk, M.white_laminate, (x, z), (x + lean, z), yu, size=(0.07, 0.035), size_bottom=(0.06, 0.03))
                xm = (a + b) / 2
                if d["monitors"]:  # keyboard, mouse pad, glass bottle
                    box_c(lt, M.plastic, (xm - 0.05, h + 0.01, front - inward * 0.2), (0.44, 0.02, 0.14))
                    box_c(lt, M.plastic, (xm + 0.3, h + 0.002, front - inward * 0.2), (0.3, 0.004, 0.24))
                    cylinder(lt, M.glass, (b - 0.12, h + 0.14, (z0 + z1) / 2 - inward * 0.12), 0.28, 0.035, seg=12)
                else:  # open laptop, screen away from the sitter; blue bottle by the wall on every other desk
                    with frame((xm, h, front - inward * 0.3), ry=0.0 if not north else math.pi):
                        box(lt, M.laptop, (-0.16, 0, -0.11), (0.16, 0.012, 0.11))
                        with frame((0, 0.012, 0.11), rx=math.radians(15)):
                            box(lt, M.laptop, (-0.16, 0, 0), (0.16, 0.21, 0.006))
                            box(lt, M.laptop_screen, (-0.15, 0.01, -0.001), (0.15, 0.2, 0.0))
                    if i % 2 == 0:
                        wall_edge = z0 if north else z1
                        bx, bz = a + 0.15, wall_edge + inward * 0.12
                        mon = R.get("ultrawide")
                        if mon and abs(bx - mon["x"]) < 0.36 and abs(bz - mon["z"]) < 0.15:  # keep clear of the monitor
                            bx = b - 0.15
                        cylinder(lt, M.bottle_blue, (bx, h + 0.13, bz), 0.26, 0.035, seg=12)
            if R.get("lights", "walls") != "walls":
                continue
            # black linear light hung tight against this side wall
            zc, y = faces[d["wall"]] + inward * 0.06, S["lightY"]
            xa, xb = max(x0, 0.4) + 0.3, x1 - 0.3
            box(ld, M.frame, (xa, y, zc - 0.03), (xb, y + 0.07, zc + 0.03))
            box(ld, M.led_white, (xa + 0.01, y - 0.002, zc - 0.022), (xb - 0.01, y, zc + 0.022))
            for x in (xa + 0.2, xb - 0.2):
                cylinder(ld, M.frame, (x, (y + 0.07 + CH - bd) / 2, zc), CH - bd - y - 0.07, 0.0015, seg=6)
            ANCHORS["team_lights"].append(((xa + xb) / 2, y - 0.01, zc, xb - xa))

        if R.get("lights") == "centre":  # one suspended linear light over the middle table
            ds = [d["rect"] for d in DER["teamDesks"] if d["cabin"] == c["id"]]
            xa, xb = min(r_["x0"] for r_ in ds) + 0.15, max(r_["x1"] for r_ in ds) - 0.15
            zc, y = (min(r_["z0"] for r_ in ds) + max(r_["z1"] for r_ in ds)) / 2, S["lightY"] + 0.05
            box(ld, M.frame, (xa, y, zc - 0.03), (xb, y + 0.07, zc + 0.03))
            box(ld, M.led_white, (xa + 0.01, y - 0.002, zc - 0.022), (xb - 0.01, y, zc + 0.022))
            for x in (xa + 0.25, xb - 0.25):
                cylinder(ld, M.frame, (x, (y + 0.07 + CH) / 2, zc), CH - y - 0.07, 0.0015, seg=6)
            ANCHORS["team_lights"].append(((xa + xb) / 2, y - 0.01, zc, xb - xa))

        fx = part(f"{cid}_Fixtures", "Cabins")
        if R.get("ultrawide"):  # 24" curved LG UltraWide (founders video): screen faces local +z, nothing else
            uw = R["ultrawide"]
            with frame((uw["x"], h, uw["z"]), ry=facing_ry(uw["facingDeg"])):
                ultrawide_monitor(fx)
        if R.get("glassWriting"):  # marker flowchart on the room side of the glass front
            gw, xg = R["glassWriting"], GRID["cabinsEast"] - GLASS_T / 2
            gk, rg = part(f"{cid}_GlassWriting", "Cabins"), rng(57)
            y = gw["top"]
            while y > gw["bottom"]:
                z = gw["z0"] + rg() * 0.08
                while z < gw["z1"] - 0.05:
                    ln = min(0.03 + rg() * 0.13, gw["z1"] - z)
                    box(gk, M.plastic, (xg - 0.0012, y - 0.003 - rg() * 0.005, z), (xg, y + 0.002, z + ln))
                    z += ln + 0.025 + rg() * 0.05
                    if rg() < 0.3:
                        break
                if rg() < 0.35:  # flowchart node
                    with frame((xg - 0.0006, y - 0.03, gw["z0"] + rg() * (gw["z1"] - gw["z0"])), rz=math.pi / 2):
                        torus(gk, M.plastic, (0, 0, 0), 0.03, 0.0025, seg=16, tube=3)
                y -= 0.07 + rg() * 0.04
        if R.get("tv"):  # wall TV on the north wall, cable down to the desk, photos beside it
            tv, zn0 = R["tv"], faces["north"]
            box(fx, M.plastic, (tv["x0"], tv["bottom"], zn0), (tv["x1"], tv["top"], zn0 + 0.045))
            box(fx, M.tv_screen, (tv["x0"] + 0.012, tv["bottom"] + 0.012, zn0 + 0.045), (tv["x1"] - 0.012, tv["top"] - 0.012, zn0 + 0.046))
            cylinder(fx, M.plastic, (tv["x1"] - 0.3, (h + tv["bottom"]) / 2, zn0 + 0.02), tv["bottom"] - h, 0.003, seg=6)
            for k, ph in enumerate(R.get("photos", [])):
                box(fx, M.white_laminate, (ph["x"] - ph["w"] / 2, ph["y"] - ph["h"] / 2, zn0), (ph["x"] + ph["w"] / 2, ph["y"] + ph["h"] / 2, zn0 + 0.002))
                box(fx, M.photo[k % len(M.photo)], (ph["x"] - ph["w"] / 2 + 0.012, ph["y"] - ph["h"] / 2 + 0.03, zn0 + 0.002),
                    (ph["x"] + ph["w"] / 2 - 0.012, ph["y"] + ph["h"] / 2 - 0.012, zn0 + 0.0025))
        if R.get("beanBag"):  # seat towards the room (east)
            bb = R["beanBag"]
            bean_bag(part(f"{cid}_BeanBag", "Cabins"), M.leather_brown, (bb["x"], 0, bb["z"]), bb["radius"], ry=math.pi / 2)
        if R.get("cabinet"):  # dark wood pedestal with a red helmet on top
            cb = R["cabinet"]
            box(fx, M.dark_wood, (cb["x0"], 0.02, cb["z0"]), (cb["x1"], cb["height"], cb["z1"]))
            for yd in (cb["height"] * 0.36, cb["height"] * 0.68):
                box(fx, M.frame, (cb["x0"] + 0.01, yd - 0.002, cb["z0"] - 0.001), (cb["x1"] - 0.01, yd + 0.002, cb["z0"]))
            cylinder(fx, M.steel, (cb["x1"] - 0.06, cb["height"] - 0.08, cb["z0"] - 0.004), 0.008, 0.008, seg=8)
            hx, hz = (cb["x0"] + cb["x1"]) / 2, (cb["z0"] + cb["z1"]) / 2
            with frame((hx, cb["height"] + 0.13, hz), scale=(1.0, 0.92, 1.12)):
                sphere(fx, M.helmet_red, (0, 0, 0), 0.14, seg=20, rings=12)
            box_c(fx, M.cctv, (hx, cb["height"] + 0.12, hz - 0.13), (0.18, 0.08, 0.04))


def sofa(p, mat, legs_mat, width, depth):
    """Three-seat fabric sofa, front faces local +z, centred on the local origin."""
    hw, hd = width / 2, depth / 2
    rounded_box(p, mat, (0, 0.19, 0), (width, 0.24, depth), 0.04, seg=2)  # base
    sw = (width - 0.28) / 3
    for i in range(3):
        x = -hw + 0.14 + sw * (i + 0.5)
        rounded_box(p, mat, (x, 0.38, 0.06), (sw - 0.01, 0.15, depth - 0.18), 0.05, seg=3)  # seat cushion
        with frame((x, 0.62, -hd + 0.14), rx=-0.12):
            rounded_box(p, mat, (0, 0, 0), (sw - 0.01, 0.42, 0.17), 0.06, seg=3)  # back cushion
    rounded_box(p, mat, (0, 0.55, -hd + 0.06), (width, 0.48, 0.12), 0.04, seg=2)  # back frame
    for s_ in (-1, 1):
        rounded_box(p, mat, (s_ * (hw - 0.07), 0.45, 0), (0.14, 0.34, depth), 0.04, seg=2)  # arms
        for zz in (-hd + 0.08, hd - 0.08):
            cylinder(p, legs_mat, (s_ * (hw - 0.08), 0.035, zz), 0.07, 0.02, seg=8)


def softbox_light(p, pos, facing):
    """Octagonal softbox on a black tripod stand (photo / video light), diffuser faces local +z."""
    with frame(pos, ry=facing_ry(facing)):
        for k in range(3):
            a = k * 2 * math.pi / 3
            with frame((math.cos(a) * 0.17, 0.37, math.sin(a) * 0.17), ry=-a, rz=-math.atan(0.35 / 0.75)):
                cylinder(p, M.frame, (0, 0, 0), 0.83, 0.011, seg=8)
        cylinder(p, M.frame, (0, 1.12, 0), 0.86, 0.013, seg=10)
        with frame((0, 1.55, 0), rx=math.pi / 2 - 0.1):
            cylinder(p, M.frame, (0, 0, 0), 0.3, 0.42, 0.07, seg=8)  # black cone, wide end towards +z
            cylinder(p, M.diffuser, (0, 0.152, 0), 0.006, 0.415, seg=8)


def build_actors_studio():
    """Actors room = recording studio (client video): pyramid acoustic foam, OSB board bands, white wall with
    an OSB wainscot by the door, grey sofa, black bean bag, softbox light by the window, split AC on the wall."""
    S = LAYOUT["actorsStudio"]
    cab = next(c for c in LAYOUT["cabins"] if c["kind"] == "studio")
    z0, z1, x1 = cab["z0"], cab["z1"], GRID["cabinsEast"] - PROFILE_DEPTH / 2
    ft, fd, osb_t = S["foamTop"], S["foamDepth"], 0.012
    win = next(o for o in next(w for w in LAYOUT["walls"] if w["id"] == "west")["openings"] if z0 < o["from"] < z1)
    wz0, wz1, wy0, wy1 = win["from"], win["to"], win.get("bottom", 0.9), win.get("top", 2.3)
    foam, osb = part("Studio_Foam", "Cabins"), part("Studio_OSB", "Cabins")
    # west (window) wall: foam below 2 m around the window, OSB above
    zg = z0 + PROFILE_DEPTH / 2  # clear of the glass divider
    for a, b, y0, y1 in ((zg, wz0, 0, ft), (wz1, z1 - INT / 2, 0, ft), (wz0, wz1, 0, wy0 - 0.03)):
        box(foam, M.foam, (0, y0, a), (fd, y1, b))
    for a, b, y0 in ((zg, wz0, ft), (wz1, z1 - INT / 2, ft), (wz0, wz1, wy1)):
        box(osb, M.osb, (0, y0, a), (osb_t, CH, b))
    # north side: foam floor to ceiling over the glass divider
    box(foam, M.foam, (fd, 0, zg), (x1, CH - PROFILE, zg + fd))
    # glass front onto the corridor (client photo): foam behind the frosted film, OSB board above it;
    # the glass door stays clear
    if S.get("frontFoam"):
        front = next(g for g in LAYOUT["glass"] if g["id"] == cab["id"] + "-front")
        dz = front["from"][1] + front["door"]["from"] - PROFILE / 2
        box(foam, M.foam, (x1 - fd, 0, zg + fd), (x1, ft, dz))
        box(osb, M.osb, (x1 - osb_t, ft, zg + fd), (x1, CH - PROFILE, dz))
    # south wall: foam + OSB to the west, white wall with an OSB wainscot and black trim by the door
    zs, sx = z1 - INT / 2, S["southSplitX"]
    box(foam, M.foam, (fd, 0, zs - fd), (sx, ft, zs))
    box(osb, M.osb, (0, ft, zs - osb_t), (sx, CH, zs))
    box(osb, M.osb, (sx, 0, zs - osb_t), (x1, S["wainscotTop"], zs))
    box(osb, M.frame, (sx, S["wainscotTop"], zs - osb_t - 0.004), (x1, S["wainscotTop"] + 0.02, zs))

    furn = part("Studio_Furniture", "Cabins")
    f = S["sofa"]
    with frame(((f["x0"] + f["x1"]) / 2, 0, (f["z0"] + f["z1"]) / 2), ry=facing_ry(180)):
        sofa(furn, M.sofa_fabric, M.frame, f["x1"] - f["x0"], f["z1"] - f["z0"])
    bb = S["beanBag"]  # slumped black leather sack in the corner, seat towards the room (north-east)
    bean_bag(part("Studio_BeanBag", "Cabins"), M.leather_bag, (bb["x"], 0, bb["z"]), bb["radius"], ry=3 * math.pi / 4)
    sb = S["softbox"]
    softbox_light(furn, (sb["x"], 0, sb["z"]), sb["facingDeg"])
    # split AC on the window wall, on the OSB band
    ac = S["splitAc"]
    rounded_box(furn, M.ac_unit, (osb_t + 0.105, ac["y"], ac["z"]), (0.21, 0.28, 0.85), 0.03, seg=2)
    box(furn, M.plastic, (osb_t + 0.2, ac["y"] - 0.13, ac["z"] - 0.38), (osb_t + 0.212, ac["y"] - 0.1, ac["z"] + 0.38))


def build_workspace():
    """4-seat bench desks as in the office video: glossy deep green top with rounded corners and soft edges,
    white steel frame with a centre cable riser, slanted flat white legs, one cream frosted divider per facing
    seat pair on two cream wedge clips, and a white cable grommet at every seat."""
    B = LAYOUT["bench"]
    h, t, sw = B["height"], DESK_TOP_T, B["seatWidth"]
    rects = {r["id"]: r for r in DER["benchRects"]}
    for b in LAYOUT["benches"]:
        r = rects[b["id"]]
        p = part("Bench_" + b["id"].replace("-", "").upper(), "Workspace")
        cx = b["center"][0]
        x0, x1, z0, z1 = r["x0"], r["x1"], r["z0"], r["z1"]
        zm, yu = (z0 + z1) / 2, h - t  # underside of the top
        soft_slab(p, M.green_table, x0, x1, z0, z1, yu)
        # frame: side rails, end rails, centre cable beam, cable riser
        for x in (x0 + 0.08, x1 - 0.08):
            box(p, M.white_laminate, (x - 0.02, yu - 0.05, z0 + 0.15), (x + 0.02, yu, z1 - 0.15))
        for z in (z0 + 0.15, z1 - 0.15):
            box(p, M.white_laminate, (x0 + 0.06, yu - 0.05, z - 0.025), (x1 - 0.06, yu, z + 0.025))
        box(p, M.white_laminate, (cx - 0.04, yu - 0.06, z0 + 0.15), (cx + 0.04, yu, z1 - 0.15))
        box(p, M.white_laminate, (cx - 0.05, 0.36, zm - 0.06), (cx + 0.05, yu - 0.06, zm + 0.06))
        box(p, M.white_laminate, (cx - 0.035, 0, zm - 0.035), (cx + 0.035, 0.36, zm + 0.035))
        # legs lean outwards towards the bench ends
        for x in (x0 + 0.08, x1 - 0.08):
            slanted_leg(p, M.white_laminate, (x, z0 + 0.15), (x, z0 + 0.05), yu)
            slanted_leg(p, M.white_laminate, (x, z1 - 0.15), (x, z1 - 0.05), yu)
        # divider + clips per facing seat pair, grommet per seat
        pw = sw - 0.06
        outline, _ = rounded_rect(pw, 0.36, 0.04, 0.004, n=6)
        for i in range(b["seatsPerSide"]):
            zs = z0 + sw * (i + 0.5)
            with frame((cx, h + 0.025, zs)):
                panel(p, M.desk_screen, outline, 0.01)
            for s in (-1, 1):
                wedge(p, M.divider_clip, (cx, h, zs + s * (pw / 2 - 0.1)), 0.05, 0.065, 0.03)
            grommet(p, cx - 0.13, zs - (pw / 2 - 0.1), h)  # west seat: on the sitter's left
            grommet(p, cx + 0.13, zs + (pw / 2 - 0.1), h)  # east seat


def build_planter():
    """Central planter workstation: white-bordered planter full of greenery, green tables on all four sides."""
    P = LAYOUT["planterWorkstation"]
    pl, T = P["planter"], DER["planterTables"]
    h, t, rw = LAYOUT["bench"]["height"], DESK_TOP_T, pl["rimWidth"]
    R = DESK_CORNER_R
    tb = part("Planter_Tables", "Planter")
    soft_slab(tb, M.green_table, T["x0"], T["x1"], T["z0"], pl["z0"], h - t, radii=(R, R, 0, 0))
    soft_slab(tb, M.green_table, T["x0"], T["x1"], pl["z1"], T["z1"], h - t, radii=(0, 0, R, R))
    soft_slab(tb, M.green_table, T["x0"], pl["x0"], pl["z0"], pl["z1"], h - t, radii=(0, 0, 0, 0))
    soft_slab(tb, M.green_table, pl["x1"], T["x1"], pl["z0"], pl["z1"], h - t, radii=(0, 0, 0, 0))
    mx, yu = (T["x0"] + T["x1"]) / 2, h - t
    # slanted legs: corners lean out diagonally, the two south middle legs lean south
    for (x, z, dx, dz) in ((T["x0"] + 0.1, T["z0"] + 0.1, -1, -1), (T["x1"] - 0.1, T["z0"] + 0.1, 1, -1),
                           (T["x0"] + 0.1, T["z1"] - 0.1, -1, 1), (T["x1"] - 0.1, T["z1"] - 0.1, 1, 1),
                           (mx - 0.9, T["z1"] - 0.1, 0, 1), (mx + 0.9, T["z1"] - 0.1, 0, 1)):
        slanted_leg(tb, M.white_laminate, (x, z), (x + dx * 0.06, z + dz * 0.06), yu, size=(0.05, 0.05), size_bottom=(0.04, 0.04))
    bx = part("Planter_Box", "Planter")
    rh = pl["rimHeight"]
    box(bx, M.planter_rim, (pl["x0"], 0, pl["z0"]), (pl["x1"], rh, pl["z0"] + rw))
    box(bx, M.planter_rim, (pl["x0"], 0, pl["z1"] - rw), (pl["x1"], rh, pl["z1"]))
    box(bx, M.planter_rim, (pl["x0"], 0, pl["z0"]), (pl["x0"] + rw, rh, pl["z1"]))
    box(bx, M.planter_rim, (pl["x1"] - rw, 0, pl["z0"]), (pl["x1"], rh, pl["z1"]))
    box(bx, M.soil, (pl["x0"] + rw, 0, pl["z0"] + rw), (pl["x1"] - rw, rh - 0.08, pl["z1"] - rw))
    # as in the client videos: mostly soil, one big leafy plant towards the east end, a few small ones
    gp, y0 = part("Planter_Greenery", "Planter"), rh - 0.08
    greenery(gp, None, pl["x1"] - rw - 0.95, pl["x1"] - rw - 0.1, pl["z0"] + rw, pl["z1"] - rw, y0, seed=7, bush_h=(0.3, 0.35))
    for i, fx in enumerate((0.25, 0.55, 0.8)):
        x = pl["x0"] + rw + fx * (pl["x1"] - pl["x0"] - 2 * rw - 1.0)
        z = pl["z0"] + rw + (0.3 if i % 2 else 0.65) * (pl["z1"] - pl["z0"] - 2 * rw)
        greenery(gp, None, x - 0.12, x + 0.12, z - 0.12, z + 0.12, y0, seed=31 + i, bush_h=(0.04, 0.08))


def build_decor():
    """Walkthrough video: leaf mural on the washroom's north wall and the bulkhead above the wooden
    decor shelf that closes the eating area; whiteboard + white table on the north wall."""
    mu, sh = LAYOUT["mural"], LAYOUT["decorShelf"]
    width = mu["x1"] - mu["x0"]

    def mural_uv(x, y):
        return ((x - mu["x0"]) / width, y / CH)

    # bulkhead above the shelf, then the mural on its face and on the washroom wall
    bulk = part("Mural_Bulkhead", "Workspace")
    box(bulk, M.wall, (GRID["eatingWest"], sh["height"], GRID["serviceNorth"] - INT / 2), (sh["x1"], CH, GRID["serviceNorth"] + INT / 2))
    mp = part("Mural", "Workspace")
    for x0, x1, y0, z in ((GRID["eatingWest"], sh["x1"], sh["height"], sh["z0"] - 0.002),
                          (GRID["serviceWest"] + INT / 2, mu["x1"], 0.0, mu["z"] - INT / 2 - 0.002)):
        quad(mp, M.mural, [(x0, y0, z), (x1, y0, z), (x1, CH, z), (x0, CH, z)], (0, 0, -1),
             uv=[mural_uv(x0, y0), mural_uv(x1, y0), mural_uv(x1, CH), mural_uv(x0, CH)])

    # open wooden shelf: three columns with staggered shelves, decor on top
    p = part("Decor_Shelf", "Eating")
    x0, x1, z0, z1, H, t = sh["x0"], sh["x1"], sh["z0"], sh["z1"], sh["height"], 0.028
    cols = [x0 + (x1 - x0) * f for f in (0.0, 0.36, 0.64, 1.0)]
    for x in cols:
        box(p, M.shelf_wood, (min(max(x - t / 2, x0), x1 - t), 0, z0), (min(max(x - t / 2, x0), x1 - t) + t, H, z1))
    box(p, M.shelf_wood, (x0, H - t, z0), (x1, H, z1))
    box(p, M.shelf_wood, (x0, 0, z0), (x1, 0.08, z1))
    levels = ((0.45, 0.95, 1.45, 1.95), (0.62, 1.12, 1.6, 2.02), (0.38, 0.84, 1.32, 1.82))
    for c, ys in enumerate(levels):
        for y in ys:
            box(p, M.shelf_wood, (cols[c] + t / 2, y, z0), (cols[c + 1] - t / 2, y + t, z1))
    zc = (z0 + z1) / 2
    deco = part("Decor_Items", "Eating")
    mid = [(cols[i] + cols[i + 1]) / 2 for i in range(3)]

    def vase_with_flowers(x, y, h, seed):
        r = rng(seed)
        cylinder(deco, M.vase_dark, (x, y + h / 2, zc), h, 0.04, 0.05, seg=16)
        for _ in range(6):
            sphere(deco, M.flowers[int(r() * len(M.flowers))], (x + (r() - 0.5) * 0.12, y + h + 0.05 + r() * 0.08, zc + (r() - 0.5) * 0.1),
                   0.025 + r() * 0.015, seg=8, rings=6)

    vase_with_flowers(mid[2], levels[2][3] + t, 0.22, 3)
    vase_with_flowers(mid[0], levels[0][2] + t, 0.18, 5)
    cylinder(deco, M.vase_dark, (mid[1], levels[1][1] + t + 0.17, zc), 0.34, 0.035, 0.05, seg=16)  # tall black vase
    for i in range(5):  # white books
        box_c(deco, M.white_laminate, (mid[1] - 0.1 + i * 0.04, levels[1][2] + t + 0.11, zc), (0.03, 0.22, 0.17))
    potted_plant(deco, "deskSmall", (mid[0], levels[0][0] + t, zc), seed=11)
    potted_plant(deco, "desk", (mid[2], levels[2][1] + t, zc), seed=12)
    cylinder(deco, M.white_laminate, (mid[2] - 0.08, levels[2][0] + t + 0.08, zc), 0.16, 0.03, seg=12)  # sanitiser

    # north wall: whiteboard and white table
    wb, nt = LAYOUT["whiteboard"], LAYOUT["northTable"]
    p = part("Whiteboard", "Workspace")
    box(p, M.handle, (wb["x0"], wb["bottom"], 0), (wb["x1"], wb["top"], 0.022))
    box(p, M.whiteboard, (wb["x0"] + 0.02, wb["bottom"] + 0.02, 0), (wb["x1"] - 0.02, wb["top"] - 0.02, 0.025))
    p = part("North_Table", "Workspace")
    soft_slab(p, M.white_laminate, nt["x0"], nt["x1"], nt["z0"], nt["z1"], nt["height"] - DESK_TOP_T, radii=(0.02,) * 4, edge=0.004)
    for x in (nt["x0"] + 0.05, nt["x1"] - 0.05):
        for z in (nt["z0"] + 0.05, nt["z1"] - 0.05):
            cylinder(p, M.white_laminate, (x, (nt["height"] - DESK_TOP_T) / 2, z), nt["height"] - DESK_TOP_T, 0.018, seg=10)


def backpack(p, pos, ry, seed):
    """Black laptop backpack standing on the cupboards, leaning back against the wall: padded body,
    front pocket with a logo patch, top handle, red brand tag. Front faces local +z."""
    r = rng(seed)
    h = 0.42 + r() * 0.06
    with frame(pos, ry=ry):
        with frame(rx=-0.15 - r() * 0.1):
            rounded_box(p, M.bag, (0, h / 2, 0), (0.29, h, 0.13), 0.03, seg=2)
            rounded_box(p, M.bag, (0, h * 0.38, 0.075), (0.23, h * 0.46, 0.05), 0.02, seg=2)
            with frame((0, h, 0)):
                torus_half = [(0.035 * math.cos(a), 0.035 * math.sin(a) + 0.0, 0.0) for a in (0, math.pi / 4, math.pi / 2, 3 * math.pi / 4, math.pi)]
                for (ax, ay, _), (bx, by, _) in zip(torus_half, torus_half[1:]):
                    box(p, M.bag, (min(ax, bx) - 0.006, min(ay, by), -0.008), (max(ax, bx) + 0.006, max(ay, by) + 0.012, 0.008))
            with frame((0, h * 0.62, 0.0655), rx=math.pi / 2):
                cylinder(p, M.bag_logo, (0, 0, 0), 0.003, 0.03, seg=16)
            box_c(p, M.bag_tag, (0.07, h * 0.18, 0.1), (0.045, 0.012, 0.004))


def build_cupboards():
    """East wall: pillar between the windows and the low white cupboards either side of it, bags on top
    (client video)."""
    W, cb = OFFICE_W, LAYOUT["cupboards"]
    pl = LAYOUT["eastPillar"]
    p = part("East_Pillar", "Workspace")
    box(p, M.wall, (pl["x0"], 0, pl["z0"]), (pl["x1"], CH, pl["z1"]))
    box(p, M.skirting, (pl["x0"] - 0.012, 0, pl["z0"]), (pl["x0"], SKIRTING, pl["z1"]))
    c = part("East_Cupboards", "Workspace")
    x0, hgt = W - cb["depth"], cb["height"]
    for run in cb["runs"]:
        z0, z1 = run["z0"], run["z1"]
        box(c, M.frame, (x0 + 0.03, 0, z0 + 0.01), (W, 0.06, z1 - 0.01))  # recessed black plinth
        box(c, M.white_laminate, (x0 + 0.02, 0.06, z0), (W, hgt - 0.02, z1))  # carcass
        box(c, M.white_laminate, (x0 - 0.01, hgt - 0.02, z0), (W, hgt, z1))  # top
        n = max(1, round((z1 - z0) / cb["unitWidth"]))
        dw = (z1 - z0) / (n * 2)
        for k in range(n * 2):  # two doors per unit
            a, b = z0 + k * dw + 0.002, z0 + (k + 1) * dw - 0.002
            box(c, M.cupboard_door, (x0 - 0.002, 0.07, a), (x0 + 0.02, hgt - 0.03, b))
            if k % 2 == 0:  # small lock at the top of each unit
                with frame((x0 - 0.004, hgt - 0.08, b + 0.002), rz=math.pi / 2):
                    cylinder(c, M.plastic, (0, 0, 0), 0.006, 0.009, seg=10)
    bags = part("Backpacks", "Workspace")
    r = rng(5)
    for run in cb["runs"]:
        z = run["z0"] + 0.25
        while z < run["z1"] - 0.2:
            backpack(bags, (W - cb["depth"] / 2 + 0.02, cb["height"], z), -math.pi / 2 + (r() - 0.5) * 0.35, int(r() * 1000) + 1)
            z += 0.34 + r() * 0.22


def bar_stool(p, pos, ry):
    """Black leather bar stool with a low back, chrome column and round base (food area video); faces local +z."""
    with frame(pos, ry=ry):
        cylinder(p, M.chrome, (0, 0.012, 0), 0.024, 0.21, seg=24)
        cylinder(p, M.chrome, (0, 0.39, 0), 0.7, 0.024, seg=12)
        torus(p, M.chrome, (0, 0.3, 0), 0.16, 0.009, seg=20, tube=6)
        rounded_box(p, M.leather, (0, 0.77, 0.01), (0.42, 0.08, 0.4), 0.03, seg=2)
        with frame((0, 0.8, -0.19), rx=-0.12):
            rounded_box(p, M.leather, (0, 0.14, 0), (0.4, 0.22, 0.05), 0.02, seg=2)


def build_eating():
    """Food area (client video): patterned cement-tile floor, white quartz island with bar stools on the
    corridor side, three sage-green cone pendants, kitchenette along the washroom wall (navy cabinets, white
    top, green tile splashback with under-cabinet light, open shelf, sink, water dispenser, microwave, black
    under-counter fridge), white loft cabinet over the washroom door, stone-texture finish on the south wall."""
    E, EA = DER["eating"], LAYOUT["eatingArea"]
    c, k, I = E["counter"], E["kitchenette"], EA["island"]
    area = next(a for a in LAYOUT["areas"] if a["id"] == "eating")["rect"]
    rect_quad(part("Eating_Floor", "Eating"), M.cement_tile, area, 0.002, (0, 1, 0))

    # stone-texture finish on the south wall (both wall segments)
    st = part("Eating_StoneWall", "Eating")
    for x0, x1, z in ((GRID["eatingWest"], GRID["serviceWest"], GRID["receptionNorth"] - INT / 2 - 0.002),
                      (GRID["serviceWest"], GRID["washroomWest"] - INT / 2, GRID["receptionNorth"] - 0.002)):
        quad(st, M.stone, [(x0, 0, z), (x1, 0, z), (x1, CH, z), (x0, CH, z)], (0, 0, -1),
             uv=[(x0, 0), (x1, 0), (x1, CH), (x0, CH)])

    # white quartz island, overhanging on the stool side
    isl = part("Eating_Island", "Eating")
    h = I["height"]
    box(isl, M.quartz, (c["x0"] + I["overhang"], 0, c["z0"] + 0.02), (c["x1"] - 0.02, h - 0.04, c["z1"] - 0.02))
    soft_slab(isl, M.quartz, c["x0"], c["x1"], c["z0"], c["z1"], h - 0.04, t=0.04, radii=(0.012,) * 4, edge=0.004)
    sp = part("Eating_Stools", "Eating")
    for st_ in E["stools"]:
        bar_stool(sp, (st_["x"], 0, st_["z"]), facing_ry(-90))

    # pendants on a black ceiling bar
    pd = part("Eating_Pendants", "Eating")
    pz, px, pb = EA["pendants"]["z"], EA["pendants"]["x"], EA["pendants"]["bottomY"]
    box(pd, M.frame, (px - 0.02, CH - 0.03, pz[0] - 0.2), (px + 0.02, CH, pz[-1] + 0.2))
    ANCHORS["food_pendants"] = []
    for z in pz:
        cylinder(pd, M.plastic, (px, (CH - 0.03 + pb + 0.2) / 2, z), CH - 0.03 - pb - 0.2, 0.003, seg=6)
        cylinder(pd, M.shade_green, (px, pb + 0.1, z), 0.2, 0.035, 0.11, seg=24, bottom=False)
        cylinder(pd, M.led_warm, (px, pb + 0.012, z), 0.004, 0.09, seg=20)
        ANCHORS["food_pendants"].append((px, pb, z))

    # kitchenette against the washroom wall
    kp = part("Kitchenette", "Eating")
    x0, x1, z0, z1 = k["x0"], k["x1"], k["z0"], k["z1"]
    kh, fz1 = EA["kitchenette"]["height"], EA["fridge"]["z1"]
    box(kp, M.frame, (x0 + 0.05, 0, fz1), (x1, 0.1, z1))  # recessed plinth
    box(kp, M.cabinet_navy, (x0 + 0.02, 0.1, fz1), (x1, kh - 0.03, z1))
    n = max(1, round((z1 - fz1) / 0.55))
    dw = (z1 - fz1) / n
    for i in range(n):
        box(kp, M.cabinet_navy, (x0, 0.11, fz1 + i * dw + 0.002), (x0 + 0.02, kh - 0.04, fz1 + (i + 1) * dw - 0.002))
    box(kp, M.appliance_black, (x0 + 0.01, 0.0, z0 + 0.01), (x1, kh - 0.04, fz1 - 0.01))  # under-counter fridge
    box(kp, M.chrome, (x0 - 0.02, 0.45, fz1 - 0.07), (x0 + 0.01, 0.78, fz1 - 0.05))
    box(kp, M.white_laminate, (x0 - 0.02, kh - 0.03, z0), (x1, kh, z1))  # worktop
    zs = z1 - 0.45  # sink near the south end, tap against the wall
    box(kp, M.steel, (x0 + 0.08, kh, zs - 0.26), (x1 - 0.1, kh + 0.004, zs + 0.26))
    box(kp, M.sink_bowl, (x0 + 0.12, kh + 0.004, zs - 0.21), (x1 - 0.14, kh + 0.006, zs + 0.21))
    cylinder(kp, M.chrome, (x1 - 0.06, kh + 0.15, zs), 0.3, 0.014, seg=10)
    box(kp, M.chrome, (x1 - 0.22, kh + 0.28, zs - 0.012), (x1 - 0.06, kh + 0.3, zs + 0.012))
    box(kp, M.microwave, (x1 - 0.38, kh, z0 + 0.75), (x1 - 0.03, kh + 0.27, z0 + 1.2))
    box(kp, M.microwave_door, (x1 - 0.385, kh + 0.04, z0 + 0.79), (x1 - 0.38, kh + 0.24, z0 + 1.08))
    box(kp, M.appliance_black, (x1 - 0.36, kh, z0 + 1.35), (x1 - 0.03, kh + 0.48, z0 + 1.68))  # water dispenser
    cylinder(kp, M.cup_red, (x1 - 0.2, kh + 0.53, z0 + 1.5), 0.1, 0.04, 0.03, seg=14)
    cylinder(kp, M.bottle_blue, (x0 + 0.2, kh + 0.13, z0 + 1.8), 0.26, 0.035, seg=14)
    cylinder(kp, M.steel, (x0 + 0.3, kh + 0.08, z0 + 0.3), 0.16, 0.1, seg=18)  # pot on the fridge
    # green tile splashback, open shelf with jars + LED, navy upper cabinets
    quad(kp, M.green_tile, [(x1 - 0.002, kh, z0), (x1 - 0.002, kh, z1), (x1 - 0.002, 1.5, z1), (x1 - 0.002, 1.5, z0)], (-1, 0, 0),
         uv=[(z0, kh), (z1, kh), (z1, 1.5), (z0, 1.5)])
    box(kp, M.shelf_grey, (x1 - 0.3, 1.5, z0), (x1, 1.53, z1))
    box_c(kp, M.led_white, (x1 - 0.27, 1.495, (z0 + z1) / 2), (0.015, 0.006, z1 - z0 - 0.1))
    r = rng(9)
    zj = z0 + 0.15
    while zj < z1 - 0.15:
        hj = 0.08 + r() * 0.06
        cylinder(kp, M.jar, (x1 - 0.15, 1.53 + hj / 2, zj), hj, 0.04 + r() * 0.015, seg=12)
        zj += 0.14 + r() * 0.12
    box(kp, M.cabinet_navy, (x1 - 0.35, 1.72, z0), (x1, 2.42, z1))
    for i in range(round((z1 - z0) / 0.5)):
        zz = z0 + (i + 1) * (z1 - z0) / round((z1 - z0) / 0.5)
        box(kp, M.frame, (x1 - 0.352, 1.73, zz - 0.002), (x1 - 0.35, 2.41, zz + 0.002))
    ANCHORS["kitchen_led"] = ((x1 - 0.27, 1.48, (z0 + z1) / 2), z1 - z0)

    # white loft cabinet above the washroom door
    wd = LAYOUT["washroomDoor"]
    lf = part("Washroom_Loft", "Eating")
    xw = GRID["washroomWest"] - INT / 2
    box(lf, M.white_laminate, (xw - 0.06, wd["height"] + 0.06, wd["z0"] - 0.05), (xw, CH, wd["z1"] + 0.05))
    zc = (wd["z0"] + wd["z1"]) / 2
    box(lf, M.plastic, (xw - 0.062, wd["height"] + 0.08, zc - 0.002), (xw - 0.06, CH - 0.03, zc + 0.002))


# ---------------------------------------------------------------------------
# Colliders, lights, cameras
# ---------------------------------------------------------------------------
def build_colliders():
    """Invisible collision boxes (plan rectangles from the web app, full storey height)."""
    me = bpy.data.meshes.new("Col_Box")
    me.from_pydata([(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], [],
                   [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    for i, r in enumerate(DER["colliders"]):
        ob = bpy.data.objects.new(f"Col_{i:03d}", me)
        ob.location = ((r["x0"] + r["x1"]) / 2, -(r["z0"] + r["z1"]) / 2, CH / 2)
        ob.scale = (max(r["x1"] - r["x0"], 1e-3) / 2, max(r["z1"] - r["z0"], 1e-3) / 2, CH / 2)
        ob.display_type = "WIRE"
        ob.hide_render = True
        COLLS["Colliders"].objects.link(ob)
    COLLS["Colliders"].hide_render = True


def add_light(name, kind, pos, energy, color, aim=None, rot_z=0.0, **props):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = srgb(color)[:3]
    for k, v in props.items():
        setattr(ld, k, v)
    ob = bpy.data.objects.new(name, ld)
    ob.location = pos if isinstance(pos, Vector) else to_bl(pos)
    if aim is not None:
        target = aim if isinstance(aim, Vector) else to_bl(aim)
        ob.rotation_euler = (target - ob.location).to_track_quat("-Z", "Y").to_euler()
    else:
        ob.rotation_euler = (0.0, 0.0, rot_z)
    COLLS["Lights"].objects.link(ob)
    return ob


def build_lights():
    """Real fixtures as light sources (used for the preview renders and, later, the light bake)."""
    warm, neutral = COLORS["warmLight"], COLORS["neutralLight"]
    cfg = LAYOUT["ceiling"]
    for i, l in enumerate(cfg["linearLeds"] + ([] if REC.get("woodWall") else [REC["linearLed"]])):
        (ax, az), (bx, bz) = l["from"], l["to"]
        length = math.hypot(bx - ax, bz - az)
        add_light(f"Light_LED_{i + 1:02d}", "AREA", ((ax + bx) / 2, CH - 0.02, (az + bz) / 2), 30 * length, neutral,
                  rot_z=math.atan2(-(bz - az), bx - ax), shape="RECTANGLE", size=length, size_y=0.12)
    x0, x1 = GRID["corridorEast"], OFFICE_W
    for name, z0, z1 in (("North", 0.0, 5.2), ("South", 5.2, GRID["serviceNorth"])):
        add_light(f"Light_WorkspaceFill_{name}", "AREA", ((x0 + x1) / 2, CH - 0.05, (z0 + z1) / 2), 120, neutral,
                  shape="RECTANGLE", size=x1 - x0, size_y=z1 - z0)
    for i, (x, z) in enumerate(REC["downlights"]):
        add_light(f"Light_Downlight_{i + 1}", "SPOT", (x, CH - 0.03, z), 150, warm, aim=(x, 0, z),
                  spot_size=1.5, spot_blend=0.7, shadow_soft_size=0.05)
    for i, (x, y, z) in enumerate(ANCHORS["pendants"]):
        add_light(f"Light_Pendant_{i + 1}", "SPOT", (x, y, z), 25, warm, aim=(x, 0, z),
                  spot_size=1.24, spot_blend=0.8, shadow_soft_size=0.03)
    for i, (pos, aim) in enumerate(ANCHORS["redwall_spots"]):
        add_light(f"Light_RedWall_{i + 1}", "SPOT", pos, 40, warm, aim=aim, spot_size=1.4, spot_blend=0.7, shadow_soft_size=0.02)
    for i, (x, z) in enumerate(cfg["spherePendants"]):
        add_light(f"Light_Sphere_{i + 1}", "POINT", (x, cfg["sphereBottomY"] + 0.13, z), 25, "#fff3e0", shadow_soft_size=0.13)
    if "desk_glow" in ANCHORS:
        pos, width = ANCHORS["desk_glow"]
        add_light("Light_DeskGlow", "AREA", pos, 8, warm, rot_z=math.pi / 2, shape="RECTANGLE", size=width, size_y=0.03)
    ww = REC.get("woodWall")
    for i, (x1, cy, zl) in enumerate(ANCHORS.get("reception_leds", [])):
        add_light(f"Light_ReceptionLED_{i + 1}", "AREA", (x1 / 2, cy - 0.02, zl), 18 * x1 / 4,
                  neutral, rot_z=0.0, shape="RECTANGLE", size=x1, size_y=0.03)
        add_light(f"Light_ReceptionLEDWall_{i + 1}", "AREA", (0.04, (REC["desk"]["height"] + cy) / 2, zl), 10, neutral,
                  aim=(1.0, (REC["desk"]["height"] + cy) / 2, zl), shape="RECTANGLE", size=0.03,
                  size_y=cy - REC["desk"]["height"])
    for i, (x, y, z, length) in enumerate(ANCHORS.get("team_lights", [])):
        add_light(f"Light_TeamWall_{i + 1}", "AREA", (x, y, z), 22 * length, neutral, shape="RECTANGLE", size=length, size_y=0.05)
    if "reception_cove" in ANCHORS:  # faces up (tilted slightly north so the rectangle stays east-west)
        x1, y, z = ANCHORS["reception_cove"]
        add_light("Light_ReceptionCove", "AREA", (x1 / 2, y, z), 22 * x1 / 4, neutral, aim=(x1 / 2, y + 1.0, z - 0.25),
                  shape="RECTANGLE", size=x1, size_y=0.03)
    for i, (x, y, z) in enumerate(ANCHORS["food_pendants"]):
        add_light(f"Light_FoodPendant_{i + 1}", "SPOT", (x, y - 0.01, z), 25, warm, aim=(x, 0, z),
                  spot_size=1.3, spot_blend=0.8, shadow_soft_size=0.04)
    (kx, ky, kz), klen = ANCHORS["kitchen_led"]
    add_light("Light_KitchenLED", "AREA", (kx, ky, kz), 18, neutral, rot_z=math.pi / 2, shape="RECTANGLE", size=klen, size_y=0.05)
    sc = LAYOUT["smallCabin"]["table"]
    add_light("Light_SmallCabin", "AREA", (sc["x"] - 0.3, CH - 0.05, sc["z"] + 0.3), 25, neutral, shape="SQUARE", size=0.8)
    # late-afternoon sun from the west, through the cabin windows
    d = Vector((0.85, 0.25, -0.35)).normalized()
    sun = add_light("Light_Sun", "SUN", (OFFICE_W / 2, 6.0, OFFICE_L / 2), 2.5, "#ffe2c0", angle=math.radians(2))
    sun.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


CAMERAS = {
    "overview": dict(pos=LAYOUT["navigation"]["overviewCamera"]["position"],
                     target=LAYOUT["navigation"]["overviewCamera"]["target"],
                     fov=LAYOUT["navigation"]["overviewCamera"]["fov"], hide_ceiling=True),
    "dollhouse": dict(pos=(18.5, 22.0, 24.5), target=(6.6, 0.0, 9.7), fov=40, hide_ceiling=True),
    "entrance": dict(pos=(6.25, 1.6, 18.3), yaw=90, pitch=-4),
    "redwall": dict(pos=(4.9, 1.55, 18.9), yaw=35, pitch=-4),
    "corridor": dict(pos=(4.45, 1.6, 15.2), yaw=0, pitch=-3),
    "workspace": dict(pos=(4.45, 1.6, 10.0), yaw=-25, pitch=-6),
    "planter": dict(pos=(5.0, 1.6, 5.2), yaw=-90, pitch=-10),
    "chairs": dict(pos=(3.3, 1.25, 3.3), target=(1.85, 0.55, 2.0), fov=50),
    "desk": dict(pos=(9.4, 1.5, 7.6), target=(8.1, 0.72, 9.6), fov=50),
    "desk_legs": dict(pos=(9.6, 0.5, 7.9), target=(8.1, 0.45, 9.5), fov=55),
    "planter_south": dict(pos=(9.3, 1.5, 8.3), yaw=0, pitch=-12, fov=60),
    "planter_east": dict(pos=(12.1, 1.25, 5.2), yaw=90, pitch=-8, fov=60),
    "cupboards": dict(pos=(11.8, 1.5, 8.55), target=(12.9, 0.75, 3.2), fov=60),
    "cupboards_wide": dict(pos=(8.0, 1.6, 7.6), target=(12.6, 0.9, 4.2), fov=60),
    "cupboards_top": dict(pos=(9.3, 4.6, 5.6), target=(12.9, 0.5, 2.4), fov=55, hide_ceiling=True),
    "pan_south": dict(pos=(6.6, 1.25, 5.6), yaw=180, pitch=-4, fov=62),
    "pan_east": dict(pos=(6.6, 1.25, 5.6), yaw=-55, pitch=-4, fov=62),
    "pan_north": dict(pos=(6.6, 1.25, 5.6), yaw=15, pitch=-2, fov=62),
    "top": dict(pos=(9.2, 15.0, 5.4), target=(9.2, 0.0, 5.2), fov=50, hide_ceiling=True),
    "shelf_top": dict(pos=(8.9, 4.6, 7.4), target=(6.9, 0.4, 10.2), fov=55, hide_ceiling=True),
    "ai_gap": dict(pos=(9.6, 4.2, 6.4), target=(9.4, 0.3, 9.6), fov=60, hide_ceiling=True),
    "food": dict(pos=(4.6, 1.55, 13.7), target=(7.9, 1.0, 11.4), fov=62),
    "food_kitchen": dict(pos=(6.0, 1.5, 13.6), target=(8.39, 1.1, 11.6), fov=60),
    "food_top": dict(pos=(6.9, 5.0, 15.2), target=(6.9, 0.3, 12.2), fov=55, hide_ceiling=True),
    "small_cabin": dict(pos=(4.4, 1.5, 16.9), target=(6.6, 1.15, 14.5), fov=58),
    "actors": dict(pos=(3.35, 1.55, 13.55), target=(0.0, 1.35, 11.7), fov=68),
    "actors_sofa": dict(pos=(3.2, 1.45, 13.7), target=(1.5, 0.8, 10.6), fov=66),
    "actors_door": dict(pos=(0.6, 1.5, 11.9), target=(3.7, 1.2, 13.6), fov=66),
    "tech_door": dict(pos=(4.75, 1.5, 9.0), target=(0.0, 1.1, 8.3), fov=62),
    "tech_desks": dict(pos=(3.0, 1.5, 9.0), target=(0.6, 1.0, 7.2), fov=66),
    "tech_window": dict(pos=(2.7, 1.5, 8.5), target=(0.0, 1.45, 9.4), fov=66),
    "tech_south": dict(pos=(3.35, 1.5, 8.7), target=(0.4, 0.8, 10.2), fov=66),
    "tech_front": dict(pos=(0.9, 1.5, 8.9), target=(3.7, 1.5, 8.6), fov=70),
    "hr_tv": dict(pos=(2.6, 1.5, 2.6), target=(1.2, 1.2, 0.0), fov=66),
    "hr_window": dict(pos=(3.1, 1.5, 1.6), target=(0.0, 1.3, 1.9), fov=66),
    "hr_south": dict(pos=(3.2, 1.5, 1.2), target=(0.6, 0.9, 3.4), fov=66),
    "hr_door": dict(pos=(4.75, 1.5, 1.85), target=(0.0, 1.1, 1.6), fov=62),
    "hr_front": dict(pos=(0.9, 1.5, 1.7), target=(3.7, 1.4, 1.75), fov=70),
    "hr_beanbag": dict(pos=(2.2, 1.2, 1.9), target=(0.5, 0.3, 1.8), fov=55),
    "actors_beanbag": dict(pos=(1.9, 1.55, 12.3), target=(0.6, 0.25, 13.35), fov=55),
    "founders_door": dict(pos=(4.75, 1.5, 5.25), target=(0.0, 1.1, 5.0), fov=62),
    "founders_table": dict(pos=(3.35, 1.55, 6.1), target=(0.3, 0.8, 4.6), fov=68),
    "founders_window": dict(pos=(3.3, 1.5, 4.4), target=(0.0, 1.35, 5.6), fov=68),
    "founders_monitor": dict(pos=(1.75, 1.3, 6.35), target=(1.08, 0.95, 5.33), fov=55),
    "founders_monitor_back": dict(pos=(2.1, 1.35, 4.4), target=(1.08, 0.9, 5.4), fov=55),
    "founders_front": dict(pos=(0.6, 1.5, 5.6), target=(3.7, 1.6, 4.5), fov=70),
    "actors_front": dict(pos=(0.5, 1.5, 13.2), target=(3.7, 1.1, 11.0), fov=66),
    "actors_outside": dict(pos=(5.0, 1.6, 13.3), target=(3.7, 1.2, 11.6), fov=66),
    "actors_photo": dict(pos=(5.6, 1.45, 12.15), target=(3.7, 1.45, 12.15), fov=62),
    "reception_desk": dict(pos=(4.6, 1.5, 17.9), target=(0.4, 1.3, 17.4), fov=66),
    "reception_red": dict(pos=(4.9, 1.6, 18.9), target=(1.8, 1.2, 14.2), fov=66),
    "reception_window": dict(pos=(2.6, 1.55, 15.6), target=(4.8, 1.35, 19.4), fov=70),
    "reception_entrance": dict(pos=(2.6, 1.55, 17.0), target=(6.85, 1.3, 18.3), fov=66),
    "north": dict(pos=(4.6, 1.5, 11.0), yaw=0, pitch=-3, fov=60),
    "mural": dict(pos=(12.4, 1.6, 2.6), target=(6.6, 1.2, 10.3), fov=55),
    "shelf": dict(pos=(4.6, 1.5, 8.4), target=(6.1, 1.2, 10.4), fov=55),
}


def build_cameras():
    for name, c in CAMERAS.items():
        cd = bpy.data.cameras.new("Cam_" + camel(name))
        cd.sensor_fit = "VERTICAL"
        cd.angle_y = math.radians(c.get("fov", 55))
        cd.clip_start, cd.clip_end = 0.05, 200
        ob = bpy.data.objects.new("Cam_" + camel(name), cd)
        ob.location = to_bl(c["pos"])
        if "target" in c:
            ob.rotation_euler = (to_bl(c["target"]) - ob.location).to_track_quat("-Z", "Y").to_euler()
        else:
            ob.rotation_euler = (math.radians(90 + c["pitch"]), 0.0, math.radians(c["yaw"]))
        COLLS["Cameras"].objects.link(ob)


# ---------------------------------------------------------------------------
# Scene, render settings, viewport
# ---------------------------------------------------------------------------
def reset_scene():
    root = bpy.data.collections.get("Office")
    if root:
        for c in [root, *root.children_recursive]:
            for ob in list(c.objects):
                bpy.data.objects.remove(ob, do_unlink=True)
        for c in list(root.children_recursive):
            bpy.data.collections.remove(c)
        bpy.data.collections.remove(root)
    # Blender's untouched startup scene (default cube, light, camera)
    default = bpy.data.collections.get("Collection")
    if default and sorted(o.name for o in default.objects) == ["Camera", "Cube", "Light"]:
        for ob in list(default.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.collections.remove(default)
    for blocks in (bpy.data.meshes, bpy.data.curves, bpy.data.lights, bpy.data.cameras):
        for b in list(blocks):
            if b.users == 0:
                blocks.remove(b)
    COLLS.clear()
    PARTS.clear()
    ANCHORS.clear()
    root = bpy.data.collections.new("Office")
    bpy.context.scene.collection.children.link(root)
    COLLS["Office"] = root
    for name in COLLECTION_NAMES:
        c = bpy.data.collections.new(name)
        root.children.link(c)
        COLLS[name] = c


def setup_world():
    w = bpy.data.worlds.get("SW_World") or bpy.data.worlds.new("SW_World")
    bpy.context.scene.world = w
    if bpy.app.version < (5, 0, 0):
        w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground")
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    bg.inputs["Color"].default_value = srgb("#dbe7f3")  # daylight seen through the windows
    bg.inputs["Strength"].default_value = 1.0


def use_gpu():
    """Render Cycles on the Apple GPU (Metal) when available (`--cpu` on the command line forces the CPU)."""
    sc = bpy.context.scene
    if "--cpu" in sys.argv:
        sc.cycles.device = "CPU"
        return
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for dev in prefs.devices:
            dev.use = True
        sc.cycles.device = "GPU"
    except Exception:
        sc.cycles.device = "CPU"


def setup_render(samples=96):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    use_gpu()
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1600, 900
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX"
    sc.camera = bpy.data.objects.get("Cam_Entrance")


def setup_viewport():
    """Solid view with material colours and backface culling, so the ceiling is see-through from above."""
    office = bpy.context.scene.view_layers[0].layer_collection.children[COLLS["Office"].name]
    office.children[COLLS["Colliders"].name].hide_viewport = True
    for win in bpy.context.window_manager.windows:
        for area in win.screen.areas:
            if area.type != "VIEW_3D":
                continue
            sp = area.spaces.active
            sp.shading.type = "SOLID"
            sp.shading.color_type = "MATERIAL"
            sp.shading.show_backface_culling = True
            sp.clip_end = 500
            r3d = sp.region_3d
            r3d.view_perspective = "PERSP"
            r3d.view_location = (OFFICE_W / 2, -OFFICE_L / 2, 0.5)
            r3d.view_distance = 30
            r3d.view_rotation = Euler((math.radians(50), 0, math.radians(30))).to_quaternion()


def render_previews(names=("dollhouse", "entrance", "workspace"), samples=None):
    """Render the preview cameras to blender/renders/<name>.png; returns the file paths."""
    os.makedirs(RENDER_DIR, exist_ok=True)
    sc = bpy.context.scene
    use_gpu()
    if samples:
        sc.cycles.samples = samples
    ceiling = bpy.data.collections["Ceiling"]
    out = []
    for name in names:
        sc.camera = bpy.data.objects["Cam_" + camel(name)]
        ceiling.hide_render = CAMERAS[name].get("hide_ceiling", False)
        sc.render.filepath = os.path.join(RENDER_DIR, name + ".png")
        bpy.ops.render.render(write_still=True)
        out.append(sc.render.filepath)
    ceiling.hide_render = False
    return out


def build():
    global M
    t0 = time.time()
    reset_scene()
    M = make_materials()
    build_floors()
    build_walls()
    build_glass()
    build_outside()
    build_ceiling()
    build_reception()
    build_cabins()
    build_actors_studio()
    build_team_rooms()
    build_workspace()
    build_planter()
    build_decor()
    build_cupboards()
    build_eating()
    build_plants()
    for p in PARTS.values():
        ob = p.build()
        if ob and p.name in ("RedWall_Cushions", "SmallCabin_ChairFabric"):
            mod = ob.modifiers.new("Bevel", "BEVEL")
            mod.width, mod.segments, mod.limit_method = 0.025, 3, "ANGLE"
        if ob and p.name.endswith("_BeanBag"):  # relax the sack (no pinched pole), keeping its volume
            mod = ob.modifiers.new("Smooth", "LAPLACIANSMOOTH")
            mod.lambda_factor, mod.iterations, mod.use_volume_preserve = 0.3, 1, True
    build_instances()
    build_colliders()
    build_lights()
    build_cameras()
    setup_world()
    setup_render()
    try:
        setup_viewport()
    except Exception as e:  # headless: no windows
        print("viewport not set up:", e)

    meshes = [o for o in COLLS["Office"].all_objects if o.type == "MESH" and not o.name.startswith("Col_")]
    tris = 0
    for o in meshes:
        o.data.calc_loop_triangles()
        tris += len(o.data.loop_triangles)
    return (f"Office built in {time.time() - t0:.1f}s: {len(meshes)} mesh objects, {tris:,} triangles, "
            f"{len(DER['chairs'])} chairs, {len(COLLS['Lights'].objects)} lights, {len(DER['colliders'])} colliders")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []

    def arg(flag, default=None):
        return argv[argv.index(flag) + 1] if flag in argv and argv.index(flag) + 1 < len(argv) else default

    print(build())
    if "--render" in argv:
        views = arg("--render")
        names = views.split(",") if views and not views.startswith("--") else ("dollhouse", "entrance", "workspace")
        samples = int(arg("--samples", 0)) or None
        for f in render_previews(names, samples):
            print("rendered", f)
    if "--save" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(argv[argv.index("--save") + 1]))


if __name__ == "__main__":
    main()
