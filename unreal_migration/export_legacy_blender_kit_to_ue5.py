#!/usr/bin/env python3
"""
Batch-converts Infinity World's existing Blender-rigged creatures and biome prop kits
from `public/assets/{creatures,props}/*.glb` into Unreal Engine 5 FBX files under:
  unreal_project/InfinityWorldUE/Content/InfinityWorld/LegacyBlenderKit/{creatures,props}/

Runs inside a single headless Blender session for speed (~10s for all 30+ GLBs).
Auto-reexecs inside headless Blender if invoked from standard Python 3.
"""

from __future__ import annotations

import os
import sys
from typing import List, Tuple

try:
    import bpy  # type: ignore  # noqa: F401
    from mathutils import Vector  # type: ignore
except ImportError:
    import subprocess

    blender_candidates = [
        os.environ.get("BLENDER_PATH", ""),
        "/opt/homebrew/bin/blender",
        "/Applications/Blender.app/Contents/MacOS/Blender",
        "/usr/local/bin/blender",
        "blender",
    ]
    blender_exe = next((p for p in blender_candidates if p and (os.path.exists(p) or p == "blender")), None)
    if not blender_exe:
        print("[Legacy Kit Error] Blender executable not found.", file=sys.stderr)
        sys.exit(1)
    cmd = [blender_exe, "-b", "--factory-startup", "-P", os.path.abspath(__file__), "--", *sys.argv[1:]]
    sys.exit(subprocess.run(cmd).returncode)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
SRC_ASSETS = os.path.join(REPO_ROOT, "public", "assets")
DST_KIT = os.path.join(
    REPO_ROOT, "unreal_project", "InfinityWorldUE", "Content", "InfinityWorld", "LegacyBlenderKit"
)

CREATURE_HEIGHTS_CM = {
    "ancient_treant": 340.0,
    "aquatic_leviathan": 260.0,
    "beholder": 180.0,
    "brute_troll": 270.0,
    "construct_golem": 260.0,
    "dragon": 290.0,
    "dread_bear": 210.0,
    "fiend_demon": 260.0,
    "hydra_serpent": 250.0,
    "kraken_horror": 300.0,
    "lich_wraith": 210.0,
    "owlbear": 220.0,
}


def world_bounds(mesh_objs: List[bpy.types.Object]) -> Tuple[Vector, Vector]:
    mins = Vector((float("inf"), float("inf"), float("inf")))
    maxs = Vector((float("-inf"), float("-inf"), float("-inf")))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in mesh_objs:
        ev = obj.evaluated_get(depsgraph)
        for corner in ev.bound_box:
            wc = obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, wc.x)
            mins.y = min(mins.y, wc.y)
            mins.z = min(mins.z, wc.z)
            maxs.x = max(maxs.x, wc.x)
            maxs.y = max(maxs.y, wc.y)
            maxs.z = max(maxs.z, wc.z)
    if mins.x == float("inf"):
        return Vector((0, 0, 0)), Vector((0, 0, 1))
    return mins, maxs


def convert_glb(src_glb: str, out_fbx: str, target_h_cm: float | None) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src_glb)

    all_objs = list(bpy.context.scene.objects)
    mesh_objs = [o for o in all_objs if o.type == "MESH"]
    arm_objs = [o for o in all_objs if o.type == "ARMATURE"]
    if not mesh_objs:
        return

    if target_h_cm is not None:
        mins, maxs = world_bounds(mesh_objs)
        cur_h = max(1e-4, maxs.z - mins.z)
        scale_factor = (target_h_cm / 100.0) / cur_h
        roots = [o for o in all_objs if o.parent is None]
        cx = (mins.x + maxs.x) * 0.5
        cy = (mins.y + maxs.y) * 0.5
        bz = mins.z
        for r in roots:
            r.location.x -= cx
            r.location.y -= cy
            r.location.z -= bz
        bpy.context.view_layer.update()
        for r in roots:
            r.location *= scale_factor
            r.scale *= scale_factor
        bpy.context.view_layer.update()

    for arm in arm_objs:
        if arm.animation_data:
            arm.animation_data.use_nla = False
            arm.animation_data.action = None
            while arm.animation_data.nla_tracks:
                arm.animation_data.nla_tracks.remove(arm.animation_data.nla_tracks[0])
        for pb in arm.pose.bones:
            pb.location = Vector((0.0, 0.0, 0.0))
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.scale = Vector((1.0, 1.0, 1.0))

    # Strip accidental Root rotation curves from non-downed actions so standing loops never tip over
    for act in bpy.data.actions:
        act.use_fake_user = True
        lname = act.name.lower()
        if "downed" in lname or "death" in lname:
            continue
        fcurve_collections = []
        if hasattr(act, "layers"):
            for layer in act.layers:
                for strip in getattr(layer, "strips", []):
                    for cb in getattr(strip, "channelbags", []):
                        fcurve_collections.append(cb.fcurves)
        elif hasattr(act, "fcurves"):
            fcurve_collections.append(act.fcurves)
        for fc_list in fcurve_collections:
            for fc in list(fc_list):
                dp = getattr(fc, "data_path", "")
                if dp == 'pose.bones["Root"].rotation_quaternion':
                    target_val = 1.0 if fc.array_index == 0 else 0.0
                    for kp in fc.keyframe_points:
                        kp.co.y = target_val
                elif dp == 'pose.bones["Root"].rotation_euler':
                    for kp in fc.keyframe_points:
                        kp.co.y = 0.0

    os.makedirs(os.path.dirname(out_fbx), exist_ok=True)
    bpy.ops.export_scene.fbx(
        filepath=out_fbx,
        use_selection=False,
        global_scale=1.0,
        apply_unit_scale=True,
        apply_scale_options="FBX_SCALE_ALL",
        axis_forward="-Y",
        axis_up="Z",
        object_types={"ARMATURE", "MESH"},
        use_mesh_modifiers=True,
        mesh_smooth_type="FACE",
        use_tspace=True,
        add_leaf_bones=False,
        bake_anim=bool(arm_objs),
        bake_anim_use_all_actions=True,
        bake_anim_use_nla_strips=False,
        bake_anim_force_startend_keying=False,
        bake_anim_simplify_factor=0.5,
    )


def main() -> None:
    force_overwrite = "--force" in sys.argv
    converted = 0
    for category in ("characters", "creatures", "props", "weapons"):
        src_dir = os.path.join(SRC_ASSETS, category)
        dst_dir = os.path.join(DST_KIT, category)
        if not os.path.isdir(src_dir):
            continue
        for fname in sorted(os.listdir(src_dir)):
            if not fname.lower().endswith(".glb"):
                continue
            stem = fname[:-4]
            src_glb = os.path.join(src_dir, fname)
            out_fbx = os.path.join(dst_dir, f"{stem}.fbx")
            if not force_overwrite and os.path.exists(out_fbx) and os.path.getsize(out_fbx) > 1024:
                continue
            if category == "creatures":
                target_h = CREATURE_HEIGHTS_CM.get(stem, 175.0)
            elif category == "characters":
                target_h = 175.0
            else:
                target_h = None
            convert_glb(src_glb, out_fbx, target_h)
            converted += 1
            print(f"[Legacy UE5] {category}/{fname} -> {os.path.relpath(out_fbx, REPO_ROOT)}")
    print(f"[Summary] Converted {converted} legacy Blender GLBs to UE5 FBX.")


if __name__ == "__main__":
    main()
