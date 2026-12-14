"""
Offline Blender 5.2 procedural sculpt, skeletal rig, NLA clip, and Draco GLB asset forge.

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b -P blender_pipeline/build_assets.py
"""

import json
import os
import sys
from typing import Any, Dict

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

# Auto-reexec under Blender if launched via standard Python
try:
    import bpy  # type: ignore  # noqa: F401
except ImportError:
    import subprocess

    blender_candidates = [
        os.environ.get("BLENDER_PATH", ""),
        "/Applications/Blender.app/Contents/MacOS/Blender",
        "/opt/homebrew/bin/blender",
        "/usr/local/bin/blender",
        r"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe",
        r"C:\Program Files\Blender Foundation\Blender 4.3\blender.exe",
        r"C:\Program Files\Blender Foundation\Blender 4.2\blender.exe",
        "blender",
    ]
    blender_exe = next((p for p in blender_candidates if p and (os.path.exists(p) or p == "blender")), None)
    if not blender_exe:
        print("[Forge Error] Blender executable not found. Set BLENDER_PATH or invoke via blender -b -P blender_pipeline/build_assets.py.")
        sys.exit(1)
    cli_args = sys.argv[1:]
    cmd = [blender_exe, "-b", "-P", os.path.abspath(__file__)]
    if cli_args:
        cmd.extend(["--"] + cli_args)
    sys.exit(subprocess.run(cmd).returncode)

from builders.humanoid_builder import build_all_humanoid_assets
from builders.creature_builder import build_all_creature_assets
from builders.prop_builder import build_all_prop_assets


def main() -> None:
    out_root = os.path.join(REPO_ROOT, "public", "assets")
    os.makedirs(out_root, exist_ok=True)
    os.makedirs(os.path.join(out_root, "characters"), exist_ok=True)
    os.makedirs(os.path.join(out_root, "weapons"), exist_ok=True)
    os.makedirs(os.path.join(out_root, "creatures"), exist_ok=True)
    os.makedirs(os.path.join(out_root, "props"), exist_ok=True)

    props_only = "--props-only" in sys.argv
    characters_only = "--characters-only" in sys.argv
    creatures_only = "--creatures-only" in sys.argv
    build_chars = characters_only or (not props_only and not creatures_only)
    build_creatures = creatures_only or (not props_only and not characters_only)
    build_props = props_only or (not characters_only and not creatures_only)

    humanoid_results = {}
    creature_results = {}
    prop_results = {}
    if build_chars:
        print("[Forge] Building modular humanoid rigs & attachment kits...")
        humanoid_results = build_all_humanoid_assets(out_root)

    if build_creatures:
        print("[Forge] Building biomechanically rigged creature packs...")
        creature_results = build_all_creature_assets(out_root)

    if build_props:
        print("[Forge] Building sculpted biome prop kits & interactables...")
        prop_results = build_all_prop_assets(out_root)

    manifest_path = os.path.join(out_root, "manifest.json")
    packs: Dict[str, Dict[str, str]] = {
        "characters": {},
        "creatures": {},
        "weapons": {},
        "props": {},
    }
    manifest: Dict[str, Any] = {
        "version": 1,
        "description": "Infinity World static 3D GLB asset manifest (Vercel CDN ready). Drop custom rigged .glb replacements into /assets/overrides/ and register them below.",
        "overrides": {},
        "packs": packs,
    }
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                existing = json.load(f)
            if isinstance(existing, dict):
                if isinstance(existing.get("overrides"), dict):
                    manifest["overrides"] = existing["overrides"]
                existing_packs = existing.get("packs")
                if isinstance(existing_packs, dict):
                    for cat in ("characters", "creatures", "weapons", "props"):
                        if isinstance(existing_packs.get(cat), dict):
                            packs[cat] = existing_packs[cat]
        except Exception as exc:
            print(f"[Forge] Warning: could not parse existing manifest.json ({exc}); recreating cleanly.")

    if build_chars:
        characters_pack: Dict[str, str] = {}
        weapons_pack: Dict[str, str] = {}
        for key, (rel_url, byte_size) in sorted(humanoid_results.items()):
            if key.endswith("_kit"):
                weapons_pack[key] = rel_url
            else:
                characters_pack[key] = rel_url
            print(f"  [HUMANOID] {key:<28} -> {rel_url} ({byte_size / 1024:.1f} KB)")
        packs["characters"] = characters_pack
        packs["weapons"] = weapons_pack

    if build_creatures:
        creatures_pack: Dict[str, str] = {}
        for key, (rel_url, byte_size) in sorted(creature_results.items()):
            creatures_pack[key] = rel_url
            print(f"  [CREATURE] {key:<28} -> {rel_url} ({byte_size / 1024:.1f} KB)")
        packs["creatures"] = creatures_pack

    if build_props:
        props_pack: Dict[str, str] = dict(packs.get("props", {}))
        for key, (rel_url, byte_size) in sorted(prop_results.items()):
            props_pack[key] = rel_url
            print(f"  [PROP]     {key:<28} -> {rel_url} ({byte_size / 1024:.1f} KB)")
        packs["props"] = dict(sorted(props_pack.items()))

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    all_entries = list(humanoid_results.items()) + list(creature_results.items()) + list(prop_results.items())
    total_bytes = sum(sz for _, (_, sz) in all_entries)
    total_files = len(all_entries)
    print(f"[Forge] Wrote {total_files} Draco GLBs ({total_bytes / 1024:.1f} KB total) + updated {manifest_path}")


if __name__ == "__main__":
    main()

