# Operation Frontline — Unified Asset Pipeline

Drop original or open-licensed (CC0 / CC BY 4.0) 3D `.glb` models and `.ogg`/`.mp3`/`.wav` audio files into subfolders here and register their URLs in [`manifest.json`](./manifest.json).

Any entry set to `null` uses the built-in procedural 3D model or Web Audio synthesizer cleanly with zero 404 errors.

## Example `manifest.json`

```json
{
  "version": "0.1.0",
  "characters": {
    "soldier": "/assets/characters/soldier.glb"
  },
  "weapons": {
    "assault_rifle": "/assets/weapons/m41.glb",
    "pistol": "/assets/weapons/p9.glb",
    "sniper_rifle": "/assets/weapons/sr7.glb"
  },
  "vehicles": {
    "jeep": "/assets/vehicles/jeep.glb",
    "buggy": "/assets/vehicles/buggy.glb"
  },
  "buildings": {
    "concrete": "/assets/maps/concrete_bunker.glb",
    "steel": "/assets/maps/shipping_container.glb",
    "crate": "/assets/maps/supply_crate.glb",
    "sandbag": "/assets/maps/sandbag_wall.glb"
  },
  "audio": {
    "assault_rifle": "/assets/audio/m41_shot.ogg",
    "pistol": "/assets/audio/p9_shot.ogg",
    "sniper_rifle": "/assets/audio/sr7_shot.ogg",
    "reload": "/assets/audio/reload.ogg",
    "hit": "/assets/audio/hit_marker.ogg"
  }
}
```

**Important:** Every external asset added to this directory must be recorded with its author, source URL, and license in the root `ASSET_LICENSES.md`.

