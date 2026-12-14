/**
 * Infinity World — Narrator Voice (TTS) & Player Voice-to-Text (STT) Manager
 * Leverages native Web Speech API (SpeechSynthesis & SpeechRecognition)
 * 100% client-side, zero external dependencies or server costs.
 */
import { audioMixer } from '../audio/AudioMixer'
import { getStoredGeminiKey } from './apiKeys'

export type NeuralVoiceId = 'onyx' | 'fable' | 'echo' | 'nova' | 'alloy' | 'shimmer'

export interface VoicePersona {
  id: string
  name: string
  description: string
  icon: string
  pitch: number
  rate: number
  preferredKeywords: string[]
  sampleQuote: string
}

export const VOICE_PERSONAS: VoicePersona[] = [
  {
    id: 'ancient_scholar',
    name: 'The Ancient Chronicler',
    description: 'Deep, measured, and solemn. Speaks as if reading from forgotten tomes.',
    icon: '📜',
    pitch: 0.85,
    rate: 0.92,
    preferredKeywords: ['male', 'david', 'george', 'daniel', 'natural', 'uk', 'english'],
    sampleQuote: 'The ancient runes flicker with arcane fury as your party crosses the threshold.',
  },
  {
    id: 'grim_storyteller',
    name: 'The Grim Storyteller',
    description: 'Low-pitched, gritty, and dramatic. Ideal for dark catacombs and deadly encounters.',
    icon: '💀',
    pitch: 0.72,
    rate: 0.94,
    preferredKeywords: ['male', 'deep', 'alex', 'fred', 'oliver', 'en-us'],
    sampleQuote: 'Cold stone greets your boots. Shadows stir in the alcove ahead, watching your every step.',
  },
  {
    id: 'arcane_oracle',
    name: 'The Arcane Oracle',
    description: 'Mystical, airy, and resonant. Perfect for high fantasy, celestial sanctuaries, and magic.',
    icon: '🔮',
    pitch: 1.15,
    rate: 0.9,
    preferredKeywords: ['female', 'samantha', 'victoria', 'serena', 'zira', 'karen', 'en-gb'],
    sampleQuote: 'A hum of celestial power vibrates through the chamber. The weave bends to your will.',
  },
  {
    id: 'royal_herald',
    name: 'The Royal Herald',
    description: 'Clear, crisp, and elevated. Announces events and combat with regal authority.',
    icon: '👑',
    pitch: 1.05,
    rate: 1.05,
    preferredKeywords: ['british', 'stephanie', 'arthur', 'en-gb', 'standard'],
    sampleQuote: 'Hark, champions! Steel sings against obsidian armor as battle is joined!',
  },
  {
    id: 'dwarf_veteran',
    name: 'The Dwarven Veteran',
    description: 'Low, rugged, and blunt. Sounds like a scarred battlefield commander.',
    icon: '🛡️',
    pitch: 0.75,
    rate: 0.98,
    preferredKeywords: ['scottish', 'male', 'richard', 'en-us'],
    sampleQuote: 'Keep your shields up and your daggers sharp. Nothing in these tunnels dies easy.',
  },
  {
    id: 'custom',
    name: 'Custom Tuned Voice',
    description: 'Freely select any system voice installed on your device with custom pitch & speed.',
    icon: '⚙️',
    pitch: 1.0,
    rate: 1.0,
    preferredKeywords: [],
    sampleQuote: 'Testing custom speech synthesis configuration for the Dungeon Master.',
  },
]

export interface VoiceConfig {
  enabled: boolean
  autoReadDM: boolean
  ttsEngine: 'browser' | 'neural'
  neuralVoice: NeuralVoiceId
  personaId: string
  selectedVoiceURI: string
  volume: number // 0.0 - 1.0
  pitch: number // 0.5 - 1.5
  rate: number // 0.6 - 1.6
  language: string
}

const VOICE_CONFIG_KEY = 'infinity_world_voice_config'

const DEFAULT_CONFIG: VoiceConfig = {
  enabled: true,
  autoReadDM: true,
  ttsEngine: 'neural',
  neuralVoice: 'onyx',
  personaId: 'ancient_scholar',
  selectedVoiceURI: '',
  volume: 0.85,
  pitch: 0.85,
  rate: 0.95,
  language: 'en-US',
}

class VoiceManager {
  private config: VoiceConfig = DEFAULT_CONFIG
  private synth: SpeechSynthesis | null = null
  private voices: SpeechSynthesisVoice[] = []
  private currentUtterance: SpeechSynthesisUtterance | null = null
  private currentAudio: HTMLAudioElement | null = null
  private currentAudioUrl: string | null = null
  private studioCtx: AudioContext | null = null
  private studioSource: AudioBufferSourceNode | null = null
  private studioImpulse: AudioBuffer | null = null
  private recognition: any = null
  private isListeningState = false
  private listeners: (() => void)[] = []
  private speechListeners: { onStart?: () => void; onEnd?: () => void }[] = []

  constructor() {
    this.loadConfig()
    if (typeof window !== 'undefined') {
      if ('speechSynthesis' in window) {
        this.synth = window.speechSynthesis
        this.loadVoices()
        if (this.synth.onvoiceschanged !== undefined) {
          this.synth.onvoiceschanged = () => this.loadVoices()
        }
      }
      this.initRecognition()
    }
  }

  // -------------------------------------------------------------
  // Config & State
  // -------------------------------------------------------------
  public getConfig = (): VoiceConfig => {
    return { ...this.config }
  }

  public updateConfig = (changes: Partial<VoiceConfig>) => {
    this.config = { ...this.config, ...changes }
    this.saveConfig()
    this.notify()
  }

  private loadConfig() {
    if (typeof localStorage === 'undefined') return
    try {
      const stored = localStorage.getItem(VOICE_CONFIG_KEY)
      if (stored) {
        this.config = { ...DEFAULT_CONFIG, ...JSON.parse(stored) }
      }
    } catch (err) {
      console.warn('Failed to load voice config:', err)
    }
  }

  private saveConfig() {
    if (typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(VOICE_CONFIG_KEY, JSON.stringify(this.config))
    } catch (err) {
      console.warn('Failed to save voice config:', err)
    }
  }

  public subscribe = (cb: () => void): (() => void) => {
    this.listeners.push(cb)
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb)
    }
  }

  private notify() {
    for (const cb of this.listeners) {
      try {
        cb()
      } catch {}
    }
  }

  // -------------------------------------------------------------
  // Speech Synthesis (Text-to-Speech)
  // -------------------------------------------------------------
  private loadVoices() {
    if (!this.synth) return
    this.voices = this.synth.getVoices().filter((v) => v.lang.startsWith('en'))
    if (!this.voices.length) {
      this.voices = this.synth.getVoices()
    }
    this.notify()
  }

  public getVoices = (): SpeechSynthesisVoice[] => {
    return this.voices
  }

  public getBestVoiceForPersona = (persona: VoicePersona): SpeechSynthesisVoice | null => {
    if (!this.voices.length) return null

    // If explicit voiceURI configured, find it first
    if (this.config.selectedVoiceURI && persona.id === 'custom') {
      const found = this.voices.find((v) => v.voiceURI === this.config.selectedVoiceURI)
      if (found) return found
    }

    // Match keywords against voice name & lang
    for (const kw of persona.preferredKeywords) {
      const match = this.voices.find((v) => v.name.toLowerCase().includes(kw) || v.lang.toLowerCase().includes(kw))
      if (match) return match
    }

    // Default to first English voice
    const en = this.voices.find((v) => v.lang.startsWith('en'))
    return en || this.voices[0] || null
  }

  /**
   * Sanitizes markdown, dice rolls, brackets, non-phonetic characters, and emojis
   * so Web Speech API never awkwardly reads aloud "open parenthesis", "asterisk", symbols, etc.
   */
  public cleanTextForSpeech = (text: string): string => {
    return text
      // Replace markdown links [label](url) -> label
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      // Clean dice roll annotations e.g. [14+3] = 17 -> 17
      .replace(/\[\d+\s*[\+\-]\s*\d+\]\s*=\s*/g, '')
      // Replace DC 15 -> Difficulty Class 15
      .replace(/\bDC\s*(\d+)\b/gi, 'Difficulty class $1')
      // Remove asterisks, hashtags, underscores, backticks, tildes, carets
      .replace(/[\*#_`~^]/g, '')
      // Remove all emojis and pictographs so screen readers don't pronounce them as words
      .replace(/[\p{Extended_Pictographic}\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1FA00}-\u{1FAFF}]/gu, '')
      // Replace em-dashes and bullets with natural speech pauses
      .replace(/[—–•]/g, ', ')
      // Replace brackets, braces, and slashes
      .replace(/[\[\]{}\\/|<>]/g, ' ')
      // Replace parentheses with a comma pause so TTS never speaks "open parenthesis" / "close parenthesis"
      .replace(/[()]/g, ', ')
      // Remove quotation marks that some voice engines verbalize
      .replace(/[""''`]/g, '')
      // Smooth out punctuation: multiple commas or commas before periods
      .replace(/\s*,\s*(,\s*)+/g, ', ')
      .replace(/\s*,\s*\./g, '.')
      .replace(/\s*,\s*!/g, '!')
      .replace(/\s*,\s*\?/g, '?')
      // Collapse multiple whitespace
      .replace(/\s+/g, ' ')
      .trim()
  }

  public speak = (
    rawText: string,
    options?: {
      onStart?: () => void
      onEnd?: () => void
      force?: boolean
    }
  ) => {
    if (!this.config.enabled && !options?.force) return
    const text = this.cleanTextForSpeech(rawText)
    if (!text) return

    this.stop()

    if (this.config.ttsEngine === 'neural' && typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      void this.speakNeuralWithFallback(text, options)
      return
    }

    this.speakBrowser(text, options)
  }

  private speakBrowser = (
    text: string,
    options?: {
      onStart?: () => void
      onEnd?: () => void
    }
  ) => {
    if (!this.synth) {
      options?.onEnd?.()
      return
    }

    const persona = VOICE_PERSONAS.find((p) => p.id === this.config.personaId) || VOICE_PERSONAS[0]
    const voice = this.getBestVoiceForPersona(persona)

    const utter = new SpeechSynthesisUtterance(text)
    if (voice) utter.voice = voice
    utter.volume = Math.max(0, Math.min(1, this.config.volume))
    utter.rate = this.config.personaId === 'custom' ? this.config.rate : persona.rate
    utter.pitch = this.config.personaId === 'custom' ? this.config.pitch : persona.pitch

    utter.onstart = () => {
      audioMixer.setNarratorDucking(true)
      options?.onStart?.()
      this.speechListeners.forEach((l) => l.onStart?.())
      this.notify()
    }

    utter.onend = () => {
      audioMixer.setNarratorDucking(false)
      this.currentUtterance = null
      options?.onEnd?.()
      this.speechListeners.forEach((l) => l.onEnd?.())
      this.notify()
    }

    utter.onerror = () => {
      audioMixer.setNarratorDucking(false)
      this.currentUtterance = null
      options?.onEnd?.()
      this.speechListeners.forEach((l) => l.onEnd?.())
      this.notify()
    }

    this.currentUtterance = utter
    this.synth.speak(utter)
  }

  private ensureStudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
    if (!AudioCtx) return null
    if (!this.studioCtx) {
      this.studioCtx = new AudioCtx()
      // Build a subtle 0.55s stone-hall impulse for dark fantasy atmosphere
      const sr = this.studioCtx.sampleRate
      const len = Math.floor(sr * 0.55)
      const ir = this.studioCtx.createBuffer(2, len, sr)
      for (let ch = 0; ch < 2; ch++) {
        const data = ir.getChannelData(ch)
        for (let i = 0; i < len; i++) {
          const decay = Math.pow(1 - i / len, 2.8)
          data[i] = (Math.random() * 2 - 1) * decay * 0.5
        }
      }
      this.studioImpulse = ir
    }
    if (this.studioCtx.state === 'suspended') {
      void this.studioCtx.resume().catch(() => {})
    }
    return this.studioCtx
  }

  private playBufferWithStudioChain = async (
    arrayBuffer: ArrayBuffer,
    options?: {
      onStart?: () => void
      onEnd?: () => void
    }
  ): Promise<boolean> => {
    const ctx = this.ensureStudioContext()
    if (!ctx) return false
    const audioBuf = await ctx.decodeAudioData(arrayBuffer.slice(0))
    const src = ctx.createBufferSource()
    src.buffer = audioBuf

    const warmth = ctx.createBiquadFilter()
    warmth.type = 'lowshelf'
    warmth.frequency.value = 180
    warmth.gain.value = 2.5

    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -18
    comp.ratio.value = 3

    const dryGain = ctx.createGain()
    dryGain.gain.value = 0.92

    const wetGain = ctx.createGain()
    wetGain.gain.value = 0.12

    const masterGain = ctx.createGain()
    masterGain.gain.value = Math.max(0, Math.min(1, this.config.volume))

    src.connect(warmth)
    warmth.connect(comp)
    comp.connect(dryGain)
    dryGain.connect(masterGain)

    if (this.studioImpulse) {
      const convolver = ctx.createConvolver()
      convolver.buffer = this.studioImpulse
      comp.connect(convolver)
      convolver.connect(wetGain)
      wetGain.connect(masterGain)
    }

    masterGain.connect(ctx.destination)
    this.studioSource = src

    audioMixer.setNarratorDucking(true)
    options?.onStart?.()
    this.speechListeners.forEach((l) => l.onStart?.())
    this.notify()

    src.onended = () => {
      if (this.studioSource === src) {
        this.studioSource = null
      }
      audioMixer.setNarratorDucking(false)
      options?.onEnd?.()
      this.speechListeners.forEach((l) => l.onEnd?.())
      this.notify()
    }
    src.start(0)
    return true
  }

  private speakNeuralWithFallback = async (
    text: string,
    options?: {
      onStart?: () => void
      onEnd?: () => void
    }
  ) => {
    try {
      const geminiKey = getStoredGeminiKey()
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (geminiKey) headers['x-gemini-api-key'] = geminiKey

      const res = await fetch('/api/tts', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: text.slice(0, 1400),
          voice: this.config.neuralVoice || 'onyx',
          personaId: this.config.personaId,
        }),
      })
      if (!res.ok) {
        this.speakBrowser(text, options)
        return
      }
      const wavBytes = await res.arrayBuffer()
      try {
        if (await this.playBufferWithStudioChain(wavBytes, options)) {
          return
        }
      } catch {
        // Fall through to HTMLAudioElement playback
      }

      const blob = new Blob([wavBytes], { type: res.headers.get('content-type') || 'audio/wav' })
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      audio.volume = Math.max(0, Math.min(1, this.config.volume))
      this.currentAudio = audio
      this.currentAudioUrl = url

      audio.onplay = () => {
        audioMixer.setNarratorDucking(true)
        options?.onStart?.()
        this.speechListeners.forEach((l) => l.onStart?.())
        this.notify()
      }
      const cleanup = () => {
        audioMixer.setNarratorDucking(false)
        if (this.currentAudioUrl) {
          URL.revokeObjectURL(this.currentAudioUrl)
          this.currentAudioUrl = null
        }
        this.currentAudio = null
        options?.onEnd?.()
        this.speechListeners.forEach((l) => l.onEnd?.())
        this.notify()
      }
      audio.onended = cleanup
      audio.onerror = cleanup
      await audio.play()
    } catch {
      this.speakBrowser(text, options)
    }
  }

  public stop = () => {
    audioMixer.setNarratorDucking(false)
    if (this.studioSource) {
      try {
        this.studioSource.onended = null
        this.studioSource.stop()
        this.studioSource.disconnect()
      } catch {}
      this.studioSource = null
    }
    if (this.currentAudio) {
      try {
        this.currentAudio.pause()
        this.currentAudio.currentTime = 0
      } catch {}
      this.currentAudio = null
    }
    if (this.currentAudioUrl && typeof URL !== 'undefined') {
      try {
        URL.revokeObjectURL(this.currentAudioUrl)
      } catch {}
      this.currentAudioUrl = null
    }
    if (this.synth) {
      this.synth.cancel()
    }
    this.currentUtterance = null
    this.notify()
  }

  public isSpeaking = (): boolean => {
    return Boolean(
      this.synth?.speaking ||
        this.currentUtterance ||
        this.studioSource ||
        (this.currentAudio && !this.currentAudio.paused)
    )
  }

  public testVoice = (personaId?: string) => {
    const id = personaId || this.config.personaId
    const persona = VOICE_PERSONAS.find((p) => p.id === id) || VOICE_PERSONAS[0]
    this.speak(persona.sampleQuote, { force: true })
  }

  // -------------------------------------------------------------
  // Speech Recognition (Voice-to-Text / STT)
  // -------------------------------------------------------------
  private initRecognition() {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRec) return

    try {
      this.recognition = new SpeechRec()
      this.recognition.continuous = false
      this.recognition.interimResults = true
      this.recognition.lang = this.config.language || 'en-US'
    } catch (err) {
      console.warn('SpeechRecognition initialization error:', err)
    }
  }

  public isSTTSupported = (): boolean => {
    return Boolean(
      typeof window !== 'undefined' &&
        ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
    )
  }

  public isListening = (): boolean => {
    return this.isListeningState
  }

  public startListening = (callbacks: {
    onResult: (transcript: string, isFinal: boolean) => void
    onError?: (error: string) => void
    onEnd?: () => void
  }): boolean => {
    if (!this.recognition) {
      this.initRecognition()
    }
    if (!this.recognition) {
      callbacks.onError?.('Speech recognition is not supported in this browser.')
      return false
    }

    this.stopListening()

    this.recognition.lang = this.config.language || 'en-US'

    this.recognition.onresult = (event: any) => {
      let interim = ''
      let final = ''
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          final += event.results[i][0].transcript
        } else {
          interim += event.results[i][0].transcript
        }
      }
      callbacks.onResult(final || interim, Boolean(final))
    }

    this.recognition.onerror = (event: any) => {
      this.isListeningState = false
      callbacks.onError?.(event.error || 'Speech recognition error')
      this.notify()
    }

    this.recognition.onend = () => {
      this.isListeningState = false
      callbacks.onEnd?.()
      this.notify()
    }

    try {
      this.recognition.start()
      this.isListeningState = true
      this.notify()
      return true
    } catch (err: any) {
      this.isListeningState = false
      callbacks.onError?.(err?.message || 'Could not start microphone')
      return false
    }
  }

  public stopListening = () => {
    if (this.recognition && this.isListeningState) {
      try {
        this.recognition.stop()
      } catch {}
    }
    this.isListeningState = false
    this.notify()
  }
}

export const voiceManager = new VoiceManager()

