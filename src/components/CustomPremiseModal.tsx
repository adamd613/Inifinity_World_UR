import React, { useState, useEffect, useMemo } from 'react'
import type { PremisePreset } from '../../shared/origins'
import {
  getCreativeInspirationSpark,
  getSillyOfflinePremise,
  extractProtagonistNameFromPremise,
  type PremiseGenerationStyle,
} from '../../shared/creativeSparks'
import { detectThemeFromPrompt, resolveValidTheme } from '../../shared/sceneBuilder'
import { generateThematicTitle } from '../../shared/state'
import type { Theme } from '../../shared/types'
import { soundFX } from '../audio/SoundFX'
import { getAIHeaders, getStoredProvider, getStoredGeminiKey, hasAnyApiKey } from '../utils/apiKeys'
import { checkRateLimit, recordAIRequest, getAIRateConfig } from '../utils/aiRateManager'
import { callClientGeminiPremise } from '../utils/geminiClient'
import { getSavedCharacters, type SavedCharacter } from '../utils/saveManager'

export interface ForgeAdventureModalProps {
  initialPremise?: PremisePreset
  savedCustoms?: PremisePreset[]
  initialHero?: SavedCharacter | null
  onStartHero?: (premise: PremisePreset) => void
  onEmbarkWithHero?: (hero: SavedCharacter, premise: PremisePreset) => void
  onQuickPlay?: (premise: PremisePreset) => void
  onSave?: (premise: PremisePreset) => void
  onDelete?: (id: string) => void
  onClose: () => void
}

const THEME_DISPLAY: Record<Theme, { label: string; icon: string }> = {
  tavern: { label: 'Tavern', icon: '🍺' },
  forest: { label: 'Forest', icon: '🌲' },
  crypt: { label: 'Crypt', icon: '💀' },
  temple: { label: 'Temple', icon: '🏛️' },
  cavern: { label: 'Cavern', icon: '💎' },
  village: { label: 'Village', icon: '🏡' },
  swamp: { label: 'Swamp', icon: '🌑' },
  ruins: { label: 'Ancient Ruins', icon: '🌀' },
  volcano: { label: 'Volcano', icon: '🌋' },
  glacier: { label: 'Glacier', icon: '❄️' },
  astral: { label: 'Astral Plane', icon: '🌌' },
  sky: { label: 'Sky Realm', icon: '☁️' },
  abyssal: { label: 'Abyssal Rift', icon: '🔥' },
  space: { label: 'Deep Space', icon: '🚀' },
  celestial: { label: 'Celestial Court', icon: '☀️' },
  ocean: { label: 'High Seas', icon: '🌊' },
  island: { label: 'Tropical Island', icon: '🏝️' },
  city: { label: 'Modern City', icon: '🏙️' },
  cyberpunk: { label: 'Futuristic City', icon: '🌆' },
  steampunk: { label: 'Steampunk City', icon: '⚙️' },
  sanguine: { label: 'Sanguine Court', icon: '🩸' },
  castle: { label: 'High Castle', icon: '🏰' },
  sewer: { label: 'Under-Sewers', icon: '🐀' },
  mountain: { label: 'Mountain Peaks', icon: '🏔️' },
  plains: { label: 'Golden Plains', icon: '🌾' },
  dessert: { label: 'Dessert Kingdom', icon: '🍰' },
  desert: { label: 'Arid Desert', icon: '🏜️' },
}

export const STARTING_TIERS: Array<{
  level: number
  title: string
  crLabel: string
  badgeColor: string
  desc: string
}> = [
  { level: 1, title: 'Lvl 1 • Novice', crLabel: 'CR 1/4', badgeColor: '#34d399', desc: 'Standard starter party. 1st-level spells, classic skirmishes.' },
  { level: 2, title: 'Lvl 2 • Adventurer', crLabel: 'CR 1/2', badgeColor: '#38bdf8', desc: 'Extra vitality, class features & tactical stamina.' },
  { level: 3, title: 'Lvl 3 • Heroic', crLabel: 'CR 1', badgeColor: '#a855f7', desc: 'Subclasses unlocked! Whirlwind, Shadow Step, Smite & tougher foes.' },
  { level: 4, title: 'Lvl 4 • Veteran', crLabel: 'CR 2', badgeColor: '#f59e0b', desc: 'Feats unlocked, enhanced combat attributes & stamina.' },
  { level: 5, title: 'Lvl 5 • Master', crLabel: 'CR 3', badgeColor: '#ef4444', desc: 'Major power spike! Extra Attack, 3rd-level spells (Fireball, Cataclysm).' },
  { level: 6, title: 'Lvl 6 • Champion', crLabel: 'CR 4', badgeColor: '#ec4899', desc: 'Hardened combatants battling monstrous dungeon horrors.' },
  { level: 8, title: 'Lvl 8 • Legend', crLabel: 'CR 5+', badgeColor: '#eab308', desc: 'Epic high-tier play facing ancient wyrms and planar overlords.' },
]

export const ForgeAdventureModal: React.FC<ForgeAdventureModalProps> = ({
  initialPremise,
  savedCustoms = [],
  initialHero = null,
  onStartHero,
  onEmbarkWithHero,
  onQuickPlay,
  onSave,
  onDelete,
  onClose,
}) => {
  const isEditingExistingCustom = Boolean(initialPremise?.id?.startsWith('custom_'))
  const [activeCustomId, setActiveCustomId] = useState<string | null>(
    isEditingExistingCustom ? initialPremise!.id : null
  )
  const [vaultHeroes] = useState<SavedCharacter[]>(getSavedCharacters)
  const [selectedHero, setSelectedHero] = useState<SavedCharacter | null>(initialHero)

  const [title, setTitle] = useState(isEditingExistingCustom && initialPremise?.title ? initialPremise.title : '')
  const [startingLevel, setStartingLevel] = useState<number>(initialPremise?.startingLevel || 1)
  const [text, setText] = useState(
    isEditingExistingCustom && initialPremise?.text ? initialPremise.text : ''
  )
  const [aiTheme, setAiTheme] = useState<Theme | null>(() => resolveValidTheme(initialPremise?.theme) || null)
  const [aiProtagonistName, setAiProtagonistName] = useState<string | null>(() => initialPremise?.protagonistName || null)
  const [generatingMode, setGeneratingMode] = useState<null | 'random' | 'silly' | 'enhance'>(null)
  const isGenerating = generatingMode !== null

  useEffect(() => {
    setAiTheme(resolveValidTheme(initialPremise?.theme) || null)
    setAiProtagonistName(initialPremise?.protagonistName || null)
    if (initialPremise?.id?.startsWith('custom_')) {
      setTitle(initialPremise.title || '')
      setText(initialPremise.text || '')
      setActiveCustomId(initialPremise.id)
      if (initialPremise.startingLevel) {
        setStartingLevel(initialPremise.startingLevel)
      }
    } else if (initialPremise?.startingLevel) {
      setStartingLevel(initialPremise.startingLevel)
    }
  }, [initialPremise])

  const inferredTheme = useMemo<Theme | null>(() => {
    if (!text.trim() && !title.trim()) return aiTheme
    return aiTheme || detectThemeFromPrompt(text, title, 'ruins')
  }, [aiTheme, text, title])

  const inferredDisplay = inferredTheme ? THEME_DISPLAY[inferredTheme] : null
  const detectedProtagonistName = useMemo(
    () => extractProtagonistNameFromPremise(text, aiProtagonistName || undefined),
    [text, aiProtagonistName]
  )
  const isFormValid = Boolean(text.trim().length > 0)
  const selectedTier = STARTING_TIERS.find((st) => st.level === startingLevel) || STARTING_TIERS[0]

  const buildCurrentPremise = (): PremisePreset => {
    const sensedTheme = inferredTheme || detectThemeFromPrompt(text, title, 'ruins')
    const icon = text.trim() ? (THEME_DISPLAY[sensedTheme]?.icon || '✨') : '✨'
    return {
      id: activeCustomId || `custom_${Date.now().toString(36)}`,
      title: title.trim(),
      icon,
      tone: 'Premise Driven',
      text: text.trim(),
      theme: 'premise_driven',
      startingLevel,
      ...(detectedProtagonistName ? { protagonistName: detectedProtagonistName } : {}),
    }
  }

  const handleAIInspire = async (overridePrompt?: string, style: PremiseGenerationStyle = 'standard') => {
    soundFX.playClick()
    const rateCheck = checkRateLimit()
    const rateConfig = getAIRateConfig()
    if (!rateCheck.allowed) {
      if (rateCheck.waitMs && rateCheck.waitMs <= 3000) {
        await new Promise((r) => setTimeout(r, rateCheck.waitMs))
      } else {
        alert(rateCheck.reason || 'Rate limit cooldown active. Please wait a moment.')
        return
      }
    }

    const isSilly = style === 'silly'
    const isRandomPrompt = overridePrompt === ''
    const mode: 'random' | 'silly' | 'enhance' = isSilly ? 'silly' : isRandomPrompt ? 'random' : 'enhance'
    const effectiveInput = isRandomPrompt ? '' : (overridePrompt !== undefined ? overridePrompt : text).trim()
    const finalInspiration = isSilly ? '' : effectiveInput || getCreativeInspirationSpark('premise_driven')
    const toneArg = isSilly ? 'Absurd Comedy & Satire' : 'Premise Driven'

    const applyGeneratedPremise = (nextText: string, nextTitle?: string, nextTheme?: unknown, nextProtagonist?: string) => {
      const validTheme = resolveValidTheme(nextTheme) || null
      setAiTheme(validTheme)
      setAiProtagonistName(extractProtagonistNameFromPremise(nextText, nextProtagonist) || null)
      setText(nextText)
      setTitle(
        nextTitle?.trim() || generateThematicTitle(validTheme || detectThemeFromPrompt(nextText, '', 'ruins'))
      )
    }

    const applyOfflineFallback = (data?: any) => {
      if (isSilly) {
        const sillyFallback = getSillyOfflinePremise()
        applyGeneratedPremise(sillyFallback.text, data?.title || sillyFallback.title, data?.theme || sillyFallback.theme, data?.protagonistName)
      } else {
        applyGeneratedPremise(finalInspiration, data?.title, data?.theme, data?.protagonistName)
      }
    }

    setGeneratingMode(mode)
    const provider = getStoredProvider()
    const userGemini = getStoredGeminiKey()
    const activeModel = provider === 'gemini' ? rateConfig.geminiModel : rateConfig.openaiModel
    const startTime = Date.now()

    try {
      let data: any = null
      let statusCode = 200

      if (provider === 'gemini' && userGemini) {
        try {
          data = await callClientGeminiPremise(
            { theme: 'premise_driven', tone: toneArg, prompt: finalInspiration, style },
            userGemini,
            { model: rateConfig.geminiModel }
          )
        } catch (clientErr: any) {
          console.warn('[Client Premise] Direct Gemini failed, trying /api/generate-premise:', clientErr.message)
        }
      }

      if (!data) {
        const res = await fetch('/api/generate-premise', {
          method: 'POST',
          headers: getAIHeaders(),
          body: JSON.stringify({ theme: 'premise_driven', tone: toneArg, prompt: finalInspiration, style }),
        })
        statusCode = res.status
        data = await res.json().catch(() => ({}))
      }

      const latencyMs = Date.now() - startTime
      const isOk = statusCode >= 200 && statusCode < 300 && !data?.error

      recordAIRequest({
        provider,
        model: activeModel,
        action: 'generate_premise',
        latencyMs,
        status: statusCode === 429 ? 'throttled' : isOk ? 'ok' : 'error',
        statusCode,
        promptLengthChars: Math.max(finalInspiration.length, isSilly ? 120 : 0),
        responseLengthChars: (data.title?.length || 0) + (data.text?.length || 0),
        errorMsg: isOk ? undefined : data?.error || `HTTP ${statusCode}`,
      })

      if (data?.text) {
        applyGeneratedPremise(data.text, data.title, data.theme, data.protagonistName)
      } else {
        applyOfflineFallback(data)
      }
    } catch (err: any) {
      console.error('Failed to generate premise:', err)
      recordAIRequest({
        provider,
        model: activeModel,
        action: 'generate_premise',
        latencyMs: Date.now() - startTime,
        status: 'error',
        errorMsg: err?.message || 'Network error',
      })
      applyOfflineFallback()
    } finally {
      setGeneratingMode(null)
    }
  }

  const handleSelectExistingCustom = (hook: PremisePreset) => {
    soundFX.playClick()
    setActiveCustomId(hook.id)
    setAiTheme(resolveValidTheme(hook.theme) || null)
    setAiProtagonistName(hook.protagonistName || null)
    setTitle(hook.title)
    setText(hook.text)
    if (hook.startingLevel) setStartingLevel(hook.startingLevel)
  }

  const handleResetToFreshPrompt = () => {
    soundFX.playClick()
    setActiveCustomId(null)
    setAiTheme(null)
    setAiProtagonistName(null)
    setTitle('')
    setText('')
    setStartingLevel(1)
  }

  const handleEmbarkClick = () => {
    if (!isFormValid) return
    soundFX.playClick()
    const forged = buildCurrentPremise()
    onSave?.(forged)
    if (selectedHero && onEmbarkWithHero) {
      onEmbarkWithHero(selectedHero, forged)
    } else if (onStartHero) {
      onStartHero(forged)
    } else if (onSave) {
      onClose()
    }
  }

  const handleQuickPlayClick = () => {
    if (!isFormValid) return
    soundFX.playClick()
    const forged = buildCurrentPremise()
    onSave?.(forged)
    if (onQuickPlay) {
      onQuickPlay(forged)
    } else if (onSave) {
      onClose()
    }
  }

  const handleSaveOnly = () => {
    if (!isFormValid) return
    soundFX.playClick()
    const forged = buildCurrentPremise()
    onSave?.(forged)
    onClose()
  }

  return (
    <div className="fantasy-modal-backdrop" style={{ zIndex: 100 }}>
      <div
        className="fantasy-panel fantasy-modal"
        style={{
          width: 'min(740px, 95vw)',
          maxHeight: '92vh',
          overflowY: 'auto',
          padding: '24px 28px',
          boxShadow: '0 0 60px rgba(0, 0, 0, 0.95), 0 0 28px rgba(212, 175, 55, 0.28)',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            borderBottom: '1px solid rgba(212, 175, 55, 0.3)',
            paddingBottom: '14px',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '24px' }}>⚔️</span>
              <h2 className="gold-title" style={{ fontSize: '24px', margin: 0, letterSpacing: '1px' }}>
                Forge Your Adventure
              </h2>
            </div>
            <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '4px' }}>
              Your story drives the entire world — write any premise and let the AI Dungeon Master craft the opening zone.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#94a3b8',
              fontSize: '22px',
              cursor: 'pointer',
              padding: '4px',
              lineHeight: 1,
            }}
            title="Close"
          >
            ✕
          </button>
        </div>

        {/* Saved Custom Prompts Shelf (only if user has saved prompts previously) */}
        {savedCustoms.length > 0 && (
          <div
            style={{
              marginTop: '14px',
              padding: '10px 14px',
              background: 'rgba(0, 0, 0, 0.35)',
              border: '1px solid rgba(212, 175, 55, 0.2)',
              borderRadius: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '10.5px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 'bold' }}>
                Your Saved Prompts ({savedCustoms.length})
              </span>
              {(activeCustomId !== null || text.trim().length > 0) && (
                <button
                  type="button"
                  onClick={handleResetToFreshPrompt}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#38bdf8',
                    fontSize: '11px',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  + New Blank Prompt
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {savedCustoms.map((hook) => {
                const isSelected = activeCustomId === hook.id
                const label = hook.title?.trim() || `${hook.text.slice(0, 36).trim()}${hook.text.length > 36 ? '...' : ''}`
                return (
                  <div
                    key={hook.id}
                    onClick={() => handleSelectExistingCustom(hook)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      background: isSelected
                        ? 'linear-gradient(180deg, rgba(38, 52, 82, 0.95) 0%, rgba(20, 28, 44, 0.95) 100%)'
                        : 'rgba(255, 255, 255, 0.05)',
                      border: isSelected ? '1px solid var(--border-gold-bright)' : '1px solid rgba(255, 255, 255, 0.12)',
                      padding: '4px 10px',
                      borderRadius: '5px',
                      cursor: 'pointer',
                      fontSize: '11.5px',
                      color: isSelected ? '#fbbf24' : '#cbd5e1',
                    }}
                  >
                    <span>{hook.icon || '✨'}</span>
                    <span style={{ fontWeight: isSelected ? 'bold' : 'normal' }}>{label}</span>
                    {onDelete && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onDelete(hook.id)
                          if (activeCustomId === hook.id) setActiveCustomId(null)
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#f87171',
                          cursor: 'pointer',
                          padding: '0 2px',
                          fontSize: '12px',
                        }}
                        title="Delete saved prompt"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* CENTERPIECE: Enter the Prompt of Your Dreams */}
          <div className="dream-premise-card">
            <div style={{ marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <label
                  htmlFor="dream-premise-textarea"
                  className="gold-title"
                  style={{ fontSize: '18px', fontWeight: 800, letterSpacing: '0.6px', cursor: 'text' }}
                >
                  ✨ Enter the Prompt of Your Dreams
                </label>
                <span style={{ fontSize: '10.5px', color: '#fbbf24', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 700 }}>
                  Required
                </span>
              </div>
              <p style={{ fontSize: '12.5px', color: '#cbd5e1', marginTop: '5px', lineHeight: 1.5 }}>
                Describe any world, era, mystery, or conflict you can imagine. Your Dungeon Master will automatically choose a fitting 3D starting zone and weave the opening scene around your vision.
              </p>
            </div>

            <textarea
              id="dream-premise-textarea"
              className="dream-textarea"
              rows={5}
              value={text}
              onChange={(e) => {
                if (aiTheme) setAiTheme(null)
                if (aiProtagonistName) setAiProtagonistName(null)
                setText(e.target.value)
              }}
              placeholder="Write your dream adventure prompt... e.g. 'We awaken aboard a sabotaged brass airship drifting above storm clouds,' 'A cozy midnight mystery inside a rain-soaked borderland tavern,' 'A heist inside a neon cyberpunk arcology tower,' or 'An expedition into a sunken desert oasis pyramid.'"
            />

            {/* Dream Card Footer: Auto Starting Zone Badge + AI DM Enhance/Spark */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                marginTop: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '11px',
                    color: '#cbd5e1',
                    background: 'rgba(255, 255, 255, 0.06)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <span>🗺️</span>
                  <span>Starting Zone: <strong style={{ color: '#f8fafc' }}>Auto-selected by DM from your premise</strong></span>
                </span>

                {inferredDisplay && (
                  <span
                    style={{
                      fontSize: '11px',
                      color: '#fde68a',
                      background: 'rgba(212, 175, 55, 0.14)',
                      border: '1px solid rgba(212, 175, 55, 0.35)',
                      padding: '4px 10px',
                      borderRadius: '999px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                    title="Preliminary setting hint sensed from your text; the AI DM refines the final 3D zone on launch."
                  >
                    <span>✨</span>
                    <span>DM Senses: <strong>{inferredDisplay.icon} {inferredDisplay.label}</strong></span>
                  </span>
                )}

                {detectedProtagonistName && (
                  <span
                    style={{
                      fontSize: '11px',
                      color: '#f5d0fe',
                      background: 'rgba(192, 38, 211, 0.16)',
                      border: '1px solid rgba(217, 70, 239, 0.42)',
                      padding: '4px 10px',
                      borderRadius: '999px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                    title="Detected character name from your prompt — assigned automatically on Quick Play or pre-filled in Character Creation."
                  >
                    <span>🎭</span>
                    <span>Playing as: <strong>{detectedProtagonistName}</strong></span>
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handleAIInspire('', 'standard')}
                  disabled={isGenerating}
                  className="fantasy-button"
                  style={{
                    padding: '8px 14px',
                    fontSize: '11.5px',
                    whiteSpace: 'nowrap',
                    background: 'linear-gradient(180deg, rgba(124, 58, 237, 0.55) 0%, rgba(91, 33, 182, 0.8) 100%)',
                    borderColor: '#a78bfa',
                    boxShadow: '0 0 12px rgba(139, 92, 246, 0.25)',
                  }}
                  title="Generate a fresh random adventure prompt and campaign title"
                >
                  {generatingMode === 'random' ? '✨ Dreaming...' : '🎲 Random Prompt'}
                </button>

                <button
                  type="button"
                  onClick={() => handleAIInspire('', 'silly')}
                  disabled={isGenerating}
                  className="fantasy-button"
                  style={{
                    padding: '8px 14px',
                    fontSize: '11.5px',
                    whiteSpace: 'nowrap',
                    background: 'linear-gradient(180deg, rgba(236, 72, 153, 0.55) 0%, rgba(190, 24, 93, 0.82) 100%)',
                    borderColor: '#f472b6',
                    boxShadow: '0 0 12px rgba(244, 114, 182, 0.25)',
                  }}
                  title="Let the AI invent an unorthodox, hilarious, or absurd campaign premise"
                >
                  {generatingMode === 'silly' ? '🤪 Plotting Chaos...' : '🤪 Random Silly Prompt'}
                </button>

                {text.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleAIInspire(text, 'standard')}
                    disabled={isGenerating}
                    className="fantasy-button"
                    style={{
                      padding: '8px 16px',
                      fontSize: '11.5px',
                      whiteSpace: 'nowrap',
                      background: 'linear-gradient(180deg, rgba(37, 99, 235, 0.65) 0%, rgba(29, 78, 216, 0.85) 100%)',
                      borderColor: '#60a5fa',
                      boxShadow: '0 0 14px rgba(59, 130, 246, 0.25)',
                    }}
                    title="Let the AI DM expand and enrich your prompt and update its title"
                  >
                    {generatingMode === 'enhance' ? '✨ Enhancing...' : '✨ Enhance with AI DM'}
                  </button>
                )}
              </div>
            </div>

            {!hasAnyApiKey() && (
              <div style={{ marginTop: '10px', fontSize: '11px', color: '#fbbf24', opacity: 0.9 }}>
                ⚠️ No AI API key detected — random sparks use offline hooks. Add a free Gemini key in Settings for limitless AI storytelling.
              </div>
            )}
          </div>

          {/* Simplified Secondary Controls: Optional Title & Starting Level */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px', alignItems: 'start' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '5px' }}>
                <label
                  htmlFor="adventure-title-input"
                  style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 'bold' }}
                >
                  Campaign Title
                </label>
                <span style={{ fontSize: '10.5px', color: '#94a3b8', fontStyle: 'italic' }}>(Optional)</span>
              </div>
              <input
                id="adventure-title-input"
                type="text"
                className="fantasy-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Optional — AI DM names your adventure if left blank"
                style={{ fontFamily: title ? 'var(--font-title)' : 'var(--font-body)' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                <label
                  htmlFor="starting-level-select"
                  style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 'bold' }}
                >
                  Starting Level & Power Tier
                </label>
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 'bold',
                    color: selectedTier.badgeColor,
                  }}
                >
                  {selectedTier.crLabel}
                </span>
              </div>
              <select
                id="starting-level-select"
                className="fantasy-select"
                value={startingLevel}
                onChange={(e) => setStartingLevel(Number(e.target.value))}
                style={{ color: '#fbbf24', fontWeight: 'bold' }}
              >
                {STARTING_TIERS.map((st) => (
                  <option key={st.level} value={st.level} style={{ background: '#151922', color: '#fff' }}>
                    {st.title} ({st.crLabel})
                  </option>
                ))}
              </select>
              <div style={{ fontSize: '10.5px', color: '#94a3b8', marginTop: '5px', lineHeight: 1.3 }}>
                {selectedTier.desc}
              </div>
            </div>
          </div>

          {/* Hero Selection: Choose Your Champion */}
          <div
            style={{
              padding: '12px 14px',
              background: 'rgba(18, 23, 36, 0.85)',
              border: '1px solid rgba(212, 175, 55, 0.28)',
              borderRadius: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '15px' }}>👥</span>
                <span style={{ fontSize: '11.5px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 'bold' }}>
                  Choose Your Champion
                </span>
              </div>
              <span style={{ fontSize: '10.5px', color: '#94a3b8' }}>
                Forge a new hero or bring a veteran from your Hero Vault
              </span>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => {
                  soundFX.playClick()
                  setSelectedHero(null)
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '5px',
                  fontSize: '11.5px',
                  cursor: 'pointer',
                  border: selectedHero === null ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.12)',
                  background: selectedHero === null ? 'rgba(212, 175, 55, 0.22)' : 'rgba(0,0,0,0.3)',
                  color: selectedHero === null ? '#fbbf24' : '#cbd5e1',
                  fontWeight: selectedHero === null ? 'bold' : 'normal',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>✍️</span>
                <span>Create New Hero</span>
              </button>

              {vaultHeroes.map((vh) => {
                const isSelected = selectedHero?.id === vh.id
                return (
                  <button
                    key={vh.id}
                    type="button"
                    onClick={() => {
                      soundFX.playClick()
                      setSelectedHero(vh)
                    }}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '5px',
                      fontSize: '11.5px',
                      cursor: 'pointer',
                      border: isSelected ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.12)',
                      background: isSelected ? 'linear-gradient(180deg, rgba(38, 52, 82, 0.95) 0%, rgba(20, 28, 44, 0.95) 100%)' : 'rgba(0,0,0,0.3)',
                      color: isSelected ? '#fbbf24' : '#cbd5e1',
                      fontWeight: isSelected ? 'bold' : 'normal',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                    title={`${vh.name} (Lvl ${vh.level || 1} ${vh.raceName} ${vh.archetype}${vh.subclassName ? ` • ${vh.subclassName}` : ''})`}
                  >
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: vh.color || '#fbbf24', display: 'inline-block' }} />
                    <span>{vh.name}</span>
                    <span style={{ fontSize: '10px', color: isSelected ? '#fef08a' : '#94a3b8' }}>
                      (Lvl {vh.level || 1} {vh.archetype})
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Action Footer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: '20px',
            paddingTop: '16px',
            borderTop: '1px solid rgba(212, 175, 55, 0.25)',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={onClose}
              className="fantasy-button"
              style={{ padding: '8px 16px', fontSize: '12px' }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveOnly}
              disabled={!isFormValid}
              className="fantasy-button"
              style={{
                padding: '8px 14px',
                fontSize: '12px',
                opacity: isFormValid ? 1 : 0.45,
                cursor: isFormValid ? 'pointer' : 'not-allowed',
              }}
              title={isFormValid ? 'Save this prompt for future campaigns' : 'Enter a prompt first to save'}
            >
              💾 Save Prompt
            </button>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            {onQuickPlay && (
              <button
                type="button"
                onClick={handleQuickPlayClick}
                disabled={!isFormValid}
                className="fantasy-button"
                style={{
                  padding: '9px 16px',
                  fontSize: '12px',
                  background: 'linear-gradient(180deg, rgba(30, 41, 59, 0.9) 0%, rgba(15, 23, 42, 0.95) 100%)',
                  borderColor: isFormValid ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.1)',
                  color: isFormValid ? '#e2e8f0' : '#64748b',
                  opacity: isFormValid ? 1 : 0.45,
                  cursor: isFormValid ? 'pointer' : 'not-allowed',
                }}
                title={isFormValid ? 'Jump right into this dream prompt with a generated starter party' : 'Enter a dream prompt first to begin'}
              >
                ⚡ Quick Play (Starter Party)
              </button>
            )}

            <button
              type="button"
              onClick={handleEmbarkClick}
              disabled={!isFormValid}
              className={`fantasy-button ${isFormValid ? 'primary gold-glow' : ''}`}
              style={{
                padding: '10px 24px',
                fontSize: '13.5px',
                fontWeight: 'bold',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                opacity: isFormValid ? 1 : 0.45,
                cursor: isFormValid ? 'pointer' : 'not-allowed',
                boxShadow: isFormValid ? '0 0 18px rgba(212, 175, 55, 0.5)' : 'none',
              }}
              title={
                !isFormValid
                  ? 'Enter your dream prompt above to embark'
                  : selectedHero
                  ? `Embark with ${selectedHero.name}`
                  : 'Proceed to Hero Creation Studio and launch this adventure'
              }
            >
              <span>{selectedHero ? `⚔️ Embark with ${selectedHero.name} (Lvl ${selectedHero.level || 1})` : '⚔️ Create Hero & Begin'}</span>
              <span>➔</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// Keep CustomPremiseModal exported for backward compatibility
export const CustomPremiseModal = ForgeAdventureModal
