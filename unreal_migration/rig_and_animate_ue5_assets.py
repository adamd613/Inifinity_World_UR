#!/usr/bin/env python3
"""
100% Free Anatomical Auto-Rigger & Realistic Multi-Joint NLA Animation Generator
for Infinity World UE 5.9 Custom Nano Banana Assets.

Backups original static FBX meshes to `unreal_migration/raw_fbx_backup/` (idempotent),
builds fitted anatomical skeletons (humanoid, winged_dragon, beast_biped,
floating_aberration), binds 100% of vertices cleanly via an anatomical capsule-segment
skinning solver with smooth joint falloff (immune to non-manifold Bone Heat errors),
bakes rich multi-joint NLA clips at 30 FPS (idle, walk, run, attack_melee, cast_spell,
shoot_bow, interact, hit_flinch, downed), and exports UE5-ready FBXs preserving all
existing UVs, materials, and embedded/extracted PBR textures.

Auto-reexecs inside headless Blender if invoked from standard Python 3.
"""

from __future__ import annotations

import math
import os
import shutil
import statistics
import sys
from typing import Callable, Dict, List, Mapping, Optional, Sequence, Tuple

try:
    import bmesh  # type: ignore  # noqa: F401
    import bpy  # type: ignore  # noqa: F401
    from mathutils import Euler, Matrix, Quaternion, Vector  # type: ignore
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
        print("[AutoRig Error] Blender executable not found.", file=sys.stderr)
        sys.exit(1)
    cmd = [blender_exe, "-b", "--factory-startup", "-P", os.path.abspath(__file__), "--", *sys.argv[1:]]
    sys.exit(subprocess.run(cmd).returncode)


Vec3 = Tuple[float, float, float]
BoneDef = Tuple[str, Vec3, Vec3, Optional[str]]

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
ASSETS_ROOT = os.path.join(REPO_ROOT, "unreal_project", "InfinityWorldUE", "Content", "InfinityWorld", "Assets")
BACKUP_ROOT = os.path.join(SCRIPT_DIR, "raw_fbx_backup")
QUATERNIUS_GLTF_PATH = os.path.join(SCRIPT_DIR, "mocap_library", "AnimationLibrary_Godot_Standard.gltf")

ASSET_ARCHETYPES: Dict[str, str] = {
    "brannoc_ironvow": "humanoid",
    "sable_wren": "humanoid",
    "ilyra_vey": "humanoid",
    "oswin_thale": "humanoid",
    "kaelan_bramblethorne": "humanoid",
    "lyra_featherquill": "humanoid",
    "malakor_the_bound": "humanoid",
    "master_jian": "humanoid",
    "sepulcher_lich": "humanoid",
    "mind_flayer": "humanoid",
    "ancient_dragon": "winged_dragon",
    "owlbear": "beast_biped",
    "beholder": "floating_aberration",
    # Batch 2 dark-fantasy creatures
    "skeleton_warrior": "humanoid",
    "vampire_spawn": "humanoid",
    "mire_hag": "humanoid",
    "goblin_raider": "humanoid",
    "cavern_troll": "beast_biped",
    "abyssal_demon": "beast_biped",
}


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def median_or(vals: List[float], default: float) -> float:
    return float(statistics.median(vals)) if vals else default


def point_to_segment_dist(p: Vector, a: Vector, b: Vector) -> Tuple[float, float]:
    ab = b - a
    len_sq = ab.length_squared
    if len_sq < 1e-8:
        return (p - a).length, 0.0
    t = clamp((p - a).dot(ab) / len_sq, 0.0, 1.0)
    proj = a + ab * t
    return (p - proj).length, t


def bake_transforms_and_center(mesh_objs: List[bpy.types.Object], archetype: str) -> Tuple[List[Vector], float]:
    """Apply existing object transforms directly to mesh geometry and center core body at XY=(0,0), minZ=0."""
    bpy.context.view_layer.update()
    for mobj in mesh_objs:
        bpy.ops.object.select_all(action="DESELECT")
        mobj.select_set(True)
        bpy.context.view_layer.objects.active = mobj
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Remove any non-mesh empties/old armatures from previous exports
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            bpy.data.objects.remove(obj, do_unlink=True)

    pts = [v.co.copy() for mobj in mesh_objs for v in mobj.data.vertices]
    min_z = min(p.z for p in pts)
    max_z = max(p.z for p in pts)
    height = max(0.25, max_z - min_z)

    # Shift Z so feet rest cleanly on Z = 0
    if abs(min_z) > 1e-4:
        for mobj in mesh_objs:
            for v in mobj.data.vertices:
                v.co.z -= min_z
        pts = [v.co.copy() for mobj in mesh_objs for v in mobj.data.vertices]

    # Measure torso/core median XY (ignores protruding swords, halberds, shields, wings, tail)
    core_z0 = 0.45 * height if archetype != "floating_aberration" else 0.25 * height
    core_z1 = 0.85 * height if archetype != "floating_aberration" else 0.80 * height
    core_pts = [p for p in pts if core_z0 <= p.z <= core_z1]
    if core_pts:
        cx = median_or([p.x for p in core_pts], 0.0)
        cy = median_or([p.y for p in core_pts], 0.0)
    else:
        cx, cy = 0.0, 0.0

    # For humanoid sculpts, re-center XY around torso core so character stands centered on tactical grid tile
    if archetype in ("humanoid", "beast_biped", "floating_aberration"):
        for mobj in mesh_objs:
            for v in mobj.data.vertices:
                v.co.x -= cx
                v.co.y -= cy
            mobj.data.update()
        pts = [v.co.copy() for mobj in mesh_objs for v in mobj.data.vertices]
    else:
        # Winged dragon keeps X centered around torso median while grounding Z=0
        for mobj in mesh_objs:
            for v in mobj.data.vertices:
                v.co.x -= cx
            mobj.data.update()
        pts = [v.co.copy() for mobj in mesh_objs for v in mobj.data.vertices]

    return pts, height


def build_humanoid_bones(pts: List[Vector], h: float) -> Tuple[List[BoneDef], Dict[str, float]]:
    # Sample limb centroids from actual geometry while clamping inside safe anatomical ranges
    torso_band = [p for p in pts if 0.50 * h <= p.z <= 0.78 * h and abs(p.x) <= 0.22 * h and abs(p.y) <= 0.22 * h]
    chest_y = median_or([p.y for p in torso_band], 0.0)
    chest_y = clamp(chest_y, -0.08 * h, 0.08 * h)

    head_band = [p for p in pts if 0.84 * h <= p.z <= 0.96 * h and abs(p.x) <= 0.16 * h]
    head_x = clamp(median_or([p.x for p in head_band], 0.0), -0.05 * h, 0.05 * h)
    head_y = clamp(median_or([p.y for p in head_band], chest_y), -0.09 * h, 0.09 * h)

    # Measure arm tip spread in shoulder-to-elbow Z band (excludes very thin weapon poles by capping distance)
    sh_z = 0.78 * h
    left_arm_pts = [p for p in pts if 0.14 * h < p.x < 0.44 * h and 0.48 * h <= p.z <= 0.82 * h and abs(p.y) < 0.28 * h]
    right_arm_pts = [p for p in pts if -0.44 * h < p.x < -0.14 * h and 0.48 * h <= p.z <= 0.82 * h and abs(p.y) < 0.28 * h]

    sh_outer = 0.115 * h
    if left_arm_pts:
        l_elbow_band = [p for p in left_arm_pts if 0.56 * h <= p.z <= 0.68 * h]
        l_hand_band = [p for p in left_arm_pts if 0.46 * h <= p.z <= 0.60 * h]
        l_el_x = clamp(median_or([p.x for p in l_elbow_band], sh_outer + 0.06 * h), sh_outer + 0.02 * h, 0.26 * h)
        l_el_y = clamp(median_or([p.y for p in l_elbow_band], 0.02 * h), -0.12 * h, 0.12 * h)
        l_el_z = clamp(median_or([p.z for p in l_elbow_band], 0.62 * h), 0.56 * h, 0.68 * h)
        l_ha_x = clamp(median_or([p.x for p in l_hand_band], l_el_x + 0.05 * h), l_el_x, 0.34 * h)
        l_ha_y = clamp(median_or([p.y for p in l_hand_band], -0.03 * h), -0.18 * h, 0.14 * h)
        l_ha_z = clamp(median_or([p.z for p in l_hand_band], 0.50 * h), 0.45 * h, 0.60 * h)
    else:
        l_el_x, l_el_y, l_el_z = sh_outer + 0.05 * h, 0.015 * h, 0.62 * h
        l_ha_x, l_ha_y, l_ha_z = sh_outer + 0.09 * h, -0.04 * h, 0.49 * h

    if right_arm_pts:
        r_elbow_band = [p for p in right_arm_pts if 0.56 * h <= p.z <= 0.68 * h]
        r_hand_band = [p for p in right_arm_pts if 0.46 * h <= p.z <= 0.60 * h]
        r_el_x = clamp(median_or([p.x for p in r_elbow_band], -(sh_outer + 0.06 * h)), -0.26 * h, -(sh_outer + 0.02 * h))
        r_el_y = clamp(median_or([p.y for p in r_elbow_band], 0.02 * h), -0.12 * h, 0.12 * h)
        r_el_z = clamp(median_or([p.z for p in r_elbow_band], 0.62 * h), 0.56 * h, 0.68 * h)
        r_ha_x = clamp(median_or([p.x for p in r_hand_band], r_el_x - 0.05 * h), -0.34 * h, r_el_x)
        r_ha_y = clamp(median_or([p.y for p in r_hand_band], -0.03 * h), -0.18 * h, 0.14 * h)
        r_ha_z = clamp(median_or([p.z for p in r_hand_band], 0.50 * h), 0.45 * h, 0.60 * h)
    else:
        r_el_x, r_el_y, r_el_z = -(sh_outer + 0.05 * h), 0.015 * h, 0.62 * h
        r_ha_x, r_ha_y, r_ha_z = -(sh_outer + 0.09 * h), -0.04 * h, 0.49 * h

    # Leg X separation from knee/calf slice
    l_leg_pts = [p for p in pts if 0.03 * h < p.x < 0.22 * h and 0.08 * h <= p.z <= 0.40 * h and abs(p.y) < 0.22 * h]
    r_leg_pts = [p for p in pts if -0.22 * h < p.x < -0.03 * h and 0.08 * h <= p.z <= 0.40 * h and abs(p.y) < 0.22 * h]
    hip_lx = clamp(median_or([p.x for p in l_leg_pts], 0.085 * h), 0.06 * h, 0.11 * h)
    hip_rx = clamp(median_or([p.x for p in r_leg_pts], -0.085 * h), -0.11 * h, -0.06 * h)
    leg_ly = clamp(median_or([p.y for p in l_leg_pts], 0.0), -0.08 * h, 0.08 * h)
    leg_ry = clamp(median_or([p.y for p in r_leg_pts], 0.0), -0.08 * h, 0.08 * h)

    pelvis_z = 0.50 * h
    waist_z = 0.59 * h
    chest_z = 0.72 * h
    neck_z = 0.825 * h
    head_base_z = 0.865 * h
    head_top_z = 0.99 * h
    knee_z = 0.275 * h
    ankle_z = 0.065 * h

    bones: List[BoneDef] = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.12 * h), None),
        ("Hips", (0.0, chest_y, pelvis_z), (0.0, chest_y, waist_z), "Root"),
        ("Spine", (0.0, chest_y, waist_z), (0.0, chest_y, chest_z), "Hips"),
        ("Spine_Upper", (0.0, chest_y, chest_z), (0.0, chest_y, neck_z), "Spine"),
        ("Neck", (0.0, chest_y, neck_z), (head_x, head_y, head_base_z), "Spine_Upper"),
        ("Head", (head_x, head_y, head_base_z), (head_x, head_y, head_top_z), "Neck"),
        # Left Arm (+X)
        ("Shoulder_L", (0.045 * h, chest_y, sh_z), (sh_outer, chest_y, sh_z - 0.015 * h), "Spine_Upper"),
        ("UpperArm_L", (sh_outer, chest_y, sh_z - 0.015 * h), (l_el_x, l_el_y, l_el_z), "Shoulder_L"),
        ("Forearm_L", (l_el_x, l_el_y, l_el_z), (l_ha_x, l_ha_y, l_ha_z), "UpperArm_L"),
        ("Hand_L", (l_ha_x, l_ha_y, l_ha_z), (l_ha_x + 0.03 * h, l_ha_y - 0.035 * h, max(0.36 * h, l_ha_z - 0.065 * h)), "Forearm_L"),
        # Right Arm (-X)
        ("Shoulder_R", (-0.045 * h, chest_y, sh_z), (-sh_outer, chest_y, sh_z - 0.015 * h), "Spine_Upper"),
        ("UpperArm_R", (-sh_outer, chest_y, sh_z - 0.015 * h), (r_el_x, r_el_y, r_el_z), "Shoulder_R"),
        ("Forearm_R", (r_el_x, r_el_y, r_el_z), (r_ha_x, r_ha_y, r_ha_z), "UpperArm_R"),
        ("Hand_R", (r_ha_x, r_ha_y, r_ha_z), (r_ha_x - 0.03 * h, r_ha_y - 0.035 * h, max(0.36 * h, r_ha_z - 0.065 * h)), "Forearm_R"),
        # Left Leg (+X)
        ("Thigh_L", (hip_lx, leg_ly, pelvis_z), (hip_lx, leg_ly - 0.01 * h, knee_z), "Hips"),
        ("Shin_L", (hip_lx, leg_ly - 0.01 * h, knee_z), (hip_lx, leg_ly + 0.01 * h, ankle_z), "Thigh_L"),
        ("Foot_L", (hip_lx, leg_ly + 0.01 * h, ankle_z), (hip_lx, leg_ly - 0.075 * h, 0.015 * h), "Shin_L"),
        ("Toe_L", (hip_lx, leg_ly - 0.075 * h, 0.015 * h), (hip_lx, leg_ly - 0.125 * h, 0.0), "Foot_L"),
        # Right Leg (-X)
        ("Thigh_R", (hip_rx, leg_ry, pelvis_z), (hip_rx, leg_ry - 0.01 * h, knee_z), "Hips"),
        ("Shin_R", (hip_rx, leg_ry - 0.01 * h, knee_z), (hip_rx, leg_ry + 0.01 * h, ankle_z), "Thigh_R"),
        ("Foot_R", (hip_rx, leg_ry + 0.01 * h, ankle_z), (hip_rx, leg_ry - 0.075 * h, 0.015 * h), "Shin_R"),
        ("Toe_R", (hip_rx, leg_ry - 0.075 * h, 0.015 * h), (hip_rx, leg_ry - 0.125 * h, 0.0), "Foot_R"),
    ]
    return bones, {"pelvis_z": pelvis_z, "chest_z": chest_z, "chest_y": chest_y, "sh_outer": sh_outer, "height": h}


def build_winged_dragon_bones(pts: List[Vector], h: float) -> Tuple[List[BoneDef], Dict[str, float]]:
    min_x = min(p.x for p in pts)
    max_x = max(p.x for p in pts)
    min_y = min(p.y for p in pts)
    max_y = max(p.y for p in pts)

    # Dragon faces -Y (head near min_y), tail toward +Y (max_y), wings span [min_x, max_x]
    hips_y = min_y * 0.25 + max_y * 0.15
    chest_y = min_y * 0.56
    neck_y = min_y * 0.72
    head_y = min_y * 0.88
    wing_span = max(abs(min_x), abs(max_x), 1.4)
    wing_pts = [p for p in pts if abs(p.x) > 0.35 * wing_span and p.z > 0.35 * h]
    wing_mid_z = median_or([p.z for p in wing_pts], 0.65 * h)
    wing_tip_z = max([p.z for p in wing_pts], default=0.88 * h)
    wing_mid_y = median_or([p.y for p in wing_pts], chest_y + 0.15)

    bones: List[BoneDef] = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.22), None),
        ("Hips", (0.0, hips_y, 0.36 * h), (0.0, chest_y * 0.45, 0.44 * h), "Root"),
        ("Spine", (0.0, chest_y * 0.45, 0.44 * h), (0.0, chest_y * 0.85, 0.50 * h), "Hips"),
        ("Chest", (0.0, chest_y * 0.85, 0.50 * h), (0.0, chest_y, 0.58 * h), "Spine"),
        ("Neck_01", (0.0, chest_y, 0.58 * h), (0.0, neck_y, 0.74 * h), "Chest"),
        ("Neck_02", (0.0, neck_y, 0.74 * h), (0.0, head_y * 0.92, 0.85 * h), "Neck_01"),
        ("Head", (0.0, head_y * 0.92, 0.85 * h), (0.0, min_y * 0.98, 0.88 * h), "Neck_02"),
        ("Jaw", (0.0, head_y * 0.94, 0.78 * h), (0.0, min_y * 0.96, 0.74 * h), "Head"),
        ("Tail_01", (0.0, hips_y, 0.34 * h), (0.0, max_y * 0.38, 0.26 * h), "Hips"),
        ("Tail_02", (0.0, max_y * 0.38, 0.26 * h), (0.0, max_y * 0.72, 0.18 * h), "Tail_01"),
        ("Tail_03", (0.0, max_y * 0.72, 0.18 * h), (0.0, max_y * 0.98, 0.12 * h), "Tail_02"),
        # Left Wing (+X)
        ("Wing_L_01", (0.24, chest_y, 0.58 * h), (0.42 * wing_span, wing_mid_y, wing_mid_z), "Chest"),
        ("Wing_L_02", (0.42 * wing_span, wing_mid_y, wing_mid_z), (0.76 * wing_span, wing_mid_y + 0.08, wing_tip_z * 0.94), "Wing_L_01"),
        ("Wing_L_03", (0.76 * wing_span, wing_mid_y + 0.08, wing_tip_z * 0.94), (0.96 * wing_span, wing_mid_y + 0.22, wing_mid_z * 0.85), "Wing_L_02"),
        # Right Wing (-X)
        ("Wing_R_01", (-0.24, chest_y, 0.58 * h), (-0.42 * wing_span, wing_mid_y, wing_mid_z), "Chest"),
        ("Wing_R_02", (-0.42 * wing_span, wing_mid_y, wing_mid_z), (-0.76 * wing_span, wing_mid_y + 0.08, wing_tip_z * 0.94), "Wing_R_01"),
        ("Wing_R_03", (-0.76 * wing_span, wing_mid_y + 0.08, wing_tip_z * 0.94), (-0.96 * wing_span, wing_mid_y + 0.22, wing_mid_z * 0.85), "Wing_R_02"),
        # Four heavy claws
        ("Leg_FL", (0.32, chest_y - 0.10, 0.36 * h), (0.36, chest_y - 0.18, 0.02 * h), "Chest"),
        ("Leg_FR", (-0.32, chest_y - 0.10, 0.36 * h), (-0.36, chest_y - 0.18, 0.02 * h), "Chest"),
        ("Leg_BL", (0.30, hips_y, 0.34 * h), (0.34, hips_y + 0.05, 0.02 * h), "Hips"),
        ("Leg_BR", (-0.30, hips_y, 0.34 * h), (-0.34, hips_y + 0.05, 0.02 * h), "Hips"),
    ]
    return bones, {"height": h}


def build_beast_biped_bones(pts: List[Vector], h: float) -> Tuple[List[BoneDef], Dict[str, float]]:
    min_y = min(p.y for p in pts)
    arm_span = max([abs(p.x) for p in pts if p.z > 0.35 * h], default=0.85)
    head_pts = [p for p in pts if p.z > 0.78 * h]
    head_y = median_or([p.y for p in head_pts], -0.15 * h)
    sh_x = 0.22 * h
    bones: List[BoneDef] = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.16 * h), None),
        ("Hips", (0.0, 0.05 * h, 0.44 * h), (0.0, 0.02 * h, 0.56 * h), "Root"),
        ("Spine", (0.0, 0.02 * h, 0.56 * h), (0.0, -0.02 * h, 0.68 * h), "Hips"),
        ("Chest", (0.0, -0.02 * h, 0.68 * h), (0.0, head_y * 0.4, 0.79 * h), "Spine"),
        ("Neck", (0.0, head_y * 0.4, 0.79 * h), (0.0, head_y * 0.75, 0.85 * h), "Chest"),
        ("Head", (0.0, head_y * 0.75, 0.85 * h), (0.0, head_y * 0.95, 0.98 * h), "Neck"),
        ("Jaw", (0.0, head_y * 0.9, 0.82 * h), (0.0, min_y * 0.55, 0.76 * h), "Head"),
        ("Shoulder_L", (0.10 * h, -0.02 * h, 0.74 * h), (sh_x, -0.04 * h, 0.72 * h), "Chest"),
        ("UpperArm_L", (sh_x, -0.04 * h, 0.72 * h), (arm_span * 0.62, -0.10 * h, 0.54 * h), "Shoulder_L"),
        ("Forearm_L", (arm_span * 0.62, -0.10 * h, 0.54 * h), (arm_span * 0.82, -0.18 * h, 0.36 * h), "UpperArm_L"),
        ("Hand_L", (arm_span * 0.82, -0.18 * h, 0.36 * h), (arm_span * 0.88, -0.24 * h, 0.24 * h), "Forearm_L"),
        ("Shoulder_R", (-0.10 * h, -0.02 * h, 0.74 * h), (-sh_x, -0.04 * h, 0.72 * h), "Chest"),
        ("UpperArm_R", (-sh_x, -0.04 * h, 0.72 * h), (-arm_span * 0.62, -0.10 * h, 0.54 * h), "Shoulder_R"),
        ("Forearm_R", (-arm_span * 0.62, -0.10 * h, 0.54 * h), (-arm_span * 0.82, -0.18 * h, 0.36 * h), "UpperArm_R"),
        ("Hand_R", (-arm_span * 0.82, -0.18 * h, 0.36 * h), (-arm_span * 0.88, -0.24 * h, 0.24 * h), "Forearm_R"),
        ("Thigh_L", (0.14 * h, 0.06 * h, 0.44 * h), (0.16 * h, 0.02 * h, 0.24 * h), "Hips"),
        ("Shin_L", (0.16 * h, 0.02 * h, 0.24 * h), (0.16 * h, -0.02 * h, 0.05 * h), "Thigh_L"),
        ("Foot_L", (0.16 * h, -0.02 * h, 0.05 * h), (0.16 * h, -0.16 * h, 0.0), "Shin_L"),
        ("Thigh_R", (-0.14 * h, 0.06 * h, 0.44 * h), (-0.16 * h, 0.02 * h, 0.24 * h), "Hips"),
        ("Shin_R", (-0.16 * h, 0.02 * h, 0.24 * h), (-0.16 * h, -0.02 * h, 0.05 * h), "Thigh_R"),
        ("Foot_R", (-0.16 * h, -0.02 * h, 0.05 * h), (-0.16 * h, -0.16 * h, 0.0), "Shin_R"),
    ]
    return bones, {"height": h}


def build_aberration_bones(pts: List[Vector], h: float) -> Tuple[List[BoneDef], Dict[str, float]]:
    core_z = 0.45 * h
    rad = max(0.45, max([math.hypot(p.x, p.y) for p in pts if p.z > 0.3 * h], default=0.75))
    bones: List[BoneDef] = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.14 * h), None),
        ("Body_Core", (0.0, 0.0, 0.24 * h), (0.0, 0.0, 0.68 * h), "Root"),
        ("Eye_Center", (0.0, -0.18 * rad, core_z + 0.06 * h), (0.0, -0.52 * rad, core_z + 0.06 * h), "Body_Core"),
        ("Jaw_Lower", (0.0, -0.10 * rad, 0.28 * h), (0.0, -0.46 * rad, 0.18 * h), "Body_Core"),
    ]
    for i in range(8):
        ang = (i / 8.0) * math.tau + 0.25
        nx, ny = math.cos(ang), math.sin(ang)
        z_base = 0.62 * h + (i % 2) * 0.08 * h
        base = (nx * 0.34 * rad, ny * 0.34 * rad, z_base)
        mid = (nx * 0.64 * rad, ny * 0.64 * rad, z_base + 0.16 * h)
        tip = (nx * 0.88 * rad, ny * 0.88 * rad, z_base + 0.28 * h)
        bname = f"EyeStalk_{i+1:02d}"
        tname = f"EyeStalk_{i+1:02d}_Tip"
        bones.append((bname, base, mid, "Body_Core"))
        bones.append((tname, mid, tip, bname))
    return bones, {"height": h}


def create_armature_object(arm_name: str, bone_defs: List[BoneDef]) -> bpy.types.Object:
    arm_data = bpy.data.armatures.new(arm_name)
    arm_data.display_type = "STICK"
    arm_obj = bpy.data.objects.new(arm_name, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.object.mode_set(mode="EDIT")
    ebones = arm_data.edit_bones
    created: Dict[str, bpy.types.EditBone] = {}
    for bname, head, tail, parent_name in bone_defs:
        eb = ebones.new(bname)
        eb.head = Vector(head)
        tv = Vector(tail)
        if (tv - eb.head).length < 0.015:
            tv = eb.head + Vector((0.0, 0.0, 0.05))
        eb.tail = tv
        eb.use_deform = (bname != "Root")
        if parent_name and parent_name in created:
            eb.parent = created[parent_name]
            eb.use_connect = False
        created[bname] = eb

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def assign_anatomical_skin_weights(
    mesh_obj: bpy.types.Object,
    arm_obj: bpy.types.Object,
    bone_defs: List[BoneDef],
    archetype: str,
    meta: Dict[str, float],
) -> None:
    deform_bones = [(bname, Vector(head), Vector(tail)) for bname, head, tail, _ in bone_defs if bname != "Root"]
    mesh_obj.parent = arm_obj
    mesh_obj.matrix_parent_inverse = arm_obj.matrix_world.inverted()

    for bname, _, _ in deform_bones:
        if bname not in mesh_obj.vertex_groups:
            mesh_obj.vertex_groups.new(name=bname)

    arm_mod = next((m for m in mesh_obj.modifiers if m.type == "ARMATURE"), None)
    if not arm_mod:
        arm_mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    arm_mod.object = arm_obj
    arm_mod.use_vertex_groups = True
    arm_mod.use_deform_preserve_volume = True

    h = meta.get("height", 1.8)
    pelvis_z = meta.get("pelvis_z", 0.50 * h)
    chest_y = meta.get("chest_y", 0.0)
    sh_outer = meta.get("sh_outer", 0.115 * h)
    bone_map = {b: (hd, tl) for b, hd, tl in deform_bones}
    hand_bones = {b: bone_map[b] for b in ("Hand_L", "Hand_R") if b in bone_map}

    verts = mesh_obj.data.vertices
    sigma = max(0.05, 0.115 * h)

    for v in verts:
        p = v.co
        # Filter candidate deform bones anatomically to prevent cross-limb tearing
        candidates: List[Tuple[str, float]] = []
        near_hand_l = "Hand_L" in hand_bones and point_to_segment_dist(p, *hand_bones["Hand_L"])[0] < 0.16 * h
        near_hand_r = "Hand_R" in hand_bones and point_to_segment_dist(p, *hand_bones["Hand_R"])[0] < 0.16 * h

        for bname, hd, tl in deform_bones:
            if archetype == "humanoid":
                is_leg = bname.startswith(("Thigh_", "Shin_", "Foot_", "Toe_"))
                is_left_leg = bname in ("Thigh_L", "Shin_L", "Foot_L", "Toe_L")
                is_right_leg = bname in ("Thigh_R", "Shin_R", "Foot_R", "Toe_R")
                is_left_arm = bname in ("Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L")
                is_right_arm = bname in ("Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R")

                if p.z < pelvis_z - 0.03 * h:
                    if is_left_arm and not near_hand_l:
                        continue
                    if is_right_arm and not near_hand_r:
                        continue
                    # Trailing back cape/robe hems (y > 0.16*h) hang from Hips/Thighs, not swinging shins/feet/toes
                    if p.y > 0.16 * h and bname.startswith(("Shin_", "Foot_", "Toe_")):
                        continue
                    # Feet and toes stay strictly below knee/ankle height so robes never pick up Toe_L/R
                    if p.z > 0.14 * h and bname.startswith("Toe_"):
                        continue
                    if p.z > 0.22 * h and bname.startswith("Foot_"):
                        continue
                    if p.x > 0.05 * h and is_right_leg:
                        continue
                    if p.x < -0.05 * h and is_left_leg:
                        continue
                elif p.z > pelvis_z + 0.08 * h:
                    if is_leg:
                        continue
                    if p.x > sh_outer * 1.15 and is_right_arm:
                        continue
                    if p.x < -sh_outer * 1.15 and is_left_arm:
                        continue
            elif archetype == "winged_dragon":
                is_wing_l = bname.startswith("Wing_L")
                is_wing_r = bname.startswith("Wing_R")
                if p.x > 0.15 and is_wing_r:
                    continue
                if p.x < -0.15 and is_wing_l:
                    continue

            d, _ = point_to_segment_dist(p, hd, tl)
            # Mild core preference for head/spine so shoulders don't pull neck vertices
            if bname in ("Spine", "Spine_Upper", "Neck", "Head") and abs(p.x) < sh_outer * 0.85:
                d *= 0.82
            candidates.append((bname, d))

        if not candidates:
            candidates = [(bname, point_to_segment_dist(p, hd, tl)[0]) for bname, hd, tl in deform_bones]

        candidates.sort(key=lambda item: item[1])
        top = candidates[:3]
        raw_w = [(bname, 1.0 / (math.pow(max(d, 1e-4) / sigma, 3.4) + 1e-4)) for bname, d in top]
        total_w = sum(w for _, w in raw_w)
        if total_w <= 1e-8:
            mesh_obj.vertex_groups[top[0][0]].add([v.index], 1.0, "REPLACE")
        else:
            for bname, w in raw_w:
                norm_w = w / total_w
                if norm_w > 0.01:
                    mesh_obj.vertex_groups[bname].add([v.index], norm_w, "REPLACE")

    # Strong multi-pass smooth blending + strict normalization across welded body geometry
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    try:
        bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.45, repeat=6, expand=0.0)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    except Exception:
        pass
    bpy.ops.object.mode_set(mode="OBJECT")

    # Detect rigid protruding weapon/shield/staff components and feather their wrist transitions
    if archetype == "humanoid" and "Hand_R" in hand_bones and "Hand_L" in hand_bones:
        from collections import deque

        vg_idx_to_name = {g.index: g.name for g in mesh_obj.vertex_groups}
        body_weights: List[Dict[str, float]] = []
        body_dom: List[str] = []
        for v in verts:
            wmap = {vg_idx_to_name[g.group]: g.weight for g in v.groups if g.group in vg_idx_to_name and g.weight > 1e-5}
            body_weights.append(wmap)
            body_dom.append(max(wmap.items(), key=lambda kv: kv[1])[0] if wmap else "Hips")

        adj: List[List[int]] = [[] for _ in range(len(verts))]
        for e in mesh_obj.data.edges:
            v0, v1 = e.vertices[0], e.vertices[1]
            adj[v0].append(v1)
            adj[v1].append(v0)

        leg_segs = [bone_map[b] for b in ("Thigh_L", "Shin_L", "Foot_L", "Toe_L", "Thigh_R", "Shin_R", "Foot_R", "Toe_R") if b in bone_map]
        upper_arm_segs = [bone_map[b] for b in ("UpperArm_L", "UpperArm_R") if b in bone_map]
        forearm_segs = [bone_map[b] for b in ("Forearm_L", "Forearm_R") if b in bone_map]
        forbidden_bones = {
            "Thigh_L", "Shin_L", "Foot_L", "Toe_L",
            "Thigh_R", "Shin_R", "Foot_R", "Toe_R",
            "Hips", "Spine", "Spine_Upper", "Neck", "Head",
            "UpperArm_L", "UpperArm_R",
        }

        def min_seg_dist(pt: Vector, segs: Sequence[Tuple[Vector, Vector]]) -> float:
            return min((point_to_segment_dist(pt, a, b)[0] for a, b in segs), default=999.0)

        def in_forearm_tube(pt: Vector) -> bool:
            for a, b in forearm_segs:
                d, t = point_to_segment_dist(pt, a, b)
                if t < 0.72 and d < 0.065 * h:
                    return True
            return False

        def is_far_protrusion(pt: Vector) -> bool:
            return abs(pt.x) > 0.32 * h or pt.y < -0.24 * h or pt.z > 1.01 * h

        def is_envelope_equip(vi: int, pt: Vector) -> bool:
            if pt.y > 0.14 * h:
                return False
            if pt.z <= 1.01 * h and math.hypot(pt.x, pt.y - chest_y) <= 0.19 * h:
                return False
            if min_seg_dist(pt, leg_segs) <= 0.13 * h:
                return False
            if min_seg_dist(pt, upper_arm_segs) <= 0.08 * h:
                return False
            if in_forearm_tube(pt):
                return False
            if body_dom[vi] in ("Head", "Neck", "Spine_Upper", "Spine", "Hips") and not is_far_protrusion(pt):
                return False
            return True

        def is_seed_equip(vi: int, pt: Vector) -> bool:
            if not is_envelope_equip(vi, pt):
                return False
            return abs(pt.x) > 0.30 * h or pt.y < -0.22 * h or pt.z > 1.01 * h

        rigid_owner: Dict[int, str] = {}
        visited = set()
        for v in verts:
            if v.index in visited or not is_seed_equip(v.index, v.co):
                continue
            comp_set = set()
            q = deque([v.index])
            visited.add(v.index)
            while q:
                cur = q.popleft()
                comp_set.add(cur)
                for nb in adj[cur]:
                    if nb not in visited and is_envelope_equip(nb, verts[nb].co):
                        visited.add(nb)
                        q.append(nb)

            # 5-ring erosion from any adjacent leg/torso/upper-arm boundary vertex so locking never tears against body limbs
            erode_dist: Dict[int, int] = {}
            eq = deque()
            for vi in comp_set:
                if any(nb not in comp_set and body_dom[nb] in forbidden_bones for nb in adj[vi]):
                    erode_dist[vi] = 1
                    eq.append(vi)
            while eq:
                cur = eq.popleft()
                if erode_dist[cur] >= 5:
                    continue
                for nb in adj[cur]:
                    if nb in comp_set and nb not in erode_dist:
                        erode_dist[nb] = erode_dist[cur] + 1
                        eq.append(nb)

            eroded = [vi for vi in comp_set if vi not in erode_dist]
            if not eroded:
                continue
            min_l = min(point_to_segment_dist(verts[vi].co, *hand_bones["Hand_L"])[0] for vi in eroded)
            min_r = min(point_to_segment_dist(verts[vi].co, *hand_bones["Hand_R"])[0] for vi in eroded)
            owner = "Hand_L" if min_l < min_r else "Hand_R"
            for vi in eroded:
                rigid_owner[vi] = owner

        if rigid_owner:
            # 3-ring geodesic feather across wrist/hilt boundary (dist_b == 1: 45%, 2: 78%, >=3: 100% hand)
            rigid_set = set(rigid_owner.keys())
            dist_b: Dict[int, int] = {}
            fq = deque()
            for vi in rigid_set:
                if any(nb not in rigid_set for nb in adj[vi]):
                    dist_b[vi] = 1
                    fq.append(vi)
            while fq:
                cur = fq.popleft()
                if dist_b[cur] >= 2:
                    continue
                for nb in adj[cur]:
                    if nb in rigid_set and nb not in dist_b:
                        dist_b[nb] = dist_b[cur] + 1
                        fq.append(nb)

            all_vgs = list(mesh_obj.vertex_groups)
            for vi, owner in rigid_owner.items():
                d_ring = dist_b.get(vi, 3)
                if d_ring >= 3:
                    final_map = {owner: 1.0}
                else:
                    alpha = 0.45 if d_ring == 1 else 0.78
                    final_map = {b: (1.0 - alpha) * w for b, w in body_weights[vi].items()}
                    final_map[owner] = final_map.get(owner, 0.0) + alpha
                for vg in all_vgs:
                    if vg.name not in final_map:
                        try:
                            vg.remove([vi])
                        except RuntimeError:
                            pass
                for bname, wval in final_map.items():
                    if wval > 1e-4:
                        mesh_obj.vertex_groups[bname].add([vi], wval, "REPLACE")
            meta["rigid_equip_verts"] = float(len(rigid_owner))

    # Cap every vertex to top 4 bone influences and strictly normalize so Blender LBS matches UE5 GPU skinning
    vg_idx_to_name_final = {g.index: g.name for g in mesh_obj.vertex_groups}
    all_vgs_final = list(mesh_obj.vertex_groups)
    for v in verts:
        items = [(vg_idx_to_name_final[g.group], g.weight) for g in v.groups if g.group in vg_idx_to_name_final and g.weight > 1e-5]
        if not items:
            mesh_obj.vertex_groups[deform_bones[0][0]].add([v.index], 1.0, "REPLACE")
            continue
        items.sort(key=lambda kv: -kv[1])
        kept = items[:4]
        kept_names = {b for b, _ in kept}
        total = sum(w for _, w in kept)
        for vg in all_vgs_final:
            if vg.name not in kept_names:
                try:
                    vg.remove([v.index])
                except RuntimeError:
                    pass
        if total <= 1e-8:
            mesh_obj.vertex_groups[kept[0][0]].add([v.index], 1.0, "REPLACE")
        else:
            for bname, wval in kept:
                mesh_obj.vertex_groups[bname].add([v.index], wval / total, "REPLACE")


def _reset_pose(arm_obj: bpy.types.Object) -> None:
    for pb in arm_obj.pose.bones:
        pb.location = Vector((0.0, 0.0, 0.0))
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = Vector((1.0, 1.0, 1.0))


def author_nla_clip(
    arm_obj: bpy.types.Object,
    clip_name: str,
    frame_poses: Sequence[Tuple[int, Mapping[str, Tuple[Optional[Vec3], Optional[Vec3]]]]],
) -> None:
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    ad = arm_obj.animation_data or arm_obj.animation_data_create()
    ad.use_nla = False
    act = bpy.data.actions.new(clip_name)
    act.use_fake_user = True
    ad.action = act

    is_downed_clip = "downed" in clip_name.lower() or "death" in clip_name.lower()
    all_bones = set()
    for _, pose_map in frame_poses:
        all_bones.update(pose_map.keys())
    if not is_downed_clip and "Root" in arm_obj.pose.bones:
        all_bones.add("Root")

    for frame_num, pose_map in frame_poses:
        _reset_pose(arm_obj)
        for bname, (rot_deg, loc_off) in pose_map.items():
            pb = arm_obj.pose.bones.get(bname)
            if not pb:
                continue
            pb.rotation_mode = "QUATERNION"
            if rot_deg is not None:
                e = Euler((math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])), "XYZ")
                pb.rotation_quaternion = e.to_quaternion()
            if loc_off is not None:
                pb.location = Vector(loc_off)
        if not is_downed_clip and "Root" in arm_obj.pose.bones and "Root" not in pose_map:
            pb_root = arm_obj.pose.bones["Root"]
            pb_root.rotation_mode = "QUATERNION"
            pb_root.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb_root.location = Vector((0.0, 0.0, 0.0))
        for bname in all_bones:
            pb = arm_obj.pose.bones.get(bname)
            if pb:
                pb.keyframe_insert("rotation_quaternion", frame=frame_num)
                pb.keyframe_insert("location", frame=frame_num)

    # Do NOT push clips to overlapping NLA tracks (that leaked downed Root rotation across idle/walk!)
    ad.action = None
    _reset_pose(arm_obj)
    bpy.ops.object.mode_set(mode="OBJECT")


def _get_bone_forward_xy(arm_obj: bpy.types.Object, foot_name: str) -> Vector:
    b = arm_obj.data.bones.get(foot_name)
    if b:
        v = b.tail_local - b.head_local
        v.z = 0.0
        if v.length > 1e-4:
            return v.normalized()
    return Vector((0.0, -1.0, 0.0))


def _clear_action_tracks(arm_obj: bpy.types.Object) -> None:
    if arm_obj.animation_data:
        arm_obj.animation_data.use_nla = False
        arm_obj.animation_data.action = None
        while arm_obj.animation_data.nla_tracks:
            arm_obj.animation_data.nla_tracks.remove(arm_obj.animation_data.nla_tracks[0])


def retarget_quaternius_clips(arm_obj: bpy.types.Object, asset_id: str, meta: Dict[str, float]) -> None:
    """Import CC0 Quaternius Universal Animation Library and retarget onto arm_obj using parent-relative world deltas."""
    if not os.path.isfile(QUATERNIUS_GLTF_PATH):
        raise FileNotFoundError(f"Quaternius GLTF not found at {QUATERNIUS_GLTF_PATH}")

    existing_objs = set(bpy.data.objects)
    existing_actions = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=QUATERNIUS_GLTF_PATH)
    imported_objs = [o for o in bpy.data.objects if o not in existing_objs]
    src_arm = next((o for o in imported_objs if o.type == "ARMATURE"), None)
    if not src_arm:
        raise RuntimeError("Quaternius GLTF did not produce an Armature object")

    # Apply any object transform on src_arm or inspect bone axes cleanly
    bpy.context.view_layer.objects.active = src_arm
    bpy.ops.object.mode_set(mode="POSE")
    _reset_pose(src_arm)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Auto-align facing direction around Z so source Foot -> Toe matches target Foot -> Toe
    src_fwd = _get_bone_forward_xy(src_arm, "DEF-foot.L")
    tgt_fwd = _get_bone_forward_xy(arm_obj, "Foot_L")
    dot_xy = src_fwd.dot(tgt_fwd)
    M_align = Matrix.Rotation(math.pi, 3, "Z") if dot_xy < 0.0 else Matrix.Identity(3)

    # Target bone -> (Source bone, Source parent bone corresponding to Target parent)
    BONE_MAP: Dict[str, Tuple[str, Optional[str]]] = {
        "Hips": ("DEF-hips", None),
        "Spine": ("DEF-spine.001", "DEF-hips"),
        "Spine_Upper": ("DEF-spine.003", "DEF-spine.001"),
        "Neck": ("DEF-neck", "DEF-spine.003"),
        "Head": ("DEF-head", "DEF-neck"),
        "Shoulder_L": ("DEF-shoulder.L", "DEF-spine.003"),
        "UpperArm_L": ("DEF-upper_arm.L", "DEF-shoulder.L"),
        "Forearm_L": ("DEF-forearm.L", "DEF-upper_arm.L"),
        "Hand_L": ("DEF-hand.L", "DEF-forearm.L"),
        "Shoulder_R": ("DEF-shoulder.R", "DEF-spine.003"),
        "UpperArm_R": ("DEF-upper_arm.R", "DEF-shoulder.R"),
        "Forearm_R": ("DEF-forearm.R", "DEF-upper_arm.R"),
        "Hand_R": ("DEF-hand.R", "DEF-forearm.R"),
        "Thigh_L": ("DEF-thigh.L", "DEF-hips"),
        "Shin_L": ("DEF-shin.L", "DEF-thigh.L"),
        "Foot_L": ("DEF-foot.L", "DEF-shin.L"),
        "Toe_L": ("DEF-toe.L", "DEF-foot.L"),
        "Thigh_R": ("DEF-thigh.R", "DEF-hips"),
        "Shin_R": ("DEF-shin.R", "DEF-thigh.R"),
        "Foot_R": ("DEF-foot.R", "DEF-shin.R"),
        "Toe_R": ("DEF-toe.R", "DEF-foot.R"),
    }

    # Capture relaxed standing Idle_Loop frame 1 as the neutral reference (avoids T-pose -> A-pose inward arm collapse!)
    idle_ref_act = bpy.data.actions.get("Idle_Loop")
    if not idle_ref_act or idle_ref_act in existing_actions:
        raise RuntimeError("Missing Quaternius reference action 'Idle_Loop'")
    ad_src = src_arm.animation_data or src_arm.animation_data_create()
    ad_src.use_nla = False
    ad_src.action = idle_ref_act
    bpy.context.scene.frame_set(int(round(idle_ref_act.frame_range[0])))
    bpy.context.view_layer.update()

    R_src_ref: Dict[str, Matrix] = {}
    for _, (sb, sp) in BONE_MAP.items():
        if sb in src_arm.pose.bones:
            R_src_ref[sb] = M_align @ src_arm.pose.bones[sb].matrix.to_3x3()
        if sp and sp in src_arm.pose.bones and sp not in R_src_ref:
            R_src_ref[sp] = M_align @ src_arm.pose.bones[sp].matrix.to_3x3()

    src_hips_ref_pb = src_arm.pose.bones.get("DEF-hips")
    src_hips_ref_head = src_hips_ref_pb.matrix.translation.copy() if src_hips_ref_pb else src_arm.data.bones["DEF-hips"].head_local.copy()

    R_tgt_rest: Dict[str, Matrix] = {}
    for tb in BONE_MAP.keys():
        if tb in arm_obj.data.bones:
            R_tgt_rest[tb] = arm_obj.data.bones[tb].matrix_local.to_3x3()

    pelvis_scale = clamp(meta.get("pelvis_z", 0.90) / max(0.30, src_hips_ref_head.z), 0.55, 1.35)

    CLIP_SPECS: List[Tuple[str, str, float, float]] = [
        # (target_suffix, src_action_name, base_weight, arm_weight)
        ("idle", "Idle_Loop", 0.90, 0.45),
        ("idle_combat", "Sword_Idle", 0.92, 0.50),
        ("idle_glance", "Idle_Talking_Loop", 0.55, 0.35),
        ("walk", "Walk_Loop", 1.0, 0.50),
        ("run", "Jog_Fwd_Loop", 1.0, 0.55),
        ("attack_melee", "Sword_Attack", 1.0, 0.78),
        ("cast_spell", "Spell_Simple_Shoot", 1.0, 0.78),
        ("interact", "Interact", 1.0, 0.72),
        ("hit_flinch", "Hit_Chest", 0.85, 0.70),
    ]

    arm_bones = {
        "Shoulder_L", "UpperArm_L", "Forearm_L", "Hand_L",
        "Shoulder_R", "UpperArm_R", "Forearm_R", "Hand_R",
    }

    ad_tgt = arm_obj.animation_data or arm_obj.animation_data_create()
    ad_tgt.use_nla = False
    bpy.context.scene.render.fps = 30

    retargeted_actions: List[Tuple[str, bpy.types.Action]] = []

    def compute_parent_rel_world(sb: str, sp: str) -> Optional[Matrix]:
        src_pb = src_arm.pose.bones.get(sb)
        src_parent_pb = src_arm.pose.bones.get(sp)
        if not src_pb or not src_parent_pb or sb not in R_src_ref or sp not in R_src_ref:
            return None
        R_p_ref = R_src_ref[sp]
        R_p_pose = M_align @ src_parent_pb.matrix.to_3x3()
        D_ref = R_p_ref.transposed() @ R_src_ref[sb]
        D_pose = R_p_pose.transposed() @ (M_align @ src_pb.matrix.to_3x3())
        return R_p_ref @ (D_pose @ D_ref.transposed()) @ R_p_ref.transposed()

    for suffix, src_act_name, base_w, arm_w in CLIP_SPECS:
        src_act = bpy.data.actions.get(src_act_name)
        if not src_act or src_act in existing_actions:
            raise RuntimeError(f"Missing Quaternius action '{src_act_name}'")

        f_start = int(round(src_act.frame_range[0]))
        f_end = int(round(src_act.frame_range[1]))
        if f_end <= f_start:
            f_end = f_start + 30

        ad_src.use_nla = False
        ad_src.action = src_act

        sampled_rots: List[Tuple[int, Dict[str, Quaternion]]] = []
        raw_hips_disps: List[Vector] = []
        prev_quats_by_bone: Dict[str, Quaternion] = {}

        for f in range(f_start, f_end + 1):
            bpy.context.scene.frame_set(f)
            bpy.context.view_layer.update()

            frame_quats: Dict[str, Quaternion] = {}
            # Compute smooth combined upper-torso bend (DEF-hips -> DEF-spine.003) and split 45%/55% across Spine & Spine_Upper
            R_torso_world = compute_parent_rel_world("DEF-spine.003", "DEF-hips")

            for tb, (sb, sp) in BONE_MAP.items():
                src_pb = src_arm.pose.bones.get(sb)
                if not src_pb or tb not in R_tgt_rest or sb not in R_src_ref:
                    continue

                if tb in ("Spine", "Spine_Upper") and R_torso_world is not None:
                    R_joint_world = R_torso_world
                elif sp is None:
                    R_joint_world = (M_align @ src_pb.matrix.to_3x3()) @ R_src_ref[sb].transposed()
                else:
                    R_rw = compute_parent_rel_world(sb, sp)
                    if R_rw is None:
                        continue
                    R_joint_world = R_rw

                Q_tgt_local = (R_tgt_rest[tb].transposed() @ R_joint_world @ R_tgt_rest[tb]).to_quaternion()
                if Q_tgt_local.w < 0.0:
                    Q_tgt_local.negate()

                if tb == "Spine":
                    w = clamp(base_w * 0.45, 0.0, 1.0)
                elif tb == "Spine_Upper":
                    w = clamp(base_w * 0.55, 0.0, 1.0)
                elif tb in arm_bones:
                    w = clamp(arm_w, 0.0, 1.0)
                else:
                    w = clamp(base_w, 0.0, 1.0)

                Q_final = Quaternion((1.0, 0.0, 0.0, 0.0)).slerp(Q_tgt_local, w)
                prev_q = prev_quats_by_bone.get(tb)
                if prev_q is not None and prev_q.dot(Q_final) < 0.0:
                    Q_final.negate()
                prev_quats_by_bone[tb] = Q_final.copy()
                frame_quats[tb] = Q_final

            sampled_rots.append((f - f_start + 1, frame_quats))
            src_hips_pb = src_arm.pose.bones.get("DEF-hips")
            if src_hips_pb:
                disp_world = M_align @ (src_hips_pb.matrix.translation - src_hips_ref_head)
                raw_hips_disps.append(disp_world)
            else:
                raw_hips_disps.append(Vector((0.0, 0.0, 0.0)))

        # Center Hips displacement around zero XY and strip forward/back Y drift so walk stays strictly in-place
        mean_x = sum(v.x for v in raw_hips_disps) / max(1, len(raw_hips_disps))
        mean_y = sum(v.y for v in raw_hips_disps) / max(1, len(raw_hips_disps))
        hips_R_inv = R_tgt_rest["Hips"].transposed()

        tgt_act = bpy.data.actions.new(f"{asset_id}_{suffix}")
        tgt_act.use_fake_user = True
        ad_tgt.action = tgt_act

        bpy.context.view_layer.objects.active = arm_obj
        bpy.ops.object.mode_set(mode="POSE")
        for idx, (frame_out, frame_quats) in enumerate(sampled_rots):
            _reset_pose(arm_obj)
            for tb, q in frame_quats.items():
                pb = arm_obj.pose.bones.get(tb)
                if pb:
                    pb.rotation_mode = "QUATERNION"
                    pb.rotation_quaternion = q
                    pb.keyframe_insert("rotation_quaternion", frame=frame_out)
                    pb.keyframe_insert("location", frame=frame_out)

            # In-place Hips pelvic sway & vertical stride bob
            raw_d = raw_hips_disps[idx]
            world_d = Vector((
                (raw_d.x - mean_x) * 0.85 * pelvis_scale,
                0.0,
                raw_d.z * 0.95 * pelvis_scale,
            ))
            pb_hips = arm_obj.pose.bones.get("Hips")
            if pb_hips:
                pb_hips.location = hips_R_inv @ world_d
                pb_hips.keyframe_insert("location", frame=frame_out)

            # Keep Root strictly upright & zeroed on every non-downed frame
            pb_root = arm_obj.pose.bones.get("Root")
            if pb_root:
                pb_root.rotation_mode = "QUATERNION"
                pb_root.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
                pb_root.location = Vector((0.0, 0.0, 0.0))
                pb_root.keyframe_insert("rotation_quaternion", frame=frame_out)
                pb_root.keyframe_insert("location", frame=frame_out)

        bpy.ops.object.mode_set(mode="OBJECT")
        retargeted_actions.append((suffix, tgt_act))

    # Remove imported Quaternius objects and source actions cleanly before procedural extras & export
    ad_src.action = None
    _clear_action_tracks(arm_obj)
    for o in imported_objs:
        if o and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    for act in list(bpy.data.actions):
        if act not in existing_actions and not any(act == a for _, a in retargeted_actions):
            bpy.data.actions.remove(act, do_unlink=True)

    # Sanity check retargeted upright posture, un-collapsed idle arms, & walk stride angle
    h = max(0.25, meta.get("height", 1.8))
    max_idle_arm_deg = 0.0
    for suffix, act in retargeted_actions:
        if suffix not in ("idle", "idle_combat", "walk", "run"):
            continue
        ad_tgt.action = act
        f0 = int(round(act.frame_range[0]))
        f1 = int(round(act.frame_range[1]))
        step = max(1, (f1 - f0) // 8)
        min_head_dz = 999.0
        thigh_xs: List[float] = []
        for f in range(f0, f1 + 1, step):
            bpy.context.scene.frame_set(f)
            bpy.context.view_layer.update()
            pb_root = arm_obj.pose.bones.get("Root")
            pb_head = arm_obj.pose.bones.get("Head")
            pb_thigh = arm_obj.pose.bones.get("Thigh_L")
            if pb_root and pb_head:
                min_head_dz = min(min_head_dz, pb_head.tail.z - pb_root.head.z)
            if pb_thigh:
                thigh_xs.append(math.degrees(pb_thigh.rotation_quaternion.to_euler().x))
            if suffix == "idle":
                for arm_bn in ("UpperArm_L", "UpperArm_R"):
                    pb_arm = arm_obj.pose.bones.get(arm_bn)
                    if pb_arm:
                        max_idle_arm_deg = max(max_idle_arm_deg, math.degrees(pb_arm.rotation_quaternion.angle))
        stride_deg = (max(thigh_xs) - min(thigh_xs)) if thigh_xs else 0.0
        if min_head_dz <= 0.65 * h:
            raise RuntimeError(f"Upright check failed on {asset_id}_{suffix}: min_head_dz={min_head_dz:.3f}m vs H={h:.3f}m")
        if suffix == "idle" and max_idle_arm_deg > 18.0:
            raise RuntimeError(f"Idle arm collapse detected on {asset_id}_idle: max_idle_arm={max_idle_arm_deg:.1f}deg > 18deg")
        if suffix == "walk":
            if stride_deg < 18.0:
                raise RuntimeError(f"Walk stride too small on {asset_id}_walk: {stride_deg:.1f} deg")
            print(f"[Retarget OK] {asset_id}: head_dz={min_head_dz:.2f}m/{h:.2f}m idle_arm={max_idle_arm_deg:.1f}deg walk_stride={stride_deg:.1f}deg rigid_verts={int(meta.get('rigid_equip_verts', 0))}")

    ad_tgt.action = None
    bpy.context.scene.frame_set(1)


def bake_humanoid_clips(arm_obj: bpy.types.Object, asset_id: str, meta: Optional[Dict[str, float]] = None) -> None:
    retarget_quaternius_clips(arm_obj, asset_id, meta or {"pelvis_z": 0.90, "height": 1.80})

    # Procedural companion clips still needed by UE5 AnimInstance (idle_shift, shoot_bow, downed)
    idle_rest = {
        "Hips": ((0.0, 0.0, 0.0), (0.0, 0.0, 0.0)),
        "Spine": ((1.2, 0.0, 0.0), None),
        "Spine_Upper": ((1.5, 0.0, 0.0), None),
        "Head": ((-1.0, 0.0, 0.8), None),
        "Shoulder_L": ((0.0, 0.0, -1.5), None),
        "Shoulder_R": ((0.0, 0.0, 1.5), None),
        "UpperArm_L": ((-5.0, 0.0, 3.0), None),
        "Forearm_L": ((-10.0, 0.0, 0.0), None),
        "UpperArm_R": ((-6.0, 0.0, -3.0), None),
        "Forearm_R": ((-12.0, 0.0, 0.0), None),
    }

    author_nla_clip(
        arm_obj,
        f"{asset_id}_idle_shift",
        [
            (1, idle_rest),
            (36, {**idle_rest, "Hips": ((1.2, 2.2, 1.8), (0.015, 0.0, -0.01)), "Spine": ((2.2, -1.4, -1.8), None), "Thigh_L": ((-5.0, 0.0, 0.0), None), "Shin_L": ((8.0, 0.0, 0.0), None)}),
            (84, {**idle_rest, "Hips": ((1.0, 1.8, 1.4), (0.012, 0.0, -0.008)), "Spine": ((2.0, -1.0, -1.2), None), "Thigh_L": ((-4.0, 0.0, 0.0), None), "Shin_L": ((6.0, 0.0, 0.0), None)}),
            (120, idle_rest),
        ],
    )

    author_nla_clip(
        arm_obj,
        f"{asset_id}_shoot_bow",
        [
            (1, idle_rest),
            (11, {"Hips": ((4.0, 0.0, 34.0), (0.0, 0.0, -0.02)), "Spine": ((6.0, 0.0, 18.0), None), "Head": ((0.0, 0.0, -44.0), None), "UpperArm_L": ((-84.0, 0.0, 10.0), None), "Forearm_L": ((-8.0, 0.0, 0.0), None), "UpperArm_R": ((-82.0, 0.0, -32.0), None), "Forearm_R": ((-82.0, 0.0, 0.0), None)}),
            (18, {"Hips": ((4.0, 0.0, 34.0), (0.0, 0.0, -0.02)), "Spine": ((4.0, 0.0, 18.0), None), "Head": ((0.0, 0.0, -44.0), None), "UpperArm_L": ((-86.0, 0.0, 10.0), None), "Forearm_L": ((-6.0, 0.0, 0.0), None), "UpperArm_R": ((-70.0, 0.0, -38.0), None), "Forearm_R": ((-50.0, 0.0, 0.0), None)}),
            (32, idle_rest),
        ],
    )

    author_nla_clip(
        arm_obj,
        f"{asset_id}_downed",
        [
            (1, idle_rest),
            (11, {"Hips": ((18.0, 0.0, 0.0), (0.0, 0.0, -0.22)), "Spine": ((26.0, 0.0, 0.0), None), "Thigh_L": ((-58.0, 0.0, 0.0), None), "Shin_L": ((105.0, 0.0, 0.0), None), "Thigh_R": ((-50.0, 0.0, 0.0), None), "Shin_R": ((95.0, 0.0, 0.0), None)}),
            (24, {"Root": ((84.0, 0.0, 0.0), (0.0, 0.0, 0.06)), "Hips": ((10.0, 0.0, 0.0), None), "Spine": ((18.0, 0.0, 8.0), None), "Head": ((-18.0, 0.0, 18.0), None), "UpperArm_R": ((-18.0, 0.0, -45.0), None), "UpperArm_L": ((-18.0, 0.0, 42.0), None)}),
            (30, {"Root": ((84.0, 0.0, 0.0), (0.0, 0.0, 0.06)), "Hips": ((10.0, 0.0, 0.0), None), "Spine": ((18.0, 0.0, 8.0), None), "Head": ((-18.0, 0.0, 18.0), None), "UpperArm_R": ((-18.0, 0.0, -45.0), None), "UpperArm_L": ((-18.0, 0.0, 42.0), None)}),
        ],
    )


def bake_dragon_clips(arm_obj: bpy.types.Object, asset_id: str) -> None:
    rest = {
        "Chest": ((2.0, 0.0, 0.0), None),
        "Neck_01": ((-4.0, 0.0, 0.0), None),
        "Neck_02": ((6.0, 0.0, 0.0), None),
        "Head": ((-4.0, 0.0, 0.0), None),
        "Jaw": ((4.0, 0.0, 0.0), None),
        "Wing_L_01": ((0.0, -8.0, 0.0), None),
        "Wing_L_02": ((0.0, -10.0, 0.0), None),
        "Wing_R_01": ((0.0, 8.0, 0.0), None),
        "Wing_R_02": ((0.0, 10.0, 0.0), None),
        "Tail_01": ((0.0, 0.0, -6.0), None),
        "Tail_02": ((0.0, 0.0, 10.0), None),
        "Tail_03": ((0.0, 0.0, -10.0), None),
    }
    inhale = {
        **rest,
        "Chest": ((-3.0, 0.0, 0.0), None),
        "Neck_01": ((-8.0, 0.0, 4.0), None),
        "Head": ((-7.0, 0.0, -5.0), None),
        "Jaw": ((8.0, 0.0, 0.0), None),
        "Wing_L_01": ((0.0, -18.0, 0.0), None),
        "Wing_L_02": ((0.0, -16.0, 0.0), None),
        "Wing_R_01": ((0.0, 18.0, 0.0), None),
        "Wing_R_02": ((0.0, 16.0, 0.0), None),
        "Tail_01": ((0.0, 0.0, 8.0), None),
        "Tail_02": ((0.0, 0.0, -12.0), None),
        "Tail_03": ((0.0, 0.0, 12.0), None),
    }
    author_nla_clip(arm_obj, f"{asset_id}_idle", [(1, rest), (48, inhale), (96, rest)])

    author_nla_clip(
        arm_obj,
        f"{asset_id}_walk",
        [
            (1, {**rest, "Hips": ((2.0, 2.5, 2.5), (0.0, 0.0, 0.01)), "Wing_L_01": ((0.0, -30.0, 0.0), None), "Wing_L_02": ((0.0, -22.0, 0.0), None), "Wing_R_01": ((0.0, 30.0, 0.0), None), "Wing_R_02": ((0.0, 22.0, 0.0), None), "Leg_FL": ((-22.0, 0.0, 0.0), None), "Leg_BR": ((-18.0, 0.0, 0.0), None), "Leg_FR": ((16.0, 0.0, 0.0), None), "Leg_BL": ((16.0, 0.0, 0.0), None), "Tail_01": ((0.0, 0.0, -8.0), None)}),
            (6, {**rest, "Hips": ((1.0, 0.0, 1.0), (0.0, 0.0, 0.08)), "Wing_L_01": ((0.0, -8.0, 0.0), None), "Wing_R_01": ((0.0, 8.0, 0.0), None), "Leg_FL": ((-8.0, 0.0, 0.0), None), "Leg_BR": ((-6.0, 0.0, 0.0), None), "Leg_FR": ((4.0, 0.0, 0.0), None), "Leg_BL": ((4.0, 0.0, 0.0), None), "Tail_01": ((0.0, 0.0, 0.0), None)}),
            (11, {**inhale, "Hips": ((0.0, -2.5, -2.5), (0.0, 0.0, 0.14)), "Wing_L_01": ((0.0, 22.0, 0.0), None), "Wing_L_02": ((0.0, 18.0, 0.0), None), "Wing_R_01": ((0.0, -22.0, 0.0), None), "Wing_R_02": ((0.0, -18.0, 0.0), None), "Leg_FL": ((10.0, 0.0, 0.0), None), "Leg_BR": ((10.0, 0.0, 0.0), None), "Leg_FR": ((-16.0, 0.0, 0.0), None), "Leg_BL": ((-14.0, 0.0, 0.0), None), "Tail_01": ((0.0, 0.0, 8.0), None)}),
            (17, {**inhale, "Hips": ((2.0, -2.0, -1.5), (0.0, 0.0, 0.02)), "Wing_L_01": ((0.0, 18.0, 0.0), None), "Wing_R_01": ((0.0, -18.0, 0.0), None), "Leg_FL": ((16.0, 0.0, 0.0), None), "Leg_BR": ((16.0, 0.0, 0.0), None), "Leg_FR": ((-22.0, 0.0, 0.0), None), "Leg_BL": ((-18.0, 0.0, 0.0), None), "Tail_01": ((0.0, 0.0, 6.0), None)}),
            (22, {**rest, "Hips": ((1.0, 0.0, 0.0), (0.0, 0.0, 0.09)), "Wing_L_01": ((0.0, -12.0, 0.0), None), "Wing_R_01": ((0.0, 12.0, 0.0), None), "Leg_FL": ((-4.0, 0.0, 0.0), None), "Leg_FR": ((-6.0, 0.0, 0.0), None), "Tail_01": ((0.0, 0.0, -2.0), None)}),
            (27, {**rest, "Hips": ((2.5, 2.0, 2.0), (0.0, 0.0, 0.13)), "Wing_L_01": ((0.0, -28.0, 0.0), None), "Wing_R_01": ((0.0, 28.0, 0.0), None), "Leg_FL": ((-18.0, 0.0, 0.0), None), "Leg_FR": ((14.0, 0.0, 0.0), None), "Tail_01": ((0.0, 0.0, -6.0), None)}),
            (32, {**rest, "Hips": ((2.0, 2.5, 2.5), (0.0, 0.0, 0.01)), "Wing_L_01": ((0.0, -30.0, 0.0), None), "Wing_L_02": ((0.0, -22.0, 0.0), None), "Wing_R_01": ((0.0, 30.0, 0.0), None), "Wing_R_02": ((0.0, 22.0, 0.0), None), "Leg_FL": ((-22.0, 0.0, 0.0), None), "Leg_BR": ((-18.0, 0.0, 0.0), None), "Leg_FR": ((16.0, 0.0, 0.0), None), "Leg_BL": ((16.0, 0.0, 0.0), None), "Tail_01": ((0.0, 0.0, -8.0), None)}),
        ],
    )

    author_nla_clip(
        arm_obj,
        f"{asset_id}_attack_melee",
        [
            (1, rest),
            (10, {**rest, "Chest": ((-18.0, 0.0, -10.0), None), "Neck_01": ((-20.0, 0.0, 0.0), None), "Jaw": ((30.0, 0.0, 0.0), None), "Wing_L_01": ((0.0, -32.0, 0.0), None), "Wing_R_01": ((0.0, 32.0, 0.0), None)}),
            (18, {**rest, "Chest": ((18.0, 0.0, 12.0), (0.0, -0.18, -0.05)), "Neck_01": ((22.0, 0.0, 0.0), None), "Neck_02": ((18.0, 0.0, 0.0), None), "Jaw": ((2.0, 0.0, 0.0), None), "Wing_L_01": ((0.0, 18.0, 0.0), None), "Wing_R_01": ((0.0, -18.0, 0.0), None)}),
            (34, rest),
        ],
    )

    author_nla_clip(
        arm_obj,
        f"{asset_id}_cast_spell",
        [
            (1, rest),
            (12, {**rest, "Chest": ((-20.0, 0.0, 0.0), None), "Neck_01": ((-24.0, 0.0, 0.0), None), "Head": ((-16.0, 0.0, 0.0), None), "Wing_L_01": ((0.0, -40.0, 0.0), None), "Wing_R_01": ((0.0, 40.0, 0.0), None), "Jaw": ((34.0, 0.0, 0.0), None)}),
            (22, {**rest, "Chest": ((12.0, 0.0, 0.0), None), "Neck_01": ((16.0, 0.0, 0.0), None), "Head": ((4.0, 0.0, 0.0), None), "Jaw": ((38.0, 0.0, 0.0), None)}),
            (38, rest),
        ],
    )

    author_nla_clip(
        arm_obj,
        f"{asset_id}_hit_flinch",
        [(1, rest), (7, {**rest, "Chest": ((-14.0, 0.0, 10.0), None), "Head": ((-18.0, 0.0, -14.0), None)}), (20, rest)],
    )

    author_nla_clip(
        arm_obj,
        f"{asset_id}_downed",
        [(1, rest), (20, {"Root": ((0.0, 24.0, 0.0), (0.0, 0.0, -0.25)), "Neck_01": ((28.0, 0.0, 20.0), None), "Wing_L_01": ((0.0, 35.0, 0.0), None), "Wing_R_01": ((0.0, -35.0, 0.0), None)}), (30, {"Root": ((0.0, 24.0, 0.0), (0.0, 0.0, -0.25)), "Neck_01": ((28.0, 0.0, 20.0), None), "Wing_L_01": ((0.0, 35.0, 0.0), None), "Wing_R_01": ((0.0, -35.0, 0.0), None)})],
    )


def bake_beast_clips(arm_obj: bpy.types.Object, asset_id: str) -> None:
    rest = {
        "Spine": ((3.0, 0.0, 0.0), None),
        "Chest": ((4.0, 0.0, 0.0), None),
        "Head": ((-4.0, 0.0, 0.0), None),
        "UpperArm_L": ((-8.0, 0.0, 8.0), None),
        "Forearm_L": ((-18.0, 0.0, 0.0), None),
        "UpperArm_R": ((-8.0, 0.0, -8.0), None),
        "Forearm_R": ((-18.0, 0.0, 0.0), None),
    }
    author_nla_clip(
        arm_obj,
        f"{asset_id}_idle",
        [(1, rest), (45, {**rest, "Chest": ((8.0, 0.0, 0.0), None), "Head": ((-8.0, 8.0, 10.0), None)}), (90, rest)],
    )
    author_nla_clip(
        arm_obj,
        f"{asset_id}_walk",
        [
            (1, {**rest, "Hips": ((4.0, 3.0, 4.0), (0.0, 0.0, -0.018)), "Chest": ((5.0, 0.0, -4.0), None), "Thigh_L": ((-26.0, 0.0, 0.0), None), "Shin_L": ((16.0, 0.0, 0.0), None), "Foot_L": ((10.0, 0.0, 0.0), None), "Thigh_R": ((22.0, 0.0, 0.0), None), "Shin_R": ((16.0, 0.0, 0.0), None), "Foot_R": ((-14.0, 0.0, 0.0), None), "UpperArm_R": ((-24.0, 0.0, -8.0), None), "Forearm_R": ((-24.0, 0.0, 0.0), None), "UpperArm_L": ((16.0, 0.0, 8.0), None), "Forearm_L": ((-14.0, 0.0, 0.0), None)}),
            (5, {**rest, "Hips": ((3.0, 4.0, 1.5), (0.0, 0.0, -0.028)), "Chest": ((4.0, 0.0, -2.0), None), "Thigh_L": ((-16.0, 0.0, 0.0), None), "Shin_L": ((22.0, 0.0, 0.0), None), "Foot_L": ((2.0, 0.0, 0.0), None), "Thigh_R": ((10.0, 0.0, 0.0), None), "Shin_R": ((30.0, 0.0, 0.0), None), "Foot_R": ((-12.0, 0.0, 0.0), None), "UpperArm_R": ((-12.0, 0.0, -8.0), None), "UpperArm_L": ((8.0, 0.0, 8.0), None)}),
            (9, {**rest, "Hips": ((2.5, 0.0, 0.0), (0.0, 0.0, 0.024)), "Chest": ((4.5, 0.0, 0.0), None), "Thigh_L": ((0.0, 0.0, 0.0), None), "Shin_L": ((6.0, 0.0, 0.0), None), "Foot_L": ((-2.0, 0.0, 0.0), None), "Thigh_R": ((-12.0, 0.0, 0.0), None), "Shin_R": ((42.0, 0.0, 0.0), None), "Foot_R": ((-8.0, 0.0, 0.0), None), "UpperArm_R": ((0.0, 0.0, -8.0), None), "UpperArm_L": ((0.0, 0.0, 8.0), None)}),
            (13, {**rest, "Hips": ((3.0, -1.8, -2.0), (0.0, 0.0, 0.008)), "Chest": ((4.0, 0.0, 2.5), None), "Thigh_L": ((12.0, 0.0, 0.0), None), "Shin_L": ((10.0, 0.0, 0.0), None), "Foot_L": ((-8.0, 0.0, 0.0), None), "Thigh_R": ((-22.0, 0.0, 0.0), None), "Shin_R": ((26.0, 0.0, 0.0), None), "Foot_R": ((6.0, 0.0, 0.0), None), "UpperArm_R": ((10.0, 0.0, -8.0), None), "UpperArm_L": ((-14.0, 0.0, 8.0), None)}),
            (17, {**rest, "Hips": ((4.0, -3.0, -4.0), (0.0, 0.0, -0.018)), "Chest": ((5.0, 0.0, 4.0), None), "Thigh_L": ((22.0, 0.0, 0.0), None), "Shin_L": ((16.0, 0.0, 0.0), None), "Foot_L": ((-14.0, 0.0, 0.0), None), "Thigh_R": ((-26.0, 0.0, 0.0), None), "Shin_R": ((16.0, 0.0, 0.0), None), "Foot_R": ((10.0, 0.0, 0.0), None), "UpperArm_R": ((16.0, 0.0, -8.0), None), "Forearm_R": ((-14.0, 0.0, 0.0), None), "UpperArm_L": ((-24.0, 0.0, 8.0), None), "Forearm_L": ((-24.0, 0.0, 0.0), None)}),
            (21, {**rest, "Hips": ((3.0, -4.0, -1.5), (0.0, 0.0, -0.028)), "Chest": ((4.0, 0.0, 2.0), None), "Thigh_L": ((10.0, 0.0, 0.0), None), "Shin_L": ((30.0, 0.0, 0.0), None), "Foot_L": ((-12.0, 0.0, 0.0), None), "Thigh_R": ((-16.0, 0.0, 0.0), None), "Shin_R": ((22.0, 0.0, 0.0), None), "Foot_R": ((2.0, 0.0, 0.0), None), "UpperArm_R": ((8.0, 0.0, -8.0), None), "UpperArm_L": ((-12.0, 0.0, 8.0), None)}),
            (25, {**rest, "Hips": ((2.5, 0.0, 0.0), (0.0, 0.0, 0.024)), "Chest": ((4.5, 0.0, 0.0), None), "Thigh_L": ((-12.0, 0.0, 0.0), None), "Shin_L": ((42.0, 0.0, 0.0), None), "Foot_L": ((-8.0, 0.0, 0.0), None), "Thigh_R": ((0.0, 0.0, 0.0), None), "Shin_R": ((6.0, 0.0, 0.0), None), "Foot_R": ((-2.0, 0.0, 0.0), None), "UpperArm_R": ((0.0, 0.0, -8.0), None), "UpperArm_L": ((0.0, 0.0, 8.0), None)}),
            (29, {**rest, "Hips": ((3.0, 1.8, 2.0), (0.0, 0.0, 0.008)), "Chest": ((4.0, 0.0, -2.5), None), "Thigh_L": ((-22.0, 0.0, 0.0), None), "Shin_L": ((26.0, 0.0, 0.0), None), "Foot_L": ((6.0, 0.0, 0.0), None), "Thigh_R": ((12.0, 0.0, 0.0), None), "Shin_R": ((10.0, 0.0, 0.0), None), "Foot_R": ((-8.0, 0.0, 0.0), None), "UpperArm_R": ((-14.0, 0.0, -8.0), None), "UpperArm_L": ((10.0, 0.0, 8.0), None)}),
            (33, {**rest, "Hips": ((4.0, 3.0, 4.0), (0.0, 0.0, -0.018)), "Chest": ((5.0, 0.0, -4.0), None), "Thigh_L": ((-26.0, 0.0, 0.0), None), "Shin_L": ((16.0, 0.0, 0.0), None), "Foot_L": ((10.0, 0.0, 0.0), None), "Thigh_R": ((22.0, 0.0, 0.0), None), "Shin_R": ((16.0, 0.0, 0.0), None), "Foot_R": ((-14.0, 0.0, 0.0), None), "UpperArm_R": ((-24.0, 0.0, -8.0), None), "Forearm_R": ((-24.0, 0.0, 0.0), None), "UpperArm_L": ((16.0, 0.0, 8.0), None), "Forearm_L": ((-14.0, 0.0, 0.0), None)}),
        ],
    )
    author_nla_clip(
        arm_obj,
        f"{asset_id}_attack_melee",
        [
            (1, rest),
            (10, {**rest, "Chest": ((-18.0, 0.0, 0.0), None), "Jaw": ((26.0, 0.0, 0.0), None), "UpperArm_L": ((-85.0, 0.0, 32.0), None), "UpperArm_R": ((-85.0, 0.0, -32.0), None)}),
            (18, {**rest, "Hips": ((14.0, 0.0, 0.0), (0.0, -0.14, -0.04)), "Chest": ((24.0, 0.0, 0.0), None), "Jaw": ((4.0, 0.0, 0.0), None), "UpperArm_L": ((-24.0, 20.0, -24.0), None), "UpperArm_R": ((-24.0, -20.0, 24.0), None)}),
            (34, rest),
        ],
    )
    author_nla_clip(
        arm_obj,
        f"{asset_id}_cast_spell",
        [(1, rest), (12, {**rest, "Chest": ((-22.0, 0.0, 0.0), None), "Head": ((-18.0, 0.0, 0.0), None), "Jaw": ((34.0, 0.0, 0.0), None), "UpperArm_L": ((-92.0, 0.0, 38.0), None), "UpperArm_R": ((-92.0, 0.0, -38.0), None)}), (34, rest)],
    )
    author_nla_clip(arm_obj, f"{asset_id}_hit_flinch", [(1, rest), (7, {**rest, "Chest": ((-18.0, 0.0, 12.0), None), "Head": ((-16.0, 0.0, -14.0), None)}), (20, rest)])
    author_nla_clip(arm_obj, f"{asset_id}_downed", [(1, rest), (20, {"Root": ((82.0, 0.0, 0.0), (0.0, 0.0, 0.08))}), (28, {"Root": ((82.0, 0.0, 0.0), (0.0, 0.0, 0.08))})])


def bake_aberration_clips(arm_obj: bpy.types.Object, asset_id: str) -> None:
    def stalk_pose(phase: float, focus: float = 0.0) -> Dict[str, Tuple[Optional[Vec3], Optional[Vec3]]]:
        p: Dict[str, Tuple[Optional[Vec3], Optional[Vec3]]] = {
            "Body_Core": ((math.sin(phase) * 3.0, math.cos(phase) * 2.5, math.sin(phase * 0.7) * 5.0), (0.0, 0.0, math.sin(phase) * 0.06)),
            "Eye_Center": ((focus * 4.0, 0.0, math.sin(phase * 1.2) * 8.0), None),
            "Jaw_Lower": ((8.0 + math.sin(phase * 2.0) * 5.0 + focus * 18.0, 0.0, 0.0), None),
        }
        for i in range(8):
            ang = phase + i * 0.9
            p[f"EyeStalk_{i+1:02d}"] = ((math.sin(ang) * 18.0 - focus * 24.0, math.cos(ang * 1.3) * 16.0, 0.0), None)
            p[f"EyeStalk_{i+1:02d}_Tip"] = ((math.cos(ang * 1.5) * 22.0, math.sin(ang * 1.1) * 18.0, 0.0), None)
        return p

    author_nla_clip(
        arm_obj,
        f"{asset_id}_idle",
        [(1, stalk_pose(0.0)), (30, stalk_pose(math.pi * 0.66)), (60, stalk_pose(math.pi * 1.33)), (90, stalk_pose(math.tau))],
    )
    author_nla_clip(
        arm_obj,
        f"{asset_id}_walk",
        [
            (1, {**stalk_pose(0.0), "Body_Core": ((10.0, 0.0, 0.0), (0.0, 0.0, 0.06))}),
            (6, {**stalk_pose(math.pi * 0.35), "Body_Core": ((12.0, -3.0, 0.0), (0.0, 0.0, 0.11))}),
            (11, {**stalk_pose(math.pi * 0.70), "Body_Core": ((11.0, 0.0, 0.0), (0.0, 0.0, 0.14))}),
            (16, {**stalk_pose(math.pi * 1.05), "Body_Core": ((9.0, 3.0, 0.0), (0.0, 0.0, 0.10))}),
            (22, {**stalk_pose(math.pi * 1.40), "Body_Core": ((11.0, 0.0, 0.0), (0.0, 0.0, 0.06))}),
            (27, {**stalk_pose(math.pi * 1.75), "Body_Core": ((12.0, -2.0, 0.0), (0.0, 0.0, 0.11))}),
            (32, {**stalk_pose(math.tau), "Body_Core": ((10.0, 0.0, 0.0), (0.0, 0.0, 0.06))}),
        ],
    )
    author_nla_clip(
        arm_obj,
        f"{asset_id}_attack_melee",
        [(1, stalk_pose(0.0)), (12, {**stalk_pose(1.0, 1.0), "Body_Core": ((18.0, 0.0, 0.0), (0.0, -0.16, 0.0))}), (28, stalk_pose(0.0))],
    )
    author_nla_clip(
        arm_obj,
        f"{asset_id}_cast_spell",
        [(1, stalk_pose(0.0)), (14, stalk_pose(0.5, 1.2)), (26, stalk_pose(1.0, 1.2)), (36, stalk_pose(0.0))],
    )
    author_nla_clip(
        arm_obj,
        f"{asset_id}_hit_flinch",
        [(1, stalk_pose(0.0)), (7, {**stalk_pose(2.0), "Body_Core": ((-18.0, 0.0, 12.0), (0.0, 0.08, 0.0))}), (20, stalk_pose(0.0))],
    )
    author_nla_clip(
        arm_obj,
        f"{asset_id}_downed",
        [(1, stalk_pose(0.0)), (20, {"Root": ((0.0, 0.0, 0.0), (0.0, 0.0, -0.25)), "Body_Core": ((24.0, 0.0, 0.0), None)}), (28, {"Root": ((0.0, 0.0, 0.0), (0.0, 0.0, -0.25)), "Body_Core": ((24.0, 0.0, 0.0), None)})],
    )


RIG_BUILDERS: Dict[str, Tuple[Callable[[List[Vector], float], Tuple[List[BoneDef], Dict[str, float]]], Callable[[bpy.types.Object, str], None]]] = {
    "humanoid": (build_humanoid_bones, bake_humanoid_clips),
    "winged_dragon": (build_winged_dragon_bones, bake_dragon_clips),
    "beast_biped": (build_beast_biped_bones, bake_beast_clips),
    "floating_aberration": (build_aberration_bones, bake_aberration_clips),
}


def rig_and_animate_fbx(category: str, asset_id: str, fbx_path: str) -> None:
    archetype = ASSET_ARCHETYPES.get(asset_id, "humanoid")
    os.makedirs(BACKUP_ROOT, exist_ok=True)
    backup_path = os.path.join(BACKUP_ROOT, f"{category}_{asset_id}_SK_{asset_id}.fbx")
    if not os.path.exists(backup_path):
        shutil.copy2(fbx_path, backup_path)

    reset_scene()
    bpy.ops.import_scene.fbx(filepath=backup_path)
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError(f"No mesh objects in {backup_path}")

    # Join split submeshes if an asset imported multiple mesh parts, preserving all materials & UVs
    if len(mesh_objs) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for mobj in mesh_objs:
            mobj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_objs[0]
        bpy.ops.object.join()
        mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]

    main_mesh = mesh_objs[0]
    main_mesh.name = f"SK_{asset_id}_Mesh"

    # UV-preserving seam weld + smooth normals so UV chart boundaries never crack or crease during skinning
    bm = bmesh.new()
    bm.from_mesh(main_mesh.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    for f in bm.faces:
        f.smooth = True
    bm.normal_update()
    bm.to_mesh(main_mesh.data)
    bm.free()
    main_mesh.data.update()
    try:
        bpy.context.view_layer.objects.active = main_mesh
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    except Exception:
        pass

    pts, height = bake_transforms_and_center(mesh_objs, archetype)
    bone_builder, anim_baker = RIG_BUILDERS[archetype]
    bone_defs, meta = bone_builder(pts, height)
    arm_obj = create_armature_object(f"Arm_{asset_id}", bone_defs)

    assign_anatomical_skin_weights(main_mesh, arm_obj, bone_defs, archetype, meta)
    if archetype == "humanoid":
        bake_humanoid_clips(arm_obj, asset_id, meta)
    else:
        anim_baker(arm_obj, asset_id)

    if arm_obj.animation_data:
        arm_obj.animation_data.use_nla = False
        arm_obj.animation_data.action = None
        while arm_obj.animation_data.nla_tracks:
            arm_obj.animation_data.nla_tracks.remove(arm_obj.animation_data.nla_tracks[0])
    _reset_pose(arm_obj)

    bpy.context.scene.render.fps = 30
    bpy.ops.export_scene.fbx(
        filepath=fbx_path,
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
        bake_anim=True,
        bake_anim_use_all_actions=True,
        bake_anim_use_nla_strips=False,
        bake_anim_force_startend_keying=False,
        bake_anim_simplify_factor=0.0,
        path_mode="COPY",
        embed_textures=True,
    )
    print(f"[AutoRig OK] {category}/{asset_id}: archetype={archetype}, bones={len(bone_defs)}, actions={len(bpy.data.actions)}, H={height:.2f}m")


def main() -> None:
    only_set = set()
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1 :]
        if "--only" in extra:
            idx = extra.index("--only")
            only_set = set(extra[idx + 1 :])

    count = 0
    for category in ("characters", "creatures"):
        cat_dir = os.path.join(ASSETS_ROOT, category)
        if not os.path.isdir(cat_dir):
            continue
        for asset_id in sorted(os.listdir(cat_dir)):
            if only_set and asset_id not in only_set:
                continue
            ad = os.path.join(cat_dir, asset_id)
            fbx_path = os.path.join(ad, f"SK_{asset_id}.fbx")
            if os.path.isfile(fbx_path):
                rig_and_animate_fbx(category, asset_id, fbx_path)
                count += 1
    print(f"[AutoRig Complete] Rigged and animated {count} custom UE5 SK_*.fbx assets.")


if __name__ == "__main__":
    main()
