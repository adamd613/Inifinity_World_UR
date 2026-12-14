"""
Blender 5.3 builder for Infinity World's 26 BG3-caliber sculpted, armature-rigged creature families
(20 overhauled classics + 6 dedicated new species). Each exports Draco-compressed geometry +
6 keyframed skeletal NLA animation clips (idle, walk, attack_melee, cast_spell, hit_flinch, downed).
"""

from __future__ import annotations

import math
import os
from typing import Dict, List, Sequence, Tuple

import bpy  # type: ignore

from .mesh_utils import (
    MaterialBank,
    RigPart,
    assemble_skinned_mesh,
    author_nla_clip,
    create_armature,
    export_glb,
    make_anatomical_loft,
    make_beveled_box,
    make_hair_ribbon_strand,
    make_icosphere,
    make_lathe,
    make_open_cowl,
    make_pleated_skirt,
    make_sculpted_monster_head,
    make_semantic_materials,
    make_tube,
    make_wing,
    reset_scene,
    Vec3,
)


def _add_fangs(
    parts: List[RigPart],
    center: Vec3,
    bone_a: str,
    mat: bpy.types.Material,
    count: int = 4,
    spread_x: float = 0.08,
    fang_len: float = 0.032,
    pointing_down: bool = True,
) -> None:
    sign = -1.0 if pointing_down else 1.0
    for i in range(count):
        t = (i / max(1, count - 1)) - 0.5
        fx = center[0] + t * spread_x
        fy = center[1] - (0.5 - abs(t)) * 0.015
        parts.append(
            make_tube(
                [(fx, fy, center[2]), (fx, fy - 0.004, center[2] + sign * fang_len)],
                [0.0085, 0.002],
                5,
                mat,
                bone_names=[bone_a],
            )
        )


def _add_claws(
    parts: List[RigPart],
    origin: Vec3,
    bone_a: str,
    mat: bpy.types.Material,
    paw_mat: bpy.types.Material,
    scale: float = 1.0,
) -> None:
    parts.append(
        make_icosphere(
            origin,
            (0.068 * scale, 0.082 * scale, 0.042 * scale),
            paw_mat,
            bone_a,
            subdivs=1,
        )
    )
    for dx in (-0.035, 0.0, 0.035):
        cx = origin[0] + dx * scale
        cy = origin[1] - 0.05 * scale
        cz = origin[2] - 0.01 * scale
        parts.append(
            make_tube(
                [(cx, cy, cz), (cx, cy - 0.065 * scale, cz - 0.015 * scale)],
                [0.014 * scale, 0.003 * scale],
                5,
                mat,
                bone_names=[bone_a],
            )
        )


def _add_dorsal_spines(
    parts: List[RigPart],
    points: Sequence[Vec3],
    bone_a: str,
    mat: bpy.types.Material,
    spine_h: float = 0.08,
    back_tilt: float = 0.04,
) -> None:
    for p in points:
        parts.append(
            make_tube(
                [p, (p[0], p[1] + back_tilt, p[2] + spine_h)],
                [0.022, 0.004],
                5,
                mat,
                bone_names=[bone_a],
            )
        )


def _standard_biped_monster_anims(arm_obj: bpy.types.Object, leg_bones: bool = True) -> None:
    idle_pose = {"Spine": ((3.0, 0, 0), (0, 0, 0)), "Arm_R": ((-12, 0, -10), None), "Arm_L": ((-12, 0, 10), None)}
    idle_mid = {"Spine": ((5.2, 0, 0.8), (0, 0, -0.005)), "Head": ((-2.5, 0, 2.0), None), "Arm_R": ((-15, 0, -12), None), "Arm_L": ((-14, 0, 12), None)}
    author_nla_clip(arm_obj, "idle", [(1, idle_pose), (52, idle_mid), (108, idle_pose)])

    w1 = {"Spine": ((10, 0, -4), (0, 0, 0.02)), "Arm_R": ((-28, 0, -10), None), "Arm_L": ((16, 0, 10), None)}
    w2 = {"Spine": ((10, 0, 4), (0, 0, 0.02)), "Arm_R": ((16, 0, -10), None), "Arm_L": ((-28, 0, 10), None)}
    if leg_bones:
        w1.update({"Leg_L": ((-26, 0, 0), None), "Leg_R": ((22, 0, 0), None)})
        w2.update({"Leg_L": ((22, 0, 0), None), "Leg_R": ((-26, 0, 0), None)})
    author_nla_clip(arm_obj, "walk", [(1, w1), (7, {"Spine": ((8, 0, 0), (0, 0, 0.04))}), (13, w2), (19, {"Spine": ((8, 0, 0), (0, 0, 0.04))}), (25, w1)])

    author_nla_clip(
        arm_obj,
        "attack_melee",
        [
            (1, idle_pose),
            (7, {"Spine": ((-18, 0, -16), None), "Arm_R": ((-110, 0, -28), None), "Arm_L": ((-40, 0, 30), None)}),
            (13, {"Spine": ((30, 0, 22), (0, -0.08, 0)), "Arm_R": ((-28, 0, 16), None), "Arm_L": ((-18, 0, 18), None)}),
            (25, idle_pose),
        ],
    )
    author_nla_clip(
        arm_obj,
        "cast_spell",
        [
            (1, idle_pose),
            (9, {"Spine": ((-14, 0, 0), None), "Head": ((-18, 0, 0), None), "Arm_R": ((-95, 0, -24), None), "Arm_L": ((-95, 0, 24), None)}),
            (16, {"Spine": ((18, 0, 0), None), "Arm_R": ((-65, 0, 8), None), "Arm_L": ((-65, 0, -8), None)}),
            (25, idle_pose),
        ],
    )
    author_nla_clip(
        arm_obj,
        "hit_flinch",
        [
            (1, idle_pose),
            (5, {"Spine": ((-24, 0, 8), (0, 0.05, 0)), "Head": ((-22, 0, 0), None), "Arm_R": ((-28, 0, -30), None), "Arm_L": ((-28, 0, 30), None)}),
            (16, idle_pose),
        ],
    )
    author_nla_clip(
        arm_obj,
        "downed",
        [
            (1, idle_pose),
            (9, {"Root": ((35, 0, 0), (0, 0, -0.15)), "Spine": ((24, 0, 0), None)}),
            (18, {"Root": ((84, 0, 0), (0, 0, 0.08)), "Arm_R": ((-20, 0, -45), None), "Arm_L": ((-20, 0, 45), None)}),
        ],
    )


def _quadruped_anims(arm_obj: bpy.types.Object) -> None:
    author_nla_clip(arm_obj, "idle", [(1, {"Body": ((0, 0, 0), (0, 0, 0)), "Tail": ((0, 0, 4), None)}), (54, {"Body": ((2.0, 0, 0), (0, 0, -0.006)), "Head": ((-2.5, 0, 2.0), None), "Tail": ((0, 0, -5), None)}), (108, {"Body": ((0, 0, 0), (0, 0, 0)), "Tail": ((0, 0, 4), None)})])
    author_nla_clip(arm_obj, "walk", [(1, {"Leg_FL": ((-26, 0, 0), None), "Leg_BR": ((-26, 0, 0), None), "Leg_FR": ((24, 0, 0), None), "Leg_BL": ((24, 0, 0), None)}), (11, {"Leg_FL": ((24, 0, 0), None), "Leg_BR": ((24, 0, 0), None), "Leg_FR": ((-26, 0, 0), None), "Leg_BL": ((-26, 0, 0), None)}), (22, {"Leg_FL": ((-26, 0, 0), None), "Leg_BR": ((-26, 0, 0), None), "Leg_FR": ((24, 0, 0), None), "Leg_BL": ((24, 0, 0), None)})])
    author_nla_clip(arm_obj, "attack_melee", [(1, {"Body": ((0, 0, 0), None)}), (7, {"Body": ((-18, 0, 0), (0, 0.05, 0.05))}), (13, {"Body": ((22, 0, 0), (0, -0.14, 0.08)), "Head": ((22, 0, 0), None)}), (24, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm_obj, "cast_spell", [(1, {"Head": ((0, 0, 0), None)}), (10, {"Body": ((-16, 0, 0), None), "Head": ((-28, 0, 0), None)}), (24, {"Head": ((0, 0, 0), None)})])
    author_nla_clip(arm_obj, "hit_flinch", [(1, {"Body": ((0, 0, 0), None)}), (6, {"Body": ((-18, 0, 10), None)}), (16, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm_obj, "downed", [(1, {"Root": ((0, 0, 0), None)}), (16, {"Root": ((0, 82, 0), (0, 0, 0.14))})])


def build_dragon(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Dragon",
        [
            ("Root", (0, 0, 0), (0, 0, 0.2), None),
            ("Chest", (0, 0, 0.56), (0, -0.22, 0.72), "Root"),
            ("Neck", (0, -0.24, 0.72), (0, -0.44, 0.98), "Chest"),
            ("Head", (0, -0.44, 0.98), (0, -0.68, 1.04), "Neck"),
            ("Wing_L", (0.14, 0.05, 0.76), (0.62, 0.14, 1.18), "Chest"),
            ("Wing_R", (-0.14, 0.05, 0.76), (-0.62, 0.14, 1.18), "Chest"),
            ("Tail_1", (0, 0.18, 0.52), (0, 0.58, 0.36), "Root"),
            ("Tail_2", (0, 0.58, 0.36), (0, 0.98, 0.22), "Tail_1"),
        ],
    )
    parts: List[RigPart] = [
        # High-res muscular draconic chest + contoured belly scales (no Catmull-Clark wing/limb shrinkage)
        make_icosphere((0, 0.0, 0.58), (0.30, 0.38, 0.25), mats["chitin"], "Chest", subdivs=3, noise_amp=0.009),
        make_beveled_box((0, -0.06, 0.44), (0.28, 0.46, 0.12), mats["accent"], "Chest", bevel=0.024, taper_bot=0.82),
        # Sinuous muscular armored neck seated deep inside chest
        make_tube([(0, -0.14, 0.62), (0, -0.32, 0.82), (0, -0.44, 0.96), (0, -0.48, 1.00)], [0.175, 0.14, 0.118, 0.105], 16, mats["chitin"], bone_names=["Chest", "Neck"]),
        # Hinged lower jaw + sweeping ribbed brow & cheek horns
        make_beveled_box((0, -0.68, 0.91), (0.125, 0.25, 0.065), mats["skin"], "Head", bevel=0.012, rot_deg=(12, 0, 0)),
        make_tube([(-0.08, -0.50, 1.09), (-0.15, -0.36, 1.25), (-0.21, -0.18, 1.42)], [0.038, 0.024, 0.006], 12, mats["bone"], bone_names=["Head"]),
        make_tube([(0.08, -0.50, 1.09), (0.15, -0.36, 1.25), (0.21, -0.18, 1.42)], [0.038, 0.024, 0.006], 12, mats["bone"], bone_names=["Head"]),
        make_tube([(-0.06, -0.48, 1.04), (-0.17, -0.40, 1.08)], [0.024, 0.004], 9, mats["bone"], bone_names=["Head"]),
        make_tube([(0.06, -0.48, 1.04), (0.17, -0.40, 1.08)], [0.024, 0.004], 9, mats["bone"], bone_names=["Head"]),
        # Four bent muscular clawed legs deeply seated into draconic shoulders/hips + tail mace spade
        make_tube([(-0.18, -0.14, 0.54), (-0.23, -0.22, 0.30), (-0.22, -0.18, 0.04)], [0.128, 0.092, 0.068], 14, mats["chitin"], bone_names=["Root"]),
        make_tube([(0.18, -0.14, 0.54), (0.23, -0.22, 0.30), (0.22, -0.18, 0.04)], [0.128, 0.092, 0.068], 14, mats["chitin"], bone_names=["Root"]),
        make_tube([(-0.18, 0.16, 0.52), (-0.24, 0.28, 0.28), (-0.22, 0.20, 0.04)], [0.138, 0.100, 0.072], 14, mats["chitin"], bone_names=["Root"]),
        make_tube([(0.18, 0.16, 0.52), (0.24, 0.28, 0.28), (0.22, 0.20, 0.04)], [0.138, 0.100, 0.072], 14, mats["chitin"], bone_names=["Root"]),
        make_tube([(0, 0.18, 0.54), (0, 0.58, 0.36), (0, 0.98, 0.22), (0, 1.24, 0.28)], [0.15, 0.095, 0.048, 0.016], 14, mats["chitin"], bone_names=["Tail_1", "Tail_2"]),
        make_beveled_box((0, 1.26, 0.30), (0.14, 0.17, 0.032), mats["accent"], "Tail_2", bevel=0.006, taper_top=0.35),
    ]
    parts += make_sculpted_monster_head(
        (0.0, -0.58, 1.03),
        (0.145, 0.21, 0.105),
        snout_len=0.20,
        snout_w=0.44,
        skin_mat=mats["chitin"],
        eye_mat=mats["glow"],
        bone_a="Head",
        pupil_mat=mats["eye_pupil"],
        brow_heavy=0.036,
        jaw_drop=0.02,
    )
    _add_fangs(parts, (0.0, -0.78, 0.96), "Head", mats["bone"], count=4, spread_x=0.08, fang_len=0.030)
    for px, py in ((-0.22, -0.18), (0.22, -0.18), (-0.22, 0.20), (0.22, 0.20)):
        _add_claws(parts, (px, py, 0.04), "Root", mats["bone"], mats["chitin"], scale=1.05)
    _add_dorsal_spines(parts, [(0, -0.36, 0.92), (0, -0.22, 0.78), (0, -0.05, 0.72), (0, 0.14, 0.68)], "Chest", mats["accent"], spine_h=0.10)
    _add_dorsal_spines(parts, [(0, 0.42, 0.44), (0, 0.66, 0.36), (0, 0.90, 0.28)], "Tail_1", mats["accent"], spine_h=0.07)
    # Razor-sharp scalloped bat wing membranes (un-subdivided!)
    parts += make_wing(-1, (-0.14, 0.06, 0.76), 0.78, 0.76, mats["chitin"], mats["cloth"], "Wing_R", "Wing_R", feathered=False)
    parts += make_wing(1, (0.14, 0.06, 0.76), 0.78, 0.76, mats["chitin"], mats["cloth"], "Wing_L", "Wing_L", feathered=False)

    assemble_skinned_mesh(arm, parts, "Dragon")
    author_nla_clip(arm, "idle", [(1, {"Chest": ((0, 0, 0), (0, 0, 0)), "Wing_L": ((0, 0, 0), None), "Wing_R": ((0, 0, 0), None), "Tail_1": ((0, 0, 2), None)}), (54, {"Chest": ((2.2, 0, 0), (0, 0, 0.015)), "Neck": ((3.0, 0, 0), None), "Wing_L": ((6, 0, 0), None), "Wing_R": ((6, 0, 0), None), "Tail_1": ((0, 0, -3), None), "Tail_2": ((0, 0, 5), None)}), (108, {"Chest": ((0, 0, 0), (0, 0, 0)), "Wing_L": ((0, 0, 0), None), "Wing_R": ((0, 0, 0), None), "Tail_1": ((0, 0, 2), None)})])
    author_nla_clip(arm, "walk", [(1, {"Root": ((0, 0, 0), (0, 0, 0)), "Wing_L": ((8, 0, 0), None), "Wing_R": ((8, 0, 0), None)}), (12, {"Root": ((4, 0, -4), (0, 0, 0.06)), "Wing_L": ((24, 0, 0), None), "Wing_R": ((24, 0, 0), None)}), (24, {"Root": ((0, 0, 0), (0, 0, 0)), "Wing_L": ((8, 0, 0), None), "Wing_R": ((8, 0, 0), None)})])
    author_nla_clip(arm, "attack_melee", [(1, {"Neck": ((0, 0, 0), None)}), (8, {"Neck": ((-22, 0, 0), None), "Wing_L": ((28, 0, 0), None), "Wing_R": ((28, 0, 0), None)}), (15, {"Chest": ((18, 0, 0), (0, -0.10, 0)), "Neck": ((34, 0, 0), None), "Head": ((18, 0, 0), None)}), (26, {"Neck": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Neck": ((0, 0, 0), None)}), (9, {"Chest": ((-14, 0, 0), None), "Neck": ((-24, 0, 0), None), "Wing_L": ((32, 0, 0), None), "Wing_R": ((32, 0, 0), None)}), (17, {"Neck": ((22, 0, 0), None), "Head": ((-12, 0, 0), None)}), (26, {"Neck": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Chest": ((0, 0, 0), None)}), (6, {"Chest": ((-16, 0, 8), None), "Neck": ((-20, 0, -8), None)}), (16, {"Chest": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (18, {"Root": ((82, 0, 0), (0, 0, 0.14)), "Wing_L": ((-35, 0, 0), None), "Wing_R": ((-35, 0, 0), None)})])
    return export_glb(out_path, include_animations=True)


def build_undead_skeleton(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Undead",
        [
            ("Root", (0, 0, 0), (0, 0, 0.12), None),
            ("Spine", (0, 0, 0.56), (0, 0, 0.94), "Root"),
            ("Head", (0, 0, 0.96), (0, 0, 1.18), "Spine"),
            ("Arm_L", (0.18, 0, 0.88), (0.20, 0, 0.52), "Spine"),
            ("Arm_R", (-0.18, 0, 0.88), (-0.20, 0, 0.52), "Spine"),
            ("Leg_L", (0.09, 0, 0.56), (0.09, 0, 0.02), "Root"),
            ("Leg_R", (-0.09, 0, 0.56), (-0.09, 0, 0.02), "Root"),
        ],
    )
    parts: List[RigPart] = [
        # Spine + pelvis + tattered pleated burial shroud
        make_lathe([(0.032, 0.54), (0.038, 0.76), (0.032, 0.96)], 14, mats["bone"], "Spine"),
        make_beveled_box((0, 0, 0.55), (0.22, 0.12, 0.08), mats["bone"], "Spine", bevel=0.014),
        make_pleated_skirt(0.56, 0.18, 0.14, 0.11, 0.21, 0.17, 11, mats["cloth"], "Spine", pleat_amp=0.015),
        # Curved anatomical ribcage arches + scarred shoulder pauldrons
        make_tube([(-0.11, -0.02, 0.88), (-0.09, -0.09, 0.88), (0.0, -0.10, 0.88), (0.09, -0.09, 0.88), (0.11, -0.02, 0.88)], [0.014] * 5, 9, mats["bone"], bone_names=["Spine"]),
        make_tube([(-0.10, -0.02, 0.82), (-0.08, -0.09, 0.82), (0.0, -0.10, 0.82), (0.08, -0.09, 0.82), (0.10, -0.02, 0.82)], [0.013] * 5, 9, mats["bone"], bone_names=["Spine"]),
        make_tube([(-0.09, -0.02, 0.76), (-0.07, -0.08, 0.76), (0.0, -0.09, 0.76), (0.07, -0.08, 0.76), (0.09, -0.02, 0.76)], [0.012] * 5, 9, mats["bone"], bone_names=["Spine"]),
        make_icosphere((0.20, 0, 0.89), (0.068, 0.065, 0.062), mats["dark_steel"], "Arm_L", subdivs=2),
        make_icosphere((-0.20, 0, 0.89), (0.068, 0.065, 0.062), mats["dark_steel"], "Arm_R", subdivs=2),
        # Bony limbs + corroded notched blade & battered round shield
        make_lathe([(0.022, 0.52), (0.028, 0.90)], 12, mats["bone"], "Arm_R", offset=(-0.19, 0, 0)),
        make_lathe([(0.022, 0.52), (0.028, 0.90)], 12, mats["bone"], "Arm_L", offset=(0.19, 0, 0)),
        make_beveled_box((-0.20, -0.24, 0.52), (0.030, 0.46, 0.014), mats["dark_steel"], "Arm_R", bevel=0.003, taper_top=0.35),
        make_beveled_box((0.24, -0.04, 0.54), (0.03, 0.24, 0.28), mats["dark_steel"], "Arm_L", bevel=0.012, taper_bot=0.70),
        make_lathe([(0.026, 0.02), (0.030, 0.55)], 12, mats["bone"], "Leg_L", offset=(0.09, 0, 0)),
        make_lathe([(0.026, 0.02), (0.030, 0.55)], 12, mats["bone"], "Leg_R", offset=(-0.09, 0, 0)),
    ]
    parts += make_sculpted_monster_head((0, 0.0, 1.10), (0.090, 0.104, 0.098), snout_len=0.024, snout_w=0.38, skin_mat=mats["bone"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.024)
    _add_dorsal_spines(parts, [(0, 0.06, 0.86), (0, 0.06, 0.74), (0, 0.06, 0.62)], "Spine", mats["bone"], spine_h=0.04, back_tilt=0.05)
    assemble_skinned_mesh(arm, parts, "UndeadSkeleton")
    _standard_biped_monster_anims(arm, leg_bones=True)
    return export_glb(out_path, include_animations=True)


def build_quadruped_beast(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Beast",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Body", (0, 0.10, 0.48), (0, -0.28, 0.52), "Root"),
            ("Head", (0, -0.30, 0.54), (0, -0.56, 0.58), "Body"),
            ("Leg_FL", (0.16, -0.22, 0.44), (0.16, -0.22, 0.0), "Root"),
            ("Leg_FR", (-0.16, -0.22, 0.44), (-0.16, -0.22, 0.0), "Root"),
            ("Leg_BL", (0.16, 0.24, 0.44), (0.16, 0.24, 0.0), "Root"),
            ("Leg_BR", (-0.16, 0.24, 0.44), (-0.16, 0.24, 0.0), "Root"),
            ("Tail", (0, 0.30, 0.52), (0, 0.72, 0.60), "Body"),
        ],
    )
    parts: List[RigPart] = [
        make_icosphere((0, 0.02, 0.48), (0.20, 0.36, 0.19), mats["skin"], "Body", subdivs=3, noise_amp=0.015),
        make_icosphere((0, -0.22, 0.55), (0.23, 0.18, 0.21), mats["hair"], "Body", subdivs=3, noise_amp=0.022),
        make_tube([(-0.08, -0.36, 0.66), (-0.12, -0.30, 0.80)], [0.024, 0.005], 10, mats["hair"], bone_names=["Head"]),
        make_tube([(0.08, -0.36, 0.66), (0.12, -0.30, 0.80)], [0.024, 0.005], 10, mats["hair"], bone_names=["Head"]),
        make_lathe([(0.048, 0.04), (0.068, 0.24), (0.090, 0.48)], 14, mats["skin"], "Leg_FL", offset=(0.16, -0.22, 0.0)),
        make_lathe([(0.048, 0.04), (0.068, 0.24), (0.090, 0.48)], 14, mats["skin"], "Leg_FR", offset=(-0.16, -0.22, 0.0)),
        make_lathe([(0.052, 0.04), (0.074, 0.24), (0.096, 0.48)], 14, mats["skin"], "Leg_BL", offset=(0.16, 0.24, 0.0)),
        make_lathe([(0.052, 0.04), (0.074, 0.24), (0.096, 0.48)], 14, mats["skin"], "Leg_BR", offset=(-0.16, 0.24, 0.0)),
        make_tube([(0, 0.34, 0.50), (0, 0.58, 0.56), (0, 0.78, 0.62)], [0.068, 0.048, 0.018], 12, mats["hair"], bone_names=["Tail"]),
    ]
    parts += make_sculpted_monster_head((0, -0.46, 0.58), (0.115, 0.14, 0.105), snout_len=0.14, snout_w=0.45, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.025)
    _add_fangs(parts, (0.0, -0.64, 0.51), "Head", mats["bone"], count=4, spread_x=0.06, fang_len=0.026)
    for leg_b, lx, ly in (("Leg_FL", 0.16, -0.22), ("Leg_FR", -0.16, -0.22), ("Leg_BL", 0.16, 0.24), ("Leg_BR", -0.16, 0.24)):
        _add_claws(parts, (lx, ly, 0.03), leg_b, mats["bone"], mats["skin"], scale=0.82)
    assemble_skinned_mesh(arm, parts, "QuadrupedBeast")
    _quadruped_anims(arm)
    return export_glb(out_path, include_animations=True)


def build_fiend_demon(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Fiend",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.56), (0, 0, 1.00), "Root"),
            ("Head", (0, 0, 1.02), (0, 0, 1.26), "Spine"),
            ("Arm_L", (0.24, 0, 0.96), (0.28, 0, 0.56), "Spine"),
            ("Arm_R", (-0.24, 0, 0.96), (-0.28, 0, 0.56), "Spine"),
            ("Leg_L", (0.12, 0, 0.56), (0.12, 0, 0.02), "Root"),
            ("Leg_R", (-0.12, 0, 0.56), (-0.12, 0, 0.02), "Root"),
            ("Wing_L", (0.12, 0.10, 0.92), (0.58, 0.24, 1.24), "Spine"),
            ("Wing_R", (-0.12, 0.10, 0.92), (-0.58, 0.24, 1.24), "Spine"),
        ],
    )
    parts: List[RigPart] = [
        # Muscular overlapping demon trunk, dark-iron breastplate & waist war-kilt (zero limb gaps!)
        make_anatomical_loft(
            [(0.50, 0.17, 0.12, 0.0, 0.0), (0.64, 0.18, 0.13, 0.0, 0.01), (0.84, 0.24, 0.15, -0.01, 0.030), (0.98, 0.25, 0.14, 0.0, 0.015), (1.06, 0.11, 0.09, 0.0, 0.0)],
            24,
            mats["skin"],
            "Spine",
        ),
        make_beveled_box((0, -0.06, 0.84), (0.38, 0.26, 0.24), mats["dark_steel"], "Spine", bevel=0.024, taper_top=1.18),
        make_beveled_box((0, 0.0, 0.56), (0.36, 0.25, 0.10), mats["dark_steel"], "Spine", bevel=0.016),
        make_pleated_skirt(0.56, 0.34, 0.18, 0.13, 0.23, 0.18, 10, mats["cloth"], "Spine", pleat_amp=0.014),
        make_tube([(-0.07, 0, 1.20), (-0.19, 0.06, 1.33), (-0.27, -0.04, 1.48)], [0.038, 0.024, 0.006], 12, mats["dark_steel"], bone_names=["Head"]),
        make_tube([(0.07, 0, 1.20), (0.19, 0.06, 1.33), (0.27, -0.04, 1.48)], [0.038, 0.024, 0.006], 12, mats["dark_steel"], bone_names=["Head"]),
        make_icosphere((0.24, 0, 0.94), (0.098, 0.094, 0.088), mats["dark_steel"], "Arm_L", subdivs=2),
        make_icosphere((-0.24, 0, 0.94), (0.098, 0.094, 0.088), mats["dark_steel"], "Arm_R", subdivs=2),
        make_lathe([(0.050, 0.54), (0.070, 0.88), (0.076, 0.98)], 16, mats["skin"], "Arm_L", offset=(0.24, 0, 0)),
        make_lathe([(0.050, 0.54), (0.070, 0.88), (0.076, 0.98)], 16, mats["skin"], "Arm_R", offset=(-0.24, 0, 0)),
        make_beveled_box((-0.26, -0.24, 0.54), (0.048, 0.58, 0.025), mats["glow"], "Arm_R", bevel=0.005, taper_top=0.35),
        make_lathe([(0.062, 0.0), (0.078, 0.30), (0.098, 0.60)], 16, mats["skin"], "Leg_L", offset=(0.12, 0, 0)),
        make_lathe([(0.062, 0.0), (0.078, 0.30), (0.098, 0.60)], 16, mats["skin"], "Leg_R", offset=(-0.12, 0, 0)),
    ]
    parts += make_sculpted_monster_head((0, -0.01, 1.14), (0.11, 0.125, 0.125), snout_len=0.046, snout_w=0.46, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.032)
    _add_claws(parts, (0.24, -0.02, 0.53), "Arm_L", mats["bone"], mats["skin"], scale=0.82)
    _add_claws(parts, (-0.24, -0.02, 0.53), "Arm_R", mats["bone"], mats["skin"], scale=0.82)
    _add_dorsal_spines(parts, [(0, 0.14, 0.94), (0, 0.14, 0.78), (0, 0.12, 0.64)], "Spine", mats["dark_steel"], spine_h=0.07, back_tilt=0.06)
    parts += make_wing(-1, (-0.12, 0.12, 0.92), 0.64, 0.64, mats["dark_steel"], mats["cloth"], "Wing_R", "Wing_R", feathered=False)
    parts += make_wing(1, (0.12, 0.12, 0.92), 0.64, 0.64, mats["dark_steel"], mats["cloth"], "Wing_L", "Wing_L", feathered=False)
    assemble_skinned_mesh(arm, parts, "FiendDemon")
    _standard_biped_monster_anims(arm, leg_bones=True)
    return export_glb(out_path, include_animations=True)


def build_mind_flayer(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Illithid",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.56), (0, 0, 0.98), "Root"),
            ("Head", (0, 0, 1.00), (0, 0, 1.24), "Spine"),
            ("Arm_L", (0.18, 0, 0.92), (0.20, -0.06, 0.56), "Spine"),
            ("Arm_R", (-0.18, 0, 0.92), (-0.20, -0.06, 0.56), "Spine"),
        ],
    )
    parts: List[RigPart] = [
        # Seamless floor-length illithid vestments + armored belt + flared high collar + connected sleeves
        make_pleated_skirt(0.60, 0.02, 0.16, 0.13, 0.25, 0.20, 14, mats["cloth"], "Spine", pleat_amp=0.015),
        make_lathe([(0.15, 0.54), (0.17, 0.88), (0.12, 1.00)], 22, mats["cloth"], "Spine"),
        make_beveled_box((0, -0.02, 0.58), (0.32, 0.24, 0.08), mats["accent"], "Spine", bevel=0.014),
        make_open_cowl(
            [(0.125, 0.96, 56.0), (0.165, 1.06, 68.0), (0.195, 1.18, 72.0)],
            24,
            mats["accent"],
            "Spine",
            scale_xy=(1.08, 1.18),
            wall_thickness=0.016,
        ),
        # Draped shoulder mantles connecting sleeves continuously to robe shoulders
        make_icosphere((0.165, 0.0, 0.92), (0.068, 0.064, 0.062), mats["cloth"], "Spine", subdivs=2),
        make_icosphere((-0.165, 0.0, 0.92), (0.068, 0.064, 0.062), mats["cloth"], "Spine", subdivs=2),
        # Six sinuous tentacular face appendages cascading from cephalopod maw
        make_tube([(-0.048, -0.115, 1.07), (-0.090, -0.17, 0.98), (-0.115, -0.19, 0.89), (-0.105, -0.21, 0.80)], [0.022, 0.017, 0.012, 0.005], 12, mats["skin"], bone_names=["Head"]),
        make_tube([(-0.022, -0.122, 1.06), (-0.036, -0.19, 0.96), (-0.052, -0.23, 0.85), (-0.045, -0.25, 0.74)], [0.022, 0.017, 0.012, 0.005], 12, mats["skin"], bone_names=["Head"]),
        make_tube([(0.022, -0.122, 1.06), (0.036, -0.19, 0.96), (0.052, -0.23, 0.85), (0.045, -0.25, 0.74)], [0.022, 0.017, 0.012, 0.005], 12, mats["skin"], bone_names=["Head"]),
        make_tube([(0.048, -0.115, 1.07), (0.090, -0.17, 0.98), (0.115, -0.19, 0.89), (0.105, -0.21, 0.80)], [0.022, 0.017, 0.012, 0.005], 12, mats["skin"], bone_names=["Head"]),
        make_tube([(-0.062, -0.095, 1.09), (-0.118, -0.125, 1.00), (-0.145, -0.14, 0.90)], [0.016, 0.011, 0.005], 10, mats["skin"], bone_names=["Head"]),
        make_tube([(0.062, -0.095, 1.09), (0.118, -0.125, 1.00), (0.145, -0.14, 0.90)], [0.016, 0.011, 0.005], 10, mats["skin"], bone_names=["Head"]),
        make_lathe([(0.038, 0.56), (0.048, 0.78), (0.056, 0.94)], 14, mats["cloth"], "Arm_L", offset=(0.18, -0.01, 0)),
        make_lathe([(0.038, 0.56), (0.048, 0.78), (0.056, 0.94)], 14, mats["cloth"], "Arm_R", offset=(-0.18, -0.01, 0)),
    ]
    # Bulbous veined cephalopod cranium + deeply recessed lidded illithid eyes
    parts += make_sculpted_monster_head((0, 0.01, 1.15), (0.122, 0.148, 0.140), snout_len=0.028, snout_w=0.40, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.030)
    _add_claws(parts, (0.19, -0.04, 0.54), "Arm_L", mats["bone"], mats["skin"], scale=0.72)
    _add_claws(parts, (-0.19, -0.04, 0.54), "Arm_R", mats["bone"], mats["skin"], scale=0.72)
    assemble_skinned_mesh(arm, parts, "MindFlayer")
    _standard_biped_monster_anims(arm, leg_bones=False)
    return export_glb(out_path, include_animations=True)


def build_beholder(out_path: str) -> int:
    reset_scene()
    bank = MaterialBank()
    mats = make_semantic_materials(bank)
    mats["maw"] = bank.get("MatMawDark", (0.03, 0.01, 0.015), roughness=0.96, metallic=0.0)
    arm = create_armature(
        "Arm_Beholder",
        [
            ("Root", (0, 0, 0), (0, 0, 0.2), None),
            ("Body", (0, 0, 0.72), (0, 0, 1.04), "Root"),
            ("Stalk_L", (0.24, 0, 0.92), (0.48, -0.08, 1.24), "Body"),
            ("Stalk_R", (-0.24, 0, 0.92), (-0.48, -0.08, 1.24), "Body"),
        ],
    )
    parts: List[RigPart] = [
        # Textured furrowed aberration orb + heavy fleshy eyelid brow/collar framing central eye
        make_icosphere((0, 0, 0.74), (0.34, 0.34, 0.32), mats["skin"], "Body", subdivs=3, noise_amp=0.020),
        make_icosphere((0, -0.275, 0.78), (0.135, 0.085, 0.135), mats["eye_white"], "Body", subdivs=2),
        make_icosphere((0, -0.345, 0.78), (0.072, 0.032, 0.072), mats["glow"], "Body", subdivs=2),
        make_icosphere((0, -0.372, 0.78), (0.028, 0.016, 0.046), mats["eye_pupil"], "Body", subdivs=1),
        # Thick upper & lower fleshy eyelid arches cupping the central eye
        make_tube([(-0.145, -0.25, 0.81), (-0.075, -0.31, 0.905), (0.0, -0.325, 0.925), (0.075, -0.31, 0.905), (0.145, -0.25, 0.81)], [0.024, 0.034, 0.038, 0.034, 0.024], 12, mats["chitin"], bone_names=["Body"]),
        make_tube([(-0.140, -0.25, 0.74), (-0.070, -0.31, 0.665), (0.0, -0.325, 0.650), (0.070, -0.31, 0.665), (0.140, -0.25, 0.74)], [0.020, 0.028, 0.032, 0.028, 0.020], 12, mats["chitin"], bone_names=["Body"]),
        # Sculpted gaping matte-dark cavern maw + slim curved organic upper/lower lip arches exposing all fangs!
        make_icosphere((0, -0.255, 0.555), (0.165, 0.068, 0.065), mats["maw"], "Body", subdivs=2),
        make_tube([(-0.180, -0.24, 0.595), (-0.095, -0.295, 0.618), (0.0, -0.312, 0.624), (0.095, -0.295, 0.618), (0.180, -0.24, 0.595)], [0.012, 0.015, 0.016, 0.015, 0.012], 12, mats["chitin"], bone_names=["Body"]),
        make_tube([(-0.170, -0.23, 0.515), (-0.088, -0.288, 0.485), (0.0, -0.306, 0.476), (0.088, -0.288, 0.485), (0.170, -0.23, 0.515)], [0.012, 0.015, 0.016, 0.015, 0.012], 12, mats["chitin"], bone_names=["Body"]),
    ]
    _add_fangs(parts, (0.0, -0.312, 0.608), "Body", mats["bone"], count=6, spread_x=0.16, fang_len=0.040)
    _add_fangs(parts, (0.0, -0.308, 0.492), "Body", mats["bone"], count=6, spread_x=0.15, fang_len=0.036, pointing_down=False)
    for idx in range(10):
        ang = (idx / 10.0) * math.tau
        sx, sy = math.cos(ang), math.sin(ang)
        bone = "Stalk_L" if sx >= 0 else "Stalk_R"
        p0 = (sx * 0.22, sy * 0.22, 0.92)
        p1 = (sx * 0.36, sy * 0.36, 1.10 + (idx % 2) * 0.06)
        p2 = (sx * 0.48, sy * 0.48 - 0.06, 1.24 + (idx % 3) * 0.05)
        p3 = (sx * 0.52, sy * 0.52 - 0.15, 1.20 + (idx % 2) * 0.06)
        parts.append(make_tube([p0, p1, p2, p3], [0.042, 0.032, 0.026, 0.024], 12, mats["skin"], bone_names=[bone]))
        # Flesh eyelid cup + recessed glowing orb + dark pupil at each eyestalk tip
        parts.append(make_icosphere((p3[0], p3[1] + 0.012, p3[2]), (0.044, 0.040, 0.044), mats["chitin"], bone, subdivs=2))
        parts.append(make_icosphere((p3[0], p3[1] - 0.018, p3[2]), (0.030, 0.024, 0.030), mats["glow"], bone, subdivs=2))
        parts.append(make_icosphere((p3[0], p3[1] - 0.038, p3[2]), (0.014, 0.010, 0.020), mats["eye_pupil"], bone, subdivs=1))

    assemble_skinned_mesh(arm, parts, "Beholder")
    author_nla_clip(arm, "idle", [(1, {"Body": ((0, 0, 0), (0, 0, 0)), "Stalk_L": ((0, 0, 0), None), "Stalk_R": ((0, 0, 0), None)}), (52, {"Body": ((1.8, 0, 2.5), (0, 0, 0.032)), "Stalk_L": ((-8, 0, 5), None), "Stalk_R": ((8, 0, -5), None)}), (104, {"Body": ((0, 0, 0), (0, 0, 0)), "Stalk_L": ((0, 0, 0), None), "Stalk_R": ((0, 0, 0), None)})])
    author_nla_clip(arm, "walk", [(1, {"Body": ((10, 0, -6), (0, 0, 0.04))}), (12, {"Body": ((14, 0, 6), (0, 0, 0.12))}), (24, {"Body": ((10, 0, -6), (0, 0, 0.04))})])
    author_nla_clip(arm, "attack_melee", [(1, {"Body": ((0, 0, 0), None)}), (8, {"Body": ((-15, 0, 0), (0, 0.06, 0.06))}), (14, {"Body": ((22, 0, 0), (0, -0.14, 0))}), (24, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Stalk_L": ((0, 0, 0), None)}), (10, {"Body": ((0, 0, 0), (0, 0, 0.10)), "Stalk_L": ((-28, 0, 0), None), "Stalk_R": ((-28, 0, 0), None)}), (24, {"Stalk_L": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Body": ((0, 0, 0), None)}), (6, {"Body": ((-22, 0, 14), (0, 0.08, 0))}), (16, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (18, {"Body": ((85, 0, 0), (0, 0, -0.45))})])
    return export_glb(out_path, include_animations=True)


def build_arachnid(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Arachnid",
        [
            ("Root", (0, 0, 0), (0, 0, 0.12), None),
            ("Body", (0, 0, 0.34), (0, -0.25, 0.34), "Root"),
            ("Legs_L", (0.18, 0, 0.34), (0.52, 0, 0.02), "Body"),
            ("Legs_R", (-0.18, 0, 0.34), (-0.52, 0, 0.02), "Body"),
        ],
    )
    parts: List[RigPart] = [
        make_icosphere((0, 0.24, 0.42), (0.24, 0.30, 0.22), mats["chitin"], "Body", subdivs=3, noise_amp=0.012),
        make_icosphere((0, -0.16, 0.34), (0.16, 0.18, 0.14), mats["chitin"], "Body", subdivs=3),
        # Sculpted arachnid carapace eye cluster & chelicerae fangs
        make_icosphere((-0.055, -0.31, 0.36), (0.022, 0.020, 0.022), mats["glow"], "Body", subdivs=2),
        make_icosphere((0.055, -0.31, 0.36), (0.022, 0.020, 0.022), mats["glow"], "Body", subdivs=2),
        make_icosphere((-0.022, -0.32, 0.38), (0.014, 0.012, 0.014), mats["glow"], "Body", subdivs=1),
        make_icosphere((0.022, -0.32, 0.38), (0.014, 0.012, 0.014), mats["glow"], "Body", subdivs=1),
        make_tube([(-0.06, -0.31, 0.28), (-0.075, -0.39, 0.23), (-0.055, -0.43, 0.18)], [0.024, 0.014, 0.004], 10, mats["bone"], bone_names=["Body"]),
        make_tube([(0.06, -0.31, 0.28), (0.075, -0.39, 0.23), (0.055, -0.43, 0.18)], [0.024, 0.014, 0.004], 10, mats["bone"], bone_names=["Body"]),
    ]
    for y_off in (-0.24, -0.08, 0.08, 0.24):
        for sx, bone in ((-1.0, "Legs_R"), (1.0, "Legs_L")):
            parts.append(
                make_tube(
                    [(sx * 0.14, y_off, 0.34), (sx * 0.36, y_off * 1.15, 0.56), (sx * 0.52, y_off * 1.35, 0.0)],
                    [0.034, 0.024, 0.009],
                    10,
                    mats["chitin"],
                    bone_names=[bone],
                )
            )
    assemble_skinned_mesh(arm, parts, "Arachnid")
    author_nla_clip(arm, "idle", [(1, {"Body": ((0, 0, 0), (0, 0, 0)), "Legs_L": ((0, 0, 0), None), "Legs_R": ((0, 0, 0), None)}), (52, {"Body": ((2.0, 0, 0), (0, 0, -0.012)), "Legs_L": ((0, 3, 0), None), "Legs_R": ((0, -3, 0), None)}), (104, {"Body": ((0, 0, 0), (0, 0, 0)), "Legs_L": ((0, 0, 0), None), "Legs_R": ((0, 0, 0), None)})])
    author_nla_clip(arm, "walk", [(1, {"Legs_L": ((10, 0, 12), None), "Legs_R": ((-10, 0, -12), None)}), (10, {"Legs_L": ((-10, 0, -12), None), "Legs_R": ((10, 0, 12), None)}), (20, {"Legs_L": ((10, 0, 12), None), "Legs_R": ((-10, 0, -12), None)})])
    author_nla_clip(arm, "attack_melee", [(1, {"Body": ((0, 0, 0), None)}), (8, {"Body": ((-22, 0, 0), (0, 0, 0.08))}), (14, {"Body": ((24, 0, 0), (0, -0.14, 0))}), (24, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Body": ((0, 0, 0), None)}), (10, {"Body": ((-20, 0, 0), None)}), (22, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Body": ((0, 0, 0), None)}), (6, {"Body": ((-16, 0, 0), (0, 0.06, 0))}), (16, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (16, {"Root": ((180, 0, 0), (0, 0, 0.36))})])
    return export_glb(out_path, include_animations=True)


def build_construct_golem(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Golem",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.56), (0, 0, 1.06), "Root"),
            ("Head", (0, 0, 1.08), (0, 0, 1.28), "Spine"),
            ("Arm_L", (0.34, 0, 1.00), (0.38, 0, 0.44), "Spine"),
            ("Arm_R", (-0.34, 0, 1.00), (-0.38, 0, 0.44), "Spine"),
            ("Leg_L", (0.16, 0, 0.56), (0.16, 0, 0.0), "Root"),
            ("Leg_R", (-0.16, 0, 0.56), (-0.16, 0, 0.0), "Root"),
        ],
    )
    parts: List[RigPart] = [
        make_beveled_box((0, 0, 0.84), (0.52, 0.32, 0.46), mats["skin"], "Spine", bevel=0.032, taper_top=1.18, taper_bot=0.76),
        make_beveled_box((0, -0.14, 0.86), (0.34, 0.06, 0.24), mats["accent"], "Spine", bevel=0.015),
        make_icosphere((0, -0.17, 0.86), (0.095, 0.04, 0.095), mats["glow"], "Spine", subdivs=1),
        make_beveled_box((0, 0, 1.16), (0.20, 0.20, 0.18), mats["accent"], "Head", bevel=0.022),
        make_beveled_box((0, -0.10, 1.17), (0.14, 0.03, 0.045), mats["glow"], "Head", bevel=0.005),
        make_beveled_box((0.36, 0, 0.98), (0.21, 0.22, 0.20), mats["accent"], "Arm_L", bevel=0.025),
        make_beveled_box((-0.36, 0, 0.98), (0.21, 0.22, 0.20), mats["accent"], "Arm_R", bevel=0.025),
        make_beveled_box((0.38, 0, 0.62), (0.16, 0.18, 0.42), mats["skin"], "Arm_L", bevel=0.02),
        make_beveled_box((-0.38, 0, 0.62), (0.16, 0.18, 0.42), mats["skin"], "Arm_R", bevel=0.02),
        make_beveled_box((0.16, 0, 0.28), (0.18, 0.20, 0.56), mats["skin"], "Leg_L", bevel=0.02),
        make_beveled_box((-0.16, 0, 0.28), (0.18, 0.20, 0.56), mats["skin"], "Leg_R", bevel=0.02),
    ]
    assemble_skinned_mesh(arm, parts, "ConstructGolem")
    _standard_biped_monster_anims(arm, leg_bones=True)
    return export_glb(out_path, include_animations=True)


def build_winged_harpy(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Harpy",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.48), (0, 0, 0.94), "Root"),
            ("Head", (0, 0, 0.96), (0, 0, 1.18), "Spine"),
            ("Wing_L", (0.14, 0.04, 0.86), (0.64, 0.12, 1.06), "Spine"),
            ("Wing_R", (-0.14, 0.04, 0.86), (-0.64, 0.12, 1.06), "Spine"),
            ("Leg_L", (0.10, 0, 0.48), (0.10, 0, 0.0), "Root"),
            ("Leg_R", (-0.10, 0, 0.48), (-0.10, 0, 0.0), "Root"),
        ],
    )
    parts: List[RigPart] = [
        make_anatomical_loft([(0.48, 0.13, 0.10, 0.0, 0.0), (0.68, 0.11, 0.09, 0.0, 0.015), (0.84, 0.14, 0.10, 0.0, 0.028), (0.96, 0.10, 0.08, 0.0, 0.0)], 22, mats["skin"], "Spine"),
        make_pleated_skirt(0.54, 0.22, 0.14, 0.11, 0.22, 0.18, 12, mats["feather"], "Spine", pleat_amp=0.014),
        make_beveled_box((0, -0.13, 1.06), (0.048, 0.11, 0.05), mats["accent"], "Head", bevel=0.010, taper_top=0.35),
        make_hair_ribbon_strand([(-0.05, 0.0, 1.16), (-0.12, 0.08, 1.06), (-0.14, 0.12, 0.90)], [0.05, 0.05, 0.02], 0.016, mats["hair"], "Head"),
        make_hair_ribbon_strand([(0.05, 0.0, 1.16), (0.12, 0.08, 1.06), (0.14, 0.12, 0.90)], [0.05, 0.05, 0.02], 0.016, mats["hair"], "Head"),
        make_lathe([(0.042, 0.04), (0.048, 0.25), (0.068, 0.50)], 14, mats["accent"], "Leg_L", offset=(0.10, 0, 0)),
        make_lathe([(0.042, 0.04), (0.048, 0.25), (0.068, 0.50)], 14, mats["accent"], "Leg_R", offset=(-0.10, 0, 0)),
    ]
    parts += make_sculpted_monster_head((0, 0, 1.08), (0.095, 0.105, 0.102), snout_len=0.032, snout_w=0.36, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.022)
    _add_claws(parts, (0.10, 0, 0.03), "Leg_L", mats["bone"], mats["accent"], scale=0.80)
    _add_claws(parts, (-0.10, 0, 0.03), "Leg_R", mats["bone"], mats["accent"], scale=0.80)
    parts += make_wing(-1, (-0.14, 0.06, 0.86), 0.70, 0.62, mats["skin"], mats["feather"], "Wing_R", "Wing_R", feathered=True)
    parts += make_wing(1, (0.14, 0.06, 0.86), 0.70, 0.62, mats["skin"], mats["feather"], "Wing_L", "Wing_L", feathered=True)
    assemble_skinned_mesh(arm, parts, "WingedHarpy")
    author_nla_clip(arm, "idle", [(1, {"Wing_L": ((0, 0, 0), None), "Wing_R": ((0, 0, 0), None)}), (48, {"Spine": ((2.0, 0, 0), (0, 0, 0.025)), "Wing_L": ((8, 0, 0), None), "Wing_R": ((8, 0, 0), None)}), (96, {"Wing_L": ((0, 0, 0), None), "Wing_R": ((0, 0, 0), None)})])
    author_nla_clip(arm, "walk", [(1, {"Leg_L": ((-24, 0, 0), None), "Leg_R": ((22, 0, 0), None), "Wing_L": ((16, 0, 0), None), "Wing_R": ((16, 0, 0), None)}), (12, {"Leg_L": ((22, 0, 0), None), "Leg_R": ((-24, 0, 0), None), "Wing_L": ((-14, 0, 0), None), "Wing_R": ((-14, 0, 0), None)}), (24, {"Leg_L": ((-24, 0, 0), None), "Leg_R": ((22, 0, 0), None), "Wing_L": ((16, 0, 0), None), "Wing_R": ((16, 0, 0), None)})])
    author_nla_clip(arm, "attack_melee", [(1, {"Spine": ((0, 0, 0), None)}), (8, {"Spine": ((-16, 0, 0), None), "Wing_L": ((28, 0, 0), None), "Wing_R": ((28, 0, 0), None)}), (15, {"Spine": ((24, 0, 0), None)}), (24, {"Spine": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Wing_L": ((0, 0, 0), None)}), (10, {"Wing_L": ((34, 0, 0), None), "Wing_R": ((34, 0, 0), None)}), (24, {"Wing_L": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Spine": ((0, 0, 0), None)}), (6, {"Spine": ((-20, 0, 0), None)}), (16, {"Spine": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (18, {"Root": ((84, 0, 0), (0, 0, 0.12))})])
    return export_glb(out_path, include_animations=True)


def build_aquatic_leviathan(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Leviathan",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Spine", (0, 0, 0.36), (0, -0.08, 0.94), "Root"),
            ("Head", (0, -0.08, 0.96), (0, -0.34, 1.12), "Spine"),
            ("Arm_L", (0.20, 0, 0.80), (0.34, -0.14, 0.56), "Spine"),
            ("Arm_R", (-0.20, 0, 0.80), (-0.34, -0.14, 0.56), "Spine"),
        ],
    )
    parts: List[RigPart] = [
        make_tube([(0.24, 0.16, 0.08), (-0.24, 0.18, 0.10), (-0.18, -0.18, 0.16), (0.14, -0.16, 0.24), (0, 0, 0.42), (0, -0.04, 0.94)], [0.07, 0.10, 0.12, 0.14, 0.17, 0.16], 16, mats["chitin"], bone_names=["Root", "Spine"]),
        make_beveled_box((0, 0.06, 1.18), (0.035, 0.24, 0.24), mats["accent"], "Head", bevel=0.008, taper_top=0.45),
        make_beveled_box((-0.14, 0.02, 1.06), (0.03, 0.16, 0.14), mats["accent"], "Head", bevel=0.006, rot_deg=(0, 0, -28)),
        make_beveled_box((0.14, 0.02, 1.06), (0.03, 0.16, 0.14), mats["accent"], "Head", bevel=0.006, rot_deg=(0, 0, 28)),
        make_tube([(0.16, 0, 0.82), (0.32, -0.10, 0.72), (0.38, -0.22, 0.52)], [0.055, 0.036, 0.014], 12, mats["skin"], bone_names=["Arm_L"]),
        make_tube([(-0.16, 0, 0.82), (-0.32, -0.10, 0.72), (-0.38, -0.22, 0.52)], [0.055, 0.036, 0.014], 12, mats["skin"], bone_names=["Arm_R"]),
    ]
    parts += make_sculpted_monster_head((0, -0.18, 1.06), (0.12, 0.16, 0.095), snout_len=0.14, snout_w=0.48, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.026)
    _add_fangs(parts, (0.0, -0.28, 1.00), "Head", mats["bone"], count=4, spread_x=0.10, fang_len=0.026)
    assemble_skinned_mesh(arm, parts, "AquaticLeviathan")
    _standard_biped_monster_anims(arm, leg_bones=False)
    return export_glb(out_path, include_animations=True)


def build_brute_troll(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Brute",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.50), (0, -0.06, 0.96), "Root"),
            ("Head", (0, -0.08, 0.98), (0, -0.14, 1.22), "Spine"),
            ("Arm_L", (0.24, -0.02, 0.90), (0.28, -0.06, 0.44), "Spine"),
            ("Arm_R", (-0.24, -0.02, 0.90), (-0.28, -0.06, 0.44), "Spine"),
            ("Leg_L", (0.12, 0, 0.50), (0.12, 0, 0.0), "Root"),
            ("Leg_R", (-0.12, 0, 0.50), (-0.12, 0, 0.0), "Root"),
        ],
    )
    parts: List[RigPart] = [
        make_anatomical_loft([(0.48, 0.16, 0.12, 0.0, 0.0), (0.74, 0.22, 0.16, -0.02, 0.018), (0.96, 0.25, 0.17, -0.04, 0.024)], 22, mats["skin"], "Spine"),
        make_beveled_box((0, -0.04, 0.52), (0.34, 0.24, 0.16), mats["cloth"], "Spine", bevel=0.018),
        make_tube([(-0.10, -0.10, 1.12), (-0.24, -0.04, 1.17)], [0.024, 0.005], 10, mats["skin"], bone_names=["Head"]),
        make_tube([(0.10, -0.10, 1.12), (0.24, -0.04, 1.17)], [0.024, 0.005], 10, mats["skin"], bone_names=["Head"]),
        make_lathe([(0.052, 0.44), (0.072, 0.74), (0.078, 0.94)], 14, mats["skin"], "Arm_L", offset=(0.25, -0.04, 0)),
        make_lathe([(0.052, 0.44), (0.072, 0.74), (0.078, 0.94)], 14, mats["skin"], "Arm_R", offset=(-0.25, -0.04, 0)),
        make_beveled_box((-0.28, -0.28, 0.46), (0.06, 0.50, 0.09), mats["dark_steel"], "Arm_R", bevel=0.01),
        make_lathe([(0.068, 0.0), (0.082, 0.26), (0.096, 0.54)], 14, mats["leather"], "Leg_L", offset=(0.12, 0, 0)),
        make_lathe([(0.068, 0.0), (0.082, 0.26), (0.096, 0.54)], 14, mats["leather"], "Leg_R", offset=(-0.12, 0, 0)),
    ]
    parts += make_sculpted_monster_head((0, -0.12, 1.10), (0.118, 0.128, 0.118), snout_len=0.065, snout_w=0.48, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.032)
    _add_dorsal_spines(parts, [(0, 0.14, 0.90), (0, 0.14, 0.76), (0, 0.14, 0.62)], "Spine", mats["accent"], spine_h=0.06, back_tilt=0.04)
    assemble_skinned_mesh(arm, parts, "BruteTroll")
    _standard_biped_monster_anims(arm, leg_bones=True)
    return export_glb(out_path, include_animations=True)


def build_mimic_ooze(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Mimic",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Base", (0, 0, 0.22), (0, 0, 0.36), "Root"),
            ("Lid", (0, 0.18, 0.38), (0, -0.18, 0.42), "Base"),
        ],
    )
    parts: List[RigPart] = [
        make_beveled_box((0, 0, 0.18), (0.56, 0.40, 0.34), mats["wood"], "Base", bevel=0.018),
        make_beveled_box((0, 0, 0.20), (0.58, 0.42, 0.08), mats["dark_steel"], "Base", bevel=0.008),
        make_beveled_box((0, 0, 0.44), (0.56, 0.40, 0.18), mats["wood"], "Lid", bevel=0.025, taper_top=0.82),
        make_tube([(0, -0.05, 0.34), (0, -0.34, 0.28), (0.04, -0.48, 0.12)], [0.055, 0.042, 0.020], 7, mats["glow"], bone_names=["Base"]),
        make_icosphere((-0.14, -0.19, 0.46), (0.028, 0.02, 0.028), mats["glow"], "Lid", subdivs=1),
        make_icosphere((0.14, -0.19, 0.46), (0.028, 0.02, 0.028), mats["glow"], "Lid", subdivs=1),
    ]
    _add_fangs(parts, (0.0, -0.20, 0.37), "Lid", mats["bone"], count=6, spread_x=0.40, fang_len=0.045)
    _add_fangs(parts, (0.0, -0.20, 0.33), "Base", mats["bone"], count=6, spread_x=0.38, fang_len=0.042, pointing_down=False)
    assemble_skinned_mesh(arm, parts, "MimicOoze")
    author_nla_clip(arm, "idle", [(1, {"Lid": ((6, 0, 0), None)}), (24, {"Lid": ((18, 0, 0), None)}), (48, {"Lid": ((6, 0, 0), None)})])
    author_nla_clip(arm, "walk", [(1, {"Base": ((0, 0, 0), (0, 0, 0)), "Lid": ((22, 0, 0), None)}), (10, {"Base": ((0, 0, 0), (0, 0, 0.10)), "Lid": ((8, 0, 0), None)}), (20, {"Base": ((0, 0, 0), (0, 0, 0)), "Lid": ((22, 0, 0), None)})])
    author_nla_clip(arm, "attack_melee", [(1, {"Lid": ((8, 0, 0), None)}), (8, {"Lid": ((48, 0, 0), None)}), (14, {"Lid": ((2, 0, 0), None)}), (24, {"Lid": ((8, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Lid": ((12, 0, 0), None)}), (12, {"Lid": ((38, 0, 0), None)}), (24, {"Lid": ((12, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Base": ((0, 0, 0), None)}), (6, {"Base": ((-18, 0, 0), None)}), (16, {"Base": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (16, {"Lid": ((0, 0, 0), None), "Base": ((0, 0, 0), (0, 0, -0.05))})])
    return export_glb(out_path, include_animations=True)


def build_owlbear(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Owlbear",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Spine", (0, 0, 0.52), (0, -0.08, 1.02), "Root"),
            ("Head", (0, -0.10, 1.04), (0, -0.18, 1.32), "Spine"),
            ("Arm_L", (0.28, -0.02, 0.94), (0.34, -0.06, 0.42), "Spine"),
            ("Arm_R", (-0.28, -0.02, 0.94), (-0.34, -0.06, 0.42), "Spine"),
            ("Leg_L", (0.15, 0, 0.52), (0.15, 0, 0.0), "Root"),
            ("Leg_R", (-0.15, 0, 0.52), (-0.15, 0, 0.0), "Root"),
        ],
    )
    parts: List[RigPart] = [
        # Barrel-chested muscular ursine trunk + feathered shoulder mantle + overlapping limbs (zero floating gaps!)
        make_icosphere((0, 0.0, 0.78), (0.31, 0.25, 0.30), mats["skin"], "Spine", subdivs=3, noise_amp=0.012),
        make_icosphere((0, -0.02, 0.98), (0.30, 0.24, 0.15), mats["feather"], "Spine", subdivs=3, noise_amp=0.016),
        make_icosphere((0.26, -0.02, 0.94), (0.13, 0.12, 0.12), mats["feather"], "Arm_L", subdivs=2),
        make_icosphere((-0.26, -0.02, 0.94), (0.13, 0.12, 0.12), mats["feather"], "Arm_R", subdivs=2),
        make_beveled_box((0, -0.02, 0.52), (0.36, 0.26, 0.14), mats["leather"], "Spine", bevel=0.018),
        # Swept owl ear-tuft plumes + hooked predatory keratin raptor beak + lower mandible
        make_tube([(-0.09, -0.12, 1.24), (-0.18, -0.08, 1.36), (-0.25, -0.02, 1.46)], [0.042, 0.024, 0.006], 10, mats["feather"], bone_names=["Head"]),
        make_tube([(0.09, -0.12, 1.24), (0.18, -0.08, 1.36), (0.25, -0.02, 1.46)], [0.042, 0.024, 0.006], 10, mats["feather"], bone_names=["Head"]),
        make_tube([(0, -0.22, 1.15), (0, -0.32, 1.12), (0, -0.35, 1.07)], [0.044, 0.028, 0.008], 10, mats["bone"], bone_names=["Head"]),
        make_lathe([(0.075, 0.42), (0.11, 0.72), (0.12, 0.96)], 16, mats["feather"], "Arm_L", offset=(0.28, -0.02, 0)),
        make_lathe([(0.075, 0.42), (0.11, 0.72), (0.12, 0.96)], 16, mats["feather"], "Arm_R", offset=(-0.28, -0.02, 0)),
        make_lathe([(0.095, 0.0), (0.105, 0.28), (0.128, 0.58)], 16, mats["skin"], "Leg_L", offset=(0.15, 0, 0)),
        make_lathe([(0.095, 0.0), (0.105, 0.28), (0.128, 0.58)], 16, mats["skin"], "Leg_R", offset=(-0.15, 0, 0)),
    ]
    parts += make_sculpted_monster_head((0, -0.12, 1.16), (0.155, 0.145, 0.145), snout_len=0.055, snout_w=0.45, skin_mat=mats["feather"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.034)
    _add_claws(parts, (0.29, -0.06, 0.39), "Arm_L", mats["bone"], mats["feather"], scale=1.05)
    _add_claws(parts, (-0.29, -0.06, 0.39), "Arm_R", mats["bone"], mats["feather"], scale=1.05)
    _add_claws(parts, (0.15, -0.02, 0.03), "Leg_L", mats["bone"], mats["skin"], scale=0.95)
    _add_claws(parts, (-0.15, -0.02, 0.03), "Leg_R", mats["bone"], mats["skin"], scale=0.95)
    assemble_skinned_mesh(arm, parts, "Owlbear")
    _standard_biped_monster_anims(arm, leg_bones=True)
    return export_glb(out_path, include_animations=True)


def build_displacer_beast(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Displacer",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Body", (0, 0.14, 0.48), (0, -0.28, 0.52), "Root"),
            ("Head", (0, -0.32, 0.54), (0, -0.58, 0.56), "Body"),
            ("Leg_FL", (0.15, -0.24, 0.44), (0.15, -0.24, 0.0), "Root"),
            ("Leg_FR", (-0.15, -0.24, 0.44), (-0.15, -0.24, 0.0), "Root"),
            ("Leg_ML", (0.17, 0.02, 0.44), (0.17, 0.02, 0.0), "Root"),
            ("Leg_MR", (-0.17, 0.02, 0.44), (-0.17, 0.02, 0.0), "Root"),
            ("Leg_BL", (0.15, 0.26, 0.44), (0.15, 0.26, 0.0), "Root"),
            ("Leg_BR", (-0.15, 0.26, 0.44), (-0.15, 0.26, 0.0), "Root"),
            ("Tentacle_L", (0.14, -0.14, 0.62), (0.44, -0.18, 1.06), "Body"),
            ("Tentacle_R", (-0.14, -0.14, 0.62), (-0.44, -0.18, 1.06), "Body"),
            ("Tail", (0, 0.34, 0.50), (0, 0.82, 0.58), "Body"),
        ],
    )
    parts: List[RigPart] = [
        make_icosphere((0, 0.02, 0.48), (0.18, 0.38, 0.17), mats["skin"], "Body", subdivs=3),
        make_beveled_box((0, -0.02, 0.62), (0.12, 0.48, 0.07), mats["chitin"], "Body", bevel=0.016),
        make_lathe([(0.044, 0.0), (0.056, 0.22), (0.072, 0.46)], 12, mats["skin"], "Leg_FL", offset=(0.15, -0.24, 0)),
        make_lathe([(0.044, 0.0), (0.056, 0.22), (0.072, 0.46)], 12, mats["skin"], "Leg_FR", offset=(-0.15, -0.24, 0)),
        make_lathe([(0.042, 0.0), (0.054, 0.22), (0.068, 0.46)], 12, mats["skin"], "Leg_ML", offset=(0.17, 0.02, 0)),
        make_lathe([(0.042, 0.0), (0.054, 0.22), (0.068, 0.46)], 12, mats["skin"], "Leg_MR", offset=(-0.17, 0.02, 0)),
        make_lathe([(0.048, 0.0), (0.062, 0.22), (0.078, 0.46)], 12, mats["skin"], "Leg_BL", offset=(0.15, 0.26, 0)),
        make_lathe([(0.048, 0.0), (0.062, 0.22), (0.078, 0.46)], 12, mats["skin"], "Leg_BR", offset=(-0.15, 0.26, 0)),
        make_tube([(0.14, -0.14, 0.60), (0.34, -0.06, 0.88), (0.48, -0.24, 1.06), (0.40, -0.44, 0.94)], [0.048, 0.038, 0.032, 0.045], 12, mats["cloth"], bone_names=["Tentacle_L"]),
        make_tube([(-0.14, -0.14, 0.60), (-0.34, -0.06, 0.88), (-0.48, -0.24, 1.06), (-0.40, -0.44, 0.94)], [0.048, 0.038, 0.032, 0.045], 12, mats["cloth"], bone_names=["Tentacle_R"]),
        make_beveled_box((0.40, -0.48, 0.94), (0.09, 0.14, 0.05), mats["glow"], "Tentacle_L", bevel=0.010),
        make_beveled_box((-0.40, -0.48, 0.94), (0.09, 0.14, 0.05), mats["glow"], "Tentacle_R", bevel=0.010),
        make_tube([(0, 0.34, 0.50), (0, 0.60, 0.54), (0, 0.86, 0.62)], [0.045, 0.030, 0.015], 10, mats["skin"], bone_names=["Tail"]),
    ]
    parts += make_sculpted_monster_head((0, -0.47, 0.56), (0.105, 0.125, 0.090), snout_len=0.11, snout_w=0.42, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.022)
    _add_fangs(parts, (0.0, -0.60, 0.50), "Head", mats["bone"], count=4, spread_x=0.06, fang_len=0.025)
    assemble_skinned_mesh(arm, parts, "DisplacerBeast")
    author_nla_clip(arm, "idle", [(1, {"Body": ((0, 0, 0), (0, 0, 0)), "Tentacle_L": ((0, 0, 4), None), "Tentacle_R": ((0, 0, -4), None), "Tail": ((0, 0, 6), None)}), (52, {"Body": ((2.0, 0, 0), (0, 0, -0.010)), "Tentacle_L": ((7, 5, -7), None), "Tentacle_R": ((-7, -5, 7), None), "Tail": ((0, 0, -6), None)}), (104, {"Body": ((0, 0, 0), (0, 0, 0)), "Tentacle_L": ((0, 0, 4), None), "Tentacle_R": ((0, 0, -4), None), "Tail": ((0, 0, 6), None)})])
    author_nla_clip(arm, "walk", [(1, {"Leg_FL": ((-24, 0, 0), None), "Leg_MR": ((-22, 0, 0), None), "Leg_BL": ((-24, 0, 0), None), "Leg_FR": ((22, 0, 0), None), "Leg_ML": ((20, 0, 0), None), "Leg_BR": ((22, 0, 0), None)}), (12, {"Leg_FL": ((22, 0, 0), None), "Leg_MR": ((20, 0, 0), None), "Leg_BL": ((22, 0, 0), None), "Leg_FR": ((-24, 0, 0), None), "Leg_ML": ((-22, 0, 0), None), "Leg_BR": ((-24, 0, 0), None)}), (24, {"Leg_FL": ((-24, 0, 0), None), "Leg_MR": ((-22, 0, 0), None), "Leg_BL": ((-24, 0, 0), None), "Leg_FR": ((22, 0, 0), None), "Leg_ML": ((20, 0, 0), None), "Leg_BR": ((22, 0, 0), None)})])
    author_nla_clip(arm, "attack_melee", [(1, {"Tentacle_L": ((0, 0, 0), None), "Tentacle_R": ((0, 0, 0), None)}), (8, {"Body": ((-16, 0, 0), None), "Tentacle_L": ((-35, 0, -18), None), "Tentacle_R": ((-35, 0, 18), None)}), (14, {"Body": ((20, 0, 0), (0, -0.10, 0)), "Tentacle_L": ((54, 0, 14), None), "Tentacle_R": ((54, 0, -14), None)}), (24, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Tentacle_L": ((0, 0, 0), None)}), (12, {"Body": ((-10, 0, 0), (0, 0, 0.05)), "Tentacle_L": ((-28, 0, -24), None), "Tentacle_R": ((-28, 0, 24), None)}), (24, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Body": ((0, 0, 0), None)}), (6, {"Body": ((-18, 0, 12), None), "Tentacle_L": ((22, 0, 0), None)}), (16, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (16, {"Root": ((0, 82, 0), (0, 0, 0.14))})])
    return export_glb(out_path, include_animations=True)


def build_gelatinous_cube(out_path: str) -> int:
    reset_scene()
    bank = MaterialBank()
    mats = make_semantic_materials(bank)
    mats["gelatin"] = bank.get("MatGelatin", (0.18, 0.78, 0.62), roughness=0.14, metallic=0.06, emit_rgb=(0.14, 0.75, 0.56), emit_strength=0.45, alpha=0.56)
    arm = create_armature(
        "Arm_GelatinousCube",
        [("Root", (0, 0, 0), (0, 0, 0.16), None), ("CubeBody", (0, 0, 0.36), (0, 0, 0.76), "Root"), ("Debris", (0, 0, 0.42), (0, 0, 0.58), "CubeBody")],
    )
    parts: List[RigPart] = [
        make_beveled_box((0, 0, 0.39), (0.76, 0.76, 0.76), mats["gelatin"], "CubeBody", bevel=0.045),
        make_icosphere((0, 0, 0.40), (0.18, 0.18, 0.18), mats["glow"], "CubeBody", subdivs=1, noise_amp=0.025),
        make_icosphere((-0.11, -0.08, 0.48), (0.095, 0.105, 0.10), mats["bone"], "Debris", subdivs=1, rot_deg=(18, -14, 24)),
        make_beveled_box((0.12, 0.08, 0.36), (0.055, 0.44, 0.022), mats["steel"], "Debris", bevel=0.004, rot_deg=(28, 18, 42)),
        make_beveled_box((0.02, -0.02, 0.28), (0.16, 0.04, 0.03), mats["dark_steel"], "Debris", bevel=0.004, rot_deg=(28, 18, 42)),
    ]
    assemble_skinned_mesh(arm, parts, "GelatinousCube")
    author_nla_clip(arm, "idle", [(1, {"CubeBody": ((0, 0, 0), (0, 0, 0)), "Debris": ((0, 0, 0), (0, 0, 0))}), (52, {"CubeBody": ((2.0, -1.5, 0), (0, 0, 0.012)), "Debris": ((6, 8, 4), (0, 0, 0.018))}), (104, {"CubeBody": ((0, 0, 0), (0, 0, 0)), "Debris": ((0, 0, 0), (0, 0, 0))})])
    author_nla_clip(arm, "walk", [(1, {"CubeBody": ((0, 0, 0), (0, 0, 0))}), (10, {"CubeBody": ((10, 0, 0), (0, -0.04, 0.09)), "Debris": ((8, 0, 12), None)}), (20, {"CubeBody": ((0, 0, 0), (0, 0, 0))})])
    author_nla_clip(arm, "attack_melee", [(1, {"CubeBody": ((0, 0, 0), None)}), (8, {"CubeBody": ((-12, 0, 0), (0, 0.06, 0.04))}), (14, {"CubeBody": ((22, 0, 0), (0, -0.18, 0))}), (24, {"CubeBody": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Debris": ((0, 0, 0), None)}), (12, {"CubeBody": ((0, 0, 12), (0, 0, 0.06)), "Debris": ((24, 32, 0), (0, 0, 0.08))}), (24, {"Debris": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"CubeBody": ((0, 0, 0), None)}), (6, {"CubeBody": ((-16, 12, 0), (0, 0.06, -0.03))}), (16, {"CubeBody": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (18, {"CubeBody": ((0, 0, 0), (0, 0, -0.26))})])
    return export_glb(out_path, include_animations=True)


def build_ancient_treant(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Treant",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.56), (0, 0, 1.12), "Root"),
            ("Head", (0, 0, 1.12), (0, -0.06, 1.42), "Spine"),
            ("Arm_L", (0.28, 0, 1.02), (0.44, -0.06, 0.54), "Spine"),
            ("Arm_R", (-0.28, 0, 1.02), (-0.44, -0.06, 0.54), "Spine"),
            ("Leg_L", (0.14, 0, 0.56), (0.18, 0, 0.0), "Root"),
            ("Leg_R", (-0.14, 0, 0.56), (-0.18, 0, 0.0), "Root"),
        ],
    )
    parts: List[RigPart] = [
        make_lathe([(0.20, 0.52), (0.24, 0.78), (0.26, 1.08), (0.18, 1.24)], 18, mats["wood"], "Spine", scale_xy=(1.08, 0.92)),
        make_tube([(0.14, 0, 0.56), (0.16, -0.04, 0.28), (0.20, -0.06, 0.0)], [0.10, 0.11, 0.12], 12, mats["wood"], bone_names=["Leg_L"]),
        make_tube([(-0.14, 0, 0.56), (-0.16, -0.04, 0.28), (-0.20, -0.06, 0.0)], [0.10, 0.11, 0.12], 12, mats["wood"], bone_names=["Leg_R"]),
        make_tube([(-0.10, 0.02, 1.34), (-0.26, 0.06, 1.56)], [0.055, 0.022], 10, mats["wood"], bone_names=["Head"]),
        make_tube([(0.10, 0.02, 1.34), (0.26, 0.06, 1.56)], [0.055, 0.022], 10, mats["wood"], bone_names=["Head"]),
        make_icosphere((0, 0.04, 1.54), (0.34, 0.28, 0.20), mats["feather"], "Head", subdivs=3, noise_amp=0.034),
        make_icosphere((0.28, 0.02, 1.14), (0.18, 0.16, 0.14), mats["cloth"], "Spine", subdivs=2, noise_amp=0.024),
        make_icosphere((-0.28, 0.02, 1.14), (0.18, 0.16, 0.14), mats["cloth"], "Spine", subdivs=2, noise_amp=0.024),
        make_tube([(0.24, 0, 1.00), (0.36, -0.04, 0.78), (0.42, -0.10, 0.48)], [0.085, 0.070, 0.052], 12, mats["wood"], bone_names=["Arm_L"]),
        make_tube([(-0.24, 0, 1.00), (-0.36, -0.04, 0.78), (-0.42, -0.10, 0.48)], [0.085, 0.070, 0.052], 12, mats["wood"], bone_names=["Arm_R"]),
    ]
    parts += make_sculpted_monster_head((0, -0.06, 1.26), (0.13, 0.125, 0.135), snout_len=0.032, snout_w=0.42, skin_mat=mats["wood"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.032)
    assemble_skinned_mesh(arm, parts, "AncientTreant")
    _standard_biped_monster_anims(arm, leg_bones=True)
    return export_glb(out_path, include_animations=True)


def build_hydra_serpent(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Hydra",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Body", (0, 0.08, 0.44), (0, -0.22, 0.56), "Root"),
            ("Neck_C", (0, -0.20, 0.58), (0, -0.36, 0.96), "Body"),
            ("Head_C", (0, -0.36, 0.96), (0, -0.58, 1.02), "Neck_C"),
            ("Neck_L", (0.14, -0.18, 0.56), (0.28, -0.32, 0.90), "Body"),
            ("Head_L", (0.28, -0.32, 0.90), (0.36, -0.52, 0.94), "Neck_L"),
            ("Neck_R", (-0.14, -0.18, 0.56), (-0.28, -0.32, 0.90), "Body"),
            ("Head_R", (-0.28, -0.32, 0.90), (-0.36, -0.52, 0.94), "Neck_R"),
            ("Tail", (0, 0.24, 0.44), (0, 0.88, 0.26), "Root"),
        ],
    )
    parts: List[RigPart] = [
        make_icosphere((0, 0.04, 0.44), (0.28, 0.34, 0.21), mats["skin"], "Body", subdivs=3, noise_amp=0.010),
        make_beveled_box((0, -0.02, 0.34), (0.30, 0.42, 0.10), mats["chitin"], "Body", bevel=0.018),
        make_lathe([(0.068, 0.04), (0.085, 0.20), (0.11, 0.42)], 13, mats["skin"], "Root", offset=(-0.24, -0.14, 0)),
        make_lathe([(0.068, 0.04), (0.085, 0.20), (0.11, 0.42)], 13, mats["skin"], "Root", offset=(0.24, -0.14, 0)),
        make_lathe([(0.072, 0.04), (0.09, 0.20), (0.12, 0.42)], 13, mats["skin"], "Root", offset=(-0.24, 0.20, 0)),
        make_lathe([(0.072, 0.04), (0.09, 0.20), (0.12, 0.42)], 13, mats["skin"], "Root", offset=(0.24, 0.20, 0)),
        make_tube([(0, 0.26, 0.42), (0, 0.60, 0.32), (0, 0.96, 0.24)], [0.13, 0.08, 0.024], 12, mats["skin"], bone_names=["Tail"]),
    ]
    for px, py in ((-0.24, -0.14), (0.24, -0.14), (-0.24, 0.20), (0.24, 0.20)):
        _add_claws(parts, (px, py, 0.04), "Root", mats["bone"], mats["chitin"], scale=0.85)
    head_specs = [
        ("Neck_C", "Head_C", (0.0, -0.20, 0.56), (0.0, -0.36, 0.96), (0.0, -0.50, 0.98)),
        ("Neck_L", "Head_L", (0.12, -0.18, 0.54), (0.28, -0.32, 0.88), (0.34, -0.44, 0.90)),
        ("Neck_R", "Head_R", (-0.12, -0.18, 0.54), (-0.28, -0.32, 0.88), (-0.34, -0.44, 0.90)),
    ]
    for nb, hb, p0, p1, hc in head_specs:
        parts.append(make_tube([p0, p1], [0.095, 0.072], 12, mats["skin"], bone_names=[nb]))
        parts += make_sculpted_monster_head(hc, (0.085, 0.115, 0.068), snout_len=0.11, snout_w=0.45, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a=hb, pupil_mat=mats["eye_pupil"], brow_heavy=0.024)
        parts.append(make_beveled_box((hc[0], hc[1] + 0.04, hc[2] + 0.08), (0.04, 0.14, 0.05), mats["accent"], hb, bevel=0.010))
        _add_fangs(parts, (hc[0], hc[1] - 0.12, hc[2] - 0.04), hb, mats["bone"], count=3, spread_x=0.05, fang_len=0.024)

    assemble_skinned_mesh(arm, parts, "HydraSerpent")
    author_nla_clip(arm, "idle", [(1, {"Neck_C": ((0, 0, 0), None), "Neck_L": ((0, 0, 4), None), "Neck_R": ((0, 0, -4), None), "Tail": ((0, 0, 4), None)}), (54, {"Neck_C": ((3.5, 0, 0), None), "Neck_L": ((-5, 0, -5), None), "Neck_R": ((6, 0, 5), None), "Tail": ((0, 0, -5), None)}), (108, {"Neck_C": ((0, 0, 0), None), "Neck_L": ((0, 0, 4), None), "Neck_R": ((0, 0, -4), None), "Tail": ((0, 0, 4), None)})])
    author_nla_clip(arm, "walk", [(1, {"Body": ((4, 0, -5), (0, 0, 0.02)), "Neck_L": ((10, 0, 0), None), "Neck_R": ((-10, 0, 0), None)}), (12, {"Body": ((4, 0, 5), (0, 0, 0.05)), "Neck_L": ((-10, 0, 0), None), "Neck_R": ((10, 0, 0), None)}), (24, {"Body": ((4, 0, -5), (0, 0, 0.02))})])
    author_nla_clip(arm, "attack_melee", [(1, {"Neck_C": ((0, 0, 0), None)}), (8, {"Neck_C": ((-22, 0, 0), None), "Neck_L": ((-18, 0, 12), None), "Neck_R": ((-18, 0, -12), None)}), (14, {"Body": ((16, 0, 0), (0, -0.08, 0)), "Neck_C": ((34, 0, 0), None), "Neck_L": ((26, 0, -10), None), "Neck_R": ((26, 0, 10), None)}), (25, {"Neck_C": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Neck_C": ((0, 0, 0), None)}), (11, {"Body": ((-12, 0, 0), None), "Neck_C": ((-24, 0, 0), None), "Neck_L": ((-24, 0, -14), None), "Neck_R": ((-24, 0, 14), None)}), (24, {"Neck_C": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Body": ((0, 0, 0), None)}), (6, {"Body": ((-16, 0, 10), None), "Neck_C": ((-20, 0, -12), None)}), (16, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (18, {"Root": ((82, 0, 0), (0, 0, 0.14))})])
    return export_glb(out_path, include_animations=True)


def build_dire_wolf(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_DireWolf",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Body", (0, 0.12, 0.48), (0, -0.30, 0.54), "Root"),
            ("Head", (0, -0.32, 0.56), (0, -0.62, 0.60), "Body"),
            ("Leg_FL", (0.14, -0.22, 0.44), (0.14, -0.22, 0.0), "Root"),
            ("Leg_FR", (-0.14, -0.22, 0.44), (-0.14, -0.22, 0.0), "Root"),
            ("Leg_BL", (0.14, 0.24, 0.44), (0.14, 0.24, 0.0), "Root"),
            ("Leg_BR", (-0.14, 0.24, 0.44), (-0.14, 0.24, 0.0), "Root"),
            ("Tail", (0, 0.34, 0.52), (0, 0.78, 0.62), "Body"),
        ],
    )
    parts: List[RigPart] = [
        make_icosphere((0, 0.02, 0.48), (0.17, 0.36, 0.18), mats["skin"], "Body", subdivs=3),
        make_icosphere((0, -0.22, 0.56), (0.21, 0.17, 0.20), mats["hair"], "Body", subdivs=3, noise_amp=0.020),
        make_tube([(-0.06, -0.38, 0.67), (-0.10, -0.32, 0.80)], [0.025, 0.005], 10, mats["hair"], bone_names=["Head"]),
        make_tube([(0.06, -0.38, 0.67), (0.10, -0.32, 0.80)], [0.025, 0.005], 10, mats["hair"], bone_names=["Head"]),
        make_lathe([(0.044, 0.04), (0.056, 0.22), (0.078, 0.46)], 13, mats["skin"], "Leg_FL", offset=(0.14, -0.22, 0)),
        make_lathe([(0.044, 0.04), (0.056, 0.22), (0.078, 0.46)], 13, mats["skin"], "Leg_FR", offset=(-0.14, -0.22, 0)),
        make_lathe([(0.048, 0.04), (0.062, 0.22), (0.086, 0.46)], 13, mats["skin"], "Leg_BL", offset=(0.14, 0.24, 0)),
        make_lathe([(0.048, 0.04), (0.062, 0.22), (0.086, 0.46)], 13, mats["skin"], "Leg_BR", offset=(-0.14, 0.24, 0)),
        make_tube([(0, 0.34, 0.50), (0, 0.58, 0.58), (0, 0.82, 0.64)], [0.068, 0.052, 0.018], 12, mats["hair"], bone_names=["Tail"]),
    ]
    parts += make_sculpted_monster_head((0, -0.45, 0.58), (0.095, 0.125, 0.088), snout_len=0.16, snout_w=0.40, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.022)
    _add_fangs(parts, (0.0, -0.66, 0.51), "Head", mats["bone"], count=4, spread_x=0.055, fang_len=0.024)
    for leg_b, lx, ly in (("Leg_FL", 0.14, -0.22), ("Leg_FR", -0.14, -0.22), ("Leg_BL", 0.14, 0.24), ("Leg_BR", -0.14, 0.24)):
        _add_claws(parts, (lx, ly, 0.03), leg_b, mats["bone"], mats["skin"], scale=0.75)
    assemble_skinned_mesh(arm, parts, "DireWolf")
    _quadruped_anims(arm)
    return export_glb(out_path, include_animations=True)


def build_basilisk_lizard(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Basilisk",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Body", (0, 0.10, 0.34), (0, -0.26, 0.38), "Root"),
            ("Head", (0, -0.28, 0.38), (0, -0.58, 0.40), "Body"),
            ("Legs_L", (0.20, 0, 0.32), (0.42, 0, 0.0), "Root"),
            ("Legs_R", (-0.20, 0, 0.32), (-0.42, 0, 0.0), "Root"),
            ("Tail", (0, 0.30, 0.32), (0, 0.90, 0.20), "Body"),
        ],
    )
    parts: List[RigPart] = [
        make_icosphere((0, 0.02, 0.34), (0.25, 0.38, 0.16), mats["chitin"], "Body", subdivs=3, noise_amp=0.012),
        make_tube([(0, 0.32, 0.32), (0, 0.64, 0.24), (0, 0.96, 0.18)], [0.11, 0.065, 0.02], 12, mats["chitin"], bone_names=["Tail"]),
    ]
    parts += make_sculpted_monster_head((0, -0.44, 0.38), (0.125, 0.155, 0.085), snout_len=0.14, snout_w=0.45, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.024)
    _add_dorsal_spines(parts, [(0, -0.22, 0.46), (0, -0.06, 0.48), (0, 0.10, 0.48), (0, 0.26, 0.45)], "Body", mats["accent"], spine_h=0.08, back_tilt=0.03)
    for y_off in (-0.20, 0.02, 0.24):
        for sx, bone in ((-1.0, "Legs_R"), (1.0, "Legs_L")):
            parts.append(make_tube([(sx * 0.18, y_off, 0.32), (sx * 0.32, y_off, 0.26), (sx * 0.36, y_off, 0.0)], [0.055, 0.045, 0.032], 6, mats["chitin"], bone_names=[bone]))

    assemble_skinned_mesh(arm, parts, "BasiliskLizard")
    author_nla_clip(arm, "idle", [(1, {"Body": ((0, 0, 0), None), "Tail": ((0, 0, 4), None)}), (54, {"Body": ((1.5, 0, 0), (0, 0, -0.008)), "Head": ((0, 0, 4), None), "Tail": ((0, 0, -5), None)}), (108, {"Body": ((0, 0, 0), None), "Tail": ((0, 0, 4), None)})])
    author_nla_clip(arm, "walk", [(1, {"Legs_L": ((8, 0, 12), None), "Legs_R": ((-8, 0, -12), None), "Tail": ((0, 0, -10), None)}), (11, {"Legs_L": ((-8, 0, -12), None), "Legs_R": ((8, 0, 12), None), "Tail": ((0, 0, 10), None)}), (22, {"Legs_L": ((8, 0, 12), None), "Legs_R": ((-8, 0, -12), None), "Tail": ((0, 0, -10), None)})])
    author_nla_clip(arm, "attack_melee", [(1, {"Body": ((0, 0, 0), None)}), (8, {"Body": ((-14, 0, 0), None)}), (14, {"Body": ((18, 0, 0), (0, -0.14, 0)), "Head": ((18, 0, 0), None)}), (24, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Head": ((0, 0, 0), None)}), (12, {"Body": ((-12, 0, 0), None), "Head": ((-22, 0, 0), None)}), (24, {"Head": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Body": ((0, 0, 0), None)}), (6, {"Body": ((-16, 0, 8), None)}), (16, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (16, {"Root": ((0, 170, 0), (0, 0, 0.24))})])
    return export_glb(out_path, include_animations=True)


def build_lich_wraith(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_LichWraith",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.44), (0, 0, 0.96), "Root"),
            ("Head", (0, 0, 0.98), (0, 0, 1.24), "Spine"),
            ("Arm_L", (0.20, 0, 0.90), (0.24, -0.06, 0.56), "Spine"),
            ("Arm_R", (-0.20, 0, 0.90), (-0.24, -0.06, 0.56), "Spine"),
            ("Phylactery", (0, 0.10, 0.94), (0, 0.10, 1.22), "Spine"),
        ],
    )
    parts: List[RigPart] = [
        # Continuous overlapping lich burial robes + OPEN front chest coat exposing spine & ivory ribs!
        make_pleated_skirt(0.60, 0.06, 0.14, 0.12, 0.25, 0.20, 14, mats["cloth"], "Spine", pleat_amp=0.015),
        make_lathe([(0.15, 0.54), (0.145, 0.62), (0.11, 0.66)], 20, mats["cloth"], "Spine"),
        make_open_cowl(
            [(0.145, 0.60, 38.0), (0.160, 0.78, 42.0), (0.158, 0.92, 42.0), (0.125, 0.98, 48.0), (0.165, 1.06, 62.0), (0.190, 1.15, 68.0)],
            24,
            mats["cloth"],
            "Spine",
            scale_xy=(1.04, 1.06),
            wall_thickness=0.015,
        ),
        make_open_cowl(
            [(0.128, 0.96, 52.0), (0.172, 1.05, 64.0), (0.198, 1.15, 70.0)],
            22,
            mats["accent"],
            "Spine",
            scale_xy=(1.08, 1.14),
            wall_thickness=0.014,
        ),
        # Exposed necrotic vertebral column & 4 curved ivory ribs visible right through the open coat!
        make_lathe([(0.028, 0.60), (0.036, 0.80), (0.030, 1.02)], 12, mats["bone"], "Spine"),
        make_tube([(-0.115, -0.02, 0.91), (-0.095, -0.095, 0.91), (0.0, -0.105, 0.91), (0.095, -0.095, 0.91), (0.115, -0.02, 0.91)], [0.014] * 5, 8, mats["bone"], bone_names=["Spine"]),
        make_tube([(-0.110, -0.02, 0.85), (-0.090, -0.095, 0.85), (0.0, -0.105, 0.85), (0.090, -0.095, 0.85), (0.110, -0.02, 0.85)], [0.013] * 5, 8, mats["bone"], bone_names=["Spine"]),
        make_tube([(-0.100, -0.02, 0.79), (-0.082, -0.090, 0.79), (0.0, -0.100, 0.79), (0.082, -0.090, 0.79), (0.100, -0.02, 0.79)], [0.013] * 5, 8, mats["bone"], bone_names=["Spine"]),
        make_tube([(-0.088, -0.02, 0.73), (-0.072, -0.082, 0.73), (0.0, -0.092, 0.73), (0.072, -0.082, 0.73), (0.088, -0.02, 0.73)], [0.012] * 5, 8, mats["bone"], bone_names=["Spine"]),
        # Connected shoulder pauldrons & sleeves bridging shoulders smoothly (no floating sausages!)
        make_icosphere((0.18, 0.0, 0.91), (0.068, 0.064, 0.060), mats["accent"], "Spine", subdivs=2),
        make_icosphere((-0.18, 0.0, 0.91), (0.068, 0.064, 0.060), mats["accent"], "Spine", subdivs=2),
        # Lich filigree crown + spires
        make_lathe([(0.105, 1.16), (0.125, 1.25)], 16, mats["accent"], "Head"),
        make_beveled_box((-0.075, 0, 1.30), (0.035, 0.035, 0.14), mats["accent"], "Head", bevel=0.005, taper_top=0.3),
        make_beveled_box((0.075, 0, 1.30), (0.035, 0.035, 0.14), mats["accent"], "Head", bevel=0.005, taper_top=0.3),
        make_lathe([(0.042, 0.56), (0.048, 0.76), (0.038, 0.92)], 14, mats["cloth"], "Arm_L", offset=(0.19, -0.01, 0)),
        make_lathe([(0.042, 0.56), (0.048, 0.76), (0.038, 0.92)], 14, mats["cloth"], "Arm_R", offset=(-0.19, -0.01, 0)),
        make_lathe([(0.022, 0.12), (0.024, 1.24)], 12, mats["dark_steel"], "Arm_R", offset=(-0.24, -0.08, 0)),
        make_icosphere((-0.24, -0.08, 1.30), (0.055, 0.055, 0.065), mats["glow"], "Arm_R", subdivs=2),
        make_icosphere((0.0, 0.24, 1.18), (0.045, 0.045, 0.075), mats["glow"], "Phylactery", subdivs=2),
        make_icosphere((-0.22, 0.14, 1.06), (0.040, 0.040, 0.068), mats["glow"], "Phylactery", subdivs=2),
        make_icosphere((0.22, 0.14, 1.06), (0.040, 0.040, 0.068), mats["glow"], "Phylactery", subdivs=2),
    ]
    parts += make_sculpted_monster_head((0, -0.01, 1.11), (0.092, 0.104, 0.104), snout_len=0.025, snout_w=0.38, skin_mat=mats["bone"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.028)
    _add_claws(parts, (0.20, -0.04, 0.55), "Arm_L", mats["bone"], mats["bone"], scale=0.72)
    assemble_skinned_mesh(arm, parts, "LichWraith")
    author_nla_clip(arm, "idle", [(1, {"Spine": ((2, 0, 0), (0, 0, 0)), "Phylactery": ((0, 0, 0), None)}), (54, {"Spine": ((4.5, 0, 0), (0, 0, 0.032)), "Phylactery": ((0, 0, 180), None)}), (108, {"Spine": ((2, 0, 0), (0, 0, 0)), "Phylactery": ((0, 0, 360), None)})])
    author_nla_clip(arm, "walk", [(1, {"Spine": ((12, 0, 0), (0, 0, 0.06)), "Phylactery": ((0, 0, 0), None)}), (12, {"Spine": ((14, 0, 0), (0, 0, 0.12)), "Phylactery": ((0, 0, 180), None)}), (24, {"Spine": ((12, 0, 0), (0, 0, 0.06)), "Phylactery": ((0, 0, 360), None)})])
    author_nla_clip(arm, "attack_melee", [(1, {"Arm_R": ((-15, 0, -12), None)}), (8, {"Spine": ((-16, 0, -12), None), "Arm_R": ((-110, 0, -20), None)}), (14, {"Spine": ((24, 0, 18), None), "Arm_R": ((-22, 0, 12), None)}), (25, {"Arm_R": ((-15, 0, -12), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Spine": ((0, 0, 0), None)}), (10, {"Spine": ((-14, 0, 0), (0, 0, 0.10)), "Arm_R": ((-95, 0, -24), None), "Arm_L": ((-95, 0, 24), None), "Phylactery": ((0, 0, 180), None)}), (24, {"Spine": ((0, 0, 0), None), "Phylactery": ((0, 0, 360), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Spine": ((0, 0, 0), None)}), (6, {"Spine": ((-24, 0, 8), None)}), (16, {"Spine": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (18, {"Root": ((84, 0, 0), (0, 0, 0.08))})])
    return export_glb(out_path, include_animations=True)


# =====================================================================
# 6 DEDICATED NEW BG3-INSPIRED CREATURE RIGS
# =====================================================================

def build_intellect_devourer(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_IntellectDevourer",
        [
            ("Root", (0, 0, 0), (0, 0, 0.12), None),
            ("Body", (0, 0, 0.36), (0, -0.18, 0.42), "Root"),
            ("Head", (0, -0.16, 0.42), (0, -0.32, 0.44), "Body"),
            ("Leg_FL", (0.14, -0.16, 0.34), (0.24, -0.24, 0.0), "Root"),
            ("Leg_FR", (-0.14, -0.16, 0.34), (-0.24, -0.24, 0.0), "Root"),
            ("Leg_BL", (0.14, 0.16, 0.34), (0.24, 0.24, 0.0), "Root"),
            ("Leg_BR", (-0.14, 0.16, 0.34), (-0.24, 0.24, 0.0), "Root"),
            ("Tail", (0, 0.22, 0.36), (0, 0.38, 0.26), "Body"),
        ],
    )
    parts: List[RigPart] = [
        # Left & right deeply furrowed cerebral hemispheres + glistening stem ridge
        make_icosphere((-0.09, -0.02, 0.42), (0.14, 0.24, 0.17), mats["skin"], "Body", subdivs=3, noise_amp=0.022, noise_seed=3),
        make_icosphere((0.09, -0.02, 0.42), (0.14, 0.24, 0.17), mats["skin"], "Body", subdivs=3, noise_amp=0.022, noise_seed=9),
        make_tube([(0, -0.18, 0.36), (0, 0.05, 0.34), (0, 0.24, 0.30)], [0.06, 0.08, 0.04], 12, mats["cloth"], bone_names=["Body"]),
        make_icosphere((0, -0.22, 0.42), (0.045, 0.035, 0.04), mats["glow"], "Head", subdivs=2),
        make_tube([(0, 0.22, 0.36), (0, 0.34, 0.28)], [0.042, 0.015], 8, mats["cloth"], bone_names=["Tail"]),
    ]
    # 4 splayed feline-insectoid clawed legs grounded at z = 0
    for leg_b, x_s, y_s in (("Leg_FL", 1.0, -1.0), ("Leg_FR", -1.0, -1.0), ("Leg_BL", 1.0, 1.0), ("Leg_BR", -1.0, 1.0)):
        parts.append(
            make_tube(
                [(x_s * 0.12, y_s * 0.14, 0.34), (x_s * 0.24, y_s * 0.22, 0.42), (x_s * 0.24, y_s * 0.24, 0.03)],
                [0.036, 0.028, 0.018],
                6,
                mats["cloth"],
                bone_names=[leg_b],
            )
        )
        _add_claws(parts, (x_s * 0.24, y_s * 0.24, 0.03), leg_b, mats["bone"], mats["skin"], scale=0.72)

    assemble_skinned_mesh(arm, parts, "IntellectDevourer")
    _quadruped_anims(arm)
    return export_glb(out_path, include_animations=True)


def build_gnoll_warrior(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Gnoll",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.54), (0, -0.10, 0.98), "Root"),
            ("Head", (0, -0.12, 0.98), (0, -0.34, 1.16), "Spine"),
            ("Arm_L", (0.22, -0.06, 0.92), (0.24, -0.08, 0.50), "Spine"),
            ("Arm_R", (-0.22, -0.06, 0.92), (-0.24, -0.08, 0.50), "Spine"),
            ("Leg_L", (0.11, 0, 0.54), (0.11, 0, 0.0), "Root"),
            ("Leg_R", (-0.11, 0, 0.54), (-0.11, 0, 0.0), "Root"),
        ],
    )
    parts: List[RigPart] = [
        # Hunched canine-predator chest & bone/hide armor
        make_anatomical_loft([(0.54, 0.14, 0.10, 0.0, 0.0), (0.76, 0.19, 0.13, -0.04, 0.020), (0.96, 0.21, 0.14, -0.08, 0.018)], 22, mats["skin"], "Spine"),
        make_beveled_box((0, -0.08, 0.78), (0.30, 0.20, 0.22), mats["leather"], "Spine", bevel=0.018),
        make_pleated_skirt(0.56, 0.34, 0.15, 0.12, 0.19, 0.15, 11, mats["cloth"], "Spine", pleat_amp=0.012),
        make_icosphere((-0.09, -0.12, 1.18), (0.032, 0.025, 0.048), mats["skin"], "Head", subdivs=2),
        make_icosphere((0.09, -0.12, 1.18), (0.032, 0.025, 0.048), mats["skin"], "Head", subdivs=2),
        # Bone skull pauldron + limbs + jagged notched cleaver
        make_icosphere((-0.23, -0.06, 0.94), (0.085, 0.08, 0.075), mats["bone"], "Arm_R", subdivs=2),
        make_lathe([(0.044, 0.50), (0.058, 0.90)], 14, mats["skin"], "Arm_L", offset=(0.21, -0.06, 0)),
        make_lathe([(0.044, 0.50), (0.058, 0.90)], 14, mats["skin"], "Arm_R", offset=(-0.21, -0.06, 0)),
        make_beveled_box((-0.24, -0.28, 0.50), (0.048, 0.48, 0.072), mats["dark_steel"], "Arm_R", bevel=0.008),
        make_lathe([(0.052, 0.0), (0.068, 0.28), (0.082, 0.56)], 14, mats["skin"], "Leg_L", offset=(0.11, 0, 0)),
        make_lathe([(0.052, 0.0), (0.068, 0.28), (0.082, 0.56)], 14, mats["skin"], "Leg_R", offset=(-0.11, 0, 0)),
    ]
    parts += make_sculpted_monster_head((0, -0.18, 1.07), (0.105, 0.125, 0.100), snout_len=0.14, snout_w=0.45, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.026)
    _add_dorsal_spines(parts, [(0, -0.06, 1.14), (0, -0.02, 1.02), (0, 0.04, 0.90)], "Head", mats["hair"], spine_h=0.075, back_tilt=0.06)
    _add_fangs(parts, (0.0, -0.32, 1.01), "Head", mats["bone"], count=4, spread_x=0.055, fang_len=0.024)
    assemble_skinned_mesh(arm, parts, "GnollWarrior")
    _standard_biped_monster_anims(arm, leg_bones=True)
    return export_glb(out_path, include_animations=True)


def build_gryphon(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Gryphon",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Body", (0, 0.12, 0.52), (0, -0.26, 0.60), "Root"),
            ("Head", (0, -0.28, 0.66), (0, -0.54, 0.86), "Body"),
            ("Wing_L", (0.16, -0.08, 0.66), (0.70, 0.06, 1.12), "Body"),
            ("Wing_R", (-0.16, -0.08, 0.66), (-0.70, 0.06, 1.12), "Body"),
            ("Leg_FL", (0.15, -0.20, 0.50), (0.15, -0.22, 0.0), "Root"),
            ("Leg_FR", (-0.15, -0.20, 0.50), (-0.15, -0.22, 0.0), "Root"),
            ("Leg_BL", (0.15, 0.24, 0.48), (0.15, 0.24, 0.0), "Root"),
            ("Leg_BR", (-0.15, 0.24, 0.48), (-0.15, 0.24, 0.0), "Root"),
            ("Tail", (0, 0.34, 0.52), (0, 0.82, 0.64), "Body"),
        ],
    )
    parts: List[RigPart] = [
        # Muscular lion torso + feathered raptor fore-chest
        make_icosphere((0, 0.04, 0.52), (0.20, 0.36, 0.20), mats["skin"], "Body", subdivs=3),
        make_icosphere((0, -0.18, 0.62), (0.22, 0.20, 0.22), mats["feather"], "Body", subdivs=3, noise_amp=0.015),
        # Hooked golden eagle beak & swept ear-tufts
        make_tube([(0, -0.42, 0.80), (0, -0.53, 0.77), (0, -0.56, 0.72)], [0.036, 0.022, 0.006], 10, mats["accent"], bone_names=["Head"]),
        make_tube([(-0.07, -0.30, 0.88), (-0.14, -0.22, 0.98)], [0.025, 0.005], 9, mats["feather"], bone_names=["Head"]),
        make_tube([(0.07, -0.30, 0.88), (0.14, -0.22, 0.98)], [0.025, 0.005], 9, mats["feather"], bone_names=["Head"]),
        # Taloned forelegs + lion hindlegs + tufted tail
        make_lathe([(0.048, 0.04), (0.064, 0.26), (0.084, 0.52)], 13, mats["accent"], "Leg_FL", offset=(0.15, -0.20, 0.0)),
        make_lathe([(0.048, 0.04), (0.064, 0.26), (0.084, 0.52)], 13, mats["accent"], "Leg_FR", offset=(-0.15, -0.20, 0.0)),
        make_lathe([(0.052, 0.04), (0.070, 0.26), (0.092, 0.50)], 13, mats["skin"], "Leg_BL", offset=(0.15, 0.24, 0.0)),
        make_lathe([(0.052, 0.04), (0.070, 0.26), (0.092, 0.50)], 13, mats["skin"], "Leg_BR", offset=(-0.15, 0.24, 0.0)),
        make_tube([(0, 0.34, 0.50), (0, 0.62, 0.56), (0, 0.84, 0.64)], [0.042, 0.028, 0.052], 12, mats["skin"], bone_names=["Tail"]),
    ]
    parts += make_sculpted_monster_head((0, -0.34, 0.80), (0.115, 0.135, 0.125), snout_len=0.045, snout_w=0.40, skin_mat=mats["feather"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.028)
    for leg_b, lx, ly in (("Leg_FL", 0.15, -0.20), ("Leg_FR", -0.15, -0.20), ("Leg_BL", 0.15, 0.24), ("Leg_BR", -0.15, 0.24)):
        _add_claws(parts, (lx, ly, 0.03), leg_b, mats["bone"], mats["accent"], scale=0.85)
    parts += make_wing(-1, (-0.16, -0.06, 0.66), 0.76, 0.66, mats["skin"], mats["feather"], "Wing_R", "Wing_R", feathered=True)
    parts += make_wing(1, (0.16, -0.06, 0.66), 0.76, 0.66, mats["skin"], mats["feather"], "Wing_L", "Wing_L", feathered=True)
    assemble_skinned_mesh(arm, parts, "Gryphon")
    _quadruped_anims(arm)
    return export_glb(out_path, include_animations=True)


def build_dread_bear(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_DreadBear",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Body", (0, 0.12, 0.58), (0, -0.32, 0.64), "Root"),
            ("Head", (0, -0.36, 0.66), (0, -0.68, 0.68), "Body"),
            ("Leg_FL", (0.20, -0.26, 0.54), (0.20, -0.26, 0.0), "Root"),
            ("Leg_FR", (-0.20, -0.26, 0.54), (-0.20, -0.26, 0.0), "Root"),
            ("Leg_BL", (0.20, 0.26, 0.52), (0.20, 0.26, 0.0), "Root"),
            ("Leg_BR", (-0.20, 0.26, 0.52), (-0.20, 0.26, 0.0), "Root"),
            ("Tail", (0, 0.42, 0.56), (0, 0.54, 0.54), "Body"),
        ],
    )
    parts: List[RigPart] = [
        # Hulking ursine trunk + towering shoulder hump + bone skull helm + thick fur legs
        make_icosphere((0, 0.02, 0.58), (0.30, 0.42, 0.28), mats["skin"], "Body", subdivs=3, noise_amp=0.018),
        make_icosphere((0, -0.20, 0.78), (0.28, 0.24, 0.22), mats["hair"], "Body", subdivs=3, noise_amp=0.020),
        make_beveled_box((0, -0.50, 0.78), (0.16, 0.22, 0.07), mats["bone"], "Head", bevel=0.014, taper_top=0.70),
        make_icosphere((-0.11, -0.38, 0.80), (0.04, 0.03, 0.04), mats["skin"], "Head", subdivs=2),
        make_icosphere((0.11, -0.38, 0.80), (0.04, 0.03, 0.04), mats["skin"], "Head", subdivs=2),
        make_lathe([(0.088, 0.05), (0.115, 0.28), (0.138, 0.56)], 14, mats["skin"], "Leg_FL", offset=(0.20, -0.26, 0.0)),
        make_lathe([(0.088, 0.05), (0.115, 0.28), (0.138, 0.56)], 14, mats["skin"], "Leg_FR", offset=(-0.20, -0.26, 0.0)),
        make_lathe([(0.088, 0.05), (0.115, 0.28), (0.138, 0.54)], 14, mats["skin"], "Leg_BL", offset=(0.20, 0.26, 0.0)),
        make_lathe([(0.088, 0.05), (0.115, 0.28), (0.138, 0.54)], 14, mats["skin"], "Leg_BR", offset=(-0.20, 0.26, 0.0)),
    ]
    parts += make_sculpted_monster_head((0, -0.45, 0.68), (0.17, 0.20, 0.16), snout_len=0.14, snout_w=0.52, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.032)
    _add_fangs(parts, (0.0, -0.66, 0.59), "Head", mats["bone"], count=4, spread_x=0.08, fang_len=0.032)
    _add_dorsal_spines(parts, [(0, -0.24, 0.92), (0, -0.06, 0.86), (0, 0.14, 0.82)], "Body", mats["bone"], spine_h=0.08, back_tilt=0.04)
    for leg_b, lx, ly in (("Leg_FL", 0.20, -0.26), ("Leg_FR", -0.20, -0.26), ("Leg_BL", 0.20, 0.26), ("Leg_BR", -0.20, 0.26)):
        _add_claws(parts, (lx, ly, 0.04), leg_b, mats["bone"], mats["skin"], scale=1.15)
    assemble_skinned_mesh(arm, parts, "DreadBear")
    _quadruped_anims(arm)
    return export_glb(out_path, include_animations=True)


def build_kraken_horror(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_Kraken",
        [
            ("Root", (0, 0, 0), (0, 0, 0.16), None),
            ("Body", (0, 0, 0.46), (0, 0, 1.18), "Root"),
            ("Tent_L", (0.20, -0.08, 0.42), (0.64, -0.22, 0.52), "Body"),
            ("Tent_R", (-0.20, -0.08, 0.42), (-0.64, -0.22, 0.52), "Body"),
        ],
    )
    parts: List[RigPart] = [
        # Bulbous striated cephalopod mantle dome + lateral swim fins
        make_lathe([(0.20, 0.46), (0.26, 0.68), (0.28, 0.92), (0.22, 1.18), (0.02, 1.38)], 22, mats["chitin"], "Body", scale_xy=(0.95, 1.24)),
        make_beveled_box((-0.24, 0.08, 1.08), (0.16, 0.28, 0.18), mats["accent"], "Body", bevel=0.016, rot_deg=(0, 0, -28), taper_top=0.45),
        make_beveled_box((0.24, 0.08, 1.08), (0.16, 0.28, 0.18), mats["accent"], "Body", bevel=0.016, rot_deg=(0, 0, 28), taper_top=0.45),
        make_icosphere((-0.11, -0.25, 0.68), (0.045, 0.028, 0.045), mats["glow"], "Body", subdivs=2),
        make_icosphere((0.11, -0.25, 0.68), (0.045, 0.028, 0.045), mats["glow"], "Body", subdivs=2),
        make_icosphere((-0.11, -0.275, 0.68), (0.018, 0.012, 0.028), mats["eye_pupil"], "Body", subdivs=1),
        make_icosphere((0.11, -0.275, 0.68), (0.018, 0.012, 0.028), mats["eye_pupil"], "Body", subdivs=1),
        make_beveled_box((0, -0.24, 0.46), (0.12, 0.14, 0.12), mats["bone"], "Body", bevel=0.015, taper_top=0.35),
    ]
    # 6 writhing articulated tentacles sweeping across ground and rising mid-air
    for idx in range(6):
        ang = (idx / 6.0) * math.tau + 0.35
        sx = math.cos(ang)
        sy = math.sin(ang)
        bone = "Tent_L" if sx >= 0 else "Tent_R"
        parts.append(
            make_tube(
                [
                    (sx * 0.16, sy * 0.16, 0.46),
                    (sx * 0.34, sy * 0.34, 0.16),
                    (sx * 0.56, sy * 0.56, 0.06),
                    (sx * 0.68, sy * 0.68 - 0.08, 0.36 + (idx % 2) * 0.20),
                ],
                [0.068, 0.052, 0.036, 0.014],
                12,
                mats["skin"],
                bone_names=[bone],
            )
        )
    assemble_skinned_mesh(arm, parts, "KrakenHorror")
    author_nla_clip(arm, "idle", [(1, {"Body": ((0, 0, 0), (0, 0, 0)), "Tent_L": ((0, 0, 4), None), "Tent_R": ((0, 0, -4), None)}), (54, {"Body": ((2.5, 0, 0), (0, 0, 0.032)), "Tent_L": ((7, 0, -6), None), "Tent_R": ((-7, 0, 6), None)}), (108, {"Body": ((0, 0, 0), (0, 0, 0)), "Tent_L": ((0, 0, 4), None), "Tent_R": ((0, 0, -4), None)})])
    author_nla_clip(arm, "walk", [(1, {"Body": ((6, 0, -5), (0, 0, 0.05)), "Tent_L": ((18, 0, 0), None), "Tent_R": ((-18, 0, 0), None)}), (12, {"Body": ((6, 0, 5), (0, 0, 0.10)), "Tent_L": ((-18, 0, 0), None), "Tent_R": ((18, 0, 0), None)}), (24, {"Body": ((6, 0, -5), (0, 0, 0.05))})])
    author_nla_clip(arm, "attack_melee", [(1, {"Body": ((0, 0, 0), None)}), (8, {"Body": ((-16, 0, 0), None), "Tent_L": ((-32, 0, 0), None), "Tent_R": ((-32, 0, 0), None)}), (15, {"Body": ((22, 0, 0), None), "Tent_L": ((42, 0, 0), None), "Tent_R": ((42, 0, 0), None)}), (24, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "cast_spell", [(1, {"Body": ((0, 0, 0), None)}), (12, {"Body": ((-12, 0, 0), (0, 0, 0.12)), "Tent_L": ((34, 0, 0), None), "Tent_R": ((34, 0, 0), None)}), (24, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "hit_flinch", [(1, {"Body": ((0, 0, 0), None)}), (6, {"Body": ((-18, 0, 12), None)}), (16, {"Body": ((0, 0, 0), None)})])
    author_nla_clip(arm, "downed", [(1, {"Root": ((0, 0, 0), None)}), (18, {"Root": ((84, 0, 0), (0, 0, 0.12))})])
    return export_glb(out_path, include_animations=True)


def build_hag_crone(out_path: str) -> int:
    reset_scene()
    mats = make_semantic_materials(MaterialBank())
    arm = create_armature(
        "Arm_HagCrone",
        [
            ("Root", (0, 0, 0), (0, 0, 0.14), None),
            ("Spine", (0, 0, 0.50), (0, -0.08, 0.94), "Root"),
            ("Head", (0, -0.10, 0.96), (0, -0.18, 1.18), "Spine"),
            ("Arm_L", (0.18, -0.04, 0.88), (0.20, -0.08, 0.50), "Spine"),
            ("Arm_R", (-0.18, -0.04, 0.88), (-0.20, -0.08, 0.50), "Spine"),
            ("Leg_L", (0.09, 0, 0.50), (0.09, 0, 0.0), "Root"),
            ("Leg_R", (-0.09, 0, 0.50), (-0.09, 0, 0.0), "Root"),
        ],
    )
    parts: List[RigPart] = [
        # Hunched gnarled crone torso & tattered pleated skirt + swamp shawl
        make_anatomical_loft([(0.50, 0.12, 0.09, 0.0, 0.0), (0.72, 0.13, 0.10, -0.04, 0.008), (0.94, 0.14, 0.10, -0.07, 0.005)], 20, mats["cloth"], "Spine"),
        make_pleated_skirt(0.56, 0.06, 0.14, 0.11, 0.25, 0.20, 14, mats["cloth"], "Spine", pleat_amp=0.015),
        make_beveled_box((0, 0.02, 0.88), (0.32, 0.18, 0.14), mats["accent"], "Spine", bevel=0.016, rot_deg=(12, 0, 0)),
        # Wild crone locks & crooked branch antlers
        make_hair_ribbon_strand([(-0.08, -0.08, 1.15), (-0.12, -0.04, 0.96), (-0.11, 0.0, 0.78)], [0.048, 0.046, 0.02], 0.016, mats["hair"], "Head"),
        make_hair_ribbon_strand([(0.08, -0.08, 1.15), (0.12, -0.04, 0.96), (0.11, 0.0, 0.78)], [0.048, 0.046, 0.02], 0.016, mats["hair"], "Head"),
        make_tube([(-0.06, -0.08, 1.16), (-0.15, -0.04, 1.32)], [0.014, 0.004], 9, mats["wood"], bone_names=["Head"]),
        make_tube([(0.06, -0.08, 1.16), (0.15, -0.04, 1.32)], [0.014, 0.004], 9, mats["wood"], bone_names=["Head"]),
        # Crooked arms + gnarled hex staff with glowing skull charm
        make_lathe([(0.032, 0.50), (0.042, 0.90)], 13, mats["skin"], "Arm_L", offset=(0.17, -0.04, 0)),
        make_lathe([(0.032, 0.50), (0.042, 0.90)], 13, mats["skin"], "Arm_R", offset=(-0.17, -0.04, 0)),
        make_tube([(-0.22, -0.10, 0.02), (-0.21, -0.08, 0.62), (-0.23, -0.10, 1.18)], [0.020, 0.022, 0.024], 10, mats["wood"], bone_names=["Arm_R"]),
        make_icosphere((-0.23, -0.10, 1.24), (0.048, 0.048, 0.056), mats["glow"], "Arm_R", subdivs=2),
        make_lathe([(0.038, 0.0), (0.046, 0.48)], 13, mats["skin"], "Leg_L", offset=(0.09, 0, 0)),
        make_lathe([(0.038, 0.0), (0.046, 0.48)], 13, mats["skin"], "Leg_R", offset=(-0.09, 0, 0)),
    ]
    parts += make_sculpted_monster_head((0, -0.10, 1.07), (0.092, 0.102, 0.102), snout_len=0.048, snout_w=0.34, skin_mat=mats["skin"], eye_mat=mats["glow"], bone_a="Head", pupil_mat=mats["eye_pupil"], brow_heavy=0.026)
    assemble_skinned_mesh(arm, parts, "HagCrone")
    _standard_biped_monster_anims(arm, leg_bones=True)
    return export_glb(out_path, include_animations=True)


def build_all_creature_assets(out_root: str) -> Dict[str, Tuple[str, int]]:
    builders = {
        "dragon": build_dragon,
        "undead_skeleton": build_undead_skeleton,
        "quadruped_beast": build_quadruped_beast,
        "fiend_demon": build_fiend_demon,
        "mind_flayer": build_mind_flayer,
        "beholder": build_beholder,
        "arachnid": build_arachnid,
        "construct_golem": build_construct_golem,
        "winged_harpy": build_winged_harpy,
        "aquatic_leviathan": build_aquatic_leviathan,
        "brute_troll": build_brute_troll,
        "mimic_ooze": build_mimic_ooze,
        "owlbear": build_owlbear,
        "displacer_beast": build_displacer_beast,
        "gelatinous_cube": build_gelatinous_cube,
        "ancient_treant": build_ancient_treant,
        "hydra_serpent": build_hydra_serpent,
        "dire_wolf": build_dire_wolf,
        "basilisk_lizard": build_basilisk_lizard,
        "lich_wraith": build_lich_wraith,
        # 6 dedicated new species
        "intellect_devourer": build_intellect_devourer,
        "gnoll_warrior": build_gnoll_warrior,
        "gryphon": build_gryphon,
        "dread_bear": build_dread_bear,
        "kraken_horror": build_kraken_horror,
        "hag_crone": build_hag_crone,
    }
    creatures_dir = os.path.join(out_root, "creatures")
    results: Dict[str, Tuple[str, int]] = {}
    for family, fn in builders.items():
        rel = f"/assets/creatures/{family}.glb"
        full = os.path.join(creatures_dir, f"{family}.glb")
        sz = fn(full)
        results[family] = (rel, sz)
    return results
