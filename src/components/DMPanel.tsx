import React, { useRef, useEffect, useState } from 'react'
import type { LogEntry, SceneBlueprint, AIProviderId, Entity } from '../../shared/types'
import { isLogForScene } from '../../shared/state'
import { extractJsonAndSanitizeNarration, stripInternalIds } from '../../shared/aiGeminiShared'
import { detectIdentityTagMatch } from '../../shared/storyEngine'
import { voiceManager, VOICE_PERSONAS } from '../utils/voiceManager'
import { soundFX } from '../audio/SoundFX'
import { isCombatLogEntry } from './CombatLogPanel'
import {
  getAIRateConfig,
  getCurrentRpm,
  getDailyStats,
  getLastAIRequest,
  getIsAiGenerating,
  subscribeRateManager,
  type AIRateConfig,
} from '../utils/aiRateManager'

interface DMPanelProps {
  logs: LogEntry[]
  scene: SceneBlueprint | null
  activeActor?: Entity
  onBakeScene?: () => void
  isBaking?: boolean
  onOpenVoiceSettings?: () => void
  isLoadingDM?: boolean
  currentProvider?: AIProviderId
  onOpenRateSettings?: () => void
  onSelectOption?: (text: string, check?: { attr?: string; label?: string; dc?: number }, tag?: string, hasAdvantage?: boolean) => void
  isCombatActive?: boolean
}

const DM_SKILL_MAP: Record<string, string> = {
  arcana: 'intellect',
  history: 'intellect',
  investigation: 'intellect',
  nature: 'awareness',
  religion: 'intellect',
  perception: 'awareness',
  insight: 'awareness',
  medicine: 'awareness',
  survival: 'awareness',
  athletics: 'might',
  acrobatics: 'agility',
  'sleight of hand': 'agility',
  stealth: 'agility',
  persuasion: 'presence',
  deception: 'presence',
  intimidation: 'presence',
  performance: 'presence',
}

function parseCheckFromOptionTag(tag: string): { attr: string; label: string; dc?: number } | undefined {
  const dcMatch = tag.match(/\bDC\s*(\d{1,2})\b/i)
  const dc = dcMatch ? parseInt(dcMatch[1], 10) : undefined
  const tagLower = tag.toLowerCase()

  for (const [skill, attr] of Object.entries(DM_SKILL_MAP)) {
    if (tagLower.includes(skill)) {
      const skillName = skill.charAt(0).toUpperCase() + skill.slice(1)
      return { attr, label: `${skillName} Check`, dc }
    }
  }
  for (const attr of ['might', 'agility', 'resilience', 'intellect', 'awareness', 'presence']) {
    if (tagLower.includes(attr)) {
      return { attr, label: `${attr.charAt(0).toUpperCase() + attr.slice(1)} Check`, dc }
    }
  }
  return undefined
}

export interface ParsedOptionItem {
  raw: string
  tag?: string
  action: string
  check?: { attr: string; label: string; dc?: number }
}

export function cleanActionText(action: string): string {
  if (!action) return ''
  let text = stripInternalIds(action).trim().replace(/^["'*_~`]+|["'*_~`]+$/g, '').trim()
  // Strip inline Markdown emphasis/code markers that render literally inside plain-text choice buttons
  text = text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)\*([^*\n]+?)\*(?=\s|[.,!?;:]|$)/g, '$1$2')
    .replace(/(^|\s)_([^_\n]+?)_(?=\s|[.,!?;:]|$)/g, '$1$2')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,!?;:])/g, '$1')
    .trim()
  // If the action text is entirely in ALL-CAPS (e.g. "ANALYZE AND BYPASS THE MAGICAL WARDS..."), normalize to clean sentence casing
  if (text.length > 4 && text === text.toUpperCase()) {
    text = text.charAt(0).toUpperCase() + text.slice(1).toLowerCase().replace(/(\.\s+)([a-z])/g, (_, p1, p2) => p1 + p2.toUpperCase())
  }
  return text
}

function inferActionBadgeFromText(action: string): string {
  const trimmed = action.trim()
  const lower = trimmed.toLowerCase()
  if (/^["'“”]/.test(trimmed) || /^(?:ask|speak|talk|say|tell|question|greet|reply|inquire|confront|offer|demand|plead)\b/i.test(lower)) {
    return 'Dialogue'
  }
  if (/^(?:inspect|examine|search|study|read|look|check|investigate|observe|scan|decipher|analyze|peer)\b/i.test(lower)) {
    return 'Examine'
  }
  if (/^(?:pull|push|open|activate|touch|unlock|disarm|use|take|grab|pry|turn|light|drink|insert|place|flip|kick|break|shatter)\b/i.test(lower)) {
    return 'Interact'
  }
  if (/^(?:leave|travel|go|enter|venture|head|return|cross|climb|descend|ascend|step|walk|follow|proceed|retreat|flee)\b/i.test(lower)) {
    return 'Travel'
  }
  if (/^(?:attack|strike|draw|charge|ambush|shoot|cast|fight|slay|stab|cleave)\b/i.test(lower)) {
    return 'Combat'
  }
  return 'Action'
}

export function isTacticalAttackOption(opt: ParsedOptionItem): boolean {
  const text = (opt.action || opt.raw).toLowerCase()
  // If it's a verbal callout / dialogue to an ally or dialogue check, don't suppress it as an attack
  if (/^(?:call out|shout|yell|speak|tell|taunt|say|whisper)\b/i.test(text)) return false

  const tag = (opt.tag || '').toLowerCase()
  if (tag.includes('attack') || tag.includes('strike') || tag.includes('combat') || tag.includes('weapon')) return true

  // Tactical weapon attacks / ability attacks against enemies
  const attackVerbs = /\b(bring your warhammer|warhammer|attack|strike|cleave|slash|smash|bash|stab|shoot|cast|flurry of blows|unarmed strike|shield bash|lunge|swing)\b/i
  return attackVerbs.test(text)
}

export function isDmChoiceLocked(
  log: LogEntry,
  latestActiveDmLogId: string | undefined,
  scene: SceneBlueprint | null,
  isCombatActive?: boolean
): boolean {
  return Boolean(
    isCombatActive || log.choicesLocked || log.id !== latestActiveDmLogId || !isLogForScene(log, scene)
  )
}

export function parseDmOptions(rawInputText: string): { preamble: string; options: ParsedOptionItem[] } {
  const sanitized = extractJsonAndSanitizeNarration(rawInputText || '')
  const text = sanitized.cleanText
  const rawLines = text.split('\n')

  // Merge wrapped continuation lines that belong to a preceding bullet/numbered option
  const mergedLines: string[] = []
  const listMarkerRegex = /^(?:[-*•]|\d+[.)])\s+/
  const headerOrRuleRegex = /^(?:(?:#{1,4}|\*\*)\s*(?:what do you do|what is your next move|what will you do|choices|options|actions)|[*_-]{3,}\s*$)/i

  let inOptionBlock = false
  for (const line of rawLines) {
    const trimmed = line.trim()
    if (!trimmed) {
      mergedLines.push(line)
      continue
    }
    if (headerOrRuleRegex.test(trimmed)) {
      inOptionBlock = true
      mergedLines.push(line)
      continue
    }
    if (listMarkerRegex.test(trimmed)) {
      inOptionBlock = true
      mergedLines.push(trimmed)
      continue
    }
    // If we are inside an option block and a line doesn't start with a list marker,
    // check if the previous non-empty line was a list item that wrapped across a newline
    if (inOptionBlock && mergedLines.length > 0) {
      const prevIdx = mergedLines.length - 1
      const prev = mergedLines[prevIdx].trim()
      if (prev && listMarkerRegex.test(prev) && !/[.!?'"”)\]]$/.test(prev)) {
        mergedLines[prevIdx] = `${prev} ${trimmed}`
        continue
      }
    }
    mergedLines.push(line)
  }

  // Pattern 1: Bullet or Numbered item with leading [Tag]: e.g. `* **[Investigation (Intellect DC 13)]** "Inspect..."` or `1. [Investigation (Intellect DC 13)] "Inspect..."`
  const bracketedOptionRegex = /^(?:[-*•]|\d+[.)])\s*(?:\*\*)?\[([^\]]+)\](?:\*\*)?[:\-\s]*(.*)$/
  // Pattern 2: Bullet or Numbered item with bold prefix label: e.g. `1. **Investigation (DC 13):** Inspect...` or `* **Pull the Lever**: Pull...`
  const boldPrefixOptionRegex = /^(?:[-*•]|\d+[.)])\s*\*\*([^*]{2,48}?)\*\*\s*[:\-–—]\s*(.+)$/
  // Pattern 3: Bullet or Numbered item with trailing bracket/paren skill check: e.g. `1. "Inspect the lever" [Investigation (Intellect DC 13)]`
  const trailingCheckRegex = /^(?:[-*•]|\d+[.)])\s*(.+?)\s*[\[(]([^)\]]*(?:\bDC\s*\d+|\bcheck\b|\barcana\b|\binvestigation\b|\bperception\b|\bpersuasion\b|\bintimidation\b|\bdeception\b|\binsight\b|\bstealth\b|\bathletics\b|\bacrobatics\b|\bsleight\b|\bsurvival\b|\bnature\b|\breligion\b|\bmedicine\b|\bhistory\b|\bperformance\b|\bmight\b|\bagility\b|\bresilience\b|\bintellect\b|\bawareness\b|\bpresence\b)[^)\]]*)[\])]\s*[.!"'”]*$/i
  // Pattern 4: Plain Numbered or Bulleted choice line (e.g. `2. "Pull the Corroded Lever immediately to test what lies beyond."`)
  const plainListChoiceRegex = /^(\d+[.)]|[-*•])\s+(.+)$/

  const preambleLines: string[] = []
  const options: ParsedOptionItem[] = []
  let seenChoicePromptHeader = false

  // Count how many list items exist at the bottom of the message so we know if un-bracketed bullets/numbers are a choice menu
  const listLineIndices = mergedLines
    .map((l, idx) => (listMarkerRegex.test(l.trim()) ? idx : -1))
    .filter((idx) => idx !== -1)

  for (let i = 0; i < mergedLines.length; i++) {
    const line = mergedLines[i]
    const trimmed = line.trim()
    if (!trimmed) {
      preambleLines.push(line)
      continue
    }

    // Completely discard any line that contains placeholder adjudicates text
    if (
      /adjudicates?\s*(?:the\s+scene)?/i.test(trimmed) ||
      /^[*_~`\s]*\[(?:the\s+)?dungeon master adjudicates[^\]]*\][*_~`\s]*$/i.test(trimmed)
    ) {
      continue
    }

    if (/^(?:#{1,4}|\*\*)?\s*(?:what do you do|what is your next move|what will you do|how do you proceed|choices|options)/i.test(trimmed)) {
      seenChoicePromptHeader = true
      preambleLines.push(line)
      continue
    }

    let matchedTag: string | undefined
    let matchedAction: string | undefined

    const mBracket = trimmed.match(bracketedOptionRegex)
    const mBold = !mBracket ? trimmed.match(boldPrefixOptionRegex) : null
    const mTrailing = !mBracket && !mBold ? trimmed.match(trailingCheckRegex) : null
    const mPlain = !mBracket && !mBold && !mTrailing ? trimmed.match(plainListChoiceRegex) : null

    if (mBracket) {
      matchedTag = mBracket[1].trim()
      matchedAction = mBracket[2].trim()
    } else if (mBold) {
      matchedTag = mBold[1].trim().replace(/:$/, '')
      matchedAction = mBold[2].trim()
    } else if (mTrailing) {
      matchedAction = mTrailing[1].trim()
      matchedTag = mTrailing[2].trim()
    } else if (mPlain) {
      const marker = mPlain[1]
      const body = mPlain[2].trim()
      const isNumbered = /^\d+[.)]$/.test(marker)
      const isQuoted = /^["'“”*].*["'“”*]$/.test(body) || /^["'“”]/.test(body)
      const hasEmbeddedCheck = parseCheckFromOptionTag(body) !== undefined
      const isActionSentence =
        body.length >= 6 &&
        body.length <= 220 &&
        (isNumbered || isQuoted || hasEmbeddedCheck || seenChoicePromptHeader || options.length > 0 || listLineIndices.length >= 2)

      if (isActionSentence) {
        matchedAction = body
        const embeddedCheck = parseCheckFromOptionTag(body)
        matchedTag = embeddedCheck ? embeddedCheck.label : inferActionBadgeFromText(cleanActionText(body))
      }
    }

    if (matchedTag !== undefined && matchedAction !== undefined) {
      let action = matchedAction.replace(/^[*_~]+|[*_~]+$/g, '')
      action = cleanActionText(action)
      const tagLower = matchedTag.toLowerCase()

      if (
        tagLower.includes('adjudicate') ||
        tagLower.includes('dungeon master') ||
        tagLower.includes('the scene') ||
        tagLower.length === 0
      ) {
        continue
      }

      if (!action || action === '*' || /adjudicate/i.test(action)) {
        continue
      }

      const check = parseCheckFromOptionTag(matchedTag) || parseCheckFromOptionTag(action)
      if (action.length > 2) {
        options.push({ raw: trimmed, tag: matchedTag, action: action || matchedTag, check })
      } else {
        preambleLines.push(line)
      }
    } else {
      preambleLines.push(line)
    }
  }

  // Clean up trailing horizontal rules (`***` / `---`) or `### What do you do?` headers from preamble when buttons are shown
  while (options.length > 0 && preambleLines.length > 0) {
    const last = preambleLines[preambleLines.length - 1].trim()
    if (
      !last ||
      last === '***' ||
      last === '---' ||
      last === '___' ||
      /^(?:#{1,4}|\*\*)?\s*(?:what do you do|what is your next move|what will you do|how do you proceed|choices|options)\??\s*(?:\*\*)?:?\s*$/i.test(last)
    ) {
      preambleLines.pop()
    } else {
      break
    }
  }

  return {
    preamble: preambleLines.join('\n').trim(),
    options,
  }
}

export const DMPanel: React.FC<DMPanelProps> = ({
  logs,
  scene,
  activeActor,
  onBakeScene,
  isBaking,
  onOpenVoiceSettings,
  isLoadingDM = false,
  currentProvider = 'gemini',
  onOpenRateSettings,
  onSelectOption,
  isCombatActive = false,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [logScope, setLogScope] = useState<'zone' | 'all'>('zone')
  const [showPuzzleGuide, setShowPuzzleGuide] = useState(true)
  const [voiceConfig, setVoiceConfig] = useState(() => voiceManager.getConfig())
  const [isSpeaking, setIsSpeaking] = useState(() => voiceManager.isSpeaking())
  const [currentlySpeakingLogId, setCurrentlySpeakingLogId] = useState<string | null>(null)
  const lastSpokenLogIdRef = useRef<string | null>(null)
  const lastSpokenTextRef = useRef<string | null>(null)

  // Real-time AI Rate & Activity State
  const [rateConfig, setRateConfig] = useState<AIRateConfig>(() => getAIRateConfig())
  const [currentRpm, setCurrentRpm] = useState<number>(() => getCurrentRpm())
  const [dailyStats, setDailyStats] = useState(() => getDailyStats())
  const [isAiGenerating, setIsAiGenerating] = useState(() => getIsAiGenerating())
  const [lastRequest, setLastRequest] = useState(() => getLastAIRequest())

  // Sync state with voice manager and AI rate manager
  useEffect(() => {
    const unsubVoice = voiceManager.subscribe(() => {
      setVoiceConfig(voiceManager.getConfig())
      setIsSpeaking(voiceManager.isSpeaking())
    })
    const unsubRate = subscribeRateManager(() => {
      setRateConfig(getAIRateConfig())
      setCurrentRpm(getCurrentRpm())
      setDailyStats(getDailyStats())
      setIsAiGenerating(getIsAiGenerating())
      setLastRequest(getLastAIRequest())
    })
    const timer = setInterval(() => {
      setCurrentRpm(getCurrentRpm())
    }, 2000)

    return () => {
      unsubVoice()
      unsubRate()
      clearInterval(timer)
    }
  }, [])

  // Auto-scroll to bottom on new messages or zone/filter switches
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [logs, scene?.id, logScope])

  // Auto-narrate new DM logs as they arrive
  useEffect(() => {
    if (!logs.length) return
    const latest = logs[logs.length - 1]
    if (!lastSpokenLogIdRef.current) {
      // First mount: don't shout all historical logs, record latest
      lastSpokenLogIdRef.current = latest.id
      lastSpokenTextRef.current = latest.text.trim()
      return
    }

    if (latest.id !== lastSpokenLogIdRef.current) {
      lastSpokenLogIdRef.current = latest.id
      const clean = latest.text.trim()
      if (clean === lastSpokenTextRef.current) {
        // Prevent duplicate speech of identical text
        return
      }
      lastSpokenTextRef.current = clean

      if (voiceConfig.enabled && voiceConfig.autoReadDM && (latest.kind === 'dm' || latest.speaker === 'Dungeon Master')) {
        setCurrentlySpeakingLogId(latest.id)
        voiceManager.speak(latest.text, {
          onEnd: () => setCurrentlySpeakingLogId(null),
        })
      }
    }
  }, [logs, voiceConfig.enabled, voiceConfig.autoReadDM])

  const handleToggleAutoVoice = () => {
    soundFX.playClick()
    const nextEnabled = !voiceConfig.enabled
    voiceManager.updateConfig({ enabled: nextEnabled })
    if (!nextEnabled) {
      voiceManager.stop()
      setCurrentlySpeakingLogId(null)
    }
  }

  const handleSpeakBubble = (log: LogEntry, e: React.MouseEvent) => {
    e.stopPropagation()
    soundFX.playClick()
    if (currentlySpeakingLogId === log.id && isSpeaking) {
      voiceManager.stop()
      setCurrentlySpeakingLogId(null)
    } else {
      setCurrentlySpeakingLogId(log.id)
      voiceManager.speak(log.text, {
        force: true,
        onEnd: () => setCurrentlySpeakingLogId(null),
      })
    }
  }

  const handleStopSpeaking = () => {
    soundFX.playClick()
    voiceManager.stop()
    setCurrentlySpeakingLogId(null)
  }

  const currentPersona = VOICE_PERSONAS.find((p) => p.id === voiceConfig.personaId) || VOICE_PERSONAS[0]

  const isThinking = isLoadingDM || isAiGenerating
  const modelLabel = currentProvider === 'openai'
    ? rateConfig.openaiModel || 'gpt-4o-mini'
    : rateConfig.geminiModel || 'gemini-flash-lite-latest'

  const maxRpm = rateConfig.maxRpm || 15
  const rpmPercent = Math.min(100, Math.round((currentRpm / maxRpm) * 100))
  const rpmColor = rpmPercent >= 85 ? '#ef4444' : rpmPercent >= 60 ? '#f59e0b' : '#10b981'

  const baseFilteredLogs = logs.filter((l) => {
    if (!l.text) return false
    if (isCombatLogEntry(l)) return false
    const trimmed = l.text.trim()
    if (l.kind === 'player' && (trimmed === '*' || /adjudicate/i.test(trimmed))) return false
    const lower = trimmed.toLowerCase()
    return (
      !lower.includes('adjudicates the scene') &&
      !lower.includes('adjudicate the scene') &&
      !/^[*_~`\s]*\[(?:the\s+)?dungeon master adjudicates[^\]]*\][*_~`\s]*$/i.test(trimmed)
    )
  })
  const matchedZoneLogs = scene
    ? baseFilteredLogs.filter((l) => isLogForScene(l, scene))
    : baseFilteredLogs
  const zoneFilteredLogs =
    matchedZoneLogs.length > 0
      ? matchedZoneLogs
      : baseFilteredLogs.filter((l) => !l.sceneId)
  const visibleLogs = logScope === 'zone' ? zoneFilteredLogs : baseFilteredLogs
  const latestDmLogId = [...zoneFilteredLogs]
    .reverse()
    .find((l) => l.kind === 'dm')?.id
  const latestActiveDmLogId = [...zoneFilteredLogs]
    .reverse()
    .find((l) => l.kind === 'dm' && !l.choicesLocked)?.id

  if (isCollapsed) {
    return (
      <div
        className="fantasy-panel"
        style={{
          position: 'absolute',
          top: '104px',
          right: '16px',
          zIndex: 40,
          padding: '8px 12px',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          background: 'rgba(15, 18, 28, 0.95)',
          border: '1.5px solid var(--border-gold)',
          borderRadius: '6px',
          boxShadow: '0 4px 15px rgba(0, 0, 0, 0.6)',
          transition: 'all 0.2s ease',
        }}
        onClick={() => {
          soundFX.playClick()
          setIsCollapsed(false)
        }}
        title="Click to expand Dungeon Master narrative journal"
      >
        <span style={{ fontSize: '13px' }}>◀ 📜</span>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-gold)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>DM Journal</span>
            <span style={{ fontSize: '9.5px', background: 'rgba(212, 175, 55, 0.2)', padding: '1px 5px', borderRadius: '3px', color: '#fbbf24' }}>
              {visibleLogs.length}
            </span>
          </div>
          {isThinking ? (
            <span style={{ fontSize: '9px', color: '#10b981', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '1px' }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', display: 'inline-block', animation: 'pulse 1s infinite' }} />
              AI Thinking...
            </span>
          ) : (
            <span style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '1px' }}>
              {scene?.name || 'Tabletop'}
            </span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="fantasy-panel dm-panel">
      {/* Panel Header */}
      <div
        style={{
          padding: '10px 14px',
          borderBottom: '1px solid var(--border-gold)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontFamily: 'var(--font-title)', fontSize: '13.5px', color: 'var(--text-gold)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>📜</span>
            <span>{scene?.name || 'Tabletop Chamber'}</span>
          </div>
          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
            Theme: {scene?.theme || 'Crypt'} ({scene?.width || 16}x{scene?.depth || 20})
            {(scene?.visitCount || 1) > 1 ? ` • Visit #${scene?.visitCount}` : ''}
          </div>
        </div>

        {/* Voice & Utility Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {/* Zone vs Full Adventure Log Toggle */}
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setLogScope((prev) => (prev === 'zone' ? 'all' : 'zone'))
            }}
            className="fantasy-button"
            style={{
              fontSize: '10.5px',
              padding: '4px 8px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              borderColor: logScope === 'zone' ? 'var(--border-gold)' : 'rgba(148, 163, 184, 0.35)',
              background: logScope === 'zone' ? 'rgba(212, 175, 55, 0.14)' : 'rgba(15, 23, 42, 0.6)',
              color: logScope === 'zone' ? '#fbbf24' : '#cbd5e1',
            }}
            title={
              logScope === 'zone'
                ? `Showing DM journal for ${scene?.name || 'current zone'}. Click to view full campaign log.`
                : 'Showing full cross-zone adventure log. Click to filter to current zone.'
            }
          >
            <span>{logScope === 'zone' ? '📍' : '📖'}</span>
            <span>
              {logScope === 'zone'
                ? `Zone (${zoneFilteredLogs.length})`
                : `All (${baseFilteredLogs.length})`}
            </span>
          </button>
          {/* Active Speaking Indicator */}
          {isSpeaking && (
            <button
              onClick={handleStopSpeaking}
              className="fantasy-button"
              style={{
                fontSize: '10.5px',
                padding: '3px 8px',
                background: 'rgba(239, 68, 68, 0.25)',
                borderColor: '#ef4444',
                color: '#fca5a5',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                animation: 'pulse 1.2s infinite',
              }}
              title="Stop current speech narration"
            >
              <span>⏹️</span>
              <span>Stop</span>
            </button>
          )}

          {/* Narrator Voice Persona Button */}
          <button
            onClick={handleToggleAutoVoice}
            className="fantasy-button"
            style={{
              fontSize: '11px',
              padding: '4px 8px',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              borderColor: voiceConfig.enabled ? 'var(--border-gold)' : 'rgba(255,255,255,0.15)',
              background: voiceConfig.enabled ? 'rgba(212, 175, 55, 0.12)' : 'rgba(0,0,0,0.3)',
              color: voiceConfig.enabled ? '#fbbf24' : '#94a3b8',
            }}
            title={voiceConfig.enabled ? `Narrator Voice active: ${currentPersona.name} (Click to mute)` : 'Narrator Voice muted (Click to enable)'}
          >
            <span>{voiceConfig.enabled ? '🗣️' : '🔇'}</span>
            <span style={{ fontSize: '10.5px' }}>
              {voiceConfig.enabled ? currentPersona.name.replace('The ', '') : 'Muted'}
            </span>
          </button>

          {/* Voice Settings shortcut */}
          {onOpenVoiceSettings && (
            <button
              onClick={() => {
                soundFX.playClick()
                onOpenVoiceSettings()
              }}
              className="fantasy-button"
              style={{ fontSize: '11px', padding: '4px 7px' }}
              title="Configure Narrator Voices & Speech Settings"
            >
              ⚙️
            </button>
          )}

          {/* Minimize / Collapse Toggle Button */}
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setIsCollapsed(true)
            }}
            className="fantasy-button"
            style={{
              fontSize: '11px',
              padding: '4px 7px',
              color: '#94a3b8',
              borderColor: 'rgba(255, 255, 255, 0.2)',
            }}
            title="Minimize DM Journal to right edge pill"
          >
            ▶
          </button>
        </div>
      </div>

      {/* AI DM Activity & API Stats HUD Banner */}
      {rateConfig.showInGameAiStats && (
        <div
          onClick={() => {
            soundFX.playClick()
            if (onOpenRateSettings) onOpenRateSettings()
          }}
          style={{
            padding: '7px 12px',
            background: isThinking
              ? 'linear-gradient(90deg, rgba(16, 185, 129, 0.22) 0%, rgba(59, 130, 246, 0.2) 100%)'
              : 'rgba(13, 17, 28, 0.92)',
            borderBottom: isThinking ? '1px solid #10b981' : '1px solid rgba(212, 175, 55, 0.22)',
            boxShadow: isThinking ? '0 0 16px rgba(16, 185, 129, 0.25)' : 'none',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            cursor: onOpenRateSettings ? 'pointer' : 'default',
            transition: 'all 0.25s ease',
          }}
          title={onOpenRateSettings ? 'Click to open AI Rate Usage & Model Settings' : undefined}
        >
          {/* Top Row: Activity Status Dot + Provider & Model Badge + Live RPM */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: isThinking ? '#10b981' : '#22c55e',
                  boxShadow: isThinking
                    ? '0 0 10px #10b981, 0 0 4px #10b981'
                    : '0 0 5px #22c55e',
                  animation: isThinking ? 'pulse 1s infinite' : 'none',
                  display: 'inline-block',
                }}
              />
              <span style={{ fontSize: '11px', fontWeight: 'bold', color: isThinking ? '#34d399' : '#e2e8f0' }}>
                {isThinking ? 'AI DM Thinking...' : 'AI DM Active'}
              </span>
              <span
                style={{
                  fontSize: '9.5px',
                  color: 'var(--text-gold)',
                  background: 'rgba(212, 175, 55, 0.15)',
                  padding: '1px 6px',
                  borderRadius: '3px',
                  border: '1px solid rgba(212, 175, 55, 0.3)',
                }}
              >
                {modelLabel}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ fontSize: '10.5px', fontWeight: 'bold', color: rpmColor }}>
                ⚡ {currentRpm} / {maxRpm} RPM
              </span>
            </div>
          </div>

          {/* Bottom Row: RPM Progress Gauge & Latency / Call Count */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '9.5px', color: '#94a3b8' }}>
            {/* RPM Progress Bar */}
            <div style={{ flex: 1, maxWidth: '130px', height: '4px', background: 'rgba(255,255,255,0.08)', borderRadius: '2px', overflow: 'hidden', marginRight: '8px' }}>
              <div
                style={{
                  width: `${rpmPercent}%`,
                  height: '100%',
                  background: rpmColor,
                  transition: 'width 0.3s ease',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span>Calls: <strong style={{ color: '#e2e8f0' }}>{dailyStats.requests}</strong></span>
              {lastRequest?.latencyMs && lastRequest.latencyMs > 0 ? (
                <span>Last: <strong style={{ color: '#38bdf8' }}>{lastRequest.latencyMs}ms</strong></span>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Chamber Mystery & Clues Bar (spoiler-safe: never exposes solutionForDM or unrevealed hints) */}
      {scene?.puzzles && scene.puzzles.length > 0 && (
        <div
          style={{
            borderBottom: '1px solid rgba(212, 175, 55, 0.25)',
            background: 'linear-gradient(180deg, rgba(22, 18, 34, 0.94) 0%, rgba(14, 16, 26, 0.96) 100%)',
            padding: '6px 12px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
              userSelect: 'none',
            }}
            onClick={() => setShowPuzzleGuide((prev) => !prev)}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                letterSpacing: '0.7px',
                color: '#f5d061',
                fontFamily: 'var(--font-title)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>🧩</span>
              <span>CHAMBER MYSTERIES ({scene.puzzles.filter((p) => p.status === 'solved').length}/{scene.puzzles.length} Solved)</span>
            </span>
            <span style={{ fontSize: '10px', color: '#94a3b8' }}>
              {showPuzzleGuide ? '▾ Hide' : '▸ Show'}
            </span>
          </div>

          {showPuzzleGuide && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
              {scene.puzzles.map((puzzle) => {
                const revealedClues = (puzzle.clues || []).filter((c) => c.revealed)
                const isSolved = puzzle.status === 'solved'
                const statusBadge =
                  puzzle.status === 'solved'
                    ? { label: '✨ Solved', color: '#34d399', bg: 'rgba(16, 185, 129, 0.16)', border: 'rgba(16, 185, 129, 0.4)' }
                    : puzzle.status === 'in_progress'
                    ? { label: '⚡ In Progress', color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.16)', border: 'rgba(245, 158, 11, 0.45)' }
                    : puzzle.status === 'failed'
                    ? { label: '⚠ Jammed', color: '#f87171', bg: 'rgba(239, 68, 68, 0.16)', border: 'rgba(239, 68, 68, 0.45)' }
                    : { label: '🔍 Unsolved', color: '#d4af37', bg: 'rgba(212, 175, 55, 0.14)', border: 'rgba(212, 175, 55, 0.4)' }

                return (
                  <div
                    key={puzzle.id}
                    style={{
                      padding: '7px 9px',
                      borderRadius: '6px',
                      background: 'rgba(10, 12, 20, 0.72)',
                      border: `1px solid ${statusBadge.border}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '5px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#f8fafc' }}>
                        {puzzle.title}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {puzzle.hintTierUsed > 0 && !isSolved && (
                          <span style={{ fontSize: '10px', color: '#94a3b8' }}>
                            Hints {Math.min(3, puzzle.hintTierUsed)}/3
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '1px 7px',
                            borderRadius: '999px',
                            color: statusBadge.color,
                            background: statusBadge.bg,
                            border: `1px solid ${statusBadge.border}`,
                          }}
                        >
                          {statusBadge.label}
                        </span>
                      </div>
                    </div>

                    {revealedClues.length > 0 ? (
                      <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '11.5px', color: '#cbd5e1', lineHeight: 1.4 }}>
                        {revealedClues.map((clue) => (
                          <li key={clue.id} style={{ fontStyle: 'italic' }}>
                            "{clue.text}"
                          </li>
                        ))}
                      </ul>
                    ) : !isSolved ? (
                      <div style={{ fontSize: '11px', color: '#94a3b8', fontStyle: 'italic' }}>
                        Inspect nearby rune inscriptions, switches, or elemental fixtures to uncover clues.
                      </div>
                    ) : null}

                    {!isSolved && onSelectOption && (
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          disabled={isLoadingDM || Boolean(isCombatActive)}
                          onClick={() => {
                            if (isLoadingDM || isCombatActive) return
                            soundFX.playClick()
                            onSelectOption(`Ask the Dungeon Master for a hint on "${puzzle.title}".`, undefined, 'Puzzle Hint')
                          }}
                          title={isCombatActive ? 'DM hints are locked during initiative' : 'Ask the DM for a hint'}
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '3px 9px',
                            borderRadius: '4px',
                            background: isCombatActive ? 'rgba(148, 163, 184, 0.12)' : 'rgba(245, 158, 11, 0.16)',
                            color: isCombatActive ? '#94a3b8' : '#fbbf24',
                            border: isCombatActive ? '1px solid rgba(148, 163, 184, 0.28)' : '1px solid rgba(245, 158, 11, 0.45)',
                            cursor: isLoadingDM || isCombatActive ? 'not-allowed' : 'pointer',
                            opacity: isLoadingDM || isCombatActive ? 0.5 : 1,
                          }}
                        >
                          {isCombatActive ? '🔒 DM Hint Locked' : '💡 Ask DM for Hint'}
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Log Feed */}
      {isCombatActive && (
        <div
          style={{
            margin: '8px 10px 0',
            padding: '7px 11px',
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.32)',
            borderRadius: '6px',
            fontSize: '11px',
            color: '#fecaca',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <span style={{ fontSize: '14px' }}>⚔️</span>
          <span>
            <strong>Initiative Active:</strong> DM choices and freeform actions are locked until combat ends. Use the 3D board and Action Bar.
          </span>
        </div>
      )}
      <div ref={scrollRef} className="dm-scroll">
        {visibleLogs.map((l, idx) => {
          const prevLog = idx > 0 ? visibleLogs[idx - 1] : null
          let dividerLabel: string | null = null
          if (prevLog && isLogForScene(l, scene) && (l.visitNumber || 1) > (prevLog.visitNumber || 1)) {
            dividerLabel = `— Returned to ${l.sceneName || scene?.name || 'Zone'} (Visit #${l.visitNumber}) —`
          } else if (logScope === 'all' && prevLog && l.sceneName && l.sceneName !== prevLog.sceneName) {
            dividerLabel = `— Entered ${l.sceneName} —`
          }

          const isThisBubbleSpeaking = currentlySpeakingLogId === l.id && isSpeaking
          const isDm = l.kind === 'dm'
          const parsed = isDm ? parseDmOptions(l.text) : { preamble: l.text, options: [] }
          const displayOptions = parsed.options
          const hasOptions = displayOptions.length > 0
          const areChoicesLocked = isDmChoiceLocked(l, latestActiveDmLogId, scene, isCombatActive)

          return (
            <React.Fragment key={l.id}>
              {dividerLabel && (
                <div
                  style={{
                    textAlign: 'center',
                    fontSize: '10px',
                    fontWeight: 600,
                    color: '#fbbf24',
                    letterSpacing: '0.5px',
                    padding: '6px 8px',
                    margin: '4px 0',
                    borderTop: '1px dashed rgba(212, 175, 55, 0.35)',
                    borderBottom: '1px dashed rgba(212, 175, 55, 0.35)',
                    background: 'rgba(212, 175, 55, 0.06)',
                    borderRadius: '4px',
                  }}
                >
                  {dividerLabel}
                </div>
              )}
              <div
                className={`log-bubble ${l.kind}`}
                style={{
                  position: 'relative',
                  borderLeft: isThisBubbleSpeaking ? '3px solid #f59e0b' : undefined,
                  background: isThisBubbleSpeaking ? 'rgba(245, 158, 11, 0.08)' : undefined,
                  transition: 'background 0.2s ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                  {l.speaker ? (
                    <div style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-gold)' }}>
                      {l.speaker}
                    </div>
                  ) : (
                    <div />
                  )}

                  {/* Speak Aloud Button */}
                  <button
                    onClick={(e) => handleSpeakBubble(l, e)}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '12px',
                      padding: '0 2px',
                      opacity: isThisBubbleSpeaking ? 1 : 0.45,
                      color: isThisBubbleSpeaking ? '#f59e0b' : 'var(--text-muted)',
                      transition: 'all 0.15s ease',
                    }}
                    title={isThisBubbleSpeaking ? 'Click to stop reading aloud' : 'Read this message aloud'}
                    onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
                    onMouseLeave={(e) => {
                      if (!isThisBubbleSpeaking) e.currentTarget.style.opacity = '0.45'
                    }}
                  >
                    {isThisBubbleSpeaking ? '🔊' : '🔈'}
                  </button>
                </div>

                {/* Main text / Preamble (Hide redundant raw markdown text for formal roll cards) */}
                {!(l.kind === 'roll' && l.roll) && (
                  <div style={{ lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {isDm ? parsed.preamble : l.text}
                  </div>
                )}

                {/* Interactive Baldur's Gate 3 Style Option Buttons */}
                {hasOptions && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                    {displayOptions.map((opt, optIdx) => {
                      const cleanedAction = cleanActionText(opt.action || opt.raw)
                      const cleanedTag = opt.tag ? stripInternalIds(opt.tag.replace(/^\[|\]$/g, '')).trim() : ''
                      const badgeText = opt.check
                        ? `${opt.check.label}${opt.check.dc ? ` • DC ${opt.check.dc}` : ''}`
                        : cleanedTag || 'Action'
                      const identityMatch = detectIdentityTagMatch(opt.tag, activeActor)
                      const hasAdvantage = Boolean(identityMatch && opt.check)

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          disabled={isLoadingDM || areChoicesLocked}
                          onClick={() => {
                            if (isLoadingDM || areChoicesLocked) return
                            soundFX.playClick()
                            onSelectOption?.(opt.action || opt.raw, opt.check, opt.tag, hasAdvantage)
                          }}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'stretch',
                            gap: '6px',
                            textAlign: 'left',
                            padding: '9px 12px',
                            background: areChoicesLocked
                              ? 'rgba(15, 18, 28, 0.65)'
                              : identityMatch
                              ? 'linear-gradient(135deg, rgba(56, 38, 16, 0.96) 0%, rgba(22, 18, 30, 0.98) 100%)'
                              : 'linear-gradient(135deg, rgba(28, 22, 38, 0.96) 0%, rgba(16, 18, 28, 0.98) 100%)',
                            border: '1.5px solid',
                            borderColor: areChoicesLocked
                              ? 'rgba(148, 163, 184, 0.25)'
                              : identityMatch
                              ? '#fbbf24'
                              : opt.check
                              ? 'rgba(245, 158, 11, 0.45)'
                              : 'rgba(212, 175, 55, 0.3)',
                            borderRadius: '6px',
                            cursor: isLoadingDM || areChoicesLocked ? 'not-allowed' : 'pointer',
                            opacity: areChoicesLocked ? 0.48 : isLoadingDM ? 0.6 : 1,
                            transition: 'all 0.16s ease',
                            boxShadow: areChoicesLocked
                              ? 'none'
                              : '0 2px 8px rgba(0, 0, 0, 0.4), inset 0 1px 1px rgba(255, 255, 255, 0.06)',
                            fontFamily: 'var(--font-body)',
                            textTransform: 'none',
                            letterSpacing: 'normal',
                            width: '100%',
                            boxSizing: 'border-box',
                          }}
                          title={
                            isCombatActive
                              ? 'Choices are locked while in initiative — use the 3D board and Action Bar'
                              : areChoicesLocked
                              ? 'Past choice locked after advancing or leaving this moment'
                              : opt.check
                              ? `Click to roll ${opt.check.label}${opt.check.dc ? ` (DC ${opt.check.dc})` : ''}!`
                              : 'Click to take this action'
                          }
                          onMouseEnter={(e) => {
                            if (!isLoadingDM && !areChoicesLocked) {
                              e.currentTarget.style.borderColor = opt.check ? '#fbbf24' : '#f59e0b'
                              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(42, 32, 58, 0.98) 0%, rgba(22, 26, 42, 0.98) 100%)'
                              e.currentTarget.style.boxShadow = '0 0 16px rgba(245, 158, 11, 0.3), 0 4px 12px rgba(0, 0, 0, 0.6)'
                              e.currentTarget.style.transform = 'translateX(2px)'
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!isLoadingDM && !areChoicesLocked) {
                              e.currentTarget.style.borderColor = opt.check ? 'rgba(245, 158, 11, 0.45)' : 'rgba(212, 175, 55, 0.3)'
                              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(28, 22, 38, 0.96) 0%, rgba(16, 18, 28, 0.98) 100%)'
                              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.4), inset 0 1px 1px rgba(255, 255, 255, 0.06)'
                              e.currentTarget.style.transform = 'none'
                            }
                          }}
                        >
                          {/* Top Row: Check Badge & Identity / Advantage Pill */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '6px', flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '4px',
                                  background: areChoicesLocked
                                    ? 'rgba(148, 163, 184, 0.14)'
                                    : opt.check
                                    ? 'rgba(245, 158, 11, 0.22)'
                                    : 'rgba(255, 255, 255, 0.08)',
                                  color: areChoicesLocked ? '#94a3b8' : opt.check ? '#fbbf24' : '#cbd5e1',
                                  border: areChoicesLocked
                                    ? '1px solid rgba(148, 163, 184, 0.3)'
                                    : opt.check
                                    ? '1px solid rgba(245, 158, 11, 0.5)'
                                    : '1px solid rgba(255, 255, 255, 0.15)',
                                  fontFamily: 'var(--font-title)',
                                  letterSpacing: '0.6px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                }}
                              >
                                <span>{opt.check ? '🎲' : '▶'}</span>
                                <span>{badgeText}</span>
                              </span>
                              {identityMatch && !areChoicesLocked && (
                                <span
                                  style={{
                                    fontSize: '9.5px',
                                    fontWeight: 800,
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    background: 'rgba(251, 191, 36, 0.22)',
                                    color: '#fde68a',
                                    border: '1px solid rgba(251, 191, 36, 0.65)',
                                    letterSpacing: '0.5px',
                                  }}
                                >
                                  ✨ {identityMatch.label.toUpperCase()}
                                </span>
                              )}
                              {hasAdvantage && !areChoicesLocked && (
                                <span
                                  style={{
                                    fontSize: '9.5px',
                                    fontWeight: 800,
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    background: 'rgba(16, 185, 129, 0.2)',
                                    color: '#34d399',
                                    border: '1px solid rgba(16, 185, 129, 0.5)',
                                  }}
                                >
                                  ADV
                                </span>
                              )}
                            </div>
                            <span
                              style={{
                                fontSize: '10px',
                                color: areChoicesLocked ? '#94a3b8' : 'rgba(212, 175, 55, 0.6)',
                                fontFamily: 'var(--font-title)',
                                fontWeight: 600,
                              }}
                            >
                              {isCombatActive && l.id === latestDmLogId
                                ? '🔒 Locked in Initiative'
                                : areChoicesLocked
                                ? '🔒 Past Choice'
                                : `Choice ${optIdx + 1}`}
                            </span>
                          </div>

                          {/* Action Description */}
                          <div
                            style={{
                              fontSize: '12.5px',
                              lineHeight: 1.45,
                              color: areChoicesLocked ? '#cbd5e1' : '#f8fafc',
                              fontWeight: 400,
                              wordBreak: 'break-word',
                            }}
                          >
                            {cleanedAction}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}

              {/* BG3 Polished Roll Card */}
              {l.roll && (
                <div
                  style={{
                    fontSize: '11.5px',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    background: 'linear-gradient(135deg, rgba(28, 22, 38, 0.95) 0%, rgba(15, 17, 26, 0.98) 100%)',
                    border: `1.5px solid ${l.roll.success ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)'}`,
                    boxShadow: `0 2px 10px rgba(0, 0, 0, 0.4), 0 0 12px ${l.roll.success ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
                    color: '#f1f5f9',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    marginTop: l.text ? '6px' : '0',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', color: '#fbbf24', fontSize: '12px' }}>
                      <span>🎲</span>
                      <span>{l.roll.label}</span>
                    </div>
                    {l.roll.dc ? (
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: '4px',
                          fontWeight: 700,
                          fontSize: '11px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          background: l.roll.success ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                          border: l.roll.success ? '1px solid #22c55e' : '1px solid #ef4444',
                          color: l.roll.success ? '#86efac' : '#fca5a5',
                        }}
                      >
                        <span>{l.roll.success ? '✅' : '❌'}</span>
                        <span>DC {l.roll.dc} • {l.roll.success ? 'Success' : 'Failure'}</span>
                      </span>
                    ) : null}
                  </div>

                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '11px',
                    color: '#cbd5e1',
                    background: 'rgba(0, 0, 0, 0.3)',
                    padding: '4px 8px',
                    borderRadius: '4px',
                  }}>
                    <span>d20 [{l.roll.dice.join('+')}]</span>
                    <span style={{ color: '#94a3b8' }}>
                      {l.roll.modifier >= 0 ? `+ ${l.roll.modifier}` : `- ${Math.abs(l.roll.modifier)}`}
                    </span>
                    <span style={{ color: '#94a3b8' }}>=</span>
                    <span style={{ color: '#fff', fontWeight: 'bold', fontSize: '13px' }}>
                      {l.roll.total}
                    </span>
                  </div>
                </div>
              )}

            </div>
            </React.Fragment>
          )
        })}
      </div>
    </div>
  )
}
