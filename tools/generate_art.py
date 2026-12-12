"""Procedural art generator (Pillow) -- the 'similar solution' to ComfyUI for this game.

AI raster sprites scale poorly for crisp grid blocks and need multi-GB models,
so textures are generated procedurally at exact sizes. Re-run: python tools/generate_art.py
Outputs: assets/bg-nebula.png (2048x2048), assets/icon-512.png
Block tiles themselves are Blender-rendered (tools/blender_blocks.py).
"""
import math, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageChops

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"
OUT.mkdir(exist_ok=True)
rng = random.Random(20261212)

# --- Nebula background (2048) -------------------------------------------------
W = H = 2048
base = Image.new("RGB", (W, H), (5, 3, 18))
px = base.load()
for y in range(H):
    for x in range(W):
        r = 7 + int(10 * math.exp(-(((x - 600) ** 2 + (y - 520) ** 2) / 700000)))
        g = 5 + int(6 * math.exp(-(((x - 600) ** 2 + (y - 520) ** 2) / 700000))) \
              + int(12 * math.exp(-(((x - 1450) ** 2 + (y - 430) ** 2) / 600000)))
        b = 24 + int(34 * math.exp(-(((x - 600) ** 2 + (y - 520) ** 2) / 700000))) \
              + int(30 * math.exp(-(((x - 1550) ** 2 + (y - 1500) ** 2) / 800000))) \
              + int(18 * math.exp(-(((x - 400) ** 2 + (y - 1650) ** 2) / 500000)))
        px[x, y] = (min(r, 255), min(g, 255), min(b, 255))
base = base.filter(ImageFilter.GaussianBlur(3))

# layered nebula clouds (screen-blended blobs, several blur scales)
clouds = Image.new("RGB", (W, H), (0, 0, 0))
cd = ImageDraw.Draw(clouds)
palette = [(90, 40, 180), (150, 60, 200), (40, 90, 200), (200, 80, 160), (30, 160, 180), (120, 60, 220)]
for _ in range(90):
    cx, cy = rng.uniform(-100, W + 100), rng.uniform(-100, H + 100)
    r = rng.uniform(120, 520)
    col = rng.choice(palette)
    shade = tuple(int(c * rng.uniform(0.12, 0.4)) for c in col)
    cd.ellipse([cx - r, cy - r * rng.uniform(0.5, 0.9), cx + r, cy + r * rng.uniform(0.5, 0.9)], fill=shade)
clouds = clouds.filter(ImageFilter.GaussianBlur(60))
base = ImageChops.screen(base, clouds)
clouds2 = clouds.filter(ImageFilter.GaussianBlur(18))
base = ImageChops.screen(base, clouds2.point(lambda v: int(v * 0.55)))

d = ImageDraw.Draw(base, "RGBA")
# galaxy band (diagonal stream of faint points)
for i in range(900):
    t = rng.random()
    gx = int(t * W)
    gy = int(H * 0.82 - t * H * 0.62 + rng.gauss(0, 46))
    if 0 <= gy < H:
        s = rng.choice([1, 1, 2, 2, 3])
        a = rng.randint(25, 95)
        d.ellipse([gx - s, gy - s, gx + s, gy + s], fill=(190, 205, 255, a))
# star layers
for count, smax, amin, amax in [(900, 2, 70, 170), (260, 3, 120, 230), (60, 5, 170, 255)]:
    for _ in range(count):
        x, y = rng.uniform(0, W), rng.uniform(0, H)
        s = rng.uniform(0.7, smax)
        a = rng.randint(amin, amax)
        col = rng.choice([(255, 255, 255), (170, 220, 255), (255, 214, 170), (255, 170, 230), (170, 255, 220)])
        d.ellipse([x - s, y - s, x + s, y + s], fill=col + (a,))
        if s > 2.6:
            L = s * 4.2
            d.line([x - L, y, x + L, y], fill=col + (105,), width=2)
            d.line([x, y - L, x, y + L], fill=col + (105,), width=2)
# rim-lit planet, bottom-left corner
pcx, pcy, pr = -180, H + 120, 620
planet = Image.new("RGBA", (W, H), (0, 0, 0, 0))
pd = ImageDraw.Draw(planet)
pd.ellipse([pcx - pr, pcy - pr, pcx + pr, pcy + pr], fill=(46, 30, 96, 255))
glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
# atmosphere rim: crescent along the top-right limb
for i in range(26):
    rr2 = pr - i * 3
    a = int(150 * (1 - i / 26))
    gd.arc([pcx - rr2, pcy - rr2, pcx + rr2, pcy + rr2], start=200, end=330, fill=(130, 180, 255, a), width=4)
glow = glow.filter(ImageFilter.GaussianBlur(6))
planet = Image.alpha_composite(planet, glow)
base_rgba = base.convert("RGBA")
base_rgba.alpha_composite(planet)
# vignette
vig = Image.new("L", (W, H), 0)
vd = ImageDraw.Draw(vig)
vd.ellipse([-W * 0.25, -H * 0.25, W * 1.25, H * 1.25], fill=255)
vig = vig.filter(ImageFilter.GaussianBlur(220))
black = Image.new("RGBA", (W, H), (2, 0, 8, 255))
base_rgba = Image.composite(base_rgba, black, vig)
base_rgba.convert("RGB").save(OUT / "bg-nebula.png")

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
