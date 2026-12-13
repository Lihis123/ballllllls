"""Render a GLB (e.g. AssetGen Hunyuan3D turret) as a transparent game sprite.

Usage: blender -b --python tools/blender_render_glb.py -- <glb> <out.png> <yaw_deg>
Normalizes the model (grounded, centered, max-dim 2.6), lights it studio-style,
camera matches the shooter sprite view (oblique from front-above), renders 512px
transparent PNG and prints the projected pivot (model centre) in pixels.
"""
import bpy, sys, os
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index('--') + 1:]
GLB, OUT, YAW = argv[0], argv[1], float(argv[2]) if len(argv) > 2 else 0.0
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

bpy.ops.import_scene.gltf(filepath=os.path.abspath(GLB))
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not meshes:
    print('NO MESHES'); sys.exit(1)

# world bbox of all meshes
mins = Vector((1e9, 1e9, 1e9)); maxs = Vector((-1e9, -1e9, -1e9))
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mins = Vector((min(mins.x, w.x), min(mins.y, w.y), min(mins.z, w.z)))
        maxs = Vector((max(maxs.x, w.x), max(maxs.y, w.y), max(maxs.z, w.z)))
center = (mins + maxs) / 2
size = maxs - mins
print('BBOX size', tuple(round(v, 2) for v in size), 'center', tuple(round(v, 2) for v in center))

root = bpy.data.objects.new('Root', None)
scene.collection.objects.link(root)
for o in meshes:
    o.parent = root
root.location = (-center.x, -center.y, -mins.z)
sc = 2.6 / max(size.x, size.y, size.z)
root.scale = (sc, sc, sc)
root.rotation_euler = (0, 0, YAW * 3.14159265 / 180.0)

# camera (matches shooter sprite: oblique from front-above)
cam_data = bpy.data.cameras.new('Cam')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 3.9
cam_data.clip_start, cam_data.clip_end = 0.1, 100
cam = bpy.data.objects.new('Cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = (0, -6.5, 5.5)
direction = Vector((0, 0, 0.55)) - cam.location
cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

def area_light(name, loc, energy, color, size=4.0):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy; ld.color = color; ld.shape = 'DISK'; ld.size = size
    ob = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(ob)
    ob.location = loc
    d = Vector((0, 0, 0.5)) - Vector(loc)
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

area_light('Key', (4, -4, 7), 900, (1.0, 0.95, 0.88), 5.0)
area_light('Rim', (-5, 1, 6), 600, (0.55, 0.8, 1.0), 4.0)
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
scene.render.filepath = os.path.abspath(OUT)
bpy.ops.render.render(write_still=True)
print('DONE ->', OUT)
