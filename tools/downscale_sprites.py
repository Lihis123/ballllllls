"""Downscale Blender block sprites 512 -> 288px (game display size << 288).

Run after tools/blender_blocks.py:  python tools/downscale_sprites.py
288px in assets/blocks matches SPRITE_RES/FRONT_RECT in src/main.js
(front rect scales proportionally: 512-space [91.8,152.5,420.2,485.6]).
"""
import glob
from PIL import Image

for f in glob.glob('assets/blocks/*.png'):
    im = Image.open(f).convert('RGBA')
    if im.size[0] > 288:
        im.resize((288, 288), Image.LANCZOS).save(f, optimize=True)
        print('resized', f)
print('done')
