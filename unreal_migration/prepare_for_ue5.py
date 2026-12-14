#!/usr/bin/env python3
"""
100% Free Blender -> Unreal Engine 5 FBX / GLB Asset Normalizer.

Imports a raw Image-to-3D or sculpted mesh (.glb, .gltf, .fbx, .obj),
cleans loose geometry on static meshes, normalizes real-world scale in
centimeters (UE5 1 unit = 1 cm) with feet centered at Z = 0 facing -Y,
extracts textures alongside the output, and exports a clean UE5-ready FBX
(and optional Draco GLB for web override).

Auto-reexecs inside headless Blender if invoked from standard Python 3.
"""

from __future__ import annotations

import argparse
import os
import sys
from typing import List, Tuple

# Auto-reexec under Blender when launched from standard Python 3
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
        print("[UE5 Prep Error] Blender executable not found. Set BLENDER_PATH or install Blender.", file=sys.stderr)
        sys.exit(1)
    cmd = [blender_exe, "-b", "--factory-startup", "-P", os.path.abspath(__file__), "--"] + sys.argv[1:]
    sys.exit(subprocess.run(cmd).returncode)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description="Prepare a 3D asset for Unreal Engine 5 (1 unit = 1 cm, Z-up).")
    parser.add_argument("--input", required=True, help="Path to source .glb/.gltf/.fbx/.obj")
    parser.add_argument("--output", required=True, help="Output UE5 .fbx path")
    parser.add_argument("--target-height-cm", type=float, default=180.0, help="Target Z height in centimeters (default 180)")
    parser.add_argument("--decimate-ratio", type=float, default=1.0, help="Optional static-mesh decimate ratio (0.1..1.0)")
    parser.add_argument("--export-glb", default="", help="Optional normalized Draco .glb output path")
    return parser.parse_args(argv)


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_model(path: str) -> None:
    ext = os.path.splitext(path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=path)
    else:
        raise ValueError(f"Unsupported input format: {ext}")


def world_bounds(objects: List[bpy.types.Object]) -> Tuple[Vector, Vector]:
    mins = Vector((float("inf"), float("inf"), float("inf")))
    maxs = Vector((float("-inf"), float("-inf"), float("-inf")))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        for corner in eval_obj.bound_box:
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


def main() -> None:
    args = parse_args()
    in_path = os.path.abspath(args.input)
    out_fbx = os.path.abspath(args.output)
    if not os.path.exists(in_path):
        raise FileNotFoundError(f"Input asset not found: {in_path}")

    os.makedirs(os.path.dirname(out_fbx), exist_ok=True)
    reset_scene()
    import_model(in_path)

    all_objs = list(bpy.context.scene.objects)
    mesh_objs = [o for o in all_objs if o.type == "MESH"]
    arm_objs = [o for o in all_objs if o.type == "ARMATURE"]

    if not mesh_objs:
        raise RuntimeError(f"No mesh objects found in {in_path}")

    # Clean loose geometry only when unrigged static mesh (preserves skin weights on rigged meshes)
    if not arm_objs and args.decimate_ratio < 0.999:
        for mobj in mesh_objs:
            bpy.context.view_layer.objects.active = mobj
            mod = mobj.modifiers.new(name="UE5_Decimate", type="DECIMATE")
            mod.ratio = max(0.05, min(1.0, args.decimate_ratio))
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # Compute current bounds in meters (Blender default unit)
    mins, maxs = world_bounds(mesh_objs)
    current_h = max(1e-4, maxs.z - mins.z)
    target_h_meters = max(0.05, args.target_height_cm / 100.0)
    scale_factor = target_h_meters / current_h

    # Root objects (top-level empties/armatures or unparented meshes)
    roots = [o for o in all_objs if o.parent is None]
    center_x = (mins.x + maxs.x) * 0.5
    center_y = (mins.y + maxs.y) * 0.5
    base_z = mins.z

    for r in roots:
        r.location.x -= center_x
        r.location.y -= center_y
        r.location.z -= base_z

    bpy.context.view_layer.update()

    # Create a clean temporary root to apply uniform scale around world origin (0, 0, 0)
    for r in roots:
        r.location *= scale_factor
        r.scale *= scale_factor

    bpy.context.view_layer.update()

    # Extract packed textures next to FBX inside Textures/ so UE5 imports PBR maps cleanly
    tex_dir = os.path.join(os.path.dirname(out_fbx), "Textures")
    os.makedirs(tex_dir, exist_ok=True)
    for img in bpy.data.images:
        if img.source == "FILE" or img.packed_file:
            base_name = os.path.basename(img.filepath) if img.filepath else f"{img.name}.png"
            if not base_name.lower().endswith((".png", ".jpg", ".jpeg", ".tga")):
                base_name = f"{img.name}.png"
            dest = os.path.join(tex_dir, base_name)
            try:
                img.filepath_raw = dest
                img.file_format = "PNG" if dest.lower().endswith(".png") else img.file_format
                img.save()
            except Exception as exc:
                print(f"[UE5 Prep] Warning saving texture {img.name}: {exc}")

    # Export UE5-ready FBX (1 unit = 1 cm via global_scale=100.0 when Blender unit scale is 1.0m,
    # or global_scale=1.0 with FBX_SCALE_ALL — UE5 expects 100x meters -> centimeters)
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
        path_mode="COPY",
        embed_textures=True,
    )
    print(f"[UE5 Prep] Exported UE5 FBX ({args.target_height_cm:.1f} cm): {out_fbx}")

    if args.export_glb:
        out_glb = os.path.abspath(args.export_glb)
        os.makedirs(os.path.dirname(out_glb), exist_ok=True)
        bpy.ops.export_scene.gltf(
            filepath=out_glb,
            export_format="GLB",
            export_draco_mesh_compression_enable=True,
            export_animations=bool(arm_objs),
        )
        print(f"[UE5 Prep] Exported optional web GLB: {out_glb}")


if __name__ == "__main__":
    main()
