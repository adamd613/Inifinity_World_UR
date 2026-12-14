"""
Procedural Blender 5.2 biome prop kit & animated interactable sculpture forge.

Generates compressed multi-mesh Draco .glb prop packs into `public/assets/props/`:
  - biome_wilderness.glb
  - biome_dungeon.glb
  - biome_tavern.glb
  - biome_nautical.glb
  - biome_arcane_scifi.glb
  - interactables_kit.glb
"""

from __future__ import annotations

import math
import os
from typing import Callable, Dict, List, Tuple

import bmesh  # type: ignore
import bpy  # type: ignore

from .mesh_utils import (
    MaterialBank,
    RigPart,
    assemble_static_parts as _assemble_static_raw,
    bake_procedural_vertex_ao_and_wear,
    export_glb,
    make_bark_tube,
    make_beveled_box,
    make_faceted_rock,
    make_foliage_cluster,
    make_icosphere,
    make_lathe,
    make_palm_frond,
    make_pine_tier,
    make_tube,
    reset_scene,
)


def assemble_static_parts(parts: List[RigPart], mesh_name: str, origin: Tuple[float, float, float] = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    """Assemble and triangulate static prop geometry so glTF exports clean tangent attributes and baked vertex AO."""
    obj = _assemble_static_raw(parts, mesh_name, origin=origin)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    bake_procedural_vertex_ao_and_wear(obj.data)
    return obj


def _create_prop_materials(bank: MaterialBank) -> Dict[str, bpy.types.Material]:
    """Create rich PBR palette tailored for gritty dark-fantasy tactical environments."""
    return {
        "stone_dark": bank.get("StoneDark", (0.19, 0.20, 0.23), roughness=0.90, metallic=0.03),
        "stone_mid": bank.get("StoneMid", (0.31, 0.32, 0.34), roughness=0.88, metallic=0.03),
        "stone_warm": bank.get("StoneWarm", (0.46, 0.40, 0.31), roughness=0.88, metallic=0.02),
        "stone_slate": bank.get("StoneSlate", (0.24, 0.27, 0.32), roughness=0.88, metallic=0.04),
        "obsidian": bank.get("Obsidian", (0.09, 0.09, 0.12), roughness=0.35, metallic=0.28),
        "wood_dark": bank.get("WoodDark", (0.20, 0.13, 0.08), roughness=0.82),
        "wood_mid": bank.get("WoodMid", (0.36, 0.23, 0.13), roughness=0.78),
        "wood_charred": bank.get("WoodCharred", (0.09, 0.07, 0.06), roughness=0.94),
        "bark": bank.get("Bark", (0.22, 0.16, 0.11), roughness=0.92),
        "bark_dead": bank.get("BarkDead", (0.34, 0.31, 0.27), roughness=0.92),
        "palm_trunk": bank.get("PalmTrunk", (0.36, 0.27, 0.19), roughness=0.90),
        "palm_crownshaft": bank.get("PalmCrown", (0.24, 0.33, 0.14), roughness=0.76),
        "palm_frond": bank.get("PalmFrond", (0.11, 0.32, 0.11), roughness=0.64),
        "palm_frond_lit": bank.get("PalmFrondLit", (0.22, 0.45, 0.13), roughness=0.60),
        "foliage": bank.get("Foliage", (0.15, 0.30, 0.13), roughness=0.78),
        "foliage_lush": bank.get("FoliageLush", (0.21, 0.40, 0.16), roughness=0.72),
        "pine_needle": bank.get("PineNeedle", (0.08, 0.21, 0.11), roughness=0.80),
        "moss": bank.get("Moss", (0.18, 0.33, 0.13), roughness=0.88),
        "sand_base": bank.get("SandBase", (0.64, 0.56, 0.41), roughness=0.94),
        "snow": bank.get("Snow", (0.86, 0.90, 0.95), roughness=0.45, metallic=0.02),
        "berry_red": bank.get("BerryRed", (0.64, 0.12, 0.14), roughness=0.52),
        "coral_pink": bank.get("CoralPink", (0.76, 0.22, 0.30), roughness=0.66),
        "coral_teal": bank.get("CoralTeal", (0.10, 0.56, 0.62), roughness=0.60),
        "coral_gold": bank.get("CoralGold", (0.78, 0.46, 0.14), roughness=0.66),
        "water_clear": bank.get("WaterClear", (0.10, 0.58, 0.72), roughness=0.14, metallic=0.08),
        "straw": bank.get("Straw", (0.64, 0.50, 0.22), roughness=0.88),
        "iron": bank.get("Iron", (0.16, 0.17, 0.20), roughness=0.45, metallic=0.88),
        "steel": bank.get("Steel", (0.50, 0.54, 0.58), roughness=0.28, metallic=0.92),
        "brass": bank.get("Brass", (0.74, 0.54, 0.21), roughness=0.32, metallic=0.88),
        "copper": bank.get("Copper", (0.62, 0.33, 0.20), roughness=0.38, metallic=0.84),
        "cloth_red": bank.get("ClothRed", (0.44, 0.10, 0.11), roughness=0.82),
        "cloth_blue": bank.get("ClothBlue", (0.16, 0.26, 0.48), roughness=0.78),
        "cloth_green": bank.get("ClothGreen", (0.14, 0.36, 0.22), roughness=0.78),
        "cloth_canvas": bank.get("ClothCanvas", (0.56, 0.50, 0.40), roughness=0.86),
        "wax_cream": bank.get("WaxCream", (0.88, 0.82, 0.66), roughness=0.45),
        "glass_emerald": bank.get(
            "GlassEmerald",
            (0.14, 0.76, 0.44),
            roughness=0.16,
            metallic=0.08,
            emit_rgb=(0.12, 0.65, 0.34),
            emit_strength=0.65,
        ),
        "parchment": bank.get("Parchment", (0.78, 0.71, 0.55), roughness=0.80),
        "bone": bank.get("Bone", (0.72, 0.67, 0.56), roughness=0.68),
        "crystal_arc": bank.get(
            "CrystalArc",
            (0.24, 0.68, 0.96),
            roughness=0.16,
            metallic=0.12,
            emit_rgb=(0.18, 0.60, 0.98),
            emit_strength=1.15,
        ),
        "crystal_ice": bank.get(
            "CrystalIce",
            (0.56, 0.84, 0.96),
            roughness=0.18,
            metallic=0.06,
            emit_rgb=(0.35, 0.72, 0.95),
            emit_strength=0.45,
        ),
        "lava_glow": bank.get(
            "LavaGlow",
            (0.96, 0.34, 0.06),
            roughness=0.38,
            emit_rgb=(1.0, 0.36, 0.05),
            emit_strength=2.2,
        ),
        "shroom_cap": bank.get(
            "ShroomCap",
            (0.28, 0.55, 0.84),
            roughness=0.38,
            emit_rgb=(0.22, 0.65, 0.92),
            emit_strength=0.85,
        ),
        "shroom_stalk": bank.get("ShroomStalk", (0.68, 0.66, 0.58), roughness=0.72),
        "rune_glow": bank.get(
            "RuneGlow",
            (0.95, 0.68, 0.22),
            roughness=0.25,
            emit_rgb=(1.0, 0.66, 0.18),
            emit_strength=1.9,
        ),
        "tech_hull": bank.get("TechHull", (0.24, 0.28, 0.34), roughness=0.36, metallic=0.78),
        "tech_cyan": bank.get(
            "TechCyan",
            (0.18, 0.85, 0.95),
            roughness=0.20,
            emit_rgb=(0.16, 0.86, 0.98),
            emit_strength=2.1,
        ),
    }


def _place_crag_cluster(
    parts: List[RigPart],
    specs: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float], int]],
    mat: bpy.types.Material,
    noise_amp: float = 0.14,
    cleave_planes: int = 6,
    subdivs: int = 1,
) -> None:
    for center, radii, rot_deg, seed in specs:
        parts.append(
            make_faceted_rock(
                center,
                radii,
                mat,
                "Root",
                subdivs=subdivs,
                noise_amp=noise_amp,
                noise_seed=seed,
                rot_deg=rot_deg,
                cleave_planes=cleave_planes,
                flat_base=True,
                smooth=False,
            )
        )


def _place_foliage_cluster(
    parts: List[RigPart],
    specs: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float], int]],
    mat: bpy.types.Material,
    lobe_amp: float = 0.18,
    subdivs: int = 1,
) -> None:
    for center, radii, rot_deg, seed in specs:
        parts.append(
            make_foliage_cluster(
                center,
                radii,
                mat,
                "Root",
                subdivs=subdivs,
                lobe_amp=lobe_amp,
                seed=seed,
                rot_deg=rot_deg,
                smooth=False,
            )
        )


# ---------------------------------------------------------------------------
# Pack 1: Wilderness, Forest, Alpine & Coastal Props
# ---------------------------------------------------------------------------

def _build_wilderness_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Oak tree: fluted trunk, buttress roots, forked limbs, rich layered botanical canopy (~2.95m)
    oak: List[RigPart] = [
        make_bark_tube(
            [(0.0, 0.0, -0.05), (0.03, -0.02, 0.72), (-0.04, 0.03, 1.48), (0.02, 0.01, 2.08)],
            [0.25, 0.17, 0.13, 0.08],
            12,
            mats["bark"],
            rib_count=6,
            rib_amp=0.018,
            twist_deg=35.0,
        ),
        make_bark_tube([(-0.02, 0.02, 1.38), (-0.28, -0.14, 1.92), (-0.42, -0.18, 2.15)], [0.09, 0.05, 0.025], 7, mats["bark"], rib_count=4, rib_amp=0.006),
        make_bark_tube([(0.02, -0.01, 1.48), (0.30, 0.14, 1.98), (0.44, 0.22, 2.22)], [0.085, 0.048, 0.024], 7, mats["bark"], rib_count=4, rib_amp=0.006),
        make_bark_tube([(-0.01, 0.02, 1.56), (0.06, -0.28, 2.02)], [0.075, 0.032], 6, mats["bark"]),
        make_bark_tube([(0.01, 0.03, 1.62), (-0.08, 0.30, 2.08)], [0.070, 0.030], 6, mats["bark"]),
    ]
    for a_idx in range(5):
        ang = a_idx * (math.tau / 5.0) + 0.25
        reach = 0.34 + 0.06 * (a_idx % 2)
        oak.append(
            make_bark_tube(
                [(math.cos(ang) * 0.12, math.sin(ang) * 0.12, 0.24), (math.cos(ang) * reach, math.sin(ang) * reach, -0.04)],
                [0.085, 0.028],
                6,
                mats["bark"],
            )
        )
    oak.append(make_faceted_rock((0.08, -0.08, 0.04), (0.18, 0.16, 0.08), mats["moss"], "Root", subdivs=1, noise_seed=19))
    _place_foliage_cluster(oak, [
        ((0.0, 0.0, 2.22), (0.58, 0.56, 0.36), (4, 6, 15), 11),
        ((-0.44, -0.18, 2.06), (0.40, 0.38, 0.28), (-8, 5, 28), 12),
        ((0.42, 0.20, 2.12), (0.38, 0.36, 0.27), (6, -9, 44), 13),
        ((0.12, -0.36, 2.08), (0.35, 0.34, 0.26), (5, 7, -18), 14),
        ((-0.14, 0.38, 2.14), (0.34, 0.34, 0.25), (-6, -8, 62), 15),
    ], mats["foliage"], lobe_amp=0.18)
    _place_foliage_cluster(oak, [
        ((0.04, 0.04, 2.66), (0.46, 0.44, 0.30), (3, -4, 30), 16),
        ((-0.34, 0.12, 2.40), (0.32, 0.30, 0.24), (-4, 8, 55), 17),
        ((0.32, -0.14, 2.44), (0.30, 0.30, 0.23), (7, -6, 72), 18),
        ((-0.02, -0.04, 2.90), (0.24, 0.24, 0.18), (0, 0, 90), 19),
    ], mats["foliage_lush"], lobe_amp=0.20)
    assemble_static_parts(oak, "prop_tree_oak")

    # 2. Dead gnarled swamp/crypt tree (~2.35m)
    dead: List[RigPart] = [
        make_bark_tube(
            [(0.0, 0.0, -0.05), (0.06, -0.04, 0.65), (-0.08, 0.05, 1.38), (0.04, 0.02, 2.18)],
            [0.21, 0.14, 0.085, 0.022],
            9,
            mats["bark_dead"],
            rib_count=5,
            rib_amp=0.016,
            twist_deg=65.0,
            smooth=False,
        ),
        make_bark_tube([(-0.05, 0.03, 1.24), (-0.34, -0.16, 1.78), (-0.48, -0.22, 2.10)], [0.07, 0.038, 0.012], 6, mats["bark_dead"], smooth=False),
        make_bark_tube([(0.03, -0.02, 1.36), (0.34, 0.18, 1.84), (0.46, 0.26, 2.18)], [0.065, 0.034, 0.011], 6, mats["bark_dead"], smooth=False),
        make_bark_tube([(0.0, 0.01, 0.96), (0.14, -0.32, 1.44), (0.20, -0.44, 1.62)], [0.052, 0.022, 0.008], 5, mats["bark_dead"], smooth=False),
        make_bark_tube([(-0.18, -0.08, 1.54), (-0.10, 0.22, 1.92)], [0.032, 0.010], 5, mats["bark_dead"], smooth=False),
    ]
    for a_idx in range(4):
        ang = a_idx * (math.tau / 4.0) + 0.45
        dead.append(
            make_bark_tube(
                [(math.cos(ang) * 0.10, math.sin(ang) * 0.10, 0.22), (math.cos(ang) * 0.38, math.sin(ang) * 0.36, -0.04)],
                [0.075, 0.020],
                6,
                mats["bark_dead"],
                smooth=False,
            )
        )
    dead.append(make_faceted_rock((-0.09, 0.09, 0.04), (0.18, 0.14, 0.08), mats["moss"], "Root", subdivs=1, noise_seed=29))
    assemble_static_parts(dead, "prop_tree_dead")

    # 3. Curved coastal coconut palm tree: leaf-scar ringed trunk, crownshaft, coconuts, pinnate fronds (~3.25m)
    palm_top = (0.26, 0.08, 2.84)
    palm: List[RigPart] = [
        # Flared coastal root mound anchor
        make_lathe([(0.23, -0.05), (0.20, 0.04), (0.155, 0.18)], 12, mats["palm_trunk"], "Root", smooth=True),
        # Graceful sweeping curved trunk with overlapping bark leaf-scar rings
        make_bark_tube(
            [
                (0.0, 0.0, -0.02),
                (0.06, -0.01, 0.56),
                (0.15, 0.02, 1.25),
                (0.22, 0.06, 2.02),
                (0.25, 0.075, 2.52),
                (palm_top[0], palm_top[1], palm_top[2] - 0.10),
            ],
            [0.155, 0.125, 0.105, 0.088, 0.078, 0.072],
            12,
            mats["palm_trunk"],
            ring_cycles=14,
            ring_amp=0.045,
            smooth=True,
        ),
        # Bulging fibrous green-olive crownshaft collar
        make_lathe(
            [(0.068, -0.08), (0.098, 0.0), (0.092, 0.12), (0.062, 0.20)],
            12,
            mats["palm_crownshaft"],
            "Root",
            offset=(palm_top[0], palm_top[1], palm_top[2] - 0.04),
            smooth=True,
        ),
    ]
    # Clustered coconuts tucked right beneath the fronds
    for c_idx in range(5):
        c_ang = c_idx * (math.tau / 5.0) + 0.3
        palm.append(
            make_icosphere(
                (
                    palm_top[0] + math.cos(c_ang) * 0.115,
                    palm_top[1] + math.sin(c_ang) * 0.115,
                    palm_top[2] - 0.06 - (c_idx % 2) * 0.04,
                ),
                (0.068, 0.062, 0.082),
                mats["wood_dark"],
                "Root",
                subdivs=1,
                rot_deg=(14.0 * math.sin(c_ang), -14.0 * math.cos(c_ang), math.degrees(c_ang)),
                smooth=True,
            )
        )
    # Outer sweeping ring of 6 arching pinnate fronds
    for f_idx in range(6):
        yaw = f_idx * 60.0 + (9.0 if f_idx % 2 == 0 else -7.0)
        arch = 24.0 + (f_idx % 3) * 5.0
        flen = 1.08 + (f_idx % 2) * 0.12
        droop = 0.52 + (f_idx % 3) * 0.07
        frond_mat = mats["palm_frond"] if f_idx % 2 == 0 else mats["palm_frond_lit"]
        palm.append(
            make_palm_frond(
                origin=(palm_top[0], palm_top[1], palm_top[2] + 0.06),
                yaw_deg=yaw,
                arch_deg=arch,
                length=flen,
                width=0.58,
                droop=droop,
                mat=frond_mat,
                leaflet_pairs=6,
                twist_deg=12.0 if f_idx % 2 == 0 else -10.0,
            )
        )
    # Inner crown of 3 younger sunlit fronds arching steeper upward
    for u_idx in range(3):
        yaw = u_idx * 120.0 + 28.0
        palm.append(
            make_palm_frond(
                origin=(palm_top[0], palm_top[1], palm_top[2] + 0.11),
                yaw_deg=yaw,
                arch_deg=56.0 + (u_idx % 2) * 8.0,
                length=0.82 + (u_idx % 2) * 0.06,
                width=0.44,
                droop=0.34,
                mat=mats["palm_frond_lit"],
                leaflet_pairs=5,
                twist_deg=-8.0 if u_idx % 2 == 0 else 9.0,
            )
        )
    # Central emerging spear frond pointing skyward
    palm.append(
        make_lathe([(0.026, 0.0), (0.018, 0.24), (0.004, 0.42)], 6, mats["palm_frond_lit"], "Root", offset=(palm_top[0], palm_top[1], palm_top[2] + 0.12), rot_deg=(6.0, -5.0, 0.0), smooth=False)
    )
    assemble_static_parts(palm, "prop_tree_palm")

    # 4. Alpine Spruce / Pine Tree (~3.10m)
    pine: List[RigPart] = [
        make_bark_tube([(0.0, 0.0, -0.05), (0.01, -0.01, 1.50), (0.0, 0.0, 2.95)], [0.16, 0.09, 0.025], 8, mats["bark"], rib_count=5, rib_amp=0.012),
    ]
    for r_idx in range(4):
        r_ang = r_idx * (math.pi * 0.5) + 0.3
        pine.append(make_bark_tube([(0.0, 0.0, 0.14), (math.cos(r_ang) * 0.28, math.sin(r_ang) * 0.28, -0.04)], [0.06, 0.02], 5, mats["bark"]))
    tier_specs = [
        (1.44, 0.84, 0.72, 7, 12.0, False),
        (1.92, 0.70, 0.64, 7, 34.0, False),
        (2.34, 0.55, 0.56, 6, 8.0, True),
        (2.74, 0.40, 0.48, 6, 26.0, True),
        (3.10, 0.24, 0.42, 5, 48.0, True),
    ]
    for idx_t, (zt, rad, h_t, b_cnt, yaw_o, snow_cap) in enumerate(tier_specs):
        pine.append(make_pine_tier(zt, rad, h_t, b_cnt, mats["pine_needle"], yaw_offset_deg=yaw_o, seed=50 + idx_t))
        if snow_cap:
            pine.append(make_pine_tier(zt + 0.025, rad * 0.76, h_t * 0.58, b_cnt, mats["snow"], yaw_offset_deg=yaw_o + 3.0, seed=60 + idx_t))
    assemble_static_parts(pine, "prop_tree_pine")

    # 5. Stratified angular granite rock crag + scree stones (~0.88m)
    rock: List[RigPart] = []
    _place_crag_cluster(rock, [
        ((-0.02, -0.01, 0.34), (0.40, 0.34, 0.34), (8, -6, 18), 21),
    ], mats["stone_mid"], noise_amp=0.14, cleave_planes=7)
    _place_crag_cluster(rock, [
        ((-0.22, 0.16, 0.21), (0.24, 0.22, 0.21), (-14, 12, 42), 22),
        ((-0.28, -0.20, 0.09), (0.14, 0.12, 0.09), (10, -18, 65), 24),
    ], mats["stone_slate"], noise_amp=0.15, cleave_planes=6)
    _place_crag_cluster(rock, [
        ((0.22, -0.14, 0.18), (0.21, 0.19, 0.17), (12, 8, -28), 23),
        ((0.28, 0.20, 0.08), (0.13, 0.11, 0.08), (-8, 15, 110), 25),
    ], mats["stone_warm"], noise_amp=0.13, cleave_planes=5)
    rock.append(make_faceted_rock((-0.08, 0.26, 0.10), (0.14, 0.12, 0.08), mats["moss"], "Root", subdivs=1, noise_seed=26))
    assemble_static_parts(rock, "prop_rock_crag")

    # 6. Volcanic sheared columnar basalt crag + exposed magma fissure (~0.95m)
    lava: List[RigPart] = [
        make_lathe([(0.06, 0.92), (0.16, 0.72), (0.20, -0.04)], 6, mats["obsidian"], "Root", offset=(-0.10, -0.06, 0.0), rot_deg=(10, -12, 16), smooth=False),
        make_lathe([(0.05, 0.74), (0.14, 0.56), (0.18, -0.04)], 6, mats["stone_dark"], "Root", offset=(0.16, 0.12, 0.0), rot_deg=(-14, 16, 44), smooth=False),
        make_lathe([(0.04, 0.52), (0.11, 0.36), (0.15, -0.04)], 6, mats["obsidian"], "Root", offset=(0.18, -0.18, 0.0), rot_deg=(16, 8, -22), smooth=False),
    ]
    _place_crag_cluster(lava, [
        ((-0.20, 0.18, 0.14), (0.16, 0.14, 0.14), (6, -12, 35), 31),
        ((0.02, -0.24, 0.12), (0.14, 0.13, 0.12), (-10, 14, 72), 32),
    ], mats["obsidian"], noise_amp=0.16, cleave_planes=6)
    lava.append(make_faceted_rock((0.03, 0.02, 0.15), (0.19, 0.15, 0.11), mats["lava_glow"], "Root", subdivs=1, noise_seed=33))
    assemble_static_parts(lava, "prop_rock_lava")

    # 7. Glacial faceted frost spire perched on frozen slate rock (~1.05m)
    ice: List[RigPart] = [
        make_faceted_rock((0.0, 0.0, 0.12), (0.36, 0.34, 0.14), mats["stone_slate"], "Root", subdivs=2, noise_seed=34, cleave_planes=5),
        make_lathe([(0.008, 1.04), (0.13, 0.72), (0.22, 0.22), (0.26, -0.02)], 6, mats["crystal_ice"], "Root", offset=(-0.04, 0.0, 0.06), rot_deg=(6, -8, 12), smooth=False),
        make_lathe([(0.006, 0.72), (0.10, 0.44), (0.16, -0.02)], 6, mats["crystal_ice"], "Root", offset=(0.18, 0.11, 0.04), rot_deg=(-12, 14, -20), smooth=False),
        make_lathe([(0.006, 0.56), (0.08, 0.30), (0.13, -0.02)], 6, mats["crystal_ice"], "Root", offset=(-0.17, -0.14, 0.04), rot_deg=(14, 10, 30), smooth=False),
        make_faceted_rock((0.12, -0.14, 0.16), (0.16, 0.15, 0.08), mats["snow"], "Root", subdivs=1, noise_seed=35, smooth=True),
    ]
    assemble_static_parts(ice, "prop_rock_ice")

    # 8. Alpine snow-draped granite boulder (~0.85m)
    snow_rock: List[RigPart] = []
    _place_crag_cluster(snow_rock, [
        ((-0.03, 0.0, 0.30), (0.36, 0.33, 0.32), (8, -6, 15), 36),
        ((0.20, 0.14, 0.19), (0.20, 0.18, 0.19), (-12, 14, 48), 37),
        ((-0.22, -0.15, 0.14), (0.16, 0.15, 0.14), (10, 8, -22), 38),
    ], mats["stone_slate"], noise_amp=0.14, cleave_planes=6)
    snow_rock.extend([
        make_icosphere((-0.03, 0.0, 0.52), (0.28, 0.25, 0.12), mats["snow"], "Root", subdivs=2, noise_amp=0.05, noise_seed=39, rot_deg=(8, -6, 15), smooth=True),
        make_icosphere((0.20, 0.14, 0.33), (0.15, 0.14, 0.07), mats["snow"], "Root", subdivs=1, noise_amp=0.04, noise_seed=40, smooth=True),
    ])
    assemble_static_parts(snow_rock, "prop_snow_boulder")

    # 9. Tiered woodland shrub / flowering berry bush (~0.68m)
    bush: List[RigPart] = [
        make_bark_tube([(0.0, 0.0, -0.04), (-0.08, -0.05, 0.26)], [0.055, 0.025], 6, mats["bark"]),
        make_bark_tube([(0.0, 0.0, -0.04), (0.10, 0.06, 0.24)], [0.050, 0.022], 6, mats["bark"]),
        make_bark_tube([(0.0, 0.0, 0.02), (-0.03, 0.12, 0.25)], [0.040, 0.018], 5, mats["bark"]),
    ]
    _place_foliage_cluster(bush, [
        ((0.0, 0.0, 0.28), (0.31, 0.29, 0.22), (0, 0, 12), 41),
        ((-0.22, -0.12, 0.22), (0.22, 0.20, 0.17), (14, -8, 36), 42),
        ((0.22, 0.13, 0.23), (0.21, 0.22, 0.17), (-12, 14, -22), 43),
        ((0.18, -0.18, 0.19), (0.18, 0.17, 0.14), (8, 12, 65), 45),
    ], mats["foliage"], lobe_amp=0.22)
    _place_foliage_cluster(bush, [
        ((0.02, -0.02, 0.44), (0.22, 0.21, 0.17), (4, 6, 55), 44),
        ((-0.14, 0.18, 0.34), (0.17, 0.17, 0.14), (-8, -10, 82), 46),
    ], mats["foliage_lush"], lobe_amp=0.22)
    for bx, by, bz in ((0.18, 0.16, 0.38), (-0.18, -0.10, 0.34), (0.06, -0.22, 0.31), (-0.10, 0.22, 0.42)):
        bush.append(make_icosphere((bx, by, bz), (0.028, 0.028, 0.026), mats["berry_red"], "Root", subdivs=1, smooth=True))
    assemble_static_parts(bush, "prop_bush")

    # 10. Hollow mossy woodland fallen trunk + shelf mushrooms (~0.68m)
    hollow: List[RigPart] = [
        make_bark_tube([(-0.46, -0.04, 0.19), (0.0, 0.02, 0.22), (0.46, -0.02, 0.20)], [0.22, 0.20, 0.18], 10, mats["bark"], rib_count=6, rib_amp=0.016, smooth=False),
        make_lathe([(0.14, -0.01), (0.14, 0.03)], 8, mats["wood_charred"], "Root", offset=(-0.45, -0.04, 0.19), rot_deg=(0, 90, 0), smooth=False),
        make_lathe([(0.12, -0.01), (0.12, 0.03)], 8, mats["wood_charred"], "Root", offset=(0.45, -0.02, 0.20), rot_deg=(0, 90, 0), smooth=False),
        make_bark_tube([(-0.36, 0.08, 0.20), (-0.48, 0.24, 0.36)], [0.06, 0.018], 6, mats["bark"], smooth=False),
        make_faceted_rock((-0.05, 0.04, 0.37), (0.28, 0.15, 0.07), mats["moss"], "Root", subdivs=2, noise_seed=140),
        make_faceted_rock((0.20, 0.16, 0.28), (0.09, 0.08, 0.025), mats["shroom_stalk"], "Root", subdivs=1, noise_seed=141),
        make_faceted_rock((-0.18, 0.18, 0.24), (0.08, 0.07, 0.022), mats["shroom_stalk"], "Root", subdivs=1, noise_seed=142),
    ]
    assemble_static_parts(hollow, "prop_hollow_log")

    # 11. Bioluminescent giant Underdark mushroom cluster (~0.92m)
    shroom: List[RigPart] = [
        make_faceted_rock((0.0, 0.0, 0.05), (0.34, 0.30, 0.08), mats["stone_dark"], "Root", subdivs=1, noise_seed=150),
        make_faceted_rock((-0.16, 0.14, 0.08), (0.15, 0.13, 0.05), mats["moss"], "Root", subdivs=1, noise_seed=151),
        make_bark_tube([(-0.04, 0.0, 0.04), (-0.08, 0.02, 0.40), (-0.03, 0.0, 0.72)], [0.085, 0.058, 0.085], 10, mats["shroom_stalk"], rib_count=8, rib_amp=0.005),
        make_lathe([(0.0, 0.92), (0.24, 0.87), (0.38, 0.75), (0.33, 0.68), (0.08, 0.71)], 14, mats["shroom_cap"], "Root", offset=(-0.03, 0.0, 0.0), rot_deg=(4, -6, 0)),
        make_bark_tube([(0.20, 0.14, 0.03), (0.24, 0.16, 0.28), (0.20, 0.14, 0.44)], [0.052, 0.038, 0.058], 8, mats["shroom_stalk"]),
        make_lathe([(0.0, 0.56), (0.15, 0.52), (0.22, 0.44), (0.06, 0.43)], 12, mats["shroom_cap"], "Root", offset=(0.20, 0.14, 0.0), rot_deg=(-8, 10, 0)),
    ]
    assemble_static_parts(shroom, "prop_mushroom")

    # 15. Cavern mineral karst stalagmite cluster (~1.10m)
    stal: List[RigPart] = [
        make_faceted_rock((0.0, 0.0, 0.10), (0.36, 0.34, 0.14), mats["stone_dark"], "Root", subdivs=2, noise_seed=160, cleave_planes=5),
        make_lathe([(0.008, 1.10), (0.065, 0.72), (0.14, 0.32), (0.22, -0.02)], 7, mats["stone_mid"], "Root", offset=(0.0, 0.0, 0.02), smooth=False),
        make_lathe([(0.006, 0.68), (0.05, 0.40), (0.13, -0.02)], 6, mats["stone_warm"], "Root", offset=(0.18, -0.12, 0.02), rot_deg=(5, 8, 15), smooth=False),
        make_lathe([(0.006, 0.56), (0.048, 0.32), (0.12, -0.02)], 6, mats["stone_dark"], "Root", offset=(-0.16, 0.13, 0.02), rot_deg=(-6, -5, 30), smooth=False),
    ]
    assemble_static_parts(stal, "prop_stalagmite")

    # 16. Pleated ribbed desert saguaro cactus (~1.65m)
    cactus: List[RigPart] = [
        make_faceted_rock((0.0, 0.0, 0.05), (0.30, 0.28, 0.09), mats["sand_base"], "Root", subdivs=1, noise_seed=170, cleave_planes=4),
        make_faceted_rock((0.18, -0.14, 0.06), (0.12, 0.10, 0.07), mats["stone_warm"], "Root", subdivs=1, noise_seed=171),
        make_bark_tube([(0.0, 0.0, -0.03), (0.0, 0.0, 0.85), (0.0, 0.0, 1.65)], [0.145, 0.138, 0.095], 18, mats["foliage_lush"], rib_count=9, rib_amp=0.015),
        make_bark_tube([(0.09, 0.0, 0.68), (0.26, 0.02, 0.72), (0.27, 0.02, 1.24)], [0.088, 0.082, 0.060], 14, mats["foliage_lush"], rib_count=7, rib_amp=0.011),
        make_bark_tube([(-0.09, 0.0, 0.92), (-0.25, -0.02, 0.96), (-0.26, -0.02, 1.38)], [0.082, 0.076, 0.055], 14, mats["foliage_lush"], rib_count=7, rib_amp=0.010),
    ]
    assemble_static_parts(cactus, "prop_saguaro_cactus")

    # 17. Frozen elemental ice monolith pillar (~1.85m)
    frozen_p: List[RigPart] = [
        make_faceted_rock((0.0, 0.0, 0.08), (0.38, 0.36, 0.12), mats["snow"], "Root", subdivs=1, noise_seed=180, cleave_planes=5),
        make_lathe([(0.02, 1.85), (0.14, 1.48), (0.24, 0.85), (0.28, 0.05)], 6, mats["crystal_ice"], "Root", smooth=False),
        make_lathe([(0.01, 1.12), (0.10, 0.72), (0.15, 0.04)], 6, mats["crystal_ice"], "Root", offset=(0.20, -0.14, 0.02), rot_deg=(-8, 12, 15), smooth=False),
    ]
    assemble_static_parts(frozen_p, "prop_frozen_pillar")

    # 18. Dense thorny bramble barrier wall (~1.30m)
    bramble: List[RigPart] = [
        make_faceted_rock((0.0, 0.0, 0.08), (0.44, 0.34, 0.10), mats["moss"], "Root", subdivs=1, noise_seed=190),
        make_bark_tube([(-0.42, -0.12, 0.10), (-0.18, 0.10, 0.65), (0.12, -0.08, 1.15), (0.42, 0.08, 0.78)], [0.065, 0.055, 0.045, 0.032], 7, mats["bark"], smooth=False),
        make_bark_tube([(-0.38, 0.14, 0.16), (-0.06, -0.12, 0.82), (0.28, 0.10, 1.25), (0.44, -0.06, 0.42)], [0.060, 0.052, 0.040, 0.028], 7, mats["bark_dead"], smooth=False),
    ]
    _place_foliage_cluster(bramble, [((0.0, 0.0, 0.64), (0.36, 0.26, 0.34), (5, 10, -12), 192)], mats["foliage"], lobe_amp=0.22)
    assemble_static_parts(bramble, "prop_bramble_wall")


# ---------------------------------------------------------------------------
# Pack 2: Dungeon, Crypt & Temple Architecture
# ---------------------------------------------------------------------------

def _build_dungeon_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Chamfered Gothic stone pillar
    pg: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.11), (0.68, 0.68, 0.22), mats["stone_dark"], "Root", bevel=0.022),
        make_lathe([(0.30, 0.22), (0.23, 0.36), (0.21, 1.66), (0.28, 1.80)], 8, mats["stone_mid"], "Root"),
        make_beveled_box((0.0, 0.0, 1.91), (0.70, 0.70, 0.22), mats["stone_dark"], "Root", bevel=0.022),
    ]
    assemble_static_parts(pg, "prop_pillar_gothic")

    # 2. Fluted sandstone temple pillar
    pt: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.10), (0.72, 0.72, 0.20), mats["stone_warm"], "Root", bevel=0.018),
        make_lathe([(0.27, 0.20), (0.25, 0.30), (0.22, 1.62), (0.29, 1.78)], 12, mats["stone_warm"], "Root"),
        make_beveled_box((0.0, 0.0, 1.88), (0.74, 0.64, 0.20), mats["stone_warm"], "Root", bevel=0.020),
    ]
    assemble_static_parts(pt, "prop_pillar_temple")

    # 3. Ancient glowing runic obelisk
    ob: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.14), (0.66, 0.66, 0.28), mats["stone_dark"], "Root", bevel=0.018),
        make_beveled_box((0.0, 0.0, 1.04), (0.44, 0.44, 1.52), mats["obsidian"], "Root", bevel=0.016, taper_top=0.52, taper_bot=1.0),
        make_beveled_box((0.0, 0.0, 1.96), (0.22, 0.22, 0.32), mats["obsidian"], "Root", bevel=0.010, taper_top=0.06, taper_bot=1.0),
        make_beveled_box((0.0, 0.0, 1.12), (0.37, 0.37, 0.12), mats["rune_glow"], "Root", bevel=0.005),
    ]
    assemble_static_parts(ob, "prop_obelisk")

    # 4. Carved stone sarcophagus
    sarc: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.22), (0.58, 0.88, 0.44), mats["stone_dark"], "Root", bevel=0.018, taper_top=1.04, taper_bot=0.94),
        make_beveled_box((0.0, 0.0, 0.50), (0.62, 0.92, 0.14), mats["stone_mid"], "Root", bevel=0.022, taper_top=0.82),
        make_beveled_box((0.0, 0.0, 0.59), (0.26, 0.68, 0.06), mats["brass"], "Root", bevel=0.008),
    ]
    assemble_static_parts(sarc, "prop_sarcophagus")

    # 5. Fractured masonry rubble heap
    rubble: List[RigPart] = [
        make_beveled_box((-0.14, 0.08, 0.11), (0.34, 0.24, 0.20), mats["stone_mid"], "Root", bevel=0.014, rot_deg=(12, -16, 28)),
        make_beveled_box((0.16, -0.10, 0.13), (0.30, 0.26, 0.22), mats["stone_dark"], "Root", bevel=0.014, rot_deg=(-18, 12, -35)),
        make_beveled_box((0.02, 0.18, 0.08), (0.24, 0.18, 0.14), mats["stone_mid"], "Root", bevel=0.010, rot_deg=(8, 22, 60)),
    ]
    _place_crag_cluster(rubble, [((0.0, -0.02, 0.24), (0.18, 0.16, 0.12), (5, -8, 15), 51)], mats["stone_dark"], noise_amp=0.14)
    assemble_static_parts(rubble, "prop_rubble")

    # 6. Ancient skeletal beast remains / bone pile
    bones: List[RigPart] = [
        make_icosphere((-0.10, -0.06, 0.16), (0.16, 0.20, 0.15), mats["bone"], "Root", subdivs=2, noise_amp=0.06, noise_seed=61, rot_deg=(12, -8, 25)),
        make_tube([(0.04, 0.04, 0.06), (0.12, 0.12, 0.34), (0.24, 0.06, 0.42)], [0.036, 0.028, 0.014], 6, mats["bone"]),
        make_tube([(-0.04, 0.12, 0.06), (0.04, 0.20, 0.32), (0.16, 0.18, 0.38)], [0.034, 0.026, 0.014], 6, mats["bone"]),
        make_tube([(-0.28, 0.16, 0.04), (0.22, -0.22, 0.05)], [0.032, 0.028], 6, mats["bone"]),
    ]
    assemble_static_parts(bones, "prop_bone_pile")

    # 7. Arcane hex crystal cluster (faceted mineral prisms on dark matrix rock)
    crys: List[RigPart] = [
        make_lathe([(0.008, 0.96), (0.12, 0.72), (0.15, 0.0)], 6, mats["crystal_arc"], "Root", offset=(0.0, 0.0, 0.04), rot_deg=(4, -6, 10), smooth=False),
        make_lathe([(0.006, 0.68), (0.09, 0.48), (0.11, 0.0)], 6, mats["crystal_arc"], "Root", offset=(0.16, 0.10, 0.02), rot_deg=(-14, 16, -24), smooth=False),
        make_lathe([(0.006, 0.58), (0.08, 0.38), (0.10, 0.0)], 6, mats["crystal_arc"], "Root", offset=(-0.15, -0.10, 0.02), rot_deg=(16, 10, 32), smooth=False),
        make_faceted_rock((0.0, 0.0, 0.07), (0.31, 0.28, 0.11), mats["stone_dark"], "Root", subdivs=2, noise_seed=71, cleave_planes=6),
    ]
    assemble_static_parts(crys, "prop_crystal")

    # 8. Gothic stone archway
    arch: List[RigPart] = [
        make_beveled_box((-0.38, 0.0, 0.68), (0.20, 0.34, 1.36), mats["stone_dark"], "Root", bevel=0.014),
        make_beveled_box((0.38, 0.0, 0.68), (0.20, 0.34, 1.36), mats["stone_dark"], "Root", bevel=0.014),
        make_beveled_box((0.0, 0.0, 1.46), (1.02, 0.40, 0.24), mats["stone_mid"], "Root", bevel=0.020),
        make_beveled_box((0.0, 0.0, 1.50), (0.24, 0.44, 0.30), mats["stone_warm"], "Root", bevel=0.014),
    ]
    assemble_static_parts(arch, "prop_archway")

    # 9. Guardian sentinel statue
    statue: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.22), (0.64, 0.64, 0.44), mats["stone_dark"], "Root", bevel=0.020),
        make_beveled_box((0.0, 0.0, 0.88), (0.40, 0.30, 0.88), mats["stone_mid"], "Root", bevel=0.026, taper_top=0.86, taper_bot=1.18),
        make_icosphere((0.0, 0.0, 1.46), (0.14, 0.15, 0.18), mats["stone_mid"], "Root", subdivs=2),
        make_beveled_box((0.0, -0.18, 0.86), (0.08, 0.04, 0.94), mats["stone_dark"], "Root", bevel=0.006),
    ]
    assemble_static_parts(statue, "prop_statue")

    # 10. Fortified tactical spike barricade
    bar: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.18), (0.86, 0.28, 0.36), mats["wood_dark"], "Root", bevel=0.014),
        make_beveled_box((0.0, 0.0, 0.42), (0.90, 0.14, 0.14), mats["iron"], "Root", bevel=0.008),
    ]
    for sx in (-0.28, 0.0, 0.28):
        bar.append(make_tube([(sx, 0.06, 0.10), (sx, -0.24, 0.72)], [0.055, 0.012], 6, mats["wood_mid"]))
    assemble_static_parts(bar, "prop_barricade")

    # 11. Arcane ritual floor sigil disc
    arc_circle: List[RigPart] = [
        make_lathe([(0.44, 0.0), (0.46, 0.04), (0.38, 0.04), (0.36, 0.0)], 20, mats["stone_dark"], "Root"),
        make_lathe([(0.34, 0.01), (0.34, 0.048), (0.28, 0.048), (0.28, 0.01)], 18, mats["rune_glow"], "Root"),
        make_beveled_box((0.0, 0.0, 0.035), (0.56, 0.06, 0.02), mats["rune_glow"], "Root", rot_deg=(0, 0, 45)),
        make_beveled_box((0.0, 0.0, 0.035), (0.56, 0.06, 0.02), mats["rune_glow"], "Root", rot_deg=(0, 0, -45)),
    ]
    assemble_static_parts(arc_circle, "prop_arcane_circle")

    # 12. Iron prison portcullis gate
    portcullis: List[RigPart] = [
        make_beveled_box((-0.44, 0.0, 0.85), (0.12, 0.16, 1.70), mats["stone_dark"], "Root", bevel=0.010),
        make_beveled_box((0.44, 0.0, 0.85), (0.12, 0.16, 1.70), mats["stone_dark"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.0, 1.65), (0.98, 0.18, 0.16), mats["iron"], "Root", bevel=0.008),
    ]
    for px in (-0.28, -0.10, 0.10, 0.28):
        portcullis.append(make_lathe([(0.028, 0.05), (0.028, 1.56)], 8, mats["iron"], "Root", offset=(px, 0.0, 0.0)))
    for pz in (0.42, 0.96, 1.38):
        portcullis.append(make_beveled_box((0.0, 0.0, pz), (0.76, 0.06, 0.05), mats["iron"], "Root"))
    assemble_static_parts(portcullis, "prop_iron_portcullis")

    # 13. Trap floor iron spike grate
    sgrate: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.025), (0.86, 0.86, 0.05), mats["iron"], "Root", bevel=0.008),
    ]
    for sx in (-0.24, 0.0, 0.24):
        for sy in (-0.24, 0.0, 0.24):
            sgrate.append(make_lathe([(0.045, 0.05), (0.005, 0.24)], 6, mats["steel"], "Root", offset=(sx, sy, 0.0)))
    assemble_static_parts(sgrate, "prop_spike_grate")

    # 14. Climbable ironbound hardwood ladder
    ladder: List[RigPart] = [
        make_beveled_box((-0.24, 0.0, 0.82), (0.07, 0.07, 1.64), mats["wood_dark"], "Root", bevel=0.006, rot_deg=(10, 0, 0)),
        make_beveled_box((0.24, 0.0, 0.82), (0.07, 0.07, 1.64), mats["wood_dark"], "Root", bevel=0.006, rot_deg=(10, 0, 0)),
    ]
    for li, lz in enumerate((0.24, 0.56, 0.88, 1.20, 1.48)):
        ladder.append(make_beveled_box((0.0, -0.02 * (li - 2), lz), (0.48, 0.055, 0.055), mats["wood_mid"], "Root", bevel=0.005))
    assemble_static_parts(ladder, "prop_climbable_ladder")

    # 15. Winged gothic gargoyle perch statue
    gargoyle: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.55), (0.64, 0.64, 1.10), mats["stone_dark"], "Root", bevel=0.020),
        make_icosphere((0.0, 0.0, 1.38), (0.24, 0.28, 0.34), mats["stone_mid"], "Root", subdivs=2),
        make_beveled_box((-0.28, 0.14, 1.56), (0.34, 0.05, 0.42), mats["stone_slate"], "Root", rot_deg=(15, -24, 18)),
        make_beveled_box((0.28, 0.14, 1.56), (0.34, 0.05, 0.42), mats["stone_slate"], "Root", rot_deg=(15, 24, -18)),
    ]
    assemble_static_parts(gargoyle, "prop_statue_gargoyle")


# ---------------------------------------------------------------------------
# Pack 3: Tavern, Interior & Structural Props
# ---------------------------------------------------------------------------

def _build_tavern_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Braced cargo crate
    crate: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.30), (0.58, 0.58, 0.58), mats["wood_mid"], "Root", bevel=0.016),
        make_beveled_box((0.0, 0.0, 0.58), (0.62, 0.62, 0.07), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.0, 0.04), (0.62, 0.62, 0.07), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.0, -0.30, 0.30), (0.52, 0.04, 0.08), mats["iron"], "Root", bevel=0.005, rot_deg=(0, 38, 0)),
    ]
    assemble_static_parts(crate, "prop_crate")

    # 2. Coopered oak stave barrel with iron hoops
    barrel: List[RigPart] = [
        make_lathe([(0.0, 0.0), (0.23, 0.02), (0.29, 0.36), (0.23, 0.70), (0.0, 0.72)], 14, mats["wood_mid"], "Root"),
        make_lathe([(0.262, 0.12), (0.268, 0.18)], 14, mats["iron"], "Root"),
        make_lathe([(0.262, 0.54), (0.268, 0.60)], 14, mats["iron"], "Root"),
    ]
    assemble_static_parts(barrel, "prop_barrel")

    # 3. Oak tavern banquet table
    table: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.68), (0.86, 0.68, 0.08), mats["wood_mid"], "Root", bevel=0.014),
        make_beveled_box((0.0, 0.0, 0.22), (0.62, 0.08, 0.08), mats["wood_dark"], "Root", bevel=0.008),
    ]
    for lx in (-0.34, 0.34):
        for ly in (-0.24, 0.24):
            table.append(make_beveled_box((lx, ly, 0.33), (0.09, 0.09, 0.66), mats["wood_dark"], "Root", bevel=0.010))
    assemble_static_parts(table, "prop_table")

    # 4. Ornate library bookshelf with tomes
    shelf: List[RigPart] = [
        make_beveled_box((0.0, 0.14, 0.72), (0.86, 0.06, 1.44), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((-0.40, 0.0, 0.72), (0.08, 0.34, 1.44), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.40, 0.0, 0.72), (0.08, 0.34, 1.44), mats["wood_dark"], "Root", bevel=0.010),
    ]
    for sz in (0.06, 0.48, 0.90, 1.38):
        shelf.append(make_beveled_box((0.0, 0.0, sz), (0.86, 0.34, 0.06), mats["wood_mid"], "Root", bevel=0.008))
    for bz in (0.20, 0.62, 1.04):
        shelf.append(make_beveled_box((-0.14, -0.02, bz), (0.34, 0.20, 0.22), mats["cloth_red"], "Root", bevel=0.008))
        shelf.append(make_beveled_box((0.18, -0.02, bz - 0.01), (0.24, 0.20, 0.20), mats["parchment"], "Root", bevel=0.008, rot_deg=(0, -8, 0)))
    assemble_static_parts(shelf, "prop_bookshelf")

    # 5. Heraldic standard banner (foliage/wind sway candidate)
    banner: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.08), (0.40, 0.40, 0.16), mats["stone_dark"], "Root", bevel=0.016),
        make_lathe([(0.032, 0.14), (0.026, 1.95)], 8, mats["wood_dark"], "Root"),
        make_beveled_box((0.0, 0.0, 1.72), (0.68, 0.05, 0.05), mats["brass"], "Root", bevel=0.006),
        make_beveled_box((0.0, -0.04, 1.18), (0.48, 0.025, 0.98), mats["cloth_red"], "Root", bevel=0.006, taper_top=1.0, taper_bot=0.72),
    ]
    assemble_static_parts(banner, "prop_banner")

    # 6. Field command canvas tent
    tent: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.46), (0.86, 0.88, 0.92), mats["cloth_canvas"], "Root", bevel=0.020, taper_top=0.22, taper_bot=1.05),
        make_lathe([(0.028, 0.0), (0.024, 1.06)], 8, mats["wood_dark"], "Root", offset=(0.0, -0.44, 0.0)),
    ]
    assemble_static_parts(tent, "prop_tent")

    # 7. Modular ashlar stone wall block
    wall: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.14), (0.98, 0.98, 0.28), mats["stone_dark"], "Root", bevel=0.018),
        make_beveled_box((0.0, 0.0, 0.72), (0.94, 0.94, 0.90), mats["stone_mid"], "Root", bevel=0.020),
        make_beveled_box((0.0, 0.0, 1.24), (0.98, 0.98, 0.16), mats["stone_dark"], "Root", bevel=0.018),
    ]
    assemble_static_parts(wall, "prop_wall_cap")

    # 8. Crimson-banded blackpowder explosive barrel
    exp_bar: List[RigPart] = [
        make_lathe([(0.0, 0.0), (0.23, 0.02), (0.29, 0.38), (0.23, 0.74), (0.0, 0.76)], 14, mats["wood_charred"], "Root"),
        make_lathe([(0.270, 0.14), (0.276, 0.22)], 14, mats["cloth_red"], "Root"),
        make_lathe([(0.282, 0.34), (0.282, 0.44)], 14, mats["cloth_red"], "Root"),
        make_lathe([(0.270, 0.54), (0.276, 0.62)], 14, mats["cloth_red"], "Root"),
        make_icosphere((0.0, 0.0, 0.79), (0.06, 0.06, 0.08), mats["lava_glow"], "Root", subdivs=1),
    ]
    assemble_static_parts(exp_bar, "prop_explosive_barrel")

    # 9. Overflowing dragon-gold & jewel treasure hoard
    hoard: List[RigPart] = [
        make_icosphere((0.0, 0.0, 0.16), (0.44, 0.42, 0.22), mats["brass"], "Root", subdivs=2, noise_amp=0.14, noise_seed=210),
        make_beveled_box((-0.14, -0.10, 0.34), (0.28, 0.18, 0.16), mats["wood_dark"], "Root", rot_deg=(6, -12, 22)),
        make_icosphere((0.14, 0.08, 0.36), (0.08, 0.08, 0.10), mats["coral_pink"], "Root", subdivs=1),
    ]
    assemble_static_parts(hoard, "prop_treasure_hoard")

    # 10. Alchemist distillation workbench
    alch: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.68), (0.86, 0.56, 0.08), mats["wood_mid"], "Root", bevel=0.012),
        make_beveled_box((-0.34, 0.0, 0.33), (0.10, 0.48, 0.66), mats["wood_dark"], "Root"),
        make_beveled_box((0.34, 0.0, 0.33), (0.10, 0.48, 0.66), mats["wood_dark"], "Root"),
        make_lathe([(0.08, 0.72), (0.10, 0.80), (0.03, 0.96)], 10, mats["tech_cyan"], "Root", offset=(-0.18, 0.04, 0.0)),
        make_lathe([(0.06, 0.72), (0.07, 0.82), (0.025, 0.92)], 10, mats["coral_pink"], "Root", offset=(0.16, -0.06, 0.0)),
    ]
    assemble_static_parts(alch, "prop_alchemist_workbench")


# ---------------------------------------------------------------------------
# Pack 4: Nautical, Coastal & Manor Props
# ---------------------------------------------------------------------------

def _build_nautical_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Naval cast-iron cannon on oak wheeled carriage
    cannon: List[RigPart] = [
        make_beveled_box((0.0, 0.02, 0.18), (0.34, 0.56, 0.20), mats["wood_dark"], "Root", bevel=0.012),
        make_lathe([(0.08, -0.26), (0.12, -0.22), (0.10, 0.18), (0.09, 0.42), (0.11, 0.44)], 12, mats["iron"], "Root", offset=(0.0, 0.0, 0.34), rot_deg=(95, 0, 0)),
    ]
    for wx in (-0.21, 0.21):
        for wy in (-0.16, 0.16):
            cannon.append(make_lathe([(0.10, -0.03), (0.10, 0.03)], 10, mats["wood_mid"], "Root", offset=(wx, wy, 0.10), rot_deg=(0, 90, 0)))
    assemble_static_parts(cannon, "prop_cannon")

    # 2. Ship timber mast spar + crow's nest + yardarm
    mast: List[RigPart] = [
        make_lathe([(0.14, 0.0), (0.11, 1.20), (0.08, 2.20)], 10, mats["wood_mid"], "Root"),
        make_beveled_box((0.0, 0.0, 1.65), (0.96, 0.08, 0.08), mats["wood_dark"], "Root", bevel=0.010),
        make_lathe([(0.24, 1.48), (0.28, 1.62)], 12, mats["wood_dark"], "Root"),
        make_beveled_box((0.0, -0.06, 1.60), (0.86, 0.10, 0.18), mats["cloth_canvas"], "Root", bevel=0.018),
    ]
    assemble_static_parts(mast, "prop_ship_mast")

    # 3. Heavy forged admiralty anchor
    anchor: List[RigPart] = [
        make_lathe([(0.045, 0.06), (0.040, 0.92)], 8, mats["iron"], "Root"),
        make_beveled_box((0.0, 0.0, 0.78), (0.58, 0.07, 0.07), mats["wood_dark"], "Root", bevel=0.008),
        make_tube([(-0.30, 0.0, 0.22), (0.0, 0.0, 0.06), (0.30, 0.0, 0.22)], [0.045, 0.055, 0.045], 7, mats["iron"]),
    ]
    assemble_static_parts(anchor, "prop_anchor")

    # 4. Vampire gothic coffin on stone bier
    coffin: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.14), (0.60, 0.94, 0.24), mats["stone_dark"], "Root", bevel=0.014),
        make_beveled_box((0.0, 0.0, 0.38), (0.50, 0.86, 0.28), mats["wood_dark"], "Root", bevel=0.018, taper_top=0.76, taper_bot=0.92),
        make_beveled_box((0.0, 0.0, 0.54), (0.26, 0.56, 0.05), mats["brass"], "Root", bevel=0.008),
    ]
    assemble_static_parts(coffin, "prop_coffin")

    # 5. Harvest haystack dome
    hay: List[RigPart] = [
        make_icosphere((0.0, 0.0, 0.28), (0.42, 0.42, 0.36), mats["straw"], "Root", subdivs=2, noise_amp=0.12, noise_seed=82),
        make_lathe([(0.02, 0.0), (0.018, 0.95)], 6, mats["wood_mid"], "Root", offset=(0.30, -0.18, 0.0), rot_deg=(12, -24, 0)),
    ]
    assemble_static_parts(hay, "prop_haystack")

    # 6. Half-buried coastal shipwreck hull ribs & splintered keel (~1.45m)
    wreck: List[RigPart] = [
        make_faceted_rock((0.0, 0.0, 0.06), (0.44, 0.38, 0.10), mats["sand_base"], "Root", subdivs=2, noise_seed=83, cleave_planes=4),
        make_beveled_box((0.0, 0.0, 0.14), (0.20, 0.96, 0.22), mats["wood_dark"], "Root", bevel=0.012, rot_deg=(8, -12, 6), smooth=False),
        make_bark_tube([(0.22, -0.34, 0.16), (0.18, -0.34, 0.62), (0.08, -0.34, 1.02)], [0.065, 0.055, 0.032], 6, mats["wood_mid"], smooth=False),
    ]
    for ry, r_h in ((-0.32, 0.72), (-0.08, 0.86), (0.18, 0.66), (0.36, 0.52)):
        wreck.append(make_bark_tube([(-0.08, ry, 0.10), (-0.26, ry, r_h * 0.55), (-0.22, ry, r_h)], [0.05, 0.042, 0.022], 6, mats["wood_mid"], smooth=False))
        wreck.append(make_bark_tube([(0.08, ry, 0.10), (0.28, ry, r_h * 0.50), (0.24, ry, r_h * 0.92)], [0.05, 0.042, 0.022], 6, mats["wood_mid"], smooth=False))
    wreck.extend([
        make_faceted_rock((-0.26, 0.24, 0.12), (0.14, 0.12, 0.09), mats["stone_slate"], "Root", subdivs=1, noise_seed=84),
        make_faceted_rock((0.24, -0.22, 0.14), (0.12, 0.11, 0.06), mats["moss"], "Root", subdivs=1, noise_seed=85),
    ])
    assemble_static_parts(wreck, "prop_shipwreck")

    # 7. Coastal tide-pool limestone basin + clear turquoise pool + anemones (~0.42m)
    tide_pool: List[RigPart] = [
        make_lathe([(0.34, 0.10), (0.36, 0.16), (0.0, 0.16)], 14, mats["water_clear"], "Root", smooth=True),
    ]
    for r_i in range(6):
        ang = r_i * (math.tau / 6.0) + 0.18
        rx = math.cos(ang) * 0.32
        ry = math.sin(ang) * 0.32
        mat_stone = mats["stone_warm"] if r_i % 2 == 0 else mats["stone_slate"]
        tide_pool.append(
            make_faceted_rock(
                (rx, ry, 0.12 + (r_i % 2) * 0.04),
                (0.18, 0.15, 0.13 + (r_i % 3) * 0.03),
                mat_stone,
                "Root",
                subdivs=1,
                noise_seed=110 + r_i,
                rot_deg=(12 * math.sin(ang), -12 * math.cos(ang), math.degrees(ang)),
                cleave_planes=5,
            )
        )
    tide_pool.extend([
        make_lathe([(0.008, 0.26), (0.032, 0.16), (0.025, 0.12)], 6, mats["coral_pink"], "Root", offset=(-0.12, 0.09, 0.03), rot_deg=(12, -10, 0), smooth=False),
        make_lathe([(0.007, 0.23), (0.028, 0.15), (0.022, 0.12)], 6, mats["coral_teal"], "Root", offset=(0.14, -0.08, 0.03), rot_deg=(-8, 12, 20), smooth=False),
        make_faceted_rock((-0.24, -0.18, 0.20), (0.10, 0.09, 0.05), mats["moss"], "Root", subdivs=1, noise_seed=118),
    ])
    assemble_static_parts(tide_pool, "prop_tide_pool_rock")

    # 8. Bleached gnarled coastal driftwood trunk + sandbank + kelp (~0.55m)
    drift: List[RigPart] = [
        make_faceted_rock((-0.02, 0.0, 0.04), (0.44, 0.26, 0.08), mats["sand_base"], "Root", subdivs=2, noise_seed=120, cleave_planes=4),
        make_bark_tube(
            [(-0.44, -0.08, 0.11), (-0.12, 0.02, 0.16), (0.20, -0.04, 0.20), (0.44, 0.05, 0.34)],
            [0.11, 0.12, 0.095, 0.048],
            9,
            mats["bark_dead"],
            rib_count=5,
            rib_amp=0.012,
            twist_deg=45.0,
            smooth=False,
        ),
        make_bark_tube([(0.24, -0.02, 0.22), (0.42, -0.22, 0.44)], [0.065, 0.018], 6, mats["bark_dead"], smooth=False),
        make_bark_tube([(-0.18, 0.01, 0.16), (-0.30, 0.18, 0.30)], [0.055, 0.016], 6, mats["bark_dead"], smooth=False),
        make_faceted_rock((-0.14, 0.10, 0.20), (0.14, 0.10, 0.06), mats["moss"], "Root", subdivs=1, noise_seed=122),
    ]
    assemble_static_parts(drift, "prop_driftwood")

    # 9. Living branching staghorn & organ-pipe coral reef outcrop (~0.92m)
    coral: List[RigPart] = [
        make_faceted_rock((0.0, 0.0, 0.14), (0.38, 0.35, 0.18), mats["stone_warm"], "Root", subdivs=2, noise_seed=130, cleave_planes=6),
        make_faceted_rock((-0.18, 0.15, 0.10), (0.20, 0.18, 0.13), mats["stone_slate"], "Root", subdivs=1, noise_seed=131, cleave_planes=5),
        make_tube([(-0.08, -0.05, 0.18), (-0.12, -0.08, 0.48), (-0.22, -0.14, 0.78)], [0.055, 0.042, 0.018], 7, mats["coral_pink"]),
        make_tube([(-0.12, -0.08, 0.46), (-0.02, -0.18, 0.72)], [0.036, 0.014], 6, mats["coral_pink"]),
        make_tube([(-0.10, -0.06, 0.36), (-0.24, 0.06, 0.62)], [0.034, 0.014], 6, mats["coral_pink"]),
        make_lathe([(0.045, 0.16), (0.040, 0.48), (0.065, 0.68), (0.042, 0.68), (0.025, 0.56)], 8, mats["coral_teal"], "Root", offset=(0.14, -0.10, 0.0), rot_deg=(-8, 12, 0)),
        make_lathe([(0.038, 0.16), (0.036, 0.40), (0.058, 0.56), (0.038, 0.56), (0.022, 0.46)], 8, mats["coral_teal"], "Root", offset=(0.24, 0.04, 0.0), rot_deg=(10, 14, 20)),
        make_tube([(0.04, 0.14, 0.18), (0.08, 0.18, 0.46), (0.14, 0.24, 0.64)], [0.052, 0.038, 0.018], 7, mats["coral_gold"]),
        make_faceted_rock((0.12, 0.14, 0.26), (0.15, 0.13, 0.12), mats["coral_gold"], "Root", subdivs=2, noise_seed=133, cleave_planes=3, smooth=True),
        make_faceted_rock((-0.18, -0.18, 0.18), (0.11, 0.10, 0.06), mats["moss"], "Root", subdivs=1, noise_seed=134),
    ]
    assemble_static_parts(coral, "prop_coral_reef")


# ---------------------------------------------------------------------------
# Pack 5: Sci-Fi & Steampunk Props
# ---------------------------------------------------------------------------

def _build_arcane_scifi_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Armored sci-fi bulkhead pylon with cyan conduit
    ptech: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.12), (0.68, 0.68, 0.24), mats["tech_hull"], "Root", bevel=0.018),
        make_beveled_box((0.0, 0.0, 1.02), (0.46, 0.46, 1.60), mats["tech_hull"], "Root", bevel=0.022, taper_top=0.88),
        make_beveled_box((0.0, 0.0, 1.04), (0.50, 0.14, 1.24), mats["tech_cyan"], "Root", bevel=0.006),
        make_beveled_box((0.0, 0.0, 1.88), (0.62, 0.62, 0.20), mats["steel"], "Root", bevel=0.016),
    ]
    assemble_static_parts(ptech, "prop_pillar_tech")

    # 2. Angled command holo-terminal console
    console: List[RigPart] = [
        make_beveled_box((0.0, 0.04, 0.38), (0.66, 0.42, 0.76), mats["tech_hull"], "Root", bevel=0.016, taper_top=0.86),
        make_beveled_box((0.0, -0.04, 0.82), (0.72, 0.46, 0.12), mats["steel"], "Root", bevel=0.012, rot_deg=(24, 0, 0)),
        make_beveled_box((0.0, 0.08, 1.06), (0.64, 0.06, 0.34), mats["tech_cyan"], "Root", bevel=0.008, rot_deg=(-12, 0, 0)),
    ]
    assemble_static_parts(console, "prop_console")

    # 3. Plasma warp core reactor
    warp: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.12), (0.70, 0.70, 0.24), mats["tech_hull"], "Root", bevel=0.018),
        make_lathe([(0.16, 0.22), (0.16, 1.48)], 14, mats["tech_cyan"], "Root"),
        make_lathe([(0.24, 0.56), (0.26, 0.64)], 14, mats["brass"], "Root"),
        make_lathe([(0.24, 1.06), (0.26, 1.14)], 14, mats["brass"], "Root"),
        make_beveled_box((0.0, 0.0, 1.62), (0.66, 0.66, 0.26), mats["steel"], "Root", bevel=0.018),
    ]
    assemble_static_parts(warp, "prop_warp_core")

    # 4. Clockwork brass steampunk cogwheel stand
    gear: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.18), (0.60, 0.42, 0.36), mats["iron"], "Root", bevel=0.014),
        make_lathe([(0.34, -0.06), (0.34, 0.06)], 16, mats["brass"], "Root", offset=(0.0, 0.0, 0.68), rot_deg=(90, 0, 0)),
    ]
    for ti in range(8):
        ang = ti * (math.pi / 4.0)
        gear.append(make_beveled_box(
            (math.cos(ang) * 0.38, 0.0, 0.68 + math.sin(ang) * 0.38),
            (0.10, 0.10, 0.10),
            mats["copper"],
            "Root",
            bevel=0.008,
            rot_deg=(0, math.degrees(ang), 0),
        ))
    assemble_static_parts(gear, "prop_steampunk_gear")

    # 5. Steampunk brass pipe manifold + pressure valve
    pipe: List[RigPart] = [
        make_tube([(-0.34, 0.0, 0.0), (-0.34, 0.0, 0.72), (0.34, 0.0, 0.72), (0.34, 0.0, 0.0)], [0.09, 0.09, 0.09, 0.09], 10, mats["copper"]),
        make_lathe([(0.12, -0.02), (0.12, 0.02)], 12, mats["brass"], "Root", offset=(0.0, -0.14, 0.72), rot_deg=(90, 0, 0)),
        make_beveled_box((0.0, -0.06, 0.92), (0.18, 0.08, 0.18), mats["rune_glow"], "Root", bevel=0.010),
    ]
    assemble_static_parts(pipe, "prop_steampunk_pipe")

    # 6. Copper Tesla lightning conduit coil
    coil: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.12), (0.62, 0.62, 0.24), mats["stone_dark"], "Root", bevel=0.016),
        make_lathe([(0.12, 0.24), (0.11, 1.54)], 12, mats["copper"], "Root"),
        make_lathe([(0.24, 0.75), (0.26, 0.82)], 14, mats["brass"], "Root"),
        make_lathe([(0.24, 1.15), (0.26, 1.22)], 14, mats["brass"], "Root"),
        make_icosphere((0.0, 0.0, 1.68), (0.22, 0.22, 0.18), mats["tech_cyan"], "Root", subdivs=2),
    ]
    assemble_static_parts(coil, "prop_lightning_conduit")

    # 7. Tactical holo command table
    holo: List[RigPart] = [
        make_lathe([(0.34, 0.0), (0.22, 0.64), (0.44, 0.78), (0.44, 0.90)], 12, mats["tech_hull"], "Root"),
        make_lathe([(0.32, 0.92), (0.34, 0.96)], 14, mats["tech_cyan"], "Root"),
        make_icosphere((0.0, 0.0, 1.14), (0.16, 0.16, 0.18), mats["tech_cyan"], "Root", subdivs=1),
    ]
    assemble_static_parts(holo, "prop_holo_command_table")

    # 8. Data server mainframe monolith rack
    mainframe: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 1.08), (0.76, 0.56, 2.16), mats["tech_hull"], "Root", bevel=0.018),
        make_beveled_box((0.0, -0.28, 1.12), (0.56, 0.04, 1.65), mats["tech_cyan"], "Root"),
    ]
    assemble_static_parts(mainframe, "prop_server_mainframe")


# ---------------------------------------------------------------------------
# Pack 6: Animated Hero Interactables Kit
# ---------------------------------------------------------------------------

def _build_interactables_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1a. Chest base tub (pivots/sits at floor y=0, back hinge edge at Blender y=+0.20, z=0.34)
    cbase: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.17), (0.60, 0.40, 0.34), mats["wood_dark"], "Root", bevel=0.014),
        make_beveled_box((-0.24, 0.0, 0.17), (0.05, 0.42, 0.35), mats["iron"], "Root", bevel=0.006),
        make_beveled_box((0.24, 0.0, 0.17), (0.05, 0.42, 0.35), mats["iron"], "Root", bevel=0.006),
        make_beveled_box((0.0, -0.21, 0.25), (0.10, 0.04, 0.12), mats["brass"], "Root", bevel=0.005),
    ]
    assemble_static_parts(cbase, "it_chest_base")

    # 1b. Hinged chest lid built around hinge axis (0, 0, 0) extending toward -Y [0 .. -0.40]
    clid: List[RigPart] = [
        make_beveled_box((0.0, -0.20, 0.06), (0.62, 0.42, 0.12), mats["wood_mid"], "Root", bevel=0.016, taper_top=0.78),
        make_beveled_box((-0.24, -0.20, 0.065), (0.055, 0.43, 0.13), mats["iron"], "Root", bevel=0.006, taper_top=0.78),
        make_beveled_box((0.24, -0.20, 0.065), (0.055, 0.43, 0.13), mats["iron"], "Root", bevel=0.006, taper_top=0.78),
        make_beveled_box((0.0, -0.41, 0.02), (0.09, 0.04, 0.07), mats["brass"], "Root", bevel=0.004),
    ]
    assemble_static_parts(clid, "it_chest_lid")

    # 2a. Door archway frame
    dframe: List[RigPart] = [
        make_beveled_box((-0.44, 0.0, 0.72), (0.12, 0.24, 1.44), mats["stone_dark"], "Root", bevel=0.012),
        make_beveled_box((0.44, 0.0, 0.72), (0.12, 0.24, 1.44), mats["stone_dark"], "Root", bevel=0.012),
        make_beveled_box((0.0, 0.0, 1.50), (1.02, 0.28, 0.16), mats["stone_mid"], "Root", bevel=0.014),
    ]
    assemble_static_parts(dframe, "it_door_frame")

    # 2b. Hinged door leaf built with hinge pin along x=0 extending to x=+0.76
    dleaf: List[RigPart] = [
        make_beveled_box((0.38, 0.0, 0.71), (0.76, 0.08, 1.40), mats["wood_mid"], "Root", bevel=0.010),
        make_beveled_box((0.36, 0.0, 0.34), (0.70, 0.10, 0.07), mats["iron"], "Root", bevel=0.005),
        make_beveled_box((0.36, 0.0, 1.08), (0.70, 0.10, 0.07), mats["iron"], "Root", bevel=0.005),
        make_icosphere((0.68, -0.07, 0.68), (0.045, 0.045, 0.045), mats["brass"], "Root", subdivs=1),
    ]
    assemble_static_parts(dleaf, "it_door_leaf")

    # 3a & 3b. Lever pedestal + pivoting arm (hinge at 0, 0, 0)
    lbase: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.12), (0.34, 0.42, 0.24), mats["stone_dark"], "Root", bevel=0.014, taper_top=0.82),
        make_beveled_box((0.0, 0.0, 0.24), (0.14, 0.28, 0.10), mats["iron"], "Root", bevel=0.008),
    ]
    assemble_static_parts(lbase, "it_lever_base")

    larm: List[RigPart] = [
        make_lathe([(0.028, 0.0), (0.024, 0.48)], 8, mats["iron"], "Root"),
        make_icosphere((0.0, 0.0, 0.52), (0.065, 0.065, 0.065), mats["brass"], "Root", subdivs=1),
    ]
    assemble_static_parts(larm, "it_lever_arm")

    # 4. Cast-iron brazier bowl on tripod claws
    brazier: List[RigPart] = [
        make_lathe([(0.08, 0.36), (0.32, 0.44), (0.38, 0.64), (0.28, 0.64), (0.10, 0.42)], 12, mats["iron"], "Root"),
        make_icosphere((0.0, 0.0, 0.54), (0.22, 0.22, 0.10), mats["lava_glow"], "Root", subdivs=1),
    ]
    for bi in range(3):
        ang = bi * 2.094 + 0.4
        brazier.append(make_tube([(math.cos(ang) * 0.26, math.sin(ang) * 0.26, 0.0), (math.cos(ang) * 0.16, math.sin(ang) * 0.16, 0.40)], [0.036, 0.042], 6, mats["iron"]))
    assemble_static_parts(brazier, "it_brazier")

    # 5. Campfire cleaved stone hearth ring + stacked split firewood + glowing ember pit
    camp: List[RigPart] = [
        make_icosphere((0.0, 0.0, 0.05), (0.19, 0.19, 0.07), mats["lava_glow"], "Root", subdivs=1),
    ]
    for ci in range(4):
        ang = ci * (math.pi * 0.5) + 0.35
        camp.append(
            make_bark_tube(
                [(math.cos(ang) * 0.24, math.sin(ang) * 0.24, 0.04), (math.cos(ang + 2.75) * 0.10, math.sin(ang + 2.75) * 0.10, 0.16)],
                [0.055, 0.042],
                6,
                mats["wood_charred"] if ci % 2 == 0 else mats["bark"],
                smooth=False,
            )
        )
    for si in range(7):
        ang = si * (2.0 * math.pi / 7.0)
        camp.append(
            make_faceted_rock(
                (math.cos(ang) * 0.34, math.sin(ang) * 0.34, 0.06),
                (0.095, 0.080, 0.062),
                mats["stone_mid"] if si % 2 == 0 else mats["stone_slate"],
                "Root",
                subdivs=1,
                noise_seed=90 + si,
                rot_deg=(6, -4, math.degrees(ang)),
                cleave_planes=4,
            )
        )
    assemble_static_parts(camp, "it_campfire")

    # 6. Relic altar pedestal
    altar: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.10), (0.84, 0.66, 0.20), mats["stone_dark"], "Root", bevel=0.016),
        make_beveled_box((0.0, 0.0, 0.44), (0.62, 0.46, 0.48), mats["stone_mid"], "Root", bevel=0.018),
        make_beveled_box((0.0, 0.0, 0.74), (0.80, 0.62, 0.14), mats["stone_warm"], "Root", bevel=0.016),
        make_beveled_box((0.0, -0.24, 0.52), (0.36, 0.05, 0.42), mats["cloth_red"], "Root", bevel=0.008),
    ]
    assemble_static_parts(altar, "it_altar")

    # 7. Illuminated lectern bookstand
    lectern: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.08), (0.44, 0.44, 0.16), mats["wood_dark"], "Root", bevel=0.012),
        make_lathe([(0.09, 0.16), (0.06, 0.52), (0.08, 0.88)], 10, mats["wood_mid"], "Root"),
        make_beveled_box((0.0, -0.02, 0.94), (0.48, 0.36, 0.06), mats["wood_dark"], "Root", bevel=0.010, rot_deg=(28, 0, 0)),
        make_beveled_box((0.0, -0.04, 0.98), (0.38, 0.28, 0.04), mats["parchment"], "Root", bevel=0.006, rot_deg=(28, 0, 0)),
    ]
    assemble_static_parts(lectern, "it_bookstand")

    # 8. Obsidian portal archway
    portal: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.08), (1.16, 0.48, 0.16), mats["obsidian"], "Root", bevel=0.018),
        make_tube([(-0.46, 0.0, 0.12), (-0.50, 0.0, 0.82), (-0.34, 0.0, 1.38), (0.0, 0.0, 1.56), (0.34, 0.0, 1.38), (0.50, 0.0, 0.82), (0.46, 0.0, 0.12)], [0.13, 0.12, 0.11, 0.13, 0.11, 0.12, 0.13], 8, mats["stone_dark"]),
        make_icosphere((0.0, 0.0, 1.56), (0.10, 0.10, 0.12), mats["rune_glow"], "Root", subdivs=1),
    ]
    assemble_static_parts(portal, "it_portal_arch")

    # 9. Covered stone village well
    well: List[RigPart] = [
        make_lathe([(0.24, 0.0), (0.36, 0.02), (0.36, 0.54), (0.28, 0.54), (0.24, 0.05)], 14, mats["stone_mid"], "Root"),
        make_beveled_box((-0.34, 0.0, 0.92), (0.08, 0.08, 0.84), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.34, 0.0, 0.92), (0.08, 0.08, 0.84), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 1.46), (0.94, 0.82, 0.34), mats["wood_mid"], "Root", bevel=0.016, taper_top=0.14),
    ]
    assemble_static_parts(well, "it_well")

    # 10. Wooden road signpost
    sign: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.62), (0.10, 0.10, 1.24), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.06, -0.02, 1.06), (0.64, 0.06, 0.24), mats["wood_mid"], "Root", bevel=0.008, rot_deg=(0, 0, 4)),
    ]
    assemble_static_parts(sign, "it_sign")

    # 11a & 11b. Zelda-style Weighted Pressure Plate frame + depressing center pad
    pplate_base: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.03), (0.86, 0.86, 0.06), mats["stone_dark"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.0, 0.045), (0.74, 0.74, 0.04), mats["brass"], "Root", bevel=0.006),
    ]
    assemble_static_parts(pplate_base, "it_pressure_plate_base")

    pplate_pad: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.07), (0.64, 0.64, 0.07), mats["stone_warm"], "Root", bevel=0.012),
        make_beveled_box((0.0, 0.0, 0.108), (0.34, 0.34, 0.016), mats["rune_glow"], "Root", bevel=0.004),
    ]
    assemble_static_parts(pplate_pad, "it_pressure_plate_pad")

    # 12. Sliding Monolith Push Block
    pblock: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.44), (0.82, 0.82, 0.86), mats["stone_mid"], "Root", bevel=0.026),
        make_beveled_box((0.0, 0.0, 0.44), (0.86, 0.20, 0.20), mats["brass"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 0.44), (0.20, 0.86, 0.20), mats["brass"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 0.89), (0.52, 0.52, 0.06), mats["rune_glow"], "Root", bevel=0.006),
    ]
    assemble_static_parts(pblock, "it_push_block")

    # 13. Rotating Rune Alignment Pillar (front emblem toward Blender +Y = Three.js -Z North)
    rune_pil: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.12), (0.62, 0.62, 0.24), mats["stone_dark"], "Root", bevel=0.018),
        make_lathe([(0.24, 0.24), (0.21, 1.36)], 4, mats["stone_mid"], "Root", rot_deg=(0, 0, 45)),
        make_beveled_box((0.0, 0.18, 0.88), (0.24, 0.06, 0.44), mats["rune_glow"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 1.44), (0.50, 0.50, 0.16), mats["brass"], "Root", bevel=0.012),
    ]
    assemble_static_parts(rune_pil, "it_rune_pillar")

    # 14. Solar Crystal Beam Emitter Beacon (aims toward Blender +Y = Three.js -Z North at rot=0)
    beacon: List[RigPart] = [
        make_lathe([(0.34, 0.0), (0.26, 0.24), (0.20, 0.64), (0.28, 0.72)], 10, mats["stone_dark"], "Root"),
        make_beveled_box((0.0, 0.12, 0.74), (0.22, 0.34, 0.18), mats["brass"], "Root", bevel=0.010),
        make_icosphere((0.0, 0.24, 0.74), (0.13, 0.18, 0.13), mats["tech_cyan"], "Root", subdivs=1),
    ]
    assemble_static_parts(beacon, "it_crystal_beacon")

    # 15a & 15b. Rotatable 45-degree Mirror Prism Turntable (`\` plane at rot=0 -> rot_deg=(0, 0, -45))
    mirror_base: List[RigPart] = [
        make_lathe([(0.34, 0.0), (0.32, 0.14), (0.22, 0.26)], 12, mats["stone_dark"], "Root"),
        make_lathe([(0.24, 0.22), (0.24, 0.30)], 12, mats["brass"], "Root"),
    ]
    assemble_static_parts(mirror_base, "it_mirror_prism_base")

    mirror_pane: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.74), (0.68, 0.08, 0.76), mats["steel"], "Root", bevel=0.012, rot_deg=(0, 0, -45)),
        make_beveled_box((0.0, 0.0, 0.74), (0.58, 0.10, 0.64), mats["crystal_ice"], "Root", bevel=0.008, rot_deg=(0, 0, -45)),
    ]
    assemble_static_parts(mirror_pane, "it_mirror_prism_mirror")

    # 16. Cracked Destructible Masonry Seal
    cracked: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.68), (0.94, 0.56, 1.36), mats["stone_mid"], "Root", bevel=0.018),
        make_beveled_box((-0.14, -0.26, 0.72), (0.08, 0.08, 1.12), mats["lava_glow"], "Root", rot_deg=(0, 0, 14)),
        make_beveled_box((0.16, 0.26, 0.64), (0.07, 0.08, 0.94), mats["lava_glow"], "Root", rot_deg=(0, 0, -18)),
    ]
    assemble_static_parts(cracked, "it_cracked_wall")

    # 17a & 17b. Drawbridge Winch Frame + Hinged Deck Leaf (hinge at origin spanning Z [0..1.0] in Blender -> stands up, tilts flat)
    db_frame: List[RigPart] = [
        make_beveled_box((-0.44, -0.40, 0.55), (0.14, 0.16, 1.10), mats["stone_dark"], "Root", bevel=0.012),
        make_beveled_box((0.44, -0.40, 0.55), (0.14, 0.16, 1.10), mats["stone_dark"], "Root", bevel=0.012),
    ]
    assemble_static_parts(db_frame, "it_drawbridge_frame")

    db_leaf: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.48), (0.78, 0.08, 0.96), mats["wood_mid"], "Root", bevel=0.010),
        make_beveled_box((-0.34, 0.0, 0.48), (0.08, 0.10, 0.98), mats["iron"], "Root", bevel=0.006),
        make_beveled_box((0.34, 0.0, 0.48), (0.08, 0.10, 0.98), mats["iron"], "Root", bevel=0.006),
    ]
    assemble_static_parts(db_leaf, "it_drawbridge_leaf")

    # 18a & 18b. Ritual Chime Bell Yoke Frame + Swinging Brass Bell
    bell_frame: List[RigPart] = [
        make_beveled_box((-0.34, 0.0, 0.62), (0.10, 0.10, 1.24), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.34, 0.0, 0.62), (0.10, 0.10, 1.24), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 1.22), (0.82, 0.14, 0.12), mats["wood_dark"], "Root", bevel=0.010),
    ]
    assemble_static_parts(bell_frame, "it_chime_bell_frame")

    bell_swing: List[RigPart] = [
        make_lathe([(0.04, 0.0), (0.05, -0.10), (0.18, -0.34), (0.24, -0.44), (0.0, -0.44)], 14, mats["brass"], "Root"),
        make_icosphere((0.0, 0.0, -0.42), (0.05, 0.05, 0.06), mats["iron"], "Root", subdivs=1),
    ]
    assemble_static_parts(bell_swing, "it_chime_bell_swing")

    # 19a & 19b. Hydraulic Sluice Valve Pedestal + Spoked Handwheel
    sluice_base: List[RigPart] = [
        make_lathe([(0.22, 0.0), (0.18, 0.24), (0.11, 0.72)], 10, mats["iron"], "Root"),
        make_beveled_box((0.0, 0.0, 0.16), (0.56, 0.18, 0.18), mats["copper"], "Root", bevel=0.010),
    ]
    assemble_static_parts(sluice_base, "it_sluice_valve_base")

    sluice_wheel: List[RigPart] = [
        make_lathe([(0.26, -0.02), (0.26, 0.02)], 16, mats["brass"], "Root"),
        make_beveled_box((0.0, 0.0, 0.0), (0.50, 0.05, 0.04), mats["brass"], "Root"),
        make_beveled_box((0.0, 0.0, 0.0), (0.05, 0.50, 0.04), mats["brass"], "Root"),
    ]
    assemble_static_parts(sluice_wheel, "it_sluice_valve_wheel")

    # 20. Socket Keyhole / Beam Receptor Pedestal
    key_ped: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.12), (0.54, 0.54, 0.24), mats["stone_dark"], "Root", bevel=0.016),
        make_lathe([(0.18, 0.24), (0.14, 0.78), (0.22, 0.88)], 10, mats["stone_warm"], "Root"),
        make_icosphere((0.0, 0.0, 0.98), (0.12, 0.12, 0.14), mats["crystal_arc"], "Root", subdivs=1),
    ]
    assemble_static_parts(key_ped, "it_keyhole_pedestal")


# ---------------------------------------------------------------------------
# Pack 7: Interior Structure & DM Architectural Furniture Kit
# ---------------------------------------------------------------------------

def _build_interior_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Notched oak interior structural post + stone shoe + diagonal knee-braces (1.55m flush with walls)
    tpost: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.09), (0.44, 0.44, 0.18), mats["stone_dark"], "Root", bevel=0.016),
        make_beveled_box((0.0, 0.0, 0.81), (0.24, 0.24, 1.26), mats["wood_mid"], "Root", bevel=0.012),
        make_beveled_box((0.0, 0.0, 0.56), (0.27, 0.27, 0.07), mats["iron"], "Root", bevel=0.006),
        make_beveled_box((0.0, 0.0, 1.49), (0.52, 0.32, 0.12), mats["wood_dark"], "Root", bevel=0.014),
        make_beveled_box((-0.18, 0.0, 1.29), (0.22, 0.12, 0.09), mats["wood_dark"], "Root", bevel=0.008, rot_deg=(0, -38, 0)),
        make_beveled_box((0.18, 0.0, 1.29), (0.22, 0.12, 0.09), mats["wood_dark"], "Root", bevel=0.008, rot_deg=(0, 38, 0)),
    ]
    assemble_static_parts(tpost, "prop_timber_post")

    # 2. Tavern taproom bar counter with brass rail, front panels, oak ale keg & mugs (0.86-1.02m)
    bar: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.40), (0.84, 0.46, 0.80), mats["wood_dark"], "Root", bevel=0.012),
        make_beveled_box((-0.24, -0.24, 0.40), (0.26, 0.04, 0.54), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((0.24, -0.24, 0.40), (0.26, 0.04, 0.54), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 0.84), (0.92, 0.56, 0.08), mats["wood_mid"], "Root", bevel=0.014),
        make_lathe([(0.018, -0.40), (0.018, 0.40)], 8, mats["brass"], "Root", offset=(0.0, -0.29, 0.14), rot_deg=(0, 90, 0)),
        make_lathe([(0.10, -0.14), (0.12, 0.0), (0.10, 0.14)], 10, mats["wood_mid"], "Root", offset=(-0.22, 0.02, 0.96), rot_deg=(90, 0, 0)),
        make_lathe([(0.045, 0.88), (0.04, 0.99)], 8, mats["brass"], "Root", offset=(0.24, -0.06, 0.0)),
    ]
    assemble_static_parts(bar, "prop_bar_counter")

    # 3. Carved oak bed with slatted headboard, crimson quilt & linen bolster pillow
    bed: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.16), (0.86, 0.68, 0.18), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((-0.38, 0.0, 0.46), (0.09, 0.72, 0.92), mats["wood_mid"], "Root", bevel=0.014),
        make_beveled_box((0.39, 0.0, 0.30), (0.07, 0.70, 0.58), mats["wood_mid"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.0, 0.32), (0.72, 0.60, 0.18), mats["parchment"], "Root", bevel=0.020),
        make_beveled_box((0.10, 0.0, 0.35), (0.52, 0.62, 0.16), mats["cloth_red"], "Root", bevel=0.022),
        make_beveled_box((-0.24, 0.0, 0.44), (0.18, 0.44, 0.10), mats["cloth_canvas"], "Root", bevel=0.025),
    ]
    assemble_static_parts(bed, "prop_bed")

    # 4. Panelled oak bedroom/study wardrobe armoire (1.48m ceiling-safe height)
    wardrobe: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.08), (0.84, 0.44, 0.16), mats["wood_dark"], "Root", bevel=0.012),
        make_beveled_box((0.0, 0.02, 0.76), (0.80, 0.40, 1.24), mats["wood_mid"], "Root", bevel=0.014),
        make_beveled_box((-0.18, -0.19, 0.76), (0.34, 0.04, 1.06), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.18, -0.19, 0.76), (0.34, 0.04, 1.06), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((-0.05, -0.22, 0.72), (0.03, 0.04, 0.12), mats["brass"], "Root", bevel=0.004),
        make_beveled_box((0.05, -0.22, 0.72), (0.03, 0.04, 0.12), mats["brass"], "Root", bevel=0.004),
        make_beveled_box((0.0, 0.0, 1.43), (0.88, 0.48, 0.10), mats["wood_dark"], "Root", bevel=0.014),
    ]
    assemble_static_parts(wardrobe, "prop_wardrobe")

    # 5. Scholar writing desk with drawers, parchment sheet, inkwell & candle
    desk: List[RigPart] = [
        make_beveled_box((-0.30, 0.0, 0.34), (0.20, 0.48, 0.68), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.30, 0.0, 0.34), (0.20, 0.48, 0.68), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.0, 0.71), (0.88, 0.56, 0.08), mats["wood_mid"], "Root", bevel=0.012),
        make_beveled_box((-0.04, -0.02, 0.76), (0.36, 0.28, 0.02), mats["parchment"], "Root", bevel=0.004, rot_deg=(0, 0, -6)),
        make_lathe([(0.055, 0.75), (0.02, 0.79), (0.018, 0.94)], 8, mats["brass"], "Root", offset=(0.28, 0.12, 0.0)),
        make_icosphere((0.28, 0.12, 0.96), (0.03, 0.03, 0.045), mats["lava_glow"], "Root", subdivs=1),
    ]
    assemble_static_parts(desk, "prop_study_desk")

    # 6. Apothecary potion & reagent shelf with glowing elixir flasks
    prack: List[RigPart] = [
        make_beveled_box((0.0, 0.14, 0.71), (0.84, 0.05, 1.42), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((-0.38, 0.0, 0.71), (0.07, 0.34, 1.42), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.38, 0.0, 0.71), (0.07, 0.34, 1.42), mats["wood_dark"], "Root", bevel=0.010),
    ]
    for sz in (0.14, 0.56, 0.98, 1.38):
        prack.append(make_beveled_box((0.0, 0.0, sz), (0.80, 0.32, 0.05), mats["wood_mid"], "Root", bevel=0.008))
    vial_specs = [
        (-0.22, 0.20, mats["coral_pink"]),
        (0.02, 0.20, mats["tech_cyan"]),
        (0.24, 0.20, mats["glass_emerald"]),
        (-0.20, 0.62, mats["glass_emerald"]),
        (0.08, 0.62, mats["rune_glow"]),
        (-0.18, 1.04, mats["tech_cyan"]),
        (0.16, 1.04, mats["coral_pink"]),
    ]
    for vx, vz, vmat in vial_specs:
        prack.append(make_lathe([(0.06, 0.0), (0.07, 0.09), (0.024, 0.22)], 8, vmat, "Root", offset=(vx, -0.02, vz)))
    assemble_static_parts(prack, "prop_potion_rack")

    # 7. Cellar vintner wine cask & bottle rack
    wrack: List[RigPart] = [
        make_beveled_box((-0.36, 0.0, 0.66), (0.08, 0.38, 1.32), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.36, 0.0, 0.66), (0.08, 0.38, 1.32), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.0, 0.24), (0.78, 0.36, 0.06), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 0.74), (0.78, 0.36, 0.06), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 1.24), (0.78, 0.36, 0.06), mats["wood_mid"], "Root", bevel=0.008),
    ]
    for cx_w, cz_w in ((-0.18, 0.44), (0.18, 0.44), (-0.18, 0.94), (0.18, 0.94)):
        wrack.append(make_lathe([(0.12, -0.15), (0.15, 0.0), (0.12, 0.15)], 10, mats["wood_mid"], "Root", offset=(cx_w, 0.0, cz_w), rot_deg=(90, 0, 0)))
        wrack.append(make_lathe([(0.03, -0.19), (0.03, -0.15)], 8, mats["brass"], "Root", offset=(cx_w, 0.0, cz_w), rot_deg=(90, 0, 0)))
    assemble_static_parts(wrack, "prop_wine_rack")

    # 8. Carved wooden pew / banquet bench with backrest
    pew: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.38), (0.86, 0.40, 0.07), mats["wood_mid"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.16, 0.66), (0.84, 0.06, 0.44), mats["wood_mid"], "Root", bevel=0.010, rot_deg=(8, 0, 0)),
        make_beveled_box((-0.38, 0.02, 0.40), (0.08, 0.42, 0.80), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.38, 0.02, 0.40), (0.08, 0.42, 0.80), mats["wood_dark"], "Root", bevel=0.010),
    ]
    assemble_static_parts(pew, "prop_pew_bench")

    # 9. War-room planning map table with parchment chart & miniature pawns
    maptbl: List[RigPart] = [
        make_beveled_box((-0.32, 0.0, 0.34), (0.14, 0.46, 0.68), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.32, 0.0, 0.34), (0.14, 0.46, 0.68), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.0, 0.72), (0.88, 0.64, 0.09), mats["wood_mid"], "Root", bevel=0.012),
        make_beveled_box((0.0, 0.0, 0.78), (0.68, 0.48, 0.025), mats["parchment"], "Root", bevel=0.005),
        make_lathe([(0.04, 0.79), (0.015, 0.94)], 6, mats["cloth_red"], "Root", offset=(-0.14, -0.06, 0.0)),
        make_lathe([(0.04, 0.79), (0.015, 0.96)], 6, mats["tech_cyan"], "Root", offset=(0.16, 0.08, 0.0)),
        make_lathe([(0.05, 0.79), (0.05, 0.82)], 10, mats["brass"], "Root", offset=(-0.28, 0.18, 0.0)),
    ]
    assemble_static_parts(maptbl, "prop_planning_map_table")

    # 10. Liturgical & arcane lectern holding an open gilded tome
    lectern: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.10), (0.54, 0.50, 0.20), mats["stone_dark"], "Root", bevel=0.014),
        make_beveled_box((0.0, 0.0, 0.58), (0.24, 0.24, 0.76), mats["wood_dark"], "Root", bevel=0.012, taper_top=0.86),
        make_beveled_box((0.0, -0.02, 1.02), (0.56, 0.40, 0.07), mats["wood_mid"], "Root", bevel=0.010, rot_deg=(24, 0, 0)),
        make_beveled_box((-0.12, -0.02, 1.09), (0.22, 0.30, 0.04), mats["parchment"], "Root", bevel=0.005, rot_deg=(24, 8, 0)),
        make_beveled_box((0.12, -0.02, 1.09), (0.22, 0.30, 0.04), mats["parchment"], "Root", bevel=0.005, rot_deg=(24, -8, 0)),
        make_icosphere((0.0, 0.14, 1.20), (0.04, 0.04, 0.05), mats["rune_glow"], "Root", subdivs=1),
    ]
    assemble_static_parts(lectern, "prop_altar_lectern")

    # 11. Combat sparring training dummy on crossed oak post with shield target
    dummy: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.05), (0.54, 0.12, 0.09), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 0.05), (0.12, 0.54, 0.09), mats["wood_dark"], "Root", bevel=0.008),
        make_lathe([(0.055, 0.06), (0.05, 1.44)], 8, mats["wood_mid"], "Root"),
        make_beveled_box((0.0, 0.0, 0.94), (0.42, 0.28, 0.54), mats["straw"], "Root", bevel=0.026, taper_top=1.15, taper_bot=0.82),
        make_beveled_box((0.0, 0.0, 1.10), (0.86, 0.09, 0.09), mats["wood_dark"], "Root", bevel=0.008),
        make_lathe([(0.16, -0.03), (0.16, 0.03)], 10, mats["iron"], "Root", offset=(-0.32, -0.08, 1.08), rot_deg=(90, 0, 0)),
        make_icosphere((0.0, 0.0, 1.32), (0.12, 0.12, 0.13), mats["cloth_canvas"], "Root", subdivs=2),
    ]
    assemble_static_parts(dummy, "prop_training_dummy")

    # 12. Iron dungeon cell bars frame (1.52m flush with structure walls)
    pbars: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.10), (0.94, 0.34, 0.20), mats["stone_dark"], "Root", bevel=0.012),
        make_beveled_box((0.0, 0.0, 1.44), (0.94, 0.34, 0.16), mats["stone_dark"], "Root", bevel=0.012),
        make_beveled_box((0.0, 0.0, 0.80), (0.86, 0.07, 0.06), mats["iron"], "Root", bevel=0.006),
    ]
    for bx in (-0.34, -0.17, 0.0, 0.17, 0.34):
        pbars.append(make_lathe([(0.026, 0.16), (0.026, 1.38)], 8, mats["iron"], "Root", offset=(bx, 0.0, 0.0)))
    assemble_static_parts(pbars, "prop_prison_bars")

    # 13. Sculpted Weapon & Shield Armory Rack (1.40m)
    wrack: List[RigPart] = [
        make_beveled_box((-0.36, 0.0, 0.68), (0.09, 0.34, 1.36), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.36, 0.0, 0.68), (0.09, 0.34, 1.36), mats["wood_dark"], "Root", bevel=0.010),
        make_beveled_box((0.0, 0.0, 0.24), (0.82, 0.26, 0.07), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 1.06), (0.82, 0.18, 0.07), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((-0.20, -0.04, 0.72), (0.06, 0.03, 0.96), mats["steel"], "Root", bevel=0.005),
        make_beveled_box((0.0, -0.04, 0.74), (0.06, 0.03, 1.00), mats["steel"], "Root", bevel=0.005),
        make_beveled_box((0.20, -0.04, 0.80), (0.14, 0.03, 1.18), mats["steel"], "Root", bevel=0.006),
        make_lathe([(0.16, -0.03), (0.16, 0.03)], 10, mats["iron"], "Root", offset=(-0.02, -0.14, 0.66), rot_deg=(90, 0, 0)),
    ]
    assemble_static_parts(wrack, "prop_weapon_rack")

    # 14. Sculpted Stone Hearth Fireplace & Hanging Cauldron (1.52m ceiling-safe height)
    hearth: List[RigPart] = [
        make_beveled_box((0.0, 0.08, 0.74), (0.88, 0.56, 1.48), mats["stone_mid"], "Root", bevel=0.018),
        make_beveled_box((-0.30, -0.18, 0.44), (0.24, 0.20, 0.84), mats["stone_dark"], "Root", bevel=0.014),
        make_beveled_box((0.30, -0.18, 0.44), (0.24, 0.20, 0.84), mats["stone_dark"], "Root", bevel=0.014),
        make_beveled_box((0.0, -0.10, 0.40), (0.42, 0.18, 0.56), mats["wood_charred"], "Root", bevel=0.006),
        make_beveled_box((0.0, -0.06, 0.92), (0.94, 0.34, 0.12), mats["wood_dark"], "Root", bevel=0.014),
        make_icosphere((0.0, -0.16, 0.18), (0.18, 0.10, 0.09), mats["lava_glow"], "Root", subdivs=1),
        make_icosphere((0.0, -0.16, 0.40), (0.11, 0.11, 0.10), mats["iron"], "Root", subdivs=2),
    ]
    assemble_static_parts(hearth, "prop_hearth_oven")

    # 15. Sculpted Blacksmith Horn Anvil & Stump (0.94m)
    anvil: List[RigPart] = [
        make_lathe([(0.24, 0.0), (0.22, 0.48)], 10, mats["wood_charred"], "Root"),
        make_lathe([(0.23, 0.34), (0.24, 0.40)], 10, mats["iron"], "Root"),
        make_beveled_box((0.0, 0.0, 0.58), (0.34, 0.24, 0.22), mats["iron"], "Root", bevel=0.014, taper_top=0.80),
        make_beveled_box((0.04, 0.0, 0.78), (0.58, 0.24, 0.18), mats["steel"], "Root", bevel=0.014),
        make_beveled_box((-0.30, 0.0, 0.79), (0.24, 0.12, 0.12), mats["steel"], "Root", bevel=0.012, taper_bot=0.6),
        make_beveled_box((0.12, 0.02, 0.90), (0.24, 0.07, 0.06), mats["wood_mid"], "Root", bevel=0.006, rot_deg=(0, 0, 22)),
    ]
    assemble_static_parts(anvil, "prop_blacksmith_anvil")

    # 16. Carved Gilded Royal Throne (1.52m ceiling-safe height)
    throne: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.08), (0.88, 0.80, 0.16), mats["stone_dark"], "Root", bevel=0.014),
        make_beveled_box((0.0, 0.02, 0.34), (0.64, 0.56, 0.36), mats["brass"], "Root", bevel=0.016),
        make_beveled_box((0.0, -0.02, 0.54), (0.54, 0.46, 0.08), mats["cloth_red"], "Root", bevel=0.014),
        make_beveled_box((0.0, 0.22, 1.00), (0.62, 0.12, 0.96), mats["brass"], "Root", bevel=0.016, taper_top=0.82),
        make_beveled_box((-0.28, 0.02, 0.64), (0.10, 0.46, 0.18), mats["brass"], "Root", bevel=0.010),
        make_beveled_box((0.28, 0.02, 0.64), (0.10, 0.46, 0.18), mats["brass"], "Root", bevel=0.010),
    ]
    assemble_static_parts(throne, "prop_royal_throne")

    # 17. Fluted Steel Display Suit of Armor & Halberd (1.54m)
    armor: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.07), (0.58, 0.54, 0.14), mats["wood_dark"], "Root", bevel=0.014),
        make_lathe([(0.065, 0.14), (0.075, 0.68)], 8, mats["steel"], "Root", offset=(-0.11, 0.0, 0.0)),
        make_lathe([(0.065, 0.14), (0.075, 0.68)], 8, mats["steel"], "Root", offset=(0.11, 0.0, 0.0)),
        make_beveled_box((0.0, 0.0, 0.96), (0.38, 0.24, 0.52), mats["steel"], "Root", bevel=0.022, taper_bot=0.84),
        make_icosphere((-0.24, 0.0, 1.12), (0.11, 0.11, 0.10), mats["brass"], "Root", subdivs=1),
        make_icosphere((0.24, 0.0, 1.12), (0.11, 0.11, 0.10), mats["brass"], "Root", subdivs=1),
        make_icosphere((0.0, 0.0, 1.38), (0.13, 0.14, 0.16), mats["steel"], "Root", subdivs=2),
        make_lathe([(0.02, 0.12), (0.02, 1.54)], 6, mats["wood_mid"], "Root", offset=(0.30, -0.06, 0.0)),
    ]
    assemble_static_parts(armor, "prop_suit_of_armor")

    # 18. Sculpted Brass/Iron Ember Brazier Pedestal (1.12m)
    braz: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.10), (0.56, 0.56, 0.20), mats["stone_dark"], "Root", bevel=0.016),
        make_lathe([(0.20, 0.20), (0.12, 0.72), (0.30, 0.88), (0.32, 0.98), (0.0, 0.98)], 12, mats["iron"], "Root"),
        make_lathe([(0.32, 0.88), (0.34, 0.96)], 12, mats["brass"], "Root"),
        make_icosphere((0.0, 0.0, 1.00), (0.22, 0.22, 0.12), mats["lava_glow"], "Root", subdivs=2, noise_amp=0.08, noise_seed=91),
    ]
    assemble_static_parts(braz, "prop_brazier_pedestal")

    # 19. Wrought-Iron & Brass Standing Candelabra (1.46m)
    cand: List[RigPart] = [
        make_lathe([(0.26, 0.0), (0.10, 0.18), (0.05, 1.14), (0.12, 1.18)], 10, mats["iron"], "Root"),
        make_beveled_box((0.0, 0.0, 1.16), (0.54, 0.05, 0.05), mats["brass"], "Root", bevel=0.006),
        make_beveled_box((0.0, 0.0, 1.16), (0.05, 0.54, 0.05), mats["brass"], "Root", bevel=0.006),
    ]
    for cx_c, cy_c, cz_t in ((0.0, 0.0, 1.44), (-0.24, 0.0, 1.38), (0.24, 0.0, 1.38), (0.0, -0.24, 1.38), (0.0, 0.24, 1.38)):
        cand.append(make_lathe([(0.025, 1.18), (0.022, cz_t)], 6, mats["wax_cream"], "Root", offset=(cx_c, cy_c, 0.0)))
        cand.append(make_icosphere((cx_c, cy_c, cz_t + 0.03), (0.028, 0.028, 0.045), mats["lava_glow"], "Root", subdivs=1))
    assemble_static_parts(cand, "prop_gothic_candelabra")


# ---------------------------------------------------------------------------
# Pack 8: Tactical Barrels, Siege Engines & Phase 2 Interactables
# ---------------------------------------------------------------------------

def _build_tactical_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Volatile crimson/brass oil barrel
    oil_b: List[RigPart] = [
        make_lathe([(0.23, 0.0), (0.28, 0.36), (0.23, 0.74)], 14, mats["cloth_red"], "Root"),
        make_lathe([(0.25, 0.14), (0.26, 0.19)], 14, mats["iron"], "Root"),
        make_lathe([(0.25, 0.55), (0.26, 0.60)], 14, mats["iron"], "Root"),
        make_lathe([(0.21, 0.72), (0.21, 0.76)], 12, mats["wood_dark"], "Root"),
        make_icosphere((0.0, 0.0, 0.77), (0.07, 0.07, 0.04), mats["lava_glow"], "Root", subdivs=1),
    ]
    assemble_static_parts(oil_b, "prop_oil_barrel")

    # 2. Cool azure/oak water cask barrel
    wat_b: List[RigPart] = [
        make_lathe([(0.23, 0.0), (0.28, 0.36), (0.23, 0.74)], 14, mats["cloth_blue"], "Root"),
        make_lathe([(0.25, 0.14), (0.26, 0.19)], 14, mats["steel"], "Root"),
        make_lathe([(0.25, 0.55), (0.26, 0.60)], 14, mats["steel"], "Root"),
        make_lathe([(0.21, 0.72), (0.21, 0.75)], 12, mats["water_clear"], "Root"),
    ]
    assemble_static_parts(wat_b, "prop_water_barrel")

    # 3. Siege Catapult (compact tactical frame with throwing spoon & stone ammo)
    cat: List[RigPart] = [
        make_beveled_box((-0.34, 0.0, 0.14), (0.10, 0.88, 0.12), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.34, 0.0, 0.14), (0.10, 0.88, 0.12), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.0, -0.34, 0.16), (0.76, 0.12, 0.12), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.34, 0.16), (0.76, 0.12, 0.12), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((-0.30, -0.06, 0.48), (0.10, 0.14, 0.64), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.30, -0.06, 0.48), (0.10, 0.14, 0.64), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.0, -0.06, 0.78), (0.72, 0.12, 0.12), mats["iron"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.10, 0.56), (0.10, 0.88, 0.08), mats["wood_mid"], "Root", bevel=0.008, rot_deg=(-38, 0, 0)),
        make_icosphere((0.0, 0.40, 0.76), (0.14, 0.14, 0.12), mats["stone_mid"], "Root", subdivs=1),
    ]
    for wx in (-0.42, 0.42):
        for wy in (-0.32, 0.32):
            cat.append(make_lathe([(0.14, -0.03), (0.14, 0.03)], 10, mats["iron"], "Root", offset=(wx, wy, 0.14), rot_deg=(0, 90, 0)))
    assemble_static_parts(cat, "prop_siege_catapult")

    # 4. Ballista Turret
    bal: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.06), (0.64, 0.64, 0.12), mats["stone_dark"], "Root", bevel=0.012),
        make_lathe([(0.14, 0.12), (0.10, 0.66)], 10, mats["wood_dark"], "Root"),
        make_beveled_box((0.0, 0.02, 0.74), (0.12, 0.86, 0.10), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((-0.28, -0.26, 0.76), (0.56, 0.08, 0.08), mats["steel"], "Root", bevel=0.006, rot_deg=(0, 0, 18)),
        make_beveled_box((0.28, -0.26, 0.76), (0.56, 0.08, 0.08), mats["steel"], "Root", bevel=0.006, rot_deg=(0, 0, -18)),
        make_lathe([(0.02, -0.44), (0.02, 0.36)], 6, mats["iron"], "Root", offset=(0.0, 0.0, 0.82), rot_deg=(90, 0, 0)),
    ]
    assemble_static_parts(bal, "prop_ballista_turret")

    # 5. Covered Merchant Wagon
    wag: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.36), (0.76, 0.96, 0.24), mats["wood_mid"], "Root", bevel=0.012),
        make_beveled_box((0.0, 0.02, 0.82), (0.74, 0.90, 0.56), mats["cloth_canvas"], "Root", bevel=0.04, taper_top=0.82),
    ]
    for wx in (-0.42, 0.42):
        for wy in (-0.30, 0.30):
            wag.append(make_lathe([(0.18, -0.04), (0.18, 0.04)], 10, mats["wood_dark"], "Root", offset=(wx, wy, 0.18), rot_deg=(0, 90, 0)))
    assemble_static_parts(wag, "prop_merchant_wagon")

    # 6. Timber Watchtower Base
    wt: List[RigPart] = [
        make_beveled_box((-0.34, -0.34, 0.82), (0.12, 0.12, 1.64), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.34, -0.34, 0.82), (0.12, 0.12, 1.64), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((-0.34, 0.34, 0.82), (0.12, 0.12, 1.64), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.34, 0.34, 0.82), (0.12, 0.12, 1.64), mats["wood_dark"], "Root", bevel=0.008),
        make_beveled_box((0.0, 0.0, 1.24), (0.84, 0.84, 0.08), mats["wood_mid"], "Root", bevel=0.008),
        make_beveled_box((0.0, -0.38, 1.48), (0.84, 0.08, 0.40), mats["wood_mid"], "Root", bevel=0.006),
        make_beveled_box((0.0, 0.38, 1.48), (0.84, 0.08, 0.40), mats["wood_mid"], "Root", bevel=0.006),
    ]
    assemble_static_parts(wt, "prop_wooden_watchtower")

    # 7. War Standard Banner
    wban: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.07), (0.40, 0.40, 0.14), mats["stone_dark"], "Root", bevel=0.01),
        make_lathe([(0.032, 0.12), (0.025, 2.02)], 8, mats["iron"], "Root"),
        make_beveled_box((0.0, 0.0, 1.72), (0.64, 0.04, 0.04), mats["brass"], "Root", bevel=0.004),
        make_beveled_box((0.0, -0.02, 1.24), (0.50, 0.025, 0.88), mats["cloth_red"], "Root", bevel=0.004, taper_bot=0.68),
        make_icosphere((0.0, 0.0, 2.06), (0.055, 0.055, 0.085), mats["brass"], "Root", subdivs=1),
    ]
    assemble_static_parts(wban, "prop_banner_war_standard")

    # 8. Command Pavilion Tent
    pav: List[RigPart] = [
        make_beveled_box((0.0, 0.0, 0.42), (0.86, 0.86, 0.78), mats["cloth_red"], "Root", bevel=0.02, taper_top=0.92),
        make_lathe([(0.64, 0.78), (0.04, 1.38)], 8, mats["cloth_canvas"], "Root"),
        make_lathe([(0.025, 0.0), (0.025, 1.48)], 6, mats["brass"], "Root"),
    ]
    assemble_static_parts(pav, "prop_camp_tent_pavilion")

    # 9. Iron Gibbet Cage
    gib: List[RigPart] = [
        make_lathe([(0.05, 0.0), (0.045, 1.84)], 8, mats["iron"], "Root", offset=(-0.28, 0.0, 0.0)),
        make_beveled_box((-0.02, 0.0, 1.78), (0.64, 0.07, 0.07), mats["iron"], "Root", bevel=0.006),
        make_lathe([(0.20, 0.62), (0.24, 0.96), (0.18, 1.30)], 8, mats["iron"], "Root", offset=(0.20, 0.0, 0.0)),
        make_icosphere((0.20, 0.0, 0.84), (0.09, 0.09, 0.10), mats["bone"], "Root", subdivs=1),
    ]
    assemble_static_parts(gib, "prop_gibbet_cage")

    # 10. Sculpted Interactables hosted in tactical pack
    chand: List[RigPart] = [
        make_lathe([(0.50, 0.0), (0.54, 0.06), (0.48, 0.06), (0.44, 0.0)], 14, mats["brass"], "Root"),
        make_beveled_box((0.0, 0.0, 0.04), (1.02, 0.06, 0.05), mats["iron"], "Root", bevel=0.005),
        make_beveled_box((0.0, 0.0, 0.04), (0.06, 1.02, 0.05), mats["iron"], "Root", bevel=0.005),
    ]
    for a_i in range(6):
        ang = (a_i / 6.0) * math.tau
        cx, cy = math.cos(ang) * 0.48, math.sin(ang) * 0.48
        chand.append(make_lathe([(0.03, 0.06), (0.025, 0.18)], 6, mats["wax_cream"], "Root", offset=(cx, cy, 0.0)))
        chand.append(make_icosphere((cx, cy, 0.21), (0.035, 0.035, 0.05), mats["lava_glow"], "Root", subdivs=1))
    assemble_static_parts(chand, "it_hanging_chandelier")

    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.06), (0.64, 0.64, 0.12), mats["stone_dark"], "Root", bevel=0.012),
            make_lathe([(0.13, 0.12), (0.10, 0.68)], 8, mats["wood_dark"], "Root"),
            make_beveled_box((0.0, 0.0, 0.74), (0.12, 0.86, 0.10), mats["wood_mid"], "Root", bevel=0.008),
            make_beveled_box((-0.26, -0.26, 0.76), (0.52, 0.08, 0.08), mats["steel"], "Root", bevel=0.006, rot_deg=(0, 0, 18)),
            make_beveled_box((0.26, -0.26, 0.76), (0.52, 0.08, 0.08), mats["steel"], "Root", bevel=0.006, rot_deg=(0, 0, -18)),
            make_lathe([(0.02, -0.44), (0.02, 0.36)], 6, mats["brass"], "Root", offset=(0.0, 0.0, 0.82), rot_deg=(90, 0, 0)),
        ],
        "it_siege_ballista",
    )

    bear_t: List[RigPart] = [
        make_lathe([(0.26, 0.0), (0.28, 0.045)], 12, mats["iron"], "Root"),
        make_beveled_box((-0.14, 0.0, 0.08), (0.06, 0.34, 0.09), mats["steel"], "Root", bevel=0.005),
        make_beveled_box((0.14, 0.0, 0.08), (0.06, 0.34, 0.09), mats["steel"], "Root", bevel=0.005),
        make_icosphere((0.0, 0.0, 0.05), (0.07, 0.07, 0.025), mats["brass"], "Root", subdivs=1),
    ]
    assemble_static_parts(bear_t, "it_bear_trap")

    trip: List[RigPart] = [
        make_lathe([(0.028, 0.0), (0.02, 0.32)], 6, mats["wood_dark"], "Root", offset=(-0.38, 0.0, 0.0)),
        make_lathe([(0.028, 0.0), (0.02, 0.32)], 6, mats["wood_dark"], "Root", offset=(0.38, 0.0, 0.0)),
        make_beveled_box((0.0, 0.0, 0.16), (0.76, 0.015, 0.015), mats["steel"], "Root", bevel=0.002),
    ]
    assemble_static_parts(trip, "it_tripwire")

    mine: List[RigPart] = [
        make_lathe([(0.26, 0.0), (0.22, 0.06), (0.14, 0.08)], 12, mats["dark_steel" if "dark_steel" in mats else "obsidian"], "Root"),
        make_lathe([(0.16, 0.07), (0.10, 0.10)], 8, mats["tech_cyan"], "Root"),
        make_icosphere((0.0, 0.0, 0.12), (0.06, 0.06, 0.04), mats["crystal_arc"], "Root", subdivs=1),
    ]
    assemble_static_parts(mine, "it_arcane_mine")


# ---------------------------------------------------------------------------
# Pack 9: Urban, Modern & Cyberpunk Props
# ---------------------------------------------------------------------------

def _build_urban_cyber_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Classic Street Light
    assemble_static_parts(
        [
            make_lathe([(0.12, 0.0), (0.08, 0.24), (0.045, 2.05)], 8, mats["iron"], "Root"),
            make_beveled_box((0.18, 0.0, 2.02), (0.40, 0.05, 0.05), mats["iron"], "Root", bevel=0.005),
            make_icosphere((0.36, 0.0, 1.94), (0.09, 0.09, 0.10), mats["rune_glow"], "Root", subdivs=1),
        ],
        "prop_street_light",
    )
    # 2. Cyber Street Light
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.12), (0.24, 0.24, 0.24), mats["tech_hull"], "Root", bevel=0.012),
            make_beveled_box((0.0, 0.0, 1.10), (0.10, 0.12, 2.00), mats["tech_hull"], "Root", bevel=0.008),
            make_beveled_box((0.24, 0.0, 2.08), (0.56, 0.14, 0.06), mats["tech_hull"], "Root", bevel=0.008, rot_deg=(0, -8, 0)),
            make_beveled_box((0.32, 0.0, 2.04), (0.36, 0.09, 0.03), mats["tech_cyan"], "Root", bevel=0.003),
        ],
        "prop_cyber_street_light",
    )
    # 3. City Car
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.30), (0.78, 0.96, 0.32), mats["cloth_blue"], "Root", bevel=0.025),
            make_beveled_box((0.0, 0.06, 0.56), (0.64, 0.52, 0.26), mats["tech_hull"], "Root", bevel=0.02, taper_top=0.82),
            make_beveled_box((-0.24, -0.49, 0.30), (0.14, 0.04, 0.08), mats["rune_glow"], "Root", bevel=0.005),
            make_beveled_box((0.24, -0.49, 0.30), (0.14, 0.04, 0.08), mats["rune_glow"], "Root", bevel=0.005),
        ],
        "prop_city_car",
    )
    # 4. Hover Car
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.42), (0.82, 0.98, 0.24), mats["tech_hull"], "Root", bevel=0.03, taper_top=0.86),
            make_beveled_box((0.0, 0.04, 0.60), (0.58, 0.48, 0.18), mats["obsidian"], "Root", bevel=0.02, taper_top=0.72),
            make_lathe([(0.16, 0.28), (0.14, 0.34)], 10, mats["tech_cyan"], "Root", offset=(-0.34, -0.28, 0.0)),
            make_lathe([(0.16, 0.28), (0.14, 0.34)], 10, mats["tech_cyan"], "Root", offset=(0.34, -0.28, 0.0)),
            make_lathe([(0.16, 0.28), (0.14, 0.34)], 10, mats["tech_cyan"], "Root", offset=(-0.34, 0.28, 0.0)),
            make_lathe([(0.16, 0.28), (0.14, 0.34)], 10, mats["tech_cyan"], "Root", offset=(0.34, 0.28, 0.0)),
        ],
        "prop_hover_car",
    )
    # 5. Market Stall
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.38), (0.88, 0.62, 0.72), mats["wood_mid"], "Root", bevel=0.01),
            make_beveled_box((-0.38, -0.26, 0.90), (0.07, 0.07, 1.06), mats["wood_dark"], "Root", bevel=0.006),
            make_beveled_box((0.38, -0.26, 0.90), (0.07, 0.07, 1.06), mats["wood_dark"], "Root", bevel=0.006),
            make_beveled_box((0.0, 0.0, 1.38), (0.94, 0.74, 0.12), mats["cloth_red"], "Root", bevel=0.015, rot_deg=(12, 0, 0)),
        ],
        "prop_market_stall",
    )
    # 6. Cyber Kiosk
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.78), (0.76, 0.62, 1.54), mats["tech_hull"], "Root", bevel=0.018),
            make_beveled_box((0.0, -0.32, 0.94), (0.58, 0.04, 0.56), mats["tech_cyan"], "Root", bevel=0.005),
            make_beveled_box((0.0, -0.02, 1.62), (0.82, 0.26, 0.16), mats["crystal_arc"], "Root", bevel=0.01),
        ],
        "prop_cyber_kiosk",
    )
    # 7. Concrete Barrier
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.34), (0.88, 0.42, 0.66), mats["stone_mid"], "Root", bevel=0.02, taper_top=0.52),
            make_beveled_box((0.0, 0.0, 0.08), (0.92, 0.48, 0.16), mats["stone_dark"], "Root", bevel=0.01),
        ],
        "prop_concrete_barrier",
    )
    # 8. Energy Barrier
    assemble_static_parts(
        [
            make_beveled_box((-0.38, 0.0, 0.42), (0.14, 0.24, 0.84), mats["tech_hull"], "Root", bevel=0.01),
            make_beveled_box((0.38, 0.0, 0.42), (0.14, 0.24, 0.84), mats["tech_hull"], "Root", bevel=0.01),
            make_beveled_box((0.0, 0.0, 0.44), (0.66, 0.05, 0.68), mats["tech_cyan"], "Root", bevel=0.005),
        ],
        "prop_energy_barrier",
    )
    # 9. Brass Steampunk Gas Lamp
    assemble_static_parts(
        [
            make_lathe([(0.14, 0.0), (0.09, 0.28), (0.045, 1.68), (0.12, 1.78)], 10, mats["iron"], "Root"),
            make_icosphere((0.0, 0.0, 1.90), (0.10, 0.10, 0.13), mats["rune_glow"], "Root", subdivs=1),
            make_lathe([(0.13, 1.98), (0.02, 2.16)], 8, mats["brass"], "Root"),
        ],
        "prop_gas_lamp",
    )


# ---------------------------------------------------------------------------
# Pack 10: Gothic, Sanguine & Castle Landmarks
# ---------------------------------------------------------------------------

def _build_gothic_castle_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Carved Vampire Coffin
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.22), (0.58, 0.92, 0.40), mats["wood_dark"], "Root", bevel=0.02, taper_top=1.08),
            make_beveled_box((0.0, 0.0, 0.46), (0.62, 0.96, 0.10), mats["wood_mid"], "Root", bevel=0.015),
            make_beveled_box((0.0, 0.0, 0.52), (0.28, 0.06, 0.04), mats["brass"], "Root", bevel=0.004),
            make_beveled_box((0.0, -0.06, 0.52), (0.06, 0.44, 0.04), mats["brass"], "Root", bevel=0.004),
        ],
        "prop_coffin_gothic",
    )
    # 2. Crimson Blood Fountain
    assemble_static_parts(
        [
            make_lathe([(0.44, 0.0), (0.46, 0.26), (0.38, 0.30)], 14, mats["stone_dark"], "Root"),
            make_lathe([(0.16, 0.26), (0.12, 0.78), (0.30, 0.88), (0.08, 1.18)], 12, mats["stone_mid"], "Root"),
            make_lathe([(0.40, 0.24), (0.40, 0.27)], 12, mats["lava_glow"], "Root"),
            make_icosphere((0.0, 0.0, 1.24), (0.09, 0.09, 0.12), mats["lava_glow"], "Root", subdivs=1),
        ],
        "prop_blood_fountain",
    )
    # 3. Iron Maiden
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.10), (0.60, 0.50, 0.20), mats["stone_dark"], "Root", bevel=0.012),
            make_lathe([(0.24, 0.20), (0.28, 0.82), (0.20, 1.38), (0.15, 1.56), (0.0, 1.66)], 10, mats["iron"], "Root"),
            make_beveled_box((0.0, -0.22, 1.46), (0.22, 0.08, 0.22), mats["steel"], "Root", bevel=0.012),
        ],
        "prop_iron_maiden",
    )
    # 4. Suspended Soul Cage
    assemble_static_parts(
        [
            make_lathe([(0.32, 0.0), (0.10, 0.22), (0.05, 1.72)], 8, mats["iron"], "Root", offset=(-0.22, 0.0, 0.0)),
            make_beveled_box((-0.02, 0.0, 1.68), (0.46, 0.06, 0.06), mats["iron"], "Root", bevel=0.005),
            make_lathe([(0.20, 0.78), (0.24, 1.08), (0.18, 1.36)], 8, mats["iron"], "Root", offset=(0.18, 0.0, 0.0)),
            make_icosphere((0.18, 0.0, 1.06), (0.09, 0.09, 0.11), mats["tech_cyan"], "Root", subdivs=1),
        ],
        "prop_soul_cage",
    )
    # 5. Sacred Holy Font
    assemble_static_parts(
        [
            make_lathe([(0.28, 0.0), (0.14, 0.24), (0.14, 0.72), (0.38, 0.92), (0.40, 1.02)], 12, mats["stone_warm"], "Root"),
            make_lathe([(0.32, 0.96), (0.32, 0.99)], 12, mats["water_clear"], "Root"),
            make_icosphere((0.0, 0.0, 1.08), (0.08, 0.08, 0.06), mats["rune_glow"], "Root", subdivs=1),
        ],
        "prop_holy_font",
    )
    # 6. Ornate Brass Incense Burner
    assemble_static_parts(
        [
            make_lathe([(0.24, 0.0), (0.10, 0.28), (0.08, 0.88), (0.24, 1.04), (0.06, 1.32)], 10, mats["brass"], "Root"),
            make_icosphere((0.0, 0.0, 1.06), (0.12, 0.12, 0.09), mats["lava_glow"], "Root", subdivs=1),
        ],
        "prop_incense_burner",
    )
    # 7. Celestial Orrery
    assemble_static_parts(
        [
            make_lathe([(0.32, 0.0), (0.12, 0.56)], 10, mats["stone_dark"], "Root"),
            make_lathe([(0.36, 0.98), (0.36, 1.04)], 14, mats["brass"], "Root"),
            make_lathe([(0.24, 0.98), (0.24, 1.04)], 12, mats["brass"], "Root", offset=(0.0, 0.0, 0.0), rot_deg=(34, 24, 0)),
            make_icosphere((0.0, 0.0, 1.01), (0.11, 0.11, 0.11), mats["rune_glow"], "Root", subdivs=2),
            make_icosphere((0.26, 0.16, 1.01), (0.045, 0.045, 0.045), mats["crystal_arc"], "Root", subdivs=1),
        ],
        "prop_celestial_orrery",
    )
    # 8. Winged Reliquary Pedestal
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.42), (0.48, 0.42, 0.84), mats["stone_warm"], "Root", bevel=0.015, taper_top=0.82),
            make_beveled_box((-0.26, 0.06, 1.06), (0.28, 0.06, 0.46), mats["brass"], "Root", bevel=0.008, rot_deg=(0, -24, 0)),
            make_beveled_box((0.26, 0.06, 1.06), (0.28, 0.06, 0.46), mats["brass"], "Root", bevel=0.008, rot_deg=(0, 24, 0)),
            make_icosphere((0.0, -0.02, 1.12), (0.09, 0.09, 0.14), mats["rune_glow"], "Root", subdivs=1),
        ],
        "prop_wing_reliquary",
    )


# ---------------------------------------------------------------------------
# Pack 11: Wilderness, Prairie, Desert & Tribal Extras
# ---------------------------------------------------------------------------

def _build_wilderness_extra_pack(mats: Dict[str, bpy.types.Material]) -> None:
    # 1. Timber & Canvas Windmill
    assemble_static_parts(
        [
            make_lathe([(0.42, 0.0), (0.34, 1.18), (0.26, 1.56), (0.02, 1.98)], 8, mats["wood_mid"], "Root"),
            make_beveled_box((0.0, -0.34, 1.38), (0.08, 0.08, 1.44), mats["wood_dark"], "Root", bevel=0.005, rot_deg=(0, 25, 0)),
            make_beveled_box((0.0, -0.34, 1.38), (1.44, 0.08, 0.08), mats["wood_dark"], "Root", bevel=0.005, rot_deg=(0, 25, 0)),
            make_beveled_box((0.0, -0.36, 1.76), (0.18, 0.02, 0.56), mats["cloth_canvas"], "Root", bevel=0.004, rot_deg=(0, 25, 0)),
            make_beveled_box((0.38, -0.36, 1.38), (0.56, 0.02, 0.18), mats["cloth_canvas"], "Root", bevel=0.004, rot_deg=(0, 25, 0)),
        ],
        "prop_windmill",
    )
    # 2. Prairie Scarecrow
    assemble_static_parts(
        [
            make_lathe([(0.045, 0.0), (0.04, 1.44)], 7, mats["wood_dark"], "Root"),
            make_beveled_box((0.0, 0.0, 1.08), (0.84, 0.07, 0.07), mats["wood_mid"], "Root", bevel=0.005),
            make_beveled_box((0.0, 0.0, 0.94), (0.32, 0.22, 0.48), mats["cloth_canvas"], "Root", bevel=0.015),
            make_icosphere((0.0, 0.0, 1.32), (0.13, 0.13, 0.14), mats["lava_glow"], "Root", subdivs=1),
            make_lathe([(0.24, 1.40), (0.06, 1.68)], 8, mats["straw"], "Root"),
        ],
        "prop_scarecrow",
    )
    # 3. Split-Rail Fence
    assemble_static_parts(
        [
            make_lathe([(0.06, 0.0), (0.055, 0.88)], 6, mats["wood_dark"], "Root", offset=(-0.36, 0.0, 0.0)),
            make_lathe([(0.06, 0.0), (0.055, 0.88)], 6, mats["wood_dark"], "Root", offset=(0.36, 0.0, 0.0)),
            make_beveled_box((0.0, 0.0, 0.34), (0.94, 0.08, 0.08), mats["wood_mid"], "Root", bevel=0.005),
            make_beveled_box((0.0, 0.0, 0.68), (0.94, 0.08, 0.08), mats["wood_mid"], "Root", bevel=0.005),
        ],
        "prop_split_rail_fence",
    )
    # 4. Carved Totem Pole
    assemble_static_parts(
        [
            make_lathe([(0.20, 0.0), (0.18, 0.95), (0.16, 1.88)], 10, mats["wood_mid"], "Root"),
            make_beveled_box((0.0, 0.0, 1.34), (0.74, 0.10, 0.24), mats["cloth_red"], "Root", bevel=0.012, rot_deg=(0, 8, 0)),
            make_icosphere((-0.07, -0.17, 1.56), (0.03, 0.02, 0.03), mats["rune_glow"], "Root", subdivs=1),
            make_icosphere((0.07, -0.17, 1.56), (0.03, 0.02, 0.03), mats["rune_glow"], "Root", subdivs=1),
        ],
        "prop_totem_pole",
    )
    # 5. Ancient Mossy Menhir
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.86), (0.56, 0.38, 1.72), mats["stone_dark"], "Root", bevel=0.04, taper_top=0.68),
            make_beveled_box((0.0, -0.17, 0.92), (0.24, 0.04, 0.68), mats["tech_cyan"], "Root", bevel=0.004),
            make_faceted_rock((0.18, 0.14, 0.08), (0.22, 0.18, 0.10), mats["moss"], "Root", subdivs=1, noise_seed=41),
        ],
        "prop_ancient_menhir",
    )
    # 6. Bubbling Witch Cauldron
    assemble_static_parts(
        [
            make_lathe([(0.24, 0.08), (0.34, 0.36), (0.30, 0.64), (0.24, 0.68)], 14, mats["iron"], "Root"),
            make_lathe([(0.23, 0.62), (0.23, 0.66)], 12, mats["glass_emerald"], "Root"),
            make_icosphere((0.0, 0.0, 0.06), (0.22, 0.22, 0.06), mats["wood_charred"], "Root", subdivs=1),
            make_icosphere((0.0, 0.0, 0.09), (0.14, 0.14, 0.05), mats["lava_glow"], "Root", subdivs=1),
        ],
        "prop_witch_cauldron",
    )
    # 7. Striped Desert Canopy Tent
    assemble_static_parts(
        [
            make_beveled_box((0.0, 0.0, 0.44), (0.84, 0.84, 0.84), mats["cloth_canvas"], "Root", bevel=0.02, taper_top=0.76),
            make_lathe([(0.58, 0.84), (0.04, 1.24)], 8, mats["cloth_red"], "Root"),
        ],
        "prop_desert_tent",
    )
    # 8. Coastal Tiki Torch
    assemble_static_parts(
        [
            make_lathe([(0.045, 0.0), (0.04, 1.38), (0.11, 1.54), (0.09, 1.62)], 8, mats["wood_mid"], "Root"),
            make_icosphere((0.0, 0.0, 1.72), (0.075, 0.075, 0.12), mats["lava_glow"], "Root", subdivs=1),
        ],
        "prop_tiki_torch",
    )


PACK_BUILDERS: Dict[str, Callable[[Dict[str, bpy.types.Material]], None]] = {
    "biome_wilderness": _build_wilderness_pack,
    "biome_dungeon": _build_dungeon_pack,
    "biome_tavern": _build_tavern_pack,
    "biome_interior": _build_interior_pack,
    "biome_nautical": _build_nautical_pack,
    "biome_arcane_scifi": _build_arcane_scifi_pack,
    "interactables_kit": _build_interactables_pack,
    "biome_tactical": _build_tactical_pack,
    "biome_urban_cyber": _build_urban_cyber_pack,
    "biome_gothic_castle": _build_gothic_castle_pack,
    "biome_wilderness_extra": _build_wilderness_extra_pack,
}


def build_all_prop_assets(out_root: str) -> Dict[str, Tuple[str, int]]:
    """Build all compressed biome prop & interactable .glb packs into `out_root/props`."""
    props_dir = os.path.join(out_root, "props")
    os.makedirs(props_dir, exist_ok=True)
    results: Dict[str, Tuple[str, int]] = {}

    for pack_name, builder_fn in PACK_BUILDERS.items():
        reset_scene()
        bank = MaterialBank()
        mats = _create_prop_materials(bank)
        builder_fn(mats)
        full_path = os.path.join(props_dir, f"{pack_name}.glb")
        byte_size = export_glb(full_path, include_animations=False)
        results[pack_name] = (f"/assets/props/{pack_name}.glb", byte_size)

    return results
