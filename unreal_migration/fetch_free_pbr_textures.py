#!/usr/bin/env python3
"""
Downloads 100% Free CC0 (Public Domain) 1K PBR Texture Sets (Diffuse + Normal + Roughness)
from Poly Haven's public API for Infinity World's Unreal Engine 5 biome materials.

Zero accounts, zero API keys, $0 forever.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.request
from typing import Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
BIOME_TEX_ROOT = os.path.join(
    REPO_ROOT, "unreal_project", "InfinityWorldUE", "Content", "InfinityWorld", "Textures", "Biomes"
)

BIOME_CANDIDATES: Dict[str, List[str]] = {
    "crypt_floor": ["cobblestone_floor_08", "cobblestone_floor_01", "stone_tiles_02", "mossy_cobblestone"],
    "crypt_wall": ["medieval_blocks_05", "castle_wall_slates", "stone_wall", "rough_block_wall"],
    "wood_floor": ["dark_wood", "wood_planks", "wooden_planks", "weathered_brown_planks"],
    "forest_ground": ["forest_ground_04", "mossy_cobblestone", "leaves_forest_ground", "forest_floor"],
    "abyss_floor": ["rock_face_03", "rock_boulder_dry", "dark_brick_wall", "cracked_concrete_wall"],
}

HEADERS = {"User-Agent": "InfinityWorldUE5/1.0 (+https://github.com/infinity-world)"}


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_file(url: str, dest: str) -> None:
    if os.path.exists(dest) and os.path.getsize(dest) > 4096:
        return
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=45) as resp:
        data = resp.read()
    with open(dest, "wb") as f:
        f.write(data)


def pick_map_entry(files_json: dict, map_keys: List[str]) -> Optional[Tuple[str, str]]:
    for key in map_keys:
        entry = files_json.get(key)
        if not isinstance(entry, dict):
            continue
        res_block = entry.get("1k") or entry.get("2k")
        if not isinstance(res_block, dict):
            continue
        for fmt in ("png", "jpg"):
            fmt_block = res_block.get(fmt)
            if isinstance(fmt_block, dict) and fmt_block.get("url"):
                return fmt_block["url"], fmt
    return None


def main() -> int:
    os.makedirs(BIOME_TEX_ROOT, exist_ok=True)
    ok_biomes = 0

    for biome, slugs in BIOME_CANDIDATES.items():
        biome_dir = os.path.join(BIOME_TEX_ROOT, biome)
        downloaded_for_biome = False

        for slug in slugs:
            try:
                files_json = fetch_json(f"https://api.polyhaven.com/files/{slug}")
            except Exception as exc:
                print(f"[PolyHaven] {biome}: '{slug}' unavailable ({exc}), trying next...")
                continue

            diff = pick_map_entry(files_json, ["Diffuse", "diffuse", "col", "Albedo"])
            nor = pick_map_entry(files_json, ["nor_dx", "nor_gl", "Normal"])
            rough = pick_map_entry(files_json, ["Rough", "roughness", "rough_ao"])

            if not (diff and nor and rough):
                print(f"[PolyHaven] {biome}: '{slug}' missing diff/nor/rough 1k maps, trying next...")
                continue

            maps = {
                f"T_{biome}_diff.{diff[1]}": diff[0],
                f"T_{biome}_nor.{nor[1]}": nor[0],
                f"T_{biome}_rough.{rough[1]}": rough[0],
            }
            for fname, url in maps.items():
                dest = os.path.join(biome_dir, fname)
                download_file(url, dest)
                size_kb = os.path.getsize(dest) / 1024.0
                print(f"[PolyHaven OK] {biome}/{fname} ({size_kb:.0f} KB from '{slug}')")

            downloaded_for_biome = True
            ok_biomes += 1
            break

        if not downloaded_for_biome:
            print(f"[PolyHaven Warning] Could not download PBR maps for {biome}", file=sys.stderr)

    print(f"[Summary] Downloaded CC0 PBR map sets for {ok_biomes}/{len(BIOME_CANDIDATES)} biomes.")
    return 0 if ok_biomes >= 2 else 1


if __name__ == "__main__":
    sys.exit(main())
