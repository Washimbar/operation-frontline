#!/usr/bin/env python3
"""Operation Frontline — Procedural Realistic 3D Weapons, Vehicles & Buildings Generator (Blender Python).

Generates original CC0 glTF 2.0 (.glb) assets with packed WebP PBR textures (BaseColor, Normal,
AO/Roughness/Metallic) directly aligned with Babylon.js coordinate & pivot conventions:

  * Weapons (origin at pistol grip, pointing Blender -Y -> glTF +Z):
      - apps/web-client/public/assets/weapons/pistol-realistic.glb
      - apps/web-client/public/assets/weapons/sniper-realistic.glb
  * Vehicles (bottom of tires at Z=0, front facing Blender -Y -> glTF +Z):
      - apps/web-client/public/assets/vehicles/jeep-realistic.glb
      - apps/web-client/public/assets/vehicles/buggy-realistic.glb
  * Buildings & Tactical Cover (normalized unit 1x1x1m box X/Y in [-0.5, 0.5], Z in [0, 1]
    so Babylon.js scales cleanly to every ArenaBlock collider without physics mismatch):
      - apps/web-client/public/assets/buildings/concrete-bunker.glb
      - apps/web-client/public/assets/buildings/steel-container.glb
      - apps/web-client/public/assets/buildings/military-crate.glb
      - apps/web-client/public/assets/buildings/sandbag-wall.glb

Usage:
  blender --background --python tools/blender/generate_tactical_world_assets.py

License: Apache-2.0 (script) / CC0-1.0 (generated assets).
"""

from __future__ import annotations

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
PUBLIC_ASSETS = REPO_ROOT / "apps" / "web-client" / "public" / "assets"
TEX_SIZE = 256


# ==============================================================================
# SCENE & PBR TEXTURE HELPERS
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


def make_pbr_material(
    name: str,
    base_rgb: tuple[float, float, float],
    roughness: float,
    metallic: float,
    seed: int,
    variation: float = 0.08,
    bump_strength: float = 1.8,
    stripe_freq: int = 0,
    grid_freq: int = 0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    assert bsdf is not None

    n = _fbm(TEX_SIZE, seed, octaves=4)
    h = n.copy()
    if stripe_freq > 0:
        x = np.linspace(0, stripe_freq * math.pi * 2, TEX_SIZE, endpoint=False, dtype=np.float32)
        h = np.clip(h * 0.45 + (0.5 + 0.5 * np.sin(x)[None, :]) * 0.55, 0.0, 1.0)
    if grid_freq > 0:
        idx = np.arange(TEX_SIZE)
        step = max(8, TEX_SIZE // grid_freq)
        seam = ((idx % step) < 3).astype(np.float32)
        seam_2d = np.maximum(seam[:, None], seam[None, :])
        h = np.clip(h - seam_2d * 0.35, 0.0, 1.0)

    albedo = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    delta = (h - 0.5) * 2.0 * variation
    for ch in range(3):
        albedo[..., ch] = np.clip(base_rgb[ch] + delta, 0.01, 0.98)

    orm = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    orm[..., 0] = np.clip(0.75 + h * 0.25, 0.4, 1.0)  # AO
    orm[..., 1] = np.clip(roughness + (0.5 - n) * 0.14, 0.06, 0.98)  # Roughness
    orm[..., 2] = metallic  # Metallic

    img_base = _array_to_image(f"{name}_BaseColor", albedo, "sRGB")
    img_orm = _array_to_image(f"{name}_ORM", orm, "Non-Color")
    img_nrm = _array_to_image(f"{name}_Normal", _height_to_normal(h, bump_strength), "Non-Color")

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
    nrm_node.inputs["Strength"].default_value = 0.7
    nt.links.new(tex_nrm.outputs["Color"], nrm_node.inputs["Color"])
    nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"

    return mat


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
        verts = ret["verts"]
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)


def add_cyl(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    radius1: float,
    radius2: float,
    depth: float,
    segments: int = 16,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    mat = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
        matrix=mat,
    )


def add_tube(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    radius: float,
    segments: int = 10,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    dv = v1 - v0
    length = dv.length
    if length < 1e-4:
        return
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(dv.normalized())
    mat = Matrix.Translation((v0 + v1) * 0.5) @ quat.to_matrix().to_4x4()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=mat,
    )


def finish_mesh(
    bm: bmesh.types.BMesh,
    name: str,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    smooth: bool = True,
) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    # Clean triplanar box UVs
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer.data[li].uv = (v.x * 1.2 + 0.5, v.y * 1.2 + 0.5)
            elif ax >= ay:
                uv_layer.data[li].uv = (v.y * 1.2 + 0.5, v.z * 1.2 + 0.5)
            else:
                uv_layer.data[li].uv = (v.x * 1.2 + 0.5, v.z * 1.2 + 0.5)

    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    link_object(obj, col)
    return obj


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
        "export_apply": True,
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


# ==============================================================================
# 1. WEAPONS (Origin at grip, forward = Blender -Y -> glTF +Z)
# ==============================================================================


def build_pistol(mats: dict[str, bpy.types.Material]) -> dict[str, Any]:
    col = ensure_collection("Asset_Pistol")
    root = bpy.data.objects.new("Weapon_Pistol_Root", None)
    link_object(root, col)

    metal_bm = bmesh.new()
    poly_bm = bmesh.new()
    accent_bm = bmesh.new()

    # Machined steel slide with rear/front serration blocks & sights
    add_box(metal_bm, (0.0, -0.072, 0.082), (0.029, 0.215, 0.032), bevel=0.0035)
    # Threaded barrel protruding forward (-Y)
    add_cyl(metal_bm, (0.0, -0.190, 0.083), 0.0085, 0.0085, 0.036, 14, (math.pi * 0.5, 0.0, 0.0))
    # Rear & front sights
    add_box(metal_bm, (-0.008, 0.022, 0.102), (0.006, 0.011, 0.009), bevel=0.001)
    add_box(metal_bm, (0.008, 0.022, 0.102), (0.006, 0.011, 0.009), bevel=0.001)
    add_box(metal_bm, (0.0, -0.168, 0.101), (0.005, 0.011, 0.009), bevel=0.001)
    # Trigger & magazine baseplate
    add_box(metal_bm, (0.0, -0.056, 0.032), (0.006, 0.010, 0.024), (0.35, 0.0, 0.0), bevel=0.001)
    add_box(accent_bm, (0.0, 0.015, -0.058), (0.029, 0.044, 0.012), (-0.28, 0.0, 0.0), bevel=0.002)

    # Tactical polymer lower frame + underbarrel Picatinny dustcover
    add_box(poly_bm, (0.0, -0.075, 0.056), (0.027, 0.195, 0.024), bevel=0.003)
    add_box(poly_bm, (0.0, -0.145, 0.042), (0.022, 0.058, 0.008), bevel=0.001)
    # Ergonomic angled grip centered at (0, 0, 0)
    add_box(poly_bm, (0.0, 0.004, 0.002), (0.028, 0.044, 0.115), (-0.28, 0.0, 0.0), bevel=0.005)
    # Trigger guard
    add_box(poly_bm, (0.0, -0.058, 0.018), (0.014, 0.052, 0.007), bevel=0.0015)
    add_box(poly_bm, (0.0, -0.083, 0.036), (0.014, 0.008, 0.038), bevel=0.0015)

    parts = [
        finish_mesh(metal_bm, "Pistol_Slide", mats["gun_metal"], col),
        finish_mesh(poly_bm, "Pistol_Frame", mats["polymer"], col),
        finish_mesh(accent_bm, "Pistol_Accent", mats["dark_steel"], col),
    ]
    for p in parts:
        p.parent = root
    return export_glb(PUBLIC_ASSETS / "weapons" / "pistol-realistic.glb", [root, *parts])


def build_sniper(mats: dict[str, bpy.types.Material]) -> dict[str, Any]:
    col = ensure_collection("Asset_Sniper")
    root = bpy.data.objects.new("Weapon_Sniper_Root", None)
    link_object(root, col)

    metal_bm = bmesh.new()
    chassis_bm = bmesh.new()
    poly_bm = bmesh.new()
    glass_bm = bmesh.new()

    # Precision receiver + bolt handle
    add_box(metal_bm, (0.0, -0.070, 0.094), (0.042, 0.255, 0.054), bevel=0.005)
    add_cyl(metal_bm, (-0.034, -0.022, 0.095), 0.006, 0.006, 0.042, 10, (0.0, math.pi * 0.5, 0.0))
    add_cyl(metal_bm, (-0.054, -0.014, 0.084), 0.011, 0.011, 0.024, 12, (0.4, 0.2, 0.0))
    # Long fluted free-float barrel (-Y) + multi-port muzzle brake
    add_cyl(metal_bm, (0.0, -0.520, 0.100), 0.014, 0.011, 0.680, 16, (math.pi * 0.5, 0.0, 0.0))
    add_box(metal_bm, (0.0, -0.875, 0.100), (0.030, 0.072, 0.024), bevel=0.003)
    # Full-length top rail + 8x scope rings + variable magnification tube
    add_box(metal_bm, (0.0, -0.250, 0.126), (0.022, 0.540, 0.010), bevel=0.0015)
    for sy in (-0.02, -0.15):
        add_box(metal_bm, (0.0, sy, 0.150), (0.028, 0.022, 0.038), bevel=0.003)
    add_cyl(metal_bm, (0.0, -0.095, 0.172), 0.018, 0.018, 0.240, 18, (math.pi * 0.5, 0.0, 0.0))
    add_cyl(metal_bm, (0.0, -0.245, 0.172), 0.028, 0.019, 0.090, 18, (math.pi * 0.5, 0.0, 0.0))
    add_cyl(metal_bm, (0.0, 0.045, 0.172), 0.022, 0.020, 0.070, 18, (math.pi * 0.5, 0.0, 0.0))
    add_cyl(glass_bm, (0.0, -0.291, 0.172), 0.024, 0.024, 0.004, 16, (math.pi * 0.5, 0.0, 0.0))
    add_cyl(glass_bm, (0.0, 0.081, 0.172), 0.018, 0.018, 0.004, 16, (math.pi * 0.5, 0.0, 0.0))
    # Folding forward bipod legs (stowed forward-angled under handguard)
    for sx in (-1.0, 1.0):
        add_tube(metal_bm, (sx * 0.020, -0.455, 0.068), (sx * 0.045, -0.590, 0.022), 0.007, 10)

    # Tactical olive-tan precision chassis + handguard + adjustable stock
    add_box(chassis_bm, (0.0, -0.275, 0.084), (0.044, 0.420, 0.046), bevel=0.006)
    add_box(chassis_bm, (0.0, 0.195, 0.074), (0.040, 0.290, 0.048), bevel=0.005)
    add_box(chassis_bm, (0.0, 0.190, 0.114), (0.036, 0.135, 0.030), bevel=0.006)  # cheek riser
    add_box(chassis_bm, (0.0, 0.255, 0.028), (0.034, 0.145, 0.056), bevel=0.004)  # lower stock strut

    # Grip, magazine, rubber buttpad
    add_box(poly_bm, (0.0, 0.008, 0.002), (0.032, 0.046, 0.115), (-0.30, 0.0, 0.0), bevel=0.005)
    add_box(poly_bm, (0.0, -0.145, 0.012), (0.028, 0.095, 0.112), (0.06, 0.0, 0.0), bevel=0.003)
    add_box(poly_bm, (0.0, 0.345, 0.062), (0.042, 0.020, 0.128), bevel=0.004)

    parts = [
        finish_mesh(metal_bm, "Sniper_Metal", mats["gun_metal"], col),
        finish_mesh(chassis_bm, "Sniper_Chassis", mats["od_paint"], col),
        finish_mesh(poly_bm, "Sniper_Polymer", mats["polymer"], col),
        finish_mesh(glass_bm, "Sniper_OpticGlass", mats["glass"], col),
    ]
    for p in parts:
        p.parent = root
    return export_glb(PUBLIC_ASSETS / "weapons" / "sniper-realistic.glb", [root, *parts])


# ==============================================================================
# 2. VEHICLES (Bottom of tires at Z=0, front = Blender -Y -> glTF +Z)
# ==============================================================================


def _add_wheel(
    tire_bm: bmesh.types.BMesh,
    rim_bm: bmesh.types.BMesh,
    pos: tuple[float, float, float],
    radius: float,
    width: float,
) -> None:
    rot = (0.0, math.pi * 0.5, 0.0)
    add_cyl(tire_bm, pos, radius, radius, width, 20, rot)
    add_cyl(rim_bm, pos, radius * 0.56, radius * 0.56, width * 1.04, 14, rot)
    add_cyl(rim_bm, pos, radius * 0.18, radius * 0.18, width * 1.12, 10, rot)


def build_jeep(mats: dict[str, bpy.types.Material]) -> dict[str, Any]:
    col = ensure_collection("Asset_Jeep")
    root = bpy.data.objects.new("Vehicle_Jeep_Root", None)
    link_object(root, col)

    body_bm = bmesh.new()
    canvas_bm = bmesh.new()
    steel_bm = bmesh.new()
    tire_bm = bmesh.new()
    glass_bm = bmesh.new()
    light_bm = bmesh.new()

    # Armored lower hull & tub (center Z=0.78, length 4.25m along Y)
    add_box(body_bm, (0.0, 0.05, 0.72), (1.92, 3.85, 0.56), bevel=0.04)
    # Sculpted armored hood (-Y is front!)
    add_box(body_bm, (0.0, -1.28, 1.12), (1.76, 1.38, 0.34), (0.04, 0.0, 0.0), bevel=0.05)
    # Front grille fascia
    add_box(steel_bm, (0.0, -1.98, 1.04), (1.42, 0.08, 0.42), bevel=0.015)
    # Front & rear flared wheel fenders
    for sx in (-1.0, 1.0):
        for wy in (-1.38, 1.38):
            add_box(body_bm, (sx * 0.98, wy, 1.02), (0.32, 1.06, 0.10), bevel=0.02)
        # Side door lower skins + armored sill rails
        add_box(body_bm, (sx * 0.94, 0.12, 1.10), (0.10, 2.25, 0.42), bevel=0.02)
        add_box(steel_bm, (sx * 1.02, 0.0, 0.46), (0.14, 1.85, 0.09), bevel=0.015)
        # Side mirrors
        add_box(steel_bm, (sx * 1.06, -0.62, 1.48), (0.08, 0.14, 0.18), bevel=0.015)
    # Rear cargo tub walls & tailgate
    add_box(body_bm, (0.0, 1.94, 1.08), (1.84, 0.12, 0.54), bevel=0.025)

    # Windshield frame & tinted glass
    add_box(body_bm, (0.0, -0.62, 1.56), (1.76, 0.10, 0.62), (0.22, 0.0, 0.0), bevel=0.02)
    add_box(glass_bm, (0.0, -0.64, 1.56), (1.56, 0.06, 0.48), (0.22, 0.0, 0.0))

    # Canvas tactical soft-top roof & rear side curtains
    add_box(canvas_bm, (0.0, 0.68, 1.88), (1.78, 2.48, 0.12), bevel=0.035)
    add_box(canvas_bm, (0.0, 1.86, 1.58), (1.72, 0.10, 0.56), bevel=0.02)
    for sx in (-1.0, 1.0):
        add_box(canvas_bm, (sx * 0.87, 1.15, 1.58), (0.08, 1.38, 0.54), bevel=0.02)

    # Interior seats & dashboard
    add_box(steel_bm, (0.0, -0.58, 1.18), (1.62, 0.34, 0.24), bevel=0.02)
    for sx in (-0.44, 0.44):
        add_box(canvas_bm, (sx, 0.05, 0.96), (0.50, 0.52, 0.16), bevel=0.03)
        add_box(canvas_bm, (sx, 0.28, 1.28), (0.48, 0.14, 0.58), (0.14, 0.0, 0.0), bevel=0.03)

    # Heavy steel front bumper + bull bar + rear bumper + jerrycan
    add_box(steel_bm, (0.0, -2.10, 0.68), (2.06, 0.24, 0.24), bevel=0.02)
    add_tube(steel_bm, (-0.52, -2.14, 0.80), (-0.52, -2.10, 1.24), 0.032)
    add_tube(steel_bm, (0.52, -2.14, 0.80), (0.52, -2.10, 1.24), 0.032)
    add_tube(steel_bm, (-0.52, -2.10, 1.22), (0.52, -2.10, 1.22), 0.032)
    add_box(steel_bm, (0.0, 2.08, 0.66), (1.98, 0.20, 0.22), bevel=0.02)
    add_box(body_bm, (-0.52, 2.08, 1.14), (0.18, 0.34, 0.46), bevel=0.02)  # jerrycan

    # Rollcage pillars
    for sx in (-0.82, 0.82):
        add_tube(steel_bm, (sx, -0.52, 1.24), (sx, -0.42, 1.84), 0.03)
        add_tube(steel_bm, (sx, 0.48, 1.24), (sx, 0.48, 1.84), 0.03)
        add_tube(steel_bm, (sx, 1.78, 1.24), (sx, 1.78, 1.84), 0.03)

    # Twin round headlights
    for sx in (-0.58, 0.58):
        add_cyl(light_bm, (sx, -2.01, 1.06), 0.11, 0.11, 0.05, 14, (math.pi * 0.5, 0.0, 0.0))

    # 4 off-road wheels (radius 0.43m -> center Z = 0.43m) + rear mounted spare
    for sx in (-0.98, 0.98):
        for wy in (-1.38, 1.38):
            _add_wheel(tire_bm, steel_bm, (sx, wy, 0.43), 0.43, 0.34)
    add_cyl(tire_bm, (0.35, 2.12, 1.16), 0.40, 0.40, 0.26, 18, (math.pi * 0.5, 0.0, 0.0))
    add_cyl(steel_bm, (0.35, 2.13, 1.16), 0.22, 0.22, 0.28, 12, (math.pi * 0.5, 0.0, 0.0))

    parts = [
        finish_mesh(body_bm, "Jeep_Body", mats["od_paint"], col),
        finish_mesh(canvas_bm, "Jeep_Canvas", mats["canvas"], col),
        finish_mesh(steel_bm, "Jeep_Steel", mats["dark_steel"], col),
        finish_mesh(tire_bm, "Jeep_Tires", mats["rubber"], col),
        finish_mesh(glass_bm, "Jeep_Glass", mats["glass"], col),
        finish_mesh(light_bm, "Jeep_Lights", mats["headlight"], col),
    ]
    for p in parts:
        p.parent = root
    return export_glb(PUBLIC_ASSETS / "vehicles" / "jeep-realistic.glb", [root, *parts])


def build_buggy(mats: dict[str, bpy.types.Material]) -> dict[str, Any]:
    col = ensure_collection("Asset_Buggy")
    root = bpy.data.objects.new("Vehicle_Buggy_Root", None)
    link_object(root, col)

    body_bm = bmesh.new()
    cage_bm = bmesh.new()
    tire_bm = bmesh.new()
    seat_bm = bmesh.new()
    light_bm = bmesh.new()

    # Low-slung desert chassis & sloped armored nose (-Y front)
    add_box(body_bm, (0.0, 0.05, 0.58), (1.36, 2.95, 0.36), bevel=0.04)
    add_box(body_bm, (0.0, -1.12, 0.80), (1.18, 1.15, 0.26), (0.18, 0.0, 0.0), bevel=0.04)
    add_box(cage_bm, (0.0, -1.68, 0.52), (1.05, 0.42, 0.08), (-0.42, 0.0, 0.0), bevel=0.015)  # skid plate
    # Side mudguards
    for sx in (-0.72, 0.72):
        add_box(body_bm, (sx, 0.05, 0.74), (0.14, 1.75, 0.26), bevel=0.025)

    # Full tubular exo-rollcage
    pts = [
        ((-0.62, -0.78, 0.88), (-0.54, -0.22, 1.54)),
        ((0.62, -0.78, 0.88), (0.54, -0.22, 1.54)),
        ((-0.54, -0.22, 1.54), (-0.54, 0.74, 1.52)),
        ((0.54, -0.22, 1.54), (0.54, 0.74, 1.52)),
        ((-0.54, -0.22, 1.54), (0.54, -0.22, 1.54)),
        ((-0.54, 0.74, 1.52), (0.54, 0.74, 1.52)),
        ((-0.54, 0.74, 1.52), (-0.64, 1.55, 0.88)),
        ((0.54, 0.74, 1.52), (0.64, 1.55, 0.88)),
        ((-0.62, -0.78, 0.88), (-0.64, 1.55, 0.88)),
        ((0.62, -0.78, 0.88), (0.64, 1.55, 0.88)),
        ((-0.56, -1.64, 0.70), (0.56, -1.64, 0.70)),
        ((-0.62, -0.78, 0.88), (-0.56, -1.64, 0.70)),
        ((0.62, -0.78, 0.88), (0.56, -1.64, 0.70)),
    ]
    for p0, p1 in pts:
        add_tube(cage_bm, p0, p1, 0.032, 10)

    # Suspension wishbones connecting chassis to wheel hubs
    for sx in (-1.0, 1.0):
        for wy in (-1.22, 1.26):
            add_tube(cage_bm, (sx * 0.48, wy - 0.12, 0.52), (sx * 0.88, wy, 0.42), 0.022, 8)
            add_tube(cage_bm, (sx * 0.48, wy + 0.12, 0.52), (sx * 0.88, wy, 0.42), 0.022, 8)

    # Rear engine block + twin exhaust pipes
    add_box(cage_bm, (0.0, 1.24, 0.86), (0.86, 0.76, 0.44), bevel=0.03)
    for sx in (-0.28, 0.28):
        add_cyl(cage_bm, (sx, 1.68, 0.94), 0.05, 0.05, 0.34, 10, (math.pi * 0.45, 0.0, 0.0))

    # Bucket seats + steering wheel
    for sx in (-0.34, 0.34):
        add_box(seat_bm, (sx, 0.02, 0.76), (0.44, 0.52, 0.14), bevel=0.03)
        add_box(seat_bm, (sx, 0.26, 1.08), (0.42, 0.12, 0.56), (0.18, 0.0, 0.0), bevel=0.03)
    add_tube(cage_bm, (-0.34, -0.68, 0.88), (-0.34, -0.36, 1.04), 0.02)

    # Roof LED bar + front lamps
    add_box(light_bm, (0.0, -0.25, 1.60), (0.82, 0.08, 0.08), bevel=0.015)
    for sx in (-0.42, 0.42):
        add_cyl(light_bm, (sx, -1.66, 0.82), 0.09, 0.09, 0.05, 12, (math.pi * 0.5, 0.0, 0.0))

    # 4 knobby off-road wheels
    for sx in (-0.90, 0.90):
        _add_wheel(tire_bm, cage_bm, (sx, -1.22, 0.40), 0.40, 0.30)
        _add_wheel(tire_bm, cage_bm, (sx, 1.26, 0.44), 0.44, 0.36)

    parts = [
        finish_mesh(body_bm, "Buggy_Body", mats["desert_tan"], col),
        finish_mesh(cage_bm, "Buggy_Rollcage", mats["dark_steel"], col),
        finish_mesh(tire_bm, "Buggy_Tires", mats["rubber"], col),
        finish_mesh(seat_bm, "Buggy_Seats", mats["polymer"], col),
        finish_mesh(light_bm, "Buggy_Lights", mats["headlight"], col),
    ]
    for p in parts:
        p.parent = root
    return export_glb(PUBLIC_ASSETS / "vehicles" / "buggy-realistic.glb", [root, *parts])


# ==============================================================================
# 3. BUILDINGS & TACTICAL COVER (Normalized unit 1x1x1m: X/Y in [-0.5,0.5], Z in [0,1])
# ==============================================================================


def build_concrete_bunker(mats: dict[str, bpy.types.Material]) -> dict[str, Any]:
    col = ensure_collection("Asset_Bunker")
    root = bpy.data.objects.new("Building_Concrete_Root", None)
    link_object(root, col)

    conc_bm = bmesh.new()
    trim_bm = bmesh.new()
    glass_bm = bmesh.new()

    # Main reinforced concrete block (0.98 footprint with parapet lip reaching Z=1.0)
    add_box(conc_bm, (0.0, 0.0, 0.475), (0.98, 0.98, 0.95), bevel=0.015)
    # Corner structural concrete pilasters
    for sx in (-0.46, 0.46):
        for sy in (-0.46, 0.46):
            add_box(conc_bm, (sx, sy, 0.48), (0.09, 0.09, 0.96), bevel=0.01)
    # Roof parapet coping
    add_box(trim_bm, (0.0, 0.0, 0.975), (1.0, 1.0, 0.05), bevel=0.008)
    # Recessed blast doorway on -Y face + fortified observation slit windows on both sides
    add_box(trim_bm, (0.0, -0.49, 0.28), (0.24, 0.03, 0.56), bevel=0.005)
    for sy in (-0.492, 0.492):
        for sx in (-0.28, 0.28):
            add_box(trim_bm, (sx, sy, 0.68), (0.20, 0.025, 0.16), bevel=0.004)
            add_box(glass_bm, (sx, sy * 1.005, 0.68), (0.16, 0.012, 0.11))

    parts = [
        finish_mesh(conc_bm, "Bunker_Concrete", mats["concrete"], col, smooth=False),
        finish_mesh(trim_bm, "Bunker_Trim", mats["dark_steel"], col, smooth=False),
        finish_mesh(glass_bm, "Bunker_Glass", mats["glass"], col, smooth=False),
    ]
    for p in parts:
        p.parent = root
    return export_glb(PUBLIC_ASSETS / "buildings" / "concrete-bunker.glb", [root, *parts])


def build_steel_container(mats: dict[str, bpy.types.Material]) -> dict[str, Any]:
    col = ensure_collection("Asset_Container")
    root = bpy.data.objects.new("Building_Steel_Root", None)
    link_object(root, col)

    steel_bm = bmesh.new()
    frame_bm = bmesh.new()

    # Main ISO container hull
    add_box(steel_bm, (0.0, 0.0, 0.50), (0.96, 0.96, 0.96), bevel=0.008)
    # Corrugated vertical ribs along X and Y walls
    for i in range(9):
        t = -0.40 + i * 0.10
        add_box(steel_bm, (t, -0.485, 0.50), (0.042, 0.025, 0.86), bevel=0.003)
        add_box(steel_bm, (t, 0.485, 0.50), (0.042, 0.025, 0.86), bevel=0.003)
        add_box(steel_bm, (-0.485, t, 0.50), (0.025, 0.042, 0.86), bevel=0.003)
        add_box(steel_bm, (0.485, t, 0.50), (0.025, 0.042, 0.86), bevel=0.003)
    # Heavy perimeter rail frame & 8 ISO corner castings
    for sz in (0.03, 0.97):
        add_box(frame_bm, (0.0, -0.48, sz), (1.0, 0.04, 0.06), bevel=0.004)
        add_box(frame_bm, (0.0, 0.48, sz), (1.0, 0.04, 0.06), bevel=0.004)
        add_box(frame_bm, (-0.48, 0.0, sz), (0.04, 1.0, 0.06), bevel=0.004)
        add_box(frame_bm, (0.48, 0.0, sz), (0.04, 1.0, 0.06), bevel=0.004)
    for sx in (-0.47, 0.47):
        for sy in (-0.47, 0.47):
            add_box(frame_bm, (sx, sy, 0.50), (0.06, 0.06, 1.0), bevel=0.005)
    # End cargo door vertical locking bars
    for sx in (-0.18, -0.06, 0.06, 0.18):
        add_cyl(frame_bm, (sx, -0.495, 0.50), 0.010, 0.010, 0.88, 8)

    parts = [
        finish_mesh(steel_bm, "Container_Corrugated", mats["steel_container"], col, smooth=False),
        finish_mesh(frame_bm, "Container_Frame", mats["dark_steel"], col, smooth=False),
    ]
    for p in parts:
        p.parent = root
    return export_glb(PUBLIC_ASSETS / "buildings" / "steel-container.glb", [root, *parts])


def build_military_crate(mats: dict[str, bpy.types.Material]) -> dict[str, Any]:
    col = ensure_collection("Asset_Crate")
    root = bpy.data.objects.new("Prop_Crate_Root", None)
    link_object(root, col)

    wood_bm = bmesh.new()
    metal_bm = bmesh.new()

    # Recessed slatted inner core
    add_box(wood_bm, (0.0, 0.0, 0.50), (0.90, 0.90, 0.90), bevel=0.01)
    # Perimeter frame battens
    for sz in (0.05, 0.95):
        add_box(wood_bm, (0.0, -0.46, sz), (0.98, 0.08, 0.10), bevel=0.006)
        add_box(wood_bm, (0.0, 0.46, sz), (0.98, 0.08, 0.10), bevel=0.006)
        add_box(wood_bm, (-0.46, 0.0, sz), (0.08, 0.98, 0.10), bevel=0.006)
        add_box(wood_bm, (0.46, 0.0, sz), (0.08, 0.98, 0.10), bevel=0.006)
    for sx in (-0.46, 0.46):
        for sy in (-0.46, 0.46):
            add_box(wood_bm, (sx, sy, 0.50), (0.08, 0.08, 0.98), bevel=0.006)
    # Cross diagonal reinforcement battens + corner metal brackets
    add_box(wood_bm, (0.0, -0.46, 0.50), (0.08, 0.04, 0.96), (0.0, 0.72, 0.0), bevel=0.004)
    add_box(wood_bm, (0.0, 0.46, 0.50), (0.08, 0.04, 0.96), (0.0, -0.72, 0.0), bevel=0.004)
    for sx in (-0.47, 0.47):
        for sy in (-0.47, 0.47):
            for sz in (0.05, 0.95):
                add_box(metal_bm, (sx, sy, sz), (0.11, 0.11, 0.11), bevel=0.008)

    parts = [
        finish_mesh(wood_bm, "Crate_Wood", mats["crate_wood"], col, smooth=False),
        finish_mesh(metal_bm, "Crate_Brackets", mats["dark_steel"], col, smooth=False),
    ]
    for p in parts:
        p.parent = root
    return export_glb(PUBLIC_ASSETS / "buildings" / "military-crate.glb", [root, *parts])


def build_sandbag_wall(mats: dict[str, bpy.types.Material]) -> dict[str, Any]:
    col = ensure_collection("Asset_Sandbag")
    root = bpy.data.objects.new("Prop_Sandbag_Root", None)
    link_object(root, col)

    bag_bm = bmesh.new()
    rows = 4
    cols_x = 3
    cols_y = 2
    row_h = 1.0 / rows
    for r in range(rows):
        z = (r + 0.5) * row_h
        offset_x = 0.06 if (r % 2 == 1) else -0.06
        for ix in range(cols_x):
            bx = -0.32 + ix * 0.32 + offset_x * 0.4
            bx = max(-0.36, min(0.36, bx))
            for iy in range(cols_y):
                by = -0.23 + iy * 0.46
                mat = (
                    Matrix.Translation(Vector((bx, by, z)))
                    @ Euler((0.0, 0.0, (0.06 if (r + ix + iy) % 2 == 0 else -0.06)), "XYZ").to_matrix().to_4x4()
                    @ Matrix.Diagonal((0.35, 0.50, row_h * 1.12, 1.0))
                )
                bmesh.ops.create_icosphere(bag_bm, subdivisions=2, radius=0.5, matrix=mat)

    mesh_obj = finish_mesh(bag_bm, "Sandbag_Courses", mats["burlap"], col, smooth=True)
    mesh_obj.parent = root
    return export_glb(PUBLIC_ASSETS / "buildings" / "sandbag-wall.glb", [root, mesh_obj])


# ==============================================================================
# MAIN
# ==============================================================================


def main() -> int:
    print(f"[Operation Frontline] Generating tactical world GLBs in Blender {bpy.app.version_string}...")
    clear_scene()

    mats = {
        "gun_metal": make_pbr_material("Mat_GunMetal", (0.14, 0.15, 0.17), 0.34, 0.86, seed=101, variation=0.05),
        "dark_steel": make_pbr_material("Mat_DarkSteel", (0.18, 0.19, 0.21), 0.48, 0.78, seed=102, variation=0.06),
        "polymer": make_pbr_material("Mat_Polymer", (0.11, 0.11, 0.12), 0.68, 0.08, seed=103, variation=0.04),
        "rubber": make_pbr_material("Mat_TireRubber", (0.08, 0.08, 0.09), 0.88, 0.02, seed=104, variation=0.04, stripe_freq=14),
        "od_paint": make_pbr_material("Mat_OliveDrab", (0.23, 0.27, 0.18), 0.62, 0.18, seed=105, variation=0.07),
        "desert_tan": make_pbr_material("Mat_DesertTan", (0.56, 0.45, 0.29), 0.64, 0.14, seed=106, variation=0.08),
        "canvas": make_pbr_material("Mat_TacticalCanvas", (0.28, 0.27, 0.21), 0.88, 0.02, seed=107, variation=0.06),
        "glass": make_pbr_material("Mat_TintedGlass", (0.06, 0.10, 0.14), 0.12, 0.10, seed=108, variation=0.02, alpha=0.68),
        "headlight": make_pbr_material("Mat_Headlight", (0.95, 0.92, 0.80), 0.14, 0.05, seed=109, variation=0.02),
        "concrete": make_pbr_material("Mat_WeatheredConcrete", (0.48, 0.47, 0.44), 0.90, 0.03, seed=110, variation=0.11, bump_strength=2.6, grid_freq=4),
        "steel_container": make_pbr_material("Mat_ContainerSteel", (0.22, 0.28, 0.34), 0.56, 0.62, seed=111, variation=0.09, bump_strength=2.2, stripe_freq=10),
        "crate_wood": make_pbr_material("Mat_CrateWood", (0.44, 0.33, 0.20), 0.82, 0.04, seed=112, variation=0.10, bump_strength=2.4, stripe_freq=8),
        "burlap": make_pbr_material("Mat_SandbagBurlap", (0.58, 0.50, 0.36), 0.93, 0.01, seed=113, variation=0.09, bump_strength=2.8, grid_freq=12),
    }

    reports = [
        build_pistol(mats),
        build_sniper(mats),
        build_jeep(mats),
        build_buggy(mats),
        build_concrete_bunker(mats),
        build_steel_container(mats),
        build_military_crate(mats),
        build_sandbag_wall(mats),
    ]

    print("\n" + "=" * 74)
    print("OPERATION FRONTLINE — TACTICAL WORLD ASSETS REPORT")
    print("=" * 74)
    total = 0
    for r in reports:
        total += r["bytes"]
        print(f"  [PASS] {r['path']:<56} {r['bytes'] / 1024:7.1f} KB (meshes={r['meshes']}, mats={r['materials']})")
    print(f"  TOTAL: {total / 1024:.1f} KB across {len(reports)} GLB files")
    print("=" * 74 + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

