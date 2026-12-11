"""Procedural art generator (Pillow) -- the 'similar solution' to ComfyUI for this game.

AI raster sprites scale poorly for crisp grid blocks and need multi-GB models,
so textures are generated procedurally at exact sizes. Re-run: python tools/generate_art.py
Outputs: assets/bg-nebula.png (1024x1024), assets/icon-512.png
"""
import math, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"
OUT.mkdir(exist_ok=True)
rng = random.Random(1337)

# --- Nebula background -------------------------------------------------------
W = H = 1024
img = Image.new("RGB", (W, H), (6, 4, 22))
px = img.load()
for y in range(H):
    for x in range(W):
        # deep-space gradient + soft colour clouds (cheap value-noise-ish sums)
        r = 8 + int(14 * math.exp(-(((x - 300) ** 2 + (y - 280) ** 2) / 220000))) \
              + int(10 * math.exp(-(((x - 760) ** 2 + (y - 720) ** 2) / 260000)))
        g = 6 + int(8 * math.exp(-(((x - 300) ** 2 + (y - 280) ** 2) / 220000))) \
              + int(16 * math.exp(-(((x - 720) ** 2 + (y - 240) ** 2) / 200000)))
        b = 26 + int(30 * math.exp(-(((x - 300) ** 2 + (y - 280) ** 2) / 220000))) \
              + int(36 * math.exp(-(((x - 760) ** 2 + (y - 720) ** 2) / 260000)))
        px[x, y] = (min(r, 255), min(g, 255), min(b, 255))
img = img.filter(ImageFilter.GaussianBlur(2))
d = ImageDraw.Draw(img, "RGBA")
for _ in range(700):  # stars
    x, y = rng.uniform(0, W), rng.uniform(0, H)
    s = rng.choice([1, 1, 1, 2, 2, 3])
    a = rng.randint(90, 255)
    col = rng.choice([(255, 255, 255), (170, 220, 255), (255, 214, 170), (255, 170, 230)])
    d.ellipse([x - s, y - s, x + s, y + s], fill=col + (a,))
    if s == 3:  # sparkle cross
        d.line([x - 7, y, x + 7, y], fill=col + (120,), width=1)
        d.line([x, y - 7, x, y + 7], fill=col + (120,), width=1)
img.save(OUT / "bg-nebula.png")

# --- App icon: bursting ball -------------------------------------------------
S = 512
icon = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(icon, "RGBA")
d.rounded_rectangle([16, 16, S - 16, S - 16], radius=110, fill=(24, 10, 54, 255), outline=(150, 90, 255, 255), width=10)
cx = cy = S // 2
for i in range(12):  # burst spikes
    a = 2 * math.pi * i / 12 + 0.13
    x1, y1 = cx + 92 * math.cos(a), cy + 92 * math.sin(a)
    x2, y2 = cx + 185 * math.cos(a), cy + 185 * math.sin(a)
    d.line([x1, y1, x2, y2], fill=(255, 205, 80, 255), width=26)
for r, col in [(105, (255, 150, 40, 255)), (88, (255, 190, 60, 255)), (62, (255, 235, 170, 255))]:
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)
d.ellipse([cx - 30, cy - 42, cx - 4, cy - 16], fill=(255, 255, 255, 180))
icon.save(OUT / "icon-512.png")
print("wrote", OUT / "bg-nebula.png", "and", OUT / "icon-512.png")
