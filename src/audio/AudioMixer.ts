import type { Theme } from '../../shared/types'

export type AmbienceIntensity = 'subtle' | 'balanced' | 'immersive'

export const AMBIENCE_INTENSITY_GAIN: Record<AmbienceIntensity, number> = {
  subtle: 0.62,
  balanced: 1.0,
  immersive: 1.35,
}

export const VALID_AMBIENCE_INTENSITIES: readonly AmbienceIntensity[] = [
  'subtle',
  'balanced',
  'immersive',
]

export type MusicPresetId =
  | 'auto'
  | 'emerald_wilds'
  | 'tavern_hearth'
  | 'shadowed_depths'
  | 'echoing_ruins'
  | 'radiant_sanctum'
  | 'sovereign_court'
  | 'crimson_nocturne'
  | 'tides_voyage'
  | 'desert_mirage'
  | 'frostbound_peaks'
  | 'volcanic_fury'
  | 'clockwork_foundry'
  | 'neon_arcology'
  | 'midnight_city'
  | 'starlight_drift'
  | 'sugarplum_waltz'

export const VALID_MUSIC_PRESET_IDS: readonly MusicPresetId[] = [
  'auto',
  'emerald_wilds',
  'tavern_hearth',
  'shadowed_depths',
  'echoing_ruins',
  'radiant_sanctum',
  'sovereign_court',
  'crimson_nocturne',
  'tides_voyage',
  'desert_mirage',
  'frostbound_peaks',
  'volcanic_fury',
  'clockwork_foundry',
  'neon_arcology',
  'midnight_city',
  'starlight_drift',
  'sugarplum_waltz',
]

export interface AudioConfig {
  masterEnabled: boolean
  masterVolume: number
  sfxEnabled: boolean
  sfxVolume: number
  ambienceEnabled: boolean
  ambienceVolume: number
  ambienceIntensity: AmbienceIntensity
  ambienceDetailsEnabled: boolean
  musicEnabled: boolean
  musicVolume: number
  musicPreset: MusicPresetId
  musicDynamicCombat: boolean
  narratorDucking: boolean
}

export type AcousticProfile = 'open' | 'hall' | 'cavern' | 'cozy' | 'ethereal'

const STORAGE_KEY = 'infinity_world_audio_v1'

const DEFAULT_AUDIO_CONFIG: AudioConfig = {
  masterEnabled: true,
  masterVolume: 0.85,
  sfxEnabled: true,
  sfxVolume: 0.55,
  ambienceEnabled: true,
  ambienceVolume: 0.24,
  ambienceIntensity: 'balanced',
  ambienceDetailsEnabled: true,
  musicEnabled: true,
  musicVolume: 0.36,
  musicPreset: 'auto',
  musicDynamicCombat: true,
  narratorDucking: true,
}

export function resolveAcousticProfile(theme?: Theme): { profile: AcousticProfile; reverbWet: number; decaySec: number } {
  switch (theme) {
    case 'crypt':
    case 'cavern':
    case 'sewer':
    case 'abyssal':
      return { profile: 'cavern', reverbWet: 0.34, decaySec: 2.1 }
    case 'temple':
    case 'castle':
    case 'sanguine':
    case 'ruins':
      return { profile: 'hall', reverbWet: 0.28, decaySec: 1.7 }
    case 'astral':
    case 'celestial':
    case 'space':
      return { profile: 'ethereal', reverbWet: 0.32, decaySec: 2.2 }
    case 'tavern':
      return { profile: 'cozy', reverbWet: 0.14, decaySec: 0.85 }
    default:
      return { profile: 'open', reverbWet: 0.1, decaySec: 0.7 }
  }
}

class AudioMixerManager {
  private ctx: AudioContext | null = null
  private compressor: DynamicsCompressorNode | null = null
  private masterGain: GainNode | null = null
  private duckGain: GainNode | null = null
  private sfxGain: GainNode | null = null
  private reverbSendGain: GainNode | null = null
  private convolver: ConvolverNode | null = null

  private ambienceInputGain: GainNode | null = null
  private ambienceGain: GainNode | null = null
  private ambienceReverbSend: GainNode | null = null

  private musicInputGain: GainNode | null = null
  private musicGain: GainNode | null = null
  private musicReverbSend: GainNode | null = null

  private noiseCache = new Map<string, AudioBuffer>()
  private config: AudioConfig = { ...DEFAULT_AUDIO_CONFIG }
  private listeners = new Set<() => void>()
  private isDucking = false
  private currentAcoustic = resolveAcousticProfile('forest')

  constructor() {
    this.loadConfig()
  }

  private normalizeIntensity(val: unknown, fallback: AmbienceIntensity): AmbienceIntensity {
    return typeof val === 'string' && (VALID_AMBIENCE_INTENSITIES as readonly string[]).includes(val)
      ? (val as AmbienceIntensity)
      : fallback
  }

  private normalizeMusicPreset(val: unknown, fallback: MusicPresetId): MusicPresetId {
    return typeof val === 'string' && (VALID_MUSIC_PRESET_IDS as readonly string[]).includes(val)
      ? (val as MusicPresetId)
      : fallback
  }

  private loadConfig(): void {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AudioConfig>
        this.config = {
          masterEnabled: typeof parsed.masterEnabled === 'boolean' ? parsed.masterEnabled : DEFAULT_AUDIO_CONFIG.masterEnabled,
          masterVolume: this.clamp01(parsed.masterVolume, DEFAULT_AUDIO_CONFIG.masterVolume),
          sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : DEFAULT_AUDIO_CONFIG.sfxEnabled,
          sfxVolume: this.clamp01(parsed.sfxVolume, DEFAULT_AUDIO_CONFIG.sfxVolume),
          ambienceEnabled: typeof parsed.ambienceEnabled === 'boolean' ? parsed.ambienceEnabled : DEFAULT_AUDIO_CONFIG.ambienceEnabled,
          ambienceVolume: this.clamp01(parsed.ambienceVolume, DEFAULT_AUDIO_CONFIG.ambienceVolume),
          ambienceIntensity: this.normalizeIntensity(parsed.ambienceIntensity, DEFAULT_AUDIO_CONFIG.ambienceIntensity),
          ambienceDetailsEnabled:
            typeof parsed.ambienceDetailsEnabled === 'boolean'
              ? parsed.ambienceDetailsEnabled
              : DEFAULT_AUDIO_CONFIG.ambienceDetailsEnabled,
          musicEnabled: typeof parsed.musicEnabled === 'boolean' ? parsed.musicEnabled : DEFAULT_AUDIO_CONFIG.musicEnabled,
          musicVolume: this.clamp01(parsed.musicVolume, DEFAULT_AUDIO_CONFIG.musicVolume),
          musicPreset: this.normalizeMusicPreset(parsed.musicPreset, DEFAULT_AUDIO_CONFIG.musicPreset),
          musicDynamicCombat:
            typeof parsed.musicDynamicCombat === 'boolean'
              ? parsed.musicDynamicCombat
              : DEFAULT_AUDIO_CONFIG.musicDynamicCombat,
          narratorDucking: typeof parsed.narratorDucking === 'boolean' ? parsed.narratorDucking : DEFAULT_AUDIO_CONFIG.narratorDucking,
        }
      }
    } catch {
      this.config = { ...DEFAULT_AUDIO_CONFIG }
    }
  }

  private saveConfig(): void {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config))
    } catch {}
  }

  private clamp01(val: unknown, fallback: number): number {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback
    return Math.max(0, Math.min(1, val))
  }

  public getConfig(): AudioConfig {
    return { ...this.config }
  }

  public updateConfig(patch: Partial<AudioConfig>): AudioConfig {
    this.config = {
      ...this.config,
      ...patch,
      masterEnabled: typeof patch.masterEnabled === 'boolean' ? patch.masterEnabled : this.config.masterEnabled,
      masterVolume: this.clamp01(patch.masterVolume ?? this.config.masterVolume, this.config.masterVolume),
      sfxEnabled: typeof patch.sfxEnabled === 'boolean' ? patch.sfxEnabled : this.config.sfxEnabled,
      sfxVolume: this.clamp01(patch.sfxVolume ?? this.config.sfxVolume, this.config.sfxVolume),
      ambienceEnabled: typeof patch.ambienceEnabled === 'boolean' ? patch.ambienceEnabled : this.config.ambienceEnabled,
      ambienceVolume: this.clamp01(patch.ambienceVolume ?? this.config.ambienceVolume, this.config.ambienceVolume),
      ambienceIntensity: this.normalizeIntensity(
        patch.ambienceIntensity !== undefined ? patch.ambienceIntensity : this.config.ambienceIntensity,
        this.config.ambienceIntensity
      ),
      ambienceDetailsEnabled:
        typeof patch.ambienceDetailsEnabled === 'boolean'
          ? patch.ambienceDetailsEnabled
          : this.config.ambienceDetailsEnabled,
      musicEnabled: typeof patch.musicEnabled === 'boolean' ? patch.musicEnabled : this.config.musicEnabled,
      musicVolume: this.clamp01(patch.musicVolume ?? this.config.musicVolume, this.config.musicVolume),
      musicPreset: this.normalizeMusicPreset(
        patch.musicPreset !== undefined ? patch.musicPreset : this.config.musicPreset,
        this.config.musicPreset
      ),
      musicDynamicCombat:
        typeof patch.musicDynamicCombat === 'boolean' ? patch.musicDynamicCombat : this.config.musicDynamicCombat,
      narratorDucking: typeof patch.narratorDucking === 'boolean' ? patch.narratorDucking : this.config.narratorDucking,
    }
    this.saveConfig()
    this.applyBusGains()
    this.notify()
    return this.getConfig()
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  private notify(): void {
    for (const cb of this.listeners) {
      try {
        cb()
      } catch {}
    }
  }

  private initGraph(): boolean {
    if (typeof window === 'undefined') return false
    if (this.ctx) return true
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return false

    const ctx = new AudioCtx()
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.knee.value = 18
    compressor.ratio.value = 4
    compressor.attack.value = 0.005
    compressor.release.value = 0.18
    compressor.connect(ctx.destination)

    const masterGain = ctx.createGain()
    masterGain.connect(compressor)

    const duckGain = ctx.createGain()
    duckGain.gain.value = 1.0
    duckGain.connect(masterGain)

    const sfxGain = ctx.createGain()
    sfxGain.connect(masterGain)

    const reverbSendGain = ctx.createGain()
    const convolver = ctx.createConvolver()
    convolver.buffer = this.buildImpulseResponse(ctx, this.currentAcoustic.decaySec)
    reverbSendGain.connect(convolver)
    convolver.connect(sfxGain)

    // Warm Ambience Bus with gentle sub-rumble highpass + anti-hiss lowpass + dedicated damped reverb
    const ambienceGain = ctx.createGain()
    ambienceGain.connect(duckGain)

    const ambienceInputGain = ctx.createGain()
    ambienceInputGain.gain.value = 1.0
    const ambienceHighpass = ctx.createBiquadFilter()
    ambienceHighpass.type = 'highpass'
    ambienceHighpass.frequency.value = 42
    ambienceHighpass.Q.value = 0.5
    const ambienceLowpass = ctx.createBiquadFilter()
    ambienceLowpass.type = 'lowpass'
    ambienceLowpass.frequency.value = 3400
    ambienceLowpass.Q.value = 0.5
    ambienceInputGain.connect(ambienceHighpass)
    ambienceHighpass.connect(ambienceLowpass)
    ambienceLowpass.connect(ambienceGain)

    const ambienceReverbSend = ctx.createGain()
    ambienceReverbSend.gain.value = 1.0
    const ambienceConvolver = ctx.createConvolver()
    ambienceConvolver.buffer = this.buildImpulseResponse(ctx, 2.0, true)
    const ambienceReverbReturn = ctx.createGain()
    ambienceReverbReturn.gain.value = 0.38
    ambienceReverbSend.connect(ambienceConvolver)
    ambienceConvolver.connect(ambienceReverbReturn)
    ambienceReverbReturn.connect(ambienceGain)

    // Warm Music Bus with subtle high-shelf de-harshing + dedicated lush stereo reverb
    const musicGain = ctx.createGain()
    musicGain.connect(duckGain)

    const musicInputGain = ctx.createGain()
    musicInputGain.gain.value = 1.0
    const musicWarmthShelf = ctx.createBiquadFilter()
    musicWarmthShelf.type = 'highshelf'
    musicWarmthShelf.frequency.value = 4600
    musicWarmthShelf.gain.value = -2.5
    musicInputGain.connect(musicWarmthShelf)
    musicWarmthShelf.connect(musicGain)

    const musicReverbSend = ctx.createGain()
    musicReverbSend.gain.value = 1.0
    const musicConvolver = ctx.createConvolver()
    musicConvolver.buffer = this.buildImpulseResponse(ctx, 2.4, true)
    const musicReverbReturn = ctx.createGain()
    musicReverbReturn.gain.value = 0.34
    musicReverbSend.connect(musicConvolver)
    musicConvolver.connect(musicReverbReturn)
    musicReverbReturn.connect(musicGain)

    const musicBaseSend = ctx.createGain()
    musicBaseSend.gain.value = 0.14
    musicWarmthShelf.connect(musicBaseSend)
    musicBaseSend.connect(musicConvolver)

    this.ctx = ctx
    this.compressor = compressor
    this.masterGain = masterGain
    this.duckGain = duckGain
    this.sfxGain = sfxGain
    this.reverbSendGain = reverbSendGain
    this.convolver = convolver
    this.ambienceInputGain = ambienceInputGain
    this.ambienceGain = ambienceGain
    this.ambienceReverbSend = ambienceReverbSend
    this.musicInputGain = musicInputGain
    this.musicGain = musicGain
    this.musicReverbSend = musicReverbSend

    this.applyBusGains()
    return true
  }

  private buildImpulseResponse(ctx: AudioContext, durationSec: number, warmDamp = false): AudioBuffer {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec))
    const buf = ctx.createBuffer(2, len, ctx.sampleRate)
    const fadeInSamples = warmDamp ? Math.min(len, Math.floor(ctx.sampleRate * 0.015)) : 0
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch)
      let lp = 0
      for (let i = 0; i < len; i++) {
        const raw = Math.random() * 2 - 1
        if (warmDamp) {
          lp = lp * 0.72 + raw * 0.28
          const fadeIn = fadeInSamples > 0 && i < fadeInSamples ? i / fadeInSamples : 1
          const decay = Math.pow(1 - i / len, 2.8)
          data[i] = lp * decay * fadeIn
        } else {
          const decay = Math.pow(1 - i / len, 2.6)
          data[i] = raw * decay
        }
      }
    }
    return buf
  }

  private applyBusGains(): void {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    const master = this.config.masterEnabled ? this.config.masterVolume : 0
    const sfx = this.config.sfxEnabled ? this.config.sfxVolume : 0
    const intensityScale = AMBIENCE_INTENSITY_GAIN[this.config.ambienceIntensity] ?? 1.0
    const amb = this.config.ambienceEnabled ? this.config.ambienceVolume * intensityScale : 0
    const mus = this.config.musicEnabled ? this.config.musicVolume : 0
    const duck = this.isDucking && this.config.narratorDucking ? 0.36 : 1.0

    this.masterGain?.gain.setTargetAtTime(master, now, 0.04)
    this.sfxGain?.gain.setTargetAtTime(sfx, now, 0.04)
    this.reverbSendGain?.gain.setTargetAtTime(this.currentAcoustic.reverbWet, now, 0.08)
    this.ambienceGain?.gain.setTargetAtTime(amb, now, 0.08)
    this.musicGain?.gain.setTargetAtTime(mus, now, 0.08)
    this.duckGain?.gain.setTargetAtTime(duck, now, 0.14)
  }

  public ensureUnlocked(): AudioContext | null {
    if (!this.initGraph() || !this.ctx) return null
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  public getContext(): AudioContext | null {
    return this.ctx
  }

  public isReady(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running')
  }

  public getAmbienceBus(): GainNode | null {
    return this.ambienceInputGain
  }

  public getMusicBus(): GainNode | null {
    return this.musicInputGain
  }

  private connectSpatialNode(
    node: AudioNode,
    dryTarget: GainNode | null,
    reverbTarget: GainNode | null,
    defaultReverbSend: number,
    options?: { pan?: number; reverbSend?: number }
  ): void {
    const ctx = this.ctx
    if (!ctx || !dryTarget) return
    let out: AudioNode = node
    if (typeof options?.pan === 'number' && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner()
      panner.pan.value = Math.max(-0.85, Math.min(0.85, options.pan))
      out.connect(panner)
      out = panner
    }
    out.connect(dryTarget)
    const sendAmt = options?.reverbSend ?? defaultReverbSend
    if (reverbTarget && sendAmt > 0) {
      if (sendAmt >= 0.99) {
        out.connect(reverbTarget)
      } else {
        const send = ctx.createGain()
        send.gain.value = sendAmt
        out.connect(send)
        send.connect(reverbTarget)
      }
    }
  }

  public connectSfxNode(node: AudioNode, options?: { pan?: number; reverbSend?: number }): void {
    this.connectSpatialNode(node, this.sfxGain, this.reverbSendGain, 0.45, options)
  }

  public connectAmbienceNode(node: AudioNode, options?: { pan?: number; reverbSend?: number }): void {
    this.connectSpatialNode(node, this.ambienceInputGain, this.ambienceReverbSend, 0.25, options)
  }

  public connectMusicNode(node: AudioNode, options?: { pan?: number; reverbSend?: number }): void {
    this.connectSpatialNode(node, this.musicInputGain, this.musicReverbSend, 0.2, options)
  }

  public setNarratorDucking(active: boolean): void {
    if (this.isDucking === active) return
    this.isDucking = active
    this.applyBusGains()
  }

  public setAcousticProfile(theme?: Theme): void {
    const next = resolveAcousticProfile(theme)
    const changedDecay = Math.abs(next.decaySec - this.currentAcoustic.decaySec) > 0.2
    this.currentAcoustic = next
    if (this.ctx && this.convolver && changedDecay) {
      this.convolver.buffer = this.buildImpulseResponse(this.ctx, next.decaySec)
    }
    this.applyBusGains()
  }

  public getNoiseBuffer(kind: 'white' | 'pink' | 'brown', seconds = 6.0): AudioBuffer | null {
    const ctx = this.ctx
    if (!ctx) return null
    const key = `${kind}:${seconds.toFixed(1)}`
    const cached = this.noiseCache.get(key)
    if (cached) return cached

    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds))
    const fadeSamples = length > 64 ? Math.min(Math.floor(length * 0.18), Math.floor(ctx.sampleRate * 0.5)) : 0
    const totalLength = length + fadeSamples
    const raw = new Float32Array(totalLength)

    if (kind === 'white') {
      for (let i = 0; i < totalLength; i++) raw[i] = Math.random() * 2 - 1
    } else if (kind === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
      for (let i = 0; i < totalLength; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.96900 * b2 + white * 0.1538520
        b3 = 0.86650 * b3 + white * 0.3104856
        b4 = 0.55000 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.0168980
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
        b6 = white * 0.115926
      }
    } else {
      let last = 0
      for (let i = 0; i < totalLength; i++) {
        const white = Math.random() * 2 - 1
        last = (last + 0.025 * white) / 1.025
        raw[i] = last
      }
    }

    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const out = buffer.getChannelData(0)
    out.set(raw.subarray(0, length))

    // Equal-power loop-boundary crossfade to eliminate 3s/6s seam clicks
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples
      const wStart = Math.sin(t * Math.PI * 0.5)
      const wEnd = Math.cos(t * Math.PI * 0.5)
      out[i] = raw[i] * wStart + raw[length + i] * wEnd
    }

    // Remove DC offset and normalize peak
    let sum = 0
    for (let i = 0; i < length; i++) sum += out[i]
    const mean = sum / length
    let maxAbs = 0
    for (let i = 0; i < length; i++) {
      out[i] -= mean
      const abs = Math.abs(out[i])
      if (abs > maxAbs) maxAbs = abs
    }
    const targetPeak = kind === 'white' ? 0.85 : 0.75
    if (maxAbs > 0) {
      const scale = targetPeak / maxAbs
      for (let i = 0; i < length; i++) {
        out[i] *= scale
      }
    }

    this.noiseCache.set(key, buffer)
    return buffer
  }
}

export const audioMixer = new AudioMixerManager()
