#!/usr/bin/env python3
"""
100% Free Image-to-3D Generator for Infinity World.

Default backend (`local_mlx`): Runs `dgrauet/Hunyuan3D-2.1-mlx` natively on
Apple Silicon Metal/MLX ($0, zero cloud quotas), chaining:
  - Background removal (rembg -> clean RGBA on white)
  - Stage 1: ShapePipeline -> dense shape .glb
  - Stage 2: Hunyuan3DPaintPipelineMLX -> 40k-face remeshed PBR textured .glb

Optional fallback backend (`hf_spaces`): Public Hugging Face Spaces via gradio_client.

Saves generated .glb files to:
  unreal_migration/generated_3d/pending_review/<asset_id>.glb
and updates unreal_migration/asset_review_queue.json with status "3d_pending_final_review".
"""

from __future__ import annotations

import argparse
import gc
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
QUEUE_PATH = os.path.join(SCRIPT_DIR, "asset_review_queue.json")
OUT_DIR = os.path.join(SCRIPT_DIR, "generated_3d", "pending_review")
MLX_REPO_DIR = os.path.join(SCRIPT_DIR, "hunyuan3d_mlx")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Convert approved Nano Banana PNGs to .glb (100% free).")
    parser.add_argument("--asset-id", default="", help="Specific asset_id to generate")
    parser.add_argument("--all", action="store_true", help="Generate all queued items")
    parser.add_argument("--force", action="store_true", help="Regenerate even if output .glb already exists")
    parser.add_argument("--backend", choices=["local_mlx", "hf_spaces"], default="local_mlx",
                        help="Generation backend (default: local_mlx)")
    parser.add_argument("--steps", type=int, default=30, help="Stage 1 diffusion steps (default: 30)")
    parser.add_argument("--octree-res", type=int, default=256, help="Stage 1 octree resolution (default: 256)")
    parser.add_argument("--skip-paint", action="store_true", help="Only run Stage 1 shape generation")
    parser.add_argument("--internal-stage", choices=["", "shape", "paint"], default="",
                        help="Internal worker mode to isolate Stage 1 / Stage 2 peak memory")
    parser.add_argument("--internal-image", default="")
    parser.add_argument("--internal-mesh", default="")
    parser.add_argument("--internal-out", default="")
    parser.add_argument("--spaces", default="tencent/Hunyuan3D-2.1,tencent/Hunyuan3D-2,trellis-community/TRELLIS",
                        help="Comma-separated Hugging Face Space priority list (for --backend hf_spaces)")
    return parser.parse_args()


def load_json(path: str) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path: str, data: Dict[str, Any]) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


# ---------------------------------------------------------------------------
# Local Apple Silicon MLX Backend (Hunyuan3D-2.1-mlx)
# ---------------------------------------------------------------------------

def _ensure_mlx_paths() -> None:
    import types
    hy_shape = os.path.join(MLX_REPO_DIR, "hy3dshape")
    hy_paint = os.path.join(MLX_REPO_DIR, "hy3dpaint")
    for p in (hy_shape, hy_paint):
        if p not in sys.path:
            sys.path.insert(0, p)
    # Bypass hy3dshape subpackage __init__.py files that eagerly import PyTorch pipelines
    shape_root = os.path.join(hy_shape, "hy3dshape")
    for pkg_name, rel_dir in (
        ("hy3dshape", ""),
        ("hy3dshape.models", "models"),
        ("hy3dshape.models.autoencoders", os.path.join("models", "autoencoders")),
        ("hy3dshape.models.denoisers", os.path.join("models", "denoisers")),
    ):
        if pkg_name not in sys.modules:
            pkg = types.ModuleType(pkg_name)
            pkg.__path__ = [os.path.join(shape_root, rel_dir) if rel_dir else shape_root]
            sys.modules[pkg_name] = pkg


def _prepare_clean_rgba(src_png: str, dst_rgba_png: str) -> str:
    """Remove studio mid-gray background so ShapePipeline & PaintPipeline get clean silhouettes."""
    from PIL import Image
    img = Image.open(src_png).convert("RGBA")
    try:
        from rembg import remove, new_session
        session = new_session()
        out = remove(img, session=session)
        out.save(dst_rgba_png)
        return dst_rgba_png
    except Exception as exc:
        print(f"[Rembg Warning] Falling back to raw image ({exc})")
        img.save(dst_rgba_png)
        return dst_rgba_png


def _run_stage_shape(image_path: str, out_shape_glb: str, steps: int, octree_res: int) -> None:
    import mlx.core as mx
    _ensure_mlx_paths()
    from hy3dshape.pipeline_mlx import ShapePipeline

    # Keep MLX cache bounded on 24 GB unified memory Macs
    if hasattr(mx, "set_cache_limit"):
        mx.set_cache_limit(2 * 1024**3)

    pipe = ShapePipeline.from_pretrained("dgrauet/hunyuan3d-2.1-mlx")
    mesh = pipe(
        image_path,
        num_inference_steps=steps,
        guidance_scale=7.5,
        octree_resolution=octree_res,
        seed=42,
    )
    os.makedirs(os.path.dirname(os.path.abspath(out_shape_glb)), exist_ok=True)
    mesh.export(out_shape_glb)
    del pipe, mesh
    gc.collect()
    if hasattr(mx, "clear_cache"):
        mx.clear_cache()


def _run_stage_paint(image_path: str, in_shape_glb: str, out_textured_glb: str) -> None:
    import mlx.core as mx
    _ensure_mlx_paths()
    from textureGenPipeline_mlx import Hunyuan3DPaintConfigMLX, Hunyuan3DPaintPipelineMLX

    work_dir = os.path.dirname(os.path.abspath(out_textured_glb))
    textured_obj = os.path.join(work_dir, "textured.obj")

    cfg = Hunyuan3DPaintConfigMLX(max_num_view=6, resolution=512)
    cfg.mlx_cache_limit_gb = 2
    paint_pipe = Hunyuan3DPaintPipelineMLX(cfg)
    paint_pipe(
        mesh_path=in_shape_glb,
        image_path=image_path,
        output_mesh_path=textured_obj,
        use_remesh=True,
        save_glb=True,
    )
    produced_glb = textured_obj.replace(".obj", ".glb")
    if not os.path.exists(produced_glb):
        raise RuntimeError(f"PaintPipeline finished without writing {produced_glb}")
    if os.path.abspath(produced_glb) != os.path.abspath(out_textured_glb):
        shutil.copy2(produced_glb, out_textured_glb)
    del paint_pipe
    gc.collect()
    if hasattr(mx, "clear_cache"):
        mx.clear_cache()


def generate_local_mlx(item: Dict[str, Any], out_glb: str, steps: int, octree_res: int, skip_paint: bool) -> Tuple[bool, str]:
    aid = item["asset_id"]
    if not os.path.isdir(MLX_REPO_DIR):
        return False, f"Hunyuan3D-2.1-mlx repo missing at {MLX_REPO_DIR}"

    src_rel = item.get("approved_concept_png") or item.get("concept_art_png", "")
    src_path = os.path.join(REPO_ROOT, src_rel)
    if not os.path.exists(src_path):
        return False, f"Missing concept art: {src_path}"

    tmp_dir = tempfile.mkdtemp(prefix=f"iw_mlx_{aid}_")
    try:
        rgba_png = _prepare_clean_rgba(src_path, os.path.join(tmp_dir, f"{aid}_rgba.png"))
        shape_glb = os.path.join(tmp_dir, "shape.glb")

        print(f"[MLX Stage 1] {aid}: generating 3D shape (steps={steps}, octree={octree_res})...")
        r1 = subprocess.run([
            sys.executable, os.path.abspath(__file__),
            "--internal-stage", "shape",
            "--internal-image", rgba_png,
            "--internal-out", shape_glb,
            "--steps", str(steps),
            "--octree-res", str(octree_res),
        ])
        if r1.returncode != 0 or not os.path.exists(shape_glb) or os.path.getsize(shape_glb) <= 1024:
            return False, f"Stage 1 shape subprocess failed (rc={r1.returncode})"

        if skip_paint:
            shutil.copy2(shape_glb, out_glb)
            return True, "local_apple_m5_mlx:Hunyuan3D-2.1-mlx(shape_only)"

        textured_glb = os.path.join(tmp_dir, "textured_final.glb")
        print(f"[MLX Stage 2] {aid}: synthesizing PBR textures onto 40k-remeshed geometry...")
        r2 = subprocess.run([
            sys.executable, os.path.abspath(__file__),
            "--internal-stage", "paint",
            "--internal-image", rgba_png,
            "--internal-mesh", shape_glb,
            "--internal-out", textured_glb,
        ])
        if r2.returncode == 0 and os.path.exists(textured_glb) and os.path.getsize(textured_glb) > 1024:
            shutil.copy2(textured_glb, out_glb)
            return True, "local_apple_m5_mlx:Hunyuan3D-2.1-mlx(shape+pbr)"

        print(f"[MLX Warning] {aid}: Stage 2 PBR paint failed (rc={r2.returncode}); saving Stage 1 shape mesh.")
        shutil.copy2(shape_glb, out_glb)
        return True, "local_apple_m5_mlx:Hunyuan3D-2.1-mlx(shape_fallback)"
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


# ---------------------------------------------------------------------------
# Optional Hugging Face Spaces Fallback Backend
# ---------------------------------------------------------------------------

def extract_glb_paths(result: Any) -> List[str]:
    paths: List[str] = []
    if isinstance(result, str):
        if os.path.exists(result) and result.lower().endswith((".glb", ".gltf", ".obj")):
            paths.append(result)
    elif isinstance(result, dict):
        for key in ("value", "path", "url"):
            val = result.get(key)
            if isinstance(val, str) and os.path.exists(val) and val.lower().endswith((".glb", ".gltf", ".obj")):
                paths.append(val)
    elif isinstance(result, (list, tuple)):
        for item in result:
            paths.extend(extract_glb_paths(item))
    return paths


def call_hunyuan_space(space_id: str, img_path: str, hf_token: Optional[str]) -> Tuple[Optional[str], str]:
    from gradio_client import Client, handle_file
    client = Client(space_id, token=hf_token, verbose=False)
    api_info = client.view_api(return_format="dict")
    endpoints = api_info.get("named_endpoints", {})

    for ep_name in ("/generation_all", "/shape_generation"):
        if ep_name not in endpoints:
            continue
        ep_params = {p.get("parameter_name") for p in endpoints[ep_name].get("parameters", [])}
        kwargs: Dict[str, Any] = {"image": handle_file(img_path)}
        defaults = {
            "steps": 25,
            "guidance_scale": 5.0,
            "seed": 1234,
            "octree_resolution": 256,
            "check_box_rembg": True,
            "num_chunks": 8000,
            "randomize_seed": True,
        }
        for k, v in defaults.items():
            if k in ep_params:
                kwargs[k] = v

        res = client.predict(api_name=ep_name, **kwargs)
        glbs = extract_glb_paths(res)
        if glbs:
            return glbs[-1], f"{space_id}{ep_name}"
    return None, f"{space_id}: no GLB returned"


def generate_hf_spaces(item: Dict[str, Any], out_glb: str, spaces: List[str], hf_token: Optional[str]) -> Tuple[bool, str]:
    src_rel = item.get("approved_concept_png") or item.get("concept_art_png", "")
    src_path = os.path.join(REPO_ROOT, src_rel)
    errors: List[str] = []
    for sp in spaces:
        try:
            glb_path, note = call_hunyuan_space(sp, src_path, hf_token)
            if glb_path and os.path.exists(glb_path) and os.path.getsize(glb_path) > 1024:
                shutil.copy2(glb_path, out_glb)
                return True, note
            errors.append(note)
        except Exception as exc:
            errors.append(f"{sp}: {str(exc).replace(chr(10), ' ')[:180]}")
    return False, " | ".join(errors)


def generate_single(item: Dict[str, Any], args: argparse.Namespace) -> bool:
    aid = item["asset_id"]
    os.makedirs(OUT_DIR, exist_ok=True)
    out_glb = os.path.join(OUT_DIR, f"{aid}.glb")

    if not args.force and os.path.exists(out_glb) and os.path.getsize(out_glb) > 1024:
        print(f"[Skip] {aid}: already exists at {os.path.relpath(out_glb, REPO_ROOT)}")
        item["generated_3d_glb"] = os.path.relpath(out_glb, REPO_ROOT)
        if item.get("status") == "concept_approved":
            item["status"] = "3d_pending_final_review"
        return True

    if args.backend == "local_mlx":
        ok, note = generate_local_mlx(item, out_glb, args.steps, args.octree_res, args.skip_paint)
    else:
        spaces = [s.strip() for s in args.spaces.split(",") if s.strip()]
        ok, note = generate_hf_spaces(item, out_glb, spaces, os.environ.get("HF_TOKEN") or None)

    if ok:
        kb = os.path.getsize(out_glb) / 1024.0
        item["generated_3d_glb"] = os.path.relpath(out_glb, REPO_ROOT)
        item["generator_space"] = note
        item["generated_at"] = datetime.now(timezone.utc).isoformat()
        item["status"] = "3d_pending_final_review"
        item.pop("last_3d_error", None)
        print(f"[OK] {aid} -> {item['generated_3d_glb']} ({kb:.1f} KB via {note})")
        return True

    item["last_3d_error"] = note
    print(f"[Failed] {aid}: {note}", file=sys.stderr)
    return False


def main() -> None:
    args = parse_args()

    if args.internal_stage == "shape":
        _run_stage_shape(args.internal_image, args.internal_out, args.steps, args.octree_res)
        return
    if args.internal_stage == "paint":
        _run_stage_paint(args.internal_image, args.internal_mesh, args.internal_out)
        return

    if not args.all and not args.asset_id:
        print("Specify --all or --asset-id <id>", file=sys.stderr)
        sys.exit(1)

    queue = load_json(QUEUE_PATH)
    items = queue.get("items", [])
    targets = [it for it in items if args.all or it.get("asset_id") == args.asset_id]
    if not targets:
        print(f"No matching items found in {QUEUE_PATH}", file=sys.stderr)
        sys.exit(1)

    ok_count = 0
    for it in targets:
        if generate_single(it, args):
            ok_count += 1
            save_json(QUEUE_PATH, queue)

    save_json(QUEUE_PATH, queue)
    print(f"[Summary] Generated {ok_count}/{len(targets)} 3D assets.")
    if ok_count == 0:
        sys.exit(2)


if __name__ == "__main__":
    main()
