#!/usr/bin/env python3
"""
4-Angle Blender 5.3 Cycles Turntable Preview Renderer for generated 3D .glb assets.

Auto-reexecs inside headless Blender if invoked from standard Python.
Renders Front (0 deg), 3/4 Right (45 deg), Side (90 deg), and Back (180 deg) views,
then stitches them into a 1024x1024 2x2 preview PNG and updates asset_review_queue.json
with mesh stats (vertices, triangles, has_textures, file_size_kb).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import sys
import tempfile
from typing import Any, Dict, List, Tuple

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
        print("[Render Error] Blender executable not found.", file=sys.stderr)
        sys.exit(1)
    cmd = [blender_exe, "-b", "--factory-startup", "-P", os.path.abspath(__file__), "--"] + sys.argv[1:]
    sys.exit(subprocess.run(cmd).returncode)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
QUEUE_PATH = os.path.join(SCRIPT_DIR, "asset_review_queue.json")
PENDING_3D_DIR = os.path.join(SCRIPT_DIR, "generated_3d", "pending_review")


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description="Render 4-angle Blender 3D turntable previews.")
    parser.add_argument("--input", default="", help="Path to single .glb to render")
    parser.add_argument("--output", default="", help="Output 1024x1024 PNG path for single render")
    parser.add_argument("--all-pending", action="store_true", help="Render all .glb files in generated_3d/pending_review/")
    parser.add_argument("--artifact-dir", default="", help="Optional artifact directory to copy *_3d_preview.png into")
    return parser.parse_args(argv)


def clean_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def world_bounds(mesh_objs: List[bpy.types.Object]) -> Tuple[Vector, Vector]:
    mins = Vector((float("inf"), float("inf"), float("inf")))
    maxs = Vector((float("-inf"), float("-inf"), float("-inf")))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in mesh_objs:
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


def setup_lighting_and_world() -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("ReviewWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.09, 0.10, 0.13, 1.0)
        bg.inputs[1].default_value = 1.0

    def add_light(name: str, loc: Tuple[float, float, float], rot_deg: Tuple[float, float, float],
                  energy: float, color: Tuple[float, float, float], size: float = 2.4) -> None:
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name=name, object_data=ld)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        scene.collection.objects.link(lo)

    add_light("KeyLight", (2.4, -2.8, 2.8), (55, 0, 38), 210.0, (1.0, 0.94, 0.88), size=2.4)
    add_light("FillLight", (-2.6, -2.2, 1.6), (68, 0, -48), 85.0, (0.72, 0.84, 1.0), size=3.0)
    add_light("RimLight", (0.0, 3.0, 2.5), (-52, 0, 180), 140.0, (0.88, 0.94, 1.0), size=2.4)


def stitch_2x2(quad_paths: List[str], out_png: str) -> None:
    """Stitch four 512x512 PNGs into a 1024x1024 grid using Blender's image API."""
    w, h = 512, 512
    canvas = bpy.data.images.new("PreviewGrid", width=w * 2, height=h * 2, alpha=True)
    # 4 channels RGBA float buffer initialized dark slate
    out_pixels = [0.09, 0.10, 0.13, 1.0] * (w * 2 * h * 2)

    # Blender image origin is bottom-left:
    # top-left = Front (0), top-right = 3/4 Right (1), bottom-left = Side (2), bottom-right = Back (3)
    offsets = [(0, h), (w, h), (0, 0), (w, 0)]
    for idx, qpath in enumerate(quad_paths[:4]):
        img = bpy.data.images.load(qpath)
        src = list(img.pixels[:])
        ox, oy = offsets[idx]
        for row in range(h):
            src_start = row * w * 4
            dst_start = ((oy + row) * (w * 2) + ox) * 4
            out_pixels[dst_start : dst_start + w * 4] = src[src_start : src_start + w * 4]
        bpy.data.images.remove(img)

    canvas.pixels.foreach_set(out_pixels)
    canvas.filepath_raw = out_png
    canvas.file_format = "PNG"
    canvas.save()
    bpy.data.images.remove(canvas)


def render_glb_preview(glb_path: str, out_png: str) -> Dict[str, Any]:
    clean_scene()
    setup_lighting_and_world()

    bpy.ops.import_scene.gltf(filepath=glb_path)
    all_objs = list(bpy.context.scene.objects)
    mesh_objs = [o for o in all_objs if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError(f"No mesh objects imported from {glb_path}")

    # Collect mesh stats before normalizing
    total_verts = 0
    total_tris = 0
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for m in mesh_objs:
        ev = m.evaluated_get(depsgraph)
        me = ev.to_mesh()
        total_verts += len(me.vertices)
        total_tris += sum(max(1, len(p.vertices) - 2) for p in me.polygons)
        ev.to_mesh_clear()

    has_textures = any(img.size[0] > 0 for img in bpy.data.images)

    # Normalize to 1.8m tall, centered at (0, 0, 0.9)
    mins, maxs = world_bounds(mesh_objs)
    cur_h = max(1e-4, maxs.z - mins.z)
    scale_factor = 1.8 / cur_h
    cx = (mins.x + maxs.x) * 0.5
    cy = (mins.y + maxs.y) * 0.5
    bz = mins.z

    roots = [o for o in all_objs if o.parent is None and o.type in ("MESH", "ARMATURE", "EMPTY")]
    for r in roots:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= bz
    bpy.context.view_layer.update()
    for r in roots:
        r.location *= scale_factor
        r.scale *= scale_factor
    bpy.context.view_layer.update()

    # Camera orbit around target (0, 0, 0.9)
    target = Vector((0.0, 0.0, 0.92))
    radius = 3.15
    cam_z = 1.15
    cam_data = bpy.data.cameras.new("TurntableCam")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("TurntableCam", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    angles_deg = [0.0, 45.0, 90.0, 180.0]  # Front (-Y), 3/4 Right, Side (+X), Back (+Y)
    tmp_dir = tempfile.mkdtemp(prefix="iw_3d_preview_")
    quad_paths: List[str] = []
    try:
        for i, ang in enumerate(angles_deg):
            rad = math.radians(ang)
            # 0 deg => camera at (0, -radius, cam_z) looking at +Y
            cx_pos = math.sin(rad) * radius
            cy_pos = -math.cos(rad) * radius
            cam_obj.location = Vector((cx_pos, cy_pos, cam_z))
            direction = (target - cam_obj.location).normalized()
            cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
            q_out = os.path.join(tmp_dir, f"angle_{i}.png")
            bpy.context.scene.render.filepath = q_out
            bpy.ops.render.render(write_still=True)
            quad_paths.append(q_out)

        os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
        stitch_2x2(quad_paths, os.path.abspath(out_png))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    return {
        "vertices": total_verts,
        "triangles": total_tris,
        "has_textures": has_textures,
        "file_size_kb": round(os.path.getsize(glb_path) / 1024.0, 1),
    }


def main() -> None:
    args = parse_args()
    if args.input and args.output:
        stats = render_glb_preview(os.path.abspath(args.input), os.path.abspath(args.output))
        print(json.dumps(stats, indent=2))
        return

    if not args.all_pending:
        print("Specify --all-pending or --input + --output", file=sys.stderr)
        sys.exit(1)

    if not os.path.exists(QUEUE_PATH):
        print(f"Queue not found: {QUEUE_PATH}", file=sys.stderr)
        sys.exit(1)

    with open(QUEUE_PATH, "r", encoding="utf-8") as f:
        queue = json.load(f)

    rendered = 0
    for item in queue.get("items", []):
        aid = item.get("asset_id", "")
        glb_rel = item.get("generated_3d_glb") or os.path.join("unreal_migration", "generated_3d", "pending_review", f"{aid}.glb")
        glb_abs = os.path.join(REPO_ROOT, glb_rel)
        if not os.path.exists(glb_abs) or os.path.getsize(glb_abs) <= 1024:
            continue

        out_png = os.path.join(PENDING_3D_DIR, f"{aid}_3d_preview.png")
        print(f"[Render 3D] {aid}: {glb_rel} -> {os.path.relpath(out_png, REPO_ROOT)}")
        stats = render_glb_preview(glb_abs, out_png)
        item["preview_3d_png"] = os.path.relpath(out_png, REPO_ROOT)
        item["mesh_stats"] = stats
        rendered += 1

        if args.artifact_dir:
            os.makedirs(args.artifact_dir, exist_ok=True)
            shutil.copy2(out_png, os.path.join(args.artifact_dir, f"{aid}_3d_preview.png"))

    with open(QUEUE_PATH, "w", encoding="utf-8") as f:
        json.dump(queue, f, indent=2)
        f.write("\n")

    print(f"[Summary] Rendered {rendered} 3D turntable previews.")


if __name__ == "__main__":
    main()
