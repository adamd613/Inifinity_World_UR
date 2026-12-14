#!/usr/bin/env python3
"""
Procedural $0 Dark Fantasy SFX Generator (48 kHz, 16-bit Mono PCM WAV)
Generates 11 crisp Baldur's Gate-inspired sound effects into public/audio/sfx/
using pure Python standard library (zero external dependencies).
"""

import math
import os
import random
import struct
import wave

SAMPLE_RATE = 48000
MAX_AMP = 32767.0


def _write_wav(path: str, samples: list[float], peak_db: float = -3.0) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    peak = max((abs(s) for s in samples), default=1e-6)
    if peak < 1e-6:
        peak = 1.0
    target_linear = 10.0 ** (peak_db / 20.0)
    scale = (target_linear * MAX_AMP) / peak

    pcm = bytearray()
    for s in samples:
        v = int(max(-32767, min(32767, round(s * scale))))
        pcm += struct.pack("<h", v)

    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(bytes(pcm))


def _env_ar(t: float, attack: float, decay: float, power: float = 1.0) -> float:
    if t < 0.0:
        return 0.0
    if t < attack:
        return (t / max(1e-5, attack)) ** 0.7
    rem = max(0.0, t - attack)
    return math.exp(-rem / max(1e-5, decay)) ** power


def _lp_noise(n_samples: int, cutoff_alpha: float, seed: int) -> list[float]:
    rng = random.Random(seed)
    out = [0.0] * n_samples
    prev = 0.0
    for i in range(n_samples):
        x = rng.uniform(-1.0, 1.0)
        prev = prev + cutoff_alpha * (x - prev)
        out[i] = prev
    return out


def _hp_filter(samples: list[float], alpha: float) -> list[float]:
    out = [0.0] * len(samples)
    prev_x = 0.0
    prev_y = 0.0
    for i, x in enumerate(samples):
        y = alpha * (prev_y + x - prev_x)
        out[i] = y
        prev_x = x
        prev_y = y
    return out


def gen_footstep() -> list[float]:
    dur = 0.19
    n = int(dur * SAMPLE_RATE)
    noise = _hp_filter(_lp_noise(n, 0.35, 101), 0.75)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        # Heel thud + stone grit
        f_thud = 115.0 * math.exp(-t * 28.0) + 46.0
        thud = math.sin(2.0 * math.pi * f_thud * t) * _env_ar(t, 0.004, 0.032)
        grit = noise[i] * _env_ar(t - 0.015, 0.005, 0.045)
        out[i] = 0.75 * thud + 0.45 * grit
    return out


def gen_sword_swing() -> list[float]:
    dur = 0.28
    n = int(dur * SAMPLE_RATE)
    raw_noise = _lp_noise(n, 0.55, 202)
    filtered = _hp_filter(raw_noise, 0.86)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        whoosh_env = math.sin(math.pi * min(1.0, t / 0.22)) ** 1.4
        f_ring = 980.0 - 420.0 * (t / dur)
        ring = math.sin(2.0 * math.pi * f_ring * t) * _env_ar(t, 0.015, 0.075)
        out[i] = 0.85 * filtered[i] * whoosh_env + 0.22 * ring
    return out


def gen_hit_impact() -> list[float]:
    dur = 0.34
    n = int(dur * SAMPLE_RATE)
    crunch = _lp_noise(n, 0.48, 303)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        f_sub = 175.0 * math.exp(-t * 24.0) + 42.0
        sub = math.sin(2.0 * math.pi * f_sub * t) * _env_ar(t, 0.002, 0.065)
        clang = (
            math.sin(2.0 * math.pi * 640.0 * t)
            + 0.6 * math.sin(2.0 * math.pi * 1190.0 * t)
        ) * _env_ar(t, 0.002, 0.045)
        snap = crunch[i] * _env_ar(t, 0.001, 0.055)
        out[i] = 0.85 * sub + 0.55 * snap + 0.30 * clang
    return out


def gen_spell_cast() -> list[float]:
    dur = 0.55
    n = int(dur * SAMPLE_RATE)
    shimmer_noise = _hp_filter(_lp_noise(n, 0.62, 404), 0.90)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        env = _env_ar(t, 0.07, 0.20)
        sweep = 260.0 + 520.0 * ((t / dur) ** 1.3)
        vib = 1.0 + 0.02 * math.sin(2.0 * math.pi * 6.5 * t)
        tone = (
            0.55 * math.sin(2.0 * math.pi * sweep * vib * t)
            + 0.35 * math.sin(2.0 * math.pi * (sweep * 1.498) * t)
            + 0.20 * math.sin(2.0 * math.pi * (sweep * 2.0) * t)
        )
        out[i] = (tone + 0.35 * shimmer_noise[i]) * env
    return out


def gen_spell_impact() -> list[float]:
    dur = 0.62
    n = int(dur * SAMPLE_RATE)
    crackle = _lp_noise(n, 0.42, 505)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        f_boom = 140.0 * math.exp(-t * 14.0) + 38.0
        boom = math.sin(2.0 * math.pi * f_boom * t) * _env_ar(t, 0.004, 0.14)
        arc = math.sin(2.0 * math.pi * (520.0 * math.exp(-t * 4.0) + 180.0) * t) * _env_ar(t, 0.005, 0.16)
        tail = crackle[i] * _env_ar(t, 0.006, 0.18)
        out[i] = 0.80 * boom + 0.45 * arc + 0.50 * tail
    return out


def gen_heal_chime() -> list[float]:
    dur = 0.78
    n = int(dur * SAMPLE_RATE)
    notes = [587.33, 739.99, 880.00, 1174.66]  # D5 major luminous triad + octave
    out = [0.0] * n
    for idx, freq in enumerate(notes):
        onset = idx * 0.065
        for i in range(n):
            t = i / SAMPLE_RATE - onset
            if t <= 0.0:
                continue
            env = _env_ar(t, 0.008, 0.24)
            bell = (
                0.70 * math.sin(2.0 * math.pi * freq * t)
                + 0.25 * math.sin(2.0 * math.pi * freq * 2.0 * t)
                + 0.10 * math.sin(2.0 * math.pi * freq * 3.01 * t)
            )
            out[i] += bell * env * 0.35
    return out


def gen_dice_roll() -> list[float]:
    dur = 0.52
    n = int(dur * SAMPLE_RATE)
    noise = _lp_noise(n, 0.60, 707)
    out = [0.0] * n
    taps = [0.015, 0.075, 0.130, 0.195, 0.265, 0.345, 0.420]
    for k, tap_t in enumerate(taps):
        tap_amp = 0.9 - 0.08 * k
        f_clack = 460.0 + (k % 3) * 145.0
        for i in range(n):
            t = i / SAMPLE_RATE - tap_t
            if t < 0.0 or t > 0.055:
                continue
            env = _env_ar(t, 0.001, 0.011)
            clack = (
                0.65 * math.sin(2.0 * math.pi * f_clack * t)
                + 0.45 * math.sin(2.0 * math.pi * (f_clack * 2.18) * t)
                + 0.35 * noise[i]
            )
            out[i] += clack * env * tap_amp
    return out


def gen_dice_success() -> list[float]:
    dur = 0.58
    n = int(dur * SAMPLE_RATE)
    chords = [(0.0, 523.25), (0.09, 659.25), (0.17, 783.99)]  # C5 - E5 - G5
    out = [0.0] * n
    for onset, freq in chords:
        for i in range(n):
            t = i / SAMPLE_RATE - onset
            if t <= 0.0:
                continue
            env = _env_ar(t, 0.006, 0.18)
            warm = (
                0.70 * math.sin(2.0 * math.pi * freq * t)
                + 0.25 * math.sin(2.0 * math.pi * freq * 1.5 * t)
                + 0.15 * math.sin(2.0 * math.pi * freq * 2.0 * t)
            )
            out[i] += warm * env * 0.42
    return out


def gen_dice_fail() -> list[float]:
    dur = 0.56
    n = int(dur * SAMPLE_RATE)
    out = [0.0] * n
    notes = [(0.0, 220.0), (0.13, 185.0)]  # A3 -> F#3 moody descent
    for onset, freq in notes:
        for i in range(n):
            t = i / SAMPLE_RATE - onset
            if t <= 0.0:
                continue
            env = _env_ar(t, 0.008, 0.16)
            toll = (
                0.75 * math.sin(2.0 * math.pi * freq * t)
                + 0.35 * math.sin(2.0 * math.pi * freq * 0.5 * t)
                + 0.15 * math.sin(2.0 * math.pi * freq * 1.414 * t)
            )
            out[i] += toll * env * 0.5
    return out


def gen_rest_campfire() -> list[float]:
    dur = 0.90
    n = int(dur * SAMPLE_RATE)
    crackle_raw = _hp_filter(_lp_noise(n, 0.65, 909), 0.78)
    rng = random.Random(910)
    out = [0.0] * n
    pops = [rng.uniform(0.05, 0.75) for _ in range(9)]
    for i in range(n):
        t = i / SAMPLE_RATE
        pad_env = math.sin(math.pi * min(1.0, t / dur)) ** 1.1
        # Warm D minor 9 hearth chord
        pad = (
            0.40 * math.sin(2.0 * math.pi * 146.83 * t)
            + 0.30 * math.sin(2.0 * math.pi * 220.00 * t)
            + 0.22 * math.sin(2.0 * math.pi * 261.63 * t)
            + 0.15 * math.sin(2.0 * math.pi * 329.63 * t)
        ) * pad_env
        ember = crackle_raw[i] * 0.12 * pad_env
        for p in pops:
            dt = t - p
            if 0.0 <= dt < 0.018:
                ember += 0.35 * crackle_raw[i] * math.exp(-dt * 240.0)
        out[i] = pad + ember
    return out


def gen_ui_click() -> list[float]:
    dur = 0.09
    n = int(dur * SAMPLE_RATE)
    noise = _hp_filter(_lp_noise(n, 0.75, 1111), 0.85)
    out = [0.0] * n
    for i in range(n):
        t = i / SAMPLE_RATE
        env = _env_ar(t, 0.001, 0.016)
        tick = math.sin(2.0 * math.pi * 920.0 * t) + 0.4 * math.sin(2.0 * math.pi * 1680.0 * t)
        out[i] = (0.70 * tick + 0.35 * noise[i]) * env
    return out


def main() -> None:
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    sfx_dir = os.path.join(repo_root, "public", "audio", "sfx")

    specs = [
        ("SFX_Footstep.wav", gen_footstep, -6.0),
        ("SFX_SwordSwing.wav", gen_sword_swing, -5.0),
        ("SFX_HitImpact.wav", gen_hit_impact, -3.0),
        ("SFX_SpellCast.wav", gen_spell_cast, -4.5),
        ("SFX_SpellImpact.wav", gen_spell_impact, -3.0),
        ("SFX_HealChime.wav", gen_heal_chime, -4.5),
        ("SFX_DiceRoll.wav", gen_dice_roll, -4.0),
        ("SFX_DiceSuccess.wav", gen_dice_success, -4.0),
        ("SFX_DiceFail.wav", gen_dice_fail, -4.0),
        ("SFX_RestCampfire.wav", gen_rest_campfire, -5.5),
        ("SFX_UiClick.wav", gen_ui_click, -7.0),
    ]

    for fname, fn, db in specs:
        out_path = os.path.join(sfx_dir, fname)
        _write_wav(out_path, fn(), peak_db=db)
        print(f"Generated {out_path} ({os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    main()
