#!/usr/bin/env python3
"""
Cross-platform Unreal Engine 5.9 Packaging Helper for Infinity World (Mac & Windows).

Wraps RunUAT.sh (macOS) / RunUAT.bat (Windows) BuildCookRun to produce a
distributable standalone game build under dist_ue5/<Platform>/ along with the
local AI DM + free TTS server companion instructions.
"""

from __future__ import annotations

import argparse
import os
import platform
import shutil
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
UPROJECT_PATH = os.path.join(REPO_ROOT, "unreal_project", "InfinityWorldUE", "InfinityWorldUE.uproject")


def detect_run_uat(engine_root: str | None = None) -> str:
    is_win = platform.system().lower().startswith("win")
    candidates = []
    if engine_root:
        candidates.append(engine_root)
    if os.environ.get("UE_ENGINE_DIR"):
        candidates.append(os.environ["UE_ENGINE_DIR"])
    if is_win:
        candidates.extend([
            r"C:\Program Files\Epic Games\UE_5.9",
            r"C:\Program Files\Epic Games\UE_5.5",
        ])
        rel_uat = os.path.join("Engine", "Build", "BatchFiles", "RunUAT.bat")
    else:
        candidates.extend([
            "/Users/Shared/Epic Games/UE_5.9",
            "/Users/Shared/Epic Games/UE_5.5",
        ])
        rel_uat = os.path.join("Engine", "Build", "BatchFiles", "RunUAT.sh")

    for root in candidates:
        full = os.path.join(root, rel_uat)
        if os.path.exists(full):
            return full
    # Fallback preview path for cross-platform dry runs
    return os.path.join(candidates[0], rel_uat)


def build_uat_command(
    uat_path: str,
    target_platform: str,
    config: str,
    archive_dir: str,
) -> list[str]:
    return [
        uat_path,
        "BuildCookRun",
        f"-project={UPROJECT_PATH}",
        "-noP4",
        f"-platform={target_platform}",
        f"-clientconfig={config}",
        "-cook",
        "-allmaps",
        "-build",
        "-stage",
        "-pak",
        "-archive",
        f"-archivedirectory={archive_dir}",
        "-utf8output",
    ]


def copy_server_companion(archive_dir: str) -> None:
    companion_dir = os.path.join(archive_dir, "InfinityWorldServer")
    os.makedirs(companion_dir, exist_ok=True)
    for fname in ("package.json", "package-lock.json", ".env.example"):
        src = os.path.join(REPO_ROOT, fname)
        if os.path.isfile(src):
            shutil.copy2(src, os.path.join(companion_dir, fname))
    for folder in ("server", "shared"):
        src_dir = os.path.join(REPO_ROOT, folder)
        dst_dir = os.path.join(companion_dir, folder)
        if os.path.isdir(src_dir):
            shutil.copytree(src_dir, dst_dir, dirs_exist_ok=True)


def main() -> int:
    default_plat = "Win64" if platform.system().lower().startswith("win") else "Mac"
    parser = argparse.ArgumentParser(description="Package Infinity World UE 5.9 for Mac or Windows.")
    parser.add_argument("--platform", choices=["Mac", "Win64"], default=default_plat, help="Target platform")
    parser.add_argument("--config", choices=["Development", "Shipping"], default="Development", help="Build config")
    parser.add_argument("--engine-dir", default="", help="Optional Unreal Engine install root")
    parser.add_argument("--output", default="", help="Archive output directory")
    parser.add_argument("--dry-run", action="store_true", help="Print UAT command without running cook")
    args = parser.parse_args()

    archive_dir = os.path.abspath(args.output or os.path.join(REPO_ROOT, "dist_ue5", args.platform))
    uat_path = detect_run_uat(args.engine_dir or None)
    cmd = build_uat_command(uat_path, args.platform, args.config, archive_dir)

    print(f"[Package] Platform={args.platform} Config={args.config}")
    print(f"[Package] Project={UPROJECT_PATH}")
    print(f"[Package] Archive={archive_dir}")
    print("[Package] Command:", " ".join(cmd))

    if args.dry_run:
        return 0

    if not os.path.exists(uat_path):
        print(f"[Package Error] RunUAT not found at {uat_path}. Pass --engine-dir.", file=sys.stderr)
        return 1

    os.makedirs(archive_dir, exist_ok=True)
    proc = subprocess.run(cmd, cwd=REPO_ROOT)
    if proc.returncode == 0:
        copy_server_companion(archive_dir)
        print(f"[Package Complete] Packaged build + AI server companion ready in {archive_dir}")
    return proc.returncode


if __name__ == "__main__":
    raise SystemExit(main())
