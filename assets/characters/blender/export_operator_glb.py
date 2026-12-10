"""
Operation Frontline — Blender Operator GLB & LOD Batch Exporter
Run headless:
  blender --background operator.blend --python assets/characters/blender/export_operator_glb.py
"""

import os
import sys
import bpy

OUT_DIR = os.path.abspath(
    os.path.join(
        os.path.dirname(__file__),
        "..",
        "..",
        "..",
        "apps",
        "web-client",
        "public",
        "assets",
        "characters",
        "operators",
    )
)

LOD_RATIOS = {
    "soldier-lod1.glb": 0.50,
    "soldier-lod2.glb": 0.25,
    "soldier-lod3.glb": 0.10,
}


def export_glb(filepath: str, use_selection: bool = False) -> None:
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=use_selection,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_animations=True,
        export_materials="EXPORT",
        export_extras=True,
    )
    print(f"Exported: {filepath}")


def main() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)

    # 1. Export full-detail LOD0 production character
    export_glb(os.path.join(OUT_DIR, "soldier-base.glb"), use_selection=False)

    # 2. Export dedicated FPS arms if collection 'FPS_Arms' exists
    fps_col = bpy.data.collections.get("FPS_Arms")
    if fps_col:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in fps_col.objects:
            obj.select_set(True)
        export_glb(os.path.join(OUT_DIR, "soldier-fps.glb"), use_selection=True)

    # 3. Export decimated LOD1–LOD3 variants
    meshes = [obj for obj in bpy.data.objects if obj.type == "MESH"]
    for filename, ratio in LOD_RATIOS.items():
        mods = []
        for mesh in meshes:
            mod = mesh.modifiers.new(name="LOD_Decimate", type="DECIMATE")
            mod.ratio = ratio
            mods.append((mesh, mod))
        export_glb(os.path.join(OUT_DIR, filename), use_selection=False)
        for mesh, mod in mods:
            mesh.modifiers.remove(mod)

    print("All operator GLB variants exported successfully.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

