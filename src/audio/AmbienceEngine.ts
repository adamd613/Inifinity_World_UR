import type { Theme, WeatherType } from '../../shared/types'
import { audioMixer, type AmbienceIntensity } from './AudioMixer'

export type AmbienceLayerKind =
  | 'forest_wind'
  | 'hearth_fire'
  | 'cavern_draft'
  | 'ocean_surf'
  | 'blizzard_wind'
  | 'magma_rumble'
  | 'astral_hum'
  | 'urban_rain'
  | 'steampunk_steam'
  | 'rain_patter'
  | 'storm_gale'
  | 'sandstorm_wind'

export type AmbienceSporadicKind =
  | 'bird_chirp'
  | 'water_drip'
  | 'fire_crackle'
  | 'timber_creak'
  | 'steam_hiss'
  | 'chime_sparkle'
  | 'distant_owl'
  | 'tavern_clink'
  | 'soft_wind_chime'

export interface AmbienceProfile {
  layers: Array<{ kind: AmbienceLayerKind; gain: number }>
  sporadic: AmbienceSporadicKind[]
}

export function resolveAmbienceProfile(theme: Theme, weather?: WeatherType, isCamp?: boolean): AmbienceProfile {
  const layers: AmbienceProfile['layers'] = []
  const sporadic: AmbienceSporadicKind[] = []

  if (isCamp) {
    layers.push({ kind: 'hearth_fire', gain: 0.2 }, { kind: 'forest_wind', gain: 0.11 })
    sporadic.push('fire_crackle', 'distant_owl')
  } else {
    switch (theme) {
      case 'tavern':
        layers.push({ kind: 'hearth_fire', gain: 0.19 })
        sporadic.push('fire_crackle', 'tavern_clink', 'timber_creak')
        break
      case 'forest':
      case 'plains':
        layers.push({ kind: 'forest_wind', gain: 0.16 })
        sporadic.push('bird_chirp', 'distant_owl')
        break
      case 'village':
        layers.push({ kind: 'forest_wind', gain: 0.14 })
        sporadic.push('bird_chirp', 'soft_wind_chime')
        break
      case 'dessert':
        layers.push({ kind: 'forest_wind', gain: 0.12 })
        sporadic.push('soft_wind_chime')
        break
      case 'swamp':
        layers.push({ kind: 'cavern_draft', gain: 0.16 })
        sporadic.push('water_drip', 'distant_owl')
        break
      case 'sewer':
      case 'crypt':
      case 'cavern':
        layers.push({ kind: 'cavern_draft', gain: 0.18 })
        sporadic.push('water_drip')
        break
      case 'ruins':
      case 'castle':
        layers.push({ kind: 'cavern_draft', gain: 0.14 })
        sporadic.push('timber_creak', 'soft_wind_chime')
        break
      case 'sanguine':
        layers.push({ kind: 'cavern_draft', gain: 0.15 })
        sporadic.push('timber_creak')
        break
      case 'ocean':
        layers.push({ kind: 'ocean_surf', gain: 0.22 })
        sporadic.push('timber_creak')
        break
      case 'island':
        layers.push({ kind: 'ocean_surf', gain: 0.2 })
        sporadic.push('bird_chirp')
        break
      case 'glacier':
        layers.push({ kind: 'blizzard_wind', gain: 0.17 })
        sporadic.push('soft_wind_chime')
        break
      case 'mountain':
      case 'sky':
        layers.push({ kind: 'blizzard_wind', gain: 0.14 })
        sporadic.push('soft_wind_chime')
        break
      case 'volcano':
      case 'abyssal':
        layers.push({ kind: 'magma_rumble', gain: 0.21 }, { kind: 'hearth_fire', gain: 0.11 })
        sporadic.push('fire_crackle')
        break
      case 'steampunk':
        layers.push({ kind: 'steampunk_steam', gain: 0.15 })
        sporadic.push('steam_hiss', 'timber_creak')
        break
      case 'cyberpunk':
      case 'city':
        layers.push({ kind: 'urban_rain', gain: 0.14 })
        sporadic.push('water_drip')
        break
      case 'astral':
      case 'space':
      case 'celestial':
      case 'temple':
        layers.push({ kind: 'astral_hum', gain: 0.15 })
        sporadic.push('chime_sparkle')
        break
      case 'desert':
        layers.push({ kind: 'sandstorm_wind', gain: 0.16 })
        sporadic.push('soft_wind_chime')
        break
      default:
        layers.push({ kind: 'forest_wind', gain: 0.14 })
        break
    }
  }

  if (weather === 'rain') {
    if (!layers.some((l) => l.kind === 'rain_patter' || l.kind === 'urban_rain')) {
      layers.push({ kind: 'rain_patter', gain: 0.18 })
    }
  } else if (weather === 'heavy_storm') {
    layers.push({ kind: 'rain_patter', gain: 0.22 }, { kind: 'storm_gale', gain: 0.16 })
  } else if (weather === 'snow' && !layers.some((l) => l.kind === 'blizzard_wind')) {
    layers.push({ kind: 'blizzard_wind', gain: 0.14 })
  } else if (weather === 'sandstorm' && !layers.some((l) => l.kind === 'sandstorm_wind')) {
    layers.push({ kind: 'sandstorm_wind', gain: 0.17 })
  }

  return { layers, sporadic }
}

const INTENSITY_DELAY_SCALE: Record<AmbienceIntensity, number> = {
  subtle: 1.45,
  balanced: 1.0,
  immersive: 0.72,
}

const INTENSITY_DETAIL_GAIN: Record<AmbienceIntensity, number> = {
  subtle: 0.65,
  balanced: 1.0,
  immersive: 1.2,
}

interface ActiveBed {
  stop: () => void
  masterGain: GainNode
}

class AmbienceEngineManager {
  private activeBed: ActiveBed | null = null
  private currentKey = ''
  private desiredScene: { theme: Theme; weather?: WeatherType; isCamp?: boolean } | null = null
  private sporadicTimeout: ReturnType<typeof setTimeout> | null = null
  private activeProfile: AmbienceProfile | null = null

  constructor() {
    audioMixer.subscribe(() => {
      if (!this.desiredScene) return
      const cfg = audioMixer.getConfig()
      if (cfg.masterEnabled && cfg.ambienceEnabled && !this.activeBed && audioMixer.isReady()) {
        this.resumeIfReady()
      }
    })
  }

  public setScene(theme: Theme, weather?: WeatherType, isCamp?: boolean): void {
    this.desiredScene = { theme, weather, isCamp }
    const key = `${theme}|${weather || 'none'}|${isCamp ? 1 : 0}`
    if (key === this.currentKey && this.activeBed) return

    const ctx = audioMixer.getContext()
    const bus = audioMixer.getAmbienceBus()
    if (!ctx || !bus || ctx.state !== 'running') {
      return
    }
    this.startBedFor(theme, weather, isCamp, key, ctx, bus)
  }

  public resumeIfReady(): void {
    if (!this.desiredScene) return
    const ctx = audioMixer.ensureUnlocked()
    const bus = audioMixer.getAmbienceBus()
    if (!ctx || !bus) return
    const { theme, weather, isCamp } = this.desiredScene
    const key = `${theme}|${weather || 'none'}|${isCamp ? 1 : 0}`
    if (!this.activeBed || key !== this.currentKey) {
      this.startBedFor(theme, weather, isCamp, key, ctx, bus)
    }
  }

  private startBedFor(
    theme: Theme,
    weather: WeatherType | undefined,
    isCamp: boolean | undefined,
    key: string,
    ctx: AudioContext,
    bus: GainNode
  ): void {
    this.fadeOutCurrent(ctx)
    this.currentKey = key
    const profile = resolveAmbienceProfile(theme, weather, isCamp)
    this.activeProfile = profile

    const bedGain = ctx.createGain()
    const now = ctx.currentTime
    bedGain.gain.setValueAtTime(0.001, now)
    bedGain.gain.linearRampToValueAtTime(1.0, now + 1.4)
    bedGain.connect(bus)

    const cleanupNodes: Array<() => void> = []

    for (const layer of profile.layers) {
      const nodeStop = this.createLayerNode(ctx, bedGain, layer.kind, layer.gain)
      if (nodeStop) cleanupNodes.push(nodeStop)
    }

    this.activeBed = {
      masterGain: bedGain,
      stop: () => {
        for (const fn of cleanupNodes) fn()
        try {
          bedGain.disconnect()
        } catch {}
      },
    }

    this.clearSporadicTimer()
    if (profile.sporadic.length > 0 && typeof window !== 'undefined') {
      this.scheduleNextSporadic(true)
    }
  }

  private clearSporadicTimer(): void {
    if (this.sporadicTimeout) {
      clearTimeout(this.sporadicTimeout)
      this.sporadicTimeout = null
    }
  }

  private scheduleNextSporadic(initial = false): void {
    this.clearSporadicTimer()
    if (typeof window === 'undefined' || !this.activeProfile?.sporadic.length) return
    const intensity = audioMixer.getConfig().ambienceIntensity
    const delayScale = INTENSITY_DELAY_SCALE[intensity] ?? 1.0
    const baseMs = initial ? 3200 + Math.random() * 4800 : 6500 + Math.random() * 7500
    const delayMs = Math.round(baseMs * delayScale)

    this.sporadicTimeout = setTimeout(() => {
      this.sporadicTimeout = null
      const profile = this.activeProfile
      if (!profile || !profile.sporadic.length) return
      const cfg = audioMixer.getConfig()
      if (cfg.masterEnabled && cfg.ambienceEnabled && cfg.ambienceDetailsEnabled) {
        const kind = profile.sporadic[Math.floor(Math.random() * profile.sporadic.length)]
        this.triggerSporadicEvent(kind)
      }
      this.scheduleNextSporadic(false)
    }, delayMs)
  }

  private routeIntoBed(ctx: AudioContext, node: AudioNode, dest: GainNode, pan: number): void {
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner()
      panner.pan.value = Math.max(-0.8, Math.min(0.8, pan))
      node.connect(panner)
      panner.connect(dest)
    } else {
      node.connect(dest)
    }
  }

  private createNoiseStream(
    ctx: AudioContext,
    kind: 'pink' | 'brown',
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    gainVal: number,
    dest: GainNode,
    pan: number,
    startOffsetSec: number,
    cleanups: Array<() => void>
  ): { filter: BiquadFilterNode; gain: GainNode } | null {
    const buf = audioMixer.getNoiseBuffer(kind, 6.0)
    if (!buf) return null

    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true

    const filter = ctx.createBiquadFilter()
    filter.type = filterType
    filter.frequency.value = freq
    filter.Q.value = q

    const g = ctx.createGain()
    g.gain.value = gainVal

    src.connect(filter)
    filter.connect(g)
    this.routeIntoBed(ctx, g, dest, pan)
    src.start(0, startOffsetSec % 5.5)

    cleanups.push(() => {
      try {
        src.stop()
        src.disconnect()
        filter.disconnect()
        g.disconnect()
      } catch {}
    })
    return { filter, gain: g }
  }

  private attachLfo(
    ctx: AudioContext,
    hz: number,
    depth: number,
    target: AudioParam,
    cleanups: Array<() => void>
  ): void {
    const lfo = ctx.createOscillator()
    const lfoGain = ctx.createGain()
    lfo.type = 'sine'
    lfo.frequency.value = hz
    lfoGain.gain.value = depth
    lfo.connect(lfoGain)
    lfoGain.connect(target)
    lfo.start()
    cleanups.push(() => {
      try {
        lfo.stop()
        lfo.disconnect()
        lfoGain.disconnect()
      } catch {}
    })
  }

  private createLayerNode(ctx: AudioContext, dest: GainNode, kind: AmbienceLayerKind, gainVal: number): (() => void) | null {
    const cleanups: Array<() => void> = []

    if (kind === 'astral_hum') {
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 420
      lp.Q.value = 0.5

      const padGain = ctx.createGain()
      padGain.gain.value = gainVal * 0.22
      lp.connect(padGain)
      this.routeIntoBed(ctx, padGain, dest, 0)

      const freqs = [146.83, 220.35, 293.3]
      for (const f of freqs) {
        const osc = ctx.createOscillator()
        osc.type = 'sine'
        osc.frequency.value = f
        osc.connect(lp)
        osc.start()
        cleanups.push(() => {
          try {
            osc.stop()
            osc.disconnect()
          } catch {}
        })
      }
      this.attachLfo(ctx, 0.065, gainVal * 0.22 * 0.3, padGain.gain, cleanups)
      cleanups.push(() => {
        try {
          lp.disconnect()
          padGain.disconnect()
        } catch {}
      })
      return () => cleanups.forEach((fn) => fn())
    }

    if (kind === 'ocean_surf') {
      const left = this.createNoiseStream(ctx, 'brown', 'lowpass', 320, 0.55, gainVal * 0.65, dest, -0.35, 0.4, cleanups)
      const right = this.createNoiseStream(ctx, 'pink', 'lowpass', 360, 0.5, gainVal * 0.38, dest, 0.35, 2.7, cleanups)
      if (left) {
        this.attachLfo(ctx, 0.105, 160, left.filter.frequency, cleanups)
        this.attachLfo(ctx, 0.105, gainVal * 0.65 * 0.35, left.gain.gain, cleanups)
      }
      if (right) {
        this.attachLfo(ctx, 0.095, 150, right.filter.frequency, cleanups)
        this.attachLfo(ctx, 0.095, gainVal * 0.38 * 0.35, right.gain.gain, cleanups)
      }
      return cleanups.length ? () => cleanups.forEach((fn) => fn()) : null
    }

    if (kind === 'rain_patter' || kind === 'urban_rain') {
      const bodyCutoff = kind === 'rain_patter' ? 920 : 780
      const bodyL = this.createNoiseStream(ctx, 'pink', 'lowpass', bodyCutoff, 0.5, gainVal * 0.55, dest, -0.4, 0.3, cleanups)
      const bodyR = this.createNoiseStream(ctx, 'pink', 'lowpass', bodyCutoff - 40, 0.5, gainVal * 0.55, dest, 0.4, 3.1, cleanups)
      // Gentle soft air sheen instead of white-noise static hiss
      this.createNoiseStream(ctx, 'pink', 'bandpass', 1750, 0.55, gainVal * 0.16, dest, 0.15, 1.7, cleanups)
      if (bodyL) this.attachLfo(ctx, 0.05, gainVal * 0.55 * 0.15, bodyL.gain.gain, cleanups)
      if (bodyR) this.attachLfo(ctx, 0.053, gainVal * 0.55 * 0.15, bodyR.gain.gain, cleanups)
      return cleanups.length ? () => cleanups.forEach((fn) => fn()) : null
    }

    if (kind === 'forest_wind' || kind === 'blizzard_wind' || kind === 'storm_gale' || kind === 'sandstorm_wind') {
      const baseFreq =
        kind === 'blizzard_wind'
          ? 420
          : kind === 'storm_gale'
            ? 380
            : kind === 'sandstorm_wind'
              ? 460
              : 310
      const sweepDepth =
        kind === 'blizzard_wind'
          ? 150
          : kind === 'storm_gale'
            ? 160
            : kind === 'sandstorm_wind'
              ? 140
              : 110
      const freqLfoHz = kind === 'storm_gale' ? 0.08 : 0.055
      const gainLfoHz = kind === 'storm_gale' ? 0.11 : 0.075

      const primary = this.createNoiseStream(ctx, 'pink', 'lowpass', baseFreq, 0.65, gainVal * 0.72, dest, -0.25, 0.6, cleanups)
      if (primary) {
        this.attachLfo(ctx, freqLfoHz, sweepDepth, primary.filter.frequency, cleanups)
        this.attachLfo(ctx, gainLfoHz, gainVal * 0.72 * 0.28, primary.gain.gain, cleanups)
      }
      if (kind === 'blizzard_wind' || kind === 'storm_gale') {
        const sub = this.createNoiseStream(ctx, 'brown', 'lowpass', 210, 0.5, gainVal * 0.42, dest, 0.25, 2.9, cleanups)
        if (sub) {
          this.attachLfo(ctx, 0.06, gainVal * 0.42 * 0.24, sub.gain.gain, cleanups)
        }
      }
      return cleanups.length ? () => cleanups.forEach((fn) => fn()) : null
    }

    if (kind === 'hearth_fire') {
      const embers = this.createNoiseStream(ctx, 'brown', 'lowpass', 165, 0.5, gainVal * 0.85, dest, -0.15, 0.2, cleanups)
      const warmth = this.createNoiseStream(ctx, 'pink', 'lowpass', 380, 0.55, gainVal * 0.28, dest, 0.15, 2.4, cleanups)
      if (embers) this.attachLfo(ctx, 0.32, gainVal * 0.85 * 0.12, embers.gain.gain, cleanups)
      if (warmth) this.attachLfo(ctx, 0.27, gainVal * 0.28 * 0.12, warmth.gain.gain, cleanups)
      return cleanups.length ? () => cleanups.forEach((fn) => fn()) : null
    }

    if (kind === 'magma_rumble' || kind === 'cavern_draft') {
      const cutoff = kind === 'magma_rumble' ? 120 : 195
      const stream = this.createNoiseStream(ctx, 'brown', 'lowpass', cutoff, 0.5, gainVal * 0.85, dest, 0, 0.9, cleanups)
      if (stream) {
        this.attachLfo(ctx, 0.045, gainVal * 0.85 * 0.22, stream.gain.gain, cleanups)
      }
      return cleanups.length ? () => cleanups.forEach((fn) => fn()) : null
    }

    // steampunk_steam and fallback
    this.createNoiseStream(ctx, 'brown', 'lowpass', 155, 0.5, gainVal * 0.8, dest, -0.2, 0.5, cleanups)
    this.createNoiseStream(ctx, 'pink', 'lowpass', 340, 0.5, gainVal * 0.22, dest, 0.2, 3.2, cleanups)
    return cleanups.length ? () => cleanups.forEach((fn) => fn()) : null
  }

  private triggerSporadicEvent(kind: AmbienceSporadicKind): void {
    const ctx = audioMixer.getContext()
    if (!ctx || !audioMixer.getAmbienceBus() || ctx.state !== 'running') return
    const intensity = audioMixer.getConfig().ambienceIntensity
    const scale = INTENSITY_DETAIL_GAIN[intensity] ?? 1.0
    const pan = (Math.random() * 2 - 1) * 0.68
    const now = ctx.currentTime

    if (kind === 'water_drip') {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      const f = 580 + Math.random() * 260
      osc.frequency.setValueAtTime(f, now)
      osc.frequency.exponentialRampToValueAtTime(f * 1.28, now + 0.045)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.018 * scale, now + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
      osc.connect(g)
      audioMixer.connectAmbienceNode(g, { pan, reverbSend: 0.78 })
      osc.start(now)
      osc.stop(now + 0.16)
    } else if (kind === 'fire_crackle') {
      const buf = audioMixer.getNoiseBuffer('pink', 0.4)
      if (!buf) return
      const snaps = Math.random() < 0.45 ? 2 : 1
      for (let s = 0; s < snaps; s++) {
        const t = now + s * (0.04 + Math.random() * 0.05)
        const src = ctx.createBufferSource()
        src.buffer = buf
        const bp = ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.frequency.value = 1650 + Math.random() * 650
        bp.Q.value = 1.6
        const g = ctx.createGain()
        const dur = 0.02 + Math.random() * 0.012
        g.gain.setValueAtTime(0.0001, t)
        g.gain.linearRampToValueAtTime(0.028 * scale, t + 0.004)
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
        src.connect(bp)
        bp.connect(g)
        audioMixer.connectAmbienceNode(g, { pan: pan * 0.6, reverbSend: 0.2 })
        src.start(t, Math.random() * 0.2)
        src.stop(t + dur + 0.02)
      }
    } else if (kind === 'bird_chirp') {
      const base = 1250 + Math.random() * 400
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 2200
      const g = ctx.createGain()
      lp.connect(g)
      audioMixer.connectAmbienceNode(g, { pan, reverbSend: 0.55 })

      // Soft two-syllable woodland warble
      for (let s = 0; s < 2; s++) {
        const t = now + s * 0.13
        const osc = ctx.createOscillator()
        const sg = ctx.createGain()
        osc.type = 'sine'
        const f = s === 0 ? base : base * 1.12
        osc.frequency.setValueAtTime(f, t)
        osc.frequency.exponentialRampToValueAtTime(f * 1.16, t + 0.045)
        osc.frequency.exponentialRampToValueAtTime(f * 0.96, t + 0.095)
        sg.gain.setValueAtTime(0.0001, t)
        sg.gain.linearRampToValueAtTime(0.015 * scale, t + 0.025)
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.11)
        osc.connect(sg)
        sg.connect(lp)
        osc.start(t)
        osc.stop(t + 0.12)
      }
    } else if (kind === 'chime_sparkle') {
      const notes = [587.33, 659.25, 739.99, 880, 1174.66]
      const freq = notes[Math.floor(Math.random() * notes.length)]
      const osc1 = ctx.createOscillator()
      const osc2 = ctx.createOscillator()
      const g = ctx.createGain()
      osc1.type = 'sine'
      osc2.type = 'sine'
      osc1.frequency.setValueAtTime(freq, now)
      osc2.frequency.setValueAtTime(freq * 1.003, now)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.016 * scale, now + 0.045)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.5)
      osc1.connect(g)
      osc2.connect(g)
      audioMixer.connectAmbienceNode(g, { pan, reverbSend: 0.72 })
      osc1.start(now)
      osc2.start(now)
      osc1.stop(now + 1.55)
      osc2.stop(now + 1.55)
    } else if (kind === 'steam_hiss') {
      const buf = audioMixer.getNoiseBuffer('pink', 0.8)
      if (!buf) return
      const src = ctx.createBufferSource()
      src.buffer = buf
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1050
      bp.Q.value = 0.85
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.022 * scale, now + 0.11)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.59)
      src.connect(bp)
      bp.connect(g)
      audioMixer.connectAmbienceNode(g, { pan, reverbSend: 0.48 })
      src.start(now, Math.random() * 0.2)
      src.stop(now + 0.62)
    } else if (kind === 'timber_creak') {
      const buf = audioMixer.getNoiseBuffer('pink', 0.6)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.018 * scale, now + 0.12)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.45)

      if (buf) {
        const src = ctx.createBufferSource()
        src.buffer = buf
        const bp = ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.frequency.setValueAtTime(210, now)
        bp.frequency.linearRampToValueAtTime(260, now + 0.38)
        bp.Q.value = 4.0
        src.connect(bp)
        bp.connect(g)
        src.start(now, Math.random() * 0.15)
        src.stop(now + 0.48)
      }

      const subOsc = ctx.createOscillator()
      const subGain = ctx.createGain()
      subOsc.type = 'sine'
      subOsc.frequency.setValueAtTime(110, now)
      subOsc.frequency.linearRampToValueAtTime(125, now + 0.36)
      subGain.gain.value = 0.35
      subOsc.connect(subGain)
      subGain.connect(g)
      audioMixer.connectAmbienceNode(g, { pan, reverbSend: 0.42 })
      subOsc.start(now)
      subOsc.stop(now + 0.48)
    } else if (kind === 'distant_owl') {
      const base = 340 + Math.random() * 50
      const pulses = [
        { offset: 0, dur: 0.24, freq: base },
        { offset: 0.36, dur: 0.42, freq: base * 0.94 },
      ]
      for (const p of pulses) {
        const t = now + p.offset
        const osc = ctx.createOscillator()
        const g = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(p.freq, t)
        osc.frequency.linearRampToValueAtTime(p.freq * 0.96, t + p.dur)
        g.gain.setValueAtTime(0.0001, t)
        g.gain.linearRampToValueAtTime(0.016 * scale, t + 0.085)
        g.gain.exponentialRampToValueAtTime(0.0001, t + p.dur)
        osc.connect(g)
        audioMixer.connectAmbienceNode(g, { pan, reverbSend: 0.65 })
        osc.start(t)
        osc.stop(t + p.dur + 0.03)
      }
    } else if (kind === 'tavern_clink') {
      const osc1 = ctx.createOscillator()
      const osc2 = ctx.createOscillator()
      const g = ctx.createGain()
      osc1.type = 'sine'
      osc2.type = 'sine'
      osc1.frequency.setValueAtTime(1380 + Math.random() * 90, now)
      osc2.frequency.setValueAtTime(2090 + Math.random() * 110, now)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.012 * scale, now + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
      osc1.connect(g)
      osc2.connect(g)
      audioMixer.connectAmbienceNode(g, { pan, reverbSend: 0.45 })
      osc1.start(now)
      osc2.start(now)
      osc1.stop(now + 0.2)
      osc2.stop(now + 0.2)
    } else if (kind === 'soft_wind_chime') {
      const notes = [587.33, 659.25, 783.99, 880, 1046.5]
      const first = notes[Math.floor(Math.random() * notes.length)]
      const second = notes[Math.floor(Math.random() * notes.length)]
      ;[
        { freq: first, offset: 0 },
        { freq: second, offset: 0.22 },
      ].forEach((n) => {
        const t = now + n.offset
        const osc = ctx.createOscillator()
        const g = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(n.freq, t)
        g.gain.setValueAtTime(0.0001, t)
        g.gain.linearRampToValueAtTime(0.014 * scale, t + 0.03)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3)
        osc.connect(g)
        audioMixer.connectAmbienceNode(g, { pan, reverbSend: 0.68 })
        osc.start(t)
        osc.stop(t + 1.35)
      })
    }
  }

  private fadeOutCurrent(ctx: AudioContext): void {
    const old = this.activeBed
    if (!old) return
    this.activeBed = null
    const now = ctx.currentTime
    try {
      old.masterGain.gain.cancelScheduledValues(now)
      old.masterGain.gain.setValueAtTime(old.masterGain.gain.value, now)
      old.masterGain.gain.linearRampToValueAtTime(0.0001, now + 1.2)
    } catch {}
    setTimeout(() => {
      old.stop()
    }, 1300)
  }

  public stop(): void {
    this.clearSporadicTimer()
    this.currentKey = ''
    if (this.activeBed) {
      this.activeBed.stop()
      this.activeBed = null
    }
  }
}

export const ambienceEngine = new AmbienceEngineManager()
