#!/usr/bin/env python3
"""
Exports all 13 approved Nano Banana -> Hunyuan3D PBR .glb assets into web-ready
Draco-compressed GLBs under `public/assets/overrides/<asset_id>.glb`, normalized
to Infinity World Three.js tabletop heights (with feet grounded at Y=0, facing +Z).

Also copies all 13 T_Portrait_*.png files into `public/assets/portraits/`
and updates `public/assets/manifest.json` `"overrides"` without touching `"packs"`.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from typing import Dict, List, Tuple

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
        print("[Web Override Error] Blender executable not found.", file=sys.stderr)
        sys.exit(1)
    cmd = [blender_exe, "-b", "--factory-startup", "-P", os.path.abspath(__file__)]
    sys.exit(subprocess.run(cmd).returncode)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
SRC_GLB_DIR = os.path.join(SCRIPT_DIR, "generated_3d", "pending_review")
SRC_PORTRAIT_DIR = os.path.join(REPO_ROOT, "unreal_project", "InfinityWorldUE", "Content", "InfinityWorld", "Portraits")
OUT_OVERRIDES_DIR = os.path.join(REPO_ROOT, "public", "assets", "overrides")
OUT_PORTRAITS_DIR = os.path.join(REPO_ROOT, "public", "assets", "portraits")
MANIFEST_PATH = os.path.join(REPO_ROOT, "public", "assets", "manifest.json")

# Tabletop heights in meters matching Infinity World's Three.js grid scale (1 cell = 1.0 unit)
WEB_HEIGHTS_M: Dict[str, float] = {
    "brannoc_ironvow": 1.28,
    "sable_wren": 1.24,
    "ilyra_vey": 1.30,
    "oswin_thale": 1.30,
    "kaelan_bramblethorne": 1.28,
    "lyra_featherquill": 0.94,
    "malakor_the_bound": 1.32,
    "master_jian": 1.26,
    "sepulcher_lich": 1.46,
    "mind_flayer": 1.42,
    "beholder": 1.18,
    "owlbear": 1.54,
    "ancient_dragon": 1.85,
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


def export_single(asset_id: str, target_h_m: float) -> float:
    src_glb = os.path.join(SRC_GLB_DIR, f"{asset_id}.glb")
    out_glb = os.path.join(OUT_OVERRIDES_DIR, f"{asset_id}.glb")
    if not os.path.exists(src_glb):
        raise FileNotFoundError(f"Missing source GLB: {src_glb}")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src_glb)

    all_objs = list(bpy.context.scene.objects)
    mesh_objs = [o for o in all_objs if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError(f"No mesh objects in {src_glb}")

    # Gentle decimate to ~18k triangles for fast web WebGL performance while keeping crisp silhouette
    for mobj in mesh_objs:
        bpy.context.view_layer.objects.active = mobj
        mod = mobj.modifiers.new(name="WebDecimate", type="DECIMATE")
        mod.ratio = 0.45
        bpy.ops.object.modifier_apply(modifier=mod.name)

    # Downscale oversized 2K/4K baked textures to 1024x1024 for fast web loading
    for img in bpy.data.images:
        if img.size[0] > 1024 or img.size[1] > 1024:
            img.scale(1024, 1024)

    mins, maxs = world_bounds(mesh_objs)
    cur_h = max(1e-4, maxs.z - mins.z)
    scale_factor = target_h_m / cur_h
    cx = (mins.x + maxs.x) * 0.5
    cy = (mins.y + maxs.y) * 0.5
    bz = mins.z

    roots = [o for o in all_objs if o.parent is None]
    for r in roots:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= bz
    bpy.context.view_layer.update()

    for r in roots:
        r.location *= scale_factor
        r.scale *= scale_factor
    bpy.context.view_layer.update()

    os.makedirs(OUT_OVERRIDES_DIR, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="JPEG",
        export_jpeg_quality=86,
        export_apply=True,
    )
    return os.path.getsize(out_glb) / 1024.0


def main() -> None:
    os.makedirs(OUT_OVERRIDES_DIR, exist_ok=True)
    os.makedirs(OUT_PORTRAITS_DIR, exist_ok=True)

    for aid, h_m in WEB_HEIGHTS_M.items():
        kb = export_single(aid, h_m)
        print(f"[Web Override] {aid:<22} -> public/assets/overrides/{aid}.glb ({kb:.1f} KB)")

        src_p = os.path.join(SRC_PORTRAIT_DIR, f"T_Portrait_{aid}.png")
        dst_p = os.path.join(OUT_PORTRAITS_DIR, f"T_Portrait_{aid}.png")
        if os.path.exists(src_p):
            shutil.copy2(src_p, dst_p)

    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    manifest["overrides"] = {
        "archetype:vanguard": "/assets/overrides/brannoc_ironvow.glb",
        "archetype:shadowblade": "/assets/overrides/sable_wren.glb",
        "archetype:arcanist": "/assets/overrides/ilyra_vey.glb",
        "archetype:warden": "/assets/overrides/oswin_thale.glb",
        "archetype:ranger": "/assets/overrides/kaelan_bramblethorne.glb",
        "archetype:bard": "/assets/overrides/lyra_featherquill.glb",
        "archetype:warlock": "/assets/overrides/malakor_the_bound.glb",
        "archetype:monk": "/assets/overrides/master_jian.glb",
        "hero:brannoc_ironvow": "/assets/overrides/brannoc_ironvow.glb",
        "hero:sable_wren": "/assets/overrides/sable_wren.glb",
        "hero:ilyra_vey": "/assets/overrides/ilyra_vey.glb",
        "hero:oswin_thale": "/assets/overrides/oswin_thale.glb",
        "hero:kaelan_bramblethorne": "/assets/overrides/kaelan_bramblethorne.glb",
        "hero:lyra_featherquill": "/assets/overrides/lyra_featherquill.glb",
        "hero:malakor_the_bound": "/assets/overrides/malakor_the_bound.glb",
        "hero:master_jian": "/assets/overrides/master_jian.glb",
        "creatures:lich_wraith": "/assets/overrides/sepulcher_lich.glb",
        "creatures:mind_flayer": "/assets/overrides/mind_flayer.glb",
        "creatures:beholder": "/assets/overrides/beholder.glb",
        "creatures:owlbear": "/assets/overrides/owlbear.glb",
        "creatures:dragon": "/assets/overrides/ancient_dragon.glb",
    }

    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    print(f"[Manifest] Updated {MANIFEST_PATH} with {len(manifest['overrides'])} PBR overrides.")


if __name__ == "__main__":
    main()
