# Asset Licenses

Every binary or creative asset added under `assets/` **must** be documented in this file before merging.

Accepted licenses:

- Original work contributed under **CC BY 4.0** or **CC0 1.0**
- Third-party assets under **CC0 1.0** or **CC BY 4.0** with verifiable provenance

Non-commercial (NC), no-derivatives (ND), proprietary, or unclear-provenance assets are strictly prohibited.

## Asset Registry

| Path                                                                            | Author / Source                                                               | License | Modifications                                                                                                 |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `apps/web-client/public/assets/characters/operators/soldier-proxy.glb`          | Operation Frontline (`scripts/generate-soldier-glb.mjs`)                      | CC0 1.0 | Development proxy operator GLB with articulated joints, attachment sockets, and Idle/Walk/Run clips           |
| `apps/web-client/public/assets/characters/operators/soldier-realistic.glb`      | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Procedurally built Blender 5.3 skinned tactical operator (LOD0, 61 bones, 54 packed PBR textures, 9 clips)    |
| `apps/web-client/public/assets/characters/operators/soldier-realistic-lod1.glb` | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Decimated LOD1 variant (0.50 ratio) sharing `Armature_Operator`                                               |
| `apps/web-client/public/assets/characters/operators/soldier-realistic-lod2.glb` | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Decimated LOD2 variant (0.25 ratio) sharing `Armature_Operator`                                               |
| `apps/web-client/public/assets/characters/operators/soldier-realistic-lod3.glb` | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Decimated LOD3 silhouette variant (0.10 ratio) sharing `Armature_Operator`                                    |
| `apps/web-client/public/assets/weapons/rifle-realistic.glb`                     | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Detached modular carbine rifle with packed PBR textures                                                       |
| `assets/blender/operation_frontline_soldier.blend`                              | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Editable Blender 5.3 source project (LOD0–LOD3, armature, IK controls, NLA tracks, studio cameras, textures)  |
| `assets/blender/textures/*.png`                                                 | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Generated seamless 512x512 BaseColor, tangent-space Normal, and packed ORM (AO/Roughness/Metallic) image maps |
