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
| `apps/web-client/public/assets/weapons/rifle-realistic.glb`                     | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Detached modular carbine rifle with packed WebP PBR textures                                                  |
| `apps/web-client/public/assets/weapons/pistol-realistic.glb`                    | Operation Frontline (`tools/blender/generate_tactical_world_assets.py`)       | CC0 1.0 | Tactical 9mm sidearm with machined slide, rail frame, iron sights, and packed WebP PBR textures               |
| `apps/web-client/public/assets/weapons/sniper-realistic.glb`                    | Operation Frontline (`tools/blender/generate_tactical_world_assets.py`)       | CC0 1.0 | Bolt-action precision tactical sniper rifle with 8x optic, bipod, and packed WebP PBR textures                |
| `apps/web-client/public/assets/vehicles/jeep-realistic.glb`                     | Operation Frontline (`tools/blender/generate_tactical_world_assets.py`)       | CC0 1.0 | 4x4 olive-drab military tactical jeep with soft-top, rollcage, winch bumper, spare wheel, and WebP PBR maps   |
| `apps/web-client/public/assets/vehicles/buggy-realistic.glb`                    | Operation Frontline (`tools/blender/generate_tactical_world_assets.py`)       | CC0 1.0 | Fast-attack desert tactical buggy with exo-rollcage, bucket seats, roof LED bar, and packed WebP PBR maps     |
| `apps/web-client/public/assets/buildings/concrete-bunker.glb`                   | Operation Frontline (`tools/blender/generate_tactical_world_assets.py`)       | CC0 1.0 | Unit-scaled reinforced concrete bunker module with pilasters, roof coping, blast door, and slit windows       |
| `apps/web-client/public/assets/buildings/steel-container.glb`                   | Operation Frontline (`tools/blender/generate_tactical_world_assets.py`)       | CC0 1.0 | Unit-scaled corrugated ISO shipping container with corner castings, locking bars, and steel PBR maps          |
| `apps/web-client/public/assets/buildings/military-crate.glb`                    | Operation Frontline (`tools/blender/generate_tactical_world_assets.py`)       | CC0 1.0 | Unit-scaled wooden military supply crate with perimeter battens, steel corner brackets, and wood PBR maps     |
| `apps/web-client/public/assets/buildings/sandbag-wall.glb`                      | Operation Frontline (`tools/blender/generate_tactical_world_assets.py`)       | CC0 1.0 | Unit-scaled staggered burlap sandbag fortification wall with woven burlap WebP PBR maps                       |
| `apps/web-client/public/assets/aircraft/military-transport.glb`                 | Operation Frontline (`tools/blender/generate_military_transport_aircraft.py`) | CC0 1.0 | C-130-inspired military transport aircraft (LOD0) with 4 turboprops, cockpit, cargo ramp, and WebP PBR maps   |
| `apps/web-client/public/assets/aircraft/aircraft-lod1.glb`                      | Operation Frontline (`tools/blender/generate_military_transport_aircraft.py`) | CC0 1.0 | Decimated LOD1 military transport aircraft (0.50 ratio) with WebP PBR maps                                    |
| `apps/web-client/public/assets/aircraft/aircraft-lod2.glb`                      | Operation Frontline (`tools/blender/generate_military_transport_aircraft.py`) | CC0 1.0 | Decimated LOD2 military transport aircraft (0.25 ratio) with WebP PBR maps                                    |
| `apps/web-client/public/assets/equipment/parachute-realistic.glb`               | Operation Frontline (`tools/blender/generate_parachute_glb.py`)               | CC0 1.0 | 9-cell Clark-Y airfoil ram-air tactical parachute with ripstop PBR maps, slider, suspension lines & harness   |
| `assets/blender/operation_frontline_aircraft.blend`                             | Operation Frontline (`tools/blender/generate_military_transport_aircraft.py`) | CC0 1.0 | Editable Blender 5.3 source project for the military transport aircraft                                       |
| `assets/blender/operation_frontline_soldier.blend`                              | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Editable Blender 5.3 source project (LOD0–LOD3, armature, IK controls, NLA tracks, studio cameras, textures)  |
| `assets/blender/textures/*.png`                                                 | Operation Frontline (`tools/blender/generate_operation_frontline_soldier.py`) | CC0 1.0 | Generated seamless 512x512 BaseColor, tangent-space Normal, and packed ORM (AO/Roughness/Metallic) image maps |
