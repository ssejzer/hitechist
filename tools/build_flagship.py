"""Build the flagship mesh for Outside View.

Run from the repository root with blender -b -t 2 --python tools/build_flagship.py.
"""
import struct
import random
from pathlib import Path

import bpy
from mathutils import Vector

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)

# Material indices shared by the mesh export and the browser renderer.
DARK, ARMOR, EDGE, STEEL, PANEL, RED, COPPER, AMBER, BLUE, WHITE, DECK = range(11)


def finish(obj, material, bevel):
    obj["material_index"] = material
    if bevel:
        modifier = obj.modifiers.new("Armor edge", "BEVEL")
        modifier.width = bevel
        modifier.segments = 1
    return obj


def box(name, location, size, material, bevel=.006, pitch=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler.x = pitch
    return finish(obj, material, bevel)


def tube(name, location, radius, depth, material, axis=(0, 1, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=radius, depth=depth, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.rotation_euler = Vector(axis).to_track_quat("Z", "Y").to_euler()
    return finish(obj, material, .003)


def loft(name, stations, material):
    """Join octagonal hull sections ordered from stern to bow."""
    vertices = []
    for y, x, half_width, bottom, top in stations:
        height = top - bottom
        section = [
            (-.72, top), (.72, top), (1, top - .22 * height),
            (1, bottom + .30 * height), (.66, bottom), (-.66, bottom),
            (-1, bottom + .30 * height), (-1, top - .22 * height),
        ]
        vertices.extend((x + u * half_width, y, z) for u, z in section)
    faces = [tuple(range(7, -1, -1))]
    for ring in range(0, len(vertices) - 8, 8):
        for side in range(8):
            next_side = (side + 1) % 8
            faces.append((ring + side, ring + next_side, ring + 8 + next_side, ring + 8 + side))
    faces.append(tuple(range(len(vertices) - 8, len(vertices))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return finish(obj, material, .005)


loft("Armored central keel", [
    (-.86, 0, .18, -.109, .018), (-.67, 0, .26, -.131, .050),
    (-.38, 0, .245, -.161, .054), (-.01, 0, .155, -.148, .056),
    (.38, 0, .213, -.114, .041), (.70, 0, .193, -.080, .034),
    (.90, 0, .093, -.040, .022),
], ARMOR)
loft("Underside machinery", [
    (-.63, 0, .10, -.133, -.08), (-.43, 0, .16, -.2, -.08),
    (-.19, 0, .145, -.198, -.09), (.09, 0, .118, -.168, -.08),
    (.43, 0, .06, -.118, -.06),
], DARK)
loft("Bridge tower", [
    (-.48, 0, .071, .032, .097), (-.37, 0, .104, .037, .153),
    (-.26, 0, .069, .046, .157), (-.12, 0, .101, .035, .065),
], ARMOR)
box("Command bridge brow", (0, -.308, .153), (.208, .122, .022), STEEL)
box("Command bridge glass", (0, -.311, .151), (.212, .126, .008), BLUE)
box("Forward observation bridge", (0, .027, .091), (.158, .071, .027), STEEL)
box("Observation windows", (0, .027, .087), (.146, .076, .009), BLUE)
tube("Main antenna", (0, -.329, .179), .0032, .039, EDGE, (0, 0, 1))
box("Antenna beacon", (0, -.329, .198), (.006, .006, .004), RED, .001)
box("Sensor crossbar", (0, -.329, .178), (.132, .011, .006), EDGE)

rng = random.Random(517)
for side in (-1, 1):
    loft("Split bow", [
        (.22, side * .127, .112, -.105, .045),
        (.48, side * .123, .101, -.111, .041),
        (.73, side * .130, .086, -.080, .045),
        (.91, side * .116, .062, -.040, .033),
        (.989, side * .107, .041, -.022, .016),
    ], ARMOR)
    box("Bow emitter housing", (side * .109, .985, -.002), (.089, .029, .023), DARK)
    box("Bow running light", (side * .109, .998, -.001), (.069, .004, .009), BLUE, .002)
    loft("Armored stern nacelle", [
        (-.91, side * .217, .10, -.119, .026), (-.77, side * .222, .110, -.124, .044),
        (-.55, side * .222, .1115, -.133, .052), (-.33, side * .210, .095, -.102, .045),
    ], ARMOR)
    for height in (-.093, -.005):
        for y, radius, depth, material in [
            (-.849, .055, .115, ARMOR), (-.902, .051, .061, COPPER),
            (-.940, .045, .026, DARK), (-.949, .038, .013, EDGE),
            (-.958, .030, .009, BLUE), (-.963, .018, .006, WHITE),
        ]:
            tube("Engine casing or nozzle", (side * .233, y, height), radius, depth, material)
    for level in (-.112, -.051):
        box("Hangar back wall", (side * .188, -.095, level), (.019, .335, .051), DECK)
        box("Hangar floor", (side * .207, -.095, level - .027), (.120, .363, .010), STEEL)
        box("Hangar ceiling", (side * .209, -.095, level + .027), (.124, .359, .008), ARMOR)
        box("Hangar ceiling light", (side * .234, -.095, level + .021), (.012, .306, .004), AMBER)
        box("Warm hangar decking", (side * .226, -.095, level - .020), (.062, .301, .003), DECK)
        for y in (-.267, -.195, -.11, -.02, .074):
            box("Hangar frame", (side * .258, y, level), (.019, .013, .059), EDGE)
            box("Floor safety stripe", (side * .214, y + .012, level - .021), (.065, .004, .001), AMBER, 0)
        for y in (-.242, -.125, .027):
            box("Hangar equipment", (side * .179, y, level - .012), (.039, .032, .025), COPPER)
    for y in (-.70, -.58, -.46, -.34, .15, .28, .41, .53, .64, .76, .86):
        stern = y < 0
        x = (.322 if stern else .235 - max(0, y - .45) * .17)
        for z in (-.091, -.061, -.032, -.005):
            if y > .54 and z < -.064:
                continue
            width = rng.uniform(.046, .080)
            box("Inset side armor", (side * x, y, z), (.013, width, .023), rng.choice((ARMOR, PANEL, DARK)))
            for i in range(4):
                if rng.random() > .29:
                    box("Cabin light", (side * (x + .007), y + (i - 1.5) * .010, z), (.002, .005, .003), AMBER, 0)
        box("Armor accent", (side * (x + .002), y + .028, -.016), (.009, .020, .014), RED)
    for y in (-.71, -.63, -.55, -.45, -.13, -.04, .13, .23, .34, .45, .56, .66, .76, .85):
        x = .21 if y < -.32 else .13
        box("Deck armor panel", (side * x, y, .050), (.084, rng.uniform(.040, .072), .014), rng.choice((STEEL, ARMOR, PANEL)))
        box("Deck vent", (side * (x + .022), y, .059), (.022, .029, .005), DARK)
        for i in range(3):
            box("Vent grille", (side * (x + .022), y - .009 + i * .009, .063), (.018, .002, .002), EDGE, 0)
    box("Stern fin", (side * .255, -.513, .074), (.027, .206, .032), STEEL, .008, -.32)
    box("Ventral fin", (side * .207, -.489, -.145), (.029, .177, .03), ARMOR, .008, .40)
    for y in (-.53, -.33, .28, .64):
        box("Ventral navigation lamp", (side * .16, y, -.097), (.025, .018, .013), RED)

# Batch triangles by material for a single browser draw call per material.
buckets = [[[], []] for _ in range(11)]
depsgraph = bpy.context.evaluated_depsgraph_get()
for obj in bpy.context.scene.objects:
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    mesh.calc_loop_triangles()
    positions, normals = buckets[obj["material_index"]]
    for triangle in mesh.loop_triangles:
        a, b, c = [obj.matrix_world @ mesh.vertices[index].co for index in triangle.vertices]
        normal = (b - a).cross(c - a).normalized()
        for point in (a, b, c):
            positions.extend(round(value, 5) for value in (point.x, point.z, -point.y))
            normals.extend(round(value, 4) for value in (normal.x, normal.z, -normal.y))
    evaluated.to_mesh_clear()

# Set the documented physical beam, height and length using the finished mesh.
axes = [[value for points, _ in buckets for value in points[axis::3]] for axis in range(3)]
minimum = [min(axis) for axis in axes]
maximum = [max(axis) for axis in axes]
center = [(hi + lo) / 2 for hi, lo in zip(maximum, minimum)]
scale = [size / (hi - lo) for size, hi, lo in zip((.667, .4, 2), maximum, minimum)]
for positions, normals in buckets:
    for i in range(0, len(positions), 3):
        normal = Vector([normals[i + axis] / scale[axis] for axis in range(3)]).normalized()
        for axis in range(3):
            positions[i + axis] = round((positions[i + axis] - center[axis]) * scale[axis], 5)
            normals[i + axis] = round(normal[axis], 4)

with Path("assets/flagship-mesh.bin").open("wb") as asset:
    for positions, normals in buckets:
        asset.write(struct.pack("<I", len(positions) // 3))
        asset.write(struct.pack(f"<{len(positions)}h", *(round(value * 10000) for value in positions)))
        asset.write(struct.pack(f"<{len(normals)}h", *(round(value * 32767) for value in normals)))
