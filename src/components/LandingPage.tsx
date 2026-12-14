import React, { useState, useEffect } from 'react'
import type { PremisePreset } from '../../shared/origins'
import { ARCHETYPES } from '../../shared/rules'
import type { HealthResponse, AIProviderId, GameState } from '../../shared/types'
import { ForgeAdventureModal } from './ForgeAdventureModal'
import { SettingsModal } from './SettingsModal'
import { SavedGamesModal } from './SavedGamesModal'
import { CharacterVaultModal } from './CharacterVaultModal'
import { ApiKeySetupModal } from './ApiKeySetupModal'
import { LandingDiorama3D } from './LandingDiorama3D'
import { soundFX } from '../audio/SoundFX'
import {
  getStoredGeminiKey,
  getStoredOpenAIKey,
  hasAnyApiKey,
  hasUserPersonalApiKey,
  subscribeApiKeys,
} from '../utils/apiKeys'
import { getCurrentRpm, getAIRateConfig, subscribeRateManager } from '../utils/aiRateManager'
import {
  getLatestPlayableAdventure,
  getSavedAdventures,
  getSavedCharacters,
  subscribeSaves,
  type SavedAdventure,
  type SavedCharacter,
} from '../utils/saveManager'

interface LandingPageProps {
  onStartNewGame: (premise: PremisePreset) => void
  onQuickBattle: (premise: PremisePreset) => void
  onLoadSavedGame?: (gameState: GameState) => void
  onStartWithSavedHero?: (character: any, premise: PremisePreset) => void
  currentProvider?: AIProviderId
  onProviderChange?: (provider: AIProviderId) => void
}

const CUSTOM_PREMISES_STORAGE_KEY = 'infinity_world_custom_premises'

const BLANK_DREAM_PREMISE: PremisePreset = {
  id: 'new_dream',
  title: '',
  icon: '✨',
  tone: 'Premise Driven',
  theme: 'premise_driven',
  text: '',
  startingLevel: 1,
}

const getSavedCustomPremises = (): PremisePreset[] => {
  try {
    const raw = localStorage.getItem(CUSTOM_PREMISES_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch (err) {
    console.warn('Failed to load custom premises from storage:', err)
  }
  return []
}

const persistCustomPremises = (customs: PremisePreset[]) => {
  try {
    localStorage.setItem(CUSTOM_PREMISES_STORAGE_KEY, JSON.stringify(customs))
  } catch (err) {
    console.warn('Failed to save custom premises to storage:', err)
  }
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onStartNewGame,
  onQuickBattle,
  onLoadSavedGame,
  onStartWithSavedHero,
  currentProvider = 'gemini',
  onProviderChange,
}) => {
  const [premises, setPremises] = useState<PremisePreset[]>(() => getSavedCustomPremises())
  const [selectedPremise, setSelectedPremise] = useState<PremisePreset>(BLANK_DREAM_PREMISE)
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [showCodex, setShowCodex] = useState(false)
  const [showForgeModal, setShowForgeModal] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showSavedGamesModal, setShowSavedGamesModal] = useState(false)
  const [showVaultModal, setShowVaultModal] = useState(false)
  const [showApiKeyGuideModal, setShowApiKeyGuideModal] = useState(false)
  const [bannerDismissed, setBannerDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('iw_key_banner_dismissed') === 'true'
    } catch {
      return false
    }
  })
  const [settingsTab, setSettingsTab] = useState<'keys' | 'graphics' | 'voice' | 'rate'>('keys')
  const [currentRpm, setCurrentRpm] = useState<number>(() => getCurrentRpm())
  const [rateConfig, setRateConfig] = useState(() => getAIRateConfig())
  const [latestSave, setLatestSave] = useState<SavedAdventure | null>(() => getLatestPlayableAdventure())
  const [savedCount, setSavedCount] = useState<number>(() => getSavedAdventures().length + (getLatestPlayableAdventure() ? 1 : 0))
  const [vaultCount, setVaultCount] = useState<number>(() => getSavedCharacters().length)
  const [selectedVaultHero, setSelectedVaultHero] = useState<SavedCharacter | null>(null)
  const [, setApiKeyVersion] = useState(0)
  const hasAnyKey = hasAnyApiKey(health)

  useEffect(() => {
    const unsubKeys = subscribeApiKeys(() => {
      setApiKeyVersion((v) => v + 1)
    })
    return () => unsubKeys()
  }, [])

  useEffect(() => {
    const unsubSaves = subscribeSaves(() => {
      const latest = getLatestPlayableAdventure()
      setLatestSave(latest)
      setSavedCount(getSavedAdventures().length + (latest?.isAutoSave ? 1 : 0))
      setVaultCount(getSavedCharacters().length)
    })
    return () => unsubSaves()
  }, [])

  useEffect(() => {
    const unsub = subscribeRateManager(() => {
      setCurrentRpm(getCurrentRpm())
      setRateConfig(getAIRateConfig())
    })
    const timer = setInterval(() => {
      setCurrentRpm(getCurrentRpm())
    }, 2000)
    return () => {
      unsub()
      clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => setHealth(data))
      .catch(() => {})
  }, [])

  const handleForgeSaved = (newPremise: PremisePreset) => {
    setPremises((prev) => {
      const existingCustoms = prev.filter((p) => p.id.startsWith('custom_') && p.id !== newPremise.id)
      const updatedCustoms = [newPremise, ...existingCustoms]
      persistCustomPremises(updatedCustoms)
      return updatedCustoms
    })
    setSelectedPremise(newPremise)
    setShowForgeModal(false)
    soundFX.playClick()
  }

  const handleRemoveCustomPremise = (idToRemove: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation()
    }
    const target = premises.find((p) => p.id === idToRemove)
    const title = target?.title || 'this saved prompt'
    if (!window.confirm(`Are you sure you want to remove the saved prompt "${title}"?`)) {
      return
    }

    soundFX.playClick()

    const remainingCustoms = premises.filter((p) => p.id.startsWith('custom_') && p.id !== idToRemove)
    persistCustomPremises(remainingCustoms)
    setPremises(remainingCustoms)

    if (selectedPremise.id === idToRemove) {
      setSelectedPremise(BLANK_DREAM_PREMISE)
    }
  }

  const latestSaveClassName = latestSave
    ? ARCHETYPES[latestSave.leaderClass]?.name || latestSave.leaderClass
    : ''

  return (
    <div style={{
      width: '100%',
      height: '100%',
      minHeight: '100%',
      background: 'radial-gradient(circle at 50% 25%, #182238 0%, #080a12 85%)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      padding: '18px 24px 32px',
      position: 'relative',
      overflowY: 'auto',
      overflowX: 'hidden',
      scrollbarGutter: 'stable',
    }}>
      {/* Background 3D Diorama Vignette + Floating Embers (Isolated in overflow:hidden layer) */}
      <div style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 0,
      }}>
        <LandingDiorama3D />
        {Array.from({ length: 18 }).map((_, i) => (
          <div
            key={i}
            className="ember-particle"
            style={{
              left: `${(i * 5.8) % 100}%`,
              animationDelay: `${(i * 0.7) % 6}s`,
              animationDuration: `${5 + ((i * 1.3) % 5)}s`,
              opacity: 0.4 + (i % 5) * 0.12,
            }}
          />
        ))}
      </div>

      {/* Main Content Wrapper */}
      <div style={{
        width: '100%',
        maxWidth: '1120px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        margin: 'auto 0',
        zIndex: 10,
      }}>
        {/* Top Status & Settings Bar */}
        <div style={{
          width: '100%',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '12px',
          marginBottom: '22px',
          flexWrap: 'wrap',
          gap: '10px',
        }}>
          {/* Left brand crest */}
          <div
            className="fantasy-panel"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '6px 14px',
              borderRadius: '999px',
              borderColor: 'rgba(212, 175, 55, 0.35)',
            }}
          >
            <span style={{ fontSize: '15px' }}>👑</span>
            <span style={{
              fontFamily: 'var(--font-title)',
              color: 'var(--border-gold-bright)',
              fontSize: '12px',
              letterSpacing: '2px',
              textTransform: 'uppercase',
              fontWeight: 700,
            }}>
              Infinity World
            </span>
            <span style={{
              fontSize: '10px',
              color: '#94a3b8',
              borderLeft: '1px solid rgba(255, 255, 255, 0.14)',
              paddingLeft: '10px',
              letterSpacing: '0.4px',
            }}>
              Tactical d20 Ruleset • 3D AI Tabletop
            </span>
          </div>

          {/* Right status pills */}
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {(() => {
              const hasGemini = Boolean(getStoredGeminiKey() || health?.providers?.gemini)
              const hasOpenAI = Boolean(getStoredOpenAIKey() || health?.providers?.openai)
              const keyConfigured = hasGemini || hasOpenAI
              return (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playClick()
                    setSettingsTab('keys')
                    setShowSettings(true)
                  }}
                  className="fantasy-panel"
                  style={{
                    padding: '6px 13px',
                    display: 'flex',
                    gap: 6,
                    alignItems: 'center',
                    cursor: 'pointer',
                    fontSize: '11.5px',
                    borderRadius: '999px',
                    borderColor: !keyConfigured ? '#f59e0b' : 'rgba(212, 175, 55, 0.3)',
                    background: !keyConfigured ? 'rgba(245, 158, 11, 0.14)' : undefined,
                    color: 'var(--text-primary)',
                  }}
                  title={!keyConfigured ? 'No AI API key set - click to configure for the best experience' : 'Click to view AI status or add personal API key'}
                >
                  <span style={{ color: 'var(--text-muted)' }}>AI GM:</span>
                  <span style={{ color: hasGemini ? '#2ecc71' : hasOpenAI ? '#3498db' : '#f59e0b', fontWeight: 'bold' }}>
                    {hasGemini ? '⚡ Gemini Flash' : hasOpenAI ? '🤖 GPT-4o' : '⚠️ Key Required'}
                  </span>
                  {hasGemini && getStoredGeminiKey() ? (
                    <span style={{ fontSize: '9px', color: '#2ecc71', background: 'rgba(46, 204, 113, 0.15)', padding: '1px 6px', borderRadius: 999 }}>
                      Your Key
                    </span>
                  ) : !keyConfigured ? (
                    <span style={{ fontSize: '9px', color: '#f59e0b', background: 'rgba(245, 158, 11, 0.22)', border: '1px solid rgba(245, 158, 11, 0.45)', padding: '1px 6px', borderRadius: 999, fontWeight: 'bold' }}>
                      Add Key ↗
                    </span>
                  ) : null}
                </button>
              )
            })()}

            <div className="fantasy-panel" style={{ padding: '6px 13px', borderRadius: '999px', display: 'flex', gap: 6, alignItems: 'center', fontSize: '11.5px' }}>
              <span style={{ color: 'var(--text-muted)' }}>3D Engine:</span>
              <span style={{ color: health?.blender ? '#2ecc71' : '#38bdf8', fontWeight: 'bold' }}>
                {health?.blender ? 'Three.js PBR + Blender 5.3' : 'Three.js PBR'}
              </span>
              {health?.ue5ProjectReady && (
                <span
                  title="Native Unreal Engine 5.5+ project ready at unreal_project/InfinityWorldUE/InfinityWorldUE.uproject"
                  style={{
                    fontSize: '9.5px',
                    color: '#d4af37',
                    background: 'rgba(212, 175, 55, 0.14)',
                    border: '1px solid rgba(212, 175, 55, 0.35)',
                    padding: '1px 6px',
                    borderRadius: 999,
                    fontWeight: 'bold',
                  }}
                >
                  UE5 Ready
                </span>
              )}
            </div>

            {rateConfig.showInGameAiStats && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playClick()
                  setSettingsTab('rate')
                  setShowSettings(true)
                }}
                className="fantasy-button"
                style={{
                  padding: '6px 12px',
                  fontSize: '11px',
                  borderRadius: '999px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  borderColor: currentRpm >= 12 ? '#ef4444' : currentRpm >= 8 ? '#f59e0b' : 'var(--border-gold)',
                }}
                title="Click to manage AI Rate Usage & Quotas"
              >
                <span>{currentProvider === 'gemini' ? '⚡' : currentProvider === 'openai' ? '🤖' : '📜'}</span>
                <span style={{ fontWeight: 'bold', color: currentRpm >= 12 ? '#ef4444' : '#fbbf24' }}>
                  {currentRpm} / {rateConfig.maxRpm || 15} RPM
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                soundFX.playClick()
                setSettingsTab('keys')
                setShowSettings(true)
              }}
              className="fantasy-button"
              style={{ padding: '6px 12px', fontSize: '11.5px', borderRadius: '999px' }}
              title="Open Settings & Audio"
            >
              <span>⚙️</span>
              <span>Settings</span>
            </button>
          </div>
        </div>

        {/* Main Hero Header with Ornate Divider */}
        <div style={{ textAlign: 'center', maxWidth: 820, marginBottom: '20px' }}>
          <div style={{
            fontSize: '11px',
            letterSpacing: '4.5px',
            color: 'var(--border-gold-bright)',
            textTransform: 'uppercase',
            marginBottom: '6px',
            fontFamily: 'var(--font-title)',
            textShadow: '0 0 12px rgba(212, 175, 55, 0.55)',
          }}>
            Infinite Stories • Tactical 3D Tabletop
          </div>
          <h1 className="gold-title-decorative" style={{
            fontSize: 'clamp(36px, 6vw, 66px)',
            fontWeight: 900,
            letterSpacing: '3.5px',
            lineHeight: 1.04,
          }}>
            INFINITY WORLD
          </h1>

          {/* Ornate Golden Divider with Diamond Emblem */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '14px',
            margin: '12px auto 10px',
            maxWidth: '420px',
          }}>
            <div style={{ flex: 1, height: '1px', background: 'linear-gradient(90deg, transparent 0%, rgba(212, 175, 55, 0.7) 100%)' }} />
            <span style={{ color: '#f9e295', fontSize: '14px', textShadow: '0 0 10px rgba(212, 175, 55, 0.8)' }}>❖</span>
            <div style={{ flex: 1, height: '1px', background: 'linear-gradient(90deg, rgba(212, 175, 55, 0.7) 0%, transparent 100%)' }} />
          </div>

          <p style={{
            color: '#cbd5e1',
            fontSize: 'clamp(13px, 1.45vw, 15px)',
            lineHeight: 1.55,
            maxWidth: 640,
            margin: '0 auto',
          }}>
            Imagine any adventure and watch your AI Dungeon Master build a playable 3D realm around your vision—complete with tactical turn-based combat and freeform roleplay.
          </p>
        </div>

        {/* Free Gemini API Key Setup Banner */}
        {!hasUserPersonalApiKey() && !bannerDismissed && (
          <div
            onClick={() => {
              soundFX.playClick()
              setShowApiKeyGuideModal(true)
            }}
            style={{
              width: '100%',
              maxWidth: '760px',
              margin: '4px 0 18px',
              padding: '12px 18px',
              background: 'linear-gradient(135deg, rgba(120, 53, 15, 0.5) 0%, rgba(69, 26, 3, 0.78) 100%)',
              border: '1.5px solid rgba(245, 158, 11, 0.72)',
              borderRadius: '9px',
              boxShadow: '0 0 24px rgba(245, 158, 11, 0.22), 0 4px 14px rgba(0, 0, 0, 0.6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '14px',
              flexWrap: 'wrap',
              boxSizing: 'border-box',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
            title="Click to view quick guide and set up your free Gemini API key"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 320px', minWidth: 0 }}>
              <span style={{ fontSize: '28px', filter: 'drop-shadow(0 0 10px rgba(245, 158, 11, 0.6))', flexShrink: 0 }}>
                ⚡
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  color: '#fbbf24',
                  fontWeight: 'bold',
                  fontSize: '13px',
                  fontFamily: 'var(--font-title)',
                  letterSpacing: '0.5px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}>
                  <span>Unlock Full AI Storytelling — Set Up Free Gemini Key</span>
                  <span style={{
                    fontSize: '9.5px',
                    color: '#fed7aa',
                    background: 'rgba(245, 158, 11, 0.25)',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    border: '1px solid rgba(245, 158, 11, 0.45)',
                    textTransform: 'uppercase',
                    fontWeight: 'normal',
                  }}>
                    100% Free • No Card Needed
                  </span>
                </div>
                <div style={{ color: '#fed7aa', fontSize: '11.5px', marginTop: '3px', lineHeight: 1.4 }}>
                  {hasAnyKey
                    ? 'Running on shared server key. Add your own free Gemini API key in 60 seconds for dedicated quotas.'
                    : 'An AI key powers the dynamic Game Master, custom 3D realm creation, and tactical dialogue.'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0 }}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  soundFX.playClick()
                  setShowApiKeyGuideModal(true)
                }}
                className="fantasy-button gold-glow"
                style={{
                  padding: '8px 14px',
                  fontSize: '11.5px',
                  fontWeight: 'bold',
                  borderColor: '#f59e0b',
                  background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.4) 0%, rgba(217, 119, 6, 0.7) 100%)',
                  color: '#fff',
                  whiteSpace: 'nowrap',
                }}
              >
                <span>📘</span>
                <span>Quick Setup Guide</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  soundFX.playClick()
                  setBannerDismissed(true)
                  try {
                    sessionStorage.setItem('iw_key_banner_dismissed', 'true')
                  } catch {}
                }}
                className="fantasy-button"
                style={{
                  padding: '6px 10px',
                  fontSize: '12px',
                  color: '#94a3b8',
                  borderColor: 'rgba(255, 255, 255, 0.1)',
                }}
                title="Dismiss banner for this session"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Centerpiece Action Area: Dream Adventure Hero Card + Continue Adventure Card */}
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '14px',
          width: '100%',
          marginBottom: '22px',
        }}>
          {/* Dream Adventure CTA Showcase Card */}
          <div
            className="dream-premise-card"
            style={{
              width: '100%',
              maxWidth: '660px',
              textAlign: 'center',
              padding: '24px 28px',
            }}
          >
            <div style={{
              fontSize: '11px',
              textTransform: 'uppercase',
              letterSpacing: '2px',
              color: '#f7df94',
              fontFamily: 'var(--font-title)',
              fontWeight: 700,
              marginBottom: '6px',
            }}>
              ✨ Begin Your Custom Saga
            </div>
            <p style={{
              color: '#e2e8f0',
              fontSize: '14px',
              lineHeight: 1.5,
              marginBottom: '18px',
            }}>
              Enter the prompt of your dreams — the AI DM crafts the world
            </p>

            <button
              type="button"
              onClick={() => {
                soundFX.playClick()
                if (!hasAnyKey) {
                  setShowApiKeyGuideModal(true)
                  return
                }
                setSelectedPremise(BLANK_DREAM_PREMISE)
                setShowForgeModal(true)
              }}
              className="fantasy-button primary gold-glow"
              style={{
                fontSize: 'clamp(17px, 2.2vw, 21px)',
                padding: '15px 48px',
                letterSpacing: '2px',
                fontWeight: 800,
                fontFamily: 'var(--font-title)',
                borderRadius: '8px',
                border: '2px solid #f3cf7a',
                background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.5) 0%, rgba(180, 83, 9, 0.72) 100%)',
                color: '#fff',
                boxShadow: '0 0 32px rgba(212, 175, 55, 0.5), 0 8px 24px rgba(0, 0, 0, 0.75)',
                textShadow: '0 2px 4px rgba(0, 0, 0, 0.85)',
              }}
            >
              <span style={{ fontSize: '22px' }}>⚔️</span>
              <span>FORGE ADVENTURE</span>
              <span style={{ fontSize: '19px', color: '#fef08a' }}>✨</span>
            </button>
          </div>

          {/* Rich Continue Adventure Card (when save exists) */}
          {latestSave && onLoadSavedGame && (
            <button
              type="button"
              onClick={() => {
                soundFX.playClick()
                onLoadSavedGame(latestSave.gameState)
              }}
              className="menu-continue-card"
              title={`Resume ${latestSave.campaignTitle || latestSave.title} (${latestSave.leaderName}, Lvl ${latestSave.leaderLevel})`}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0, flex: 1 }}>
                <div style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '8px',
                  background: 'rgba(16, 185, 129, 0.2)',
                  border: '1px solid rgba(52, 211, 153, 0.5)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '20px',
                  flexShrink: 0,
                }}>
                  🧭
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '10px', color: '#6ee7b7', textTransform: 'uppercase', letterSpacing: '1.2px', fontWeight: 700 }}>
                    Continue Last Adventure
                  </div>
                  <div style={{
                    fontSize: '15.5px',
                    fontFamily: 'var(--font-title)',
                    fontWeight: 700,
                    color: '#fff',
                    marginTop: '2px',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}>
                    {latestSave.campaignTitle || latestSave.title}
                  </div>
                  <div style={{ fontSize: '12px', color: '#cbd5e1', marginTop: '2px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <span><strong>{latestSave.leaderName}</strong> • Lvl {latestSave.leaderLevel} {latestSaveClassName}</span>
                    <span style={{ color: '#64748b' }}>•</span>
                    <span>📍 {latestSave.sceneName}</span>
                  </div>
                </div>
              </div>

              <div
                className="fantasy-button"
                style={{
                  padding: '9px 18px',
                  fontSize: '12px',
                  background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.45) 0%, rgba(5, 150, 105, 0.75) 100%)',
                  borderColor: '#6ee7b7',
                  color: '#fff',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                <span>▶</span>
                <span>Resume Adventure</span>
              </div>
            </button>
          )}
        </div>

        {/* Sleek Secondary Navigation Bar */}
        <div style={{
          display: 'flex',
          gap: '12px',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
        }}>
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setShowSavedGamesModal(true)
            }}
            className="menu-nav-pill"
            title="Browse all saved campaign slots"
          >
            <span>💾</span>
            <span>Saved Games {savedCount > 0 ? `(${savedCount})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setShowVaultModal(true)
            }}
            className="menu-nav-pill"
            title="Browse custom characters in your Hero Vault"
          >
            <span>👥</span>
            <span>Hero Vault {vaultCount > 0 ? `(${vaultCount})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setShowCodex(true)
            }}
            className="menu-nav-pill"
            title="Review tactical combat rules, actions, and mechanics"
          >
            <span>📜</span>
            <span>Rules Codex</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setSettingsTab('keys')
              setShowSettings(true)
            }}
            className="menu-nav-pill"
            title="Configure AI keys, graphics quality, voice narrator, and audio"
          >
            <span>⚙️</span>
            <span>Settings</span>
          </button>
        </div>
      </div>

      {/* Forge Adventure Modal */}
      {showForgeModal && (
        <ForgeAdventureModal
          initialPremise={selectedPremise}
          savedCustoms={premises.filter((p) => p.id.startsWith('custom_'))}
          initialHero={selectedVaultHero}
          onStartHero={(premise) => {
            handleForgeSaved(premise)
            onStartNewGame(premise)
          }}
          onEmbarkWithHero={(hero, premise) => {
            handleForgeSaved(premise)
            if (onStartWithSavedHero) {
              onStartWithSavedHero(hero, premise)
            } else {
              onStartNewGame(premise)
            }
          }}
          onQuickPlay={(premise) => {
            handleForgeSaved(premise)
            onQuickBattle(premise)
          }}
          onSave={handleForgeSaved}
          onDelete={handleRemoveCustomPremise}
          onClose={() => {
            setShowForgeModal(false)
            setSelectedVaultHero(null)
          }}
        />
      )}

      {/* Settings Modal */}
      {showSettings && (
        <SettingsModal
          currentProvider={currentProvider}
          health={health}
          initialTab={settingsTab}
          onProviderChange={onProviderChange}
          onHealthUpdate={(h) => setHealth(h)}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Saved Adventures Modal */}
      {showSavedGamesModal && (
        <SavedGamesModal
          onLoadGame={(gs) => {
            onLoadSavedGame?.(gs)
            setShowSavedGamesModal(false)
          }}
          onClose={() => setShowSavedGamesModal(false)}
        />
      )}

      {/* Hero Vault Modal */}
      {showVaultModal && (
        <CharacterVaultModal
          onLoadSavedGame={onLoadSavedGame}
          onClose={() => setShowVaultModal(false)}
        />
      )}

      {/* Enhanced Rules Codex Modal */}
      {showCodex && (
        <div className="fantasy-modal-backdrop" style={{ zIndex: 100 }}>
          <div className="fantasy-panel filigree fantasy-modal" style={{ width: 'min(800px, 94vw)', maxHeight: '86vh', overflowY: 'auto', padding: '28px 30px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-gold)', paddingBottom: '12px' }}>
              <div>
                <h2 className="gold-title" style={{ fontSize: '24px', margin: 0 }}>The Infinity Ruleset</h2>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '3px' }}>
                  Original d20 tactical mechanics powered by an adaptive AI Dungeon Master
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCodex(false)}
                style={{ background: 'none', border: 'none', color: '#fff', fontSize: '22px', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '14px', marginTop: '18px' }}>
              {/* Core Attributes Card */}
              <div style={{ background: 'rgba(0, 0, 0, 0.34)', border: '1px solid rgba(212, 175, 55, 0.25)', borderRadius: '8px', padding: '16px' }}>
                <h3 style={{ color: 'var(--text-gold)', fontSize: '15px', marginBottom: '10px', fontFamily: 'var(--font-title)' }}>
                  ⚡ The 6 Core Attributes
                </h3>
                <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px', color: '#cbd5e1', lineHeight: 1.5 }}>
                  <li><strong>💪 Might:</strong> Melee strikes, shoving foes, kicking braziers &amp; heavy feats.</li>
                  <li><strong>🏃 Agility:</strong> Reflexes, stealth, ranged attacks &amp; initiative order.</li>
                  <li><strong>🛡️ Resilience:</strong> Health pool, endurance &amp; resisting poison or frost.</li>
                  <li><strong>🧠 Intellect:</strong> Arcane spellcraft, elemental bursts &amp; ancient lore.</li>
                  <li><strong>👁️ Awareness:</strong> Perception, divine healing &amp; spotting hidden traps.</li>
                  <li><strong>👑 Presence:</strong> Persuasion, intimidation, leadership &amp; eldritch pacts.</li>
                </ul>
              </div>

              {/* Turn Economy & Freeform AI DM Card */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ background: 'rgba(0, 0, 0, 0.34)', border: '1px solid rgba(212, 175, 55, 0.25)', borderRadius: '8px', padding: '16px' }}>
                  <h3 style={{ color: 'var(--text-gold)', fontSize: '15px', marginBottom: '10px', fontFamily: 'var(--font-title)' }}>
                    ⚔️ Tactical Turn Economy
                  </h3>
                  <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px', color: '#cbd5e1', lineHeight: 1.5 }}>
                    <li><strong>👟 Movement:</strong> 30 ft (6 cells) per turn, shown by the tactical range ring.</li>
                    <li><strong>🗡️ Action:</strong> Melee strikes, ranged shots, spells, Dash or Help.</li>
                    <li><strong>✨ Bonus Action:</strong> Shove, drink potions, Vanish or quick buffs.</li>
                  </ul>
                </div>

                <div style={{ background: 'rgba(37, 99, 235, 0.1)', border: '1px solid rgba(96, 165, 250, 0.3)', borderRadius: '8px', padding: '16px' }}>
                  <h3 style={{ color: '#93c5fd', fontSize: '15px', marginBottom: '8px', fontFamily: 'var(--font-title)' }}>
                    🎭 Freeform AI DM Actions
                  </h3>
                  <p style={{ fontSize: '13px', color: '#cbd5e1', lineHeight: 1.55, margin: 0 }}>
                    Type any creative plan in the action bar — interrogate NPCs, improvise environmental traps, negotiate truces, or journey into entirely new realms. The AI DM calls dynamic d20 skill checks and reshapes the 3D world in response.
                  </p>
                </div>
              </div>
            </div>

            <div style={{ textAlign: 'right', marginTop: '22px' }}>
              <button type="button" onClick={() => setShowCodex(false)} className="fantasy-button">
                Close Codex
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Gemini API Key Setup & Guide Modal */}
      {showApiKeyGuideModal && (
        <ApiKeySetupModal
          onClose={() => setShowApiKeyGuideModal(false)}
          onKeySaved={() => {
            setApiKeyVersion((v) => v + 1)
          }}
        />
      )}
    </div>
  )
}
