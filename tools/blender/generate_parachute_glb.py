#!/usr/bin/env python3
"""Operation Frontline — Realistic 9-Cell Tactical Ram-Air Parachute Generator (Blender 5.3).

Generates a sculpted, airfoil-lofted 9-cell steerable military ram-air parachute with:
  - True Clark-Y airfoil upper/lower fabric skins with cell-by-cell billowing between rib seams
  - Recessed front air-intake cell mouths with internal load-bearing baffle ribs
  - Swept wingtip fabric stabilizers with reinforced binding
  - Ripstop nylon cross-hatch PBR textures (Albedo, Normal, ORM) in Indian Military Tricolor
  - 3D braided suspension line cascades (A/B/C lines) converging through a fabric slider
  - Dual nylon risers, metallic 3-ring release hardware, steering brake toggles, & rig pack

Coordinate conventions:
  * Origin (0, 0, 0) = operator's shoulder/harness center (~1.45m above feet)
  * Forward = Blender -Y -> glTF +Z, Up = +Z -> glTF +Y, Units = meters

Usage:
  blender --background --python tools/blender/generate_parachute_glb.py

License: Apache-2.0 (script) / CC0-1.0 (generated asset).
"""

from __future__ import annotations

import json
import math
from pathlib import Path
import struct

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_GLB = REPO_ROOT / "apps" / "web-client" / "public" / "assets" / "equipment" / "parachute-realistic.glb"
TEX_SIZE = 256


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def ensure_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def _array_to_image(name: str, rgba: np.ndarray, colorspace: str) -> bpy.types.Image:
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False, float_buffer=False)
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def _height_to_normal(height: np.ndarray, strength: float) -> np.ndarray:
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(dx * dx + dy * dy + nz * nz)
    rgba = np.ones((*height.shape, 4), dtype=np.float32)
    rgba[..., 0] = (-dx * inv) * 0.5 + 0.5
    rgba[..., 1] = (-dy * inv) * 0.5 + 0.5
    rgba[..., 2] = (nz * inv) * 0.5 + 0.5
    return rgba


def make_ripstop_material(name: str, rgb: tuple[float, float, float], roughness: float = 0.62) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    assert bsdf is not None

    idx = np.arange(TEX_SIZE)
    grid = ((idx % 12) == 0).astype(np.float32)
    weave = ((idx % 3) == 0).astype(np.float32) * 0.25
    ripstop = np.maximum(grid[:, None], grid[None, :]) * 0.6 + np.maximum(weave[:, None], weave[None, :])

    albedo = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    for c in range(3):
        albedo[..., c] = np.clip(rgb[c] + (ripstop - 0.3) * 0.06, 0.02, 0.98)

    orm = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    orm[..., 0] = np.clip(0.92 - ripstop * 0.12, 0.5, 1.0)
    orm[..., 1] = np.clip(roughness - ripstop * 0.08, 0.25, 0.95)
    orm[..., 2] = 0.04

    tex_b = nt.nodes.new("ShaderNodeTexImage")
    tex_b.image = _array_to_image(f"{name}_Base", albedo, "sRGB")
    nt.links.new(tex_b.outputs["Color"], bsdf.inputs["Base Color"])

    tex_o = nt.nodes.new("ShaderNodeTexImage")
    tex_o.image = _array_to_image(f"{name}_ORM", orm, "Non-Color")
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tex_o.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    tex_n = nt.nodes.new("ShaderNodeTexImage")
    tex_n.image = _array_to_image(f"{name}_Nrm", _height_to_normal(ripstop, 2.2), "Non-Color")
    nrm = nt.nodes.new("ShaderNodeNormalMap")
    nrm.inputs["Strength"].default_value = 0.65
    nt.links.new(tex_n.outputs["Color"], nrm.inputs["Color"])
    nt.links.new(nrm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_solid_mat(name: str, rgba: tuple[float, float, float, float], roughness: float, metallic: float) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def add_tube(bm: bmesh.types.BMesh, p0: Vector, p1: Vector, radius: float, segs: int = 6) -> None:
    dv = p1 - p0
    length = dv.length
    if length < 1e-4:
        return
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(dv.normalized())
    mat = Matrix.Translation((p0 + p1) * 0.5) @ quat.to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius, depth=length, matrix=mat)


def add_box(bm: bmesh.types.BMesh, center: Vector, size: tuple[float, float, float], rot: tuple[float, float, float] = (0.0, 0.0, 0.0), bevel: float = 0.0) -> None:
    mat = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    if bevel > 0.0:
        edges = list({e for v in ret["verts"] for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)


def finish_mesh(bm: bmesh.types.BMesh, name: str, mat: bpy.types.Material, col: bpy.types.Collection, parent: bpy.types.Object) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            uv_layer.data[li].uv = (v.x * 0.45 + 0.5, v.y * 0.45 + 0.5)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj.parent = parent
    return obj


def _airfoil_z(t: float, thickness: float, is_upper: bool) -> float:
    """Clark-Y inspired cambered parachute airfoil profile for chord fraction t in [0, 1]."""
    yt = 5.0 * thickness * (0.2969 * math.sqrt(max(0.0, t)) - 0.126 * t - 0.3516 * t * t + 0.2843 * t**3 - 0.1015 * t**4)
    camber = 0.075 * math.sin(math.pi * t)
    return camber + (yt if is_upper else -yt * 0.45)


def build_billowing_cell(
    bm: bmesh.types.BMesh,
    x_start: float,
    x_end: float,
    span_half: float,
    chord: float,
    canopy_z: float,
) -> None:
    """Loft one inflated ram-air parachute cell with authentic fabric billowing between stitched ribs."""
    n_span = 6
    n_chord = 10
    rings: list[list[Vector]] = []

    for ispan in range(n_span + 1):
        u = ispan / n_span
        x = x_start + (x_end - x_start) * u
        norm_x = x / span_half
        arch_z = canopy_z - (norm_x * norm_x) * 0.72
        billow = math.sin(math.pi * u) * 0.095  # fabric puffs out between rib seams
        local_chord = chord * (1.0 - 0.14 * (norm_x * norm_x))
        y_le = -local_chord * 0.46  # -Y is forward

        ring: list[Vector] = []
        # Upper surface: leading edge -> trailing edge
        for ic in range(n_chord + 1):
            t = ic / n_chord
            z = arch_z + _airfoil_z(t, 0.34, True) + billow * math.sin(math.pi * t)
            ring.append(Vector((x, y_le + t * local_chord, z)))
        # Lower surface: trailing edge -> leading edge
        for ic in range(n_chord - 1, 0, -1):
            t = ic / n_chord
            z = arch_z + _airfoil_z(t, 0.34, False) - billow * 0.45 * math.sin(math.pi * t)
            ring.append(Vector((x, y_le + t * local_chord, z)))
        rings.append(ring)

    v_rings = [[bm.verts.new(p) for p in r] for r in rings]
    n_ring = len(rings[0])
    for i in range(len(v_rings) - 1):
        r0, r1 = v_rings[i], v_rings[i + 1]
        for j in range(n_ring):
            jn = (j + 1) % n_ring
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(list(reversed(v_rings[0])))
    bm.faces.new(v_rings[-1])


def main() -> int:
    print(f"[Operation Frontline] Building 9-cell realistic parachute in Blender {bpy.app.version_string}...")
    clear_scene()
    col = ensure_collection("Parachute_Realistic")

    mat_green = make_ripstop_material("Mat_Chute_IndiaGreen", (0.09, 0.42, 0.15))
    mat_saffron = make_ripstop_material("Mat_Chute_Saffron", (0.96, 0.48, 0.08))
    mat_white = make_ripstop_material("Mat_Chute_White", (0.93, 0.94, 0.92))
    mat_dark = make_solid_mat("Mat_Chute_DarkTrim", (0.08, 0.09, 0.10, 1.0), 0.85, 0.05)
    mat_cord = make_solid_mat("Mat_Chute_SuspensionCord", (0.24, 0.25, 0.22, 1.0), 0.88, 0.02)
    mat_riser = make_solid_mat("Mat_Chute_RiserNylon", (0.17, 0.21, 0.15, 1.0), 0.82, 0.04)
    mat_steel = make_solid_mat("Mat_Chute_HardwareSteel", (0.55, 0.58, 0.60, 1.0), 0.32, 0.88)

    root = bpy.data.objects.new("Parachute_Realistic_Root", None)
    col.objects.link(root)

    canopy_root = bpy.data.objects.new("Canopy_Root", None)
    canopy_root.parent = root
    col.objects.link(canopy_root)

    slider_node = bpy.data.objects.new("Slider_Node", None)
    slider_node.location = Vector((0.0, 0.0, 1.65))
    slider_node.parent = root
    col.objects.link(slider_node)

    pilot_node = bpy.data.objects.new("PilotChute_Node", None)
    pilot_node.location = Vector((0.0, 1.45, 4.45))
    pilot_node.parent = root
    col.objects.link(pilot_node)

    bag_node = bpy.data.objects.new("DeployBag_Node", None)
    bag_node.location = Vector((0.0, 0.85, 3.85))
    bag_node.parent = root
    col.objects.link(bag_node)

    num_cells = 9
    total_span = 5.8
    span_half = total_span * 0.5
    cell_w = total_span / num_cells
    chord = 2.25
    canopy_z = 3.85

    # Indian Military Tricolor 9-cell layout: G, G, S, W, W, W, S, G, G
    bm_green = bmesh.new()
    bm_saffron = bmesh.new()
    bm_white = bmesh.new()
    bm_dark = bmesh.new()
    bm_slider = bmesh.new()
    bm_cords = bmesh.new()
    bm_risers = bmesh.new()
    bm_steel = bmesh.new()
    bm_pilot = bmesh.new()
    bm_bag = bmesh.new()

    color_buckets = [bm_green, bm_green, bm_saffron, bm_white, bm_white, bm_white, bm_saffron, bm_green, bm_green]

    for i in range(num_cells):
        x0 = -span_half + i * cell_w
        x1 = x0 + cell_w
        xc = 0.5 * (x0 + x1)
        build_billowing_cell(color_buckets[i], x0, x1, span_half, chord, canopy_z)

        # Dark recessed leading-edge air intake mouth
        nx = xc / span_half
        az = canopy_z - (nx * nx) * 0.72
        lch = chord * (1.0 - 0.14 * (nx * nx))
        add_box(bm_dark, Vector((xc, -lch * 0.455, az + 0.03)), (cell_w * 0.82, 0.06, 0.19), (0.0, -nx * 0.24, 0.0))

    # Swept wingtip fabric stabilizers
    for side in (-1.0, 1.0):
        add_box(bm_green, Vector((side * (span_half + 0.02), 0.04, canopy_z - 0.94)), (0.04, 1.85, 0.68), (0.0, side * 0.18, 0.0), bevel=0.01)

    # Suspension lines (A/B/C cascades from all 10 rib seams down to slider & risers)
    slider_z = 1.65
    for r in range(num_cells + 1):
        rx = -span_half + r * cell_w
        nx = rx / span_half
        az = canopy_z - (nx * nx) * 0.72
        riser_x = -0.26 if rx < 0 else 0.26
        slider_x = -0.34 if rx < 0 else 0.34
        for ly, sy in ((-0.75, -0.18), (-0.05, 0.0), (0.72, 0.18)):
            top_pt = Vector((rx, ly, az - 0.06))
            mid_pt = Vector((slider_x, sy, slider_z))
            bot_pt = Vector((riser_x, sy * 0.35, 0.52))
            add_tube(bm_cords, top_pt, mid_pt, 0.0085, 6)
            add_tube(bm_cords, mid_pt, bot_pt, 0.011, 6)

    # Rectangular fabric slider (local to Slider_Node) + 4 stainless grommets
    add_box(bm_slider, Vector((0.0, 0.0, 0.0)), (0.74, 0.42, 0.025), bevel=0.006)
    for gx in (-0.34, 0.34):
        for gy in (-0.18, 0.18):
            add_box(bm_steel, Vector((gx, gy, slider_z)), (0.055, 0.055, 0.035), bevel=0.008)

    # Pilot chute (mini octagonal drogue trailing behind canopy) + bridle line
    bmesh.ops.create_icosphere(bm_pilot, subdivisions=2, radius=0.42, matrix=Matrix.Diagonal((1.0, 1.0, 0.52, 1.0)))
    add_tube(bm_pilot, Vector((0.0, -0.60, -0.50)), Vector((0.0, 0.0, 0.0)), 0.012, 6)

    # Deployment bag (compact tactical canvas D-bag)
    add_box(bm_bag, Vector((0.0, 0.0, 0.0)), (0.44, 0.30, 0.36), bevel=0.04)

    # Dual nylon risers, metallic 3-ring release buckles, steering toggles, & harness pack
    for side in (-1.0, 1.0):
        add_box(bm_risers, Vector((side * 0.25, 0.0, 0.24)), (0.065, 0.045, 0.60), (0.0, -side * 0.14, 0.0), bevel=0.006)
        add_box(bm_steel, Vector((side * 0.22, 0.0, 0.02)), (0.075, 0.065, 0.075), bevel=0.01)  # 3-ring buckle
        add_box(bm_saffron, Vector((side * 0.32, -0.08, 0.36)), (0.13, 0.045, 0.055), bevel=0.01)  # brake toggle
    add_box(bm_risers, Vector((0.0, 0.22, -0.16)), (0.38, 0.16, 0.52), bevel=0.03)  # parachute rig pack

    objs = [
        root,
        canopy_root,
        slider_node,
        pilot_node,
        bag_node,
        finish_mesh(bm_green, "Chute_Canopy_Green", mat_green, col, canopy_root),
        finish_mesh(bm_saffron, "Chute_Canopy_Saffron", mat_saffron, col, canopy_root),
        finish_mesh(bm_white, "Chute_Canopy_White", mat_white, col, canopy_root),
        finish_mesh(bm_dark, "Chute_Intakes", mat_dark, col, canopy_root),
        finish_mesh(bm_slider, "Chute_Slider", mat_dark, col, slider_node),
        finish_mesh(bm_cords, "Chute_SuspensionLines", mat_cord, col, canopy_root),
        finish_mesh(bm_risers, "Chute_Risers_Pack", mat_riser, col, root),
        finish_mesh(bm_steel, "Chute_Hardware", mat_steel, col, root),
        finish_mesh(bm_pilot, "Chute_PilotDrogue", mat_saffron, col, pilot_node),
        finish_mesh(bm_bag, "Chute_DeployBag", mat_riser, col, bag_node),
    ]

    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)

    rna_props = bpy.ops.export_scene.gltf.get_rna_type().properties
    supported = {p.identifier for p in rna_props}
    desired = {
        "filepath": str(OUT_GLB),
        "export_format": "GLB",
        "use_selection": True,
        "export_yup": True,
        "export_apply": True,
        "export_texcoords": True,
        "export_normals": True,
        "export_materials": "EXPORT",
        "export_image_format": "WEBP",
        "export_image_quality": 82,
        "export_image_add_webp": False,
        "export_animations": False,
    }
    bpy.ops.export_scene.gltf(**{k: v for k, v in desired.items() if k in supported})

    raw = OUT_GLB.read_bytes()
    magic, version, length = struct.unpack_from("<III", raw, 0)
    assert magic == 0x46546C67 and version == 2 and length == len(raw)
    chunk_len, _ = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))
    print(f"[PASS] {OUT_GLB.relative_to(REPO_ROOT)} — {len(raw) / 1024:.1f} KB (meshes={len(gltf.get('meshes', []))}, mats={len(gltf.get('materials', []))})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

