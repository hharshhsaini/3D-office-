"""
Textures for the Actors studio and the Tech room (client videos):
  blender/textures/foam_color.png, foam_normal.png  - black pyramid acoustic foam, one 0.5 m panel
                                                      (8 x 8 pyramids) per image, panel seams on the edges
  blender/textures/osb.png                          - OSB / oriented strand board, one 1.2 m repeat
  blender/textures/fabric.png                       - grey-beige woven acoustic fabric, one 0.2 m repeat
  blender/textures/carpet.png                       - dark grey carpet tile with green / yellow streaks, 0.5 m
  blender/textures/leather_black.png, leather_brown.png, leather_normal.png
                                                    - bean bag faux leather: pebbled grain, soft creases,
                                                      mottled tone (one tile = about 0.3 m of the bag)

    python3 tools/make_studio_textures.py
"""
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "blender", "textures")


def foam(n=512, cells=8, depth=0.04, panel=0.5):
    """Height field of pyramids -> colour (darker in the valleys) and an OpenGL-style normal map."""
    c = n // cells
    u = (np.arange(n) % c + 0.5) / c - 0.5  # -0.5 .. 0.5 inside each pyramid
    h = 1.0 - 2.0 * np.maximum(np.abs(u)[None, :], np.abs(u)[:, None])  # rows x cols, 1 at the apex
    h[:, :2] = h[:, -2:] = h[:2, :] = h[-2:, :] = 0.0  # panel seams
    metres_per_px = panel / n
    dh_dc = np.gradient(h, axis=1) * depth / metres_per_px
    dh_dr = np.gradient(h, axis=0) * depth / metres_per_px
    nrm = np.dstack([-dh_dc, dh_dr, np.ones_like(h)])  # rows go down, so +dh/drow points the normal up
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUT, "foam_normal.png"), optimize=True)
    base = np.array([46, 46, 48], dtype=float)
    shade = 0.55 + 0.45 * h
    col = np.clip(base[None, None, :] * shade[:, :, None], 0, 255).astype(np.uint8)
    Image.fromarray(col).save(os.path.join(OUT, "foam_color.png"), optimize=True)


def osb(n=1024, flakes=2600, seed=5):
    """Oriented strand board: tan base covered in overlapping wood flakes; tiles seamlessly."""
    rnd = random.Random(seed)
    img = Image.new("RGB", (n, n), (198, 152, 92))
    d = ImageDraw.Draw(img)
    palette = [(217, 169, 95), (184, 132, 63), (226, 184, 119), (168, 116, 47), (200, 150, 78), (232, 196, 140), (150, 102, 45)]
    for _ in range(flakes):
        x, y = rnd.uniform(0, n), rnd.uniform(0, n)
        length, width = rnd.uniform(18, 70), rnd.uniform(6, 22)
        a = rnd.uniform(-0.5, 0.5) + (0 if rnd.random() < 0.7 else 1.57)  # mostly one direction, like real OSB
        ca, sa = np.cos(a), np.sin(a)
        pts = [(-length / 2, -width / 2), (length / 2, -width / 2), (length / 2, width / 2), (-length / 2, width / 2)]
        col = rnd.choice(palette)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                d.polygon([(x + ox + px * ca - py * sa, y + oy + px * sa + py * ca) for px, py in pts], fill=col)
    img.filter(ImageFilter.GaussianBlur(0.6)).save(os.path.join(OUT, "osb.png"), optimize=True)


def fabric(n=512, threads=64, seed=9):
    """Basket-weave acoustic fabric: 2 x 2 blocks of threads alternating direction, speckled; tiles seamlessly."""
    rnd = np.random.default_rng(seed)
    c = n // threads  # px per thread
    y, x = np.mgrid[0:n, 0:n]
    ty, tx = y // c, x // c
    horiz = ((tx // 2 + ty // 2) % 2) == 0
    u = np.where(horiz, (y % c) / c, (x % c) / c)  # across the thread
    v = np.where(horiz, (x % (2 * c)) / (2 * c), (y % (2 * c)) / (2 * c))  # along the thread
    shade = 0.78 + 0.22 * np.sin(np.pi * u) * (0.85 + 0.15 * np.sin(np.pi * v))
    shade *= 0.93 + 0.07 * rnd.random((threads, threads))[ty, tx]
    base = np.array([182, 179, 166], dtype=float)
    col = base[None, None, :] * shade[:, :, None]
    specks = rnd.random((n, n)) < 0.012
    col[specks] *= 0.55
    Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.5)).save(os.path.join(OUT, "fabric.png"), optimize=True)


def carpet(n=512, seed=4):
    """Carpet tile (0.5 m): dark grey loop pile with short green and yellow-green streaks along one direction."""
    rnd = random.Random(seed)
    nz = np.random.default_rng(seed).random((n, n))
    base = 74 + 18 * nz
    img = Image.fromarray(np.dstack([base, base + 2, base + 2]).clip(0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    palette = [(118, 138, 58), (146, 158, 66), (96, 118, 52), (128, 128, 120)]
    for _ in range(900):
        x, y = rnd.uniform(0, n), rnd.uniform(0, n)
        length, col = rnd.uniform(6, 40), rnd.choice(palette)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                d.line([(x + ox, y + oy), (x + ox + length, y + oy + rnd.uniform(-1.5, 1.5))], fill=col, width=rnd.choice((1, 1, 2)))
    img.filter(ImageFilter.GaussianBlur(0.7)).save(os.path.join(OUT, "carpet.png"), optimize=True)


def leather(n=512, seed=12, strength=3.0):
    """Faux leather: pebbled grain + random soft creases as a height field -> normal map, and a mottled tone
    (darker in the creases) multiplied into black and brown colour maps. Tiles seamlessly."""
    rnd = random.Random(seed)
    rng_ = np.random.default_rng(seed)
    grain = np.array(Image.fromarray((rng_.random((n, n)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7)), dtype=float) / 255
    crease = Image.new("L", (n, n), 0)
    d = ImageDraw.Draw(crease)
    for _ in range(22):  # soft fabric folds: long wobbly strokes, mostly diagonal
        x, y = rnd.uniform(0, n), rnd.uniform(0, n)
        a, ln = rnd.uniform(-0.9, 0.9) + (0 if rnd.random() < 0.7 else 1.57), rnd.uniform(90, 230)
        pts = [(x + t * ln * np.cos(a) + 6 * np.sin(t * 5), y + t * ln * np.sin(a) + 6 * np.cos(t * 4)) for t in np.linspace(0, 1, 8)]
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                d.line([(px + ox, py + oy) for px, py in pts], fill=rnd.randint(90, 200), width=rnd.choice((4, 6, 8)))
    crease = np.array(crease.filter(ImageFilter.GaussianBlur(7.0)), dtype=float) / 255
    tone = np.array(Image.fromarray((rng_.random((n // 16, n // 16)) * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC), dtype=float) / 255
    h = 0.5 * grain - 0.8 * crease
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * strength
    nrm = np.dstack([-dx, dy, np.ones_like(h)])
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUT, "leather_normal.png"), optimize=True)
    shade = (0.86 + 0.14 * tone) * (1 - 0.18 * crease) * (0.95 + 0.05 * grain)
    for name, base in (("leather_black", (44, 44, 46)), ("leather_brown", (92, 52, 38))):
        col = np.clip(np.array(base, dtype=float)[None, None, :] * shade[:, :, None], 0, 255).astype(np.uint8)
        Image.fromarray(col).save(os.path.join(OUT, f"{name}.png"), optimize=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    foam()
    osb()
    fabric()
    carpet()
    leather()
    print("wrote foam_color.png, foam_normal.png, osb.png, fabric.png, carpet.png, leather_*.png in", OUT)


if __name__ == "__main__":
    main()
