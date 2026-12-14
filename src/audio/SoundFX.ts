/**
 * Infinity World — Layered Spatial Web Audio Foley & Spell Sound Engine
 * Routed through AudioMixer for per-bus EQ, stereo panning, dynamics compression, and biome reverb.
 */
import type { Theme } from '../../shared/types'
import { audioMixer } from './AudioMixer'
import type { FootstepMaterial } from '../engine/WorldRenderer'

class SoundFXManager {
  public get enabled(): boolean {
    const cfg = audioMixer.getConfig()
    return cfg.masterEnabled && cfg.sfxEnabled
  }

  public set enabled(val: boolean) {
    audioMixer.updateConfig({ sfxEnabled: Boolean(val) })
  }

  public get volume(): number {
    return audioMixer.getConfig().sfxVolume
  }

  public set volume(val: number) {
    audioMixer.updateConfig({ sfxVolume: val })
  }

  public setVolume(vol: number): void {
    audioMixer.updateConfig({ sfxVolume: Math.max(0, Math.min(1, vol)) })
  }

  public setAcousticProfile(theme?: Theme): void {
    audioMixer.setAcousticProfile(theme)
  }

  private ready(pan?: number): { ctx: AudioContext; now: number; pan: number } | null {
    if (!this.enabled) return null
    const ctx = audioMixer.ensureUnlocked()
    if (!ctx) return null
    return { ctx, now: ctx.currentTime, pan: pan ?? 0 }
  }

  private jitter(base: number, pct = 0.06): number {
    return base * (1 + (Math.random() * 2 - 1) * pct)
  }

  private playTone(
    ctx: AudioContext,
    start: number,
    dur: number,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    peakGain: number,
    options?: { pan?: number; reverbSend?: number; attack?: number; filterHz?: number }
  ): void {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(Math.max(20, freqStart), start)
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + dur)
    }
    const atk = options?.attack ?? 0.005
    g.gain.setValueAtTime(0.0001, start)
    g.gain.linearRampToValueAtTime(peakGain, start + atk)
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur)

    if (options?.filterHz) {
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = options.filterHz
      osc.connect(lp)
      lp.connect(g)
    } else {
      osc.connect(g)
    }

    audioMixer.connectSfxNode(g, { pan: options?.pan, reverbSend: options?.reverbSend })
    osc.start(start)
    osc.stop(start + dur + 0.02)
  }

  private playNoise(
    ctx: AudioContext,
    start: number,
    dur: number,
    kind: 'white' | 'pink' | 'brown',
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    peakGain: number,
    options?: { pan?: number; reverbSend?: number; q?: number; attack?: number }
  ): void {
    const buf = audioMixer.getNoiseBuffer(kind, Math.max(0.5, dur + 0.1))
    if (!buf) return
    const src = ctx.createBufferSource()
    src.buffer = buf

    const filter = ctx.createBiquadFilter()
    filter.type = filterType
    filter.frequency.setValueAtTime(Math.max(30, freqStart), start)
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), start + dur)
    }
    if (options?.q) filter.Q.value = options.q

    const g = ctx.createGain()
    const atk = options?.attack ?? 0.006
    g.gain.setValueAtTime(0.0001, start)
    g.gain.linearRampToValueAtTime(peakGain, start + atk)
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur)

    src.connect(filter)
    filter.connect(g)
    audioMixer.connectSfxNode(g, { pan: options?.pan, reverbSend: options?.reverbSend })
    src.start(start)
    src.stop(start + dur + 0.02)
  }

  /** Subtle parchment/wooden UI tap */
  public playClick(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.045, 'triangle', this.jitter(360), 150, 0.16, { reverbSend: 0.08 })
    this.playNoise(r.ctx, r.now, 0.025, 'pink', 'bandpass', 1400, 900, 0.08, { reverbSend: 0.05 })
  }

  /** Polyhedral dice rattle across wooden tray */
  public playDiceRoll(): void {
    const r = this.ready()
    if (!r) return
    for (let i = 0; i < 5; i++) {
      const t = r.now + i * 0.055 + Math.random() * 0.018
      const f = 380 + Math.random() * 420
      this.playTone(r.ctx, t, 0.04, 'triangle', f, f * 0.48, 0.16, { reverbSend: 0.22 })
      this.playNoise(r.ctx, t, 0.025, 'white', 'bandpass', 2200, 1400, 0.09, { reverbSend: 0.15 })
    }
  }

  /** Layered steel blade whoosh + metallic bite */
  public playSwordSlash(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playNoise(r.ctx, r.now, 0.16, 'pink', 'bandpass', 2800, 620, 0.34, { pan: r.pan, q: 1.2, reverbSend: 0.35 })
    this.playTone(r.ctx, r.now + 0.03, 0.12, 'sawtooth', this.jitter(520), 95, 0.22, { pan: r.pan, filterHz: 1400, reverbSend: 0.35 })
  }

  /** Fireball / Ember Bolt whoosh + low roar + crackle */
  public playFireSpell(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playNoise(r.ctx, r.now, 0.42, 'pink', 'lowpass', 340, 1750, 0.42, { pan: r.pan, attack: 0.03, reverbSend: 0.5 })
    this.playTone(r.ctx, r.now, 0.32, 'triangle', 150, 52, 0.28, { pan: r.pan, reverbSend: 0.4 })
  }

  /** Frost / Ice crystalline chime + crackle */
  public playFrostSpell(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    const freqs = [880, 1318.5, 1760, 2349]
    freqs.forEach((f, idx) => {
      this.playTone(r.ctx, r.now + idx * 0.02, 0.28, 'sine', this.jitter(f, 0.03), f * 1.35, 0.11, { pan: r.pan, reverbSend: 0.65 })
    })
    this.playNoise(r.ctx, r.now, 0.2, 'white', 'highpass', 3200, 5400, 0.16, { pan: r.pan, reverbSend: 0.5 })
  }

  /** Chain Lightning crackle & electric thunder snap */
  public playLightningSpell(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playNoise(r.ctx, r.now, 0.24, 'white', 'bandpass', 3600, 900, 0.42, { pan: r.pan, q: 1.6, reverbSend: 0.6 })
    this.playTone(r.ctx, r.now, 0.18, 'sawtooth', 980, 110, 0.22, { pan: r.pan, reverbSend: 0.55 })
    this.playTone(r.ctx, r.now + 0.04, 0.28, 'triangle', 140, 44, 0.3, { pan: r.pan, reverbSend: 0.5 })
  }

  /** Radiant Smite / Celestial chord swell */
  public playRadiantSpell(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    const freqs = [440, 554.37, 659.25, 880, 1318.5]
    freqs.forEach((f, idx) => {
      this.playTone(r.ctx, r.now + idx * 0.03, 0.55, 'sine', f, f * 1.01, 0.13, { pan: r.pan, attack: 0.03, reverbSend: 0.78 })
    })
  }

  /** Necrotic / Shadow drain low resonant sweep */
  public playNecroticSpell(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playTone(r.ctx, r.now, 0.45, 'sawtooth', 220, 62, 0.22, { pan: r.pan, filterHz: 650, reverbSend: 0.65 })
    this.playNoise(r.ctx, r.now, 0.38, 'brown', 'bandpass', 480, 190, 0.25, { pan: r.pan, reverbSend: 0.6 })
  }

  /** Eldritch Blast deep warped force pulse */
  public playEldritchSpell(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playTone(r.ctx, r.now, 0.26, 'sawtooth', 320, 72, 0.28, { pan: r.pan, filterHz: 980, reverbSend: 0.58 })
    this.playTone(r.ctx, r.now + 0.02, 0.22, 'sine', 640, 1280, 0.14, { pan: r.pan, reverbSend: 0.6 })
  }

  /** Psychic / Bardic shimmering dissonant warble */
  public playPsychicSpell(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playTone(r.ctx, r.now, 0.36, 'sine', 740, 520, 0.16, { pan: r.pan, reverbSend: 0.7 })
    this.playTone(r.ctx, r.now + 0.03, 0.36, 'triangle', 768, 540, 0.13, { pan: r.pan, reverbSend: 0.7 })
  }

  /** Healing harmonic chime */
  public playHeal(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    const notes = [392, 523.25, 659.25, 783.99]
    notes.forEach((f, idx) => {
      this.playTone(r.ctx, r.now + idx * 0.075, 0.48, 'sine', f, f, 0.15, { pan: r.pan, attack: 0.02, reverbSend: 0.68 })
    })
  }

  /** Potion gulp & cork pop */
  public playPotionDrink(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.06, 'sine', 240, 540, 0.18, { reverbSend: 0.2 })
    this.playTone(r.ctx, r.now + 0.09, 0.09, 'sine', 340, 620, 0.15, { reverbSend: 0.25 })
    this.playHeal()
  }

  /** Critical strike / heavy sub-bass + bright ring */
  public playCriticalHit(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playTone(r.ctx, r.now, 0.42, 'sawtooth', 155, 42, 0.42, { pan: r.pan, filterHz: 750, reverbSend: 0.5 })
    this.playNoise(r.ctx, r.now, 0.18, 'pink', 'bandpass', 1800, 420, 0.34, { pan: r.pan, reverbSend: 0.45 })
    this.playTone(r.ctx, r.now + 0.02, 0.6, 'sine', 987.77, 987.77, 0.24, { pan: r.pan, reverbSend: 0.72 })
  }

  /** Powder barrel or fireball explosion */
  public playExplosion(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playTone(r.ctx, r.now, 0.55, 'sine', 120, 28, 0.52, { pan: r.pan, reverbSend: 0.55 })
    this.playNoise(r.ctx, r.now, 0.65, 'brown', 'lowpass', 1600, 140, 0.52, { pan: r.pan, reverbSend: 0.6 })
  }

  /** Rolling distant storm thunder */
  public playThunder(): void {
    const r = this.ready()
    if (!r) return
    this.playNoise(r.ctx, r.now, 1.8, 'brown', 'lowpass', 360, 65, 0.42, { attack: 0.08, reverbSend: 0.75 })
    this.playTone(r.ctx, r.now + 0.06, 1.1, 'sine', 68, 32, 0.25, { attack: 0.05, reverbSend: 0.6 })
  }

  /** Chest open / discovery sound */
  public playChestOpen(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.24, 'sawtooth', 95, 165, 0.16, { filterHz: 520, reverbSend: 0.35 })
    for (let i = 0; i < 3; i++) {
      this.playTone(r.ctx, r.now + 0.16 + i * 0.05, 0.12, 'triangle', 2100 + Math.random() * 450, 2200, 0.14, { reverbSend: 0.45 })
    }
  }

  /** Crisp coin drop */
  public playCoin(): void {
    const r = this.ready()
    if (!r) return
    ;[1975, 2637, 3136].forEach((f, i) => {
      this.playTone(r.ctx, r.now + i * 0.04, 0.14, 'sine', this.jitter(f, 0.02), f, 0.15, { reverbSend: 0.38 })
    })
  }

  /** Turn indicator bell */
  public playTurnStart(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.38, 'sine', 587.33, 587.33, 0.22, { reverbSend: 0.55 })
    this.playTone(r.ctx, r.now, 0.28, 'triangle', 1174.66, 1174.66, 0.08, { reverbSend: 0.55 })
  }

  /** Javelin throw */
  public playJavelinThrow(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playNoise(r.ctx, r.now, 0.18, 'pink', 'bandpass', 1800, 480, 0.28, { pan: r.pan, reverbSend: 0.3 })
    this.playTone(r.ctx, r.now, 0.16, 'triangle', 520, 120, 0.22, { pan: r.pan, reverbSend: 0.28 })
  }

  /** Bow twang + arrow whistle */
  public playArrowShot(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playTone(r.ctx, r.now, 0.11, 'sawtooth', 780, 290, 0.2, { pan: r.pan, filterHz: 1800, reverbSend: 0.25 })
    this.playNoise(r.ctx, r.now + 0.02, 0.12, 'white', 'bandpass', 3200, 1600, 0.15, { pan: r.pan, q: 2.5, reverbSend: 0.25 })
  }

  /** Physical weapon impact */
  public playImpactHit(pan = 0): void {
    const r = this.ready(pan)
    if (!r) return
    this.playTone(r.ctx, r.now, 0.14, 'triangle', this.jitter(175), 42, 0.38, { pan: r.pan, reverbSend: 0.3 })
    this.playNoise(r.ctx, r.now, 0.08, 'brown', 'lowpass', 950, 220, 0.28, { pan: r.pan, reverbSend: 0.25 })
  }

  /** Athletic jump takeoff */
  public playJump(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.2, 'sine', 135, 320, 0.24, { reverbSend: 0.25 })
    this.playNoise(r.ctx, r.now, 0.16, 'pink', 'bandpass', 600, 1400, 0.14, { reverbSend: 0.2 })
  }

  /** Heavy landing thud */
  public playLand(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.18, 'triangle', 120, 36, 0.38, { reverbSend: 0.3 })
    this.playNoise(r.ctx, r.now, 0.12, 'brown', 'lowpass', 650, 150, 0.24, { reverbSend: 0.25 })
  }

  /** Surface-aware subtle footstep Foley */
  public playFootstep(material: FootstepMaterial = 'stone'): void {
    const r = this.ready()
    if (!r) return
    if (material === 'water') {
      this.playNoise(r.ctx, r.now, 0.11, 'pink', 'bandpass', this.jitter(1200, 0.15), 550, 0.14, { reverbSend: 0.35 })
    } else if (material === 'grass') {
      this.playNoise(r.ctx, r.now, 0.075, 'white', 'bandpass', this.jitter(2100, 0.14), 1200, 0.07, { reverbSend: 0.12 })
    } else if (material === 'snow' || material === 'sand') {
      this.playNoise(r.ctx, r.now, 0.085, 'pink', 'bandpass', this.jitter(1650, 0.12), 820, 0.09, { reverbSend: 0.15 })
    } else if (material === 'wood') {
      this.playTone(r.ctx, r.now, 0.05, 'triangle', this.jitter(145, 0.1), 65, 0.11, { reverbSend: 0.2 })
    } else if (material === 'metal') {
      this.playTone(r.ctx, r.now, 0.06, 'sine', this.jitter(420, 0.08), 190, 0.08, { reverbSend: 0.35 })
      this.playTone(r.ctx, r.now, 0.04, 'triangle', 135, 58, 0.09, { reverbSend: 0.25 })
    } else {
      // stone
      this.playTone(r.ctx, r.now, 0.045, 'sine', this.jitter(115, 0.12), 52, 0.08, { reverbSend: 0.28 })
      this.playNoise(r.ctx, r.now, 0.03, 'pink', 'bandpass', 1100, 700, 0.05, { reverbSend: 0.22 })
    }
  }

  /** Shadow vanish / invisibility */
  public playVanish(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.42, 'sawtooth', 220, 45, 0.26, { filterHz: 780, reverbSend: 0.6 })
    this.playTone(r.ctx, r.now + 0.04, 0.45, 'sine', 740, 370, 0.15, { reverbSend: 0.65 })
  }

  /** Stealth reveal shimmer */
  public playReveal(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.24, 'sine', 340, 680, 0.18, { reverbSend: 0.55 })
  }

  /** Dramatic BG3 Combat Alert sting */
  public playCombatAlert(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.48, 'triangle', 110, 36, 0.46, { reverbSend: 0.45 })
    this.playTone(r.ctx, r.now, 0.4, 'sawtooth', 261.63, 196, 0.2, { filterHz: 1100, reverbSend: 0.55 })
    this.playTone(r.ctx, r.now, 0.4, 'sawtooth', 369.99, 277, 0.2, { filterHz: 1100, reverbSend: 0.55 })
  }

  /** XP gain sparkle chime */
  public playXpGain(): void {
    const r = this.ready()
    if (!r) return
    ;[523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      this.playTone(r.ctx, r.now + idx * 0.075, 0.24, 'triangle', freq, freq * 1.02, 0.16, { reverbSend: 0.55 })
    })
  }

  /** Epic Level Up fanfare */
  public playLevelUp(): void {
    const r = this.ready()
    if (!r) return
    ;[349.23, 440.0, 523.25, 698.46].forEach((freq, idx) => {
      this.playTone(r.ctx, r.now + idx * 0.09, 0.9, 'sawtooth', freq, freq, 0.13, { attack: 0.08, filterHz: 1400, reverbSend: 0.68 })
    })
    ;[1046.5, 1318.51, 1567.98, 2093.0].forEach((freq, idx) => {
      this.playTone(r.ctx, r.now + 0.35 + idx * 0.08, 0.42, 'sine', freq, freq, 0.14, { reverbSend: 0.72 })
    })
  }

  // ── New Interactive World Foley ─────────────────────────────────────────

  public playStoneGrind(): void {
    const r = this.ready()
    if (!r) return
    this.playNoise(r.ctx, r.now, 0.36, 'brown', 'bandpass', 240, 140, 0.34, { q: 1.4, reverbSend: 0.5 })
    this.playTone(r.ctx, r.now, 0.3, 'sawtooth', 78, 54, 0.18, { filterHz: 260, reverbSend: 0.4 })
  }

  public playPressurePlate(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.1, 'triangle', 140, 62, 0.28, { reverbSend: 0.35 })
    this.playTone(r.ctx, r.now + 0.05, 0.08, 'sine', 520, 420, 0.14, { reverbSend: 0.35 })
  }

  public playChimeBell(pitchStep = 0): void {
    const r = this.ready()
    if (!r) return
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5]
    const f = scale[((pitchStep % scale.length) + scale.length) % scale.length]
    this.playTone(r.ctx, r.now, 0.95, 'sine', f, f, 0.24, { reverbSend: 0.82 })
    this.playTone(r.ctx, r.now, 0.55, 'triangle', f * 2.0, f * 2.0, 0.08, { reverbSend: 0.75 })
  }

  public playLeverClank(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.08, 'square', 220, 120, 0.16, { filterHz: 900, reverbSend: 0.38 })
    this.playTone(r.ctx, r.now + 0.07, 0.12, 'triangle', 480, 290, 0.18, { reverbSend: 0.42 })
  }

  public playDoorOpen(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.35, 'sawtooth', 85, 130, 0.16, { filterHz: 420, reverbSend: 0.48 })
    this.playNoise(r.ctx, r.now + 0.05, 0.25, 'brown', 'lowpass', 380, 180, 0.18, { reverbSend: 0.45 })
  }

  public playLockpick(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.04, 'sine', 1650, 1200, 0.14, { reverbSend: 0.25 })
    this.playTone(r.ctx, r.now + 0.07, 0.05, 'triangle', 2200, 1800, 0.16, { reverbSend: 0.3 })
  }

  public playPerceptionChime(): void {
    const r = this.ready()
    if (!r) return
    this.playTone(r.ctx, r.now, 0.35, 'sine', 783.99, 783.99, 0.15, { reverbSend: 0.65 })
    this.playTone(r.ctx, r.now + 0.09, 0.45, 'sine', 1174.66, 1174.66, 0.16, { reverbSend: 0.7 })
  }

  public playPuzzleSolved(): void {
    const r = this.ready()
    if (!r) return
    ;[440, 554.37, 659.25, 880, 1108.73].forEach((f, idx) => {
      this.playTone(r.ctx, r.now + idx * 0.08, 0.65, 'triangle', f, f, 0.16, { reverbSend: 0.75 })
    })
  }

  public playWaterDrain(): void {
    const r = this.ready()
    if (!r) return
    this.playNoise(r.ctx, r.now, 0.85, 'pink', 'bandpass', 1200, 260, 0.34, { reverbSend: 0.6 })
  }
}

export const soundFX = new SoundFXManager()
