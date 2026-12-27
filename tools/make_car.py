"""
APEX RUSH 3D - procedural sports car modeler for Blender (headless).
Builds a stylized supercar from primitives + modifiers, assigns PBR materials,
exports GLB for the game engine.
"""
import bpy
import math
import os

OUT = "/home/user/racer/public/models/car.glb"
os.makedirs(os.path.dirname(OUT), exist_ok=True)

# ---------- clean scene ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---------- materials ----------
def make_mat(name, base, metallic=0.0, rough=0.5, emit=None, emit_strength=0.0, clearcoat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*base, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = rough
    # Blender 4.x renamed Clearcoat -> Coat
    for key in ("Coat Weight", "Clearcoat"):
        if key in bsdf.inputs:
            bsdf.inputs[key].default_value = clearcoat
            break
    for key in ("Coat Roughness", "Clearcoat Roughness"):
        if key in bsdf.inputs:
            bsdf.inputs[key].default_value = 0.03
            break
    if emit is not None:
        for key in ("Emission Color", "Emission"):
            if key in bsdf.inputs:
                bsdf.inputs[key].default_value = (*emit, 1.0)
                break
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emit_strength
    return m


mat_paint = make_mat("Paint", (0.8, 0.02, 0.05), metallic=0.85, rough=0.22, clearcoat=1.0)
mat_glass = make_mat("Glass", (0.02, 0.03, 0.05), metallic=0.6, rough=0.05)
mat_tire = make_mat("Tire", (0.015, 0.015, 0.015), metallic=0.0, rough=0.92)
mat_rim = make_mat("Rim", (0.75, 0.76, 0.78), metallic=1.0, rough=0.18)
mat_trim = make_mat("Trim", (0.03, 0.03, 0.035), metallic=0.7, rough=0.4)
mat_head = make_mat("Headlight", (1, 1, 1), rough=0.1, emit=(0.85, 0.95, 1.0), emit_strength=6.0)
mat_tail = make_mat("Taillight", (0.4, 0, 0), rough=0.2, emit=(1.0, 0.02, 0.05), emit_strength=8.0)
mat_nitro = make_mat("Nitro", (0.05, 0.2, 1.0), rough=0.2, emit=(0.1, 0.4, 1.0), emit_strength=9.0)


def add_cube(name, loc, scale, mat, bevel=0.06, segs=3):
    bpy.ops.mesh.primitive_cube_add(location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        b = o.modifiers.new("Bevel", "BEVEL")
        b.width = bevel
        b.segments = segs
        b.limit_method = "ANGLE"
    o.data.materials.append(mat)
    return o


def add_cyl(name, loc, radius, depth, mat, rot=(math.pi / 2, 0, 0), verts=32, bevel=0.02):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    if bevel > 0:
        b = o.modifiers.new("Bevel", "BEVEL")
        b.width = bevel
        b.segments = 2
        b.limit_method = "ANGLE"
    o.data.materials.append(mat)
    return o


# ---------- car body (front = +X) ----------
# main hull: wedge-like via two stacked, tapered boxes
body = add_cube("Body", (0, 0, 0.52), (2.15, 0.92, 0.30), mat_paint, bevel=0.12, segs=4)

# taper the front of the body down (nose)
import bmesh
me = body.data
bm = bmesh.new()
bm.from_mesh(me)
for v in bm.verts:
    if v.co.x > 1.0:          # front verts
        v.co.z -= 0.14        # drop the nose
        v.co.y *= 0.86        # narrow the nose
    if v.co.x < -1.0:         # rear verts
        v.co.y *= 0.97
bm.to_mesh(me)
bm.free()

# cabin / greenhouse (tapered)
cabin = add_cube("Cabin", (-0.25, 0, 0.95), (0.85, 0.72, 0.26), mat_glass, bevel=0.10, segs=4)
me = cabin.data
bm = bmesh.new()
bm.from_mesh(me)
for v in bm.verts:
    if v.co.z > 0.2:         # top verts -> taper inward
        v.co.x *= 0.62
        v.co.y *= 0.72
bm.to_mesh(me)
bm.free()

# rear deck raise
deck = add_cube("Deck", (-1.55, 0, 0.72), (0.55, 0.86, 0.14), mat_paint, bevel=0.08, segs=3)

# side skirts
add_cube("SkirtL", (0, 0.94, 0.30), (1.35, 0.07, 0.10), mat_trim, bevel=0.03)
add_cube("SkirtR", (0, -0.94, 0.30), (1.35, 0.07, 0.10), mat_trim, bevel=0.03)

# front splitter
add_cube("Splitter", (2.05, 0, 0.24), (0.28, 0.88, 0.05), mat_trim, bevel=0.03)

# rear diffuser
add_cube("Diffuser", (-2.08, 0, 0.30), (0.18, 0.85, 0.10), mat_trim, bevel=0.03)

# rear wing
add_cube("WingBlade", (-2.05, 0, 1.12), (0.24, 1.02, 0.035), mat_paint, bevel=0.03)
add_cube("WingPostL", (-1.98, 0.55, 0.93), (0.05, 0.05, 0.18), mat_trim, bevel=0.015)
add_cube("WingPostR", (-1.98, -0.55, 0.93), (0.05, 0.05, 0.18), mat_trim, bevel=0.015)

# headlights (slim angled)
hlL = add_cube("HeadlightL", (2.06, 0.55, 0.55), (0.06, 0.26, 0.07), mat_head, bevel=0.02)
hlR = add_cube("HeadlightR", (2.06, -0.55, 0.55), (0.06, 0.26, 0.07), mat_head, bevel=0.02)
for h in (hlL, hlR):
    h.rotation_euler[1] = math.radians(-8)

# taillight bar
add_cube("Taillight", (-2.16, 0, 0.66), (0.05, 0.72, 0.07), mat_tail, bevel=0.02)

# side mirrors
add_cube("MirrorL", (0.72, 1.02, 0.92), (0.10, 0.14, 0.06), mat_paint, bevel=0.03)
add_cube("MirrorR", (0.72, -1.02, 0.92), (0.10, 0.14, 0.06), mat_paint, bevel=0.03)

# exhaust tips
add_cyl("ExhaustL", (-2.18, 0.35, 0.36), 0.07, 0.14, mat_rim, rot=(0, math.pi / 2, 0), verts=20)
add_cyl("ExhaustR", (-2.18, -0.35, 0.36), 0.07, 0.14, mat_rim, rot=(0, math.pi / 2, 0), verts=20)

# Nitro flames are separate emissive meshes; the game hides them until nitro is used.
for name, y in (("NitroFlameL", 0.35), ("NitroFlameR", -0.35)):
    bpy.ops.mesh.primitive_cone_add(
        vertices=20, radius1=0.13, radius2=0.0, depth=0.65,
        location=(-2.48, y, 0.36), rotation=(0, -math.pi / 2, 0),
    )
    flame = bpy.context.active_object
    flame.name = name
    flame.data.materials.append(mat_nitro)

# ---------- wheels ----------
# Each wheel has a steering pivot and a spin pivot. The visible meshes keep
# their own orientation; only the pivots are animated by Three.js. This avoids
# the old bug where rotating loose wheel meshes changed their axle orientation.
def add_empty(name, loc, parent=None):
    o = bpy.data.objects.new(name, None)
    o.empty_display_type = "PLAIN_AXES"
    o.empty_display_size = 0.22
    o.location = loc
    scene.collection.objects.link(o)
    if parent is not None:
        o.parent = parent
    return o


wheel_pos = [
    (1.42, 0.98, 0.42, "FL"),
    (1.42, -0.98, 0.42, "FR"),
    (-1.42, 0.98, 0.42, "RL"),
    (-1.42, -0.98, 0.42, "RR"),
]
for x, y, z, label in wheel_pos:
    side = 1 if y > 0 else -1
    steer = add_empty(f"WheelSteer{label}", (x, y, z))
    steer["front"] = 1 if label.startswith("F") else 0
    spin = add_empty(f"WheelSpin{label}", (0, 0, 0), steer)
    spin["axle"] = "Z"

    tire = add_cyl(f"Tire{label}", (0, 0, 0), 0.42, 0.30, mat_tire, verts=32, bevel=0.05)
    tire.parent = spin
    rim = add_cyl(f"Rim{label}", (0, side * 0.02, 0), 0.27, 0.32, mat_rim, verts=24, bevel=0.02)
    rim.parent = spin
    hub = add_cyl(f"Hub{label}", (0, side * 0.17, 0), 0.08, 0.04, mat_paint, verts=20, bevel=0.01)
    hub.parent = spin

# wheel arches (flattened torus-ish via scaled cylinders) — simple fender bulges
for i, (x, y, z, label) in enumerate(wheel_pos):
    side = 1 if y > 0 else -1
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.5, location=(x, y - side * 0.18, z + 0.12))
    f = bpy.context.active_object
    f.name = f"Fender{i}"
    f.scale = (1.0, 0.55, 0.75)
    bpy.ops.object.transform_apply(scale=True)
    f.data.materials.append(mat_paint)
    bpy.ops.object.shade_smooth()

# smooth shade mesh parts only; empties remain as animation pivots
bpy.ops.object.select_all(action="DESELECT")
for o in bpy.data.objects:
    if o.type == "MESH":
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
bpy.ops.object.shade_smooth()
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

# ---------- groundless export ----------

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=False,
    export_apply=True,
    export_yup=True,
)
print("EXPORTED", OUT)
