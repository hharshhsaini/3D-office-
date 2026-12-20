"""
Paints the workspace leaf mural (teal wall, banana and monstera leaves, pink circles
with blue stripes, yellow shapes, white birds) as seen in the office walkthrough video.
Writes blender/textures/mural.png, mapped over x = MURAL.x0 .. MURAL.x1 and the full
ceiling height. Deterministic: the same picture every run.

    python3 tools/make_mural.py
"""
import json
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAYOUT = json.load(open(os.path.join(ROOT, "blender", "office-layout.json")))
OUT = os.path.join(ROOT, "blender", "textures", "mural.png")

WIDTH_M = LAYOUT["mural"]["x1"] - LAYOUT["mural"]["x0"]
HEIGHT_M = LAYOUT["shell"]["ceilingHeight"]
PX_PER_M = 300
SS = 2  # supersampling for smooth edges

TEAL_TOP, TEAL_BOTTOM = (166, 224, 214), (136, 209, 196)
LEAF_GREENS = [(47, 143, 91), (63, 162, 102), (31, 110, 70), (78, 170, 110), (40, 128, 84)]
VEIN = (24, 92, 58)
MIDRIB = (214, 200, 118)
PINK, STRIPE_BLUE = (243, 166, 160), (127, 196, 230)
YELLOWS = [(242, 196, 107), (245, 162, 93), (247, 214, 140)]
PALE_BLUE = (170, 214, 236)
WHITE = (246, 246, 242)


def main():
    rnd = random.Random(7)
    w, h = int(WIDTH_M * PX_PER_M * SS), int(HEIGHT_M * PX_PER_M * SS)
    s = PX_PER_M * SS  # pixels per metre
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)

    def Y(y_m):  # metres above the floor -> image row
        return h - y_m * s

    for row in range(h):  # vertical teal gradient
        t = row / h
        d.line([(0, row), (w, row)], fill=tuple(int(a + (b - a) * t) for a, b in zip(TEAL_TOP, TEAL_BOTTOM)))

    # pale blue blobs and pink striped circles behind the leaves
    for _ in range(int(WIDTH_M / 1.6)):
        cx, cy, r = rnd.uniform(0, WIDTH_M) * s, Y(rnd.uniform(0.8, 1.8)), rnd.uniform(0.45, 0.7) * s
        d.ellipse([cx - r * 1.3, cy - r, cx + r * 1.3, cy + r], fill=PALE_BLUE)
    for i in range(int(WIDTH_M / 2.2) + 1):
        cx = (i + 0.5) * WIDTH_M / (int(WIDTH_M / 2.2) + 1) * s + rnd.uniform(-0.3, 0.3) * s
        cy, r = Y(rnd.uniform(1.2, 1.7)), rnd.uniform(0.5, 0.75) * s
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=PINK)
        k = 0
        while k * 0.07 * s < 2 * r:  # horizontal blue stripes clipped to the circle
            yy = cy - r + k * 0.07 * s + 0.035 * s
            dx = math.sqrt(max(0.0, r * r - (yy - cy) ** 2))
            d.line([(cx - dx, yy), (cx + dx, yy)], fill=STRIPE_BLUE, width=int(0.028 * s))
            k += 1

    # yellow / orange half-discs at the base
    for _ in range(int(WIDTH_M / 1.2)):
        cx, r = rnd.uniform(0, WIDTH_M) * s, rnd.uniform(0.35, 0.65) * s
        d.pieslice([cx - r, Y(0) - r, cx + r, Y(0) + r], 180, 360, fill=rnd.choice(YELLOWS))

    def leaf(x0, y0, angle, length, width, color):
        """Banana leaf from its stem base (x0, y0) in pixels, pointing at `angle` (0 = straight up)."""
        ca, sa = math.cos(angle), math.sin(angle)

        def P(u, v):  # u along the leaf, v across
            return (x0 + u * sa + v * ca, y0 - u * ca + v * sa)

        stem = length * 0.25
        d.line([P(0, 0), P(stem, 0)], fill=VEIN, width=int(0.02 * s))
        n = 24
        edge_l, edge_r = [], []
        for i in range(n + 1):
            t = i / n
            half = width / 2 * math.sin(math.pi * t) ** 0.8
            u = stem + t * (length - stem)
            edge_l.append(P(u, -half))
            edge_r.append(P(u, half))
        d.polygon(edge_l + edge_r[::-1], fill=color)
        # side veins and the pale midrib
        for i in range(2, n - 1, 2):
            t = i / n
            u = stem + t * (length - stem)
            half = width / 2 * math.sin(math.pi * t) ** 0.8
            for side in (-1, 1):
                d.line([P(u, 0), P(u + half * 0.6, side * half * 0.92)], fill=VEIN, width=max(1, int(0.006 * s)))
        d.line([P(stem, 0), P(length * 0.97, 0)], fill=MIDRIB, width=int(0.012 * s))

    def monstera(cx, cy, r, color):
        d.ellipse([cx - r, cy - r * 0.9, cx + r, cy + r * 0.9], fill=color)
        for k in range(7):  # the leaf's slits, in background teal
            a = -math.pi * 0.85 + k * math.pi * 0.28
            d.line([(cx + math.cos(a) * r * 0.35, cy + math.sin(a) * r * 0.32), (cx + math.cos(a) * r * 1.05, cy + math.sin(a) * r)],
                   fill=TEAL_BOTTOM, width=int(0.035 * s))
        d.ellipse([cx - r * 0.12, cy - r * 0.1, cx + r * 0.12, cy + r * 0.1], fill=TEAL_BOTTOM)

    # leaf clusters rising from the floor across the whole wall
    clusters = int(WIDTH_M / 0.95) + 1
    for c in range(clusters):
        bx = (c + rnd.uniform(0.2, 0.8)) * WIDTH_M / clusters * s
        if rnd.random() < 0.45:
            monstera(bx + rnd.uniform(-0.3, 0.3) * s, Y(rnd.uniform(0.9, 1.5)), rnd.uniform(0.28, 0.4) * s, rnd.choice(LEAF_GREENS))
        for _ in range(rnd.randint(3, 5)):
            leaf(bx + rnd.uniform(-0.15, 0.15) * s, Y(0.0), rnd.uniform(-0.55, 0.55), rnd.uniform(1.4, 2.3) * s,
                 rnd.uniform(0.32, 0.5) * s, rnd.choice(LEAF_GREENS))

    # white birds in flight near the ceiling
    for _ in range(int(WIDTH_M / 0.9)):
        bx, by, sz = rnd.uniform(0.2, WIDTH_M - 0.2) * s, Y(rnd.uniform(2.25, 2.7)), rnd.uniform(0.12, 0.22) * s
        flip = rnd.choice((-1, 1))
        d.polygon([(bx, by), (bx - flip * sz, by - sz * 0.55), (bx - flip * sz * 0.35, by - sz * 0.05),
                   (bx + flip * sz * 0.9, by - sz * 0.7), (bx + flip * sz * 0.25, by + sz * 0.1)], fill=WHITE)

    img = img.filter(ImageFilter.GaussianBlur(0.6)).resize((w // SS, h // SS), Image.LANCZOS)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    img.save(OUT, optimize=True)
    print(f"wrote {OUT} ({img.width} x {img.height}px, {WIDTH_M:.2f} x {HEIGHT_M:.2f} m)")


if __name__ == "__main__":
    main()
