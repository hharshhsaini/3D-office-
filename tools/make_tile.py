"""
Paints one patterned cement floor tile (black / white geometric pattern of the food area, client video)
as a seamless texture: blender/textures/cement_tile.png, one tile = 0.2 m.

    python3 tools/make_tile.py
"""
import os

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "blender", "textures", "cement_tile.png")
N, SS = 512, 2
LIGHT, DARK, MID = (232, 229, 222), (58, 60, 63), (150, 150, 148)


def main():
    n = N * SS
    img = Image.new("RGB", (n, n), LIGHT)
    d = ImageDraw.Draw(img)
    c, w = n / 2, n * 0.035
    # quarter circles in the corners join into full circles across neighbouring tiles
    for cx, cy in ((0, 0), (n, 0), (0, n), (n, n)):
        r = n * 0.36
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=DARK, width=int(w))
        r2 = n * 0.2
        d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], fill=DARK)
    # diamond (four-pointed star) in the middle
    s = n * 0.3
    d.polygon([(c, c - s), (c + s * 0.35, c - s * 0.35), (c + s, c), (c + s * 0.35, c + s * 0.35),
               (c, c + s), (c - s * 0.35, c + s * 0.35), (c - s, c), (c - s * 0.35, c - s * 0.35)], fill=DARK)
    s2 = n * 0.09
    d.polygon([(c, c - s2), (c + s2, c), (c, c + s2), (c - s2, c)], fill=LIGHT)
    # thin grout line on the tile edge
    d.rectangle([0, 0, n - 1, n - 1], outline=MID, width=int(n * 0.006))
    img = img.filter(ImageFilter.GaussianBlur(0.8)).resize((N, N), Image.LANCZOS)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    img.save(OUT, optimize=True)
    print(f"wrote {OUT} ({N} x {N}px, one 0.2 m tile)")


if __name__ == "__main__":
    main()
