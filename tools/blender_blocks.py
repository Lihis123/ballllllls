"""Render BALLLLLLLS! block tile sprites with Blender (EEVEE, transparent).

Usage:
  blender -b --python tools/blender_blocks.py -- [--ids 4,8,13,31,100] [--out assets/blocks]
            [--ortho 2.7] [--key 900] [--rim 500] [--fill 250]

Each tile: beveled chunky slab, square front face (for icon overlay in-game)
+ lit top face. Materials vary by family (chrome, matte stone, emissive...).
Prints FRONT_RECT (front-face bounds in sprite pixels) for the game mapping.
Portals/gates (41-60) are skipped: they stay animated vector draws in-game.
"""
import bpy, json, sys, os
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def opt(name, default):
    return argv[argv.index(name) + 1] if name in argv else default

OUT_DIR = opt('--out', os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets', 'blocks')))
IDS = opt('--ids', None)
ORTHO = float(opt('--ortho', 2.9))
KEY_E, RIM_E, FILL_E = float(opt('--key', 800)), float(opt('--rim', 650)), float(opt('--fill', 120))
RES = 512

blocks = json.load(open(os.path.join(os.path.dirname(__file__), 'blocks_export.json')))
if IDS:
    wanted = {int(x) for x in IDS.split(',')}
    blocks = [b for b in blocks if b['id'] in wanted]
else:
    blocks = [b for b in blocks if not (41 <= b['id'] <= 60)]

# ---- scene reset ------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
for _eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'CYCLES'):
    try:
        scene.render.engine = _eng
        break
    except Exception:
        continue
scene.render.resolution_x = scene.render.resolution_y = RES
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
try:
    scene.view_settings.view_transform = 'Standard'
except Exception:
    pass

# ---- cube -------------------------------------------------------------------
bpy.ops.mesh.primitive_cube_add(size=2.0, location=(0, 0, 0))
cube = bpy.context.active_object
cube.name = 'Tile'
cube.dimensions = (2.0, 1.05, 2.22)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
bev = cube.modifiers.new('Bevel', 'BEVEL')
bev.width = 0.07
bev.segments = 3
bev.limit_method = 'ANGLE'

# ---- camera (front, slightly above: front face stays rectangular) ---------- 
cam_data = bpy.data.cameras.new('Cam')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = ORTHO
cam_data.clip_start, cam_data.clip_end = 0.1, 100
cam = bpy.data.objects.new('Cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = (0, -7, 3.4)
direction = Vector((0, 0, 0.15)) - cam.location
cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

def front_rect():
    bpy.context.view_layer.update()
    pts = []
    for sx in (-0.93, 0.93):
        for sz in (-1.04, 1.04):
            co = world_to_camera_view(scene, cam, Vector((sx, -0.525, sz)))
            pts.append((co.x * RES, (1 - co.y) * RES))
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))

# ---- lights -----------------------------------------------------------------
def area_light(name, loc, energy, color, size=4.0):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy; ld.color = color; ld.shape = 'DISK'; ld.size = size
    ob = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(ob)
    ob.location = loc
    d = Vector((0, 0, 0)) - Vector(loc)
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return ob

area_light('Key', (5, -4, 6), KEY_E, (1.0, 0.95, 0.88), 5.0)
area_light('Rim', (-6, -0.5, 5), RIM_E, (0.55, 0.8, 1.0), 4.0)
area_light('Fill', (-2, -6, -2), FILL_E, (0.7, 0.8, 1.0), 6.0)

world = bpy.data.worlds.new('W')
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get('Background')
if bg:
    bg.inputs[0].default_value = (0.06, 0.09, 0.18, 1)
    bg.inputs[1].default_value = 1.0

# ---- materials --------------------------------------------------------------
def _srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def hex_rgba(hexs, a=1.0):
    hexs = hexs.lstrip('#')
    return tuple(_srgb_to_lin(int(hexs[i:i+2], 16) / 255) for i in (0, 2, 4)) + (a,)

FAMILY_STYLE = {
    # family: (roughness, metallic, emission_strength)
    'Durability': (0.82, 0.05, 0.0),
    'Explosive': (0.55, 0.10, 0.06),
    'Splitter': (0.42, 0.20, 0.15),
    'Reflector': (0.30, 0.55, 0.0),
    'Elemental': (0.38, 0.15, 0.20),
    'Reactive': (0.52, 0.25, 0.18),
    'Special': (0.48, 0.35, 0.06),
    'Boss': (0.34, 0.45, 0.10),
}

def blend_hex(h1, h2, t):
    a = [int(h1.lstrip('#')[i:i+2], 16) for i in (0, 2, 4)]
    b = [int(h2.lstrip('#')[i:i+2], 16) for i in (0, 2, 4)]
    return '#' + ''.join(f'{round(a[i] + (b[i] - a[i]) * t):02x}' for i in range(3))

def make_mat(name, hexs, rough, metal, emission_hex, emission_strength, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = hex_rgba(hexs, alpha)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if 'Alpha' in bsdf.inputs:
        bsdf.inputs['Alpha'].default_value = alpha
    if emission_strength > 0:
        ek = 'Emission Color' if 'Emission Color' in bsdf.inputs else 'Emission'
        bsdf.inputs[ek].default_value = hex_rgba(emission_hex)
        if 'Emission Strength' in bsdf.inputs:
            bsdf.inputs['Emission Strength'].default_value = emission_strength
    if 'Coat Weight' in bsdf.inputs:
        bsdf.inputs['Coat Weight'].default_value = 0.35
        bsdf.inputs['Coat Roughness'].default_value = 0.3
    if alpha < 1.0:
        try:
            m.blend_method = 'BLEND'
        except Exception:
            pass
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            pass
    return m

os.makedirs(OUT_DIR, exist_ok=True)
mesh = cube.data
# material slots: 0 = front/side (dark), 1 = top (light)
front_mat = bpy.data.materials.new('Front')
top_mat = bpy.data.materials.new('Top')
mesh.materials.append(front_mat)
mesh.materials.append(top_mat)
# assign top faces (normal +Z in local space, after scale applied)
for poly in mesh.polygons:
    poly.material_index = 1 if poly.normal.z > 0.9 else 0

print('FRONT_RECT', [round(v, 1) for v in front_rect()])

for b in blocks:
    rough, metal, emis = FAMILY_STYLE.get(b['family'], (0.6, 0.1, 0.1))
    alpha = 1.0
    # per-block overrides
    if b['id'] == 1:   # Glass Shard: glossy pale (alpha sorting avoided; icon sells it)
        rough, metal, alpha = 0.08, 0.1, 1.0
    if b['id'] == 3:   # Pine Wood: matte
        rough, metal = 0.95, 0.0
    if b['id'] in (6, 7):  # Iron/Steel
        metal, rough = 0.60, 0.38
    if b['id'] == 8:   # Diamond: glossy coated
        rough, metal, emis = 0.12, 0.1, 0.15
    if b['id'] == 100:  # THE CORE
        emis = 0.25
    fm = make_mat(f"F{b['id']}", b['color'][1], rough, metal, b['color'][0], emis, alpha)
    tm = make_mat(f"T{b['id']}", blend_hex(b['color'][1], b['color'][0], 0.55), max(0.05, rough - 0.18), metal, b['color'][0], emis * 0.7, alpha)
    mesh.materials[0] = fm
    mesh.materials[1] = tm
    scene.render.filepath = os.path.join(OUT_DIR, f"block-{b['id']:03d}.png")
    bpy.ops.render.render(write_still=True)
    print('rendered', b['id'], b['name'])
print('DONE', len(blocks), 'sprites ->', OUT_DIR)
