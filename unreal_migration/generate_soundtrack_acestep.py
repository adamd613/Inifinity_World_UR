#!/usr/bin/env python3
"""
Local $0 MIT-licensed Dark Fantasy RPG Soundtrack Generator using ACE-Step 1.5 (MLX/MPS).
Generates 7 seamless instrumental tracks (44.1kHz PCM16 WAV + 192kbps MP3) into:
  public/audio/soundtrack/
"""

from __future__ import annotations

import os
import subprocess
import sys
import time

for _p in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
    os.environ.pop(_p, None)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
ACESTEP_ROOT = os.path.join(SCRIPT_DIR, "ace_step_15")
CHECKPOINT_DIR = os.path.join(ACESTEP_ROOT, "checkpoints")
RAW_DIR = os.path.join(ACESTEP_ROOT, "output", "infinity_world_raw")
OUT_DIR = os.path.join(REPO_ROOT, "public", "audio", "soundtrack")

sys.path.insert(0, ACESTEP_ROOT)

from loguru import logger
from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import GenerationParams, GenerationConfig, generate_music


TRACKS = [
    {
        "key": "01_main_theme",
        "caption": "Epic dark fantasy orchestral RPG main theme, haunting solo cello, ethereal wordless choir, Celtic harp arpeggios, warm French horn and low brass swell, Baldur's Gate 3 Borislav Slavov cinematic atmosphere, wide reverb, instrumental",
        "bpm": 82,
        "keyscale": "D minor",
        "duration": 60,
        "seed": 101,
    },
    {
        "key": "02_sunken_crypt",
        "caption": "Dark gothic dungeon exploration ambient orchestral soundtrack, deep contrabass drone, distant cathedral pipe organ chords, eerie echoing bowed cello harmonics, ancient subterranean tomb mystery, slow solemn pulse, instrumental",
        "bpm": 68,
        "keyscale": "C minor",
        "duration": 60,
        "seed": 202,
    },
    {
        "key": "03_tavern_camp",
        "caption": "Medieval dark fantasy tavern and campfire ballad, warm acoustic lute fingerpicking, expressive folk fiddle, soft bodhran frame drum rhythm, cozy hearth atmosphere with bittersweet nostalgic undertones, instrumental",
        "bpm": 96,
        "keyscale": "G minor",
        "duration": 55,
        "seed": 303,
    },
    {
        "key": "04_whispering_woods",
        "caption": "Mystical ancient enchanted forest RPG exploration music, airy wooden alto flute, shimmering plucked Celtic harp, soft sustained chamber strings, melancholic wonder and hidden danger beneath twilight canopy, instrumental",
        "bpm": 76,
        "keyscale": "E minor",
        "duration": 55,
        "seed": 404,
    },
    {
        "key": "05_abyssal_court",
        "caption": "Gothic vampire cathedral and eldritch abyssal rift soundtrack, dark baroque harpsichord, brooding minor string ostinato, ghostly wordless choir pads, tense arcane mystery, instrumental",
        "bpm": 88,
        "keyscale": "F# minor",
        "duration": 55,
        "seed": 505,
    },
    {
        "key": "06_tactical_combat",
        "caption": "Intense dark fantasy tactical RPG turn-based battle music, thunderous tribal war drums, aggressive staccato cello and viola ostinato, heroic French horns, urgent driving dark orchestral energy, seamless combat loop, instrumental",
        "bpm": 124,
        "keyscale": "D minor",
        "duration": 55,
        "seed": 606,
    },
    {
        "key": "07_boss_battle",
        "caption": "Colossal dark fantasy RPG boss battle orchestral theme, massive taiko percussion hits, soaring tragic epic wordless choir, blazing brass fanfare, dramatic cathedral pipe organ, high stakes climax, instrumental",
        "bpm": 134,
        "keyscale": "C minor",
        "duration": 60,
        "seed": 707,
    },
]


def _postprocess_audio(src_path: str, out_wav: str, out_mp3: str, target_dur: int) -> None:
    fade_out_start = max(2.0, float(target_dur) - 1.8)
    af = f"afade=t=in:st=0:d=1.2,afade=t=out:st={fade_out_start:.2f}:d=1.8,loudnorm=I=-16:TP=-1.5:LRA=11"
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", src_path,
            "-t", str(target_dur),
            "-af", af,
            "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
            out_wav,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", out_wav,
            "-codec:a", "libmp3lame", "-b:a", "192k",
            out_mp3,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def main() -> None:
    os.makedirs(RAW_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)

    pending = [
        t for t in TRACKS
        if not (
            os.path.exists(os.path.join(OUT_DIR, f"{t['key']}.wav"))
            and os.path.getsize(os.path.join(OUT_DIR, f"{t['key']}.wav")) > 100_000
            and os.path.exists(os.path.join(OUT_DIR, f"{t['key']}.mp3"))
        )
    ]
    if not pending:
        logger.info("All 7 soundtrack tracks already present in {}", OUT_DIR)
        return

    logger.info("Initializing ACE-Step 1.5 DiT (turbo)...")
    t0 = time.time()
    dit_handler = AceStepHandler()
    status_msg, success = dit_handler.initialize_service(
        project_root=ACESTEP_ROOT,
        config_path="acestep-v15-turbo",
        device="auto",
        offload_to_cpu=False,
    )
    if not success:
        logger.error(f"DiT init failed: {status_msg}")
        sys.exit(1)
    logger.info(f"DiT ready in {time.time() - t0:.1f}s")

    logger.info("Initializing ACE-Step 1.5 LLM (1.7B, MLX)...")
    t0 = time.time()
    llm_handler = LLMHandler()
    status_msg, success = llm_handler.initialize(
        checkpoint_dir=CHECKPOINT_DIR,
        lm_model_path="acestep-5Hz-lm-1.7B",
        backend="mlx",
        device="auto",
        offload_to_cpu=False,
        dtype=None,
    )
    if not success:
        logger.error(f"LLM init failed: {status_msg}")
        sys.exit(1)
    logger.info(f"LLM ready in {time.time() - t0:.1f}s")

    for idx, tr in enumerate(pending, start=1):
        key = tr["key"]
        logger.info(f"[{idx}/{len(pending)}] Generating {key} ({tr['duration']}s)...")
        params = GenerationParams(
            task_type="text2music",
            thinking=True,
            caption=tr["caption"],
            lyrics="[Instrumental]",
            instrumental=True,
            bpm=tr["bpm"],
            keyscale=tr["keyscale"],
            timesignature="4/4",
            vocal_language="en",
            duration=tr["duration"],
            inference_steps=8,
            guidance_scale=1.0,
            seed=tr["seed"],
        )
        config = GenerationConfig(batch_size=1, audio_format="wav", use_random_seed=False, seeds=[tr["seed"]])
        t_track = time.time()
        result = generate_music(dit_handler, llm_handler, params=params, config=config, save_dir=RAW_DIR)
        if not result.success or not result.audios:
            logger.error(f"Failed generating {key}: {result.status_message}")
            sys.exit(1)
        raw_path = result.audios[0].get("path")
        if not raw_path or not os.path.exists(raw_path):
            logger.error(f"Missing audio file output for {key}")
            sys.exit(1)
        out_wav = os.path.join(OUT_DIR, f"{key}.wav")
        out_mp3 = os.path.join(OUT_DIR, f"{key}.mp3")
        _postprocess_audio(raw_path, out_wav, out_mp3, tr["duration"])
        logger.info(f"Saved {key}.wav + .mp3 in {time.time() - t_track:.1f}s")

    logger.info("All 7 dark fantasy soundtrack tracks generated successfully!")


if __name__ == "__main__":
    main()
