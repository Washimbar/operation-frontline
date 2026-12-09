# Character Models (`.glb`)

Drop any rigged humanoid glTF binary file named **`soldier.glb`** into this folder:

`apps/web-client/public/assets/characters/soldier.glb`

Then enable it in `manifest.json` in this same folder:

```json
{
  "soldierModel": "/assets/characters/soldier.glb"
}
```

Operation Frontline automatically detects and loads it at runtime:

- Blends skeletal animation clips matching `Idle`, `Walk`, `Sprint`, `Crouch_Idle`, `Crouch_Walk`, `Prone_Idle`, `Prone_Crawl`, `Jump`, `Fall`, `Parachute`, `Death`.
- Attaches the active weapon to the skeleton's right-hand bone (`RightHand`, `Hand_R`, `mixamorig:RightHand`, etc.).
- Falls back cleanly to the built-in articulated procedural soldier when `soldier.glb` is not present.

**Licensing requirement:** Only use original or CC0 / CC BY 4.0 models and record their provenance in `ASSET_LICENSES.md`.
