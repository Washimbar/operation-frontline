"""
Operation Frontline — Blender Character Rig & Socket Validator
Run headless:
  blender --background operator.blend --python assets/characters/blender/validate_rig.py
"""

import sys
import bpy

REQUIRED_BONES = [
    "root",
    "pelvis",
    "spine",
    "spine_01",
    "spine_02",
    "neck",
    "head",
    "clavicle_l",
    "upperarm_l",
    "forearm_l",
    "hand_l",
    "clavicle_r",
    "upperarm_r",
    "forearm_r",
    "hand_r",
    "thigh_l",
    "calf_l",
    "foot_l",
    "thigh_r",
    "calf_r",
    "foot_r",
]

REQUIRED_SOCKETS = [
    "socket_headgear",
    "socket_backpack",
    "socket_weapon_back",
    "socket_holster",
    "socket_weapon_right",
    "socket_weapon_left",
]


def main() -> int:
    armatures = [obj for obj in bpy.data.objects if obj.type == "ARMATURE"]
    if not armatures:
        print("ERROR: No armature found in scene.")
        return 1

    armature = armatures[0]
    bone_names = {b.name.lower() for b in armature.data.bones}
    missing_bones = [b for b in REQUIRED_BONES if b not in bone_names]

    object_names = {obj.name.lower() for obj in bpy.data.objects}
    missing_sockets = [s for s in REQUIRED_SOCKETS if s not in object_names]

    skinned_meshes = [
        obj
        for obj in bpy.data.objects
        if obj.type == "MESH" and any(m.type == "ARMATURE" for m in obj.modifiers)
    ]

    print(f"Armature: {armature.name} ({len(bone_names)} bones)")
    print(f"Skinned meshes: {len(skinned_meshes)}")

    if missing_bones:
        print(f"ERROR: Missing required bones: {', '.join(missing_bones)}")
    if missing_sockets:
        print(f"ERROR: Missing attachment sockets: {', '.join(missing_sockets)}")
    if not skinned_meshes:
        print("ERROR: No skinned meshes bound to armature.")

    if missing_bones or missing_sockets or not skinned_meshes:
        return 1

    print("OK: Character rig, skinning, and attachment sockets validated.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

