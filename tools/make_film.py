"""
Paints the frosted botanical glass film (client photo of the Actors room front: big olive-green monstera and
banana leaves printed on frosted glass) as an RGBA texture: blender/textures/botanical_film.png, one image =
2.4 m wide (repeats sideways) x 2.0 m tall (leaves in the lower part, plain frost above).

    python3 tools/make_film.py
"""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "blender", "textures", "botanical_film.png")
W, H, SS = 1536, 1280, 2
FROST = (226, 221, 215, 58)
BANANA = [(85, 96, 63, 235), (104, 113, 78, 235), (70, 82, 52, 240)]
MONSTERA = [(58, 72, 45, 240), (74, 88, 56, 240)]
VEIN = (196, 200, 172, 235)
CLEAR = (0, 0, 0, 0)


def main():
    rnd = random.Random(11)
    n, hh = W * SS, H * SS  # n = pixels across the 2.4 m width
    img = Image.new("RGBA", (n, hh), FROST)
    layer = Image.new("RGBA", (n, hh), CLEAR)
    d = ImageDraw.Draw(layer)
    w = max(1, int(n * 0.0025))

    def banana(x0, y0, angle, length, width, color):
        ca, sa = math.cos(angle), math.sin(angle)

        def P(u, v):
            return (x0 + u * sa + v * ca, y0 - u * ca + v * sa)

        stem = length * 0.35
        d.line([P(0, 0), P(stem, 0)], fill=color, width=int(n * 0.006))
        edge_l, edge_r = [], []
        for i in range(31):
            t = i / 30
            half = width / 2 * math.sin(math.pi * t) ** 0.7
            edge_l.append(P(stem + t * (length - stem), -half))
            edge_r.append(P(stem + t * (length - stem), half))
        d.polygon(edge_l + edge_r[::-1], fill=color)
        d.line([P(stem, 0), P(length * 0.98, 0)], fill=VEIN, width=w * 2)
        for i in range(2, 29):
            t = i / 30
            half = width / 2 * math.sin(math.pi * t) ** 0.7
            u = stem + t * (length - stem)
            for side in (-1, 1):
                d.line([P(u, 0), P(u + half * 0.35, side * half * 0.95)], fill=VEIN, width=w)

    def monstera(cx, cy, r, angle, color):
        ca, sa = math.cos(angle), math.sin(angle)

        def P(u, v):  # u along the leaf (away from the stem), v across
            return (cx + u * sa + v * ca, cy - u * ca + v * sa)

        outline = []
        for i in range(48):
            t = 2 * math.pi * i / 48
            rr = r * (1.0 - 0.18 * max(0.0, math.cos(t)) ** 8)  # notch where the stem joins
            outline.append(P(-rr * math.cos(t) * 0.95 + r * 0.05, rr * math.sin(t)))
        d.line([P(-r * 1.6, 0), P(-r * 0.85, 0)], fill=color, width=int(n * 0.006))
        d.polygon(outline, fill=color)
        d.line([P(-r * 0.85, 0), P(r * 0.9, 0)], fill=VEIN, width=w * 2)
        for k in range(1, 5):  # deep slits cut in from the edge on both sides
            u = -r * 0.62 + k * r * 0.32
            for side in (-1, 1):
                d.line([P(u, side * r * 0.3), P(u + r * 0.22, side * r * 1.05)], fill=CLEAR, width=int(n * 0.009))
        for k in range(1, 4):  # a few holes near the midrib
            u = -r * 0.45 + k * r * 0.32
            for side in (-1, 1):
                x, y = P(u, side * r * 0.42)
                d.ellipse([x - n * 0.007, y - n * 0.012, x + n * 0.007, y + n * 0.012], fill=CLEAR)

    # leaves rise from the bottom edge (y = hh is the floor end) up to ~1.6 m; copies at +-n tile sideways
    m = n / 2.4  # pixels per metre
    for ox in (-n, 0, n):
        r2 = random.Random(23)
        for _ in range(12):
            banana(r2.uniform(0, 1) * n + ox, hh + 0.02 * m, r2.uniform(-0.4, 0.4), r2.uniform(1.25, 1.75) * m,
                   r2.uniform(0.22, 0.3) * m, r2.choice(BANANA))
        for _ in range(10):
            monstera(r2.uniform(0, 1) * n + ox, hh - r2.uniform(0.45, 1.4) * m, r2.uniform(0.17, 0.24) * m,
                     r2.uniform(-1.1, 1.1), r2.choice(MONSTERA))
    rnd.random()
    img = Image.alpha_composite(img, layer).filter(ImageFilter.GaussianBlur(1.0)).resize((W, H), Image.LANCZOS)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    img.save(OUT, optimize=True)
    print(f"wrote {OUT} ({W} x {H}px RGBA, 2.4 m x 2.0 m)")


if __name__ == "__main__":
    main()
