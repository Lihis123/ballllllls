"""Render the shooter turret sprite with Blender (EEVEE, transparent).

Usage: blender -b --python tools/blender_shooter.py
Output: assets/shooter.png (512, transparent) + prints PIVOT (turret centre in
sprite pixels) for the in-game rotation mapping in src/main.js.
The turret points +Y (up-screen); the game rotates the sprite to the aim angle.
"""
import bpy, os
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets', 'shooter.png'))
RES = 512

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'CYCLES'):
    try:
        scene.render.engine = eng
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

def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def col(hexs, a=1.0):
    hexs = hexs.lstrip('#')
    return tuple(_lin(int(hexs[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (a,)

def mat(name, hexs, rough=0.4, metal=0.7, emission=None, estr=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = col(hexs)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emission:
        ek = 'Emission Color' if 'Emission Color' in bsdf.inputs else 'Emission'
        bsdf.inputs[ek].default_value = col(emission)
        bsdf.inputs['Emission Strength'].default_value = estr
    if 'Coat Weight' in bsdf.inputs:
        bsdf.inputs['Coat Weight'].default_value = 0.3
        bsdf.inputs['Coat Roughness'].default_value = 0.25
    return m

GUNMETAL = mat('Gunmetal', '#39415a', 0.38, 0.85)
DARKMETAL = mat('DarkMetal', '#232936', 0.30, 0.9)
PURPLE = mat('TurretPurple', '#6a55d6', 0.32, 0.65)
PURPLE_D = mat('TurretPurpleDark', '#463a9e', 0.38, 0.65)
GLOW_CYAN = mat('GlowCyan', '#0b2b33', 0.3, 0.1, '#35e0ff', 3.2)
GLOW_ORANGE = mat('GlowOrange', '#331a08', 0.3, 0.1, '#ff9a3d', 2.6)
BORE = mat('Bore', '#05060a', 0.9, 0.2)

def assign(obj, material):
    obj.data.materials.append(material)

def bevel(obj, width=0.04):
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = 2
    mod.limit_method = 'ANGLE'

def smooth(obj):
    try:
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.shade_smooth_by_angle(angle=0.523599)
    except Exception:
        for p in obj.data.polygons:
            p.use_smooth = True

# --- hover base ---------------------------------------------------------------
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=1.05, depth=0.30, location=(0, 0, 0.15))
base = bpy.context.active_object; assign(base, GUNMETAL); bevel(base, 0.05); smooth(base)
bpy.ops.mesh.primitive_torus_add(major_radius=0.93, minor_radius=0.045, major_segments=64, minor_segments=12, location=(0, 0, 0.31))
ring = bpy.context.active_object; assign(ring, GLOW_CYAN); smooth(ring)
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.82, depth=0.14, location=(0, 0, 0.37))
plate = bpy.context.active_object; assign(plate, PURPLE_D); bevel(plate, 0.03); smooth(plate)

# --- turret dome + housing ----------------------------------------------------
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=0.58, location=(0, 0, 0.60))
dome = bpy.context.active_object; dome.scale = (1.0, 1.0, 0.66)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
assign(dome, PURPLE); smooth(dome)
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0.42, 0.60))
housing = bpy.context.active_object; housing.dimensions = (0.52, 0.55, 0.42)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
assign(housing, PURPLE_D); bevel(housing, 0.06)

# --- barrel + muzzle brake ----------------------------------------------------
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.16, depth=1.5, location=(0, 0.95, 0.66))
barrel = bpy.context.active_object
barrel.rotation_euler = (1.5708, 0, 0)
assign(barrel, DARKMETAL); smooth(barrel)
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.225, depth=0.38, location=(0, 1.62, 0.66))
brake = bpy.context.active_object
brake.rotation_euler = (1.5708, 0, 0)
assign(brake, GUNMETAL); bevel(brake, 0.02); smooth(brake)
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.10, depth=0.05, location=(0, 1.82, 0.66))
bore = bpy.context.active_object
bore.rotation_euler = (1.5708, 0, 0)
assign(bore, BORE)

# --- side pods with emissive tips ---------------------------------------------
for sx in (-1, 1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.17, location=(sx * 0.66, 0.02, 0.50))
    pod = bpy.context.active_object; assign(pod, GUNMETAL); smooth(pod)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.075, location=(sx * 0.66, 0.16, 0.56))
    tip = bpy.context.active_object; assign(tip, GLOW_ORANGE); smooth(tip)

# --- rear fin + beacon ---------------------------------------------------------
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, -0.52, 0.72))
fin = bpy.context.active_object; fin.dimensions = (0.09, 0.5, 0.38)
fin.rotation_euler = (-0.35, 0, 0)
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
assign(fin, PURPLE_D); bevel(fin, 0.03)
bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.065, location=(0, -0.66, 0.98))
beacon = bpy.context.active_object; assign(beacon, GLOW_CYAN); smooth(beacon)

# --- camera (oblique top-down; +Y barrel points up-screen) --------------------
cam_data = bpy.data.cameras.new('Cam')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 4.15
cam_data.clip_start, cam_data.clip_end = 0.1, 100
cam = bpy.data.objects.new('Cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = (0, -3.2, 6.5)
direction = Vector((0, 0.25, 0.3)) - cam.location
cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

# --- lights + world ------------------------------------------------------------
def area_light(name, loc, energy, color, size=4.0):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy; ld.color = color; ld.shape = 'DISK'; ld.size = size
    ob = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(ob)
    ob.location = loc
    d = Vector((0, 0, 0.4)) - Vector(loc)
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

area_light('Key', (4, -4, 7), 750, (1.0, 0.95, 0.88), 5.0)
area_light('Rim', (-5, 1, 6), 650, (0.55, 0.8, 1.0), 4.0)
area_light('Fill', (0, -5, 1.5), 200, (0.7, 0.8, 1.0), 6.0)

world = bpy.data.worlds.new('W')
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get('Background')
if bg:
    bg.inputs[0].default_value = (0.05, 0.07, 0.15, 1)
    bg.inputs[1].default_value = 0.9

bpy.context.view_layer.update()
co = world_to_camera_view(scene, cam, Vector((0, 0, 0.55)))
print('PIVOT', round(co.x * RES, 1), round((1 - co.y) * RES, 1))

scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('DONE ->', OUT)
