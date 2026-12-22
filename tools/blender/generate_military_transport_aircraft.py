#!/usr/bin/env python3
"""Operation Frontline — Military Transport Aircraft Generator (Blender 5.3 Python).

Builds a real-world-scale (~30.0m length, ~40.4m wingspan, ~11.8m height) tactical
four-engine turboprop cargo transport inspired by the C-130 Hercules:
  - Multi-station lofted aerodynamic fuselage, radome nose, stepped cockpit, upswept tailcone
  - Cockpit interior (pilot/copilot seats, instrument console, throttle quadrant, control yokes)
  - Cargo compartment (ribbed floor, structural ribs, troop benches, animated rear ramp)
  - Airfoil-profiled high-mounted wings, flaps, ailerons, external fuel tanks, nav lights
  - Four turboprop engine nacelles + 4 independently pivoted 4-blade propellers & blur discs
  - Tall swept vertical stabilizer, rudder, horizontal stabilizers & elevators
  - Retractable nose & tandem main landing gear assemblies with wheel pods and oleo struts

Coordinate conventions:
  * Blender native authoring space: Z-up, aircraft nose pointing -Y (glTF +Z),
    starboard (right wing) = -X, port (left wing) = +X, units = meters.

Usage:
  blender --background --python tools/blender/generate_military_transport_aircraft.py

License: Apache-2.0 (script) / CC0-1.0 (generated assets).
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import struct
import sys
from typing import Any

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_BLEND = REPO_ROOT / "assets" / "blender" / "operation_frontline_aircraft.blend"
OUTPUT_AIRCRAFT_DIR = REPO_ROOT / "apps" / "web-client" / "public" / "assets" / "aircraft"
TEX_SIZE = 512


# ==============================================================================
# SCENE & MESH HELPERS
# ==============================================================================


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def ensure_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def link_object(obj: bpy.types.Object, col: bpy.types.Collection) -> None:
    if obj.name not in col.objects:
        col.objects.link(obj)


def _fbm(size: int, seed: int, octaves: int = 4) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    y_idx = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    x_idx = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    for o in range(octaves):
        grid = max(4, 6 * (2**o))
        noise = rng.random((grid, grid), dtype=np.float32)
        gy = y_idx * grid
        gx = x_idx * grid
        y0 = np.floor(gy).astype(np.int32) % grid
        x0 = np.floor(gx).astype(np.int32) % grid
        y1 = (y0 + 1) % grid
        x1 = (x0 + 1) % grid
        ty = gy - np.floor(gy)
        tx = gx - np.floor(gx)
        ty = ty * ty * (3.0 - 2.0 * ty)
        tx = tx * tx * (3.0 - 2.0 * tx)
        c00 = noise[y0[:, None], x0[None, :]]
        c10 = noise[y0[:, None], x1[None, :]]
        c01 = noise[y1[:, None], x0[None, :]]
        c11 = noise[y1[:, None], x1[None, :]]
        top = c00 * (1.0 - tx[None, :]) + c10 * tx[None, :]
        bot = c01 * (1.0 - tx[None, :]) + c11 * tx[None, :]
        acc += (top * (1.0 - ty[:, None]) + bot * ty[:, None]) * amp
        norm += amp
        amp *= 0.5
    return acc / max(1e-6, norm)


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


def make_aircraft_pbr_material(
    name: str,
    base_rgb: tuple[float, float, float],
    roughness: float,
    metallic: float,
    seed: int,
    panel_grid: int = 8,
    rivets: bool = True,
    oil_streaks: bool = True,
    camo_rgb: tuple[float, float, float] | None = None,
    stripe_rgb: tuple[float, float, float] | None = None,
    tricolor: bool = False,
) -> bpy.types.Material:
    """Create a weathered military-aircraft PBR material with camo, tactical stripes, panel lines, and rivets."""
    mat = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    assert bsdf is not None

    n = _fbm(TEX_SIZE, seed, octaves=4)
    h = n.copy()
    idx = np.arange(TEX_SIZE)
    step = max(16, TEX_SIZE // panel_grid)
    seam = ((idx % step) < 2).astype(np.float32)
    seam_2d = np.maximum(seam[:, None], seam[None, :])
    h = np.clip(h - seam_2d * 0.42, 0.0, 1.0)

    if rivets:
        r_step = max(8, step // 4)
        near_seam = (((idx % step) == 4) | ((idx % step) == (step - 5))).astype(np.float32)
        dot_pos = ((idx % r_step) < 2).astype(np.float32)
        rivet_2d = np.maximum(near_seam[:, None] * dot_pos[None, :], dot_pos[:, None] * near_seam[None, :])
        h = np.clip(h + rivet_2d * 0.22, 0.0, 1.0)

    streak_mask = np.zeros((TEX_SIZE, TEX_SIZE), dtype=np.float32)
    if oil_streaks:
        col_n = _fbm(TEX_SIZE, seed + 55, octaves=3)
        streak_mask = np.clip((col_n - 0.58) * 2.2, 0.0, 1.0) * (1.0 - np.linspace(0, 1, TEX_SIZE, dtype=np.float32)[:, None] * 0.5)

    camo_mask = np.zeros((TEX_SIZE, TEX_SIZE), dtype=np.float32)
    if camo_rgb is not None:
        camo_n = _fbm(TEX_SIZE, seed + 199, octaves=3)
        camo_mask = np.clip((camo_n - 0.47) * 9.0, 0.0, 1.0)

    stripe_mask = np.zeros((TEX_SIZE, TEX_SIZE), dtype=np.float32)
    if stripe_rgb is not None:
        y_norm = np.linspace(0.0, 1.0, TEX_SIZE, dtype=np.float32)[:, None]
        stripe_mask = (((y_norm > 0.42) & (y_norm < 0.50)) | ((y_norm > 0.54) & (y_norm < 0.58))).astype(np.float32)
        stripe_mask = np.broadcast_to(stripe_mask, (TEX_SIZE, TEX_SIZE)).copy()

    albedo = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    delta = (n - 0.5) * 0.07 - seam_2d * 0.08 - streak_mask * 0.07
    y_norm_2d = np.broadcast_to(np.linspace(0.0, 1.0, TEX_SIZE, dtype=np.float32)[:, None], (TEX_SIZE, TEX_SIZE))
    saffron_band = ((y_norm_2d > 0.36) & (y_norm_2d <= 0.44)).astype(np.float32) if tricolor else None
    white_band = ((y_norm_2d > 0.44) & (y_norm_2d <= 0.52)).astype(np.float32) if tricolor else None
    green_band = ((y_norm_2d > 0.52) & (y_norm_2d <= 0.60)).astype(np.float32) if tricolor else None
    saffron_rgb = (0.98, 0.48, 0.08)
    pure_white_rgb = (0.96, 0.96, 0.96)
    india_green_rgb = (0.07, 0.46, 0.14)

    for ch in range(3):
        col = base_rgb[ch]
        if camo_rgb is not None:
            col = col * (1.0 - camo_mask) + camo_rgb[ch] * camo_mask
        if stripe_rgb is not None:
            col = col * (1.0 - stripe_mask) + stripe_rgb[ch] * stripe_mask
        if tricolor and saffron_band is not None and white_band is not None and green_band is not None:
            col = col * (1.0 - saffron_band) + saffron_rgb[ch] * saffron_band
            col = col * (1.0 - white_band) + pure_white_rgb[ch] * white_band
            col = col * (1.0 - green_band) + india_green_rgb[ch] * green_band
        albedo[..., ch] = np.clip(col + delta, 0.02, 0.98)

    orm = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    orm[..., 0] = np.clip(0.88 - seam_2d * 0.35 - streak_mask * 0.15, 0.35, 1.0)
    orm[..., 1] = np.clip(roughness + (0.5 - n) * 0.14 - streak_mask * 0.16, 0.12, 0.96)
    orm[..., 2] = np.clip(metallic + seam_2d * 0.12, 0.0, 1.0)

    img_base = _array_to_image(f"{name}_BaseColor", albedo, "sRGB")
    img_orm = _array_to_image(f"{name}_ORM", orm, "Non-Color")
    img_nrm = _array_to_image(f"{name}_Normal", _height_to_normal(h, 2.4), "Non-Color")

    tex_base = nt.nodes.new("ShaderNodeTexImage")
    tex_base.image = img_base
    nt.links.new(tex_base.outputs["Color"], bsdf.inputs["Base Color"])

    tex_orm = nt.nodes.new("ShaderNodeTexImage")
    tex_orm.image = img_orm
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.image = img_nrm
    nrm_node = nt.nodes.new("ShaderNodeNormalMap")
    nrm_node.inputs["Strength"].default_value = 0.75
    nt.links.new(tex_nrm.outputs["Color"], nrm_node.inputs["Color"])
    nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def make_base_material(
    name: str,
    rgba: tuple[float, float, float, float],
    roughness: float = 0.65,
    metallic: float = 0.25,
    alpha: float = 1.0,
    emission: tuple[float, float, float] | None = None,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if alpha < 0.99:
            bsdf.inputs["Alpha"].default_value = alpha
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 3.5
    return mat


def loft_rings(
    bm: bmesh.types.BMesh,
    rings: list[list[Vector]],
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    vert_rings = [[bm.verts.new(p) for p in ring] for ring in rings]
    n_seg = len(rings[0])
    for i in range(len(vert_rings) - 1):
        r0 = vert_rings[i]
        r1 = vert_rings[i + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    if cap_start and len(vert_rings) > 0:
        bm.faces.new(list(reversed(vert_rings[0])))
    if cap_end and len(vert_rings) > 0:
        bm.faces.new(vert_rings[-1])


def add_box(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    mat = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    if bevel > 0.0:
        edges = list({e for v in ret["verts"] for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)


def add_cyl(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    r1: float,
    r2: float,
    depth: float,
    segments: int = 18,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    mat = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r1,
        radius2=r2,
        depth=depth,
        matrix=mat,
    )


def finish_mesh(
    bm: bmesh.types.BMesh,
    name: str,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    parent: bpy.types.Object | None = None,
    smooth: bool = True,
) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    # Clean box-projected UVs
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer.data[li].uv = (v.x * 0.12 + 0.5, v.y * 0.12 + 0.5)
            elif ax >= ay:
                uv_layer.data[li].uv = (v.y * 0.12 + 0.5, v.z * 0.12 + 0.5)
            else:
                uv_layer.data[li].uv = (v.x * 0.12 + 0.5, v.z * 0.12 + 0.5)

    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    link_object(obj, col)
    if parent is not None:
        obj.parent = parent
    return obj


# ==============================================================================
# 1. AERODYNAMIC FUSELAGE + SPONSONS + CARGO INTERIOR + REAR RAMP
# ==============================================================================


def build_fuselage(
    mats: dict[str, bpy.types.Material],
    col: bpy.types.Collection,
    root: bpy.types.Object,
) -> list[bpy.types.Object]:
    """Loft a 30m C-130-style fuselage from radome nose (-15.0m) to tailcone (+15.0m)."""
    objs: list[bpy.types.Object] = []

    # (y_pos, half_width_x, height_top, height_bot, z_center, flat_bottom)
    stations: list[tuple[float, float, float, float, float, float]] = [
        (-15.0, 0.28, 0.25, 0.25, 2.35, 0.0),  # Radome tip
        (-14.3, 0.88, 0.78, 0.72, 2.40, 0.10),  # Nose cone
        (-13.2, 1.48, 1.32, 1.05, 2.55, 0.20),  # Nose-to-windshield transition
        (-11.8, 1.92, 1.95, 1.38, 2.85, 0.35),  # Stepped flight deck brow
        (-9.8, 2.12, 2.15, 1.52, 2.95, 0.48),  # Forward cabin
        (-5.5, 2.15, 2.18, 1.55, 2.95, 0.52),  # Wingbox front
        (0.0, 2.15, 2.18, 1.55, 2.95, 0.52),  # Mid cargo bay
        (5.5, 2.12, 2.15, 1.52, 2.95, 0.50),  # Aft cargo bay
        (8.6, 1.95, 2.05, 1.12, 3.25, 0.42),  # Upswept cargo ramp hinge
        (11.8, 1.45, 1.75, 0.75, 3.85, 0.25),  # Aft beavertail
        (14.2, 0.78, 1.18, 0.48, 4.35, 0.10),  # Tailcone taper
        (15.2, 0.22, 0.42, 0.22, 4.55, 0.0),  # Tailcone tip
    ]

    n_seg = 28
    rings: list[list[Vector]] = []
    for y, hw, ht, hb, zc, flat in stations:
        ring: list[Vector] = []
        for i in range(n_seg):
            ang = (2.0 * math.pi * i) / n_seg
            ca = math.cos(ang)
            sa = math.sin(ang)
            rx = hw * (abs(ca) ** 0.88) * (1.0 if ca >= 0 else -1.0)
            rz = (ht if sa >= 0 else hb) * (abs(sa) ** (0.85 if sa >= 0 else 1.0 + flat * 0.45))
            if sa < 0:
                rz = -rz
                if flat > 0.0 and sa < -0.55:
                    rz = max(rz, -hb * (1.0 - flat * 0.14))
            ring.append(Vector((rx, y, zc + rz)))
        rings.append(ring)

    bm = bmesh.new()
    loft_rings(bm, rings, cap_start=True, cap_end=True)

    # Twin lower landing-gear wheel-well sponsons along the belly sides
    for side in (-1.0, 1.0):
        add_box(bm, (side * 2.24, 0.4, 2.02), (0.85, 7.6, 1.25), bevel=0.22)
    # Dorsal avionics spine & VHF blade antennas
    add_box(bm, (0.0, -2.5, 5.18), (0.55, 12.5, 0.26), bevel=0.06)
    add_box(bm, (0.0, -7.2, 5.55), (0.06, 0.45, 0.55), (0.25, 0.0, 0.0), bevel=0.01)
    add_box(bm, (0.0, 4.8, 5.45), (0.06, 0.38, 0.45), (0.25, 0.0, 0.0), bevel=0.01)
    objs.append(finish_mesh(bm, "Aircraft_Fuselage", mats["hull_grey"], col, root, smooth=True))

    # Nose radome cap (matte dark charcoal)
    rbm = bmesh.new()
    loft_rings(rbm, rings[:3], cap_start=True, cap_end=True)
    objs.append(finish_mesh(rbm, "Aircraft_Radome", mats["radome_dark"], col, root, smooth=True))

    # Multi-pane flight deck windshield + eyebrow windows
    gbm = bmesh.new()
    for sx in (-0.52, 0.52):
        add_box(gbm, (sx, -12.68, 3.82), (0.86, 0.10, 0.62), (0.56, 0.0, sx * -0.28), bevel=0.02)
    for sx in (-1.22, 1.22):
        add_box(gbm, (sx, -12.18, 3.82), (0.10, 0.92, 0.58), (0.18, 0.0, sx * 0.22), bevel=0.02)
    # Side fuselage porthole windows
    for sx in (-2.14, 2.14):
        for wy in (-8.5, -5.0, 2.5, 5.8):
            add_cyl(gbm, (sx, wy, 3.25), 0.24, 0.24, 0.08, 14, (0.0, math.pi * 0.5, 0.0))
    objs.append(finish_mesh(gbm, "Aircraft_CockpitGlass", mats["glass"], col, root, smooth=True))

    # Cockpit interior (seats, instrument panel, throttle quadrant, dual yokes)
    cbm = bmesh.new()
    add_box(cbm, (0.0, -11.6, 2.65), (3.0, 2.4, 0.14))  # cockpit deck
    add_box(cbm, (0.0, -12.35, 3.22), (2.4, 0.55, 0.52), (0.25, 0.0, 0.0), bevel=0.04)  # dash
    add_box(cbm, (0.0, -11.95, 3.02), (0.34, 0.65, 0.42), bevel=0.02)  # center pedestal
    for sx in (-0.68, 0.68):
        add_box(cbm, (sx, -11.35, 2.95), (0.58, 0.58, 0.16), bevel=0.03)  # seat pan
        add_box(cbm, (sx, -11.08, 3.42), (0.54, 0.16, 0.85), (0.12, 0.0, 0.0), bevel=0.03)  # back
        add_cyl(cbm, (sx, -11.88, 3.12), 0.035, 0.035, 0.55, 10)  # yoke column
        add_box(cbm, (sx, -11.88, 3.38), (0.34, 0.05, 0.14), bevel=0.02)  # yoke wheel
    objs.append(finish_mesh(cbm, "Aircraft_CockpitInterior", mats["interior_dark"], col, root))

    # Cargo compartment interior (ribbed floor, fuselage ribs, troop benches, overhead lights)
    ibm = bmesh.new()
    add_box(ibm, (0.0, -1.0, 1.56), (3.25, 15.2, 0.14))  # cargo deck
    for ry in range(-7, 8, 2):
        add_box(ibm, (-1.62, float(ry), 2.95), (0.14, 0.16, 2.75))
        add_box(ibm, (1.62, float(ry), 2.95), (0.14, 0.16, 2.75))
        add_box(ibm, (0.0, float(ry), 4.32), (3.35, 0.16, 0.14))
    for sx in (-1.38, 1.38):
        add_box(ibm, (sx, -1.0, 2.02), (0.45, 12.6, 0.08), bevel=0.02)  # troop benches
    objs.append(finish_mesh(ibm, "Aircraft_CargoInterior", mats["cargo_metal"], col, root))

    # Animated Rear Cargo Ramp (pivoted cleanly at hinge Y = +6.8m, Z = 1.62m)
    ramp_pivot = bpy.data.objects.new("Aircraft_RearRamp_Pivot", None)
    ramp_pivot.location = Vector((0.0, 6.8, 1.62))
    ramp_pivot.parent = root
    link_object(ramp_pivot, col)
    ramp_bm = bmesh.new()
    add_box(ramp_bm, (0.0, 1.65, 0.18), (3.15, 3.35, 0.18), (-0.12, 0.0, 0.0), bevel=0.03)
    for sx in (-1.42, 1.42):
        add_box(ramp_bm, (sx, 1.65, 0.38), (0.14, 3.20, 0.24), (-0.12, 0.0, 0.0))
    objs.append(finish_mesh(ramp_bm, "Aircraft_RearRamp", mats["cargo_metal"], col, ramp_pivot))
    objs.append(ramp_pivot)

    return objs


# ==============================================================================
# 2. HIGH-MOUNTED WINGS, FLAPS, AILERONS, TAIL & 4 TURBOPROP ENGINES
# ==============================================================================


def _airfoil_ring(x: float, y_le: float, chord: float, thickness: float, z: float) -> list[Vector]:
    """Generate a 14-point cambered NACA-style airfoil section at spanwise coordinate x."""
    pts: list[Vector] = []
    # Upper surface leading -> trailing
    for i in range(8):
        t = i / 7.0
        yt = 5.0 * thickness * (0.2969 * math.sqrt(max(0.0, t)) - 0.126 * t - 0.3516 * t * t + 0.2843 * t**3 - 0.1015 * t**4)
        camber = 0.022 * chord * math.sin(math.pi * t)
        pts.append(Vector((x, y_le + t * chord, z + yt + camber)))
    # Lower surface trailing -> leading
    for i in range(6, 0, -1):
        t = i / 7.0
        yt = 5.0 * thickness * (0.2969 * math.sqrt(max(0.0, t)) - 0.126 * t - 0.3516 * t * t + 0.2843 * t**3 - 0.1015 * t**4)
        camber = 0.022 * chord * math.sin(math.pi * t)
        pts.append(Vector((x, y_le + t * chord, z - yt * 0.72 + camber)))
    return pts


def build_wings_and_tail(
    mats: dict[str, bpy.types.Material],
    col: bpy.types.Collection,
    root: bpy.types.Object,
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []

    # High-mounted main wings (40.4m total wingspan: X = -20.2m to +20.2m)
    wing_bm = bmesh.new()
    for side in (-1.0, 1.0):
        stations = [
            (side * 1.9, -4.4, 4.85, 0.72, 4.78),
            (side * 6.5, -4.2, 4.55, 0.64, 4.85),
            (side * 13.0, -3.5, 3.65, 0.46, 4.98),
            (side * 20.2, -2.5, 2.15, 0.24, 5.12),
        ]
        rings = [_airfoil_ring(x, yle, ch, th, z) for x, yle, ch, th, z in stations]
        if side < 0:
            rings = list(reversed(rings))
        loft_rings(wing_bm, rings, cap_start=True, cap_end=True)

        # Underwing auxiliary fuel tank between inner & outer engines
        add_cyl(wing_bm, (side * 8.2, -2.4, 3.92), 0.38, 0.38, 4.4, 14, (math.pi * 0.5, 0.0, 0.0))
        add_box(wing_bm, (side * 8.2, -2.4, 4.38), (0.14, 1.6, 0.55))

        # Flaps & ailerons along trailing edge
        add_box(wing_bm, (side * 7.8, 0.42, 4.76), (7.6, 0.72, 0.14), (-0.08, 0.0, 0.0), bevel=0.02)
        add_box(wing_bm, (side * 16.0, 0.05, 5.02), (6.4, 0.58, 0.11), (-0.04, 0.0, 0.0), bevel=0.02)
    objs.append(finish_mesh(wing_bm, "Aircraft_Wings", mats["hull_grey"], col, root, smooth=True))

    # Wingtip navigation lights (port = red +X, starboard = green -X)
    nav_l = bmesh.new()
    add_box(nav_l, (20.25, -2.2, 5.12), (0.18, 0.32, 0.14), bevel=0.04)
    objs.append(finish_mesh(nav_l, "Aircraft_NavLight_Port", mats["nav_red"], col, root))
    nav_r = bmesh.new()
    add_box(nav_r, (-20.25, -2.2, 5.12), (0.18, 0.32, 0.14), bevel=0.04)
    objs.append(finish_mesh(nav_r, "Aircraft_NavLight_Starboard", mats["nav_green"], col, root))

    # Tail assembly: tall swept vertical stabilizer (reaches Z = 11.8m) + horizontal stabilizers
    tail_bm = bmesh.new()
    # Vertical fin lofted vertically
    v_rings: list[list[Vector]] = []
    for z, yle, ch, th in (
        (4.45, 7.6, 6.2, 0.44),
        (6.6, 9.4, 4.7, 0.34),
        (9.5, 11.2, 3.3, 0.24),
        (11.8, 12.2, 2.2, 0.16),
    ):
        v_rings.append(
            [
                Vector((0.0, yle, z)),
                Vector((th, yle + ch * 0.28, z)),
                Vector((th * 0.65, yle + ch * 0.75, z)),
                Vector((0.0, yle + ch, z)),
                Vector((-th * 0.65, yle + ch * 0.75, z)),
                Vector((-th, yle + ch * 0.28, z)),
            ]
        )
    loft_rings(tail_bm, v_rings, cap_start=True, cap_end=True)

    # Horizontal stabilizers (16.0m tail span)
    for side in (-1.0, 1.0):
        h_stations = [
            (side * 0.6, 10.6, 3.3, 0.32, 4.75),
            (side * 4.5, 11.3, 2.5, 0.24, 4.82),
            (side * 8.0, 12.0, 1.5, 0.15, 4.88),
        ]
        h_rings = [_airfoil_ring(x, yle, ch, th, z) for x, yle, ch, th, z in h_stations]
        if side < 0:
            h_rings = list(reversed(h_rings))
        loft_rings(tail_bm, h_rings, cap_start=True, cap_end=True)
    objs.append(finish_mesh(tail_bm, "Aircraft_Tail", mats["tail_livery"], col, root, smooth=True))

    return objs


def build_engines_and_propellers(
    mats: dict[str, bpy.types.Material],
    col: bpy.types.Collection,
    root: bpy.types.Object,
) -> list[bpy.types.Object]:
    """Build 4 turboprop nacelles + 4 independently pivoted 4-blade propellers & blur discs."""
    objs: list[bpy.types.Object] = []
    engine_specs = [
        ("L1", 5.2, -5.15, 4.55),
        ("L2", 10.6, -4.65, 4.70),
        ("R1", -5.2, -5.15, 4.55),
        ("R2", -10.6, -4.65, 4.70),
    ]

    nacelle_bm = bmesh.new()
    exhaust_bm = bmesh.new()
    for tag, ex, ey, ez in engine_specs:
        # Sculpted engine nacelle pod + lower chin air intake scoop
        add_cyl(nacelle_bm, (ex, ey + 1.45, ez), 0.56, 0.44, 4.2, 16, (math.pi * 0.5, 0.0, 0.0))
        add_box(nacelle_bm, (ex, ey + 0.35, ez - 0.48), (0.58, 1.35, 0.42), bevel=0.08)
        # Jetpipe exhaust nozzle aft of nacelle
        add_cyl(exhaust_bm, (ex, ey + 3.65, ez - 0.12), 0.22, 0.26, 0.72, 12, (math.pi * 0.5, 0.0, 0.0))

        # Independently pivoted 4-blade propeller assembly (spin around local Y)
        prop_pivot = bpy.data.objects.new(f"Propeller_{tag}", None)
        prop_pivot.location = Vector((ex, ey - 0.72, ez))
        prop_pivot.parent = root
        link_object(prop_pivot, col)

        pbm = bmesh.new()
        add_cyl(pbm, (0.0, -0.22, 0.0), 0.06, 0.34, 0.62, 14, (math.pi * 0.5, 0.0, 0.0))  # spinner
        for b in range(4):
            ang = b * (math.pi * 0.5)
            rot = Euler((0.0, ang, 0.0), "XYZ").to_matrix()
            blade_center = rot @ Vector((0.0, 0.0, 1.12))
            add_box(
                pbm,
                (blade_center.x, blade_center.y, blade_center.z),
                (0.24, 0.05, 1.95),
                (0.0, ang, 0.28),
                bevel=0.015,
            )
        objs.append(finish_mesh(pbm, f"Propeller_{tag}_Blades", mats["prop_dark"], col, prop_pivot))

        # Semi-transparent motion-blur disc for high-RPM flight
        blur_bm = bmesh.new()
        add_cyl(blur_bm, (0.0, 0.0, 0.0), 2.08, 2.08, 0.02, 24, (math.pi * 0.5, 0.0, 0.0))
        objs.append(finish_mesh(blur_bm, f"PropBlur_{tag}", mats["prop_blur"], col, prop_pivot))
        objs.append(prop_pivot)

    objs.append(finish_mesh(nacelle_bm, "Aircraft_EngineNacelles", mats["nacelle_accent"], col, root))
    objs.append(finish_mesh(exhaust_bm, "Aircraft_EngineExhausts", mats["metal_dark"], col, root))
    return objs


# ==============================================================================
# 3. RETRACTABLE LANDING GEAR (NOSE + TANDEM MAIN GEAR)
# ==============================================================================


def build_landing_gear(
    mats: dict[str, bpy.types.Material],
    col: bpy.types.Collection,
    root: bpy.types.Object,
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []

    # Nose gear (retractable pivot at Y = -11.4m, Z = 1.65m)
    nose_pivot = bpy.data.objects.new("Gear_Nose", None)
    nose_pivot.location = Vector((0.0, -11.4, 1.65))
    nose_pivot.parent = root
    link_object(nose_pivot, col)
    sbm = bmesh.new()
    tbm = bmesh.new()
    add_cyl(sbm, (0.0, 0.0, -0.62), 0.09, 0.075, 1.24, 12)
    add_cyl(sbm, (0.0, 0.0, -1.24), 0.06, 0.06, 0.62, 10, (0.0, math.pi * 0.5, 0.0))
    for sx in (-0.24, 0.24):
        add_cyl(tbm, (sx, 0.0, -1.24), 0.41, 0.41, 0.22, 18, (0.0, math.pi * 0.5, 0.0))
    objs.append(finish_mesh(sbm, "Gear_Nose_Strut", mats["metal_dark"], col, nose_pivot))
    objs.append(finish_mesh(tbm, "Gear_Nose_Tires", mats["tire_rubber"], col, nose_pivot))
    objs.append(nose_pivot)

    # Left & right tandem main landing gear (2 wheels per side)
    for tag, sx in (("L", 2.24), ("R", -2.24)):
        gear_pivot = bpy.data.objects.new(f"Gear_Main_{tag}", None)
        gear_pivot.location = Vector((sx, 0.2, 1.75))
        gear_pivot.parent = root
        link_object(gear_pivot, col)
        ms = bmesh.new()
        mt = bmesh.new()
        for wy in (-0.82, 0.82):
            add_cyl(ms, (0.0, wy, -0.55), 0.11, 0.09, 1.10, 12)
            add_cyl(mt, (0.0, wy, -1.12), 0.63, 0.63, 0.42, 20, (0.0, math.pi * 0.5, 0.0))
        objs.append(finish_mesh(ms, f"Gear_Main_{tag}_Struts", mats["metal_dark"], col, gear_pivot))
        objs.append(finish_mesh(mt, f"Gear_Main_{tag}_Tires", mats["tire_rubber"], col, gear_pivot))
        objs.append(gear_pivot)

    return objs


# ==============================================================================
# MAIN & VALIDATION
# ==============================================================================


def export_glb(filepath: Path, objs: list[bpy.types.Object]) -> dict[str, Any]:
    filepath.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.hide_viewport = False
        obj.select_set(True)

    rna_props = bpy.ops.export_scene.gltf.get_rna_type().properties
    supported = {p.identifier for p in rna_props}
    fmt = "WEBP"
    if "export_image_format" in supported:
        allowed = {item.identifier for item in rna_props["export_image_format"].enum_items}
        if fmt not in allowed:
            fmt = "AUTO"
    desired: dict[str, Any] = {
        "filepath": str(filepath),
        "export_format": "GLB",
        "use_selection": True,
        "export_yup": True,
        "export_apply": False,
        "export_texcoords": True,
        "export_normals": True,
        "export_materials": "EXPORT",
        "export_image_format": fmt,
        "export_image_quality": 82,
        "export_image_add_webp": False,
        "export_animations": False,
        "export_extras": True,
    }
    bpy.ops.export_scene.gltf(**{k: v for k, v in desired.items() if k in supported})

    raw = filepath.read_bytes()
    magic, version, length = struct.unpack_from("<III", raw, 0)
    assert magic == 0x46546C67 and version == 2 and length == len(raw)
    chunk_len, _ = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))
    return {
        "path": str(filepath.relative_to(REPO_ROOT)),
        "bytes": len(raw),
        "meshes": len(gltf.get("meshes", [])),
        "materials": len(gltf.get("materials", [])),
    }


def export_decimated_lod(
    objs: list[bpy.types.Object],
    ratio: float,
    filepath: Path,
    skip_tokens: tuple[str, ...] = (),
) -> dict[str, Any]:
    """Create a temporary decimated LOD copy, export to GLB, and clean up cleanly."""
    tmp_col = ensure_collection(f"_TmpLod_{int(ratio * 100)}")
    cloned_map: dict[bpy.types.Object, bpy.types.Object] = {}
    clones: list[bpy.types.Object] = []

    for src in objs:
        if any(tok in src.name for tok in skip_tokens):
            continue
        dup = src.copy()
        if src.type == "MESH":
            dup.data = src.data.copy()
        link_object(dup, tmp_col)
        cloned_map[src] = dup
        clones.append(dup)

    for src, dup in cloned_map.items():
        if src.parent in cloned_map:
            dup.parent = cloned_map[src.parent]
        if dup.type == "MESH" and len(dup.data.polygons) > 24:
            dec = dup.modifiers.new(name="LOD_Decimate", type="DECIMATE")
            dec.ratio = ratio
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            new_mesh = bpy.data.meshes.new_from_object(dup.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
            old_mesh = dup.data
            dup.modifiers.remove(dec)
            dup.data = new_mesh
            if old_mesh.users == 0:
                bpy.data.meshes.remove(old_mesh)

    try:
        return export_glb(filepath, clones)
    finally:
        for obj in list(tmp_col.objects):
            m = obj.data if obj.type == "MESH" else None
            bpy.data.objects.remove(obj, do_unlink=True)
            if m is not None and m.users == 0:
                bpy.data.meshes.remove(m)
        bpy.data.collections.remove(tmp_col)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build Operation Frontline C-130 transport aircraft.")
    parser.add_argument("--output-blend", type=Path, default=DEFAULT_BLEND)
    script_args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    args = parser.parse_args(script_args)

    print(f"[Operation Frontline] Building C-130 transport aircraft in Blender {bpy.app.version_string}...")
    clear_scene()
    col = ensure_collection("Military_Transport_Aircraft")

    mats = {
        "hull_grey": make_aircraft_pbr_material(
            "Mat_Aircraft_WhiteIAF",
            (0.86, 0.88, 0.87),
            0.48,
            0.22,
            seed=701,
            panel_grid=8,
            rivets=True,
            oil_streaks=True,
            camo_rgb=(0.76, 0.80, 0.75),
        ),
        "tail_livery": make_aircraft_pbr_material(
            "Mat_Aircraft_TailTricolor",
            (0.86, 0.88, 0.87),
            0.46,
            0.22,
            seed=706,
            panel_grid=6,
            rivets=True,
            oil_streaks=False,
            tricolor=True,
        ),
        "nacelle_accent": make_aircraft_pbr_material(
            "Mat_Aircraft_NacelleIndianMil",
            (0.16, 0.30, 0.16),
            0.52,
            0.34,
            seed=707,
            panel_grid=6,
            rivets=True,
            oil_streaks=True,
            stripe_rgb=(0.98, 0.48, 0.08),
        ),
        "radome_dark": make_aircraft_pbr_material(
            "Mat_Aircraft_Radome",
            (0.11, 0.12, 0.13),
            0.56,
            0.14,
            seed=702,
            panel_grid=4,
            rivets=False,
            oil_streaks=False,
            stripe_rgb=(0.98, 0.48, 0.08),
        ),
        "metal_dark": make_aircraft_pbr_material("Mat_Aircraft_MetalDark", (0.18, 0.19, 0.21), 0.42, 0.82, seed=703, panel_grid=6, rivets=True, oil_streaks=True),
        "cargo_metal": make_aircraft_pbr_material("Mat_Aircraft_CargoMetal", (0.20, 0.30, 0.19), 0.54, 0.58, seed=704, panel_grid=10, rivets=True, oil_streaks=True),
        "interior_dark": make_base_material("Mat_Aircraft_CockpitDark", (0.12, 0.13, 0.14, 1.0), 0.72, 0.18),
        "prop_dark": make_aircraft_pbr_material(
            "Mat_Aircraft_Propeller",
            (0.08, 0.08, 0.09),
            0.46,
            0.35,
            seed=708,
            panel_grid=4,
            rivets=False,
            oil_streaks=False,
            stripe_rgb=(0.98, 0.48, 0.08),
        ),
        "prop_blur": make_base_material("Mat_Aircraft_PropBlur", (0.85, 0.86, 0.84, 1.0), 0.40, 0.05, alpha=0.22),
        "tire_rubber": make_aircraft_pbr_material("Mat_Aircraft_TireRubber", (0.07, 0.07, 0.08), 0.90, 0.02, seed=705, panel_grid=12, rivets=False, oil_streaks=False),
        "glass": make_base_material("Mat_Aircraft_Glass", (0.08, 0.18, 0.26, 1.0), 0.08, 0.18, alpha=0.64),
        "nav_red": make_base_material("Mat_Aircraft_NavRed", (0.95, 0.12, 0.10, 1.0), 0.2, 0.0, emission=(1.0, 0.12, 0.08)),
        "nav_green": make_base_material("Mat_Aircraft_NavGreen", (0.10, 0.95, 0.22, 1.0), 0.2, 0.0, emission=(0.10, 1.0, 0.20)),
    }

    root = bpy.data.objects.new("Aircraft_Transport_Root", None)
    root["project"] = "Operation Frontline"
    root["assetType"] = "aircraft"
    root["model"] = "Tactical-C130-Transport"
    link_object(root, col)

    objs: list[bpy.types.Object] = [root]
    objs.extend(build_fuselage(mats, col, root))
    objs.extend(build_wings_and_tail(mats, col, root))
    objs.extend(build_engines_and_propellers(mats, col, root))
    objs.extend(build_landing_gear(mats, col, root))

    mesh_objs = [o for o in objs if o.type == "MESH"]
    total_verts = sum(len(o.data.vertices) for o in mesh_objs)
    total_polys = sum(len(o.data.polygons) for o in mesh_objs)
    pivots = [o.name for o in objs if o.type == "EMPTY" and o is not root]

    args.output_blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(args.output_blend))

    lod0_rep = export_glb(OUTPUT_AIRCRAFT_DIR / "military-transport.glb", objs)
    lod1_rep = export_decimated_lod(objs, 0.50, OUTPUT_AIRCRAFT_DIR / "aircraft-lod1.glb", skip_tokens=("CockpitInterior",))
    lod2_rep = export_decimated_lod(objs, 0.25, OUTPUT_AIRCRAFT_DIR / "aircraft-lod2.glb", skip_tokens=("CockpitInterior", "CargoInterior"))

    print("\n" + "=" * 76)
    print("OPERATION FRONTLINE — PHASES 2-3 AIRCRAFT PBR & GLB/LOD REPORT")
    print("=" * 76)
    print(f"  Blender:      {bpy.app.version_string}")
    print(f"  Saved .blend: {args.output_blend}")
    print(f"  LOD0 Mesh:    {len(mesh_objs)} meshes | {total_verts:,} verts | {total_polys:,} polys")
    print(f"  Anim Pivots:  {', '.join(pivots)}")
    for rep in (lod0_rep, lod1_rep, lod2_rep):
        print(f"  [PASS] {rep['path']:<56} {rep['bytes'] / 1024:7.1f} KB (meshes={rep['meshes']}, mats={rep['materials']})")
    print("=" * 76 + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

