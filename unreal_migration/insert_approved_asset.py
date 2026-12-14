#!/usr/bin/env python3
"""
Review-Gated Asset Insertion Script for Infinity World (UE5 + optional Web Override).

Refuses to insert any asset into the game unless its entry in
`unreal_migration/asset_review_queue.json` is marked `"status": "approved"`
(or `--approve` is explicitly passed after final user review).
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
QUEUE_PATH = os.path.join(SCRIPT_DIR, "asset_review_queue.json")
UE_CONTENT_ASSETS = os.path.join(
    REPO_ROOT, "unreal_project", "InfinityWorldUE", "Content", "InfinityWorld", "Assets"
)
UE_DATA_DIR = os.path.join(REPO_ROOT, "unreal_project", "InfinityWorldUE", "Content", "Data")
WEB_OVERRIDES_DIR = os.path.join(REPO_ROOT, "public", "assets", "overrides")
WEB_MANIFEST_PATH = os.path.join(REPO_ROOT, "public", "assets", "manifest.json")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Insert a user-approved 3D asset into Infinity World UE5 (and optionally web).")
    parser.add_argument("--asset-id", required=True, help="Asset ID in asset_review_queue.json (e.g. brannoc_ironvow)")
    parser.add_argument("--input", required=True, help="Path to generated 3D model (.glb/.fbx/.obj)")
    parser.add_argument("--approve", action="store_true", help="Mark the asset approved after user final review")
    parser.add_argument("--also-web", action="store_true", help="Also register normalized GLB into public/assets/overrides/")
    parser.add_argument("--decimate-ratio", type=float, default=1.0, help="Optional static mesh decimate ratio")
    return parser.parse_args()


def load_json(path: str):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path: str, data) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


def main() -> None:
    args = parse_args()
    if not os.path.exists(QUEUE_PATH):
        print(f"[Gate Error] Review queue not found: {QUEUE_PATH}", file=sys.stderr)
        sys.exit(1)

    queue = load_json(QUEUE_PATH)
    items = queue.get("items", [])
    entry = next((item for item in items if item.get("asset_id") == args.asset_id), None)
    if not entry:
        print(f"[Gate Error] Asset '{args.asset_id}' not found in {QUEUE_PATH}", file=sys.stderr)
        sys.exit(1)

    if args.approve:
        entry["status"] = "approved"
        entry["approved_at"] = datetime.now(timezone.utc).isoformat()

    if entry.get("status") not in ("approved", "inserted"):
        print(
            f"[Gate Blocked] Asset '{args.asset_id}' has status '{entry.get('status')}'. "
            "Final user review is required before insertion (pass --approve after user sign-off).",
            file=sys.stderr,
        )
        sys.exit(2)

    category = entry.get("category", "characters")
    target_height_cm = float(entry.get("target_height_cm", 180.0))
    dest_dir = os.path.join(UE_CONTENT_ASSETS, category, args.asset_id)
    os.makedirs(dest_dir, exist_ok=True)
    out_fbx = os.path.join(dest_dir, f"SK_{args.asset_id}.fbx")

    prep_script = os.path.join(SCRIPT_DIR, "prepare_for_ue5.py")
    cmd = [
        sys.executable,
        prep_script,
        "--input",
        os.path.abspath(args.input),
        "--output",
        out_fbx,
        "--target-height-cm",
        str(target_height_cm),
        "--decimate-ratio",
        str(args.decimate_ratio),
    ]

    web_override_glb = ""
    if args.also_web:
        os.makedirs(WEB_OVERRIDES_DIR, exist_ok=True)
        web_override_glb = os.path.join(WEB_OVERRIDES_DIR, f"{args.asset_id}.glb")
        cmd.extend(["--export-glb", web_override_glb])

    res = subprocess.run(cmd)
    if res.returncode != 0:
        print("[Insert Error] Blender UE5 preparation failed.", file=sys.stderr)
        sys.exit(res.returncode)

    # Update UE5 DataTable JSON
    dt_file = "DT_Creatures.json" if category == "creatures" else "DT_Characters.json"
    dt_path = os.path.join(UE_DATA_DIR, dt_file)
    if os.path.exists(dt_path):
        rows = load_json(dt_path)
        ue_asset_ref = f"/Game/InfinityWorld/Assets/{category}/{args.asset_id}/SK_{args.asset_id}.SK_{args.asset_id}"
        updated = False
        for row in rows:
            if row.get("Name") == args.asset_id:
                row["SkeletalMesh"] = ue_asset_ref
                row["ReviewStatus"] = "inserted"
                updated = True
                break
        if updated:
            save_json(dt_path, rows)
            print(f"[UE5 DataTable] Updated {dt_file} row '{args.asset_id}' -> {ue_asset_ref}")

    # Optional Web GLB override registration
    if args.also_web and os.path.exists(WEB_MANIFEST_PATH) and os.path.exists(web_override_glb):
        manifest = load_json(WEB_MANIFEST_PATH)
        manifest.setdefault("overrides", {})
        manifest["overrides"][args.asset_id] = f"/assets/overrides/{args.asset_id}.glb"
        save_json(WEB_MANIFEST_PATH, manifest)
        print(f"[Web Manifest] Registered override for '{args.asset_id}'")

    entry["status"] = "inserted"
    entry["inserted_fbx"] = os.path.relpath(out_fbx, REPO_ROOT)
    entry["inserted_at"] = datetime.now(timezone.utc).isoformat()
    save_json(QUEUE_PATH, queue)
    print(f"[Success] Inserted approved asset '{args.asset_id}' into UE5 project.")


if __name__ == "__main__":
    main()
