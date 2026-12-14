r"""
Infinity World — Headless Blender 5.2 Scene Compiler
Bakes a SceneBlueprint JSON into a high-performance static environment GLB.

Usage:
  "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --factory-startup -P blender_pipeline/scene_compiler.py -- <blueprint.json> <out.glb>
Or directly:
  python blender_pipeline/scene_compiler.py <blueprint.json> <out.glb>
"""

import os
import sys
import json
import math
import time
from typing import Any, Dict, Optional, Tuple

# Auto-reexec under Blender if run with regular python
try:
    import bpy  # type: ignore
    import bmesh  # type: ignore
    from mathutils import Matrix, Vector  # type: ignore
except ImportError:
    import subprocess
    blender_candidates = [
        os.environ.get("BLENDER_PATH", ""),
        r"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe",
        r"C:\Program Files\Blender Foundation\Blender 4.3\blender.exe",
        r"C:\Program Files\Blender Foundation\Blender 4.2\blender.exe",
        "blender",
    ]
    blender_exe = next((p for p in blender_candidates if p and (os.path.exists(p) or p == "blender")), None)
    if not blender_exe:
        print("[Error] Blender executable not found. Set BLENDER_PATH environment variable.")
        sys.exit(1)
    args = [blender_exe, "-b", "--factory-startup", "-P", os.path.abspath(__file__), "--"] + sys.argv[1:]
    res = subprocess.run(args)
    sys.exit(res.returncode)


def hex_to_rgb(hex_str: str, default: Tuple[float, float, float] = (0.5, 0.5, 0.5)) -> Tuple[float, ...]:
    if not hex_str:
        return default
    s = hex_str.lstrip('#')
    if len(s) == 3:
        s = ''.join(c * 2 for c in s)
    if len(s) != 6:
        return default
    try:
        return tuple(int(s[i:i+2], 16) / 255.0 for i in (0, 2, 4))
    except ValueError:
        return default


class MaterialCache:
    def __init__(self) -> None:
        self.cache: Dict[str, Any] = {}

    def get(
        self,
        name: str,
        rgb: Tuple[float, ...] = (0.5, 0.5, 0.5),
        metallic: float = 0.05,
        roughness: float = 0.6,
        emit_rgb: Optional[Tuple[float, float, float]] = None,
        emit_strength: float = 0.0,
    ) -> Any:
        if name in self.cache:
            return self.cache[name]
        mat = bpy.data.materials.new(name=name)
        if hasattr(mat, "use_nodes"):
            mat.use_nodes = True
        nodes = mat.node_tree.nodes
        bsdf = nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
            bsdf.inputs["Metallic"].default_value = metallic
            bsdf.inputs["Roughness"].default_value = roughness
            if emit_rgb and emit_strength > 0 and "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (emit_rgb[0], emit_rgb[1], emit_rgb[2], 1.0)
                bsdf.inputs["Emission Strength"].default_value = emit_strength
        self.cache[name] = mat
        return mat


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_mesh_object(name: str, bm: Any, mat: Any = None) -> Any:
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def compile_scene(blueprint_path: str, out_glb_path: str):
    t0 = time.time()
    with open(blueprint_path, 'r', encoding='utf-8') as f:
        bp = json.load(f)

    clear_scene()
    mats = MaterialCache()

    width = bp.get("width", 16)
    depth = bp.get("depth", 20)
    theme = bp.get("theme", "crypt")
    floor_hex = bp.get("floorColor", "#4b4b55")
    base_floor_rgb = hex_to_rgb(floor_hex, (0.35, 0.35, 0.38))

    # Register thematic palette into MaterialCache (looked up via mats.cache.get below)
    mats.get("MatFloor", base_floor_rgb, roughness=0.75)
    mats.get("MatDioramaSkirt", (0.12, 0.12, 0.14), roughness=0.5)
    mats.get("MatStone", (0.42, 0.42, 0.46), roughness=0.7)
    mats.get("MatStoneDark", (0.24, 0.24, 0.27), roughness=0.8)
    mats.get("MatWood", (0.38, 0.24, 0.14), roughness=0.6)
    mats.get("MatWoodDark", (0.22, 0.14, 0.08), roughness=0.65)
    mats.get("MatMetal", (0.55, 0.58, 0.62), metallic=0.75, roughness=0.35)
    mats.get("MatGold", (0.85, 0.68, 0.22), metallic=0.8, roughness=0.3)
    mats.get("MatFoliage", (0.18, 0.42, 0.16) if theme != 'swamp' else (0.25, 0.32, 0.18), roughness=0.85)
    mats.get("MatWater", (0.15, 0.45, 0.65), roughness=0.15)
    mats.get("MatPit", (0.02, 0.02, 0.03), roughness=0.95)
    mats.get("MatFlame", (1.0, 0.6, 0.2), emit_rgb=(1.0, 0.55, 0.15), emit_strength=3.0)
    mats.get("MatMagic", (0.6, 0.4, 1.0), emit_rgb=(0.6, 0.35, 1.0), emit_strength=2.5)

    # Buckets for batching meshes by material to minimize draw calls
    mesh_buckets = {}
    def get_bm(mat_name: str):
        if mat_name not in mesh_buckets:
            mesh_buckets[mat_name] = bmesh.new()
        return mesh_buckets[mat_name]

    # 1. Sculpted 2.5D Terrain, -1 Sunken Basins & -2 Void Cutouts
    heights = bp.get("heights")
    has_heights = isinstance(heights, list) and len(heights) == width * depth
    has_cutout = has_heights and any(int(h) == -2 or int(h) == -1 for h in heights)
    cliff_bottom_z = -3.2 if has_cutout else -0.6

    def greedy_merge_tier(target_tier: int):
        used = [[False] * width for _ in range(depth)]
        rects = []
        for gz in range(depth):
            for gx in range(width):
                t = int(heights[gz * width + gx]) if has_heights else 0
                if used[gz][gx] or t != target_tier:
                    continue
                rw = 1
                while gx + rw < width and not used[gz][gx + rw] and int(heights[gz * width + gx + rw]) == target_tier:
                    rw += 1
                rd = 1
                while gz + rd < depth:
                    if all(not used[gz + rd][gx + dx] and int(heights[(gz + rd) * width + gx + dx]) == target_tier for dx in range(rw)):
                        rd += 1
                    else:
                        break
                for dz in range(rd):
                    for dx in range(rw):
                        used[gz + dz][gx + dx] = True
                rects.append((gx, gz, rw, rd))
        return rects

    cx = width / 2.0
    cy = -depth / 2.0

    if not has_heights:
        bm_floor = get_bm("MatFloor")
        bmesh.ops.create_cube(
            bm_floor,
            size=1.0,
            matrix=Matrix.Translation((cx, cy, -0.05)) @
                   Matrix.Diagonal((width, depth, 0.1, 1.0))
        )
    else:
        tiers = sorted({int(h) for h in heights if int(h) != -2})
        for tier in tiers:
            rects = greedy_merge_tier(tier)
            if not rects:
                continue
            top_z = tier * 0.45
            slab_bottom = (top_z - 0.35) if tier == -1 else cliff_bottom_z
            slab_h = max(0.08, top_z - slab_bottom)
            slab_cz = slab_bottom + slab_h / 2.0
            target_bm = get_bm("MatStoneDark" if tier < 0 else ("MatFloor" if tier == 0 else "MatStone"))
            for rx, rz, rw, rd in rects:
                rbx = rx + rw / 2.0
                rby = -(rz + rd / 2.0)
                bmesh.ops.create_cube(
                    target_bm,
                    size=1.0,
                    matrix=Matrix.Translation((rbx, rby, slab_cz)) @
                           Matrix.Diagonal((rw, rd, slab_h, 1.0))
                )
                if tier > 0:
                    bm_trim = get_bm("MatStoneDark")
                    bmesh.ops.create_cube(
                        bm_trim,
                        size=1.0,
                        matrix=Matrix.Translation((rbx, rby, top_z + 0.015)) @
                               Matrix.Diagonal((rw + 0.02, rd + 0.02, 0.03, 1.0))
                    )

    if not has_cutout:
        bm_skirt = get_bm("MatDioramaSkirt")
        skirt_height = 0.5
        bmesh.ops.create_cube(
            bm_skirt,
            size=1.0,
            matrix=Matrix.Translation((cx, cy, -skirt_height / 2.0)) @
                   Matrix.Diagonal((width + 0.3, depth + 0.3, skirt_height, 1.0))
        )

    # 2. Obstacles (skip dynamic/mutable combat/puzzle hazards handled live in Three.js)
    DYNAMIC_PUZZLE_OBSTACLES = {
        "explosive_barrel",
        "frozen_pillar",
        "bramble_wall",
        "lightning_conduit",
        "spike_grate",
        "climbable_ladder",
    }
    obstacles = bp.get("obstacles", [])
    for obs in obstacles:
        otype = obs.get("type", "wall")
        if otype in DYNAMIC_PUZZLE_OBSTACLES:
            continue
        ox = obs.get("x", 0)
        oz = obs.get("z", 0)
        ow = max(1, obs.get("w", 1))
        od = max(1, obs.get("d", 1))
        oh = obs.get("h", 1.0)
        rot_deg = obs.get("rot", 0)

        # Coordinate mapping:
        # Cell (x, z) centre -> Blender X = x + ow/2, Y = -(z + od/2)
        bx = ox + ow / 2.0
        by = -(oz + od / 2.0)
        rot_rad = math.radians(rot_deg)
        rot_mat = Matrix.Rotation(rot_rad, 4, 'Z')

        if otype == "wall":
            bm = get_bm("MatStone")
            # Base wall block
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation((bx, by, oh / 2.0)) @
                       rot_mat @
                       Matrix.Diagonal((ow * 0.96, od * 0.96, oh, 1.0))
            )
            # Wall cap trim
            bm_trim = get_bm("MatStoneDark")
            bmesh.ops.create_cube(
                bm_trim,
                size=1.0,
                matrix=Matrix.Translation((bx, by, oh + 0.05)) @
                       rot_mat @
                       Matrix.Diagonal((ow * 1.02, od * 1.02, 0.1, 1.0))
            )

        elif otype == "archway" and obs.get("wallStyle"):
            # Seamless structure doorway matching adjacent wall height, depth & cap trim
            bm = get_bm("MatStone")
            bm_trim = get_bm("MatStoneDark")
            along_y = od > ow or abs(int(rot_deg) % 180) == 90
            span = max(ow, od)
            thick = min(ow, od) * 0.96
            jamb_w = 0.24 if span >= 1.6 else 0.14
            inner_span = max(0.6, span - jamb_w * 2.0)
            open_h = min(oh - 0.24, max(1.18, oh * 0.77))
            header_h = max(0.22, oh - open_h)
            side_off = span / 2.0 - jamb_w / 2.0

            def add_door_box(target_bm: Any, s_len: float, t_len: float, z_len: float, s_off: float, z_mid: float) -> None:
                sx_val = t_len if along_y else s_len
                sy_val = s_len if along_y else t_len
                dx_val = 0.0 if along_y else s_off
                dy_val = -s_off if along_y else 0.0
                bmesh.ops.create_cube(
                    target_bm,
                    size=1.0,
                    matrix=Matrix.Translation((bx + dx_val, by + dy_val, z_mid)) @
                           Matrix.Diagonal((sx_val, sy_val, z_len, 1.0))
                )

            add_door_box(bm, jamb_w, thick, oh, -side_off, oh / 2.0)
            add_door_box(bm, jamb_w, thick, oh, side_off, oh / 2.0)
            add_door_box(bm, inner_span, thick, header_h, 0.0, open_h + header_h / 2.0)
            add_door_box(bm_trim, max(0.2, span - 0.02), thick * 1.06, 0.1, 0.0, oh + 0.05)
            # Inner frame casing + threshold sill
            frame_t = 0.055
            frame_d = thick + 0.04
            add_door_box(bm_trim, frame_t, frame_d, open_h, -(inner_span / 2.0 - frame_t / 2.0), open_h / 2.0)
            add_door_box(bm_trim, frame_t, frame_d, open_h, +(inner_span / 2.0 - frame_t / 2.0), open_h / 2.0)
            add_door_box(bm_trim, inner_span, thick + 0.02, 0.035, 0.0, 0.0175)

        elif otype == "timber_post" or (otype == "pillar" and obs.get("wallStyle") == "timber"):
            post_h = min(oh, 1.55)
            bm_wood = get_bm("MatWoodDark")
            bm_iron = get_bm("MatMetal")
            bmesh.ops.create_cube(
                bm_wood,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.14)) @
                       Matrix.Diagonal((0.44, 0.44, 0.28, 1.0))
            )
            bmesh.ops.create_cube(
                bm_wood,
                size=1.0,
                matrix=Matrix.Translation((bx, by, post_h * 0.5)) @
                       Matrix.Diagonal((0.30, 0.30, post_h - 0.14, 1.0))
            )
            bmesh.ops.create_cube(
                bm_wood,
                size=1.0,
                matrix=Matrix.Translation((bx, by, post_h - 0.08)) @
                       Matrix.Diagonal((0.46, 0.46, 0.16, 1.0))
            )
            for ring_z in (0.32, post_h - 0.22):
                bmesh.ops.create_cube(
                    bm_iron,
                    size=1.0,
                    matrix=Matrix.Translation((bx, by, ring_z)) @
                           Matrix.Diagonal((0.34, 0.34, 0.05, 1.0))
                )

        elif otype == "pillar" and obs.get("wallStyle"):
            pier_h = min(oh, 1.55)
            bm = get_bm("MatStone")
            bm_trim = get_bm("MatStoneDark")
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.14)) @
                       Matrix.Diagonal((0.54, 0.54, 0.28, 1.0))
            )
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation((bx, by, pier_h * 0.5)) @
                       Matrix.Diagonal((0.42, 0.42, pier_h - 0.20, 1.0))
            )
            bmesh.ops.create_cube(
                bm_trim,
                size=1.0,
                matrix=Matrix.Translation((bx, by, pier_h - 0.10)) @
                       Matrix.Diagonal((0.50, 0.50, 0.12, 1.0))
            )
            bmesh.ops.create_cube(
                bm_trim,
                size=1.0,
                matrix=Matrix.Translation((bx, by, pier_h + 0.03)) @
                       Matrix.Diagonal((0.58, 0.58, 0.06, 1.0))
            )

        elif otype == "pillar":
            bm = get_bm("MatStone")
            # Plinth base
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.15)) @
                       Matrix.Diagonal((0.8, 0.8, 0.3, 1.0))
            )
            # Column shaft (octagonal)
            bmesh.ops.create_cone(
                bm,
                cap_ends=True,
                segments=8,
                radius1=0.32,
                radius2=0.32,
                depth=oh - 0.5,
                matrix=Matrix.Translation((bx, by, 0.3 + (oh - 0.5) / 2.0))
            )
            # Capital top
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation((bx, by, oh - 0.1)) @
                       Matrix.Diagonal((0.76, 0.76, 0.2, 1.0))
            )

        elif otype == "rock":
            bm = get_bm("MatStoneDark")
            bmesh.ops.create_icosphere(
                bm,
                subdivisions=1,
                radius=0.45 * oh,
                matrix=Matrix.Translation((bx, by, 0.35 * oh)) @
                       rot_mat @
                       Matrix.Diagonal((ow * 0.85, od * 0.75, 0.8, 1.0))
            )

        elif otype == "tree":
            # Trunk
            bm_trunk = get_bm("MatWoodDark")
            trunk_h = max(1.2, oh * 0.45)
            bmesh.ops.create_cone(
                bm_trunk,
                cap_ends=True,
                segments=7,
                radius1=0.25,
                radius2=0.15,
                depth=trunk_h,
                matrix=Matrix.Translation((bx, by, trunk_h / 2.0))
            )
            # Foliage tiers (cones)
            bm_leaf = get_bm("MatFoliage")
            for tier, (z_off, r, h_tier) in enumerate([
                (trunk_h * 0.7, 0.9, oh * 0.4),
                (trunk_h * 0.7 + oh * 0.25, 0.7, oh * 0.35),
                (trunk_h * 0.7 + oh * 0.5, 0.45, oh * 0.3),
            ]):
                bmesh.ops.create_cone(
                    bm_leaf,
                    cap_ends=True,
                    segments=7,
                    radius1=r,
                    radius2=0.05,
                    depth=h_tier,
                    matrix=Matrix.Translation((bx, by, z_off + h_tier / 2.0)) @
                           Matrix.Rotation(tier * 0.4, 4, 'Z')
                )

        elif otype == "table":
            bm_wood = get_bm("MatWood")
            # Table top
            bmesh.ops.create_cube(
                bm_wood,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.75)) @
                       rot_mat @
                       Matrix.Diagonal((ow * 0.85, od * 0.85, 0.1, 1.0))
            )
            # 4 legs
            leg_h = 0.7
            for lx, ly in [(-0.35 * ow, -0.35 * od), (0.35 * ow, -0.35 * od),
                           (-0.35 * ow, 0.35 * od), (0.35 * ow, 0.35 * od)]:
                leg_pos = rot_mat @ Vector((lx, ly, leg_h / 2.0))
                bmesh.ops.create_cube(
                    bm_wood,
                    size=1.0,
                    matrix=Matrix.Translation((bx + leg_pos.x, by + leg_pos.y, leg_pos.z)) @
                           Matrix.Diagonal((0.08, 0.08, leg_h, 1.0))
                )

        elif otype == "crate":
            bm_wood = get_bm("MatWood")
            bmesh.ops.create_cube(
                bm_wood,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.4)) @
                       rot_mat @
                       Matrix.Diagonal((0.78, 0.78, 0.78, 1.0))
            )
            bm_metal = get_bm("MatMetal")
            bmesh.ops.create_cube(
                bm_metal,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.4)) @
                       rot_mat @
                       Matrix.Diagonal((0.82, 0.82, 0.08, 1.0))
            )

        elif otype == "barrel":
            bm_wood = get_bm("MatWoodDark")
            bmesh.ops.create_cone(
                bm_wood,
                cap_ends=True,
                segments=10,
                radius1=0.38,
                radius2=0.32,
                depth=0.88,
                matrix=Matrix.Translation((bx, by, 0.44))
            )
            bm_metal = get_bm("MatMetal")
            for hoop_z in (0.22, 0.66):
                bmesh.ops.create_cone(
                    bm_metal,
                    cap_ends=True,
                    segments=10,
                    radius1=0.39,
                    radius2=0.35,
                    depth=0.06,
                    matrix=Matrix.Translation((bx, by, hoop_z))
                )

        elif otype == "statue":
            bm_stone = get_bm("MatStone")
            # Plinth
            bmesh.ops.create_cube(
                bm_stone,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.4)) @
                       Matrix.Diagonal((0.7, 0.7, 0.8, 1.0))
            )
            # Abstract hooded figure
            bmesh.ops.create_cone(
                bm_stone,
                cap_ends=True,
                segments=8,
                radius1=0.35,
                radius2=0.18,
                depth=1.1,
                matrix=Matrix.Translation((bx, by, 1.35))
            )
            bmesh.ops.create_icosphere(
                bm_stone,
                subdivisions=1,
                radius=0.22,
                matrix=Matrix.Translation((bx, by, 2.0))
            )

        elif otype == "bookshelf":
            bm_wood = get_bm("MatWoodDark")
            bmesh.ops.create_cube(
                bm_wood,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 1.0)) @
                       rot_mat @
                       Matrix.Diagonal((0.9, 0.4, 2.0, 1.0))
            )

        elif otype == "water":
            bm_water = get_bm("MatWater")
            bmesh.ops.create_cube(
                bm_water,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.02)) @
                       Matrix.Diagonal((ow * 0.98, od * 0.98, 0.04, 1.0))
            )

        elif otype == "pit":
            bm_pit = get_bm("MatPit")
            bmesh.ops.create_cube(
                bm_pit,
                size=1.0,
                matrix=Matrix.Translation((bx, by, -0.4)) @
                       Matrix.Diagonal((ow * 0.98, od * 0.98, 0.8, 1.0))
            )

        elif otype == "rubble":
            bm_stone = get_bm("MatStoneDark")
            for rx_off, ry_off, s in [(-0.2, -0.15, 0.18), (0.15, 0.1, 0.22), (0.0, -0.2, 0.14)]:
                bmesh.ops.create_icosphere(
                    bm_stone,
                    subdivisions=1,
                    radius=s,
                    matrix=Matrix.Translation((bx + rx_off, by + ry_off, s * 0.6))
                )

        elif otype == "bush":
            bm_fol = get_bm("MatFoliage")
            bmesh.ops.create_icosphere(
                bm_fol,
                subdivisions=1,
                radius=0.42,
                matrix=Matrix.Translation((bx, by, 0.32)) @
                       Matrix.Diagonal((1.1, 0.9, 0.75, 1.0))
            )

        elif otype in ("skyscraper", "arcology_spire"):
            bm_metal = get_bm("MatMetal")
            bm_magic = get_bm("MatMagic")
            h = 4.6 if otype == "skyscraper" else 5.2
            bmesh.ops.create_cube(
                bm_metal,
                size=1.0,
                matrix=Matrix.Translation((bx, by, h * 0.5)) @
                       Matrix.Diagonal((0.92 * ow, 0.92 * od, h, 1.0))
            )
            bmesh.ops.create_cube(
                bm_magic,
                size=1.0,
                matrix=Matrix.Translation((bx, by, h + 0.3)) @
                       Matrix.Diagonal((0.45 * ow, 0.45 * od, 0.6, 1.0))
            )

        elif otype in ("city_car", "hover_car"):
            bm_metal = get_bm("MatMetal")
            bm_magic = get_bm("MatMagic")
            z_base = 0.28 if otype == "city_car" else 0.42
            bmesh.ops.create_cube(
                bm_metal,
                size=1.0,
                matrix=Matrix.Translation((bx, by, z_base)) @
                       Matrix.Diagonal((0.88 * ow, 0.54 * od, 0.32, 1.0))
            )
            bmesh.ops.create_cube(
                bm_magic,
                size=1.0,
                matrix=Matrix.Translation((bx, by, z_base + 0.24)) @
                       Matrix.Diagonal((0.52 * ow, 0.46 * od, 0.22, 1.0))
            )

        elif otype in ("street_light", "traffic_light", "cyber_street_light"):
            bm_metal = get_bm("MatMetal")
            bm_magic = get_bm("MatMagic")
            bmesh.ops.create_cone(
                bm_metal,
                cap_ends=True,
                segments=10,
                radius1=0.08,
                radius2=0.05,
                depth=2.4,
                matrix=Matrix.Translation((bx, by, 1.2))
            )
            bmesh.ops.create_icosphere(
                bm_magic,
                subdivisions=1,
                radius=0.16,
                matrix=Matrix.Translation((bx + 0.22, by, 2.38))
            )

        elif otype in ("bus_stop", "holo_billboard", "neon_kiosk", "cyber_kiosk"):
            bm_metal = get_bm("MatMetal")
            bm_magic = get_bm("MatMagic")
            bmesh.ops.create_cube(
                bm_metal,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 0.9)) @
                       Matrix.Diagonal((0.76 * ow, 0.36 * od, 1.8, 1.0))
            )
            bmesh.ops.create_cube(
                bm_magic,
                size=1.0,
                matrix=Matrix.Translation((bx, by, 1.1)) @
                       Matrix.Diagonal((0.68 * ow, 0.40 * od, 0.9, 1.0))
            )

        elif otype in ("dumpster", "concrete_barrier", "energy_barrier", "fire_hydrant", "drone_pad", "plasma_generator", "steam_boiler", "clockwork_gear", "steam_pipe", "gas_lamp", "aether_coil", "airship_dock", "coal_cart", "clockwork_kiosk"):
            bm_mat = get_bm("MatMagic" if otype in ("energy_barrier", "plasma_generator", "aether_coil") else "MatMetal")
            h = 0.22 if otype == "drone_pad" else (2.4 if otype in ("steam_boiler", "aether_coil", "airship_dock", "gas_lamp") else (1.55 if otype == "plasma_generator" else 0.95))
            bmesh.ops.create_cube(
                bm_mat,
                size=1.0,
                matrix=Matrix.Translation((bx, by, h * 0.5)) @
                       Matrix.Diagonal((0.8 * ow, 0.65 * od, h, 1.0))
            )

        elif otype in ("bar_counter", "planning_map_table", "study_desk", "pew_bench", "bed"):
            bm_wood = get_bm("MatWoodDark" if otype in ("bar_counter", "study_desk") else "MatWood")
            h = 1.0 if otype == "bar_counter" else (0.76 if otype in ("planning_map_table", "study_desk") else 0.55)
            bmesh.ops.create_cube(
                bm_wood,
                size=1.0,
                matrix=Matrix.Translation((bx, by, h * 0.5)) @
                       rot_mat @
                       Matrix.Diagonal((ow * 0.88, od * 0.78, h, 1.0))
            )

        elif otype in ("wardrobe", "potion_rack", "wine_rack", "weapon_rack", "hearth_oven", "altar_lectern", "royal_throne"):
            bm_mat = get_bm("MatStone" if otype == "hearth_oven" else "MatWoodDark")
            h = 1.48 if otype == "wardrobe" else (1.42 if otype in ("potion_rack", "hearth_oven", "royal_throne") else 1.28)
            bmesh.ops.create_cube(
                bm_mat,
                size=1.0,
                matrix=Matrix.Translation((bx, by, h * 0.5)) @
                       rot_mat @
                       Matrix.Diagonal((0.85 * ow, 0.52 * od, h, 1.0))
            )

        elif otype in ("prison_bars", "training_dummy", "suit_of_armor", "blacksmith_anvil", "gothic_candelabra", "brazier_pedestal"):
            bm_metal = get_bm("MatMetal" if otype in ("prison_bars", "suit_of_armor", "blacksmith_anvil", "brazier_pedestal") else "MatWood")
            h = 1.52 if otype == "prison_bars" else (1.44 if otype in ("training_dummy", "suit_of_armor", "gothic_candelabra") else 1.05)
            w_scale = 0.92 if otype == "prison_bars" else 0.55
            d_scale = 0.25 if otype == "prison_bars" else 0.55
            bmesh.ops.create_cube(
                bm_metal,
                size=1.0,
                matrix=Matrix.Translation((bx, by, h * 0.5)) @
                       rot_mat @
                       Matrix.Diagonal((w_scale * ow, d_scale * od, h, 1.0))
            )

    # 3. Exits (skip locked/puzzle exits rendered dynamically with barrier shields in Three.js)
    exits = bp.get("exits", [])
    for ex in exits:
        if ex.get("locked") or ex.get("unlockedByPuzzleId"):
            continue
        ex_x = ex.get("x", 0) + 0.5
        ex_z = ex.get("z", 0) + 0.5
        ebx = ex_x
        eby = -ex_z

        bm_arch = get_bm("MatStoneDark")
        # Arch pillars
        for col_x in (-0.45, 0.45):
            bmesh.ops.create_cube(
                bm_arch,
                size=1.0,
                matrix=Matrix.Translation((ebx + col_x, eby, 1.1)) @
                       Matrix.Diagonal((0.2, 0.2, 2.2, 1.0))
            )
        # Lintel
        bmesh.ops.create_cube(
            bm_arch,
            size=1.0,
            matrix=Matrix.Translation((ebx, eby, 2.25)) @
                   Matrix.Diagonal((1.2, 0.26, 0.2, 1.0))
        )
        # Subtle rune floor stone
        bm_magic = get_bm("MatMagic")
        bmesh.ops.create_cube(
            bm_magic,
            size=1.0,
            matrix=Matrix.Translation((ebx, eby, 0.03)) @
                   Matrix.Diagonal((0.6, 0.6, 0.04, 1.0))
        )

    # 4. Light Fixture Meshes (Wall sconces / Braziers)
    lights = bp.get("lights", [])
    for lt in lights:
        lx = lt.get("x", 0)
        lz = lt.get("z", 0)
        ly = lt.get("y", 1.8)
        lbx = lx
        lby = -lz

        bm_iron = get_bm("MatMetal")
        bmesh.ops.create_cone(
            bm_iron,
            cap_ends=True,
            segments=6,
            radius1=0.18,
            radius2=0.08,
            depth=0.25,
            matrix=Matrix.Translation((lbx, lby, ly))
        )
        bm_flame = get_bm("MatFlame")
        bmesh.ops.create_icosphere(
            bm_flame,
            subdivisions=1,
            radius=0.12,
            matrix=Matrix.Translation((lbx, lby, ly + 0.16))
        )

    # Convert all bmesh buckets into scene objects
    total_tris = 0
    created_objects = []
    for mat_name, bm in mesh_buckets.items():
        mat = mats.cache.get(mat_name)
        obj = create_mesh_object(f"env_{mat_name}", bm, mat)
        created_objects.append(obj)
        total_tris += len(obj.data.polygons)

    # Export to GLB (with Draco mesh compression when supported by Blender's glTF addon)
    os.makedirs(os.path.dirname(os.path.abspath(out_glb_path)), exist_ok=True)
    export_kwargs: Dict[str, Any] = {
        "filepath": out_glb_path,
        "export_format": "GLB",
        "export_apply": True,
        "export_animations": False,
        "export_lights": False,
        "export_cameras": False,
    }
    try:
        rna_props = bpy.ops.export_scene.gltf.get_rna_type().properties
        if "export_draco_mesh_compression_enable" in rna_props:
            export_kwargs["export_draco_mesh_compression_enable"] = True
            export_kwargs["export_draco_mesh_compression_level"] = 6
    except Exception:
        pass
    bpy.ops.export_scene.gltf(**export_kwargs)

    elapsed = time.time() - t0
    file_bytes = os.path.getsize(out_glb_path)
    print(f"BAKE_OK {out_glb_path} {total_tris} tris ({file_bytes} bytes in {elapsed:.2f}s)")
    return total_tris


if __name__ == "__main__":
    args = sys.argv
    if "--" in args:
        user_args = args[args.index("--") + 1:]
    else:
        user_args = args[1:]

    if len(user_args) < 2:
        print("Usage: blender -b -P scene_compiler.py -- <blueprint.json> <out.glb>")
        sys.exit(1)

    bp_path = os.path.abspath(user_args[0])
    out_path = os.path.abspath(user_args[1])
    try:
        compile_scene(bp_path, out_path)
        sys.exit(0)
    except Exception as e:
        print(f"[Blender Error] Compilation failed: {e}", file=sys.stderr)
        import traceback
        traceback.print_exc()
        sys.exit(1)
