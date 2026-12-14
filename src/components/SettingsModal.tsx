import React, { useState, useEffect } from 'react'
import { soundFX } from '../audio/SoundFX'
import {
  audioMixer,
  type AmbienceIntensity,
  type AudioConfig,
  type MusicPresetId,
} from '../audio/AudioMixer'
import { musicEngine, MUSIC_PRESETS, type ActiveTrackInfo } from '../audio/MusicEngine'
import type { AIProviderId, HealthResponse } from '../../shared/types'
import {
  getStoredGeminiKey,
  setStoredGeminiKey,
  getStoredOpenAIKey,
  setStoredOpenAIKey,
  getStoredProvider,
  setStoredProvider,
} from '../utils/apiKeys'
import { CURATED_GEMINI_MODELS, type CuratedGeminiModel } from '../../shared/aiGeminiShared'
import { fetchLiveGeminiModels } from '../utils/geminiClient'
import {
  getAIRateConfig,
  setAIRateConfig,
  getCurrentRpm,
  getDailyStats,
  getAllTimeStats,
  getRecentAILogs,
  resetUsageMetrics,
  subscribeRateManager,
  type AIRateConfig,
  type AIRequestLogEntry,
} from '../utils/aiRateManager'
import {
  voiceManager,
  VOICE_PERSONAS,
  type VoicePersona,
  type VoiceConfig,
  type NeuralVoiceId,
} from '../utils/voiceManager'
import {
  GRAPHICS_TIER_LABELS,
  getPresetConfig,
  getStoredGraphicsConfig,
  probeHardwareCapabilities,
  resetGraphicsToAuto,
  saveGraphicsConfig,
  subscribeGraphicsConfig,
  type AntialiasMode,
  type GraphicsConfig,
  type GraphicsTierId,
  type GtaoMode,
  type HardwareProbeResult,
  type ShadowQuality,
} from '../engine/GraphicsSettings'

export type SettingsTabId = 'keys' | 'graphics' | 'voice' | 'rate'

interface SettingsModalProps {
  currentProvider?: AIProviderId
  health?: HealthResponse | null
  initialTab?: SettingsTabId
  onProviderChange?: (provider: AIProviderId) => void
  onHealthUpdate?: (health: HealthResponse) => void
  onClose: () => void
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  currentProvider,
  health: initialHealth,
  initialTab = 'keys',
  onProviderChange,
  onHealthUpdate,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab)
  const [health, setHealth] = useState<HealthResponse | null | undefined>(initialHealth)
  const [audioConfig, setAudioConfigState] = useState<AudioConfig>(() => audioMixer.getConfig())
  const [trackInfo, setTrackInfo] = useState<ActiveTrackInfo>(() => musicEngine.getActiveTrackInfo())

  // Browser-stored personal API keys
  const [geminiKey, setGeminiKey] = useState<string>(getStoredGeminiKey)
  const [geminiInput, setGeminiInput] = useState('')
  const [openaiKey, setOpenaiKey] = useState<string>(getStoredOpenAIKey)
  const [openaiInput, setOpenaiInput] = useState('')
  const [provider, setProvider] = useState<AIProviderId>(() => {
    return currentProvider || getStoredProvider()
  })
  const [activeKeyConfig, setActiveKeyConfig] = useState<'gemini' | 'openai'>(() => {
    const p = currentProvider || getStoredProvider()
    return p === 'openai' ? 'openai' : 'gemini'
  })

  const [isSavingKey, setIsSavingKey] = useState(false)
  const [keySaveMsg, setKeySaveMsg] = useState<string | null>(null)
  const [liveGeminiModels, setLiveGeminiModels] = useState<CuratedGeminiModel[]>([])
  const [isLoadingGeminiModels, setIsLoadingGeminiModels] = useState(false)
  const [geminiModelsError, setGeminiModelsError] = useState<string | null>(null)
  const [geminiModelsSource, setGeminiModelsSource] = useState<'live' | 'curated'>('curated')

  // Rate & Usage Manager State
  const [rateConfig, setRateConfigState] = useState<AIRateConfig>(() => getAIRateConfig())
  const [currentRpm, setCurrentRpmState] = useState<number>(() => getCurrentRpm())
  const [dailyStats, setDailyStats] = useState(() => getDailyStats())
  const [allTimeStats, setAllTimeStats] = useState(() => getAllTimeStats())
  const [recentLogs, setRecentLogs] = useState<AIRequestLogEntry[]>(() => getRecentAILogs())

  // Voice Manager State
  const [voiceConfig, setVoiceConfigState] = useState<VoiceConfig>(() => voiceManager.getConfig())
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>(() => voiceManager.getVoices())
  const [isVoiceSpeaking, setIsVoiceSpeaking] = useState<boolean>(() => voiceManager.isSpeaking())
  const [testingPersonaId, setTestingPersonaId] = useState<string | null>(null)
  const [sttTestTranscript, setSttTestTranscript] = useState<string | null>(null)
  const [isSttTesting, setIsSttTesting] = useState<boolean>(false)

  // Adaptive Graphics Settings State
  const [graphicsConfig, setGraphicsConfigState] = useState<GraphicsConfig>(() => getStoredGraphicsConfig())
  const [hardwareInfo] = useState<HardwareProbeResult>(() => probeHardwareCapabilities())

  useEffect(() => {
    return subscribeGraphicsConfig((nextCfg) => {
      setGraphicsConfigState(nextCfg)
    })
  }, [])

  const updateGraphics = (patch: Partial<GraphicsConfig>) => {
    const saved = saveGraphicsConfig({
      ...graphicsConfig,
      ...patch,
      autoDetect: false,
    })
    setGraphicsConfigState(saved)
    soundFX.playClick()
  }

  const applyGraphicsPreset = (tier: GraphicsTierId) => {
    const saved = saveGraphicsConfig(
      getPresetConfig(tier, { autoDetect: false, autoAdaptOnLag: graphicsConfig.autoAdaptOnLag })
    )
    setGraphicsConfigState(saved)
    soundFX.playClick()
  }

  useEffect(() => {
    const unsubVoice = voiceManager.subscribe(() => {
      setVoiceConfigState(voiceManager.getConfig())
      setAvailableVoices(voiceManager.getVoices())
      setIsVoiceSpeaking(voiceManager.isSpeaking())
    })
    return () => unsubVoice()
  }, [])

  useEffect(() => {
    const unsubAudio = audioMixer.subscribe(() => {
      setAudioConfigState(audioMixer.getConfig())
      setTrackInfo(musicEngine.getActiveTrackInfo())
    })
    const unsubMusic = musicEngine.subscribe(() => {
      setTrackInfo(musicEngine.getActiveTrackInfo())
    })
    return () => {
      unsubAudio()
      unsubMusic()
    }
  }, [])

  // Real-time listener for rate manager updates
  useEffect(() => {
    const unsub = subscribeRateManager(() => {
      setRateConfigState(getAIRateConfig())
      setCurrentRpmState(getCurrentRpm())
      setDailyStats(getDailyStats())
      setAllTimeStats(getAllTimeStats())
      setRecentLogs(getRecentAILogs())
    })
    const timer = setInterval(() => {
      setCurrentRpmState(getCurrentRpm())
    }, 2000)
    return () => {
      unsub()
      clearInterval(timer)
    }
  }, [])

  const isGeminiReady = Boolean(geminiKey || health?.providers?.gemini)
  const isOpenAIReady = Boolean(openaiKey || health?.providers?.openai)

  const loadLiveGeminiModels = async (forceRefresh = false, overrideKey?: string) => {
    const activeKey = (overrideKey ?? geminiKey).trim()
    if (!activeKey && !health?.providers?.gemini) {
      setLiveGeminiModels([])
      setGeminiModelsSource('curated')
      setGeminiModelsError(null)
      return
    }
    setIsLoadingGeminiModels(true)
    setGeminiModelsError(null)
    try {
      let models: CuratedGeminiModel[] = []
      if (activeKey) {
        models = await fetchLiveGeminiModels(activeKey, { forceRefresh })
      } else {
        const res = await fetch('/api/gemini-models')
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !Array.isArray(data?.models)) {
          throw new Error(data?.error || `HTTP ${res.status}`)
        }
        models = data.models
      }
      if (models.length > 0) {
        setLiveGeminiModels(models)
        setGeminiModelsSource('live')
      } else {
        setLiveGeminiModels([])
        setGeminiModelsSource('curated')
      }
    } catch (err: any) {
      setGeminiModelsError(err?.message || 'Could not reach live Gemini models list')
      setGeminiModelsSource('curated')
    } finally {
      setIsLoadingGeminiModels(false)
    }
  }

  useEffect(() => {
    void loadLiveGeminiModels(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geminiKey, health?.providers?.gemini])

  const updateAudio = (patch: Partial<AudioConfig>) => {
    const next = audioMixer.updateConfig(patch)
    setAudioConfigState(next)
  }

  const handleProviderSelect = (p: AIProviderId) => {
    setProvider(p)
    setStoredProvider(p)
    onProviderChange?.(p)
    if (p === 'gemini' || p === 'openai') {
      setActiveKeyConfig(p)
    }
    soundFX.playClick()
  }

  const handleSaveGeminiKey = async () => {
    if (!geminiInput.trim()) return
    setIsSavingKey(true)
    setKeySaveMsg(null)
    soundFX.playClick()

    const cleanKey = geminiInput.trim()
    setStoredGeminiKey(cleanKey)
    setGeminiKey(cleanKey)
    setGeminiInput('')

    setStoredProvider('gemini')
    setProvider('gemini')
    setActiveKeyConfig('gemini')
    onProviderChange?.('gemini')

    // Also notify backend if locally running with server disk access
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ geminiApiKey: cleanKey, defaultProvider: 'gemini' }),
      })
      const data = await res.json()
      if (data.ok) {
        setHealth(data)
        onHealthUpdate?.(data)
      }
    } catch {}

    setKeySaveMsg('✅ Gemini API key saved to your browser! Ready to play.')
    soundFX.playCriticalHit()
    setIsSavingKey(false)
    void loadLiveGeminiModels(true, cleanKey)
  }

  const handleClearGeminiKey = () => {
    soundFX.playClick()
    setStoredGeminiKey('')
    setGeminiKey('')
    setGeminiInput('')
    if (provider === 'gemini') {
      const nextProvider = isOpenAIReady ? 'openai' : 'gemini'
      setProvider(nextProvider)
      setStoredProvider(nextProvider)
      onProviderChange?.(nextProvider)
    }
    setKeySaveMsg('🗑️ Gemini key removed from this browser.')
  }

  const handleSaveOpenAIKey = async () => {
    if (!openaiInput.trim()) return
    setIsSavingKey(true)
    setKeySaveMsg(null)
    soundFX.playClick()

    const cleanKey = openaiInput.trim()
    setStoredOpenAIKey(cleanKey)
    setOpenaiKey(cleanKey)
    setOpenaiInput('')

    setStoredProvider('openai')
    setProvider('openai')
    setActiveKeyConfig('openai')
    onProviderChange?.('openai')

    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ openaiApiKey: cleanKey, defaultProvider: 'openai' }),
      })
      const data = await res.json()
      if (data.ok) {
        setHealth(data)
        onHealthUpdate?.(data)
      }
    } catch {}

    setKeySaveMsg('✅ OpenAI API key saved to your browser!')
    soundFX.playCriticalHit()
    setIsSavingKey(false)
  }

  const handleClearOpenAIKey = () => {
    soundFX.playClick()
    setStoredOpenAIKey('')
    setOpenaiKey('')
    setOpenaiInput('')
    if (provider === 'openai') {
      const nextProvider = isGeminiReady ? 'gemini' : 'openai'
      setProvider(nextProvider)
      setStoredProvider(nextProvider)
      onProviderChange?.(nextProvider)
    }
    setKeySaveMsg('🗑️ OpenAI key removed from this browser.')
  }

  const handleUpdateVoiceConfig = (changes: Partial<VoiceConfig>) => {
    soundFX.playClick()
    voiceManager.updateConfig(changes)
    setVoiceConfigState((prev) => ({ ...prev, ...changes }))
  }

  const handleTestPersona = (persona: VoicePersona) => {
    soundFX.playClick()
    setTestingPersonaId(persona.id)
    voiceManager.speak(persona.sampleQuote, {
      force: true,
      onEnd: () => setTestingPersonaId(null),
    })
  }

  const handleStopVoice = () => {
    soundFX.playClick()
    voiceManager.stop()
    setTestingPersonaId(null)
  }

  const handleToggleSTTTest = () => {
    soundFX.playClick()
    if (isSttTesting) {
      voiceManager.stopListening()
      setIsSttTesting(false)
    } else {
      setSttTestTranscript('🎙️ Listening... Speak into your microphone now!')
      setIsSttTesting(true)
      const ok = voiceManager.startListening({
        onResult: (t, isFinal) => {
          setSttTestTranscript(t)
          if (isFinal) setIsSttTesting(false)
        },
        onError: (err) => {
          setSttTestTranscript(`⚠️ ${err}`)
          setIsSttTesting(false)
        },
        onEnd: () => {
          setIsSttTesting(false)
        },
      })
      if (!ok) {
        setSttTestTranscript('⚠️ Could not start microphone recognition.')
        setIsSttTesting(false)
      }
    }
  }

  const updateRateConfig = (changes: Partial<AIRateConfig>) => {
    soundFX.playClick()
    setAIRateConfig(changes)
    setRateConfigState((prev) => ({ ...prev, ...changes }))
  }

  const handleResetMetrics = () => {
    if (window.confirm('Reset all AI usage tracking metrics and recent call logs?')) {
      soundFX.playClick()
      resetUsageMetrics()
    }
  }

  const maskKey = (k: string) => {
    if (k.length <= 8) return '••••••••'
    return `${k.substring(0, 6)}••••••••${k.substring(k.length - 4)}`
  }

  const rpmPercent = Math.min(100, Math.round((currentRpm / (rateConfig.maxRpm || 15)) * 100))
  const rpmColor = rpmPercent >= 85 ? '#ef4444' : rpmPercent >= 60 ? '#f59e0b' : '#10b981'

  const effectiveGeminiModels: CuratedGeminiModel[] = React.useMemo(() => {
    const merged = new Map<string, CuratedGeminiModel>()
    for (const m of liveGeminiModels) {
      merged.set(m.id, m)
    }
    for (const c of CURATED_GEMINI_MODELS) {
      if (!merged.has(c.id)) {
        merged.set(c.id, c)
      }
    }
    return Array.from(merged.values())
  }, [liveGeminiModels])

  const effectiveGeminiIds = React.useMemo(
    () => effectiveGeminiModels.map((m) => m.id),
    [effectiveGeminiModels]
  )

  const renderGeminiModelPicker = (compact = false) => {
    const isKnownModel = effectiveGeminiIds.includes(rateConfig.geminiModel)
    const liveGroup = effectiveGeminiModels.filter((m) => m.isLive)
    const curatedGroup = effectiveGeminiModels.filter((m) => !m.isLive)
    return (
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '6px' }}>
          <label style={{ fontSize: '11px', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>Gemini Model</span>
            {geminiModelsSource === 'live' && liveGroup.length > 0 ? (
              <span style={{ fontSize: '9px', background: 'rgba(16, 185, 129, 0.2)', color: '#34d399', padding: '1px 5px', borderRadius: '3px', fontWeight: 'bold' }}>
                ✓ {liveGroup.length} LIVE
              </span>
            ) : (
              <span style={{ fontSize: '9px', background: 'rgba(148, 163, 184, 0.16)', color: '#94a3b8', padding: '1px 5px', borderRadius: '3px' }}>
                CURATED
              </span>
            )}
          </label>
          {isGeminiReady && (
            <button
              type="button"
              onClick={() => {
                soundFX.playClick()
                void loadLiveGeminiModels(true)
              }}
              disabled={isLoadingGeminiModels}
              style={{
                background: 'rgba(46, 204, 113, 0.12)',
                border: '1px solid rgba(46, 204, 113, 0.35)',
                color: '#86efac',
                borderRadius: '4px',
                padding: '1px 6px',
                fontSize: '9.5px',
                cursor: isLoadingGeminiModels ? 'wait' : 'pointer',
              }}
              title="Query Google Gemini API for all live models available to your key"
            >
              {isLoadingGeminiModels ? '⏳ Refreshing...' : '🔄 Refresh Live'}
            </button>
          )}
        </div>
        <select
          value={isKnownModel ? rateConfig.geminiModel : 'custom'}
          onChange={(e) => {
            if (e.target.value !== 'custom') {
              updateRateConfig({ geminiModel: e.target.value })
            }
          }}
          style={{
            width: '100%',
            padding: compact ? '6px 8px' : '5px 8px',
            background: 'rgba(0,0,0,0.5)',
            border: '1px solid rgba(255,255,255,0.15)',
            color: '#fff',
            borderRadius: '4px',
            fontSize: '11px',
          }}
        >
          {liveGroup.length > 0 && (
            <optgroup label={`Live Models for Your Key (${liveGroup.length})`}>
              {liveGroup.map((m) => (
                <option key={`live_${m.id}`} value={m.id}>
                  {m.label}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={liveGroup.length > 0 ? 'Additional Curated Presets' : 'Curated Gemini Models'}>
            {curatedGroup.map((m) => (
              <option key={`curated_${m.id}`} value={m.id}>
                {m.label}
              </option>
            ))}
          </optgroup>
          <option value="custom">✏️ Custom Model ID (Enter below)...</option>
        </select>
        {geminiModelsError && (
          <div style={{ fontSize: '9.5px', color: '#fbbf24', marginTop: '4px' }}>
            ⚠️ Live sync unavailable ({geminiModelsError.slice(0, 60)}) — showing curated models.
          </div>
        )}
        {!isKnownModel && (
          <input
            type="text"
            placeholder="Enter custom Gemini model ID (e.g. gemini-2.5-flash)..."
            value={rateConfig.geminiModel}
            onChange={(e) => updateRateConfig({ geminiModel: e.target.value.trim() })}
            style={{
              width: '100%',
              marginTop: '6px',
              padding: '5px 8px',
              background: 'rgba(20, 24, 38, 0.9)',
              border: '1px solid #fbbf24',
              color: '#fbbf24',
              borderRadius: '4px',
              fontSize: '11px',
              boxSizing: 'border-box',
            }}
          />
        )}
      </div>
    )
  }

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        background: 'rgba(0, 0, 0, 0.78)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 150,
        padding: '20px',
      }}
    >
      <div
        className="fantasy-panel filigree"
        style={{
          width: 'min(620px, 95vw)',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          padding: '24px',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid var(--border-gold)',
            paddingBottom: '12px',
          }}
        >
          <div>
            <h2 className="gold-title" style={{ fontSize: '22px', margin: 0 }}>
              Game & AI Settings
            </h2>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Manage personal API keys, rate usage, cooldown pacing & audio
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#fff', fontSize: '20px', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>

        {/* Tab Selector */}
        <div
          style={{
            display: 'flex',
            gap: '8px',
            marginTop: '12px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            paddingBottom: '8px',
          }}
        >
          <button
            onClick={() => {
              soundFX.playClick()
              setActiveTab('keys')
            }}
            style={{
              flex: 1,
              padding: '8px 4px',
              fontSize: '11.5px',
              fontWeight: 'bold',
              borderRadius: '5px',
              cursor: 'pointer',
              border: activeTab === 'keys' ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.1)',
              background: activeTab === 'keys' ? 'rgba(212, 175, 55, 0.2)' : 'rgba(0,0,0,0.3)',
              color: activeTab === 'keys' ? '#fbbf24' : '#94a3b8',
              whiteSpace: 'nowrap',
            }}
          >
            🔑 AI Keys & Audio
          </button>

          <button
            onClick={() => {
              soundFX.playClick()
              setActiveTab('graphics')
            }}
            style={{
              flex: 1,
              padding: '8px 4px',
              fontSize: '11.5px',
              fontWeight: 'bold',
              borderRadius: '5px',
              cursor: 'pointer',
              border: activeTab === 'graphics' ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.1)',
              background: activeTab === 'graphics' ? 'rgba(212, 175, 55, 0.2)' : 'rgba(0,0,0,0.3)',
              color: activeTab === 'graphics' ? '#fbbf24' : '#94a3b8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              whiteSpace: 'nowrap',
            }}
          >
            <span>🎨 Graphics</span>
            <span style={{ fontSize: '9px', background: 'rgba(251, 191, 36, 0.18)', color: '#fde68a', padding: '1px 5px', borderRadius: '4px' }}>
              {graphicsConfig.tier === 'ps5_ultra' ? 'ULTRA' : graphicsConfig.tier.toUpperCase()}
            </span>
          </button>

          <button
            onClick={() => {
              soundFX.playClick()
              setActiveTab('voice')
            }}
            style={{
              flex: 1,
              padding: '8px 4px',
              fontSize: '11.5px',
              fontWeight: 'bold',
              borderRadius: '5px',
              cursor: 'pointer',
              border: activeTab === 'voice' ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.1)',
              background: activeTab === 'voice' ? 'rgba(212, 175, 55, 0.2)' : 'rgba(0,0,0,0.3)',
              color: activeTab === 'voice' ? '#fbbf24' : '#94a3b8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              whiteSpace: 'nowrap',
            }}
          >
            <span>🗣️ Narrator & Voice</span>
            {voiceConfig.enabled && (
              <span style={{ fontSize: '9px', background: 'rgba(34, 197, 94, 0.25)', color: '#86efac', padding: '1px 5px', borderRadius: '4px' }}>
                ON
              </span>
            )}
          </button>

          <button
            onClick={() => {
              soundFX.playClick()
              setActiveTab('rate')
            }}
            style={{
              flex: 1,
              padding: '8px 4px',
              fontSize: '11.5px',
              fontWeight: 'bold',
              borderRadius: '5px',
              cursor: 'pointer',
              border: activeTab === 'rate' ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.1)',
              background: activeTab === 'rate' ? 'rgba(212, 175, 55, 0.2)' : 'rgba(0,0,0,0.3)',
              color: activeTab === 'rate' ? '#fbbf24' : '#94a3b8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
            }}
          >
            <span>📊 Usage Manager</span>
            <span
              style={{
                fontSize: '9.5px',
                padding: '1px 5px',
                borderRadius: '8px',
                background: rpmPercent > 70 ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.2)',
                color: rpmColor,
              }}
            >
              {currentRpm} RPM
            </span>
          </button>
        </div>

        {/* Tab Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 2px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* TAB 1: KEYS & AUDIO */}
          {activeTab === 'keys' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Feedback toast message */}
              {keySaveMsg && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: '4px',
                    background: keySaveMsg.includes('✅') ? 'rgba(46, 204, 113, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                    border: `1px solid ${keySaveMsg.includes('✅') ? 'rgba(46, 204, 113, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
                    fontSize: '11.5px',
                    color: keySaveMsg.includes('✅') ? '#a7f3d0' : '#fca5a5',
                  }}
                >
                  {keySaveMsg}
                </div>
              )}

              {/* Encouragement Alert Banner when no keys are configured */}
              {!isGeminiReady && !isOpenAIReady && (
                <div
                  style={{
                    padding: '12px 16px',
                    borderRadius: '6px',
                    background: 'linear-gradient(135deg, rgba(120, 53, 15, 0.4) 0%, rgba(69, 26, 3, 0.6) 100%)',
                    border: '1.5px solid rgba(245, 158, 11, 0.65)',
                    display: 'flex',
                    gap: '12px',
                    alignItems: 'flex-start',
                    boxShadow: '0 0 16px rgba(245, 158, 11, 0.2)',
                  }}
                >
                  <span style={{ fontSize: '22px', lineHeight: 1 }}>🌟</span>
                  <div style={{ fontSize: '11.5px', lineHeight: 1.45, color: '#fed7aa' }}>
                    <div style={{ color: '#fbbf24', fontWeight: 'bold', fontSize: '12px', marginBottom: '2px' }}>
                      Recommended for the Best Experience
                    </div>
                    <div>
                      Infinity World runs best with an active AI model to dynamically mold stories, adjudicate creative freeform actions, and command tactical foes.
                    </div>
                    <div style={{ marginTop: '6px' }}>
                      <strong>Google Gemini offers a free tier</strong> with generous limits. Get a key in under 1 minute from{' '}
                      <a
                        href="https://aistudio.google.com/app/apikey"
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#38bdf8', textDecoration: 'underline', fontWeight: 'bold' }}
                      >
                        Google AI Studio ↗
                      </a>{' '}
                      and paste it below. Keys are stored privately in your browser only.
                    </div>
                  </div>
                </div>
              )}

              {/* Provider Selection */}
              <div>
                <label style={{ fontSize: '12px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 'bold' }}>
                  Select AI Game Master Provider
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '8px' }}>
                  <button
                    onClick={() => handleProviderSelect('gemini')}
                    className="fantasy-button"
                    style={{
                      padding: '8px',
                      fontSize: '11px',
                      flexDirection: 'column',
                      borderColor: provider === 'gemini' ? 'var(--gold-light)' : 'rgba(255,255,255,0.1)',
                      background: provider === 'gemini' ? 'rgba(46, 204, 113, 0.15)' : 'rgba(0,0,0,0.3)',
                    }}
                  >
                    <div style={{ fontSize: '16px' }}>⚡</div>
                    <div style={{ fontWeight: 'bold' }}>Google Gemini</div>
                    <div style={{ fontSize: '9px', color: '#94a3b8' }}>{rateConfig.geminiModel}</div>
                    <div style={{ fontSize: '9px', color: isGeminiReady ? '#2ecc71' : '#e74c3c' }}>
                      {isGeminiReady ? (geminiKey ? 'Ready (Browser)' : 'Ready (Env)') : 'No Key'}
                    </div>
                  </button>

                  <button
                    onClick={() => handleProviderSelect('openai')}
                    className="fantasy-button"
                    style={{
                      padding: '8px',
                      fontSize: '11px',
                      flexDirection: 'column',
                      borderColor: provider === 'openai' ? 'var(--gold-light)' : 'rgba(255,255,255,0.1)',
                      background: provider === 'openai' ? 'rgba(52, 152, 219, 0.15)' : 'rgba(0,0,0,0.3)',
                    }}
                  >
                    <div style={{ fontSize: '16px' }}>🤖</div>
                    <div style={{ fontWeight: 'bold' }}>OpenAI 4o</div>
                    <div style={{ fontSize: '9px', color: isOpenAIReady ? '#2ecc71' : '#e74c3c' }}>
                      {isOpenAIReady ? (openaiKey ? 'Ready (Browser)' : 'Ready (Env)') : 'No Key'}
                    </div>
                  </button>
                </div>

                {/* Quick Toggle for in-game stats */}
                <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '11px', color: '#cbd5e1' }}>
                    <input
                      type="checkbox"
                      checked={rateConfig.showInGameAiStats}
                      onChange={(e) => updateRateConfig({ showInGameAiStats: e.target.checked })}
                      style={{ accentColor: '#fbbf24' }}
                    />
                    <span>Show in-game AI DM activity & rate limits HUD</span>
                  </label>
                  <span style={{ fontSize: '10px', color: rateConfig.showInGameAiStats ? '#34d399' : '#94a3b8' }}>
                    {rateConfig.showInGameAiStats ? '● Visible' : 'Hidden'}
                  </span>
                </div>
              </div>

              {/* API Key Configuration Section (Dynamically switches to match selected provider) */}
              <div style={{ marginTop: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 'bold' }}>
                    Configure AI API Key
                  </label>
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                    Active Provider: <strong style={{ color: provider === 'openai' ? '#38bdf8' : '#2ecc71' }}>
                      {provider === 'openai' ? `OpenAI (${rateConfig.openaiModel})` : `Gemini (${rateConfig.geminiModel})`}
                    </strong>
                  </span>
                </div>

                {/* Sub-Tabs to select between Gemini & OpenAI configuration */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playClick()
                      setActiveKeyConfig('gemini')
                    }}
                    style={{
                      padding: '8px 12px',
                      fontSize: '11px',
                      fontWeight: 'bold',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      transition: 'all 0.15s ease',
                      border: activeKeyConfig === 'gemini' ? '1.5px solid #2ecc71' : '1px solid rgba(255,255,255,0.12)',
                      background: activeKeyConfig === 'gemini' ? 'rgba(46, 204, 113, 0.18)' : 'rgba(0,0,0,0.35)',
                      color: activeKeyConfig === 'gemini' ? '#2ecc71' : '#cbd5e1',
                    }}
                  >
                    <span>⚡ Google Gemini</span>
                    {geminiKey ? (
                      <span style={{ fontSize: '9px', background: '#2ecc71', color: '#000', padding: '1px 5px', borderRadius: '3px', fontWeight: 'bold' }}>
                        SAVED
                      </span>
                    ) : health?.providers?.gemini ? (
                      <span style={{ fontSize: '9px', background: 'rgba(46,204,113,0.3)', color: '#a7f3d0', padding: '1px 5px', borderRadius: '3px' }}>
                        ENV
                      </span>
                    ) : (
                      <span style={{ fontSize: '9px', background: 'rgba(239,68,68,0.2)', color: '#fca5a5', padding: '1px 5px', borderRadius: '3px' }}>
                        NO KEY
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playClick()
                      setActiveKeyConfig('openai')
                    }}
                    style={{
                      padding: '8px 12px',
                      fontSize: '11px',
                      fontWeight: 'bold',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      transition: 'all 0.15s ease',
                      border: activeKeyConfig === 'openai' ? '1.5px solid #38bdf8' : '1px solid rgba(255,255,255,0.12)',
                      background: activeKeyConfig === 'openai' ? 'rgba(56, 189, 248, 0.18)' : 'rgba(0,0,0,0.35)',
                      color: activeKeyConfig === 'openai' ? '#38bdf8' : '#cbd5e1',
                    }}
                  >
                    <span>🤖 OpenAI (ChatGPT)</span>
                    {openaiKey ? (
                      <span style={{ fontSize: '9px', background: '#38bdf8', color: '#000', padding: '1px 5px', borderRadius: '3px', fontWeight: 'bold' }}>
                        SAVED
                      </span>
                    ) : health?.providers?.openai ? (
                      <span style={{ fontSize: '9px', background: 'rgba(56,189,248,0.3)', color: '#bae6fd', padding: '1px 5px', borderRadius: '3px' }}>
                        ENV
                      </span>
                    ) : (
                      <span style={{ fontSize: '9px', background: 'rgba(239,68,68,0.2)', color: '#fca5a5', padding: '1px 5px', borderRadius: '3px' }}>
                        NO KEY
                      </span>
                    )}
                  </button>
                </div>

                {/* Gemini Key Card */}
                {activeKeyConfig === 'gemini' && (
                  <div style={{ padding: '14px', background: 'rgba(46, 204, 113, 0.05)', borderRadius: '6px', border: '1px solid rgba(46, 204, 113, 0.25)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '14px' }}>⚡</span>
                        <span style={{ fontSize: '12px', color: 'var(--text-gold)', fontWeight: 'bold' }}>
                          Your Google Gemini API Key
                        </span>
                        {provider === 'gemini' && (
                          <span style={{ fontSize: '9px', background: 'rgba(46,204,113,0.25)', color: '#2ecc71', padding: '1px 6px', borderRadius: '3px', fontWeight: 'bold' }}>
                            ACTIVE PROVIDER
                          </span>
                        )}
                      </div>
                      <a
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: '11px', color: '#60a5fa', textDecoration: 'underline' }}
                      >
                        Get Free Gemini Key ↗
                      </a>
                    </div>

                    {geminiKey ? (
                      <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        background: 'rgba(46, 204, 113, 0.1)',
                        border: '1px solid rgba(46, 204, 113, 0.3)',
                        padding: '8px 12px',
                        borderRadius: '4px',
                        marginBottom: '8px',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: '#2ecc71', fontSize: '13px' }}>●</span>
                          <span style={{ fontSize: '11.5px', fontFamily: 'monospace', color: '#fff' }}>
                            {maskKey(geminiKey)}
                          </span>
                          <span style={{
                            fontSize: '9px',
                            color: '#2ecc71',
                            background: 'rgba(46, 204, 113, 0.18)',
                            padding: '2px 6px',
                            borderRadius: '3px',
                            fontWeight: 'bold',
                            textTransform: 'uppercase',
                          }}>
                            Active in Browser
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleClearGeminiKey}
                          className="fantasy-button"
                          style={{
                            padding: '3px 8px',
                            fontSize: '10px',
                            background: 'rgba(239, 68, 68, 0.2)',
                            borderColor: 'rgba(239, 68, 68, 0.4)',
                            color: '#fca5a5',
                          }}
                          title="Remove your personal key from this browser"
                        >
                          🗑️ Remove Key
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                        <input
                          type="password"
                          placeholder="Paste AIzaSy... key here"
                          value={geminiInput}
                          onChange={(e) => setGeminiInput(e.target.value)}
                          style={{
                            flex: 1,
                            background: 'rgba(0,0,0,0.5)',
                            border: '1px solid rgba(255,255,255,0.15)',
                            color: '#fff',
                            padding: '7px 10px',
                            borderRadius: '4px',
                            fontSize: '12px',
                          }}
                        />
                        <button
                          onClick={handleSaveGeminiKey}
                          disabled={!geminiInput.trim() || isSavingKey}
                          className="fantasy-button"
                          style={{ padding: '7px 14px', fontSize: '12px', whiteSpace: 'nowrap' }}
                        >
                          Save Key
                        </button>
                      </div>
                    )}

                    {health?.providers?.gemini && !geminiKey && (
                      <div style={{ fontSize: '11px', color: '#86efac', marginBottom: '6px' }}>
                        ℹ️ A server-side Gemini key was detected in your local <code>.env</code>. You can use that automatically, or enter a personal key above to override it.
                      </div>
                    )}

                    <div style={{ fontSize: '10.5px', color: '#94a3b8', marginBottom: '10px' }}>
                      🔒 Kept only in your browser local storage. Never logged or exposed.
                    </div>

                    <div style={{ paddingTop: '8px', borderTop: '1px solid rgba(46, 204, 113, 0.2)' }}>
                      {renderGeminiModelPicker(true)}
                    </div>
                  </div>
                )}

                {/* OpenAI Key Card */}
                {activeKeyConfig === 'openai' && (
                  <div style={{ padding: '14px', background: 'rgba(56, 189, 248, 0.05)', borderRadius: '6px', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '14px' }}>🤖</span>
                        <span style={{ fontSize: '12px', color: '#7dd3fc', fontWeight: 'bold' }}>
                          Your OpenAI API Key
                        </span>
                        {provider === 'openai' && (
                          <span style={{ fontSize: '9px', background: 'rgba(56,189,248,0.25)', color: '#38bdf8', padding: '1px 6px', borderRadius: '3px', fontWeight: 'bold' }}>
                            ACTIVE PROVIDER
                          </span>
                        )}
                      </div>
                      <a
                        href="https://platform.openai.com/api-keys"
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: '11px', color: '#38bdf8', textDecoration: 'underline' }}
                      >
                        Get OpenAI Key ↗
                      </a>
                    </div>

                    {openaiKey ? (
                      <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        background: 'rgba(56, 189, 248, 0.1)',
                        border: '1px solid rgba(56, 189, 248, 0.3)',
                        padding: '8px 12px',
                        borderRadius: '4px',
                        marginBottom: '8px',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: '#38bdf8', fontSize: '13px' }}>●</span>
                          <span style={{ fontSize: '11.5px', fontFamily: 'monospace', color: '#fff' }}>
                            {maskKey(openaiKey)}
                          </span>
                          <span style={{
                            fontSize: '9px',
                            color: '#38bdf8',
                            background: 'rgba(56, 189, 248, 0.18)',
                            padding: '2px 6px',
                            borderRadius: '3px',
                            fontWeight: 'bold',
                            textTransform: 'uppercase',
                          }}>
                            Active in Browser
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleClearOpenAIKey}
                          className="fantasy-button"
                          style={{
                            padding: '3px 8px',
                            fontSize: '10px',
                            background: 'rgba(239, 68, 68, 0.2)',
                            borderColor: 'rgba(239, 68, 68, 0.4)',
                            color: '#fca5a5',
                          }}
                          title="Remove your personal key from this browser"
                        >
                          🗑️ Remove Key
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                        <input
                          type="password"
                          placeholder="Paste sk-... key here"
                          value={openaiInput}
                          onChange={(e) => setOpenaiInput(e.target.value)}
                          style={{
                            flex: 1,
                            background: 'rgba(0,0,0,0.5)',
                            border: '1px solid rgba(255,255,255,0.15)',
                            color: '#fff',
                            padding: '7px 10px',
                            borderRadius: '4px',
                            fontSize: '12px',
                          }}
                        />
                        <button
                          onClick={handleSaveOpenAIKey}
                          disabled={!openaiInput.trim() || isSavingKey}
                          className="fantasy-button"
                          style={{ padding: '7px 14px', fontSize: '12px', whiteSpace: 'nowrap' }}
                        >
                          Save Key
                        </button>
                      </div>
                    )}

                    {health?.providers?.openai && !openaiKey && (
                      <div style={{ fontSize: '11px', color: '#93c5fd', marginBottom: '6px' }}>
                        ℹ️ A server-side OpenAI key was detected in your local <code>.env</code>. You can use that automatically, or enter a personal key above to override it.
                      </div>
                    )}

                    <div style={{ fontSize: '10.5px', color: '#94a3b8', marginBottom: '10px' }}>
                      🔒 Kept only in your browser local storage. Never logged or exposed.
                    </div>

                    <div style={{ paddingTop: '8px', borderTop: '1px solid rgba(46, 204, 113, 0.2)' }}>
                      {renderGeminiModelPicker(true)}
                    </div>
                  </div>
                )}
              </div>

              {/* Sound & Audio Mixer */}
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '6px',
                  background: 'rgba(0,0,0,0.32)',
                  border: '1px solid var(--border-gold)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <label style={{ fontSize: '12px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 'bold' }}>
                    Master Audio &amp; Soundscape Mixer
                  </label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      onClick={() => {
                        audioMixer.ensureUnlocked()
                        if (!audioConfig.masterEnabled || !audioConfig.musicEnabled) {
                          updateAudio({ masterEnabled: true, musicEnabled: true })
                        }
                        musicEngine.previewSoundtrack()
                      }}
                      className="fantasy-button"
                      style={{ padding: '4px 10px', fontSize: '10px' }}
                      title="Preview the selected or active map soundtrack"
                    >
                      🎵 Preview Music
                    </button>
                    <button
                      onClick={() => {
                        audioMixer.ensureUnlocked()
                        soundFX.playPuzzleSolved()
                      }}
                      className="fantasy-button"
                      style={{ padding: '4px 10px', fontSize: '10px' }}
                    >
                      🔔 Test SFX
                    </button>
                    <button
                      onClick={() => {
                        const next = !audioConfig.masterEnabled
                        updateAudio({ masterEnabled: next })
                        if (next) soundFX.playClick()
                      }}
                      className="fantasy-button"
                      style={{ padding: '4px 10px', fontSize: '10px' }}
                    >
                      {audioConfig.masterEnabled ? '🔊 Mute All' : '🔇 Unmute All'}
                    </button>
                  </div>
                </div>

                {/* Now Playing Soundtrack Status */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 10px',
                    borderRadius: '5px',
                    background: 'rgba(212, 175, 55, 0.08)',
                    border: '1px solid rgba(212, 175, 55, 0.22)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 'bold', color: '#fde68a' }}>
                      {trackInfo.preset.icon} Now Playing: {trackInfo.preset.name}
                    </div>
                    <div style={{ fontSize: '10px', color: '#cbd5e1' }}>
                      {trackInfo.preset.subtitle} · {trackInfo.preset.bpm} BPM ({trackInfo.preset.timeFeel})
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                    <span
                      style={{
                        fontSize: '9.5px',
                        padding: '2px 7px',
                        borderRadius: '10px',
                        background: trackInfo.isOverride ? 'rgba(168, 85, 247, 0.22)' : 'rgba(56, 189, 248, 0.18)',
                        color: trackInfo.isOverride ? '#e9d5ff' : '#bae6fd',
                        border: trackInfo.isOverride ? '1px solid rgba(168, 85, 247, 0.35)' : '1px solid rgba(56, 189, 248, 0.3)',
                        textTransform: 'capitalize',
                      }}
                    >
                      {trackInfo.isOverride ? 'Pinned' : `Auto · ${trackInfo.theme}`}
                    </span>
                    <span
                      style={{
                        fontSize: '9.5px',
                        padding: '2px 7px',
                        borderRadius: '10px',
                        background: 'rgba(255, 255, 255, 0.08)',
                        color: '#e2e8f0',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        textTransform: 'capitalize',
                      }}
                    >
                      {trackInfo.effectiveMood}
                    </span>
                  </div>
                </div>

                {(
                  [
                    { label: 'Master Volume', valKey: 'masterVolume', enKey: 'masterEnabled' },
                    { label: 'Combat & World SFX', valKey: 'sfxVolume', enKey: 'sfxEnabled' },
                    { label: 'Biome Ambience', valKey: 'ambienceVolume', enKey: 'ambienceEnabled' },
                    { label: 'Adaptive Music', valKey: 'musicVolume', enKey: 'musicEnabled' },
                  ] as const
                ).map((row) => {
                  const enabled = audioConfig[row.enKey]
                  const val = audioConfig[row.valKey]
                  return (
                    <div key={row.valKey} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <button
                        onClick={() => {
                          updateAudio({ [row.enKey]: !enabled })
                          if (!enabled) soundFX.playClick()
                        }}
                        style={{
                          minWidth: '28px',
                          padding: '3px 6px',
                          borderRadius: '4px',
                          border: '1px solid rgba(255,255,255,0.16)',
                          background: enabled ? 'rgba(212,175,55,0.2)' : 'rgba(0,0,0,0.4)',
                          color: enabled ? '#fbbf24' : '#64748b',
                          fontSize: '11px',
                          cursor: 'pointer',
                        }}
                        title={enabled ? 'Mute channel' : 'Unmute channel'}
                      >
                        {enabled ? '🔊' : '🔇'}
                      </button>
                      <span style={{ fontSize: '11.5px', color: '#e2e8f0', minWidth: '132px' }}>{row.label}</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={enabled ? val : 0}
                        onChange={(e) => updateAudio({ [row.valKey]: parseFloat(e.target.value), [row.enKey]: true })}
                        style={{ flex: 1, accentColor: '#d4af37', cursor: 'pointer' }}
                      />
                      <span style={{ fontSize: '11.5px', minWidth: '36px', textAlign: 'right', fontWeight: 'bold' }}>
                        {enabled ? `${Math.round(val * 100)}%` : '0%'}
                      </span>
                    </div>
                  )
                })}

                {/* Music Options */}
                <div
                  style={{
                    borderTop: '1px solid rgba(255,255,255,0.08)',
                    paddingTop: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <label htmlFor="music-preset-select" style={{ fontSize: '11.5px', color: '#e2e8f0', minWidth: '132px' }}>
                      Soundtrack Theme
                    </label>
                    <select
                      id="music-preset-select"
                      value={audioConfig.musicPreset}
                      onChange={(e) => {
                        const preset = e.target.value as MusicPresetId
                        updateAudio({ musicPreset: preset, masterEnabled: true, musicEnabled: true })
                        audioMixer.ensureUnlocked()
                        musicEngine.previewSoundtrack(preset)
                      }}
                      style={{
                        flex: 1,
                        minWidth: '210px',
                        background: 'rgba(10, 12, 18, 0.85)',
                        border: '1px solid rgba(212, 175, 55, 0.35)',
                        color: '#f8fafc',
                        padding: '6px 8px',
                        borderRadius: '4px',
                        fontSize: '11.5px',
                        cursor: 'pointer',
                      }}
                    >
                      <option value="auto">🗺️ Auto — Match Map Theme (Recommended)</option>
                      {MUSIC_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.icon} {p.name} ({p.themes.slice(0, 3).join(', ')})
                        </option>
                      ))}
                    </select>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: '#cbd5e1', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={audioConfig.musicDynamicCombat}
                      onChange={(e) => {
                        updateAudio({ musicDynamicCombat: e.target.checked })
                        soundFX.playClick()
                      }}
                      style={{ accentColor: '#d4af37', cursor: 'pointer' }}
                    />
                    Switch to battle &amp; boss arrangements during combat
                  </label>
                </div>

                {/* Ambience Options */}
                <div
                  style={{
                    borderTop: '1px solid rgba(255,255,255,0.08)',
                    paddingTop: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '11.5px', color: '#e2e8f0', minWidth: '132px' }}>Ambience Presence</span>
                    <div style={{ display: 'flex', gap: '6px', flex: 1 }}>
                      {(
                        [
                          { id: 'subtle', label: 'Subtle' },
                          { id: 'balanced', label: 'Balanced' },
                          { id: 'immersive', label: 'Immersive' },
                        ] as const satisfies ReadonlyArray<{ id: AmbienceIntensity; label: string }>
                      ).map((tier) => {
                        const active = audioConfig.ambienceIntensity === tier.id
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            onClick={() => {
                              updateAudio({ ambienceIntensity: tier.id })
                              soundFX.playClick()
                            }}
                            style={{
                              flex: 1,
                              padding: '5px 8px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: active ? 'bold' : 'normal',
                              cursor: 'pointer',
                              border: active ? '1px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.14)',
                              background: active ? 'rgba(212, 175, 55, 0.22)' : 'rgba(0,0,0,0.35)',
                              color: active ? '#fde68a' : '#cbd5e1',
                            }}
                          >
                            {tier.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: '#cbd5e1', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={audioConfig.ambienceDetailsEnabled}
                      onChange={(e) => {
                        updateAudio({ ambienceDetailsEnabled: e.target.checked })
                        soundFX.playClick()
                      }}
                      style={{ accentColor: '#d4af37', cursor: 'pointer' }}
                    />
                    Play occasional subtle ambient details (distant birds, water drips, hearth crackles)
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: '#cbd5e1', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={audioConfig.narratorDucking}
                      onChange={(e) => {
                        updateAudio({ narratorDucking: e.target.checked })
                        soundFX.playClick()
                      }}
                      style={{ accentColor: '#d4af37', cursor: 'pointer' }}
                    />
                    Auto-duck ambience &amp; music while the AI Narrator speaks
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: ADAPTIVE GRAPHICS */}
          {activeTab === 'graphics' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Hardware Probe Summary */}
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '6px',
                  background: 'rgba(0,0,0,0.35)',
                  border: '1px solid var(--border-gold)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#fbbf24' }}>
                      Detected System Profile: {GRAPHICS_TIER_LABELS[hardwareInfo.recommendedTier].name}
                    </div>
                    <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                      GPU: <span style={{ color: '#e2e8f0' }}>{hardwareInfo.gpuRenderer}</span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      soundFX.playClick()
                      setGraphicsConfigState(resetGraphicsToAuto())
                    }}
                    className="fantasy-button"
                    style={{ padding: '6px 10px', fontSize: '11px', whiteSpace: 'nowrap' }}
                  >
                    Reset to Auto-Detect
                  </button>
                </div>

                <div style={{ fontSize: '10.5px', color: '#94a3b8', display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                  <span>WebGL2: <strong style={{ color: hardwareInfo.supportsWebGL2 ? '#86efac' : '#fca5a5' }}>{hardwareInfo.supportsWebGL2 ? 'Yes' : 'No'}</strong></span>
                  <span>Max Tex: <strong style={{ color: '#cbd5e1' }}>{hardwareInfo.maxTextureSize}px</strong></span>
                  <span>CPU Threads: <strong style={{ color: '#cbd5e1' }}>{hardwareInfo.hardwareConcurrency}</strong></span>
                  {hardwareInfo.deviceMemoryGb !== null && (
                    <span>RAM Hint: <strong style={{ color: '#cbd5e1' }}>{hardwareInfo.deviceMemoryGb} GB</strong></span>
                  )}
                </div>
                <div style={{ fontSize: '10.5px', color: '#cbd5e1', opacity: 0.9 }}>
                  {hardwareInfo.reason}
                </div>
              </div>

              {/* Auto-Adapt Guardrail Toggle */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '10px 14px',
                  borderRadius: '6px',
                  background: 'rgba(15, 23, 42, 0.55)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  cursor: 'pointer',
                }}
              >
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#f8fafc' }}>
                    Auto-Adapt on Sustained Lag (&lt; 27 FPS)
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>
                    Safely steps down expensive post-processing passes if frame rate stays low for 3 seconds.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={graphicsConfig.autoAdaptOnLag}
                  onChange={(e) => {
                    const next = saveGraphicsConfig({ ...graphicsConfig, autoAdaptOnLag: e.target.checked })
                    setGraphicsConfigState(next)
                    soundFX.playClick()
                  }}
                />
              </label>

              {/* Preset Selector */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                {(['ps5_ultra', 'high', 'balanced', 'performance'] as GraphicsTierId[]).map((tierId) => {
                  const meta = GRAPHICS_TIER_LABELS[tierId]
                  const active = graphicsConfig.tier === tierId
                  const recommended = hardwareInfo.recommendedTier === tierId
                  return (
                    <button
                      key={tierId}
                      onClick={() => applyGraphicsPreset(tierId)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        border: active ? '1.5px solid #fbbf24' : '1px solid rgba(255,255,255,0.1)',
                        background: active ? 'rgba(212, 175, 55, 0.16)' : 'rgba(0,0,0,0.3)',
                        color: '#f8fafc',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 'bold', color: active ? '#fbbf24' : '#e2e8f0' }}>
                          {meta.name}
                        </span>
                        {recommended && (
                          <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.2)', color: '#6ee7b7' }}>
                            AUTO
                          </span>
                        )}
                      </div>
                      <span style={{ fontSize: '10.5px', color: '#94a3b8', lineHeight: 1.35 }}>
                        {meta.subtitle}
                      </span>
                    </button>
                  )
                })}
              </div>

              {/* Fine-Grained Quality Controls */}
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '6px',
                  background: 'rgba(0,0,0,0.28)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: '10px',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#cbd5e1' }}>
                  <span>Shadow Map Quality</span>
                  <select
                    value={graphicsConfig.shadowQuality}
                    onChange={(e) => updateGraphics({ shadowQuality: e.target.value as ShadowQuality })}
                    style={{ background: '#0f172a', color: '#f8fafc', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '4px', padding: '5px 8px', fontSize: '11px' }}
                  >
                    <option value="ultra">Ultra (4096px Soft)</option>
                    <option value="high">High (2048px Soft)</option>
                    <option value="medium">Medium (1024px)</option>
                    <option value="low">Low (512px)</option>
                  </select>
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#cbd5e1' }}>
                  <span>Contact Shadows (GTAO)</span>
                  <select
                    value={graphicsConfig.gtao}
                    onChange={(e) => updateGraphics({ gtao: e.target.value as GtaoMode })}
                    disabled={!graphicsConfig.useComposer}
                    style={{ background: '#0f172a', color: '#f8fafc', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '4px', padding: '5px 8px', fontSize: '11px' }}
                  >
                    <option value="full">Full Resolution</option>
                    <option value="half">Half Resolution</option>
                    <option value="off">Off</option>
                  </select>
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#cbd5e1' }}>
                  <span>Render Resolution (Max DPR)</span>
                  <select
                    value={String(graphicsConfig.maxDpr)}
                    onChange={(e) => updateGraphics({ maxDpr: Number(e.target.value) })}
                    style={{ background: '#0f172a', color: '#f8fafc', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '4px', padding: '5px 8px', fontSize: '11px' }}
                  >
                    <option value="2">2.0x (Native Retina / 4K)</option>
                    <option value="1.5">1.5x (High Clarity)</option>
                    <option value="1.25">1.25x (Balanced)</option>
                    <option value="1">1.0x (Native 1:1)</option>
                  </select>
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#cbd5e1' }}>
                  <span>Anti-Aliasing</span>
                  <select
                    value={graphicsConfig.antialias}
                    onChange={(e) => updateGraphics({ antialias: e.target.value as AntialiasMode })}
                    style={{ background: '#0f172a', color: '#f8fafc', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '4px', padding: '5px 8px', fontSize: '11px' }}
                  >
                    <option value="smaa">SMAA (Post-Process Edge AA)</option>
                    <option value="msaa">MSAA Hardware</option>
                    <option value="none">Off</option>
                  </select>
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#cbd5e1' }}>
                  <span>PBR Terrain Texture Size</span>
                  <select
                    value={String(graphicsConfig.pbrTextureSize)}
                    onChange={(e) => updateGraphics({ pbrTextureSize: Number(e.target.value) as 1024 | 512 | 256 })}
                    style={{ background: '#0f172a', color: '#f8fafc', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '4px', padding: '5px 8px', fontSize: '11px' }}
                  >
                    <option value="1024">1024px (PS5 Detail)</option>
                    <option value="512">512px (Standard)</option>
                    <option value="256">256px (Low VRAM)</option>
                  </select>
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#cbd5e1' }}>
                  <span>Atmospheric Particle Density ({Math.round(graphicsConfig.particleDensity * 100)}%)</span>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.1}
                    value={graphicsConfig.particleDensity}
                    onChange={(e) => updateGraphics({ particleDensity: Number(e.target.value) })}
                  />
                </label>
              </div>

              {/* Post-Processing Switches */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                {(
                  [
                    ['useComposer', 'HDR Post-Processing Stack'],
                    ['bloom', 'HDR Emissive Bloom'],
                    ['bokehDof', 'Tilt-Shift Depth of Field'],
                    ['colorGrading', 'Cinematic Filmic Color Grade'],
                  ] as const
                ).map(([field, label]) => {
                  const disabled = field !== 'useComposer' && !graphicsConfig.useComposer
                  return (
                    <label
                      key={field}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        borderRadius: '5px',
                        background: 'rgba(0,0,0,0.28)',
                        border: '1px solid rgba(255,255,255,0.08)',
                        fontSize: '11.5px',
                        color: disabled ? '#64748b' : '#e2e8f0',
                        cursor: disabled ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(graphicsConfig[field])}
                        disabled={disabled}
                        onChange={(e) => updateGraphics({ [field]: e.target.checked })}
                      />
                    </label>
                  )
                })}
              </div>
            </div>
          )}

          {/* TAB: NARRATOR & VOICE */}
          {activeTab === 'voice' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Master Voice Banner */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: '6px',
                  background: 'rgba(0,0,0,0.3)',
                  border: '1px solid var(--border-gold)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontFamily: 'var(--font-title)', fontSize: '14px', color: 'var(--text-gold)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>🗣️</span>
                    <span>AI Dungeon Master Voice Narration</span>
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    Reads game master story, combat descriptions, and dialogue aloud using your browser speech engine.
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {isVoiceSpeaking && (
                    <button
                      type="button"
                      onClick={handleStopVoice}
                      className="fantasy-button"
                      style={{
                        padding: '4px 10px',
                        fontSize: '11px',
                        borderColor: '#ef4444',
                        color: '#fca5a5',
                        background: 'rgba(239, 68, 68, 0.25)',
                      }}
                    >
                      ⏹️ Stop Speaking
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleUpdateVoiceConfig({ enabled: !voiceConfig.enabled })}
                    className="fantasy-button"
                    style={{
                      padding: '5px 12px',
                      fontSize: '11.5px',
                      background: voiceConfig.enabled ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                      borderColor: voiceConfig.enabled ? '#22c55e' : '#ef4444',
                      color: voiceConfig.enabled ? '#86efac' : '#fca5a5',
                    }}
                  >
                    {voiceConfig.enabled ? '✓ Voice Enabled' : '✕ Voice Disabled'}
                  </button>
                </div>
              </div>

              {/* Auto-read Toggle */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                  padding: '10px 14px',
                  background: 'rgba(0,0,0,0.2)',
                  borderRadius: '5px',
                  border: '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <input
                  type="checkbox"
                  checked={voiceConfig.autoReadDM}
                  onChange={(e) => handleUpdateVoiceConfig({ autoReadDM: e.target.checked })}
                  style={{ accentColor: '#d4af37', width: '16px', height: '16px' }}
                />
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#fff' }}>
                    Auto-Narrate Incoming DM Messages
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Automatically speaks new story and combat event narration as it appears in the chat log.
                  </div>
                </div>
              </label>

              {/* Voice Synthesis Engine (Browser Web Speech vs Optional OpenAI Neural TTS) */}
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '6px',
                  background: 'rgba(15, 23, 42, 0.55)',
                  border: '1px solid rgba(56, 189, 248, 0.25)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#38bdf8' }}>
                      🎙️ Voice Synthesis Engine
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      Use the free neural BG3 narrator (Gemini Free Tier + local offline Kokoro-82M) or instant browser speech fallback.
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    {(
                      [
                        { id: 'neural', label: 'Free Neural (Kokoro + Gemini)' },
                        { id: 'browser', label: 'Browser Fallback (Free)' },
                      ] as const
                    ).map((eng) => {
                      const active = voiceConfig.ttsEngine === eng.id
                      return (
                        <button
                          key={eng.id}
                          type="button"
                          onClick={() => handleUpdateVoiceConfig({ ttsEngine: eng.id })}
                          className="fantasy-button"
                          style={{
                            padding: '5px 10px',
                            fontSize: '11px',
                            background: active ? 'rgba(56, 189, 248, 0.22)' : 'rgba(0,0,0,0.28)',
                            borderColor: active ? '#38bdf8' : 'rgba(255,255,255,0.12)',
                            color: active ? '#e0f2fe' : '#94a3b8',
                          }}
                        >
                          {eng.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {voiceConfig.ttsEngine === 'neural' && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', paddingTop: '4px' }}>
                    <span style={{ fontSize: '11.5px', color: '#cbd5e1' }}>Neural Narrator Timbre:</span>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {(
                        [
                          { id: 'onyx', label: 'Onyx (Chronicler)' },
                          { id: 'fable', label: 'Fable (BG3 Narrator)' },
                          { id: 'echo', label: 'Echo (Commander)' },
                          { id: 'nova', label: 'Nova (Oracle)' },
                          { id: 'alloy', label: 'Alloy' },
                          { id: 'shimmer', label: 'Shimmer' },
                        ] as { id: NeuralVoiceId; label: string }[]
                      ).map((nv) => {
                        const isSel = voiceConfig.neuralVoice === nv.id
                        return (
                          <button
                            key={nv.id}
                            type="button"
                            onClick={() => handleUpdateVoiceConfig({ neuralVoice: nv.id })}
                            className="fantasy-button"
                            style={{
                              padding: '4px 9px',
                              fontSize: '10.5px',
                              background: isSel ? 'rgba(212, 175, 55, 0.22)' : 'rgba(0,0,0,0.25)',
                              borderColor: isSel ? '#fbbf24' : 'rgba(255,255,255,0.12)',
                              color: isSel ? '#fde68a' : '#cbd5e1',
                            }}
                          >
                            {nv.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Persona Selection */}
              <div>
                <div style={{ fontSize: '12.5px', fontWeight: 'bold', color: 'var(--text-gold)', marginBottom: '8px' }}>
                  Choose Your Dungeon Master Persona
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '10px' }}>
                  {VOICE_PERSONAS.map((persona) => {
                    const isSelected = voiceConfig.personaId === persona.id
                    const isPreviewing = testingPersonaId === persona.id && isVoiceSpeaking
                    return (
                      <div
                        key={persona.id}
                        onClick={() => handleUpdateVoiceConfig({ personaId: persona.id })}
                        style={{
                          padding: '12px',
                          borderRadius: '6px',
                          background: isSelected ? 'rgba(212, 175, 55, 0.12)' : 'rgba(0, 0, 0, 0.25)',
                          border: isSelected ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255, 255, 255, 0.08)',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: '8px',
                          transition: 'all 0.15s ease',
                          boxShadow: isSelected ? '0 0 12px rgba(212, 175, 55, 0.15)' : 'none',
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontSize: '18px' }}>{persona.icon}</span>
                              <span style={{ fontSize: '12px', fontWeight: 'bold', color: isSelected ? '#fbbf24' : '#fff' }}>
                                {persona.name}
                              </span>
                            </div>
                            {isSelected && (
                              <span style={{ fontSize: '9px', background: 'rgba(34, 197, 94, 0.25)', color: '#86efac', padding: '1px 5px', borderRadius: '3px' }}>
                                Selected
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.4 }}>
                            {persona.description}
                          </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              if (isPreviewing) {
                                handleStopVoice()
                              } else {
                                handleTestPersona(persona)
                              }
                            }}
                            className="fantasy-button"
                            style={{
                              fontSize: '10.5px',
                              padding: '3px 8px',
                              background: isPreviewing ? 'rgba(239, 68, 68, 0.25)' : undefined,
                              borderColor: isPreviewing ? '#ef4444' : undefined,
                            }}
                          >
                            {isPreviewing ? '⏹️ Stop' : '▶ Listen Preview'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Sliders for Volume, Pitch, Speed */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: '6px',
                  background: 'rgba(0,0,0,0.25)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--text-gold)' }}>
                  Voice Tuning & System Devices
                </div>

                {/* System Voice Dropdown */}
                {availableVoices.length > 0 && (
                  <div>
                    <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                      Installed System Voice (Optional Manual Override):
                    </label>
                    <select
                      value={voiceConfig.selectedVoiceURI}
                      onChange={(e) => handleUpdateVoiceConfig({ selectedVoiceURI: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '6px 8px',
                        background: 'rgba(15, 18, 25, 0.9)',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: '#fff',
                        borderRadius: '4px',
                        fontSize: '11px',
                      }}
                    >
                      <option value="">Auto-matched by persona (Recommended)</option>
                      {availableVoices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name} ({v.lang}) {v.default ? '★ Default' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
                  {/* Volume Slider */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '4px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Narration Volume:</span>
                      <span style={{ fontWeight: 'bold' }}>{Math.round(voiceConfig.volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="1"
                      step="0.05"
                      value={voiceConfig.volume}
                      onChange={(e) => handleUpdateVoiceConfig({ volume: parseFloat(e.target.value) })}
                      style={{ width: '100%', accentColor: '#d4af37', cursor: 'pointer' }}
                    />
                  </div>

                  {/* Pitch Slider */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '4px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Pitch:</span>
                      <span style={{ fontWeight: 'bold' }}>{voiceConfig.pitch.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.6"
                      max="1.4"
                      step="0.05"
                      value={voiceConfig.pitch}
                      onChange={(e) => handleUpdateVoiceConfig({ pitch: parseFloat(e.target.value) })}
                      style={{ width: '100%', accentColor: '#d4af37', cursor: 'pointer' }}
                    />
                  </div>

                  {/* Speed / Rate Slider */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '4px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Speed / Cadence:</span>
                      <span style={{ fontWeight: 'bold' }}>{voiceConfig.rate.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.7"
                      max="1.4"
                      step="0.05"
                      value={voiceConfig.rate}
                      onChange={(e) => handleUpdateVoiceConfig({ rate: parseFloat(e.target.value) })}
                      style={{ width: '100%', accentColor: '#d4af37', cursor: 'pointer' }}
                    />
                  </div>
                </div>
              </div>

              {/* Player Voice-to-Text (STT) Section */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: '6px',
                  background: 'rgba(0,0,0,0.25)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontFamily: 'var(--font-title)', fontSize: '13px', color: 'var(--text-gold)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>🎙️</span>
                    <span>Player Voice-to-Text (Speech Input)</span>
                  </div>

                  {voiceManager.isSTTSupported() ? (
                    <span style={{ fontSize: '10px', background: 'rgba(34, 197, 94, 0.2)', color: '#86efac', padding: '2px 8px', borderRadius: '4px' }}>
                      ✓ Supported in Browser
                    </span>
                  ) : (
                    <span style={{ fontSize: '10px', background: 'rgba(239, 68, 68, 0.2)', color: '#fca5a5', padding: '2px 8px', borderRadius: '4px' }}>
                      ⚠️ Not Supported
                    </span>
                  )}
                </div>

                <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Speak tactical actions and dialogue naturally into your microphone (e.g., <em>&quot;I inspect the sarcophagus with my torch&quot;</em>).
                  Click the <strong>🎙️</strong> button on the bottom action bar anytime to dictate.
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleToggleSTTTest}
                    className="fantasy-button"
                    style={{
                      padding: '5px 12px',
                      fontSize: '11px',
                      borderColor: isSttTesting ? '#ef4444' : undefined,
                      background: isSttTesting ? 'rgba(239, 68, 68, 0.3)' : undefined,
                      color: isSttTesting ? '#fca5a5' : undefined,
                    }}
                  >
                    <span>{isSttTesting ? '🔴 Stop Listening' : '🎙️ Test Microphone Input'}</span>
                  </button>

                  {/* Speech Language */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Language:</span>
                    <select
                      value={voiceConfig.language}
                      onChange={(e) => handleUpdateVoiceConfig({ language: e.target.value })}
                      style={{
                        padding: '4px 6px',
                        background: 'rgba(15, 18, 25, 0.9)',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: '#fff',
                        borderRadius: '4px',
                        fontSize: '11px',
                      }}
                    >
                      <option value="en-US">English (US)</option>
                      <option value="en-GB">English (UK)</option>
                      <option value="en-AU">English (Australia)</option>
                      <option value="en-CA">English (Canada)</option>
                    </select>
                  </div>
                </div>

                {sttTestTranscript && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: '4px',
                      background: 'rgba(0,0,0,0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      fontSize: '11.5px',
                      color: sttTestTranscript.startsWith('⚠️') ? '#fca5a5' : '#fbbf24',
                    }}
                  >
                    {sttTestTranscript}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: RATE & USAGE MANAGER */}
          {activeTab === 'rate' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Top Live RPM Gauge */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: '6px',
                  background: 'rgba(0,0,0,0.35)',
                  border: `1px solid ${rpmColor}55`,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase' }}>
                      Live Request Rate (Rolling 60s)
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 'bold', color: rpmColor, marginTop: '2px' }}>
                      {currentRpm} / {rateConfig.maxRpm || 15} RPM
                    </div>
                  </div>
                  <div
                    style={{
                      fontSize: '11px',
                      padding: '3px 8px',
                      borderRadius: '10px',
                      background: `${rpmColor}22`,
                      color: rpmColor,
                      fontWeight: 'bold',
                    }}
                  >
                    {rpmPercent >= 85 ? '⚠️ High Rate Alert' : rpmPercent >= 60 ? '⚡ Pacing Active' : '🟢 Optimal'}
                  </div>
                </div>

                {/* Progress bar */}
                <div style={{ width: '100%', height: '6px', background: '#1e293b', borderRadius: '3px', marginTop: '10px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${rpmPercent}%`,
                      height: '100%',
                      background: rpmColor,
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
                <div style={{ fontSize: '10.5px', color: '#94a3b8', marginTop: '6px' }}>
                  Gemini Free Tier limit is <strong>15 RPM</strong>. Pacing cooldown protects you from hitting 429 errors.
                </div>
              </div>

              {/* Usage Cards Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '10px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Today's Requests</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#fff', marginTop: '2px' }}>
                    {dailyStats.requests}
                    {rateConfig.dailyRequestCap > 0 && <span style={{ fontSize: '11px', color: '#94a3b8' }}> / {rateConfig.dailyRequestCap}</span>}
                  </div>
                </div>

                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '10px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>All-Time Total</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#38bdf8', marginTop: '2px' }}>
                    {allTimeStats.requests}
                  </div>
                </div>

                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '10px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Est. Tokens</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#fbbf24', marginTop: '2px' }}>
                    ~{(dailyStats.tokens / 1000).toFixed(1)}k
                  </div>
                </div>

                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '10px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>429 Limit Hits</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', color: dailyStats.rateLimitHits > 0 ? '#ef4444' : '#2ecc71', marginTop: '2px' }}>
                    {dailyStats.rateLimitHits}
                  </div>
                </div>
              </div>

              {/* Throttle & Pacing Controls */}
              <div style={{ padding: '14px', background: 'rgba(0,0,0,0.25)', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '10px' }}>
                  Pacing & Throttle Settings
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                  {/* Cooldown */}
                  <div>
                    <label style={{ fontSize: '11px', color: '#cbd5e1', display: 'block', marginBottom: '4px' }}>
                      Request Cooldown ({rateConfig.requestCooldownSec}s)
                    </label>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      {[0, 1, 2, 3, 5].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => updateRateConfig({ requestCooldownSec: sec })}
                          style={{
                            flex: 1,
                            padding: '4px',
                            fontSize: '11px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            border: rateConfig.requestCooldownSec === sec ? '1px solid #fbbf24' : '1px solid rgba(255,255,255,0.1)',
                            background: rateConfig.requestCooldownSec === sec ? 'rgba(212, 175, 55, 0.3)' : 'rgba(0,0,0,0.3)',
                            color: rateConfig.requestCooldownSec === sec ? '#fbbf24' : '#94a3b8',
                          }}
                        >
                          {sec === 0 ? 'Off' : `${sec}s`}
                        </button>
                      ))}
                    </div>
                    <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                      Min pause between player actions to pace requests.
                    </div>
                  </div>

                  {/* Daily Cap */}
                  <div>
                    <label style={{ fontSize: '11px', color: '#cbd5e1', display: 'block', marginBottom: '4px' }}>
                      Daily Safety Cap
                    </label>
                    <select
                      value={rateConfig.dailyRequestCap}
                      onChange={(e) => updateRateConfig({ dailyRequestCap: parseInt(e.target.value, 10) })}
                      style={{
                        width: '100%',
                        padding: '5px 8px',
                        background: 'rgba(0,0,0,0.5)',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: '#fff',
                        borderRadius: '4px',
                        fontSize: '11px',
                      }}
                    >
                      <option value="0">Unlimited (No Cap)</option>
                      <option value="30">30 Requests / day</option>
                      <option value="60">60 Requests / day</option>
                      <option value="120">120 Requests / day</option>
                      <option value="250">250 Requests / day</option>
                    </select>
                    <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                      Stops requests when reached to avoid budget burn.
                    </div>
                  </div>
                </div>
              </div>

              {/* Model & Output Token Controls */}
              <div style={{ padding: '14px', background: 'rgba(0,0,0,0.25)', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '10px' }}>
                  Model & Output Token Budget
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '12px' }}>
                  {/* Gemini Model */}
                  <div>
                    {renderGeminiModelPicker(false)}
                  </div>

                  {/* OpenAI Model */}
                  <div>
                    <label style={{ fontSize: '11px', color: '#cbd5e1', display: 'block', marginBottom: '4px' }}>
                      OpenAI Model
                    </label>
                    <select
                      value={[
                        'gpt-4o-mini',
                        'gpt-4o',
                        'gpt-4.1-mini',
                        'gpt-4.1',
                        'gpt-5-mini',
                        'gpt-5',
                        'gpt-5-chat-latest',
                        'o3-mini',
                        'o1',
                        'o1-mini',
                      ].includes(rateConfig.openaiModel) ? rateConfig.openaiModel : 'custom'}
                      onChange={(e) => {
                        if (e.target.value !== 'custom') {
                          updateRateConfig({ openaiModel: e.target.value })
                        }
                      }}
                      style={{
                        width: '100%',
                        padding: '5px 8px',
                        background: 'rgba(0,0,0,0.5)',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: '#fff',
                        borderRadius: '4px',
                        fontSize: '11px',
                      }}
                    >
                      <option value="gpt-4o-mini">gpt-4o-mini (Budget & Speed - Recommended)</option>
                      <option value="gpt-4o">gpt-4o (High Fidelity & Roleplay)</option>
                      <option value="gpt-4.1-mini">gpt-4.1-mini (Next-Gen Fast & Efficient)</option>
                      <option value="gpt-4.1">gpt-4.1 (Next-Gen High Capability)</option>
                      <option value="gpt-5-mini">gpt-5-mini (GPT-5 Lightweight)</option>
                      <option value="gpt-5">gpt-5 (GPT-5 Flagship)</option>
                      <option value="gpt-5-chat-latest">gpt-5-chat-latest (Latest GPT-5 Chat)</option>
                      <option value="o3-mini">o3-mini (Advanced Reasoning)</option>
                      <option value="o1">o1 (Deep Reasoning)</option>
                      <option value="o1-mini">o1-mini (Fast Reasoning)</option>
                      <option value="custom">✏️ Custom Model (Enter below)...</option>
                    </select>
                    {(![
                      'gpt-4o-mini',
                      'gpt-4o',
                      'gpt-4.1-mini',
                      'gpt-4.1',
                      'gpt-5-mini',
                      'gpt-5',
                      'gpt-5-chat-latest',
                      'o3-mini',
                      'o1',
                      'o1-mini',
                    ].includes(rateConfig.openaiModel)) && (
                      <input
                        type="text"
                        placeholder="Enter custom OpenAI model ID..."
                        value={rateConfig.openaiModel}
                        onChange={(e) => updateRateConfig({ openaiModel: e.target.value.trim() })}
                        style={{
                          width: '100%',
                          marginTop: '6px',
                          padding: '5px 8px',
                          background: 'rgba(20, 24, 38, 0.9)',
                          border: '1px solid #fbbf24',
                          color: '#fbbf24',
                          borderRadius: '4px',
                          fontSize: '11px',
                          boxSizing: 'border-box',
                        }}
                      />
                    )}
                  </div>
                </div>

                {/* Max Tokens Slider */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#cbd5e1', marginBottom: '4px' }}>
                    <span>Max DM Output Tokens: <strong>{rateConfig.maxOutputTokens}</strong></span>
                    <span style={{ color: 'var(--text-gold)' }}>
                      {rateConfig.maxOutputTokens <= 1024 ? '⚡ Punchy & Fast' : rateConfig.maxOutputTokens <= 2048 ? '⚖️ Balanced (Recommended)' : '📖 Deep Lore & Complex Maps'}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="512"
                    max="4096"
                    step="128"
                    value={rateConfig.maxOutputTokens}
                    onChange={(e) => updateRateConfig({ maxOutputTokens: parseInt(e.target.value, 10) })}
                    style={{ width: '100%', accentColor: '#fbbf24', cursor: 'pointer' }}
                  />
                  <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    2048+ ensures rich custom 3D scene blueprints never truncate mid-tool call.
                  </div>
                </div>
              </div>

              {/* In-Game AI API Stats & Activity HUD Setting */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: 'rgba(212, 175, 55, 0.08)', borderRadius: '6px', border: '1px solid rgba(212, 175, 55, 0.35)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12.5px' }}>
                  <input
                    type="checkbox"
                    checked={rateConfig.showInGameAiStats}
                    onChange={(e) => updateRateConfig({ showInGameAiStats: e.target.checked })}
                    style={{ accentColor: '#fbbf24', width: '16px', height: '16px' }}
                  />
                  <span>📊 <strong>Show In-Game AI API Stats & Activity HUD</strong></span>
                </label>
                <div style={{ fontSize: '10.5px', color: '#cbd5e1', paddingLeft: '24px', lineHeight: 1.4 }}>
                  Displays real-time AI DM activity (<span style={{ color: '#34d399', fontWeight: 'bold' }}>● Active / Thinking / Idle</span>), current AI model, RPM gauge vs limits, request counts, and response latency directly in the in-game UI.
                </div>
              </div>

              {/* Failover Policies */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: 'rgba(0,0,0,0.25)', borderRadius: '6px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px' }}>
                  <input
                    type="checkbox"
                    checked={rateConfig.autoCrossProviderFailover}
                    onChange={(e) => updateRateConfig({ autoCrossProviderFailover: e.target.checked })}
                    style={{ accentColor: '#10b981' }}
                  />
                  <span>🔄 <strong>Auto-failover to backup key (Gemini ↔ OpenAI)</strong></span>
                </label>
                <div style={{ fontSize: '10px', color: '#94a3b8', paddingLeft: '24px' }}>
                  Automatically switches to OpenAI (if configured) when Gemini hits rate limits or downtime, ensuring continuous AI narration.
                </div>
              </div>

              {/* Recent Requests Log */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase' }}>
                    Recent API Calls ({recentLogs.length})
                  </div>
                  <button
                    type="button"
                    onClick={handleResetMetrics}
                    style={{ background: 'none', border: 'none', color: '#fca5a5', fontSize: '10px', cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Clear History
                  </button>
                </div>

                <div
                  style={{
                    maxHeight: '140px',
                    overflowY: 'auto',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '4px',
                    background: 'rgba(0,0,0,0.4)',
                  }}
                >
                  {recentLogs.length === 0 ? (
                    <div style={{ padding: '12px', textAlign: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
                      No AI requests recorded yet. Make an action in-game to see live logs!
                    </div>
                  ) : (
                    recentLogs.slice(0, 15).map((log) => (
                      <div
                        key={log.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '6px 10px',
                          borderBottom: '1px solid rgba(255,255,255,0.04)',
                          fontSize: '11px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ color: log.status === 'ok' ? '#10b981' : log.status === 'throttled' ? '#f59e0b' : '#ef4444' }}>
                            {log.status === 'ok' ? '✓' : log.status === 'throttled' ? '⚠️' : '✗'}
                          </span>
                          <span style={{ fontWeight: 'bold' }}>{log.action}</span>
                          <span style={{ color: '#64748b', fontSize: '10px' }}>({log.provider}/{log.model})</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '10px', color: '#94a3b8' }}>
                          <span>{log.latencyMs}ms</span>
                          <span>~{log.tokensEst}t</span>
                          <span>{new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '16px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '12px' }}>
          <button onClick={onClose} className="fantasy-button primary" style={{ padding: '7px 20px', fontSize: '12.5px' }}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
