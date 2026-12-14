"""
Blender 5.3 builder for Infinity World BG3-grade modular Humanoid body rigs
(10 frame/build silhouettes: 4 masculine, 4 feminine, 2 androgynous),
socketed weapon/offhand kits, headgear + 12 sculpted ribbon hairstyles +
5 facial hair styles, back gear, and 8 NLA animations.
"""

from __future__ import annotations

import math
import os
from typing import Dict, List, Tuple

import bpy  # type: ignore

from .mesh_utils import (
    MaterialBank,
    RigPart,
    add_bone_socket,
    assemble_skinned_mesh,
    assemble_static_parts,
    author_nla_clip,
    create_armature,
    export_glb,
    make_anatomical_loft,
    make_armor_chevron_band,
    make_articulated_gauntlet,
    make_beveled_box,
    make_fluted_greave_and_sabaton,
    make_fur_mantle,
    make_hair_ribbon_strand,
    make_icosphere,
    make_lathe,
    make_open_cowl,
    make_ornate_pauldron,
    make_pleated_skirt,
    make_sculpted_head,
    make_semantic_materials,
    make_tattered_cloak,
    make_tube,
    make_waist_harness_and_tassets,
    make_wing,
    reset_scene,
    subdivide_rig_part,
)


HUMANOID_VARIANTS: Dict[str, Tuple[str, str]] = {
    # Legacy 4 masculine keys (exact backward compatibility)
    "humanoid_average": ("masculine", "average"),
    "humanoid_bulky": ("masculine", "bulky"),
    "humanoid_slender": ("masculine", "slender"),
    "humanoid_robed": ("masculine", "robed"),
    # Dedicated sculpted feminine silhouettes
    "humanoid_fem_average": ("feminine", "average"),
    "humanoid_fem_bulky": ("feminine", "bulky"),
    "humanoid_fem_slender": ("feminine", "slender"),
    "humanoid_fem_robed": ("feminine", "robed"),
    # Balanced androgynous silhouettes
    "humanoid_androgynous_average": ("androgynous", "average"),
    "humanoid_androgynous_robed": ("androgynous", "robed"),
}


def _bone_defs_for_frame(frame: str, body: str):
    is_fem = frame == "feminine"
    is_androg = frame == "androgynous"
    sh_outer = 0.165 if is_fem else (0.185 if is_androg else (0.23 if body == "bulky" else 0.20))
    sh_inner = 0.068 if is_fem else 0.08
    hip_x = 0.105 if is_fem else 0.10
    head_top = 1.23 if is_fem else 1.24
    return [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.14), None),
        ("Hips", (0.0, 0.0, 0.56), (0.0, 0.0, 0.66), "Root"),
        ("Spine", (0.0, 0.0, 0.66), (0.0, 0.0, 0.80), "Hips"),
        ("Spine_Upper", (0.0, 0.0, 0.80), (0.0, 0.0, 0.96), "Spine"),
        ("Neck", (0.0, 0.0, 0.96), (0.0, 0.0, 1.03), "Spine_Upper"),
        ("Head", (0.0, 0.0, 1.03), (0.0, 0.0, head_top), "Neck"),
        # Left Arm (+X side)
        ("Shoulder_L", (sh_inner, 0.0, 0.915), (sh_outer, 0.0, 0.905 if is_fem else 0.92), "Spine_Upper"),
        ("UpperArm_L", (sh_outer, 0.0, 0.905 if is_fem else 0.92), (sh_outer + 0.015, 0.0, 0.72), "Shoulder_L"),
        ("Forearm_L", (sh_outer + 0.015, 0.0, 0.72), (sh_outer + 0.022, -0.02, 0.53), "UpperArm_L"),
        ("Hand_L", (sh_outer + 0.022, -0.02, 0.53), (sh_outer + 0.022, -0.04, 0.45), "Forearm_L"),
        # Right Arm (-X side)
        ("Shoulder_R", (-sh_inner, 0.0, 0.915), (-sh_outer, 0.0, 0.905 if is_fem else 0.92), "Spine_Upper"),
        ("UpperArm_R", (-sh_outer, 0.0, 0.905 if is_fem else 0.92), (-(sh_outer + 0.015), 0.0, 0.72), "Shoulder_R"),
        ("Forearm_R", (-(sh_outer + 0.015), 0.0, 0.72), (-(sh_outer + 0.022), -0.02, 0.53), "UpperArm_R"),
        ("Hand_R", (-(sh_outer + 0.022), -0.02, 0.53), (-(sh_outer + 0.022), -0.04, 0.45), "Forearm_R"),
        # Left Leg (+X side)
        ("Thigh_L", (hip_x, 0.0, 0.56), (0.10, 0.0, 0.30), "Hips"),
        ("Shin_L", (0.10, 0.0, 0.30), (0.10, 0.01, 0.07), "Thigh_L"),
        ("Foot_L", (0.10, 0.01, 0.07), (0.10, -0.09, 0.0), "Shin_L"),
        # Right Leg (-X side)
        ("Thigh_R", (-hip_x, 0.0, 0.56), (-0.10, 0.0, 0.30), "Hips"),
        ("Shin_R", (-0.10, 0.0, 0.30), (-0.10, 0.01, 0.07), "Thigh_R"),
        ("Foot_R", (-0.10, 0.01, 0.07), (-0.10, -0.09, 0.0), "Shin_R"),
    ]


def _bake_humanoid_animations(arm_obj: bpy.types.Object, frame: str = "masculine") -> None:
    is_fem = frame == "feminine"
    walk_hip_roll = 4.0 if is_fem else 1.8
    arm_out = -4.5 if is_fem else -6.5
    base_hip_tilt = 1.2 if is_fem else 0.0

    # 1. Idle (calm, grounded, asymmetric 168-frame / 7.0s chest breathing — zero obnoxious swaying)
    idle_rest = {
        "Hips": ((0.0, 0.0, base_hip_tilt), (0.0, 0.0, 0.0)),
        "Spine": ((0.8, 0.0, 0.0), None),
        "Spine_Upper": ((1.0, 0.0, 0.0), None),
        "Head": ((-0.6, 0.0, 0.4), None),
        "UpperArm_R": ((-9.0, 0.0, arm_out), None),
        "Forearm_R": ((-22.0, 0.0, 0.0), None),
        "UpperArm_L": ((-8.0, 0.0, -arm_out), None),
        "Forearm_L": ((-18.0, 0.0, 0.0), None),
    }
    idle_inhale = {
        "Hips": ((0.0, 0.0, base_hip_tilt), (0.0, 0.0, -0.0018)),
        "Spine": ((1.4, 0.0, 0.2), None),
        "Spine_Upper": ((2.1, 0.0, -0.3), None),
        "Head": ((-1.2, 0.0, -0.3), None),
        "UpperArm_R": ((-9.8, 0.0, arm_out - 0.6), None),
        "Forearm_R": ((-23.2, 0.0, 0.0), None),
        "UpperArm_L": ((-8.6, 0.0, -(arm_out - 0.5)), None),
        "Forearm_L": ((-19.0, 0.0, 0.0), None),
    }
    idle_hold = {
        "Hips": ((0.0, 0.0, base_hip_tilt), (0.0, 0.0, -0.0014)),
        "Spine": ((1.3, 0.0, 0.1), None),
        "Spine_Upper": ((1.9, 0.0, -0.2), None),
        "Head": ((-1.0, 0.0, 0.0), None),
        "UpperArm_R": ((-9.5, 0.0, arm_out - 0.4), None),
        "Forearm_R": ((-22.8, 0.0, 0.0), None),
        "UpperArm_L": ((-8.4, 0.0, -(arm_out - 0.4)), None),
        "Forearm_L": ((-18.6, 0.0, 0.0), None),
    }
    author_nla_clip(
        arm_obj,
        "idle",
        [
            (1, idle_rest),
            (68, idle_inhale),
            (92, idle_hold),
            (168, idle_rest),
        ],
    )

    # 1b. Organic Idle Fidget: Subtle Watchful Glance (non-rhythmic, triggered irregularly by UnitAnimator)
    author_nla_clip(
        arm_obj,
        "idle_glance",
        [
            (1, idle_rest),
            (28, {**idle_rest, "Spine_Upper": ((1.2, 0.0, 2.8), None), "Neck": ((0.0, 0.0, 4.0), None), "Head": ((-1.5, -1.5, 11.0), None)}),
            (58, {**idle_rest, "Spine_Upper": ((1.2, 0.0, 2.2), None), "Neck": ((0.0, 0.0, 3.0), None), "Head": ((-1.2, -1.0, 9.0), None)}),
            (84, {**idle_rest, "Spine_Upper": ((1.0, 0.0, -1.5), None), "Head": ((-0.5, 1.0, -5.5), None)}),
            (110, idle_rest),
        ],
    )

    # 1c. Organic Idle Fidget: Grounded Weight Shift & Weapon Grip Poise
    author_nla_clip(
        arm_obj,
        "idle_shift",
        [
            (1, idle_rest),
            (34, {
                "Hips": ((0.5, 1.6, 1.5), (0.012, 0.0, -0.004)),
                "Spine": ((1.5, -1.0, -1.4), None),
                "Spine_Upper": ((1.8, 0.0, -1.8), None),
                "Head": ((-1.0, 0.8, 1.6), None),
                "Thigh_L": ((-2.5, 0.0, 0.0), None),
                "Shin_L": ((4.0, 0.0, 0.0), None),
                "UpperArm_R": ((-12.0, 0.0, arm_out - 1.0), None),
                "Forearm_R": ((-28.0, 0.0, 0.0), None),
                "UpperArm_L": ((-7.0, 0.0, -arm_out), None),
                "Forearm_L": ((-16.0, 0.0, 0.0), None),
            }),
            (78, {
                "Hips": ((0.5, 1.4, 1.2), (0.010, 0.0, -0.003)),
                "Spine": ((1.4, -0.8, -1.2), None),
                "Spine_Upper": ((1.6, 0.0, -1.4), None),
                "Head": ((-0.8, 0.5, 1.2), None),
                "Thigh_L": ((-2.0, 0.0, 0.0), None),
                "Shin_L": ((3.2, 0.0, 0.0), None),
                "UpperArm_R": ((-11.2, 0.0, arm_out - 0.8), None),
                "Forearm_R": ((-26.5, 0.0, 0.0), None),
                "UpperArm_L": ((-7.4, 0.0, -arm_out), None),
                "Forearm_L": ((-16.8, 0.0, 0.0), None),
            }),
            (126, idle_rest),
        ],
    )

    # 2. Walk (cyclic bipedal gait)
    author_nla_clip(
        arm_obj,
        "walk",
        [
            (1, {"Hips": ((2, walk_hip_roll, 2.5), (0, 0, 0)), "Spine": ((5, 0, -2.5), None), "Thigh_L": ((-26, 0, 0), None), "Shin_L": ((16, 0, 0), None), "Thigh_R": ((22, 0, 0), None), "Shin_R": ((18, 0, 0), None), "UpperArm_R": ((-22, 0, arm_out), None), "Forearm_R": ((-20, 0, 0), None), "UpperArm_L": ((18, 0, -arm_out), None), "Forearm_L": ((-16, 0, 0), None)}),
            (7, {"Hips": ((2, 0, 0), (0, 0, 0.024)), "Spine": ((5, 0, 0), None), "Thigh_L": ((0, 0, 0), None), "Shin_L": ((6, 0, 0), None), "Thigh_R": ((-8, 0, 0), None), "Shin_R": ((38, 0, 0), None), "UpperArm_R": ((0, 0, arm_out), None), "UpperArm_L": ((0, 0, -arm_out), None)}),
            (13, {"Hips": ((2, -walk_hip_roll, -2.5), (0, 0, 0)), "Spine": ((5, 0, 2.5), None), "Thigh_L": ((22, 0, 0), None), "Shin_L": ((18, 0, 0), None), "Thigh_R": ((-26, 0, 0), None), "Shin_R": ((16, 0, 0), None), "UpperArm_R": ((18, 0, arm_out), None), "Forearm_R": ((-16, 0, 0), None), "UpperArm_L": ((-22, 0, -arm_out), None), "Forearm_L": ((-20, 0, 0), None)}),
            (19, {"Hips": ((2, 0, 0), (0, 0, 0.024)), "Spine": ((5, 0, 0), None), "Thigh_L": ((-8, 0, 0), None), "Shin_L": ((38, 0, 0), None), "Thigh_R": ((0, 0, 0), None), "Shin_R": ((6, 0, 0), None), "UpperArm_R": ((0, 0, arm_out), None), "UpperArm_L": ((0, 0, -arm_out), None)}),
            (25, {"Hips": ((2, walk_hip_roll, 2.5), (0, 0, 0)), "Spine": ((5, 0, -2.5), None), "Thigh_L": ((-26, 0, 0), None), "Shin_L": ((16, 0, 0), None), "Thigh_R": ((22, 0, 0), None), "Shin_R": ((18, 0, 0), None), "UpperArm_R": ((-22, 0, arm_out), None), "Forearm_R": ((-20, 0, 0), None), "UpperArm_L": ((18, 0, -arm_out), None), "Forearm_L": ((-16, 0, 0), None)}),
        ],
    )

    # 3. Melee Slash / Heavy Strike
    author_nla_clip(
        arm_obj,
        "attack_melee",
        [
            (1, {"Spine": ((0, 0, 0), None), "UpperArm_R": ((-12, 0, -6), None)}),
            (7, {"Hips": ((-6, 0, -14), (0, 0, -0.02)), "Spine": ((-12, 0, -18), None), "UpperArm_R": ((-120, 0, -25), None), "Forearm_R": ((-35, 0, 0), None), "UpperArm_L": ((-15, 0, 25), None)}),
            (13, {"Hips": ((12, 0, 20), (0, -0.06, -0.04)), "Spine": ((24, 0, 24), None), "Thigh_L": ((-18, 0, 0), None), "Shin_L": ((22, 0, 0), None), "UpperArm_R": ((-48, -30, 14), None), "Forearm_R": ((-12, 0, 0), None), "UpperArm_L": ((18, 0, 20), None)}),
            (26, {"Hips": ((0, 0, 0), (0, 0, 0)), "Spine": ((2, 0, 0), None), "UpperArm_R": ((-12, 0, -6), None), "Forearm_R": ((-22, 0, 0), None), "UpperArm_L": ((-10, 0, 6), None)}),
        ],
    )

    # 4. Cast Spell
    author_nla_clip(
        arm_obj,
        "cast_spell",
        [
            (1, {"Spine": ((0, 0, 0), None)}),
            (8, {"Spine": ((-10, 0, 0), None), "Head": ((-12, 0, 0), None), "UpperArm_R": ((-95, 0, -18), None), "Forearm_R": ((-32, 0, 0), None), "UpperArm_L": ((-95, 0, 18), None), "Forearm_L": ((-32, 0, 0), None)}),
            (15, {"Spine": ((16, 0, 0), None), "UpperArm_R": ((-72, 0, 8), None), "Forearm_R": ((-6, 0, 0), None), "UpperArm_L": ((-72, 0, -8), None), "Forearm_L": ((-6, 0, 0), None)}),
            (26, {"Spine": ((2, 0, 0), None), "UpperArm_R": ((-12, 0, -6), None), "UpperArm_L": ((-10, 0, 6), None)}),
        ],
    )

    # 5. Shoot Bow
    author_nla_clip(
        arm_obj,
        "shoot_bow",
        [
            (1, {"Spine": ((0, 0, 0), None)}),
            (9, {"Hips": ((0, 0, 32), None), "Spine": ((4, 0, 16), None), "Head": ((0, 0, -40), None), "UpperArm_L": ((-82, 0, 8), None), "Forearm_L": ((-8, 0, 0), None), "UpperArm_R": ((-78, 0, -28), None), "Forearm_R": ((-75, 0, 0), None)}),
            (14, {"Hips": ((0, 0, 32), None), "Spine": ((2, 0, 16), None), "Head": ((0, 0, -40), None), "UpperArm_L": ((-84, 0, 8), None), "UpperArm_R": ((-68, 0, -34), None), "Forearm_R": ((-48, 0, 0), None)}),
            (24, {"Hips": ((0, 0, 0), None), "Spine": ((2, 0, 0), None), "Head": ((0, 0, 0), None), "UpperArm_R": ((-12, 0, -6), None), "UpperArm_L": ((-10, 0, 6), None)}),
        ],
    )

    # 6. Hit Flinch
    author_nla_clip(
        arm_obj,
        "hit_flinch",
        [
            (1, {"Spine": ((0, 0, 0), None)}),
            (5, {"Hips": ((-10, 0, 0), (0, 0.04, -0.02)), "Spine": ((-22, 0, 8), None), "Head": ((-18, 0, 0), None), "UpperArm_R": ((-25, 0, -28), None), "UpperArm_L": ((-25, 0, 28), None)}),
            (16, {"Hips": ((0, 0, 0), (0, 0, 0)), "Spine": ((2, 0, 0), None), "Head": ((0, 0, 0), None)}),
        ],
    )

    # 7. Jump Leap
    author_nla_clip(
        arm_obj,
        "jump_leap",
        [
            (1, {"Hips": ((0, 0, 0), (0, 0, 0))}),
            (5, {"Hips": ((12, 0, 0), (0, 0, -0.10)), "Spine": ((16, 0, 0), None), "Thigh_L": ((-42, 0, 0), None), "Shin_L": ((68, 0, 0), None), "Thigh_R": ((-42, 0, 0), None), "Shin_R": ((68, 0, 0), None), "UpperArm_R": ((28, 0, -10), None), "UpperArm_L": ((28, 0, 10), None)}),
            (13, {"Hips": ((0, 0, 0), (0, 0, 0.04)), "Spine": ((12, 0, 0), None), "Thigh_L": ((-26, 0, 0), None), "Shin_L": ((48, 0, 0), None), "Thigh_R": ((16, 0, 0), None), "Shin_R": ((26, 0, 0), None), "UpperArm_R": ((-85, 0, -18), None), "UpperArm_L": ((-70, 0, 18), None)}),
            (22, {"Hips": ((0, 0, 0), (0, 0, 0)), "Spine": ((2, 0, 0), None)}),
        ],
    )

    # 8. Downed Collapse
    author_nla_clip(
        arm_obj,
        "downed",
        [
            (1, {"Hips": ((0, 0, 0), (0, 0, 0))}),
            (8, {"Hips": ((18, 0, 0), (0, 0, -0.22)), "Spine": ((28, 0, 0), None), "Thigh_L": ((-58, 0, 0), None), "Shin_L": ((105, 0, 0), None), "Thigh_R": ((-50, 0, 0), None), "Shin_R": ((95, 0, 0), None)}),
            (18, {"Root": ((82, 0, 0), (0, 0, 0.08)), "Hips": ((8, 0, 0), (0, 0, 0)), "Spine": ((16, 0, 6), None), "Head": ((-20, 0, 15), None), "UpperArm_R": ((-15, 0, -45), None), "UpperArm_L": ((-15, 0, 40), None)}),
        ],
    )


def build_humanoid_rig_glb(key: str, frame: str, body: str, out_path: str) -> int:
    reset_scene()
    bank = MaterialBank()
    mats = make_semantic_materials(bank)
    arm_obj = create_armature(f"Arm_{key}", _bone_defs_for_frame(frame, body))

    is_fem = frame == "feminine"
    is_androg = frame == "androgynous"
    is_bulky = body == "bulky"
    is_slender = body == "slender"
    is_robed = body == "robed"

    w_scale = 1.15 if (is_bulky and not is_fem) else (1.06 if (is_bulky and is_fem) else (0.86 if is_slender else 1.0))
    parts: List[RigPart] = []

    # 1. Sculpted Neck & Seamless High-Res Anatomical Head
    neck_r = 0.044 if is_fem else (0.049 if is_androg else 0.058 * (1.06 if is_bulky else 0.96))
    parts.append(
        make_lathe(
            [(neck_r * 1.24, 0.935), (neck_r * 1.02, 0.985), (neck_r * 0.95, 1.035), (neck_r * 0.88, 1.055)],
            18,
            mats["skin"],
            "Neck",
            cap_bottom=False,
            cap_top=False,
        )
    )
    head_r = 0.094 if is_fem else (0.098 if is_androg else 0.104)
    head_h = 0.215 if is_fem else 0.225
    parts.extend(
        make_sculpted_head(
            frame=frame,
            head_base_z=1.022,
            head_r=head_r,
            head_h=head_h,
            skin_mat=mats["skin"],
            eye_white_mat=mats["eye_white"],
            iris_mat=mats["eye_iris"],
            lip_mat=mats["lip"],
            bone_a="Head",
            hair_mat=mats["hair"],
            pupil_mat=mats["eye_pupil"],
        )
    )

    # 2. High-Res Anatomically Lofted Torso (28 segs native, tucked cleanly behind vest/cuirass)
    if is_fem:
        torso_rings = [
            (0.54, 0.132 * w_scale, 0.100 * w_scale, 0.006, 0.0),   # pelvis/hips
            (0.61, 0.104 * w_scale, 0.082 * w_scale, 0.002, 0.0),   # tucked inside bodice/vest
            (0.71, 0.088 * w_scale, 0.072 * w_scale, 0.0, 0.0),     # tucked cinched waist
            (0.80, 0.114 * w_scale, 0.084 * w_scale, -0.002, 0.016),# tucked underbust
            (0.85, 0.122 * w_scale, 0.088 * w_scale, -0.002, 0.024),# tucked chest
            (0.92, 0.124 * w_scale, 0.080 * w_scale, 0.0, 0.008),   # sloped slender shoulders
            (0.965, 0.064, 0.052, 0.0, 0.0),                        # collarbones
        ]
    elif is_androg:
        torso_rings = [
            (0.54, 0.122, 0.092, 0.004, 0.0),
            (0.62, 0.112, 0.084, 0.002, 0.0),
            (0.72, 0.102, 0.078, 0.0, 0.004),
            (0.84, 0.132, 0.090, -0.002, 0.012),
            (0.92, 0.138, 0.086, 0.0, 0.004),
            (0.965, 0.070, 0.056, 0.0, 0.0),
        ]
    else:
        torso_rings = [
            (0.54, 0.118 * w_scale, 0.092 * w_scale, 0.004, 0.0),
            (0.63, 0.122 * w_scale, 0.092 * w_scale, 0.002, 0.0),
            (0.72, 0.130 * w_scale, 0.094 * w_scale, 0.0, 0.008),
            (0.84, 0.156 * w_scale, 0.104 * w_scale, -0.003, 0.016),
            (0.92, 0.158 * w_scale, 0.098 * w_scale, 0.0, 0.006),
            (0.968, 0.082 * w_scale, 0.062 * w_scale, 0.0, 0.0),
        ]

    parts.append(
        make_anatomical_loft(
            torso_rings,
            28,
            mats["cloth"],
            "Spine",
            bone_b="Spine_Upper",
            blend_min=0.72,
            blend_max=0.88,
        )
    )

    # Tailored Armor / Sculpted Dark-Fantasy Cuirass / Mage Surcoat (zero capped neck frisbees or Z-fighting!)
    is_heavy = is_bulky or body == "average"
    if is_robed:
        # Tailored fitted caster vestment/surcoat + open V-front high collar (28 segs crisp fit over under-tunic)
        vest_rings = [
            (0.59, (0.146 if is_fem else 0.142) * w_scale, 0.114 * w_scale, 0.004, 0.0),
            (0.71, (0.114 if is_fem else 0.146) * w_scale, 0.092 * w_scale, 0.0, 0.008),
            (0.85, (0.152 if is_fem else 0.178) * w_scale, 0.112 * w_scale, -0.004, 0.036 if is_fem else 0.020),
            (0.925, (0.144 if is_fem else 0.172) * w_scale, 0.098 * w_scale, 0.0, 0.008),
            (0.945, (0.098 if is_fem else 0.120) * w_scale, 0.072 * w_scale, 0.0, 0.0),
        ]
        parts.append(
            make_anatomical_loft(
                vest_rings,
                28,
                mats["leather"],
                "Spine_Upper",
                bone_b="Spine",
                blend_min=0.66,
                blend_max=0.80,
            )
        )
        # Open-front sculpted cloth/velvet collar draping neatly behind the neck
        parts.append(
            make_open_cowl(
                [(0.118, 0.925, 62.0), (0.128, 0.960, 56.0), (0.116, 0.995, 52.0)],
                20,
                mats["cloth"],
                "Spine_Upper",
                scale_xy=(1.12, 0.92),
                wall_thickness=0.012,
            )
        )
        # Sculpted chest filigree emblem & twin shoulder lapels proudly forward of surcoat (zero clipping)
        lapel_y = -0.148 * w_scale if is_fem else -0.146 * w_scale
        parts.append(
            make_beveled_box(
                center=(0.0, lapel_y, 0.84),
                size=(0.068 if is_fem else 0.088, 0.022, 0.15),
                mat=mats["accent"],
                bone_a="Spine_Upper",
                bevel=0.006,
                taper_top=1.18,
                taper_bot=0.62,
            )
        )
        parts.extend(
            make_fur_mantle(
                z_base=0.922,
                rx=(0.155 if is_fem else 0.185) * w_scale,
                ry=0.105,
                mat=mats["fur"],
                bone_a="Spine_Upper",
                tuft_count=16,
                scale=0.80,
            )
        )
    elif is_fem:
        # Tailored female hourglass cuirass (+0.022m proud over tunic) with open gorget, chevron lames & proud crest
        bodice_rings = [
            (0.59, 0.156 * w_scale, 0.122 * w_scale, 0.004, 0.0),
            (0.70, 0.120 * w_scale, 0.098 * w_scale, 0.0, 0.008),
            (0.84, 0.162 * w_scale, 0.118 * w_scale, -0.004, 0.036),
            (0.92, 0.144 * w_scale, 0.102 * w_scale, 0.0, 0.010),
            (0.945, 0.095 * w_scale, 0.072 * w_scale, 0.0, 0.0),
        ]
        parts.append(
            make_anatomical_loft(
                bodice_rings,
                28,
                mats["dark_steel"] if is_bulky else mats["leather"],
                "Spine_Upper",
                bone_b="Spine",
                blend_min=0.64,
                blend_max=0.78,
            )
        )
        # Open-topped contoured anatomical gorget collar (leaves throat open!)
        parts.append(
            make_open_cowl(
                [(0.095, 0.918, 66.0), (0.102, 0.946, 56.0), (0.082, 0.968, 48.0)],
                20,
                mats["steel"] if is_heavy else mats["leather"],
                "Spine_Upper",
                scale_xy=(1.04, 0.88),
                wall_thickness=0.010,
            )
        )
        for band_i, bz in enumerate((0.76, 0.71, 0.665)):
            brx = (0.146 - band_i * 0.008) * w_scale
            bry = (0.114 - band_i * 0.005) * w_scale
            parts.extend(
                make_armor_chevron_band(
                    z_center=bz,
                    rx=brx,
                    ry=bry,
                    height=0.040,
                    v_dip=0.020 if is_heavy else 0.012,
                    thickness=0.014,
                    mat=mats["steel"] if (is_bulky and band_i % 2 == 0) else mats["dark_steel"] if is_heavy else mats["leather"],
                    bone_a="Spine_Upper" if band_i == 0 else "Spine",
                    bone_b="Spine" if band_i == 0 else None,
                    blend_min=0.74,
                    blend_max=0.80,
                    trim_mat=mats["accent"],
                    y_bias=-0.006,
                )
            )
        # Ornate metallic sternum filigree crest & twin circular clasp medallions seated cleanly proud
        parts.append(
            make_beveled_box(
                center=(0.0, -0.156 * w_scale, 0.848),
                size=(0.068, 0.022, 0.125),
                mat=mats["accent"],
                bone_a="Spine_Upper",
                bevel=0.006,
                taper_top=1.18,
                taper_bot=0.72,
            )
        )
        for cx in (-0.092 * w_scale, 0.092 * w_scale):
            parts.append(make_icosphere((cx, -0.124 * w_scale, 0.895), (0.020, 0.012, 0.020), mats["accent"], "Spine_Upper", subdivs=1))
        if is_heavy:
            parts.extend(make_fur_mantle(z_base=0.925, rx=0.165 * w_scale, ry=0.108, mat=mats["fur"], bone_a="Spine_Upper", tuft_count=18, scale=0.86))
    else:
        # High-detail dark-fantasy plate cuirass (28 segs crisp fit over under-tunic, open gorget, chevron faulds, crest, fur)
        cuirass_rings = [
            (0.68, 0.162 * w_scale, 0.126 * w_scale, 0.0, 0.010),
            (0.79, 0.184 * w_scale, 0.134 * w_scale, -0.003, 0.024),
            (0.87, 0.200 * w_scale, 0.138 * w_scale, -0.004, 0.028),
            (0.932, 0.178 * w_scale, 0.118 * w_scale, 0.0, 0.012),
            (0.955, 0.115 * w_scale, 0.082 * w_scale, 0.0, 0.0),
        ]
        parts.append(
            make_anatomical_loft(
                cuirass_rings,
                28,
                mats["dark_steel"] if is_heavy else mats["leather"],
                "Spine_Upper",
                bone_b="Spine",
                blend_min=0.70,
                blend_max=0.82,
            )
        )
        # Open-topped anatomical gorget collar (never blocks or swallows neck!)
        parts.append(
            make_open_cowl(
                [(0.114 * w_scale, 0.930, 68.0), (0.122 * w_scale, 0.955, 58.0), (0.098 * w_scale, 0.976, 50.0)],
                20,
                mats["steel"] if is_heavy else mats["leather"],
                "Spine_Upper",
                scale_xy=(1.04, 0.88),
                wall_thickness=0.012,
            )
        )
        # Layered V-chevron abdominal fauld lames with gold filigree rim
        for band_i, bz in enumerate((0.77, 0.715, 0.662)):
            brx = (0.184 - band_i * 0.009) * w_scale
            bry = (0.136 - band_i * 0.005) * w_scale
            parts.extend(
                make_armor_chevron_band(
                    z_center=bz,
                    rx=brx,
                    ry=bry,
                    height=0.044,
                    v_dip=0.024 if is_heavy else 0.014,
                    thickness=0.016,
                    mat=mats["steel"] if (is_bulky and band_i % 2 == 0) else mats["dark_steel"] if is_heavy else mats["leather"],
                    bone_a="Spine_Upper" if band_i == 0 else "Spine",
                    bone_b="Spine" if band_i == 0 else None,
                    blend_min=0.74,
                    blend_max=0.80,
                    trim_mat=mats["accent"],
                    y_bias=-0.006,
                )
            )
        # Embossed sternum crest shield & filigree trim seated cleanly proud of cuirass
        parts.append(
            make_beveled_box(
                center=(0.0, -0.166 * w_scale, 0.848),
                size=(0.078 * w_scale, 0.024, 0.120),
                mat=mats["accent"],
                bone_a="Spine_Upper",
                bevel=0.007,
                taper_top=1.18,
                taper_bot=0.70,
            )
        )
        parts.append(
            make_beveled_box(
                center=(0.0, -0.178 * w_scale, 0.856),
                size=(0.042 * w_scale, 0.014, 0.064),
                mat=mats["steel"] if is_heavy else mats["dark_steel"],
                bone_a="Spine_Upper",
                bevel=0.004,
                taper_top=1.12,
                taper_bot=0.72,
            )
        )
        # Twin ornate chest clasp medallions & heavy shoulder fur mantle
        for cx in (-0.115 * w_scale, 0.115 * w_scale):
            parts.append(make_icosphere((cx, -0.142 * w_scale, 0.895), (0.026, 0.014, 0.026), mats["accent"], "Spine_Upper", subdivs=1))
        if is_heavy:
            parts.extend(make_fur_mantle(z_base=0.928, rx=0.195 * w_scale, ry=0.122, mat=mats["fur"], bone_a="Spine_Upper", tuft_count=20, scale=1.02 if is_bulky else 0.88))

    # Multi-layered Waist Harness, Studded Belts, Hip Tassets, Scabbard & Medallion Chains
    parts.extend(make_waist_harness_and_tassets(w_scale=w_scale, is_fem=is_fem, is_heavy=is_heavy, is_robed=is_robed, mats=mats))

    # 3. Seamless Anatomical Shoulders, Sculpted Pauldrons, Upper Arms & Articulated Gauntlets
    sh_arm_x = 0.168 if is_fem else (0.188 if is_androg else 0.215 * w_scale)
    arm_thin = 0.76 if is_fem else (0.88 if is_androg else w_scale)
    for side_tag, sx in (("L", 1.0), ("R", -1.0)):
        sh_x = sh_arm_x * sx
        # Seamless anatomical deltoid bridging torso shoulder socket to upper arm
        parts.append(
            make_icosphere(
                center=(sh_x * 0.90, 0.0, 0.902 if is_fem else 0.912),
                radii=(0.066 * arm_thin, 0.062 * arm_thin, 0.064 * arm_thin),
                mat=mats["cloth"],
                bone_a="Spine_Upper",
                subdivs=2,
            )
        )
        if is_bulky or body == "average":
            p_scale = (0.86 if is_fem else 1.08) if is_bulky else (0.72 if is_fem else 0.88)
            parts.extend(
                make_ornate_pauldron(
                    side_sx=sx,
                    center=(sh_x, 0.0, 0.905 if is_fem else 0.918),
                    scale=p_scale,
                    mat_main=mats["steel"] if is_bulky else mats["dark_steel"],
                    mat_trim=mats["accent"],
                    mat_dark=mats["dark_steel"],
                    bone_a=f"UpperArm_{side_tag}",
                    beast_crest=is_bulky,
                )
            )
        elif is_robed:
            # Sleek tailored padded cloth/gold shoulder cap so caster arms never look pasted on
            parts.extend(
                make_ornate_pauldron(
                    side_sx=sx,
                    center=(sh_x * 0.98, 0.0, 0.902 if is_fem else 0.912),
                    scale=0.64 if is_fem else 0.72,
                    mat_main=mats["cloth"],
                    mat_trim=mats["accent"],
                    mat_dark=mats["leather"],
                    bone_a=f"UpperArm_{side_tag}",
                    beast_crest=False,
                )
            )

        # Smooth 18-seg upper arm sleeve flowing cleanly into vambrace
        parts.append(
            make_lathe(
                [(0.042 * arm_thin, 0.71), (0.052 * arm_thin, 0.80), (0.058 * arm_thin, 0.89), (0.048 * arm_thin, 0.925)],
                18,
                mats["cloth"],
                f"UpperArm_{side_tag}",
                offset=(sh_x, 0.0, 0.0),
                bone_b=f"Forearm_{side_tag}",
                blend_axis=2,
                blend_min=0.70,
                blend_max=0.75,
            )
        )
        # Fluted Forearm Vambrace, Elbow Couter & Articulated Gauntlet Fingers
        parts.extend(
            make_articulated_gauntlet(
                side_sx=sx,
                sh_arm_x=sh_arm_x,
                arm_thin=arm_thin,
                is_fem=is_fem,
                is_heavy=is_bulky or (body == "average"),
                mat_vambrace=mats["steel"] if is_bulky else (mats["dark_steel"] if body == "average" else mats["leather"]),
                mat_trim=mats["accent"],
                mat_hand=mats["dark_steel"] if is_bulky else mats["skin"],
                bone_elbow=f"Forearm_{side_tag}",
                bone_hand=f"Hand_{side_tag}",
                bone_upper_arm=f"UpperArm_{side_tag}",
            )
        )

    # 4. Legs / Draped Pleated Skirt / Winged Poleyns & Fluted Greaves + Sabatons
    if is_robed:
        parts.append(
            make_pleated_skirt(
                top_z=0.58,
                bot_z=0.07,
                top_rx=0.155,
                top_ry=0.125,
                bot_rx=0.265 if is_fem else 0.275,
                bot_ry=0.225,
                pleats=12,
                mat=mats["cloth"],
                bone_a="Hips",
                pleat_amp=0.014,
            )
        )
        parts.append(
            make_beveled_box(
                center=(0.0, -0.175, 0.32),
                size=(0.098 if is_fem else 0.114, 0.026, 0.46),
                mat=mats["accent"],
                bone_a="Hips",
                bevel=0.008,
                rot_deg=(-12.0, 0.0, 0.0),
                taper_bot=1.22,
            )
        )
    elif is_fem and (body == "average" or body == "bulky"):
        # Flared battle-skirt / armored tasset apron over fitted leggings on feminine armored builds
        parts.append(
            make_pleated_skirt(
                top_z=0.58,
                bot_z=0.33,
                top_rx=0.148 * w_scale,
                top_ry=0.116 * w_scale,
                bot_rx=0.205 * w_scale,
                bot_ry=0.158 * w_scale,
                pleats=10,
                mat=mats["cloth"] if body == "average" else mats["dark_steel"],
                bone_a="Hips",
                pleat_amp=0.011,
            )
        )

    leg_thin = 0.88 if is_fem else (0.94 if is_androg else w_scale)
    for side_tag, sx in (("L", 1.0), ("R", -1.0)):
        lx = 0.102 * sx
        if not is_robed:
            parts.append(
                make_lathe(
                    [(0.056 * leg_thin, 0.30), (0.070 * leg_thin, 0.43), (0.076 * leg_thin, 0.56)],
                    12,
                    mats["cloth"],
                    f"Thigh_{side_tag}",
                    offset=(lx, 0.0, 0.0),
                    bone_b=f"Shin_{side_tag}",
                    blend_axis=2,
                    blend_min=0.28,
                    blend_max=0.33,
                )
            )
            parts.extend(
                make_fluted_greave_and_sabaton(
                    side_sx=sx,
                    lx=lx,
                    leg_thin=leg_thin,
                    is_fem=is_fem,
                    is_heavy=is_bulky or (body == "average"),
                    mats=mats,
                )
            )
        else:
            parts.append(
                make_beveled_box(
                    center=(lx, -0.042, 0.045),
                    size=((0.082 if is_fem else 0.096) * leg_thin, 0.185 if is_fem else 0.195, 0.088),
                    mat=mats["dark_steel"],
                    bone_a=f"Foot_{side_tag}",
                    bevel=0.014,
                    taper_top=0.88,
                )
            )

    assemble_skinned_mesh(arm_obj, parts, f"Humanoid_{key}")

    # 5. Attachment sockets on bones
    add_bone_socket(arm_obj, "Hand_R", "Socket_Hand_R", offset=(0.0, 0.02, 0.0))
    add_bone_socket(arm_obj, "Hand_L", "Socket_Hand_L", offset=(0.0, 0.02, 0.0))
    add_bone_socket(arm_obj, "Head", "Socket_Head", offset=(0.0, -0.20, 0.0))
    add_bone_socket(arm_obj, "Spine_Upper", "Socket_Back", offset=(0.0, 0.02, 0.0))

    _bake_humanoid_animations(arm_obj, frame=frame)
    return export_glb(out_path, include_animations=True)


def _create_weapon_meshes(mats: Dict[str, bpy.types.Material]) -> Dict[str, bpy.types.Object]:
    objs: Dict[str, bpy.types.Object] = {}

    # Arming Sword with diamond fuller blade, etched runic glow inlay, winged guard & jewel pommel
    objs["weapon_sword"] = assemble_static_parts(
        [
            make_beveled_box((0.0, -0.32, 0.0), (0.044, 0.58, 0.016), mats["steel"], "Root", bevel=0.006, taper_top=0.28),
            make_beveled_box((0.0, -0.25, 0.0), (0.018, 0.42, 0.020), mats["dark_steel"], "Root", bevel=0.003),
            make_beveled_box((0.0, -0.17, 0.0), (0.008, 0.055, 0.022), mats["glow"], "Root", bevel=0.002),
            make_beveled_box((0.0, -0.27, 0.0), (0.008, 0.055, 0.022), mats["glow"], "Root", bevel=0.002),
            make_beveled_box((0.0, -0.37, 0.0), (0.008, 0.055, 0.022), mats["glow"], "Root", bevel=0.002),
            make_beveled_box((0.0, -0.03, 0.0), (0.165, 0.030, 0.032), mats["accent"], "Root", bevel=0.007),
            make_beveled_box((-0.072, -0.048, 0.0), (0.042, 0.024, 0.022), mats["accent"], "Root", bevel=0.004, rot_deg=(0, 0, -24), taper_top=0.4),
            make_beveled_box((0.072, -0.048, 0.0), (0.042, 0.024, 0.022), mats["accent"], "Root", bevel=0.004, rot_deg=(0, 0, 24), taper_top=0.4),
            make_lathe([(0.017, -0.01), (0.019, 0.135)], 8, mats["leather"], "Root", rot_deg=(90, 0, 0)),
            make_icosphere((0.0, 0.148, 0.0), (0.030, 0.030, 0.026), mats["accent"], "Root", subdivs=1),
        ],
        "weapon_sword",
    )

    # Heraldic Kite Shield with embossed crest boss & riveted gold rim frame
    objs["weapon_shield"] = assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.0), (0.036, 0.36, 0.46), mats["dark_steel"], "Root", bevel=0.01, taper_bot=0.62),
            make_beveled_box((0.014, 0.0, 0.02), (0.022, 0.32, 0.40), mats["cloth"], "Root", bevel=0.006, taper_bot=0.64),
            make_beveled_box((0.022, 0.0, 0.02), (0.016, 0.34, 0.045), mats["accent"], "Root", bevel=0.004),
            make_beveled_box((0.022, 0.0, 0.02), (0.016, 0.048, 0.34), mats["accent"], "Root", bevel=0.004, taper_bot=0.68),
            make_icosphere((0.038, 0.0, 0.02), (0.030, 0.062, 0.062), mats["accent"], "Root", subdivs=2),
        ],
        "weapon_shield",
    )

    # Dual Dagger
    objs["weapon_dagger"] = assemble_static_parts(
        [
            make_beveled_box((0.0, -0.19, 0.0), (0.028, 0.34, 0.01), mats["steel"], "Root", bevel=0.003, taper_top=0.22),
            make_beveled_box((0.0, -0.02, 0.0), (0.088, 0.022, 0.024), mats["accent"], "Root", bevel=0.005),
            make_lathe([(0.014, 0.0), (0.014, 0.10)], 8, mats["leather"], "Root", rot_deg=(90, 0, 0)),
        ],
        "weapon_dagger",
    )

    # Arcane Staff (twisted staff + filigree prong cradle + crystal core)
    objs["weapon_staff"] = assemble_static_parts(
        [
            make_tube([(0.0, 0.0, -0.46), (0.015, 0.0, 0.05), (-0.012, 0.0, 0.45), (0.0, 0.0, 0.78)], [0.018, 0.021, 0.024, 0.022], 10, mats["wood"]),
            make_icosphere((0.0, 0.0, 0.86), (0.058, 0.058, 0.075), mats["glow"], "Root", subdivs=1),
            make_beveled_box((0.0, 0.0, 0.79), (0.095, 0.095, 0.038), mats["accent"], "Root", bevel=0.007),
            make_tube([(-0.045, 0.0, 0.80), (-0.068, 0.0, 0.89), (-0.02, 0.0, 0.95)], [0.010, 0.008, 0.005], 6, mats["accent"]),
            make_tube([(0.045, 0.0, 0.80), (0.068, 0.0, 0.89), (0.02, 0.0, 0.95)], [0.010, 0.008, 0.005], 6, mats["accent"]),
        ],
        "weapon_staff",
    )

    # Recurve Bow (CRITICAL: strictly 2 primitives, bowstring at +Y_blender -> -Z_gltf)
    objs["weapon_bow"] = assemble_static_parts(
        [
            make_tube([(0.0, 0.14, 0.42), (0.0, 0.03, 0.22), (0.0, 0.0, 0.0), (0.0, 0.03, -0.22), (0.0, 0.14, -0.42)], [0.012, 0.022, 0.026, 0.022, 0.012], 8, mats["wood"]),
            make_tube([(0.0, 0.14, 0.41), (0.0, 0.14, -0.41)], [0.004, 0.004], 5, mats["bone"]),
        ],
        "weapon_bow",
    )

    # Zweihander Runic Greatsword with winged crossguard, fuller groove & glowing runes
    objs["weapon_greatsword"] = assemble_static_parts(
        [
            make_beveled_box((0.0, -0.50, 0.0), (0.068, 0.96, 0.022), mats["steel"], "Root", bevel=0.007, taper_top=0.28),
            make_beveled_box((0.0, -0.40, 0.0), (0.026, 0.68, 0.026), mats["dark_steel"], "Root", bevel=0.004),
            make_beveled_box((0.0, -0.22, 0.0), (0.011, 0.08, 0.028), mats["glow"], "Root", bevel=0.002),
            make_beveled_box((0.0, -0.36, 0.0), (0.011, 0.08, 0.028), mats["glow"], "Root", bevel=0.002),
            make_beveled_box((0.0, -0.50, 0.0), (0.011, 0.08, 0.028), mats["glow"], "Root", bevel=0.002),
            make_beveled_box((0.0, -0.64, 0.0), (0.011, 0.07, 0.028), mats["glow"], "Root", bevel=0.002),
            make_beveled_box((0.0, -0.04, 0.0), (0.25, 0.036, 0.038), mats["accent"], "Root", bevel=0.008),
            make_beveled_box((-0.11, -0.065, 0.0), (0.065, 0.032, 0.026), mats["accent"], "Root", bevel=0.005, rot_deg=(0, 0, -28), taper_top=0.35),
            make_beveled_box((0.11, -0.065, 0.0), (0.065, 0.032, 0.026), mats["accent"], "Root", bevel=0.005, rot_deg=(0, 0, 28), taper_top=0.35),
            make_icosphere((0.0, -0.042, 0.0), (0.030, 0.028, 0.030), mats["glow"], "Root", subdivs=1),
            make_lathe([(0.019, 0.0), (0.021, 0.23)], 8, mats["leather"], "Root", rot_deg=(90, 0, 0)),
            make_icosphere((0.0, 0.24, 0.0), (0.036, 0.036, 0.032), mats["accent"], "Root", subdivs=1),
        ],
        "weapon_greatsword",
    )

    objs["weapon_wand"] = assemble_static_parts(
        [
            make_lathe([(0.014, -0.05), (0.008, 0.25)], 8, mats["wood"], "Root", rot_deg=(-90, 0, 0)),
            make_icosphere((0.0, -0.27, 0.0), (0.030, 0.030, 0.030), mats["glow"], "Root", subdivs=1),
        ],
        "weapon_wand",
    )
    objs["weapon_orb"] = assemble_static_parts(
        [make_icosphere((0.0, 0.0, 0.0), (0.068, 0.068, 0.068), mats["glow"], "Root", subdivs=2)],
        "weapon_orb",
    )
    objs["weapon_hammer"] = assemble_static_parts(
        [
            make_lathe([(0.018, -0.08), (0.018, 0.36)], 8, mats["wood"], "Root", rot_deg=(-90, 0, 0)),
            make_beveled_box((0.0, -0.34, 0.0), (0.145, 0.098, 0.098), mats["dark_steel"], "Root", bevel=0.012),
            make_beveled_box((0.0, -0.34, 0.0), (0.16, 0.04, 0.06), mats["accent"], "Root", bevel=0.005),
        ],
        "weapon_hammer",
    )
    objs["weapon_lute"] = assemble_static_parts(
        [
            make_icosphere((0.0, 0.0, 0.0), (0.125, 0.065, 0.165), mats["wood"], "Root", subdivs=2),
            make_beveled_box((0.0, -0.02, 0.24), (0.036, 0.024, 0.28), mats["leather"], "Root", bevel=0.004),
            make_icosphere((0.0, -0.062, 0.02), (0.032, 0.008, 0.032), mats["accent"], "Root", subdivs=1),
        ],
        "weapon_lute",
    )
    objs["weapon_cutlass"] = assemble_static_parts(
        [
            make_beveled_box((0.0, -0.26, 0.0), (0.044, 0.48, 0.014), mats["steel"], "Root", bevel=0.004, rot_deg=(0, 0, -6.0)),
            make_beveled_box((0.0, -0.02, 0.0), (0.09, 0.05, 0.06), mats["accent"], "Root", bevel=0.008),
        ],
        "weapon_cutlass",
    )
    objs["weapon_grimoire"] = assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.0), (0.16, 0.045, 0.22), mats["leather"], "Root", bevel=0.006),
            make_beveled_box((0.0, 0.01, 0.0), (0.13, 0.036, 0.19), mats["bone"], "Root", bevel=0.004),
            make_beveled_box((0.0, -0.025, 0.0), (0.05, 0.012, 0.05), mats["accent"], "Root", bevel=0.003),
        ],
        "weapon_grimoire",
    )
    objs["weapon_chalice"] = assemble_static_parts(
        [
            make_lathe([(0.042, 0.0), (0.014, 0.05), (0.016, 0.11), (0.052, 0.16), (0.056, 0.21)], 12, mats["accent"], "Root"),
            make_icosphere((0.0, 0.0, 0.20), (0.034, 0.034, 0.034), mats["glow"], "Root", subdivs=1),
        ],
        "weapon_chalice",
    )
    return objs


def _create_headgear_meshes(mats: Dict[str, bpy.types.Material]) -> Dict[str, bpy.types.Object]:
    objs: Dict[str, bpy.types.Object] = {}

    objs["hg_helm"] = assemble_static_parts(
        [
            make_lathe([(0.125, -0.01), (0.125, 0.14), (0.115, 0.21), (0.04, 0.245), (0.002, 0.25)], 16, mats["steel"], "Head"),
            make_beveled_box((0.0, -0.120, 0.132), (0.21, 0.024, 0.022), mats["accent"], "Head", bevel=0.004),
            make_beveled_box((0.0, -0.119, 0.105), (0.024, 0.026, 0.19), mats["accent"], "Head", bevel=0.004),
            make_beveled_box((-0.048, -0.119, 0.110), (0.056, 0.024, 0.020), mats["dark_steel"], "Head", bevel=0.003, rot_deg=(0, 0, -20)),
            make_beveled_box((0.048, -0.119, 0.110), (0.056, 0.024, 0.020), mats["dark_steel"], "Head", bevel=0.003, rot_deg=(0, 0, 20)),
            make_beveled_box((-0.038, -0.120, 0.058), (0.038, 0.022, 0.012), mats["dark_steel"], "Head", bevel=0.002, rot_deg=(0, 0, -16)),
            make_beveled_box((0.038, -0.120, 0.058), (0.038, 0.022, 0.012), mats["dark_steel"], "Head", bevel=0.002, rot_deg=(0, 0, 16)),
            make_beveled_box((0.0, 0.02, 0.265), (0.032, 0.18, 0.065), mats["cloth"], "Head", bevel=0.008),
        ],
        "hg_helm",
    )
    objs["hg_winged_helm"] = assemble_static_parts(
        [
            make_open_cowl([(0.122, 0.055, 50.0), (0.124, 0.120, 26.0), (0.120, 0.155, 0.0), (0.095, 0.22, 0.0), (0.005, 0.245, 0.0)], 20, mats["steel"], "Head", wall_thickness=0.012),
            make_beveled_box((-0.14, 0.02, 0.20), (0.024, 0.12, 0.20), mats["accent"], "Head", bevel=0.004, rot_deg=(-18, -32, 0)),
            make_beveled_box((0.14, 0.02, 0.20), (0.024, 0.12, 0.20), mats["accent"], "Head", bevel=0.004, rot_deg=(-18, 32, 0)),
        ],
        "hg_winged_helm",
    )
    objs["hg_horned_helm"] = assemble_static_parts(
        [
            make_open_cowl([(0.128, 0.035, 58.0), (0.128, 0.115, 28.0), (0.122, 0.165, 0.0), (0.090, 0.225, 0.0), (0.005, 0.248, 0.0)], 22, mats["dark_steel"], "Head", wall_thickness=0.014),
            # Cheek-guard side plates & flared brow V-ridge + central nasal bar
            make_beveled_box((-0.088, -0.086, 0.048), (0.052, 0.068, 0.086), mats["dark_steel"], "Head", bevel=0.006, rot_deg=(0, 0, -28), taper_bot=0.72),
            make_beveled_box((0.088, -0.086, 0.048), (0.052, 0.068, 0.086), mats["dark_steel"], "Head", bevel=0.006, rot_deg=(0, 0, 28), taper_bot=0.72),
            make_beveled_box((0.0, -0.126, 0.115), (0.026, 0.028, 0.125), mats["accent"], "Head", bevel=0.004, taper_bot=0.60),
            make_beveled_box((-0.054, -0.122, 0.145), (0.095, 0.028, 0.024), mats["accent"], "Head", bevel=0.004, rot_deg=(0, -18, -16)),
            make_beveled_box((0.054, -0.122, 0.145), (0.095, 0.028, 0.024), mats["accent"], "Head", bevel=0.004, rot_deg=(0, 18, 16)),
            # Raised gold crown ridge over top crest
            make_beveled_box((0.0, 0.005, 0.236), (0.028, 0.195, 0.044), mats["accent"], "Head", bevel=0.005, taper_top=0.65),
            # Recessed glowing eye-slit embers
            make_icosphere((-0.042, -0.106, 0.118), (0.018, 0.008, 0.009), mats["glow"], "Head", subdivs=1, rot_deg=(0, 0, -14)),
            make_icosphere((0.042, -0.106, 0.118), (0.018, 0.008, 0.009), mats["glow"], "Head", subdivs=1, rot_deg=(0, 0, 14)),
            # Gold horn ferrule collars & sweeping curved dark-steel / bone horns
            make_icosphere((-0.115, -0.008, 0.160), (0.032, 0.032, 0.032), mats["accent"], "Head", subdivs=1),
            make_icosphere((0.115, -0.008, 0.160), (0.032, 0.032, 0.032), mats["accent"], "Head", subdivs=1),
            make_tube([(-0.112, -0.005, 0.160), (-0.185, -0.028, 0.215), (-0.212, -0.048, 0.295), (-0.175, -0.062, 0.375)], [0.028, 0.022, 0.014, 0.005], 8, mats["bone"]),
            make_tube([(0.112, -0.005, 0.160), (0.185, -0.028, 0.215), (0.212, -0.048, 0.295), (0.175, -0.062, 0.375)], [0.028, 0.022, 0.014, 0.005], 8, mats["bone"]),
        ],
        "hg_horned_helm",
    )
    objs["hg_scifi_visor"] = assemble_static_parts(
        [
            make_lathe([(0.124, 0.00), (0.124, 0.16), (0.10, 0.23), (0.005, 0.245)], 16, mats["dark_steel"], "Head"),
            make_beveled_box((0.0, -0.11, 0.12), (0.19, 0.05, 0.048), mats["glow"], "Head", bevel=0.008),
        ],
        "hg_scifi_visor",
    )
    objs["hg_brass_goggles"] = assemble_static_parts(
        [
            make_lathe([(0.118, 0.10), (0.115, 0.17), (0.06, 0.23), (0.005, 0.24)], 14, mats["leather"], "Head"),
            make_icosphere((-0.048, -0.112, 0.125), (0.036, 0.022, 0.036), mats["accent"], "Head", subdivs=1),
            make_icosphere((0.048, -0.112, 0.125), (0.036, 0.022, 0.036), mats["accent"], "Head", subdivs=1),
            make_icosphere((-0.048, -0.128, 0.125), (0.022, 0.012, 0.022), mats["glow"], "Head", subdivs=1),
            make_icosphere((0.048, -0.128, 0.125), (0.022, 0.012, 0.022), mats["glow"], "Head", subdivs=1),
        ],
        "hg_brass_goggles",
    )
    objs["hg_circlet"] = assemble_static_parts(
        [
            make_lathe([(0.112, 0.145), (0.112, 0.17)], 18, mats["accent"], "Head"),
            make_icosphere((0.0, -0.114, 0.165), (0.022, 0.014, 0.030), mats["glow"], "Head", subdivs=1),
        ],
        "hg_circlet",
    )
    objs["hg_hood"] = assemble_static_parts(
        [
            make_open_cowl(
                [(0.136, -0.015, 42.0), (0.138, 0.045, 52.0), (0.136, 0.105, 50.0), (0.126, 0.155, 22.0), (0.112, 0.220, 0.0), (0.048, 0.265, 0.0), (0.005, 0.275, 0.0)],
                20,
                mats["cloth"],
                "Head",
                scale_xy=(0.98, 1.14),
                wall_thickness=0.016,
            ),
        ],
        "hg_hood",
    )
    objs["hg_wizard_hat"] = assemble_static_parts(
        [
            make_lathe([(0.23, 0.155), (0.122, 0.165), (0.105, 0.24), (0.048, 0.42), (0.004, 0.56)], 18, mats["cloth"], "Head"),
            make_lathe([(0.125, 0.168), (0.122, 0.195)], 18, mats["accent"], "Head"),
        ],
        "hg_wizard_hat",
    )
    objs["hg_antler_crown"] = assemble_static_parts(
        [
            make_tube([(-0.08, 0.0, 0.18), (-0.15, 0.0, 0.28), (-0.22, -0.03, 0.40)], [0.014, 0.011, 0.005], 6, mats["wood"]),
            make_tube([(-0.14, 0.0, 0.27), (-0.11, -0.06, 0.36)], [0.009, 0.004], 5, mats["wood"]),
            make_tube([(0.08, 0.0, 0.18), (0.15, 0.0, 0.28), (0.22, -0.03, 0.40)], [0.014, 0.011, 0.005], 6, mats["wood"]),
            make_tube([(0.14, 0.0, 0.27), (0.11, -0.06, 0.36)], [0.009, 0.004], 5, mats["wood"]),
        ],
        "hg_antler_crown",
    )
    objs["hg_horns"] = assemble_static_parts(
        [
            # Sculpted BG3-inspired sweeping ribbed Tiefling horns emerging cleanly above temple hairline
            make_lathe([(0.028, 0.0), (0.025, 0.012), (0.021, 0.020)], 16, mats["skin"], "Head", offset=(-0.058, -0.062, 0.178), rot_deg=(-34, -24, 0)),
            make_lathe([(0.028, 0.0), (0.025, 0.012), (0.021, 0.020)], 16, mats["skin"], "Head", offset=(0.058, -0.062, 0.178), rot_deg=(-34, 24, 0)),
            make_tube(
                [
                    (-0.058, -0.062, 0.180),
                    (-0.094, -0.048, 0.224),
                    (-0.126, -0.008, 0.272),
                    (-0.140, 0.048, 0.324),
                    (-0.122, 0.095, 0.366),
                    (-0.090, 0.105, 0.394),
                ],
                [0.024, 0.021, 0.018, 0.014, 0.009, 0.003],
                14,
                mats["dark_steel"],
            ),
            make_tube(
                [
                    (0.058, -0.062, 0.180),
                    (0.094, -0.048, 0.224),
                    (0.126, -0.008, 0.272),
                    (0.140, 0.048, 0.324),
                    (0.122, 0.095, 0.366),
                    (0.090, 0.105, 0.394),
                ],
                [0.024, 0.021, 0.018, 0.014, 0.009, 0.003],
                14,
                mats["dark_steel"],
            ),
            # Sleek tapered keratin growth rings along both Tiefling horns
            make_lathe([(0.025, 0.0), (0.026, 0.007), (0.024, 0.014)], 14, mats["accent"], "Head", offset=(-0.088, -0.050, 0.214), rot_deg=(-32, -25, 0)),
            make_lathe([(0.025, 0.0), (0.026, 0.007), (0.024, 0.014)], 14, mats["accent"], "Head", offset=(0.088, -0.050, 0.214), rot_deg=(-32, 25, 0)),
            make_lathe([(0.021, 0.0), (0.022, 0.006), (0.020, 0.012)], 14, mats["dark_steel"], "Head", offset=(-0.118, -0.018, 0.256), rot_deg=(-25, -20, 0)),
            make_lathe([(0.021, 0.0), (0.022, 0.006), (0.020, 0.012)], 14, mats["dark_steel"], "Head", offset=(0.118, -0.018, 0.256), rot_deg=(-25, 20, 0)),
        ],
        "hg_horns",
    )
    objs["hg_feather_beret"] = assemble_static_parts(
        [
            make_lathe([(0.12, 0.14), (0.148, 0.185), (0.11, 0.225), (0.005, 0.235)], 16, mats["cloth"], "Head", rot_deg=(0, 10, 0)),
            make_beveled_box((0.12, 0.05, 0.24), (0.02, 0.14, 0.04), mats["accent"], "Head", bevel=0.003, rot_deg=(24, 18, 0)),
        ],
        "hg_feather_beret",
    )
    objs["hg_tricorn"] = assemble_static_parts(
        [make_lathe([(0.19, 0.16), (0.12, 0.19), (0.10, 0.25), (0.005, 0.26)], 12, mats["dark_steel"], "Head")],
        "hg_tricorn",
    )
    objs["hg_halo"] = assemble_static_parts(
        [make_tube([(0.14, 0.0, 0.30), (0.0, -0.14, 0.30), (-0.14, 0.0, 0.30), (0.0, 0.14, 0.30), (0.14, 0.0, 0.30)], [0.012] * 5, 8, mats["glow"], cap_ends=False)],
        "hg_halo",
    )

    # Racial Features
    objs["race_ears_elf"] = assemble_static_parts(
        [
            subdivide_rig_part(make_tube([(-0.088, 0.006, 0.095), (-0.118, 0.022, 0.118), (-0.156, 0.048, 0.145), (-0.188, 0.072, 0.172)], [0.020, 0.017, 0.010, 0.003], 8, mats["skin"])),
            subdivide_rig_part(make_tube([(0.088, 0.006, 0.095), (0.118, 0.022, 0.118), (0.156, 0.048, 0.145), (0.188, 0.072, 0.172)], [0.020, 0.017, 0.010, 0.003], 8, mats["skin"])),
        ],
        "race_ears_elf",
    )
    objs["race_beard_dwarf"] = assemble_static_parts(
        [
            make_beveled_box((0.0, -0.098, 0.01), (0.135, 0.068, 0.175), mats["hair"], "Head", bevel=0.018, taper_bot=0.62),
            make_beveled_box((0.0, -0.12, -0.04), (0.045, 0.024, 0.036), mats["accent"], "Head", bevel=0.005),
        ],
        "race_beard_dwarf",
    )
    objs["race_tusks_orc"] = assemble_static_parts(
        [
            make_tube([(-0.032, -0.095, 0.055), (-0.038, -0.115, 0.092)], [0.009, 0.003], 6, mats["bone"]),
            make_tube([(0.032, -0.095, 0.055), (0.038, -0.115, 0.092)], [0.009, 0.003], 6, mats["bone"]),
        ],
        "race_tusks_orc",
    )
    objs["race_snout_dragonborn"] = assemble_static_parts(
        [make_beveled_box((0.0, -0.115, 0.09), (0.086, 0.080, 0.070), mats["skin"], "Head", bevel=0.014, taper_top=0.82)],
        "race_snout_dragonborn",
    )

    # 5 Explicit Facial Hair Styles
    objs["facial_hair_stubble"] = assemble_static_parts(
        [make_beveled_box((0.0, -0.086, 0.045), (0.092, 0.032, 0.048), mats["hair"], "Head", bevel=0.012, taper_bot=0.72)],
        "facial_hair_stubble",
    )
    objs["facial_hair_short_beard"] = assemble_static_parts(
        [make_beveled_box((0.0, -0.094, 0.032), (0.110, 0.048, 0.082), mats["hair"], "Head", bevel=0.014, taper_bot=0.68)],
        "facial_hair_short_beard",
    )
    objs["facial_hair_full_beard"] = assemble_static_parts(
        [make_beveled_box((0.0, -0.098, 0.012), (0.128, 0.062, 0.145), mats["hair"], "Head", bevel=0.016, taper_bot=0.64)],
        "facial_hair_full_beard",
    )
    objs["facial_hair_braided_beard"] = assemble_static_parts(
        [
            make_tube([(-0.032, -0.095, 0.045), (-0.036, -0.105, -0.065), (-0.028, -0.11, -0.115)], [0.022, 0.018, 0.010], 7, mats["hair"]),
            make_tube([(0.032, -0.095, 0.045), (0.036, -0.105, -0.065), (0.028, -0.11, -0.115)], [0.022, 0.018, 0.010], 7, mats["hair"]),
            make_beveled_box((-0.034, -0.105, -0.072), (0.030, 0.026, 0.020), mats["accent"], "Head", bevel=0.004),
            make_beveled_box((0.034, -0.105, -0.072), (0.030, 0.026, 0.020), mats["accent"], "Head", bevel=0.004),
        ],
        "facial_hair_braided_beard",
    )
    objs["facial_hair_goatee"] = assemble_static_parts(
        [make_beveled_box((0.0, -0.096, 0.036), (0.056, 0.034, 0.068), mats["hair"], "Head", bevel=0.010, taper_bot=0.55)],
        "facial_hair_goatee",
    )

    # 11 Sculpted Layered Ribbon Hairstyles ('bald' uses none)
    def _cap_parts() -> List[RigPart]:
        return [
            # Full enclosed crown dome tilted slightly backward so forehead breathes naturally (no bowl-cut shelf!)
            make_lathe(
                [(0.105, 0.168), (0.109, 0.194), (0.092, 0.220), (0.052, 0.234), (0.004, 0.238)],
                22,
                mats["hair"],
                "Head",
                offset=(0.0, 0.012, 0.0),
                rot_deg=(-14.0, 0.0, 0.0),
                scale_xy=(0.98, 1.00),
            ),
            # Side & nape hairline drape
            make_open_cowl(
                [(0.105, 0.080, 66.0), (0.109, 0.138, 56.0), (0.106, 0.178, 36.0)],
                22,
                mats["hair"],
                "Head",
                scale_xy=(0.98, 1.04),
                wall_thickness=0.012,
            ),
        ]

    def _curtain_locks(length_z: float, wave: float = 0.0) -> List[RigPart]:
        locks: List[RigPart] = _cap_parts()
        for idx, ang_deg in enumerate((-132, -96, -60, -25, 25, 60, 96, 132, 158, -158)):
            a = math.radians(ang_deg)
            rx = math.sin(a) * 0.109
            ry = math.cos(a) * 0.114
            if ry < -0.055:
                continue  # leave center face clearly exposed
            w_sway = math.sin(idx * 1.4) * wave
            pts = [
                (rx, ry, 0.175),
                (rx * 1.08 + w_sway * 0.4, ry * 1.08, 0.095),
                (rx * 1.12 - w_sway * 0.6, ry * 1.15, 0.095 - length_z * 0.55),
                (rx * 1.05 + w_sway, ry * 1.16, 0.095 - length_z),
            ]
            locks.append(make_hair_ribbon_strand(pts, [0.056, 0.060, 0.050, 0.022], 0.018, mats["hair"], "Head"))
        return locks

    objs["hair_short"] = assemble_static_parts(
        _cap_parts()
        + [
            make_hair_ribbon_strand([(-0.048, -0.094, 0.194), (-0.010, -0.106, 0.214), (0.056, -0.088, 0.194)], [0.044, 0.050, 0.036], 0.016, mats["hair"], "Head"),
            make_hair_ribbon_strand([(-0.082, -0.068, 0.180), (-0.098, -0.058, 0.135), (-0.096, -0.035, 0.095)], [0.030, 0.026, 0.014], 0.012, mats["hair"], "Head"),
            make_hair_ribbon_strand([(0.082, -0.068, 0.180), (0.098, -0.058, 0.135), (0.096, -0.035, 0.095)], [0.030, 0.026, 0.014], 0.012, mats["hair"], "Head"),
        ],
        "hair_short",
    )
    objs["hair_long"] = assemble_static_parts(
        _curtain_locks(0.28, wave=0.010)
        + [
            make_hair_ribbon_strand([(-0.008, -0.042, 0.218), (-0.045, -0.092, 0.184), (-0.094, -0.068, 0.130), (-0.105, -0.052, 0.035), (-0.096, -0.042, -0.095)], [0.012, 0.036, 0.042, 0.038, 0.018], 0.014, mats["hair"], "Head"),
            make_hair_ribbon_strand([(0.008, -0.042, 0.218), (0.045, -0.092, 0.184), (0.094, -0.068, 0.130), (0.105, -0.052, 0.035), (0.096, -0.042, -0.095)], [0.012, 0.036, 0.042, 0.038, 0.018], 0.014, mats["hair"], "Head"),
        ],
        "hair_long",
    )
    objs["hair_wavy"] = assemble_static_parts(
        _curtain_locks(0.22, wave=0.022)
        + [
            make_hair_ribbon_strand([(-0.008, -0.042, 0.218), (-0.042, -0.092, 0.184), (-0.092, -0.068, 0.134), (-0.108, -0.045, 0.072), (-0.092, -0.025, -0.03)], [0.012, 0.038, 0.044, 0.046, 0.022], 0.016, mats["hair"], "Head"),
            make_hair_ribbon_strand([(0.008, -0.042, 0.218), (0.042, -0.092, 0.184), (0.092, -0.068, 0.134), (0.108, -0.045, 0.072), (0.092, -0.025, -0.03)], [0.012, 0.038, 0.044, 0.046, 0.022], 0.016, mats["hair"], "Head"),
        ],
        "hair_wavy",
    )
    objs["hair_bob"] = assemble_static_parts(
        _curtain_locks(0.11, wave=0.005)
        + [
            make_hair_ribbon_strand([(-0.008, -0.042, 0.218), (-0.042, -0.090, 0.182), (-0.092, -0.058, 0.136), (-0.102, -0.052, 0.075), (-0.085, -0.062, 0.02)], [0.012, 0.036, 0.044, 0.046, 0.028], 0.016, mats["hair"], "Head"),
            make_hair_ribbon_strand([(0.008, -0.042, 0.218), (0.042, -0.090, 0.182), (0.092, -0.058, 0.136), (0.102, -0.052, 0.075), (0.085, -0.062, 0.02)], [0.012, 0.036, 0.044, 0.046, 0.028], 0.016, mats["hair"], "Head"),
        ],
        "hair_bob",
    )
    objs["hair_topknot"] = assemble_static_parts(
        _cap_parts()
        + [
            make_lathe([(0.024, 0.225), (0.052, 0.275), (0.024, 0.33)], 12, mats["hair"], "Head", offset=(0.0, 0.035, 0.0)),
            make_lathe([(0.032, 0.232), (0.034, 0.252)], 12, mats["accent"], "Head", offset=(0.0, 0.035, 0.0)),
        ],
        "hair_topknot",
    )
    objs["hair_ponytail"] = assemble_static_parts(
        _cap_parts()
        + [
            make_lathe([(0.026, 0.19), (0.030, 0.21)], 10, mats["accent"], "Head", offset=(0.0, 0.115, 0.0)),
            make_hair_ribbon_strand([(0.0, 0.115, 0.195), (0.0, 0.155, 0.08), (0.0, 0.175, -0.08), (0.0, 0.165, -0.22)], [0.045, 0.062, 0.048, 0.018], 0.022, mats["hair"], "Head"),
        ],
        "hair_ponytail",
    )
    objs["hair_braided"] = assemble_static_parts(
        _cap_parts()
        + [
            make_tube([(0.0, 0.105, 0.19), (0.0, 0.125, 0.07), (0.0, 0.128, -0.06), (0.0, 0.122, -0.20)], [0.032, 0.036, 0.028, 0.014], 8, mats["hair"]),
            make_hair_ribbon_strand([(-0.085, -0.05, 0.175), (-0.10, -0.04, 0.06), (-0.09, -0.05, -0.06)], [0.028, 0.028, 0.016], 0.016, mats["hair"], "Head"),
            make_hair_ribbon_strand([(0.085, -0.05, 0.175), (0.10, -0.04, 0.06), (0.09, -0.05, -0.06)], [0.028, 0.028, 0.016], 0.016, mats["hair"], "Head"),
        ],
        "hair_braided",
    )
    objs["hair_twin_braids"] = assemble_static_parts(
        _cap_parts()
        + [
            make_tube([(-0.092, 0.0, 0.15), (-0.110, -0.04, 0.02), (-0.102, -0.06, -0.14)], [0.026, 0.024, 0.010], 7, mats["hair"]),
            make_tube([(0.092, 0.0, 0.15), (0.110, -0.04, 0.02), (0.102, -0.06, -0.14)], [0.026, 0.024, 0.010], 7, mats["hair"]),
        ],
        "hair_twin_braids",
    )
    objs["hair_mohawk"] = assemble_static_parts(
        [
            make_beveled_box((0.0, 0.01, 0.225), (0.046, 0.19, 0.115), mats["hair"], "Head", bevel=0.012, taper_top=0.45),
            make_hair_ribbon_strand([(0.0, -0.08, 0.21), (0.0, -0.01, 0.295), (0.0, 0.10, 0.24), (0.0, 0.125, 0.08)], [0.042, 0.046, 0.044, 0.022], 0.022, mats["hair"], "Head"),
        ],
        "hair_mohawk",
    )
    objs["hair_swept"] = assemble_static_parts(
        _cap_parts()
        + [
            make_hair_ribbon_strand([(-0.04, -0.092, 0.185), (0.02, -0.092, 0.225), (0.06, 0.02, 0.232), (0.05, 0.115, 0.14)], [0.052, 0.064, 0.062, 0.036], 0.018, mats["hair"], "Head"),
            make_hair_ribbon_strand([(0.06, -0.072, 0.175), (0.098, -0.01, 0.185), (0.092, 0.095, 0.11)], [0.038, 0.046, 0.028], 0.015, mats["hair"], "Head"),
        ],
        "hair_swept",
    )
    objs["hair_curls"] = assemble_static_parts(
        _cap_parts()
        + [
            make_icosphere((math.cos(a) * 0.105, math.sin(a) * 0.110, z_p), (0.042, 0.042, 0.042), mats["hair"], "Head", subdivs=1)
            for z_p, angs in ((0.20, (0.0, 0.9, 1.8, 2.7, 3.6, 4.5, 5.4)), (0.12, (0.3, 1.1, 1.9, 2.7, 3.5)))
            for a in angs
            if math.sin(a) > -0.35 or z_p > 0.18
        ],
        "hair_curls",
    )
    return objs


def _create_back_meshes(mats: Dict[str, bpy.types.Material]) -> Dict[str, bpy.types.Object]:
    objs: Dict[str, bpy.types.Object] = {}
    objs["back_cape"] = assemble_static_parts(
        make_tattered_cloak(mats, bone_a="Spine_Upper"),
        "back_cape",
    )
    objs["back_backpack"] = assemble_static_parts(
        [
            make_beveled_box((0.0, 0.11, -0.14), (0.24, 0.15, 0.28), mats["leather"], "Spine_Upper", bevel=0.016),
            make_beveled_box((0.0, 0.19, -0.11), (0.18, 0.032, 0.14), mats["leather"], "Spine_Upper", bevel=0.008),
            make_beveled_box((-0.07, 0.195, -0.15), (0.026, 0.024, 0.18), mats["accent"], "Spine_Upper", bevel=0.004),
            make_beveled_box((0.07, 0.195, -0.15), (0.026, 0.024, 0.18), mats["accent"], "Spine_Upper", bevel=0.004),
            make_lathe([(0.050, -0.13), (0.050, 0.13)], 10, mats["cloth"], "Spine_Upper", offset=(0.0, 0.11, 0.04), rot_deg=(0, 90, 0)),
        ],
        "back_backpack",
    )
    objs["back_wings"] = assemble_static_parts(
        make_wing(-1, (-0.08, 0.08, 0.0), 0.56, 0.56, mats["accent"], mats["feather"], "Spine_Upper", "Spine_Upper", feathered=True)
        + make_wing(1, (0.08, 0.08, 0.0), 0.56, 0.56, mats["accent"], mats["feather"], "Spine_Upper", "Spine_Upper", feathered=True),
        "back_wings",
    )
    objs["back_thruster"] = assemble_static_parts(
        [
            make_beveled_box((0.0, 0.10, -0.12), (0.24, 0.12, 0.24), mats["dark_steel"], "Spine_Upper", bevel=0.012),
            make_lathe([(0.045, -0.26), (0.036, -0.12), (0.048, 0.02)], 10, mats["steel"], "Spine_Upper", offset=(-0.10, 0.14, -0.08)),
            make_lathe([(0.045, -0.26), (0.036, -0.12), (0.048, 0.02)], 10, mats["steel"], "Spine_Upper", offset=(0.10, 0.14, -0.08)),
            make_icosphere((-0.10, 0.14, -0.26), (0.035, 0.035, 0.048), mats["glow"], "Spine_Upper", subdivs=1),
            make_icosphere((0.10, 0.14, -0.26), (0.035, 0.035, 0.048), mats["glow"], "Spine_Upper", subdivs=1),
        ],
        "back_thruster",
    )
    return objs


def build_all_humanoid_assets(out_root: str) -> Dict[str, Tuple[str, int]]:
    results: Dict[str, Tuple[str, int]] = {}
    chars_dir = os.path.join(out_root, "characters")
    weap_dir = os.path.join(out_root, "weapons")

    for key, (frame, body) in HUMANOID_VARIANTS.items():
        rel = f"/assets/characters/{key}.glb"
        full = os.path.join(chars_dir, f"{key}.glb")
        sz = build_humanoid_rig_glb(key, frame, body, full)
        results[key] = (rel, sz)

    for kit_name, builder_fn in (
        ("weapons_kit", _create_weapon_meshes),
        ("headgear_kit", _create_headgear_meshes),
        ("back_kit", _create_back_meshes),
    ):
        reset_scene()
        bank = MaterialBank()
        mats = make_semantic_materials(bank)
        builder_fn(mats)
        full = os.path.join(weap_dir, f"{kit_name}.glb")
        sz = export_glb(full, include_animations=False)
        results[kit_name] = (f"/assets/weapons/{kit_name}.glb", sz)

    return results
