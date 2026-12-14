import React, { useState, useEffect, useRef, useMemo } from 'react'
import type { GameState, GridPoint, Entity, Ability, RollRecord, AIProviderId, HealthResponse, CombatantResource, Attribute, Theme, DMRequest } from '../shared/types'
import { isExplicitTravelAction, detectProvokedExistingNpc } from '../shared/aiGeminiShared'
import type { PremisePreset } from '../shared/origins'
import {
  ABILITIES,
  rollCheck,
  resolveAbility,
  hasCondition,
  canEntityLevelUp,
  resolveSurfaceEffect,
  signed,
  initialUses,
  rollDeathSave,
  checkAttackTerrain,
  isLeavingMeleeReach,
  canProvokeOpportunityAttack,
  canReactorOpportunityAttack,
  areEntitiesHostile,
  resolveOpportunityAttack,
  chebyshev,
  assessCombatEscape,
  attemptCombatEscape,
  effectiveSpeed,
  initiativeBonus,
  isWithinAbilityRange,
  computeTacticalHitPreview,
  chooseTacticalEnemyPlan,
  resolveThrowItem,
  getThrowableSpec,
  isTileMovementAbility,
  validateTileMovementDestination,
} from '../shared/rules'
import { rollProceduralLoot } from '../shared/equipment'
import { applyEffect, findEntity, makeLog, party, hostiles, currentActor, createStarterGameState, clone, getActiveSharedBlock, isEntityInActiveBlock, awardXp, applyLevelUp, type LevelUpChoices, performShortRest, performLongRest, useInventoryItem, enterScene, swapPartyAndCampMember, sendActiveMemberToCamp, bringCampCompanionToActive, dismissCompanion, getPartyMemberGroup, setPartyMemberGroup, setAllPartyMembersGroup, togglePartyGroupAll, getGroupFollowers, DEFAULT_PARTY_GROUP, sceneLogMeta, lockSceneLogChoices, buildPostCombatNarrationPrompt, tagLogsWithCurrentScene, updateZoneSummary, buildZoneArrivalMessage, pushPendingWorldEvent, applyPuzzleEvalRewards, orderEffectsForExecution } from '../shared/state'
import { interactPuzzleNode, resolveStepTriggers, resolveAbilityOnEnvironment, evaluatePuzzles, checkPassivePerception, disarmTrap, fireSiegeBallista, type PuzzleEvaluationResult } from '../shared/puzzles'
import { canOfferRecruitment, isRecruitmentPlayerIntent, removeDuplicateCompanyMembers } from '../shared/recruitment'
import { pickCompanionBanter, type BanterTrigger } from '../shared/storyEngine'
import { calculateEncounterRating } from '../shared/combatRating'
import { defaultSpec, generateScene, buildCampBlueprint, type Difficulty } from '../shared/sceneBuilder'
import { buildGrid, flood, pathTo, lineOfSight, idx, isWalkable, nearestFree, adjacentReachable } from '../shared/grid'
import { WorldRenderer, type ProjectileKind } from './engine/WorldRenderer'
import { soundFX } from './audio/SoundFX'
import { audioMixer } from './audio/AudioMixer'
import { ambienceEngine } from './audio/AmbienceEngine'
import { musicEngine, resolveMusicState } from './audio/MusicEngine'

const ATTRIBUTE_LABELS: Record<Attribute, { name: string; icon: string }> = {
  might: { name: 'Might', icon: '💪' },
  agility: { name: 'Agility', icon: '🏃' },
  resilience: { name: 'Resilience', icon: '🛡️' },
  intellect: { name: 'Intellect', icon: '🧠' },
  awareness: { name: 'Awareness', icon: '👁️' },
  presence: { name: 'Presence', icon: '👑' },
}

const SKILL_TO_ATTR: Record<string, Attribute> = {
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
  sleight_of_hand: 'agility',
  'sleight of hand': 'agility',
  stealth: 'agility',
  persuasion: 'presence',
  deception: 'presence',
  intimidation: 'presence',
  performance: 'presence',
}

function detectCheckPrompt(text: string): { attr: Attribute; label: string; dc?: number } | null {
  if (!text) return null
  const dcMatch = text.match(/\bDC\s*(\d{1,2})\b/i)
  const dc = dcMatch ? parseInt(dcMatch[1], 10) : undefined

  // 1. Bracketed format: e.g. [Arcana / Intellect DC 12], [Investigation / Awareness DC 11], [Stealth DC 13]
  const bracketMatch = text.match(/\[([^\]]+)\]/)
  if (bracketMatch) {
    const inner = bracketMatch[1].toLowerCase()
    for (const [skill, mappedAttr] of Object.entries(SKILL_TO_ATTR)) {
      if (inner.includes(skill)) {
        const skillName = skill.charAt(0).toUpperCase() + skill.slice(1)
        return { attr: mappedAttr, label: `${skillName} Check`, dc }
      }
    }
    for (const rawAttr of ['might', 'agility', 'resilience', 'intellect', 'awareness', 'presence'] as Attribute[]) {
      if (inner.includes(rawAttr)) {
        return { attr: rawAttr, label: `${rawAttr.charAt(0).toUpperCase() + rawAttr.slice(1)} Check`, dc }
      }
    }
  }

  // 2. Natural language skill checks: "Arcana roll", "I roll arcana", "investigation check", "perception roll"
  for (const [skill, mappedAttr] of Object.entries(SKILL_TO_ATTR)) {
    const skillRegex = new RegExp(`\\b(?:roll\\s+(?:an?\\s+)?|make\\s+(?:an?\\s+)?)?${skill}\\s*(?:check|roll|saving throw|save)?\\b`, 'i')
    if (skillRegex.test(text) && (text.toLowerCase().includes('roll') || text.toLowerCase().includes('check') || text.trim().toLowerCase() === skill)) {
      const skillName = skill.charAt(0).toUpperCase() + skill.slice(1)
      return { attr: mappedAttr, label: `${skillName} Check`, dc }
    }
  }

  // 3. Raw attribute check: "roll a might check", "intellect check", "agility roll"
  const regex = /\b(?:roll\s+(?:an?\s+)?|make\s+(?:an?\s+)?)(might|agility|resilience|intellect|awareness|presence)\s*(?:check|roll|saving throw|save)?/i
  const match = text.match(regex)
  if (match) {
    const attr = match[1].toLowerCase() as Attribute
    return {
      attr,
      label: `${attr.charAt(0).toUpperCase() + attr.slice(1)} Check`,
      dc,
    }
  }

  const regex2 = /\b(might|agility|resilience|intellect|awareness|presence)\s+(?:check|roll)\b/i
  const match2 = text.match(regex2)
  if (match2) {
    const attr = match2[1].toLowerCase() as Attribute
    return {
      attr,
      label: `${attr.charAt(0).toUpperCase() + attr.slice(1)} Check`,
      dc,
    }
  }

  return null
}

import { LandingPage } from './components/LandingPage'
import { CharacterCreator } from './components/CharacterCreator'
import { InitiativeBar } from './components/InitiativeBar'
import { ActionBar } from './components/ActionBar'
import { DMPanel } from './components/DMPanel'
import { CombatLogPanel } from './components/CombatLogPanel'
import { PartyRoster } from './components/PartyRoster'
import { DiceRollModal } from './components/DiceRollModal'
import { SettingsModal } from './components/SettingsModal'
import { SavedGamesModal } from './components/SavedGamesModal'
import { WorldMapModal } from './components/WorldMapModal'
import { CampRosterModal } from './components/CampRosterModal'
import { QuestJournalModal } from './components/QuestJournalModal'
import { FleeCombatModal } from './components/FleeCombatModal'
import { TacticalHoverHud, type TacticalHoverData } from './components/TacticalHoverHud'
import { QuickInteractPopover, type QuickInteractAction } from './components/QuickInteractPopover'
import { autoSaveAdventure, saveAdventure, sanitizeGameStateLogs } from './utils/saveManager'
import { XpNotificationBanner, type XpNotificationItem } from './components/XpNotificationBanner'
import { LevelUpModal } from './components/LevelUpModal'
import { CharacterSheetModal } from './components/CharacterSheetModal'
import { ApiKeySetupModal } from './components/ApiKeySetupModal'
import { getAIHeaders, getStoredProvider, getStoredGeminiKey, getStoredOpenAIKey, hasAnyApiKey, subscribeApiKeys } from './utils/apiKeys'
import {
  checkRateLimit,
  getAIRateConfig,
  getCurrentRpm,
  recordAIRequest,
  setAiGenerating,
  subscribeRateManager,
  type AIRateConfig,
} from './utils/aiRateManager'
import { callClientGeminiDM, callClientGeminiNewGame } from './utils/geminiClient'
import { extractJsonAndSanitizeNarration, detectRecruitmentFromNarration, detectXpFromNarration, detectCombatDamageFromText } from '../shared/aiGeminiShared'

/** Appends a scene-scoped, explicitly tagged combat log entry. */
function pushCombatLog(state: GameState, text: string, roll?: RollRecord) {
  state.log.push(
    makeLog('combat', text, {
      ...sceneLogMeta(state),
      isCombat: true,
      ...(roll ? { roll } : {}),
    })
  )
}

/** Spends a combat resource, consuming Temporal Haste's bonus Action before the primary Action. */
function consumeCombatResource(res: CombatantResource, cost: Ability['cost']) {
  if (cost === 'action') {
    if (res.extraActionAvailable) res.extraActionAvailable = false
    else res.actionAvailable = false
  } else if (cost === 'bonus') {
    res.bonusAvailable = false
  } else if (cost === 'reaction') {
    res.reactionAvailable = false
  }
}

function isSupportOrSelfAbility(ab: Ability, actorId: string, targetId: string): boolean {
  if (ab.id === 'whirlwind') return false
  if (ab.id === 'disengage' || ab.id === 'cunning_disengage' || ab.id === 'help_ally' || ab.id === 'dip' || ab.id === 'healing_draught') {
    return true
  }
  if (ab.kind === 'heal' || ab.kind === 'buff') return true
  return ab.target === 'self' && targetId === actorId && !ab.dice
}

function inferProjectileKind(ab: Ability): ProjectileKind {
  if (ab.id === 'javelin') return 'javelin'
  if (
    ab.id === 'shortbow' ||
    ab.id === 'crude_bow' ||
    ab.id === 'pinning_shot' ||
    ab.id === 'volley_of_arrows' ||
    ab.id === 'umbral_strike' ||
    ab.id === 'stalkers_flurry'
  ) {
    return 'arrow'
  }
  if (ab.id === 'fan_of_knives') return 'dagger'
  if (ab.id === 'fireball') return 'fireball'
  if (ab.damageType === 'fire' || ab.id === 'ember_bolt') return 'fire'
  if (ab.damageType === 'cold' || ab.id === 'frost_nova') return 'frost'
  if (ab.id === 'chain_lightning' || ab.damageType === 'lightning') return 'lightning'
  if (
    ab.id === 'eldritch_blast' ||
    ab.id === 'soul_rend' ||
    ab.id === 'life_drain' ||
    ab.id === 'hex' ||
    ab.id === 'death_mark' ||
    ab.id === 'hurl_through_hell' ||
    ab.damageType === 'necrotic'
  ) {
    return 'eldritch'
  }
  if (
    ab.damageType === 'radiant' ||
    ab.id === 'searing_light' ||
    ab.id === 'radiant_retribution' ||
    ab.id === 'holy_brand' ||
    ab.id === 'benediction' ||
    ab.id === 'radiant_mend' ||
    ab.id === 'healing_word' ||
    ab.id === 'sanctuary_field' ||
    ab.id === 'mass_restoration' ||
    ab.id === 'words_of_creation'
  ) {
    return 'radiant'
  }
  if (
    ab.damageType === 'psychic' ||
    ab.id === 'vicious_mockery' ||
    ab.id === 'dissonant_whispers' ||
    ab.id === 'hypnotic_pattern' ||
    ab.id === 'bardic_inspiration' ||
    ab.id === 'heroic_ballad' ||
    ab.id === 'battle_roar'
  ) {
    return 'psychic'
  }
  if (
    ab.id === 'temporal_haste' ||
    ab.id === 'time_dilation' ||
    ab.id === 'stasis_lock' ||
    ab.id === 'chronos_collapse' ||
    ab.id === 'chrono_beam'
  ) {
    return 'chronos'
  }
  if (
    ab.id === 'ensnaring_grasp' ||
    ab.id === 'hunters_mark' ||
    ab.id === 'spiritual_wolf_bite' ||
    ab.id === 'root_tangle' ||
    ab.id === 'call_of_the_wild'
  ) {
    return 'nature'
  }
  return 'magic'
}

function getMeleeSlashStyle(ab: Ability): 'cleave' | 'whirlwind' | 'poison' | 'shadow' | 'radiant' | 'ki' | 'fire' | 'cold' | 'lightning' | 'necrotic' | 'blood' {
  if (ab.id === 'whirlwind' || ab.id === 'blade_waltz') return 'whirlwind'
  if (ab.id === 'envenomed_strike' || ab.id === 'twin_daggers' || ab.damageType === 'poison') return 'poison'
  if (ab.id === 'shadow_blade' || ab.id === 'mirage_strike') return 'shadow'
  if (ab.id === 'divine_smite' || ab.id === 'sanctified_mace' || ab.damageType === 'radiant') return 'radiant'
  if (ab.id === 'flurry_of_blows' || ab.id === 'stunning_strike' || ab.id === 'open_hand_slam' || ab.id === 'quivering_palm') {
    return 'ki'
  }
  if (ab.damageType === 'fire') return 'fire'
  if (ab.damageType === 'cold') return 'cold'
  if (ab.damageType === 'lightning') return 'lightning'
  if (ab.damageType === 'necrotic') return 'necrotic'
  if (ab.id === 'rage_strike') return 'blood'
  return 'cleave'
}

function damageTypeToDecalKind(damageType?: string, abilityId?: string): 'blood' | 'scorch' | 'frost' | 'crater' | 'acid' {
  if (abilityId === 'earthshaker' || abilityId === 'sunburst_slam') return 'crater'
  if (damageType === 'fire' || damageType === 'thunder') return 'scorch'
  if (damageType === 'cold') return 'frost'
  if (damageType === 'acid' || damageType === 'poison') return 'acid'
  return 'blood'
}

export const App: React.FC = () => {
  const [view, setView] = useState<'landing' | 'creator' | 'game'>('landing')
  const [selectedPremise, setSelectedPremise] = useState<PremisePreset>({
    id: 'custom_dream',
    title: '',
    icon: '✨',
    tone: 'Premise Driven',
    theme: 'premise_driven',
    text: '',
    startingLevel: 1,
  })
  const [gameState, setGameState] = useState<GameState | null>(null)
  const [selectedEntityId, setSelectedEntityId] = useState<string>()
  const [targetingAbilityId, setTargetingAbilityId] = useState<string | null>(null)
  const [selectedThrowItem, setSelectedThrowItem] = useState<string>('Improvised Stone')
  const [tacticalHover, setTacticalHover] = useState<TacticalHoverData | null>(null)
  const [quickInteract, setQuickInteract] = useState<{ interactableId: string; screenX: number; screenY: number } | null>(null)
  const [storyToast, setStoryToast] = useState<{ text: string; tone: 'approve' | 'disapprove' | 'faction' | 'story' } | null>(null)
  const storyToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showStoryToast = (text: string, tone: 'approve' | 'disapprove' | 'faction' | 'story' = 'story') => {
    setStoryToast({ text, tone })
    if (storyToastTimerRef.current) clearTimeout(storyToastTimerRef.current)
    storyToastTimerRef.current = setTimeout(() => setStoryToast(null), 4200)
  }
  const triggerCompanionBanter = (st: GameState, trigger: BanterTrigger, delayMs = 0) => {
    const b = pickCompanionBanter(st, trigger)
    if (!b) return
    if (delayMs > 0) {
      setTimeout(() => rendererRef.current?.spawnSpeechBubble(b.entityId, b.speakerName, b.line), delayMs)
    } else {
      rendererRef.current?.spawnSpeechBubble(b.entityId, b.speakerName, b.line)
    }
  }
  const [showSightCones, setShowSightCones] = useState(false)
  const [isAltHeld, setIsAltHeld] = useState(false)
  const [altLabels, setAltLabels] = useState<Array<{ id: string; label: string; kind: string; x: number; y: number; gx: number; gz: number; isExit?: boolean; isBarrel?: boolean }>>([])
  const [combatAlertMessage, setCombatAlertMessage] = useState<string | null>(null)
  const [activeRoll, setActiveRoll] = useState<RollRecord | null>(null)
  const pendingRollRef = useRef<{
    entity: Entity
    attr: Attribute
    dc: number
    label: string
    actionContext?: string
    roll: RollRecord
    usedInspiration: boolean
    retreat?: {
      destination: 'previous_scene' | 'camp'
      destinationSceneId?: string
      previousSceneId?: string
    }
  } | null>(null)
  const [currentProvider, setCurrentProvider] = useState<AIProviderId>(getStoredProvider)
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [isLoadingDM, setIsLoadingDM] = useState(false)
  const [isBaking, setIsBaking] = useState(false)
  const [isGeneratingWorld, setIsGeneratingWorld] = useState(false)
  const [isEnemyTurnRunning, setIsEnemyTurnRunning] = useState(false)
  const [xpNotifications, setXpNotifications] = useState<XpNotificationItem[]>([])
  const [levelingUpEntity, setLevelingUpEntity] = useState<Entity | null>(null)
  const [inspectingEntity, setInspectingEntity] = useState<Entity | null>(null)
  const [settingsTab, setSettingsTab] = useState<'keys' | 'graphics' | 'voice' | 'rate'>('keys')
  const [currentRpm, setCurrentRpm] = useState<number>(getCurrentRpm)
  const [rateConfig, setRateConfig] = useState<AIRateConfig>(getAIRateConfig)
  const [showSaveModal, setShowSaveModal] = useState(false)
  const [showWorldMap, setShowWorldMap] = useState(false)
  const [showCampRosterModal, setShowCampRosterModal] = useState(false)
  const [showQuestJournal, setShowQuestJournal] = useState(false)
  const [showFleeModal, setShowFleeModal] = useState(false)
  const [showCombatLog, setShowCombatLog] = useState<boolean>(() => {
    try {
      return localStorage.getItem('infinity_world_show_combat_log') === 'true'
    } catch {
      return false
    }
  })
  const userToggledCombatLogRef = useRef(false)
  const [showGrid, setShowGrid] = useState<boolean>(() => {
    try {
      return localStorage.getItem('infinity_world_show_grid') !== 'false'
    } catch {
      return true
    }
  })
  const [saveToast, setSaveToast] = useState<string | null>(null)
  const [, setApiKeyVersion] = useState(0)

  useEffect(() => {
    rendererRef.current?.setGridVisible(showGrid)
    try {
      localStorage.setItem('infinity_world_show_grid', String(showGrid))
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [showGrid])

  useEffect(() => {
    const unsubKeys = subscribeApiKeys(() => {
      setApiKeyVersion((v) => v + 1)
    })
    return () => unsubKeys()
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

  const viewportRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<WorldRenderer | null>(null)
  const gameStateRef = useRef<GameState | null>(gameState)
  const selectedEntityIdRef = useRef<string | undefined>(selectedEntityId)
  const targetingAbilityIdRef = useRef<string | null>(targetingAbilityId)
  const isEnemyTurnRunningRef = useRef<boolean>(isEnemyTurnRunning)
  const isLoadingDMRef = useRef<boolean>(isLoadingDM)
  const dmAbortControllerRef = useRef<AbortController | null>(null)
  const postCombatNarrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const plannedCombatMovementRef = useRef<{ entityId: string; plannedCost: number } | null>(null)
  const awardedEnemyIdsRef = useRef<Set<string>>(new Set())
  const hoverPathCacheRef = useRef<{
    floodKey: string
    grid: ReturnType<typeof buildGrid>
    field: ReturnType<typeof flood>
    lastTileKey: string
  } | null>(null)

  useEffect(() => {
    gameStateRef.current = gameState
  }, [gameState])

  const clearPostCombatNarrationTimer = () => {
    if (postCombatNarrationTimerRef.current) {
      clearTimeout(postCombatNarrationTimerRef.current)
      postCombatNarrationTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => clearPostCombatNarrationTimer()
  }, [])

  const schedulePostCombatNarration = (outcome: 'victory' | 'combat_ended', delayMs = 950) => {
    clearPostCombatNarrationTimer()
    postCombatNarrationTimerRef.current = setTimeout(() => {
      postCombatNarrationTimerRef.current = null
      const live = gameStateRef.current
      if (!live || live.combat.active || !live.scene || live.scene.isCamp) return
      if (hostiles(live).length > 0) return

      const hasKey = Boolean(
        getStoredGeminiKey() ||
          getStoredOpenAIKey() ||
          health?.providers?.gemini ||
          health?.providers?.openai
      )
      if (!hasKey) return

      const prompt = buildPostCombatNarrationPrompt(live, outcome)
      if (outcome === 'victory') {
        triggerCompanionBanter(live, 'combat_victory', 200)
      }
      void sendDMRequest({
        kind: 'narrate',
        message: prompt,
        actorId: live.leaderId,
        state: live,
      })
    }, delayMs)
  }

  // Reconcile and retroactively apply unapplied pseudo-commands or narrative XP from log if present,
  // and automatically purge any accidental duplicate companion clones
  useEffect(() => {
    if (!gameState) return
    const hasUnappliedCommands = gameState.log && gameState.log.some(
      (l) =>
        l.text &&
        (((l.kind === 'dm' || l.kind === 'system') && !l.xpApplied && detectXpFromNarration(l.text) > 0) ||
          /\[(?:Award\s+XP|XP\s+Award|Gain\s+XP|XP):\s*\+?\d+/i.test(l.text) ||
          /\[(?:Manage\s+Quest|Quest\s+Updated):/i.test(l.text))
    )
    setGameState((cur) => {
      if (!cur) return cur
      let mutated = false
      const copy = clone(cur)
      if (removeDuplicateCompanyMembers(copy)) {
        mutated = true
      }
      if (hasUnappliedCommands) {
        const prevXp = party(copy)[0]?.xp || 0
        const cleaned = sanitizeGameStateLogs(copy)
        const nextXp = party(cleaned)[0]?.xp || 0
        if (nextXp > prevXp) {
          const deltaXp = nextXp - prevXp
          setTimeout(() => {
            handleAwardXp(deltaXp, 'Dungeon Master Reward', false)
          }, 250)
        }
        gameStateRef.current = cleaned
        autoSaveAdventure(cleaned)
        return cleaned
      }
      if (mutated) {
        gameStateRef.current = copy
        autoSaveAdventure(copy)
        return copy
      }
      return cur
    })
  }, [gameState])

  useEffect(() => {
    selectedEntityIdRef.current = selectedEntityId
  }, [selectedEntityId])

  useEffect(() => {
    targetingAbilityIdRef.current = targetingAbilityId
  }, [targetingAbilityId])

  useEffect(() => {
    isEnemyTurnRunningRef.current = isEnemyTurnRunning
  }, [isEnemyTurnRunning])

  useEffect(() => {
    isLoadingDMRef.current = isLoadingDM
  }, [isLoadingDM])

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        setHealth(data)
        if (data.defaultProvider) setCurrentProvider(data.defaultProvider)
      })
      .catch(() => { })
  }, [])

  // Start new game via Character Creator
  const handleStartCreator = (premise: PremisePreset) => {
    setSelectedPremise(premise)
    setView('creator')
  }

  // Quick Battle directly from landing
  const handleQuickBattle = async (premise: PremisePreset) => {
    const activePremise = premise
    setSelectedPremise(premise)
    setIsGeneratingWorld(true)
    setAiGenerating(true)
    try {
      awardedEnemyIdsRef.current.clear()
      const userGemini = getStoredGeminiKey()
      let initial: GameState | null = null

      if (userGemini && !health?.providers?.gemini) {
        try {
          initial = await callClientGeminiNewGame(
            { premisePreset: premise },
            userGemini,
            { model: rateConfig.geminiModel }
          )
        } catch (clientErr) {
          console.warn('Client Gemini new-game failed, trying /api/new-game:', clientErr)
        }
      }

      if (!initial) {
        const res = await fetch('/api/new-game', {
          method: 'POST',
          headers: getAIHeaders(),
          body: JSON.stringify({ premisePreset: premise }),
        })
        if (!res.ok) throw new Error(`Server returned ${res.status}`)
        initial = await res.json()
      }

      if (!initial || !initial.entities || !initial.scene) {
        throw new Error('Server returned incomplete initial game state')
      }
      if (!hasAnyApiKey(health)) {
        initial.log.push(makeLog('system', '⚠️ Notice: AI Dungeon Master key required! Please enter your free Google Gemini API key or OpenAI key in Settings ⚙️ to enable dynamic narration and dialogue.', sceneLogMeta(initial)))
      }
      tagLogsWithCurrentScene(initial)
      updateZoneSummary(initial)
      if (initial.campaignTitle && (!activePremise.title || !activePremise.title.trim())) {
        setSelectedPremise((prev) => ({ ...prev, title: initial!.campaignTitle }))
      }
      autoSaveAdventure(initial)
      setGameState(initial)
      setSelectedEntityId(initial.leaderId)
      setView('game')
    } catch (err) {
      console.warn('Backend unavailable, launching with local client game state:', err)
      const initial = createStarterGameState({ premisePreset: premise })
      if (!hasAnyApiKey(health)) {
        initial.log.push(makeLog('system', '⚠️ Notice: AI Dungeon Master key required! Please enter your free Google Gemini API key or OpenAI key in Settings ⚙️ to enable dynamic narration and dialogue.', sceneLogMeta(initial)))
      }
      tagLogsWithCurrentScene(initial)
      updateZoneSummary(initial)
      if (initial.campaignTitle && (!activePremise.title || !activePremise.title.trim())) {
        setSelectedPremise((prev) => ({ ...prev, title: initial.campaignTitle }))
      }
      autoSaveAdventure(initial)
      setGameState(initial)
      setSelectedEntityId(initial.leaderId)
      setView('game')
    } finally {
      setIsGeneratingWorld(false)
      setAiGenerating(false)
    }
  }

  // Complete Character Creation
  const handleCharacterCreated = async (customChar: any, overridePremise?: PremisePreset) => {
    const activePremise = overridePremise || selectedPremise
    if (activePremise?.startingLevel && activePremise.startingLevel > 1 && (!customChar.level || customChar.level < activePremise.startingLevel)) {
      customChar.level = activePremise.startingLevel
    }
    setIsGeneratingWorld(true)
    setAiGenerating(true)
    try {
      awardedEnemyIdsRef.current.clear()
      const userGemini = getStoredGeminiKey()
      let initial: GameState | null = null

      if (userGemini && !health?.providers?.gemini) {
        try {
          initial = await callClientGeminiNewGame(
            { character: customChar, premisePreset: activePremise },
            userGemini,
            { model: rateConfig.geminiModel }
          )
        } catch (clientErr) {
          console.warn('Client Gemini new-game failed, trying /api/new-game:', clientErr)
        }
      }

      if (!initial) {
        const res = await fetch('/api/new-game', {
          method: 'POST',
          headers: getAIHeaders(),
          body: JSON.stringify({ character: customChar, premisePreset: activePremise }),
        })
        if (!res.ok) throw new Error(`Server returned ${res.status}`)
        initial = await res.json()
      }

      if (!initial || !initial.entities || !initial.scene) {
        throw new Error('Server returned incomplete initial game state')
      }
      if (!hasAnyApiKey(health)) {
        initial.log.push(makeLog('system', '⚠️ Notice: AI Dungeon Master key required! Please enter your free Google Gemini API key or OpenAI key in Settings ⚙️ to enable dynamic narration and dialogue.', sceneLogMeta(initial)))
      }
      tagLogsWithCurrentScene(initial)
      updateZoneSummary(initial)
      if (initial.campaignTitle && (!activePremise.title || !activePremise.title.trim())) {
        setSelectedPremise((prev) => ({ ...prev, title: initial!.campaignTitle }))
      }
      autoSaveAdventure(initial)
      setGameState(initial)
      setSelectedEntityId(initial.leaderId)
      setView('game')
    } catch (err) {
      console.warn('Backend unavailable, launching custom hero with local client state:', err)
      const initial = createStarterGameState({ character: customChar, premisePreset: activePremise })
      if (!hasAnyApiKey(health)) {
        initial.log.push(makeLog('system', '⚠️ Notice: AI Dungeon Master key required! Please enter your free Google Gemini API key or OpenAI key in Settings ⚙️ to enable dynamic narration and dialogue.', sceneLogMeta(initial)))
      }
      tagLogsWithCurrentScene(initial)
      updateZoneSummary(initial)
      if (initial.campaignTitle && (!activePremise.title || !activePremise.title.trim())) {
        setSelectedPremise((prev) => ({ ...prev, title: initial.campaignTitle }))
      }
      autoSaveAdventure(initial)
      setGameState(initial)
      setSelectedEntityId(initial.leaderId)
      setView('game')
    } finally {
      setIsGeneratingWorld(false)
      setAiGenerating(false)
    }
  }

  const handleLoadSavedGame = (loadedState: GameState) => {
    awardedEnemyIdsRef.current.clear()
    const cleaned = sanitizeGameStateLogs(loadedState)
    setGameState(cleaned)
    gameStateRef.current = cleaned
    setSelectedEntityId(cleaned.leaderId)
    setView('game')
    soundFX.playTurnStart()
    setSaveToast('📖 Adventure Resumed!')
    setTimeout(() => setSaveToast(null), 3000)
  }

  const handleStartWithSavedHero = async (savedChar: any, premise: PremisePreset) => {
    setSelectedPremise(premise)
    await handleCharacterCreated(savedChar, premise)
  }

  const handleManualQuickSave = () => {
    const cur = gameStateRef.current || gameState
    if (!cur) return
    soundFX.playClick()
    saveAdventure(cur)
    setSaveToast('💾 Adventure Saved to Browser!')
    setTimeout(() => setSaveToast(null), 3000)
  }

  // -------------------------------------------------------------
  // BG3-style XP Progression & Level-Up Handlers
  // -------------------------------------------------------------
  const handleAwardXp = (amount: number, reason?: string, updateState = true) => {
    if (amount <= 0) return
    soundFX.playXpGain()

    // 1. Visual notification banner
    const notifId = `xp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`
    setXpNotifications((prev) => [...prev, { id: notifId, amount, reason }])

    // 2. Spawn 3D floating gold text above party members
    const curState = gameStateRef.current || gameState
    if (curState) {
      for (const m of party(curState)) {
        if (m.hp > 0) {
          rendererRef.current?.spawnFloatingText(m.x, m.z, `+${amount} XP`, '#fbbf24')
        }
      }

      // 3. Update game state with XP (if not already applied by applyEffect)
      if (updateState) {
        setGameState((cur) => {
          if (!cur) return cur
          const next = clone(cur)
          awardXp(next, amount, false)

          // Check if any hero crossed the level-up threshold
          for (const m of party(next)) {
            if (canEntityLevelUp(m)) {
              soundFX.playLevelUp()
              rendererRef.current?.spawnFloatingText(m.x, m.z, '⭐ LEVEL UP READY!', '#f59e0b')
            }
          }

          gameStateRef.current = next
          autoSaveAdventure(next)
          return next
        })
      } else {
        // State was already updated (e.g. by applyEffect); check if any hero is now ready to level up
        for (const m of party(curState)) {
          if (canEntityLevelUp(m)) {
            soundFX.playLevelUp()
            rendererRef.current?.spawnFloatingText(m.x, m.z, '⭐ LEVEL UP READY!', '#f59e0b')
          }
        }
      }
    }
  }

  const handleLevelUpConfirm = (
    entityId: string,
    choices: LevelUpChoices
  ) => {
    setGameState((cur) => {
      if (!cur) return cur
      const next = clone(cur)
      const res = applyLevelUp(next, entityId, choices)
      const m = next.entities[entityId]
      if (m) {
        rendererRef.current?.spawnFloatingText(m.x, m.z, `⭐ LEVEL ${res.newLevel}!`, '#f59e0b')
      }
      gameStateRef.current = next
      autoSaveAdventure(next)
      return next
    })
    setLevelingUpEntity(null)
  }

  // Auto-save progression to browser data on window close, tab switch, or refresh
  useEffect(() => {
    const handleSaveOnExit = () => {
      if (gameStateRef.current) {
        autoSaveAdventure(gameStateRef.current)
      }
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && gameStateRef.current) {
        autoSaveAdventure(gameStateRef.current)
      }
    }
    window.addEventListener('beforeunload', handleSaveOnExit)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('beforeunload', handleSaveOnExit)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  // Unlock shared Web Audio mixer on first user gesture & sync adaptive biome ambience + music
  const prevCombatActiveForAudioRef = useRef<boolean>(false)
  useEffect(() => {
    const unlock = () => {
      const ctx = audioMixer.ensureUnlocked()
      if (ctx) {
        musicEngine.ensureStarted()
        ambienceEngine.resumeIfReady()
      }
    }
    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('keydown', unlock, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  const sceneIdForAudio = gameState?.scene?.id || ''
  const sceneThemeForAudio = gameState?.scene?.theme
  const sceneWeatherForAudio = gameState?.scene?.ambient?.weather
  const sceneIsCampForAudio = Boolean(gameState?.scene?.isCamp)
  const combatActiveForAudio = Boolean(gameState?.combat?.active)
  const hasLivingBossForAudio = Boolean(
    gameState &&
      Object.values(gameState.entities || {}).some((e) => e.faction === 'enemy' && e.hp > 0 && e.isBoss)
  )

  useEffect(() => {
    if (view !== 'game' || !sceneThemeForAudio) {
      ambienceEngine.stop()
      return
    }
    soundFX.setAcousticProfile(sceneThemeForAudio)
    ambienceEngine.setScene(sceneThemeForAudio, sceneWeatherForAudio, sceneIsCampForAudio)
    musicEngine.setTheme(sceneThemeForAudio)
    musicEngine.setMood(resolveMusicState(combatActiveForAudio, hasLivingBossForAudio, sceneIsCampForAudio))

    if (prevCombatActiveForAudioRef.current && !combatActiveForAudio && !sceneIsCampForAudio) {
      const anyLivingEnemies =
        gameState &&
        Object.values(gameState.entities || {}).some((e) => e.faction === 'enemy' && e.hp > 0)
      if (!anyLivingEnemies) {
        musicEngine.playVictorySting()
      }
    }
    prevCombatActiveForAudioRef.current = combatActiveForAudio
  }, [view, sceneIdForAudio, sceneThemeForAudio, sceneWeatherForAudio, sceneIsCampForAudio, combatActiveForAudio, hasLivingBossForAudio])

  // -------------------------------------------------------------
  // Three.js Viewport Mount & Event Handlers
  // -------------------------------------------------------------
  const handleFpsAdaptToast = (notice: string) => {
    const msg = `⚙️ ${notice}`
    setSaveToast(msg)
    setTimeout(() => {
      setSaveToast((curr) => (curr === msg ? null : curr))
    }, 4000)
  }

  useEffect(() => {
    if (view !== 'game' || !viewportRef.current) return

    const renderer = new WorldRenderer(viewportRef.current, {
      onTileClick: (p) => handleTileClick(p),
      onEntityClick: (id) => handleEntityClick(id),
      onInteractableClick: (id) => handleInteractableClick(id),
      onHoverTile: (p) => handleTileHover(p),
      onFootstep: (mat) => soundFX.playFootstep(mat),
      onThunder: () => soundFX.playThunder(),
      onFpsAdapt: (notice) => handleFpsAdaptToast(notice),
    })
    rendererRef.current = renderer
    renderer.setGridVisible(showGrid)

    // Immediate sync if gameState already loaded
    if (gameState?.scene) {
      renderer.setSceneBlueprint(gameState.scene)
      const activeId = gameState.combat.active ? gameState.combat.order[gameState.combat.turnIndex] : gameState.leaderId
      const activeEntities: Record<string, Entity> = {}
      for (const [id, e] of Object.entries(gameState.entities)) {
        if (!gameState.scene?.isCamp && gameState.campPartyIds?.includes(id)) continue
        activeEntities[id] = e
      }
      renderer.syncEntities(activeEntities, activeId, selectedEntityId)
      const actor = currentActor(gameState)
      if (gameState.combat.active && actor && actor.faction === 'party') {
        renderer.showMovementRange({ x: actor.x, z: actor.z }, gameState.combat.movementLeft, actor.id)
      }
    }

    const handleResize = () => {
      if (viewportRef.current && rendererRef.current) {
        const w = viewportRef.current.clientWidth || window.innerWidth
        const h = viewportRef.current.clientHeight || window.innerHeight
        rendererRef.current.resize(w, h)
      }
    }
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      renderer.destroy()
      rendererRef.current = null
    }
  }, [view])

  // Sync state to 3D renderer
  useEffect(() => {
    if (view !== 'game' || !gameState || !rendererRef.current) return
    const r = rendererRef.current

    // Keep event callbacks fresh with latest closures
    r.setCallbacks({
      onTileClick: (p) => handleTileClick(p),
      onEntityClick: (id) => handleEntityClick(id),
      onInteractableClick: (id) => handleInteractableClick(id),
      onHoverTile: (p) => handleTileHover(p),
      onFootstep: (mat) => soundFX.playFootstep(mat),
      onThunder: () => soundFX.playThunder(),
      onFpsAdapt: (notice) => handleFpsAdaptToast(notice),
    })

    if (gameState.scene) {
      r.setSceneBlueprint(gameState.scene)
    }

    const activeBlock = gameState.combat.active ? getActiveSharedBlock(gameState) : []
    const activeId = gameState.combat.active
      ? (selectedEntityId && activeBlock.includes(selectedEntityId) ? selectedEntityId : gameState.combat.order[gameState.combat.turnIndex])
      : (selectedEntityId && gameState.partyIds.includes(selectedEntityId) ? selectedEntityId : gameState.leaderId)

    const activeEntities: Record<string, Entity> = {}
    for (const [id, e] of Object.entries(gameState.entities)) {
      if (!gameState.scene?.isCamp && gameState.campPartyIds?.includes(id)) continue
      activeEntities[id] = e
    }
    r.syncEntities(activeEntities, activeId, selectedEntityId)

    // Show movement budget ring only during active initiative; free play uses the compact selection ring
    const actor = currentActor(gameState, selectedEntityId)
    if (gameState.combat.active && actor && actor.faction === 'party') {
      const budget =
        gameState.combat.combatantResources?.[actor.id]?.movementLeft ?? gameState.combat.movementLeft
      r.showMovementRange({ x: actor.x, z: actor.z }, budget, actor.id)
    } else {
      r.hideMovementRange()
    }

    // BG3 Stealth Vision Cones when sneaking/hiding or toggled manually
    const showStealth =
      showSightCones ||
      Boolean(actor && hasCondition(actor, 'hidden')) ||
      targetingAbilityId === 'hide' ||
      targetingAbilityId === 'vanish' ||
      targetingAbilityId === 'shadow_step'
    if (showStealth && gameState.scene && !gameState.scene.isCamp) {
      const enemyList = Object.values(activeEntities).filter((e) => e.faction === 'enemy' && e.hp > 0)
      const partyAnchors = Object.values(activeEntities).filter((e) => e.faction === 'party' && e.hp > 0)
      if (enemyList.length > 0) {
        r.showEnemySightCones(enemyList, partyAnchors)
      } else {
        r.hideEnemySightCones()
      }
    } else {
      r.hideEnemySightCones()
    }
  }, [gameState, view, selectedEntityId, showSightCones, targetingAbilityId])

  // Clear tactical hover & arc automatically when targeting disarms
  useEffect(() => {
    if (!targetingAbilityId) {
      setTacticalHover(null)
      rendererRef.current?.hideBallisticArc()
    }
  }, [targetingAbilityId])

  // Alt-key world highlight overlay tracker
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        e.preventDefault()
        setIsAltHeld(true)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setIsAltHeld(false)
    }
    const onBlur = () => setIsAltHeld(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  useEffect(() => {
    if (!isAltHeld || view !== 'game' || !gameState?.scene || !rendererRef.current) {
      setAltLabels([])
      return
    }
    let rafId = 0
    const refreshLabels = () => {
      const r = rendererRef.current
      const sc = gameStateRef.current?.scene
      if (r && sc) {
        const next: Array<{ id: string; label: string; kind: string; x: number; y: number; gx: number; gz: number; isExit?: boolean; isBarrel?: boolean }> = []
        for (const it of sc.interactables) {
          if (it.hidden) continue
          const elev = r.getElevationAt(it.x, it.z)
          const proj = r.projectWorldToScreen(it.x + 0.5, elev + (it.type === 'hanging_chandelier' ? 2.2 : 0.9), it.z + 0.5)
          if (proj.visible) {
            const dcHint = (it.type === 'bear_trap' || it.type === 'tripwire' || it.type === 'arcane_mine') && it.state !== 'used'
              ? ` • Disarm DC ${it.trapDC ?? 12}`
              : it.state === 'locked' ? ' • Locked' : ''
            next.push({ id: it.id, label: `${it.name}${dcHint}`, kind: it.type, x: proj.x, y: proj.y, gx: it.x, gz: it.z })
          }
        }
        for (const obs of sc.obstacles) {
          if (obs.type !== 'explosive_barrel' && obs.type !== 'oil_barrel' && obs.type !== 'water_barrel') continue
          const elev = r.getElevationAt(obs.x, obs.z)
          const proj = r.projectWorldToScreen(obs.x + 0.5, elev + 0.95, obs.z + 0.5)
          if (proj.visible) {
            const label = obs.type === 'oil_barrel' ? '🛢️ Oil Barrel' : obs.type === 'water_barrel' ? '💧 Water Barrel' : '💥 Powder Barrel'
            next.push({ id: `obs_${obs.x}_${obs.z}`, label, kind: obs.type, x: proj.x, y: proj.y, gx: obs.x, gz: obs.z, isBarrel: true })
          }
        }
        for (const ex of sc.exits) {
          const elev = r.getElevationAt(ex.x, ex.z)
          const proj = r.projectWorldToScreen(ex.x + 0.5, elev + 1.1, ex.z + 0.5)
          if (proj.visible) {
            next.push({ id: ex.id, label: `🚪 ${ex.label}${ex.locked ? ' 🔒' : ''}`, kind: 'exit', x: proj.x, y: proj.y, gx: ex.x, gz: ex.z, isExit: true })
          }
        }
        setAltLabels(next)
      }
      rafId = requestAnimationFrame(refreshLabels)
    }
    rafId = requestAnimationFrame(refreshLabels)
    return () => cancelAnimationFrame(rafId)
  }, [isAltHeld, view, gameState?.scene?.id])

  // -------------------------------------------------------------
  // Click-To-Move & Hover Pathfinding
  // -------------------------------------------------------------
  const handleTileHover = (p: GridPoint | null) => {
    if (!rendererRef.current) return
    if (!p) {
      if (hoverPathCacheRef.current) hoverPathCacheRef.current.lastTileKey = ''
      rendererRef.current.hidePath()
      rendererRef.current.hideAoEPreview()
      rendererRef.current.hideBallisticArc()
      setTacticalHover(null)
      return
    }

    const curState = gameStateRef.current || gameState
    if (!curState || !curState.scene) {
      if (hoverPathCacheRef.current) hoverPathCacheRef.current.lastTileKey = ''
      rendererRef.current.hidePath()
      rendererRef.current.hideAoEPreview()
      rendererRef.current.hideBallisticArc()
      setTacticalHover(null)
      return
    }

    const curSelectedId = selectedEntityIdRef.current || selectedEntityId
    const actor = currentActor(curState, curSelectedId)
    if (!actor || actor.faction !== 'party' || actor.hp <= 0) {
      if (hoverPathCacheRef.current) hoverPathCacheRef.current.lastTileKey = ''
      rendererRef.current.hidePath()
      rendererRef.current.hideAoEPreview()
      rendererRef.current.hideBallisticArc()
      setTacticalHover(null)
      return
    }

    // If an ability or Throw is armed, show AoE blast ring + Ballistic LoS arc + BG3 Hit-% HUD!
    const currentTargeting = targetingAbilityIdRef.current !== undefined ? targetingAbilityIdRef.current : targetingAbilityId
    if (currentTargeting) {
      if (hoverPathCacheRef.current) hoverPathCacheRef.current.lastTileKey = ''
      rendererRef.current.hidePath()
      const ab = ABILITIES[currentTargeting]
      if (ab && isTileMovementAbility(ab)) {
        rendererRef.current.hideAoEPreview()
        setTacticalHover(null)
        const check = validateTileMovementDestination(actor, p, ab, curState.scene, Object.values(curState.entities))
        rendererRef.current.showBallisticArc(actor, p, check.ok ? 'clear' : 'blocked')
        return
      }
      const hoveredEnt = Object.values(curState.entities).find((e) => e.hp > 0 && e.x === p.x && e.z === p.z && e.id !== actor.id)
      const hoveredInt = curState.scene.interactables.find((i) => !i.hidden && i.x === p.x && i.z === p.z)
      const hoveredBarrel = curState.scene.obstacles.find((o) => o.x === p.x && o.z === p.z && (o.type === 'explosive_barrel' || o.type === 'oil_barrel' || o.type === 'water_barrel'))
      const throwSpec = currentTargeting === 'throw_item' ? getThrowableSpec(selectedThrowItem) : null

      const effectiveRadius = throwSpec ? throwSpec.radius : (ab?.radius ?? 0)
      if (ab && effectiveRadius > 0 && ab.target !== 'self') {
        const dist = Math.hypot(p.x - actor.x, p.z - actor.z)
        const maxRangeCells = (ab.range || 1) * 1.5
        const inRange = dist <= maxRangeCells
        const previewColor = !inRange
          ? 0x64748b
          : (throwSpec?.damageType === 'fire' || ab.damageType === 'fire')
            ? 0xff4500
            : ab.damageType === 'cold'
              ? 0x38bdf8
              : (throwSpec?.healDice || ab.kind === 'heal')
                ? 0x10b981
                : ab.damageType === 'radiant'
                  ? 0xfbbf24
                  : 0xa855f7
        rendererRef.current.showAoEPreview(p, effectiveRadius, previewColor)
      } else {
        rendererRef.current.hideAoEPreview()
      }

      if (ab && (hoveredEnt || hoveredInt || hoveredBarrel || currentTargeting === 'throw_item')) {
        const syntheticTarget: Entity = hoveredEnt || {
          ...actor,
          id: '__hover_target__',
          name: hoveredInt?.name || (hoveredBarrel ? hoveredBarrel.type.replace(/_/g, ' ') : `Tile (${p.x}, ${p.z})`),
          faction: throwSpec?.healDice ? 'party' : 'enemy',
          defense: 10,
          hp: 10,
          maxHp: 10,
          conditions: [],
          x: p.x,
          z: p.z,
        }
        const effectiveAbility: Ability = throwSpec
          ? {
              ...ab,
              name: `Throw ${selectedThrowItem}`,
              icon: throwSpec.icon,
              kind: throwSpec.healDice ? 'heal' : 'attack',
              dice: throwSpec.healDice || throwSpec.dice,
              damageType: throwSpec.damageType,
              radius: throwSpec.radius,
            }
          : ab
        const preview = computeTacticalHitPreview(actor, syntheticTarget, effectiveAbility, curState.scene, Object.values(curState.entities))
        const proj = rendererRef.current.projectWorldToScreen(p.x + 0.5, rendererRef.current.getElevationAt(p.x, p.z) + 1.4, p.z + 0.5)
        const status = preview.blocked || !preview.inRange
          ? 'blocked'
          : (throwSpec?.healDice || ab.kind === 'heal')
            ? 'heal'
            : preview.highGround
              ? 'high_ground'
              : 'clear'
        rendererRef.current.showBallisticArc(actor, p, status)
        if (hoveredEnt || hoveredInt || hoveredBarrel) {
          setTacticalHover({
            targetName: syntheticTarget.name,
            abilityName: effectiveAbility.name,
            abilityIcon: effectiveAbility.icon,
            preview,
            screenX: proj.visible ? proj.x : undefined,
            screenY: proj.visible ? proj.y : undefined,
            extraTag: hoveredBarrel ? '💥 Chain Detonation!' : hoveredInt?.type === 'hanging_chandelier' ? '🕯️ Drop Chandelier (3d6)' : undefined,
          })
        } else {
          setTacticalHover(null)
        }
      } else {
        rendererRef.current.hideBallisticArc()
        setTacticalHover(null)
      }
      return
    }
    rendererRef.current.hideAoEPreview()
    rendererRef.current.hideBallisticArc()
    setTacticalHover(null)

    if (curState.combat.active && !isEntityInActiveBlock(curState, actor.id)) {
      if (hoverPathCacheRef.current) hoverPathCacheRef.current.lastTileKey = ''
      rendererRef.current.hidePath()
      return
    }

    // Crucial: get real-time position of the actor in the 3D world (handles mid-movement and updated positions!)
    const currentActorPos = rendererRef.current.getCurrentGridPosition(actor.id) || { x: actor.x, z: actor.z }

    // Hovering the exact tile currently on: no path line needed
    if (currentActorPos.x === p.x && currentActorPos.z === p.z) {
      if (hoverPathCacheRef.current) hoverPathCacheRef.current.lastTileKey = ''
      rendererRef.current.hidePath()
      return
    }

    const budget = curState.combat.active
      ? (curState.combat.combatantResources?.[actor.id]?.movementLeft ?? curState.combat.movementLeft)
      : (actor.speed || 6)

    if (budget <= 0) {
      if (hoverPathCacheRef.current) hoverPathCacheRef.current.lastTileKey = ''
      rendererRef.current.hidePath()
      return
    }

    const entityList = Object.values(curState.entities)
    const entitiesSig = entityList.map((e) => `${e.id}@${e.x},${e.z},${e.hp > 0 ? 1 : 0}`).join('|')
    const floodKey = `${curState.scene.id}:${actor.id}:${currentActorPos.x},${currentActorPos.z}:${budget}:${curState.combat.active ? 1 : 0}:${entitiesSig}`
    const tileKey = `${p.x},${p.z}`

    let cache = hoverPathCacheRef.current
    if (!cache || cache.floodKey !== floodKey) {
      const grid = buildGrid(curState.scene, { entities: entityList, ignore: [actor.id] })
      const field = flood(grid, currentActorPos, budget)
      cache = { floodKey, grid, field, lastTileKey: '' }
      hoverPathCacheRef.current = cache
    } else if (cache.lastTileKey === tileKey && rendererRef.current.hasVisiblePath()) {
      return
    }

    cache.lastTileKey = tileKey
    const path = pathTo(cache.grid, cache.field, p)

    if (path && path.length > 0) {
      rendererRef.current.showPath([currentActorPos, ...path], actor.id)
    } else {
      rendererRef.current.hidePath()
    }
  }

  const applyPuzzleOutcomeUI = (nextState: GameState, pos: GridPoint, evalRes?: PuzzleEvaluationResult) => {
    if (!evalRes || (!evalRes.changed && evalRes.solvedIds.length === 0)) return
    const rewardLines: string[] = []
    applyPuzzleEvalRewards(nextState, evalRes, rewardLines)
    for (const line of rewardLines) {
      nextState.log.push(makeLog('system', line, sceneLogMeta(nextState)))
    }
    if (evalRes.solvedIds.length > 0) {
      soundFX.playPuzzleSolved()
      rendererRef.current?.spawnRevealBurst(pos.x + 0.5, 0.8, pos.z + 0.5)
      rendererRef.current?.spawnFloatingText(pos.x, pos.z, '✨ PUZZLE SOLVED!', '#fbbf24')
      setSaveToast('🔓 Chamber Mechanism Solved!')
      setTimeout(() => setSaveToast(null), 3500)
    }
    if (evalRes.unlockedExits.length > 0) {
      soundFX.playDoorOpen()
      rendererRef.current?.spawnFloatingText(pos.x, pos.z + 0.35, '🔓 EXIT UNSEALED!', '#10b981')
    }
    if (rewardLines.length > 0) {
      pushPendingWorldEvent(nextState, rewardLines.join(' '))
    }
  }

  const processTileStepTriggers = (nextState: GameState, mover: Entity, pt: GridPoint): boolean => {
    if (!nextState.scene) return false

    // Passive Perception check for concealed traps within 3 cells
    const perc = checkPassivePerception(nextState.scene, mover)
    if (perc.spotted.length > 0) {
      soundFX.playPerceptionChime()
      for (const spotted of perc.spotted) {
        const elev = rendererRef.current?.getElevationAt(spotted.x, spotted.z) ?? 0
        rendererRef.current?.spawnRevealBurst(spotted.x + 0.5, elev + 0.55, spotted.z + 0.5)
        rendererRef.current?.spawnFloatingText(spotted.x, spotted.z, '👁️ TRAP SPOTTED!', '#fbbf24')
      }
      for (const m of perc.messages) {
        pushCombatLog(nextState, m)
        pushPendingWorldEvent(nextState, m)
      }
      triggerCompanionBanter(nextState, 'trap_spotted')
    }

    const stepRes = resolveStepTriggers(nextState.scene, nextState.entities, mover, pt)
    if (stepRes.triggered) {
      for (const dmg of stepRes.damageTaken) {
        applyEffect(nextState, { type: 'damage', targetId: dmg.targetId, amount: dmg.amount, damageType: dmg.damageType })
        soundFX.playCriticalHit()
        rendererRef.current?.spawnFloatingText(pt.x, pt.z, `-${dmg.amount} SPIKES`, '#ef4444')
      }
      for (const msg of stepRes.messages) {
        pushCombatLog(nextState, msg, stepRes.rolls[0])
      }
      if (stepRes.messages.length > 0) {
        pushPendingWorldEvent(nextState, stepRes.messages.join(' '))
      }
      applyPuzzleOutcomeUI(nextState, pt, stepRes.evaluation)
      const post = nextState.entities[mover.id]
      if (post && post.hp <= 0) return true
    } else if (nextState.scene.interactables.some((i) => !i.hidden && i.type === 'pressure_plate')) {
      applyPuzzleOutcomeUI(nextState, pt, evaluatePuzzles(nextState.scene, nextState.entities))
    }
    return false
  }

  const runEnvironmentalAbility = (nextState: GameState, actor: Entity, ab: Ability, centerPos: GridPoint): boolean => {
    if (!nextState.scene) return false
    const envRes = resolveAbilityOnEnvironment(nextState.scene, nextState.entities, actor, ab, centerPos)
    if (!envRes.triggered) return false
    for (const s of envRes.spawnedSurfaces) {
      applyEffect(nextState, { type: 'spawn_surface', x: s.x, z: s.z, surface: s.surface, radius: s.radius })
      const burstKind = s.surface === 'fire' ? 'fire' : s.surface === 'ice' ? 'cold' : 'arcane'
      rendererRef.current?.spawnAoEBurst(s.x, s.z, Math.max(1, s.radius ?? 1), burstKind)
    }
    if (envRes.directDamage?.length) {
      for (const dd of envRes.directDamage) {
        applyEffect(nextState, { type: 'damage', targetId: dd.targetId, amount: dd.amount, damageType: dd.damageType })
        if (dd.condition) {
          applyEffect(nextState, { type: 'condition', targetId: dd.targetId, condition: dd.condition })
        }
        const ent = nextState.entities[dd.targetId]
        if (ent) {
          rendererRef.current?.spawnFloatingText(ent.x, ent.z, `-${dd.amount} ${dd.damageType}`, '#f59e0b')
        }
      }
      rendererRef.current?.addCameraTrauma(0.52)
      rendererRef.current?.triggerHitStop(0.052)
      rendererRef.current?.spawnShockwaveRing(centerPos.x, centerPos.z, 0xf59e0b, 2.3)
      rendererRef.current?.stampCombatDecal(centerPos.x, centerPos.z, 'crater', 1.45)
    }
    if (envRes.blastAreaDamage) {
      const b = envRes.blastAreaDamage
      soundFX.playExplosion()
      rendererRef.current?.spawnAoEBurst(b.x, b.z, b.radius, 'fire')
      rendererRef.current?.addCameraTrauma(0.68)
      rendererRef.current?.triggerHitStop(0.06)
      rendererRef.current?.spawnShockwaveRing(b.x, b.z, 0xf97316, Math.max(2.6, b.radius * 1.35))
      rendererRef.current?.stampCombatDecal(b.x, b.z, 'scorch', 1.8)
      rendererRef.current?.spawnFloatingText(b.x, b.z, `💥 -${b.amount} BLAST!`, '#f97316')
      for (const ent of Object.values(nextState.entities)) {
        if (ent.hp > 0 && chebyshev(ent, b) <= b.radius) {
          applyEffect(nextState, { type: 'damage', targetId: ent.id, amount: b.amount, damageType: b.damageType })
          rendererRef.current?.spawnFloatingText(ent.x, ent.z, `-${b.amount} ${b.damageType}`, '#ef4444')
        }
      }
    }
    if (envRes.lootGold && envRes.lootGold > 0) {
      applyEffect(nextState, { type: 'give_gold', amount: envRes.lootGold, reason: 'Destroyed crate/barrel' })
      soundFX.playCoin()
    }
    if (envRes.lootItems?.length) {
      for (const li of envRes.lootItems) applyEffect(nextState, { type: 'give_item', item: li })
    }
    for (const msg of envRes.messages) {
      pushCombatLog(nextState, msg)
    }
    if (envRes.messages.length > 0) {
      pushPendingWorldEvent(nextState, envRes.messages.join(' '))
    }
    applyPuzzleOutcomeUI(nextState, centerPos, envRes.evaluation)
    return true
  }

  const hasEnvironmentTargetAt = (scene: NonNullable<GameState['scene']>, p: GridPoint, radius = 0): boolean => {
    const inR = (x: number, z: number) => Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) <= radius
    if (scene.obstacles.some((o) => inR(o.x, o.z) && ['explosive_barrel', 'oil_barrel', 'water_barrel', 'crate', 'barrel', 'frozen_pillar', 'bramble_wall', 'lightning_conduit', 'spike_grate'].includes(o.type))) {
      return true
    }
    if (scene.interactables.some((it) => !it.hidden && inR(it.x, it.z) && ['brazier', 'cracked_wall', 'lever', 'chime_bell', 'crystal_beacon', 'mirror_prism', 'rune_pillar', 'keyhole_pedestal', 'drawbridge', 'push_block', 'hanging_chandelier', 'bear_trap', 'tripwire', 'arcane_mine'].includes(it.type))) {
      return true
    }
    if ((scene.surfaces || []).some((s) => inR(s.x, s.z) && ['water', 'ice', 'fire', 'poison', 'mud', 'oil', 'electrified_water', 'steam', 'blood'].includes(s.type))) {
      return true
    }
    return false
  }

  const tryCastTargetedAbilityOnEnvironment = (curState: GameState, actor: Entity, ab: Ability, p: GridPoint): boolean => {
    if (!curState.scene || actor.faction !== 'party' || actor.hp <= 0) return false
    if (ab.target === 'tile' || ab.target === 'self') return false
    if (ab.uses !== undefined) {
      const curUses = actor.abilityUses?.[ab.id] !== undefined ? actor.abilityUses[ab.id] : ab.uses
      if (curUses <= 0) return false
    }
    if (curState.combat.active) {
      if (!isEntityInActiveBlock(curState, actor.id)) return false
      const res = curState.combat.combatantResources?.[actor.id]
      if (res?.turnEnded) return false
      if (ab.cost === 'bonus' && res && !res.bonusAvailable) return false
      if (ab.cost === 'action' && res && !res.actionAvailable && !res.extraActionAvailable) return false
    }
    if (!isWithinAbilityRange(actor, p, ab)) {
      const dist = chebyshev(actor, p)
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Target (${p.x}, ${p.z}) is out of ${ab.name} range (${dist * 5} ft > ${(ab.range || 1) * 5} ft)!`)] } : cur)
      return true
    }
    setTargetingAbilityId(null)
    targetingAbilityIdRef.current = null
    rendererRef.current?.hideTargetingRange()
    rendererRef.current?.hideAoEPreview()

    playAbilityDeliveryAnimation(actor, ab, p, '__env_tile__', () => {
      const latest = gameStateRef.current || gameState
      if (!latest?.scene) return
      const nextState = clone(latest)
      const resolvedActor = nextState.entities[actor.id] || actor
      const triggered = runEnvironmentalAbility(nextState, resolvedActor, ab, p)
      if (!triggered) {
        pushCombatLog(nextState, `✨ **${actor.name}** channels **${ab.name}** toward (${p.x}, ${p.z}), scorched harmlessly against inert stone.`)
      }
      if (ab.uses && nextState.entities[actor.id]) {
        const na = nextState.entities[actor.id]
        if (!na.abilityUses) na.abilityUses = initialUses(na.abilities || [])
        const curUses = na.abilityUses[ab.id] !== undefined ? na.abilityUses[ab.id] : ab.uses
        na.abilityUses[ab.id] = Math.max(0, curUses - 1)
      }
      if (nextState.combat.active) {
        if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
        const res = nextState.combat.combatantResources[actor.id] || {
          actionAvailable: nextState.combat.actionAvailable,
          bonusAvailable: nextState.combat.bonusAvailable,
          reactionAvailable: nextState.combat.reactionAvailable ?? true,
          movementLeft: nextState.combat.movementLeft,
          turnEnded: false,
        }
        consumeCombatResource(res, ab.cost)
        nextState.combat.combatantResources[actor.id] = res
        nextState.combat.actionAvailable = res.actionAvailable
        nextState.combat.bonusAvailable = res.bonusAvailable
      }
      setGameState(nextState)
      gameStateRef.current = nextState
    })
    return true
  }

  const handleTileClick = (p: GridPoint) => {
    hoverPathCacheRef.current = null
    const curState = gameStateRef.current || gameState
    if (!curState || !curState.scene || isEnemyTurnRunningRef.current) return

    // If currently in targeting mode
    const currentTargeting = targetingAbilityIdRef.current !== undefined ? targetingAbilityIdRef.current : targetingAbilityId
    if (currentTargeting) {
      const curSelectedId = selectedEntityIdRef.current || selectedEntityId
      const actor = currentActor(curState, curSelectedId)
      const ab = ABILITIES[currentTargeting]

      if (ab && ab.id === 'throw_item' && actor && actor.faction === 'party' && actor.hp > 0) {
        if (!isWithinAbilityRange(actor, p, { range: ab.range || 6, target: 'tile' })) {
          const dist = chebyshev(actor, p)
          soundFX.playClick()
          setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Target (${p.x}, ${p.z}) is out of Throw range (${dist * 5} ft > ${(ab.range || 6) * 5} ft)!`)] } : cur)
          return
        }
        const itemNameToThrow = selectedThrowItem || 'Improvised Stone'
        setTargetingAbilityId(null)
        targetingAbilityIdRef.current = null
        rendererRef.current?.hideTargetingRange()
        rendererRef.current?.hideAoEPreview()
        rendererRef.current?.hideBallisticArc()
        setTacticalHover(null)

        const spec = getThrowableSpec(itemNameToThrow)
        soundFX.playJavelinThrow()
        const projKind: ProjectileKind = spec.damageType === 'fire' ? 'fire' : spec.healDice ? 'radiant' : 'dagger'
        rendererRef.current?.playRangedProjectile(actor.id, { x: actor.x, z: actor.z }, p, projKind, () => {
          const latest = gameStateRef.current || gameState
          if (!latest) return
          const nextState = clone(latest)
          const resolvedActor = nextState.entities[actor.id] || actor
          const throwRes = resolveThrowItem(resolvedActor, itemNameToThrow, p, nextState.scene || null, nextState.entities)
          if (throwRes.consumedItem) {
            const idxItem = nextState.inventory.findIndex((inv) => inv.name.toLowerCase() === itemNameToThrow.toLowerCase() && inv.quantity > 0)
            if (idxItem >= 0) {
              nextState.inventory[idxItem].quantity -= 1
              if (nextState.inventory[idxItem].quantity <= 0) nextState.inventory.splice(idxItem, 1)
            }
          }
          for (const fx of throwRes.effects) {
            applyEffect(nextState, fx)
            if (fx.type === 'damage') {
              const ent = nextState.entities[fx.targetId]
              if (ent) rendererRef.current?.spawnFloatingText(ent.x, ent.z, `-${fx.amount}`, '#ef4444')
            } else if (fx.type === 'heal') {
              const ent = nextState.entities[fx.targetId]
              if (ent) rendererRef.current?.spawnFloatingText(ent.x, ent.z, `+${fx.amount} HP`, '#34d399')
            }
          }
          const synthEnvAbility: Ability = {
            ...ab,
            name: `Thrown ${spec.name}`,
            kind: 'attack',
            range: 6,
            radius: Math.max(0, spec.radius),
            damageType: spec.damageType || (spec.surface === 'fire' ? 'fire' : 'bludgeoning'),
          }
          runEnvironmentalAbility(nextState, resolvedActor, synthEnvAbility, p)
          if (spec.healDice) soundFX.playPotionDrink()
          else if (spec.surface === 'water') soundFX.playWaterDrain()
          else if (spec.damageType === 'fire') soundFX.playExplosion()
          else soundFX.playImpactHit()
          rendererRef.current?.spawnAoEBurst(p.x, p.z, Math.max(1, spec.radius), spec.damageType === 'fire' ? 'fire' : spec.healDice ? 'heal' : 'physical')
          for (const line of throwRes.lines) pushCombatLog(nextState, line, throwRes.rolls[0])
          if (nextState.combat.active) {
            if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
            const res = nextState.combat.combatantResources[actor.id] || {
              actionAvailable: nextState.combat.actionAvailable,
              bonusAvailable: nextState.combat.bonusAvailable,
              reactionAvailable: nextState.combat.reactionAvailable ?? true,
              movementLeft: nextState.combat.movementLeft,
              turnEnded: false,
            }
            consumeCombatResource(res, ab.cost)
            nextState.combat.combatantResources[actor.id] = res
            nextState.combat.actionAvailable = res.actionAvailable
          }
          setGameState(nextState)
          gameStateRef.current = nextState
        })
        return
      }

      if (ab && ab.target === 'tile' && actor && actor.faction === 'party' && actor.hp > 0) {
        // 5e Limited uses check (e.g. Fey Step 1/Short Rest)
        if (ab.uses !== undefined) {
          const curUses = actor.abilityUses?.[ab.id] !== undefined ? actor.abilityUses[ab.id] : ab.uses
          if (curUses <= 0) {
            soundFX.playClick()
            const rechargeLabel = ab.recharge === 'short_rest' ? 'Short Rest (1h)' : 'Rest'
            setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has no uses of ${ab.name} left! Requires a ${rechargeLabel} to recharge.`)] } : cur)
            return
          }
        }

        // Combat economy checks
        if (curState.combat.active) {
          if (!isEntityInActiveBlock(curState, actor.id)) {
            soundFX.playClick()
            setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Wait for ${actor.name}'s turn in initiative to use ${ab.name}!`)] } : cur)
            return
          }
          const res = curState.combat.combatantResources?.[actor.id]
          if (res?.turnEnded) {
            soundFX.playClick()
            setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name}'s turn has ended!`)] } : cur)
            return
          }
          if (ab.cost === 'bonus' && res && !res.bonusAvailable) {
            soundFX.playClick()
            setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has already spent their Bonus Action this turn!`)] } : cur)
            return
          }
          if (ab.cost === 'action' && res && !res.actionAvailable && !res.extraActionAvailable) {
            soundFX.playClick()
            setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has already spent their Action this turn!`)] } : cur)
            return
          }
        }

        const destCheck = validateTileMovementDestination(actor, p, ab, curState.scene, Object.values(curState.entities))
        if (!destCheck.ok) {
          soundFX.playClick()
          if (destCheck.reason === 'occupied') {
            rendererRef.current?.spawnFloatingText(p.x, p.z, '🚫 OCCUPIED!', '#ef4444')
          }
          setGameState((cur) =>
            cur
              ? {
                  ...cur,
                  log: [...cur.log, makeLog('system', destCheck.message || `⚠️ Destination tile (${p.x}, ${p.z}) is invalid!`)],
                }
              : cur
          )
          return
        }

        // Disarm targeting
        setTargetingAbilityId(null)
        targetingAbilityIdRef.current = null
        rendererRef.current?.hideTargetingRange()
        rendererRef.current?.hidePath()

        // Movement / Jump / Teleport audio & animations
        const oldX = actor.x
        const oldZ = actor.z
        const oldElev = rendererRef.current?.getElevationAt(oldX, oldZ) ?? 0
        const isShadowStep = ab.id === 'shadow_step' || ab.id === 'shadow_teleport'
        if (ab.id === 'jump') {
          soundFX.playJump()
          rendererRef.current?.spawnFloatingText(oldX, oldZ, '🦘 Leap!', '#38bdf8')
          rendererRef.current?.animateJump(actor.id, p.x, p.z, () => {
            soundFX.playLand()
            rendererRef.current?.spawnFloatingText(p.x, p.z, '💥 Touchdown!', '#38bdf8')
          })
        } else if (isShadowStep) {
          soundFX.playVanish()
          rendererRef.current?.spawnVanishSmoke(oldX + 0.5, oldElev, oldZ + 0.5)
          rendererRef.current?.teleportEntity(actor.id, p.x, p.z)
          rendererRef.current?.playVanish(actor.id)
          rendererRef.current?.spawnFloatingText(p.x, p.z, '🌑 Shadow Step!', '#c084fc')
        } else {
          soundFX.playFrostSpell()
          rendererRef.current?.spawnBuffAura(oldX, oldZ, 0x06b6d4)
          rendererRef.current?.spawnFloatingText(oldX, oldZ, '💨 Dissolves into Mist', '#a855f7')
          rendererRef.current?.spawnFloatingText(p.x, p.z, '🌀 Fey Step!', '#06b6d4')
          rendererRef.current?.teleportEntity(actor.id, p.x, p.z)
          rendererRef.current?.spawnBuffAura(p.x, p.z, 0xa855f7)
        }

        // Apply state changes
        const nextState = clone(curState)
        const nextActor = nextState.entities[actor.id]
        if (nextActor) {
          nextActor.x = p.x
          nextActor.z = p.z
          if (ab.applies) {
            applyEffect(nextState, { type: 'condition', targetId: actor.id, condition: { ...ab.applies } })
          }
          if (ab.uses) {
            if (!nextActor.abilityUses) nextActor.abilityUses = initialUses(nextActor.abilities || [])
            const curUses = nextActor.abilityUses[ab.id] !== undefined ? nextActor.abilityUses[ab.id] : ab.uses
            nextActor.abilityUses[ab.id] = Math.max(0, curUses - 1)
          }
        }
        if (nextState.combat.active) {
          if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
          const res = nextState.combat.combatantResources[actor.id] || {
            actionAvailable: nextState.combat.actionAvailable,
            bonusAvailable: nextState.combat.bonusAvailable,
            reactionAvailable: nextState.combat.reactionAvailable ?? true,
            movementLeft: nextState.combat.movementLeft,
            turnEnded: false,
          }
          consumeCombatResource(res, ab.cost)
          if (ab.id === 'jump') res.movementLeft = Math.max(0, res.movementLeft - 2)
          nextState.combat.combatantResources[actor.id] = res
          nextState.combat.bonusAvailable = res.bonusAvailable
          nextState.combat.actionAvailable = res.actionAvailable
          nextState.combat.movementLeft = res.movementLeft
        }
        const logMsg = ab.id === 'jump'
          ? `🦘 **${actor.name}** leaps across the battlefield to (${p.x}, ${p.z})!`
          : isShadowStep
            ? `🌑 **${actor.name}** activates **${ab.name}**, phasing through the shadows to (${p.x}, ${p.z}) and vanishing into stealth (Hidden for 2 turns)!`
            : `🌀 **${actor.name}** activates **${ab.name}**, vanishing into shimmering silver mist and teleporting across the chamber to (${p.x}, ${p.z})!`
        pushCombatLog(nextState, logMsg)
        if (nextState.entities[actor.id]) {
          processTileStepTriggers(nextState, nextState.entities[actor.id], p)
        }
        setGameState(nextState)
        gameStateRef.current = nextState
        return
      }

      // Ground-Targeted AoE Spells & Abilities OR Reactive Environment / Puzzle Targets (Barrels, Braziers, Cracked Walls, Water, Levers)
      const isEnvOrAoE = Boolean(
        ab &&
        actor &&
        actor.faction === 'party' &&
        actor.hp > 0 &&
        ab.target !== 'self' &&
        ((ab.radius && ab.radius > 0) || (ab.kind !== 'heal' && ab.target !== 'ally' && curState.scene && hasEnvironmentTargetAt(curState.scene, p, ab.radius || 0)))
      )
      if (isEnvOrAoE && ab && actor) {
        if (!isWithinAbilityRange(actor, p, ab)) {
          const dist = chebyshev(actor, p)
          soundFX.playClick()
          setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Target tile (${p.x}, ${p.z}) is out of ${ab.name} range (${dist * 5} ft > ${(ab.range || 1) * 5} ft)!`)] } : cur)
          return
        }

        if (ab.radius && ab.radius > 0) {
          const syntheticTileTarget: Entity = {
            ...actor,
            id: '__ground_tile__',
            name: `Ground (${p.x}, ${p.z})`,
            faction: ab.kind === 'heal' || ab.kind === 'buff' ? 'party' : 'enemy',
            disposition: ab.kind === 'heal' || ab.kind === 'buff' ? 'friendly' : 'hostile',
            x: p.x,
            z: p.z,
          }

          setTargetingAbilityId(null)
          targetingAbilityIdRef.current = null
          rendererRef.current?.hideTargetingRange()
          rendererRef.current?.hideAoEPreview()
          executeAbility(actor, ab, syntheticTileTarget)
          return
        }

        if (tryCastTargetedAbilityOnEnvironment(curState, actor, ab, p)) {
          return
        }
      }

      // Default: Clicking empty ground cancels targeting mode without moving!
      setTargetingAbilityId(null)
      targetingAbilityIdRef.current = null
      rendererRef.current?.hideTargetingRange()
      rendererRef.current?.hideAoEPreview()
      soundFX.playClick()
      return
    }

    const curSelectedId = selectedEntityIdRef.current || selectedEntityId
    const actor = currentActor(curState, curSelectedId)
    if (!actor || actor.faction !== 'party' || actor.hp <= 0) return

    // Clicking an exit threshold during combat opens tactical retreat
    const clickedExit = curState.scene?.exits?.find(
      (ex) => Math.max(Math.abs(ex.x - p.x), Math.abs(ex.z - p.z)) <= 1
    )
    if (curState.combat.active && clickedExit) {
      const distToExit = Math.hypot(actor.x - clickedExit.x, actor.z - clickedExit.z)
      if (distToExit <= 3.0) {
        openFleeCombatModal()
        return
      }
    }

    // In combat, check initiative turn eligibility
    if (curState.combat.active) {
      if (!isEntityInActiveBlock(curState, actor.id)) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Wait for ${actor.name}'s turn in initiative to move!`)] } : cur)
        return
      }

      const res = curState.combat.combatantResources?.[actor.id]
      if (res?.turnEnded) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name}'s turn has ended!`)] } : cur)
        return
      }
    }

    // ============================================================
    // BALDUR'S GATE 3 REAL-TIME REDIRECTION:
    // If the unit is already moving, intercept and redirect from
    // the character's CURRENT real-time position instead of assuming
    // they reached the previous destination!
    // ============================================================
    const stopResult = rendererRef.current?.stopAndGetPosition(actor.id)
    const startPos: GridPoint = stopResult ? stopResult.position : { x: actor.x, z: actor.z }

    // Clicked the exact tile currently on: check non-combat exit travel / locked exit guard
    if (startPos.x === p.x && startPos.z === p.z) {
      if (!curState.combat.active && clickedExit && Math.max(Math.abs(clickedExit.x - p.x), Math.abs(clickedExit.z - p.z)) <= 1) {
        if (clickedExit.locked) {
          soundFX.playClick()
          rendererRef.current?.spawnFloatingText(clickedExit.x, clickedExit.z, '🔒 SEALED!', '#fbbf24')
          const next = clone(curState)
          next.log.push(makeLog('system', `🔒 **${clickedExit.label}** is sealed: ${clickedExit.lockReason || 'Solve the chamber mechanism to open this path.'}`, sceneLogMeta(next)))
          pushPendingWorldEvent(next, `Party tried to leave via locked exit "${clickedExit.label}" (${clickedExit.lockReason || 'sealed'}).`)
          setGameState(next)
          gameStateRef.current = next
        } else {
          handleSendFreeformAction(`Step through the exit: ${clickedExit.label} toward ${clickedExit.leadsTo}`, false, 'travel')
        }
      }
      return
    }

    // Calculate available movement budget in combat (refunding any planned steps not actually walked)
    let availableBudget = curState.combat.active
      ? (curState.combat.combatantResources?.[actor.id]?.movementLeft ?? curState.combat.movementLeft)
      : (actor.speed || 6)

    if (curState.combat.active && plannedCombatMovementRef.current?.entityId === actor.id && stopResult) {
      const unusedSteps = Math.max(0, plannedCombatMovementRef.current.plannedCost - stopResult.stepsTraversed)
      availableBudget += unusedSteps
      plannedCombatMovementRef.current = null
    }

    if (curState.combat.active && availableBudget <= 0) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has exhausted movement budget for this turn. Click End Turn to pass.`)] } : cur)
      return
    }

    const grid = buildGrid(curState.scene, { entities: Object.values(curState.entities), ignore: [actor.id] })
    const budget = curState.combat.active ? availableBudget : 100
    const field = flood(grid, startPos, budget)
    const path = pathTo(grid, field, p)

    if (path && path.length > 0) {
      soundFX.playClick()
      // Crucial: Clear hover preview line immediately so it never lingers behind the walking miniature!
      rendererRef.current?.hidePath()

      // ============================================================
      // BALDUR'S GATE 3 PERCEPTION: Did an enemy spot the party?
      // ============================================================
      if (!curState.combat.active) {
        const enemies = hostiles(curState)
        const isHidden = hasCondition(actor, 'hidden')
        const detectionRadius = isHidden ? 3.5 : 8.0

        let spottedStep = -1
        let spotterEnemy: Entity | null = null

        // Check each waypoint along the path
        for (let i = 0; i < path.length; i++) {
          const pt = path[i]
          for (const enemy of enemies) {
            if (enemy.hp <= 0) continue
            const dist = Math.hypot(enemy.x - pt.x, enemy.z - pt.z)
            if (dist <= detectionRadius) {
              if (lineOfSight(grid, { x: enemy.x, z: enemy.z }, { x: pt.x, z: pt.z })) {
                spottedStep = i
                spotterEnemy = enemy
                break
              }
            }
          }
          if (spotterEnemy) break
        }

        // If spotted along the path, walk ONLY up to the spot where line of sight opened and initiate combat!
        if (spotterEnemy) {
          const truncatedPath = path.slice(0, spottedStep + 1)
          const finalPoint = truncatedPath.length > 0 ? truncatedPath[truncatedPath.length - 1] : startPos
          const walkPath = [startPos, ...truncatedPath]

          rendererRef.current?.animatePath(actor.id, walkPath)
          rendererRef.current?.spawnFloatingText(spotterEnemy.x, spotterEnemy.z, '❗ ALERT!', '#ef4444')

          const nextState = clone(curState)
          nextState.entities[actor.id].x = finalPoint.x
          nextState.entities[actor.id].z = finalPoint.z

          // All grouped companions follow behind leader into tactical battle formation
          const followers = getGroupFollowers(nextState, actor.id)
          if (followers.length > 0 && curState.scene) {
            const compGrid = buildGrid(curState.scene, {
              entities: Object.values(nextState.entities),
              ignore: followers.map((f) => f.id),
            })
            const taken = new Set<number>()
            taken.add(idx(compGrid, finalPoint.x, finalPoint.z))

            for (const ent of Object.values(nextState.entities)) {
              if (ent.id !== actor.id && !followers.some((f) => f.id === ent.id) && ent.hp > 0) {
                taken.add(idx(compGrid, ent.x, ent.z))
              }
            }

            followers.forEach((comp, fIdx) => {
              const compStop = rendererRef.current?.stopAndGetPosition(comp.id)
              const compStart = compStop ? compStop.position : { x: comp.x, z: comp.z }

              let compTarget: GridPoint | null = null
              const trailStep = Math.max(0, spottedStep - 1 - fIdx)
              const trailPt = walkPath[trailStep]
              if (trailPt && isWalkable(compGrid, trailPt.x, trailPt.z) && !taken.has(idx(compGrid, trailPt.x, trailPt.z))) {
                compTarget = trailPt
              }
              if (!compTarget) {
                compTarget = nearestFree(compGrid, finalPoint.x, finalPoint.z, taken)
              }
              if (!compTarget) {
                compTarget = compStart
              }
              taken.add(idx(compGrid, compTarget.x, compTarget.z))

              const dist = Math.hypot(compStart.x - compTarget.x, compStart.z - compTarget.z)
              if (dist > 0.8) {
                const compField = flood(compGrid, compStart)
                let compPath = pathTo(compGrid, compField, compTarget)
                if (!compPath || compPath.length === 0) {
                  const adj = adjacentReachable(compGrid, compField, compTarget, 2)
                  if (adj.length > 0) compPath = pathTo(compGrid, compField, adj[0])
                }
                if (compPath && compPath.length > 0) {
                  rendererRef.current?.animatePath(comp.id, [compStart, ...compPath])
                  const compFinal = compPath[compPath.length - 1]
                  nextState.entities[comp.id].x = compFinal.x
                  nextState.entities[comp.id].z = compFinal.z
                }
              }
            })
          }

          setGameState(nextState)
          gameStateRef.current = nextState

          // Auto-engage Turn-Based Initiative using the fresh synchronized state!
          startCombat(undefined, undefined, { enemyName: spotterEnemy.name, heroName: actor.name }, nextState)
          return
        }

        // Normal exploration movement: Step along path checking pressure plates & spike grates
        const nextState = clone(curState)
        const walkedExplorePath: GridPoint[] = [startPos]
        let finalPoint = path[path.length - 1]
        for (const stepPt of path) {
          walkedExplorePath.push(stepPt)
          nextState.entities[actor.id].x = stepPt.x
          nextState.entities[actor.id].z = stepPt.z
          const interrupted = processTileStepTriggers(nextState, nextState.entities[actor.id], stepPt)
          if (interrupted) {
            finalPoint = stepPt
            break
          }
        }
        rendererRef.current?.animatePath(actor.id, walkedExplorePath)

        // All companions in the same group follow behind the active mover
        const followers = getGroupFollowers(nextState, actor.id)
        if (followers.length > 0 && curState.scene) {
          const compGrid = buildGrid(curState.scene, {
            entities: Object.values(nextState.entities),
            ignore: followers.map((f) => f.id),
          })
          const taken = new Set<number>()
          taken.add(idx(compGrid, finalPoint.x, finalPoint.z))

          for (const ent of Object.values(nextState.entities)) {
            if (ent.id !== actor.id && !followers.some((f) => f.id === ent.id) && ent.hp > 0) {
              taken.add(idx(compGrid, ent.x, ent.z))
            }
          }

          followers.forEach((comp, fIdx) => {
            const compStop = rendererRef.current?.stopAndGetPosition(comp.id)
            const compStart = compStop ? compStop.position : { x: comp.x, z: comp.z }

            let compTarget: GridPoint | null = null
            // 1. Try trailing steps backwards from leader's path
            const trailStep = walkedExplorePath.length - 2 - fIdx
            if (trailStep >= 0 && trailStep < walkedExplorePath.length) {
              const candidate = walkedExplorePath[trailStep]
              const cIdx = idx(compGrid, candidate.x, candidate.z)
              if (isWalkable(compGrid, candidate.x, candidate.z) && !taken.has(cIdx)) {
                compTarget = candidate
              }
            }

            // 2. If not free or path was short, find nearest walkable neighbor to finalPoint
            if (!compTarget) {
              compTarget = nearestFree(compGrid, finalPoint.x, finalPoint.z, taken)
            }

            if (!compTarget) {
              compTarget = compStart
            }
            taken.add(idx(compGrid, compTarget.x, compTarget.z))

            // Check distance from current companion position to compTarget
            const dist = Math.hypot(compStart.x - compTarget.x, compStart.z - compTarget.z)
            if (dist > 1.2) {
              // Uncapped Dijkstra flood in exploration mode allows companions to follow across any room size!
              const compField = flood(compGrid, compStart)
              let compPath = pathTo(compGrid, compField, compTarget)
              if (!compPath || compPath.length === 0) {
                const adj = adjacentReachable(compGrid, compField, compTarget, 2)
                if (adj.length > 0) compPath = pathTo(compGrid, compField, adj[0])
              }

              if (compPath && compPath.length > 0) {
                rendererRef.current?.animatePath(comp.id, [compStart, ...compPath])
                const compFinal = compPath[compPath.length - 1]
                nextState.entities[comp.id].x = compFinal.x
                nextState.entities[comp.id].z = compFinal.z
                processTileStepTriggers(nextState, nextState.entities[comp.id], compFinal)
              }
            }
          })
        }

        // Check surface hazards in exploration
        const surf = curState.scene?.surfaces?.find((s) => s.x === finalPoint.x && s.z === finalPoint.z)
        if (surf) {
          const outcome = resolveSurfaceEffect(nextState.entities[actor.id], surf.type)
          for (const fx of outcome.effects) {
            applyEffect(nextState, fx)
            if (fx.type === 'damage') {
              rendererRef.current?.spawnFloatingText(finalPoint.x, finalPoint.z, `-${fx.amount} HP`, '#ef4444')
              soundFX.playCriticalHit()
            } else if (fx.type === 'condition' && fx.condition.id === 'blessed') {
              rendererRef.current?.spawnFloatingText(finalPoint.x, finalPoint.z, '✨ BLESSED!', '#fbbf24')
            } else if (fx.type === 'condition') {
              rendererRef.current?.spawnFloatingText(finalPoint.x, finalPoint.z, `❗ ${fx.condition.name}`, '#f59e0b')
            }
          }
          for (const line of outcome.lines) {
            pushCombatLog(nextState, line, outcome.rolls[0])
          }
        }

        // Locked exit feedback when walking up to an active chamber exit in exploration
        const nearbyExit = nextState.scene?.exits?.find((ex) => Math.max(Math.abs(ex.x - finalPoint.x), Math.abs(ex.z - finalPoint.z)) <= 1)
        if (nearbyExit && nearbyExit.locked && Math.max(Math.abs(nearbyExit.x - p.x), Math.abs(nearbyExit.z - p.z)) <= 1) {
          soundFX.playClick()
          rendererRef.current?.spawnFloatingText(nearbyExit.x, nearbyExit.z, '🔒 SEALED!', '#fbbf24')
          const lockNotice = `🔒 **${nearbyExit.label}** is sealed: ${nearbyExit.lockReason || 'Solve the chamber mechanism to break the seal.'}`
          nextState.log.push(makeLog('system', lockNotice, sceneLogMeta(nextState)))
          pushPendingWorldEvent(nextState, `Party approached locked exit "${nearbyExit.label}" (${nearbyExit.lockReason || 'sealed'}).`)
        }

        setGameState(nextState)
        gameStateRef.current = nextState
        return
      }

      // In Combat: Move active combatant step-by-step and trigger Opportunity Attacks if leaving hostile melee reach
      const nextState = clone(curState)
      if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}

      let currentPt = { ...startPos }
      const walkedPoints: GridPoint[] = [{ ...startPos }]
      let stepsTaken = 0
      let movementInterrupted = false

      for (const nextPoint of path) {
        // Check if mover leaves melee reach of any hostile combatant
        if (canProvokeOpportunityAttack(nextState.entities[actor.id])) {
          const livingHostiles = Object.values(nextState.entities).filter(
            (e) => areEntitiesHostile(e, nextState.entities[actor.id]) && e.hp > 0
          )

          for (const foe of livingHostiles) {
            const foeRes = nextState.combat.combatantResources[foe.id]
            if (
              isLeavingMeleeReach(foe, currentPt, nextPoint) &&
              canReactorOpportunityAttack(foe, foeRes)
            ) {
              // Foe spends reaction!
              if (foeRes) foeRes.reactionAvailable = false
              else {
                nextState.combat.combatantResources[foe.id] = {
                  actionAvailable: true,
                  bonusAvailable: true,
                  reactionAvailable: false,
                  movementLeft: foe.speed || 5,
                  turnEnded: false,
                }
              }

              const oppRes = resolveOpportunityAttack(foe, nextState.entities[actor.id], {
                scene: nextState.scene || undefined,
              })

              for (const fx of oppRes.outcome.effects) {
                applyEffect(nextState, fx)
                if (fx.type === 'damage') {
                  rendererRef.current?.playHitFlinch(actor.id, { x: foe.x, z: foe.z })
                  rendererRef.current?.spawnFloatingText(currentPt.x, currentPt.z, `⚡ OPP ATK -${fx.amount}`, '#ef4444')
                  soundFX.playSwordSlash()
                }
              }
              if (oppRes.outcome.rolls.some((r) => r.kind === 'attack' && !r.success)) {
                rendererRef.current?.spawnFloatingText(currentPt.x, currentPt.z, '🛡️ OPP MISS!', '#94a3b8')
              }
              for (const line of oppRes.outcome.lines) {
                pushCombatLog(nextState, line, oppRes.outcome.rolls[0])
              }

              if (oppRes.moverFell) {
                movementInterrupted = true
                rendererRef.current?.spawnFloatingText(currentPt.x, currentPt.z, '💀 DOWNED!', '#ef4444')
                pushCombatLog(
                  nextState,
                  `🛑 **Movement Interrupted!** ${actor.name} collapses at (${currentPt.x}, ${currentPt.z}) and cannot complete their movement!`
                )
                break
              }
            }
          }
        }

        if (movementInterrupted) break

        currentPt = nextPoint
        walkedPoints.push(nextPoint)
        stepsTaken++
        nextState.entities[actor.id].x = currentPt.x
        nextState.entities[actor.id].z = currentPt.z
        if (processTileStepTriggers(nextState, nextState.entities[actor.id], currentPt)) {
          movementInterrupted = true
          break
        }
      }

      const finalPoint = currentPt
      const remainingBudget = movementInterrupted ? 0 : Math.max(0, availableBudget - stepsTaken)
      plannedCombatMovementRef.current = { entityId: actor.id, plannedCost: stepsTaken }

      rendererRef.current?.animatePath(actor.id, walkedPoints, () => {
        if (plannedCombatMovementRef.current?.entityId === actor.id) {
          plannedCombatMovementRef.current = null
        }
      })

      nextState.entities[actor.id].x = finalPoint.x
      nextState.entities[actor.id].z = finalPoint.z

      // Check surface hazards in combat (if not downed)
      if (!movementInterrupted) {
        const surfCombat = curState.scene?.surfaces?.find((s) => s.x === finalPoint.x && s.z === finalPoint.z)
        if (surfCombat) {
          const outcome = resolveSurfaceEffect(nextState.entities[actor.id], surfCombat.type)
          for (const fx of outcome.effects) {
            applyEffect(nextState, fx)
            if (fx.type === 'damage') {
              rendererRef.current?.spawnFloatingText(finalPoint.x, finalPoint.z, `-${fx.amount} HP`, '#ef4444')
              soundFX.playCriticalHit()
            } else if (fx.type === 'condition' && fx.condition.id === 'blessed') {
              rendererRef.current?.spawnFloatingText(finalPoint.x, finalPoint.z, '✨ BLESSED!', '#fbbf24')
            } else if (fx.type === 'condition') {
              rendererRef.current?.spawnFloatingText(finalPoint.x, finalPoint.z, `❗ ${fx.condition.name}`, '#f59e0b')
            }
          }
          for (const line of outcome.lines) {
            pushCombatLog(nextState, line, outcome.rolls[0])
          }
        }
      }

      const res = nextState.combat.combatantResources[actor.id] || {
        actionAvailable: true,
        bonusAvailable: true,
        reactionAvailable: true,
        movementLeft: availableBudget,
        turnEnded: false,
      }
      res.movementLeft = remainingBudget
      nextState.combat.combatantResources[actor.id] = res
      nextState.combat.movementLeft = remainingBudget

      if (nextState.combat.active) {
        rendererRef.current?.showMovementRange({ x: finalPoint.x, z: finalPoint.z }, remainingBudget, actor.id)
      } else {
        rendererRef.current?.hideMovementRange()
      }
      setGameState(nextState)
      gameStateRef.current = nextState
    }
  }

  const handleSelectEntity = (id: string) => {
    if (isEnemyTurnRunningRef.current) return
    const curState = gameStateRef.current || gameState
    if (!curState) return

    const ent = curState.entities[id]
    if (!ent) return

    // If currently armed with a targeted ability and clicking a target portrait, execute ability!
    const currentTargeting = targetingAbilityIdRef.current !== undefined ? targetingAbilityIdRef.current : targetingAbilityId
    const curSelectedId = selectedEntityIdRef.current || selectedEntityId
    if (currentTargeting && curSelectedId && curSelectedId !== id) {
      const actor = curState.entities[curSelectedId]
      const ab = ABILITIES[currentTargeting]
      if (actor && actor.hp > 0 && ab) {
        const isEligibleAlly = ent.faction === 'party' && (ent.hp <= 0 || ab.kind === 'heal' || ab.id === 'healing_draught')
        const isEligibleEnemy = (ent.faction === 'enemy' || ent.disposition === 'hostile' || ent.faction === 'npc') && ent.hp > 0 && (ab.target === 'enemy' || ab.target === 'any')

        if (isEligibleAlly && (ab.target === 'ally' || ab.kind === 'heal' || ab.id === 'healing_draught')) {
          if (!isWithinAbilityRange(actor, ent, ab) && curState.combat.active) {
            const dist = chebyshev(actor, ent)
            soundFX.playClick()
            setGameState((cur) => cur ? {
              ...cur,
              log: [...cur.log, makeLog('system', `⚠️ ${ent.name} is out of range (${dist * 5} ft > ${(ab.range || 1) * 5} ft). Move closer first!`)]
            } : cur)
            return
          }
          setTargetingAbilityId(null)
          targetingAbilityIdRef.current = null
          rendererRef.current?.hideTargetingRange()
          executeAbility(actor, ab, ent)
          return
        } else if (isEligibleEnemy && (ab.target === 'enemy' || ab.target === 'any')) {
          if (!isWithinAbilityRange(actor, ent, ab) && curState.combat.active) {
            const dist = chebyshev(actor, ent)
            soundFX.playClick()
            setGameState((cur) => cur ? {
              ...cur,
              log: [...cur.log, makeLog('system', `⚠️ ${ent.name} is out of range (${dist * 5} ft > ${(ab.range || 1) * 5} ft). Move closer first!`)]
            } : cur)
            return
          }
          const isMelee = (ab.range || 1) <= 1
          const terrainMod = checkAttackTerrain(actor, ent, curState.scene || undefined, isMelee)
          if (terrainMod.blocked) {
            soundFX.playClick()
            setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `🚫 Line of sight blocked! Cannot attack ${ent.name} through solid walls or obstacles.`)] } : cur)
            rendererRef.current?.spawnFloatingText(ent.x, ent.z, 'BLOCKED BY TERRAIN', '#ef4444')
            return
          }
          setTargetingAbilityId(null)
          targetingAbilityIdRef.current = null
          rendererRef.current?.hideTargetingRange()
          executeAbility(actor, ab, ent)
          return
        }
      }
    }

    // Clear any previous targeting mode when switching focus
    setTargetingAbilityId(null)
    targetingAbilityIdRef.current = null
    rendererRef.current?.hideTargetingRange()

    // Stop and settle previous actor if actively moving
    if (curSelectedId && curSelectedId !== id) {
      const prevStop = rendererRef.current?.stopAndGetPosition(curSelectedId)
      if (prevStop) {
        curState.entities[curSelectedId].x = prevStop.position.x
        curState.entities[curSelectedId].z = prevStop.position.z
      }
    }

    setSelectedEntityId(id)
    selectedEntityIdRef.current = id
    rendererRef.current?.focusUnit(ent.x, ent.z)

    if (curState.combat.active) {
      if (ent.faction === 'party') {
        const nextState = clone(curState)
        // If this hero is in the active block, synchronize combat action economy to this hero
        if (isEntityInActiveBlock(nextState, id)) {
          if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
          const res = nextState.combat.combatantResources[id] || {
            actionAvailable: true,
            bonusAvailable: true,
            movementLeft: ent.speed || 6,
            turnEnded: false,
          }
          nextState.combat.combatantResources[id] = res
          nextState.combat.actionAvailable = res.actionAvailable
          nextState.combat.bonusAvailable = res.bonusAvailable
          nextState.combat.movementLeft = res.movementLeft

          const heroIdx = nextState.combat.order.indexOf(id)
          if (heroIdx >= 0) {
            nextState.combat.turnIndex = heroIdx
          }
        }
        setGameState(nextState)
        gameStateRef.current = nextState

        const budget = nextState.combat.combatantResources?.[ent.id]?.movementLeft ?? ent.speed ?? 6
        rendererRef.current?.showMovementRange({ x: ent.x, z: ent.z }, budget, ent.id)
      } else {
        rendererRef.current?.hideMovementRange()
      }
    } else {
      // Free play keeps the combat movement aura hidden so only the compact selection effect renders
      rendererRef.current?.hideMovementRange()
    }
  }

  const handleEntityClick = (entityId: string) => {
    if (isEnemyTurnRunningRef.current) return
    soundFX.playClick()

    const curState = gameStateRef.current || gameState
    const curSelectedId = selectedEntityIdRef.current || selectedEntityId
    const currentTargeting = targetingAbilityIdRef.current !== undefined ? targetingAbilityIdRef.current : targetingAbilityId

    // If currently armed with a targeted ability (e.g. Javelin, Ember Bolt, Shortbow, etc.)
    if (currentTargeting && curState) {
      const actor = currentActor(curState, curSelectedId)
      const ab = ABILITIES[currentTargeting]
      const target = curState.entities[entityId]

      // Throwing onto an entity delegates directly to the tile throw handler at target coordinates
      if (ab && ab.id === 'throw_item' && actor && target) {
        handleTileClick({ x: target.x, z: target.z })
        return
      }

      // Tile-movement abilities (Jump, Shadow Step, Fey Step) must never target/attack an entity or fire projectiles
      if (ab && isTileMovementAbility(ab) && actor && target) {
        const verb = ab.id === 'jump' ? 'jump' : 'teleport'
        soundFX.playClick()
        rendererRef.current?.spawnFloatingText(target.x, target.z, '🚫 OCCUPIED!', '#ef4444')
        setGameState((cur) =>
          cur
            ? {
                ...cur,
                log: [
                  ...cur.log,
                  makeLog(
                    'system',
                    `⚠️ Cannot ${verb} onto ${target.name} — choose an unoccupied tile within ${(ab.range || 6) * 5} ft!`
                  ),
                ],
              }
            : cur
        )
        return
      }

      const isEligibleTarget =
        target &&
        (target.hp > 0 ||
          (target.faction === 'party' &&
            (ab.target === 'ally' ||
              ab.id === 'healing_draught' ||
              ab.kind === 'heal')))

      if (actor && ab && target && isEligibleTarget) {
        // Range & faction validation
        if (ab.target === 'enemy' && target.faction !== 'enemy') {
          if (target.faction === 'npc') {
            // PROVOKING / ATTACKING AN NPC (Baldur's Gate 3 Style)
            // Range check FIRST (Chebyshev matching 5 * range ft)
            if (!isWithinAbilityRange(actor, target, ab)) {
              const dist = chebyshev(actor, target)
              soundFX.playClick()
              setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Target is out of range (${dist * 5} ft > ${(ab.range || 1) * 5} ft). Move closer first!`)] } : cur)
              return
            }

            // Terrain & Line of Sight check
            const isMelee = (ab.range || 1) <= 1
            const terrainMod = checkAttackTerrain(actor, target, curState.scene || undefined, isMelee)
            if (terrainMod.blocked) {
              soundFX.playClick()
              setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `🚫 Line of sight blocked! Cannot attack ${target.name} through solid walls or obstacles.`)] } : cur)
              rendererRef.current?.spawnFloatingText(target.x, target.z, 'BLOCKED BY TERRAIN', '#ef4444')
              return
            }

            // The NPC immediately turns hostile, entering combat as an enemy!
            soundFX.playCombatAlert()
            const cur = gameStateRef.current || curState
            const nextState = clone(cur)
            const targetInNext = nextState.entities[target.id]
            if (targetInNext) {
              targetInNext.faction = 'enemy'
              targetInNext.disposition = 'hostile'
              targetInNext.isNpc = true
            }
            if (nextState.scene?.npcs) {
              const scNpc = nextState.scene.npcs.find((n) => n.id === target.id)
              if (scNpc) scNpc.disposition = 'hostile'
            }
            pushCombatLog(
              nextState,
              `⚔️ **Aggression!** ${actor.name} attacks **${target.name}**! ${target.name} turns hostile!`
            )
            rendererRef.current?.spawnFloatingText(target.x, target.z, '⚔️ HOSTILE!', '#ef4444')

            setTargetingAbilityId(null)
            targetingAbilityIdRef.current = null
            rendererRef.current?.hideTargetingRange()

            // If combat was ALREADY active, ensure this newly hostile enemy is in the turn order
            if (nextState.combat.active) {
              if (!nextState.combat.order.includes(target.id)) {
                nextState.combat.order.push(target.id)
                if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
                nextState.combat.combatantResources[target.id] = {
                  actionAvailable: true,
                  bonusAvailable: true,
                  movementLeft: targetInNext?.speed || 6,
                  turnEnded: false,
                }
              }
            }

            gameStateRef.current = nextState
            setGameState(nextState)

            // Now execute the ability on the now-hostile target!
            executeAbility(actor, ab, targetInNext || target)
            return
          }

          setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${ab.name} must target an enemy!`)] } : cur)
          return
        }
        if (ab.target === 'ally' && target.faction !== 'party') {
          setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${ab.name} must target an ally!`)] } : cur)
          return
        }

        if (!isWithinAbilityRange(actor, target, ab)) {
          const dist = chebyshev(actor, target)
          setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Target is out of range (${dist * 5} ft > ${(ab.range || 1) * 5} ft). Move closer first!`)] } : cur)
          return
        }

        // Terrain & Line of Sight check for attack rolls
        if (target.faction === 'enemy') {
          const isMelee = (ab.range || 1) <= 1
          const terrainMod = checkAttackTerrain(actor, target, curState.scene || undefined, isMelee)
          if (terrainMod.blocked) {
            soundFX.playClick()
            setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `🚫 Line of sight blocked! Cannot attack ${target.name} through solid walls or obstacles.`)] } : cur)
            rendererRef.current?.spawnFloatingText(target.x, target.z, 'BLOCKED BY TERRAIN', '#ef4444')
            return
          }
        }

        // Fire ability directly from range! Character does NOT move!
        setTargetingAbilityId(null)
        targetingAbilityIdRef.current = null
        rendererRef.current?.hideTargetingRange()
        executeAbility(actor, ab, target)
        return
      }
    }

    // Otherwise, select the entity
    handleSelectEntity(entityId)

    if (curState) {
      // In combat / initiative, selecting an entity is purely for tactical targeting or inspection.
      // Never re-list descriptions, taunts, or dialogue in the chat log during combat!
      if (curState.combat.active) {
        return
      }

      const ent = curState.entities[entityId]
      if (curState.scene?.isCamp && ent && ent.faction === 'party' && ent.id !== curState.leaderId) {
        soundFX.playClick()
        const leader = curState.entities[curState.leaderId] || Object.values(curState.entities)[0]
        const companionBanter = `👥 **Speaking with ${ent.name}**\n_${ent.bio || ent.description || 'A trusted traveling companion resting by the campfire.'}_\n\n*"Good to catch our breath by the hearth, ${leader?.name || 'friend'}. What's on your mind?"*\n\n***\n\n### Ask or discuss with ${ent.name}:\n* **[Dialogue]** *"What are your thoughts on our quest so far?"*\n* **[Dialogue]** *"Tell me about your background and how you learned your arts."*\n* **[Dialogue]** *"How are you holding up after our recent battles?"*\n* **[Dialogue]** *"Let's review our tactical coordination for the next chamber."*`
        setGameState((cur) => cur ? {
          ...cur,
          log: [
            ...cur.log,
            makeLog('dm', companionBanter, { speaker: 'Dungeon Master' }),
          ],
        } : cur)
        return
      }

      if (ent && (ent.faction === 'npc' || ent.isNpc === true || (!ent.template && ent.faction !== 'party'))) {
        // Slain NPC inspection
        if (ent.hp <= 0) {
          setGameState((cur) => cur ? {
            ...cur,
            log: [
              ...cur.log,
              makeLog('dm', `**${ent.name}** lies motionless upon the cobblestones, slain by the party. Their cold, lifeless gaze stares into nothingness.`),
            ],
          } : cur)
          return
        }

        // Outside combat: if hostile, deliver one initial warning
        if (ent.disposition === 'hostile') {
          const hostileTaunt = `*"You dare draw steel against me?! You will pay for this in blood!"*`
          setGameState((cur) => cur ? {
            ...cur,
            log: [
              ...cur.log,
              makeLog('dm', `**${ent.name}** (⚔️ Hostile)\n_${ent.description || 'A combatant glaring at you with lethal intent.'}_\n\n${hostileTaunt}`),
            ],
          } : cur)
          return
        }

        const dispIcon = ent.disposition === 'friendly' ? '🤝 Friendly' : '⚖️ Neutral'
        const greeting = ent.dialogue
          ? ent.dialogue
          : ent.role
            ? `*"Greetings, traveler. I am ${ent.name}, ${ent.role}. These lands have grown perilous of late."*`
            : ent.name.toLowerCase().includes('barkeep')
              ? `*"Welcome to my hearth, travelers! Can I pour you a cold flagon of ale, or are you looking for word on the road?"*`
              : ent.name.toLowerCase().includes('ranger')
                ? `*"Keep quiet and watch the tree line. These woods have eyes."*`
                : ent.name.toLowerCase().includes('merchant')
                  ? `*"Fine wares from across the realm! Take a look at my stock."*`
                  : `*"Greetings, traveler. The omens in this place have everyone on edge. What brings your party across this path?"*`

        const actor = currentActor(curState, selectedEntityIdRef.current || selectedEntityId) || curState.entities[curState.leaderId]

        setGameState((cur) => {
          if (!cur) return cur
          const roleHeader = ent.role ? ` — _${ent.role}_` : ''
          const nextInteractions = { ...(cur.npcInteractions || {}) }
          nextInteractions[ent.id] = (nextInteractions[ent.id] || 0) + 1
          nextInteractions[ent.name] = (nextInteractions[ent.name] || 0) + 1

          const newLogs = [
            ...cur.log,
            makeLog('player', `I approach and speak with ${ent.name}.`, { speaker: actor ? actor.name : 'The hero' }),
            makeLog('dm', `**${ent.name}**${roleHeader} (${dispIcon})\n_${ent.description || 'A resident watching you with curious eyes.'}_\n\n*"${greeting}"*`, { speaker: ent.name }),
          ]
          return {
            ...cur,
            npcInteractions: nextInteractions,
            log: newLogs,
          }
        })

        if (actor && !isLoadingDMRef.current) {
          const recCheck = canOfferRecruitment(curState, ent)
          let recruitmentNote = ''
          if (recCheck.eligible && recCheck.proactiveOffer) {
            if (recCheck.narrativeTrigger === 'threat_survival') {
              recruitmentNote = ` (Natural Recruitment Moment: ${ent.name} is warning the party of an upcoming threat and is terrified of being left behind alone in this dangerous place! Have them warn the party and offer or plead to band together for mutual survival, presenting an earned dialogue choice like "* **[Recruit Party Member]** 'You don't have to face this alone. Travel with us.'*". Important: Do NOT call recruit_npc right now; merely present the choice for the player.)`
            } else if (recCheck.narrativeTrigger === 'helped_out') {
              recruitmentNote = ` (Natural Recruitment Moment: The party has earned ${ent.name}'s deep gratitude and respect by helping them out (${recCheck.narrativeReason || 'defeating local threats'}). Inspired by the party's valor, they offer their companionship on the road, presenting an earned dialogue choice like "* **[Recruit Party Member]** 'Walk with us on the road.'*". Important: Do NOT call recruit_npc right now; merely present the choice for the player.)`
            } else if (recCheck.narrativeTrigger === 'high_rapport') {
              recruitmentNote = ` (Natural Recruitment Moment: Having had multiple deep conversations and formed genuine rapport and mutual trust, ${ent.name} feels open to joining fellowship: "* **[Recruit Party Member]** 'Join our company on the road.'*". Important: Do NOT call recruit_npc right now; merely present the choice for the player.)`
            }
          } else {
            recruitmentNote = ` (Note: Standard conversational meeting. Keep dialogue choices focused on their occupation, local lore, rumors, advice, or quest clues. Do NOT offer recruitment or ask to join the company yet unless the player explicitly brings it up.)`
          }
          const slainInScene = Object.values(curState.entities).filter((e) => e.faction !== 'party' && e.hp <= 0)
          const slainContext = slainInScene.length > 0
            ? ` (Note: ${slainInScene.map((s) => s.name).join(', ')} was recently slain in this area; they are dead, leaving tension or bloodshed in the vicinity.)`
            : ''
          sendDMRequest({
            kind: 'interact',
            actorId: actor.id,
            state: gameStateRef.current || gameState,
            message: `I approach and speak with ${ent.name}${ent.role ? ` (${ent.role})` : ''}.${slainContext}${recruitmentNote} They greet the party: "${greeting}". Please narrate their reaction and present in-character conversational dialogue choices (Persuasion, Intimidation, Insight, or questions) to continue speaking with them.`,
          })
        }
      }
    }
  }

  const handleInteractableClick = async (interactableId: string) => {
    const curState = gameStateRef.current || gameState
    if (!curState || isLoadingDMRef.current) return
    const it = curState.scene?.interactables.find((i) => i.id === interactableId)
    if (!it) return

    const curSelectedId = selectedEntityIdRef.current || selectedEntityId
    const actor = currentActor(curState, curSelectedId) || curState.entities[curState.leaderId]
    if (!actor) return

    // If player has an offensive/utility ability armed and clicks a 3D interactable (brazier, cracked wall, lever, bell), strike/cast at it!
    const currentTargeting = targetingAbilityIdRef.current !== undefined ? targetingAbilityIdRef.current : targetingAbilityId
    if (currentTargeting && !curState.scene?.isCamp) {
      const ab = ABILITIES[currentTargeting]
      if (ab && isTileMovementAbility(ab)) {
        handleTileClick({ x: it.x, z: it.z })
        return
      }
      if (ab && ab.target !== 'self' && ab.kind !== 'heal' && ab.target !== 'ally') {
        if (tryCastTargetedAbilityOnEnvironment(curState, actor, ab, { x: it.x, z: it.z })) {
          return
        }
      }
    }

    // Special camp interactable handling (BG3 Camp Mechanic)
    if (curState.scene?.isCamp) {
      if (it.id === 'camp_stash') {
        soundFX.playChestOpen()
        setInspectingEntity(actor)
        setGameState((cur) => cur ? {
          ...cur,
          log: [
            ...cur.log,
            makeLog(
              'dm',
              `🎒 **Camp Stash (Traveler's Chest)**\n\nYou unlatch the heavy ironbound traveler's trunk. Inside rests your party's stored equipment, weapons, and relics. Equip and manage your gear freely!\n\n***\n\n### Stash Actions:\n* **[Freeform Action]** *Manage party weapons and armor.*\n* **[Rest]** *Take a Long Rest at the campfire.*`,
              { speaker: 'Dungeon Master' }
            ),
          ],
        } : cur)
        return
      }

      if (it.id === 'camp_campfire') {
        soundFX.playClick()
        const hearthTitle = it.name || 'Roaring Campfire'
        const hearthDetails = it.description || 'Warm embers crackle with welcoming warmth.'
        setGameState((cur) => cur ? {
          ...cur,
          log: [
            ...cur.log,
            makeLog(
              'dm',
              `🔥 **${hearthTitle}**\n\n${hearthDetails}\n\n***\n\n### Camp Actions:\n* **[Rest]** *Take a full 8-hour Long Rest to restore all health and spell slots.*\n* **[Travel]** *Leave Camp and return to your adventure.*`,
              { speaker: 'Dungeon Master' }
            ),
          ],
        } : cur)
        return
      }

      if (it.id === 'camp_exit') {
        handleLeaveCamp()
        return
      }
    }

    // BG3 Quick Interact Popover for chests, corpses, spotted traps, ballistas, or lore signs/altars
    const quickPopoverTypes = new Set(['chest', 'corpse', 'bear_trap', 'tripwire', 'arcane_mine', 'siege_ballista', 'sign', 'bookstand'])
    if (
      !curState.scene?.isCamp &&
      quickPopoverTypes.has(it.type) &&
      !(it.type === 'chest' && it.puzzleId && it.state === 'locked') &&
      rendererRef.current
    ) {
      soundFX.playClick()
      const elev = rendererRef.current.getElevationAt(it.x, it.z)
      const proj = rendererRef.current.projectWorldToScreen(it.x + 0.5, elev + 0.85, it.z + 0.5)
      setQuickInteract({
        interactableId: it.id,
        screenX: proj.visible ? proj.x : window.innerWidth / 2,
        screenY: proj.visible ? proj.y : window.innerHeight / 2,
      })
      return
    }

    // Before burning a combat action or firing a DM request on deterministic puzzle nodes, check proximity in combat
    const isPuzzleFixture = Boolean(
      it.puzzleId ||
      ['pressure_plate', 'push_block', 'rune_pillar', 'crystal_beacon', 'mirror_prism', 'cracked_wall', 'drawbridge', 'chime_bell', 'sluice_valve', 'keyhole_pedestal'].includes(it.type)
    )
    if (curState.combat.active && isPuzzleFixture && chebyshev(actor, it) > 2) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Move closer to **${it.name}** (within 10 ft) before interacting!`)] } : cur)
      return
    }

    // In Combat: Interacting with objects or exits costs 1 Action point
    if (curState.combat.active) {
      if (!isEntityInActiveBlock(curState, actor.id)) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ It is not ${actor.name}'s turn to interact in initiative!`)] } : cur)
        return
      }

      const res = curState.combat.combatantResources?.[actor.id]
      if (res?.turnEnded) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has already ended their turn!`)] } : cur)
        return
      }

      const actionAvail = res ? res.actionAvailable : curState.combat.actionAvailable
      if (!actionAvail) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has already spent their Action this turn! Interacting costs 1 Action point in initiative.`)] } : cur)
        return
      }

      const next = clone(curState)
      if (!next.combat.combatantResources) next.combat.combatantResources = {}
      const updatedRes = next.combat.combatantResources[actor.id] || {
        actionAvailable: true,
        bonusAvailable: true,
        movementLeft: next.combat.movementLeft,
        turnEnded: false,
      }
      updatedRes.actionAvailable = false
      next.combat.combatantResources[actor.id] = updatedRes
      next.combat.actionAvailable = false
      setGameState(next)
      gameStateRef.current = next
    }

    // Sealed puzzle reward chests cannot be opened until their mechanism is solved
    if (it.type === 'chest' && it.state === 'locked' && it.puzzleId) {
      soundFX.playClick()
      const next = clone(gameStateRef.current || curState)
      rendererRef.current?.spawnFloatingText(it.x, it.z, '🔒 SEALED COFFER', '#fbbf24')
      const lockedNotice = `🔒 **${it.name}** is sealed tight by ancient runes. Solve the chamber mechanism to unseal it!`
      next.log.push(makeLog('system', lockedNotice, sceneLogMeta(next)))
      pushPendingWorldEvent(next, `Party examined locked chest "${it.name}" before solving puzzle ${it.puzzleId}.`)
      setGameState(next)
      gameStateRef.current = next
      return
    }

    // Deterministic Zelda/BG3/D&D puzzle fixtures & clue discovery
    const workingState = clone(gameStateRef.current || curState)
    if (workingState.scene && !workingState.scene.isCamp) {
      const workingActor = workingState.entities[actor.id] || actor
      if (!workingState.combat.active && isPuzzleFixture && chebyshev(workingActor, it) > 1) {
        const g = buildGrid(workingState.scene, { entities: Object.values(workingState.entities), ignore: [actor.id] })
        const field = flood(g, { x: workingActor.x, z: workingActor.z }, 100)
        const adj = adjacentReachable(g, field, { x: it.x, z: it.z }, 1)
        const approach = adj.find((pt) => !Object.values(workingState.entities).some((e) => e.id !== actor.id && e.hp > 0 && e.x === pt.x && e.z === pt.z)) || adj[0]
        if (approach) {
          const approachPath = pathTo(g, field, approach)
          if (approachPath && approachPath.length > 0) {
            rendererRef.current?.animatePath(actor.id, [{ x: workingActor.x, z: workingActor.z }, ...approachPath])
            workingActor.x = approach.x
            workingActor.z = approach.z
            processTileStepTriggers(workingState, workingActor, approach)
          }
        }
      }

      const nodeRes = interactPuzzleNode(workingState.scene, workingState.entities, workingActor, it.id, workingState.inventory)
      if (nodeRes.handled) {
        if (nodeRes.consumedItemName) {
          const itemIdx = workingState.inventory.findIndex((inv) => inv.name === nodeRes.consumedItemName && inv.quantity > 0)
          if (itemIdx >= 0) {
            workingState.inventory[itemIdx].quantity -= 1
            if (workingState.inventory[itemIdx].quantity <= 0) workingState.inventory.splice(itemIdx, 1)
          }
        }
        if (it.type === 'push_block' && nodeRes.changed) soundFX.playStoneGrind()
        else if (it.type === 'pressure_plate') soundFX.playPressurePlate()
        else if (it.type === 'chime_bell') soundFX.playChimeBell(Number(it.value) || 0)
        else if (it.type === 'mirror_prism' || it.type === 'crystal_beacon' || it.type === 'rune_pillar') soundFX.playStoneGrind()
        else if (it.type === 'sluice_valve') soundFX.playWaterDrain()
        else if (it.type === 'lever') soundFX.playLeverClank()
        else if (it.type === 'door') soundFX.playDoorOpen()
        else if (it.type === 'keyhole_pedestal' && nodeRes.changed) soundFX.playLockpick()
        else soundFX.playClick()

        if (nodeRes.message) {
          workingState.log.push(makeLog('system', `⚙️ **${it.name}**: ${nodeRes.message}`, sceneLogMeta(workingState)))
          pushPendingWorldEvent(workingState, `${workingActor.name} interacted with ${it.name} (${it.type}): ${nodeRes.message}`)
        }
        for (const clue of nodeRes.discoveredClues) {
          soundFX.playReveal()
          rendererRef.current?.spawnRevealBurst(it.x + 0.5, 0.7, it.z + 0.5)
          workingState.log.push(makeLog('system', `📜 **Clue Discovered**: *"${clue.text}"*`, sceneLogMeta(workingState)))
          pushPendingWorldEvent(workingState, `Clue uncovered at ${it.name}: "${clue.text}"`)
        }
        applyPuzzleOutcomeUI(workingState, { x: it.x, z: it.z }, nodeRes.evaluation)
        setGameState(workingState)
        gameStateRef.current = workingState
        return
      }
      if (nodeRes.discoveredClues.length > 0) {
        for (const clue of nodeRes.discoveredClues) {
          workingState.log.push(makeLog('system', `📜 **Clue Discovered**: *"${clue.text}"*`, sceneLogMeta(workingState)))
          pushPendingWorldEvent(workingState, `Clue uncovered at ${it.name}: "${clue.text}"`)
        }
        setGameState(workingState)
        gameStateRef.current = workingState
      }
    }

    if (it.type === 'chest') soundFX.playChestOpen()
    else soundFX.playClick()

    await sendDMRequest({
      kind: 'interact',
      message: it.name,
      actorId: actor.id,
      state: gameStateRef.current || gameState,
    })
  }

  // -------------------------------------------------------------
  // Combat & Initiative Management (BG3 Rulebook Parity)
  // -------------------------------------------------------------
  const startCombat = (
    firstAttackerId?: string,
    actionCostSpent?: 'action' | 'bonus' | 'reaction',
    spotterInfo?: { enemyName: string; heroName: string },
    incomingState?: GameState,
    options?: { allowProvocationFallback?: boolean }
  ) => {
    clearPostCombatNarrationTimer()
    const baseState = incomingState || gameStateRef.current || gameState
    if (!baseState) return
    const state = clone(baseState)

    const partyMembers = party(state).filter((p) => p.hp > 0)
    let enemies = hostiles(state).filter((e) => e.hp > 0)

    // Only convert a specifically provoked NPC when explicitly permitted; never blindly hijack bystanders!
    if (enemies.length === 0 && options?.allowProvocationFallback) {
      const lastPlayerMsg = [...state.log].reverse().find((l) => l.kind === 'player')?.text || ''
      const lastDmMsg = [...state.log].reverse().find((l) => l.kind === 'dm')?.text || ''
      const provokedNpc = detectProvokedExistingNpc(
        { kind: 'action', message: lastPlayerMsg, actorId: state.leaderId, state },
        lastDmMsg
      )
      if (provokedNpc && state.entities[provokedNpc.id]) {
        const targetNpc = state.entities[provokedNpc.id]
        targetNpc.faction = 'enemy'
        targetNpc.disposition = 'hostile'
        targetNpc.isNpc = true
        if (state.scene?.npcs) {
          const scNpc = state.scene.npcs.find((n) => n.id === targetNpc.id)
          if (scNpc) scNpc.disposition = 'hostile'
        }
        pushCombatLog(state, `⚔️ **Aggression!** ${targetNpc.name} turns hostile and joins the battle!`)
        rendererRef.current?.spawnFloatingText(targetNpc.x, targetNpc.z, '⚔️ HOSTILE!', '#ef4444')
        enemies = [targetNpc]
      }
    }

    if (enemies.length === 0) {
      state.combat.active = false
      state.log.push(makeLog('system', `🕊️ No hostile enemies are currently present to engage in combat.`, sceneLogMeta(state)))
      gameStateRef.current = state
      setGameState(state)
      return
    }

    const combatants = [...partyMembers, ...enemies]
    if (combatants.length === 0) return

    soundFX.playCombatAlert()
    if (!userToggledCombatLogRef.current) {
      setShowCombatLog(true)
    }

    // Roll initiative (d20 + Agility modifier + Alert + Dread Ambusher + Jack of All Trades)
    const rolls: { id: string; roll: number; name: string }[] = []
    const hasVisibleHostiles = enemies.length > 0
    for (const m of combatants) {
      const init = rollCheck(m, 'agility', 10, 'Initiative')
      const bonus = (m.id === firstAttackerId ? 999 : 0) + initiativeBonus(m)
      rolls.push({ id: m.id, roll: (init.dice[0] ?? 10) + bonus, name: m.name })
    }

    rolls.sort((a, b) => b.roll - a.roll)
    const order = rolls.map((r) => r.id)

    // Build per-combatant resources so each character maintains their own action & movement economy (BG3 style)
    const combatantResources: Record<string, CombatantResource> = {}
    for (const c of combatants) {
      const isAttacker = c.id === firstAttackerId
      combatantResources[c.id] = {
        actionAvailable: isAttacker && actionCostSpent === 'action' ? false : true,
        extraActionAvailable: hasCondition(c, 'hasted'),
        bonusAvailable: isAttacker && actionCostSpent === 'bonus' ? false : !hasCondition(c, 'slowed'),
        reactionAvailable: isAttacker && actionCostSpent === 'reaction' ? false : !hasCondition(c, 'slowed'),
        movementLeft: effectiveSpeed(c, 1, hasVisibleHostiles),
        turnEnded: false,
      }
    }

    state.combat = {
      active: true,
      round: 1,
      order,
      turnIndex: 0,
      actionAvailable: combatantResources[order[0]]?.actionAvailable ?? true,
      bonusAvailable: combatantResources[order[0]]?.bonusAvailable ?? true,
      reactionAvailable: combatantResources[order[0]]?.reactionAvailable ?? true,
      movementLeft: combatantResources[order[0]]?.movementLeft ?? 6,
      combatantResources,
    }
    lockSceneLogChoices(state, state.scene?.id)

    const encRating = calculateEncounterRating(partyMembers, enemies)
    const alertText = spotterInfo
      ? `⚔️ **Hostile Spotted You!** ${spotterInfo.enemyName} caught sight of ${spotterInfo.heroName}! Threat: **${encRating.difficultyLabel.toUpperCase()}** (${encRating.encounterCr}, +${encRating.rawXp} XP Reward). Turn Order: ${order.map((id) => state.entities[id]?.name).join(' ➔ ')}`
      : `⚔️ **Initiative Rolled!** Threat: **${encRating.difficultyLabel.toUpperCase()}** (${encRating.encounterCr}, +${encRating.rawXp} XP Reward). Turn Order: ${order.map((id) => state.entities[id]?.name).join(' ➔ ')}`

    pushCombatLog(state, alertText)

    setCombatAlertMessage(
      `⚔️ ${encRating.difficultyLabel.toUpperCase()} ENCOUNTER • ${encRating.encounterCr} (+${encRating.rawXp} XP)`
    )
    setTimeout(() => setCombatAlertMessage(null), 3500)

    gameStateRef.current = state
    activateTurn(0, 1, state)
  }

  const toggleTurnBasedMode = () => {
    if (!gameState) return
    if (gameState.combat.active) {
      const enemies = hostiles(gameState)
      if (enemies.length > 0) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚔️ Cannot leave Turn-Based Mode while enemies are hostile!`)] } : cur)
        return
      }
      soundFX.playClick()
      setGameState((cur) => {
        if (!cur) return cur
        const n = clone(cur)
        n.combat = { ...n.combat, active: false }
        n.log.push(makeLog('system', `🕊️ Exited Turn-Based Mode. Returning to Free Exploration.`))
        gameStateRef.current = n
        return n
      })
      schedulePostCombatNarration('combat_ended', 450)
    } else {
      startCombat()
    }
  }

  const activateTurn = (targetIdx: number, targetRound: number, state: GameState) => {
    // 1. Check if all enemies defeated
    const aliveEnemies = Object.values(state.entities).filter((e) => e.faction === 'enemy' && e.hp > 0)
    if (aliveEnemies.length === 0) {
      state.combat.active = false
      pushCombatLog(state, `🏆 **Victory!** All hostile creatures have been defeated.`)
      soundFX.playCriticalHit()
      rendererRef.current?.hideMovementRange()
      rendererRef.current?.hideTargetingRange()
      gameStateRef.current = state
      setGameState(state)
      schedulePostCombatNarration('victory', 850)
      return
    }

    // 2. Check if all party members dead (if any ally has hp > 0 or is rolling death saves without being dead, game continues!)
    const activeParty = party(state).filter((p) => p.hp > 0 || (p.deathSaves && !p.deathSaves.dead))
    if (activeParty.length === 0) {
      state.combat.active = false
      pushCombatLog(state, `💀 **Defeat!** The entire party has fallen in battle.`)
      rendererRef.current?.hideMovementRange()
      rendererRef.current?.hideTargetingRange()
      setGameState(state)
      return
    }

    // 3. Find next living combatant or downed party member in initiative order
    let curIdx = targetIdx % state.combat.order.length
    let curRound = targetRound
    let livingActor: Entity | null = null

    for (let attempts = 0; attempts < state.combat.order.length; attempts++) {
      const candidateId = state.combat.order[curIdx]
      const candidate = state.entities[candidateId]
      if (candidate && (candidate.hp > 0 || (candidate.faction === 'party' && !candidate.deathSaves?.dead))) {
        livingActor = candidate
        break
      }
      curIdx = (curIdx + 1) % state.combat.order.length
      if (curIdx === 0) {
        curRound += 1
        for (const [cid, res] of Object.entries(state.combat.combatantResources || {})) {
          const cent = state.entities[cid]
          res.reactionAvailable = cent ? !hasCondition(cent, 'slowed') : true
        }
      }
    }

    if (!livingActor) {
      setGameState(state)
      return
    }

    // Downed Party Member Turn: 5e Death Saving Throw
    if (livingActor.faction === 'party' && livingActor.hp <= 0) {
      state.combat.round = curRound
      state.combat.turnIndex = curIdx
      setSelectedEntityId(livingActor.id)
      rendererRef.current?.focusUnit(livingActor.x, livingActor.z)

      const ds = livingActor.deathSaves || { successes: 0, failures: 0, stabilized: false, dead: false }
      if (ds.stabilized) {
        pushCombatLog(state, `💤 **${livingActor.name}** is stabilized and unconscious (skipping turn).`)
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, '💤 STABILIZED', '#38bdf8')
        setGameState({ ...state })
        gameStateRef.current = state
        setTimeout(() => advanceTurn(), 1200)
        return
      }

      const saveRes = rollDeathSave(livingActor)
      livingActor.deathSaves = saveRes.newDeathSaves
      pushCombatLog(state, saveRes.summary, saveRes.roll)

      if (saveRes.revived) {
        livingActor.hp = 1
        livingActor.conditions = livingActor.conditions.filter((c) => c.id !== 'prone')
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, '🌟 NAT 20! REVIVED! (1 HP)', '#fbbf24')
        soundFX.playCriticalHit()
      } else if (saveRes.dead) {
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, '💀 PERISHED', '#ef4444')
        soundFX.playImpactHit()
      } else if (saveRes.stabilized) {
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, '💤 STABILIZED!', '#38bdf8')
        soundFX.playHeal()
      } else if (saveRes.roll.success) {
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, `🛡️ DEATH SAVE SUCCESS (${saveRes.newDeathSaves.successes}/3)`, '#10b981')
        soundFX.playDiceRoll()
      } else {
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, `💀 DEATH SAVE FAILURE (${saveRes.newDeathSaves.failures}/3)`, '#ef4444')
        soundFX.playDiceRoll()
      }

      setGameState({ ...state })
      gameStateRef.current = state

      if (!saveRes.revived) {
        setTimeout(() => advanceTurn(), 1600)
        return
      }
    }

    state.combat.round = curRound
    state.combat.turnIndex = curIdx

    if (!state.combat.combatantResources) {
      state.combat.combatantResources = {}
    }

    const hasVisibleHostiles = aliveEnemies.length > 0

    // Is it a Party Turn or Enemy Turn?
    if (livingActor.faction === 'party') {
      // In BG3: If consecutive party members are up with no enemies in-between, they share this turn!
      const block = getActiveSharedBlock(state)
      for (const id of block) {
        const p = state.entities[id]
        if (p && p.hp > 0) {
          state.combat.combatantResources[id] = {
            actionAvailable: true,
            extraActionAvailable: hasCondition(p, 'hasted'),
            bonusAvailable: !hasCondition(p, 'slowed'),
            reactionAvailable: !hasCondition(p, 'slowed'),
            movementLeft: effectiveSpeed(p, curRound, hasVisibleHostiles),
            turnEnded: false,
          }
        }
      }

      // If user had a selected party member that is in the active block, keep them; otherwise select livingActor
      const selectedId = (selectedEntityId && block.includes(selectedEntityId)) ? selectedEntityId : livingActor.id
      setSelectedEntityId(selectedId)
      setTargetingAbilityId(null)
      rendererRef.current?.hideTargetingRange()

      const focusedEntity = state.entities[selectedId] || livingActor
      rendererRef.current?.focusUnit(focusedEntity.x, focusedEntity.z)

      // Status condition ticks (Burning, Sanctified regeneration, Surprised, Stunned) BEFORE decrementing turns
      for (const id of block) {
        const ent = state.entities[id]
        if (!ent || ent.hp <= 0) continue

        if (hasCondition(ent, 'burning')) {
          const burnDmg = Math.floor(Math.random() * 4) + 1
          applyEffect(state, { type: 'damage', targetId: ent.id, amount: burnDmg })
          pushCombatLog(state, `🔥 ${ent.name} takes ${burnDmg} fire damage from Burning.`)
          rendererRef.current?.spawnFloatingText(ent.x, ent.z, `-${burnDmg} Fire`, '#f97316')
          soundFX.playFireSpell()
        }

        if (ent.hp > 0 && hasCondition(ent, 'sanctified') && ent.hp < ent.maxHp) {
          applyEffect(state, { type: 'heal', targetId: ent.id, amount: 3 })
          pushCombatLog(state, `✨ ${ent.name} regenerates +3 HP from Sanctified aura.`)
          rendererRef.current?.spawnFloatingText(ent.x, ent.z, '+3 HP', '#34d399')
        }

        if (ent.hp > 0 && hasCondition(ent, 'surprised')) {
          ent.conditions = ent.conditions.filter((c) => c.id !== 'surprised')
          if (state.combat.combatantResources[id]) {
            state.combat.combatantResources[id].actionAvailable = false
            state.combat.combatantResources[id].extraActionAvailable = false
            state.combat.combatantResources[id].movementLeft = 0
            state.combat.combatantResources[id].turnEnded = true
          }
          pushCombatLog(state, `😮 ${ent.name} is Surprised and cannot act this turn!`)
          rendererRef.current?.spawnFloatingText(ent.x, ent.z, 'SURPRISED', '#eab308')
        }

        if (ent.hp > 0 && hasCondition(ent, 'stunned')) {
          ent.conditions = ent.conditions.filter((c) => c.id !== 'stunned')
          if (state.combat.combatantResources[id]) {
            state.combat.combatantResources[id].actionAvailable = false
            state.combat.combatantResources[id].extraActionAvailable = false
            state.combat.combatantResources[id].movementLeft = 0
            state.combat.combatantResources[id].turnEnded = true
          }
          pushCombatLog(state, `💫 ${ent.name} is Stunned and misses their turn!`)
          rendererRef.current?.spawnFloatingText(ent.x, ent.z, 'STUNNED', '#eab308')
        }

        // Decrement condition turns after ticks and start-of-turn resource computation
        ent.conditions = ent.conditions
          .map((c) => ({ ...c, turns: c.turns > 0 ? c.turns - 1 : c.turns }))
          .filter((c) => c.turns !== 0)
      }

      // Sync combat resources with currently focused actor
      const res = state.combat.combatantResources[focusedEntity.id]
      state.combat.actionAvailable = res?.actionAvailable ?? true
      state.combat.bonusAvailable = res?.bonusAvailable ?? true
      state.combat.movementLeft = res?.movementLeft ?? 6
      state.combat.turnIndex = state.combat.order.indexOf(focusedEntity.id)

      // Check if all party members in block were incapacitated / surprised
      const anyCanAct = block.some((id) => !state.combat.combatantResources?.[id]?.turnEnded && (state.entities[id]?.hp ?? 0) > 0)
      if (!anyCanAct) {
        setGameState({ ...state })
        gameStateRef.current = state
        setTimeout(() => advanceTurn(), 800)
        return
      }

      soundFX.playTurnStart()
      const blockNames = block.map((id) => state.entities[id]?.name).filter(Boolean).join(' & ')
      pushCombatLog(state, block.length > 1 ? `★ **Party Shared Turn: ${blockNames}** (Round ${curRound})` : `★ **Turn of ${livingActor.name}** (Round ${curRound})`)

      rendererRef.current?.showMovementRange({ x: focusedEntity.x, z: focusedEntity.z }, state.combat.movementLeft)
      setGameState({ ...state })
      gameStateRef.current = state
    } else {
      // Enemy Turn
      const actorId = livingActor.id
      setSelectedEntityId(actorId)
      setTargetingAbilityId(null)
      rendererRef.current?.hideTargetingRange()
      rendererRef.current?.hideMovementRange()
      rendererRef.current?.focusUnit(livingActor.x, livingActor.z)

      state.combat.combatantResources[actorId] = {
        actionAvailable: true,
        extraActionAvailable: hasCondition(livingActor, 'hasted'),
        bonusAvailable: !hasCondition(livingActor, 'slowed'),
        reactionAvailable: !hasCondition(livingActor, 'slowed'),
        movementLeft: effectiveSpeed(livingActor, curRound, hasVisibleHostiles),
        turnEnded: false,
      }
      state.combat.actionAvailable = true
      state.combat.bonusAvailable = state.combat.combatantResources[actorId].bonusAvailable
      state.combat.reactionAvailable = state.combat.combatantResources[actorId].reactionAvailable
      state.combat.movementLeft = state.combat.combatantResources[actorId].movementLeft

      // Burning & Sanctified ticks BEFORE decrementing condition turns
      if (hasCondition(livingActor, 'burning')) {
        const burnDmg = Math.floor(Math.random() * 4) + 1
        applyEffect(state, { type: 'damage', targetId: livingActor.id, amount: burnDmg })
        pushCombatLog(state, `🔥 ${livingActor.name} takes ${burnDmg} fire damage from Burning.`)
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, `-${burnDmg} Fire`, '#f97316')
        soundFX.playFireSpell()
        if (livingActor.hp <= 0) {
          pushCombatLog(state, `☠️ ${livingActor.name} succumbs to fire damage!`)
          setGameState({ ...state })
          gameStateRef.current = state
          setTimeout(() => advanceTurn(), 800)
          return
        }
      }

      if (livingActor.hp > 0 && hasCondition(livingActor, 'sanctified') && livingActor.hp < livingActor.maxHp) {
        applyEffect(state, { type: 'heal', targetId: livingActor.id, amount: 3 })
        pushCombatLog(state, `✨ ${livingActor.name} regenerates +3 HP from Sanctified aura.`)
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, '+3 HP', '#34d399')
      }

      // Surprised / Stunned BEFORE decrementing turns
      if (hasCondition(livingActor, 'surprised')) {
        livingActor.conditions = livingActor.conditions.filter((c) => c.id !== 'surprised')
        pushCombatLog(state, `😮 ${livingActor.name} is Surprised and misses their turn!`)
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, 'SURPRISED', '#eab308')
        setGameState({ ...state })
        gameStateRef.current = state
        setTimeout(() => advanceTurn(), 900)
        return
      }

      if (hasCondition(livingActor, 'stunned')) {
        livingActor.conditions = livingActor.conditions.filter((c) => c.id !== 'stunned')
        pushCombatLog(state, `💫 ${livingActor.name} is Stunned and misses their turn!`)
        rendererRef.current?.spawnFloatingText(livingActor.x, livingActor.z, 'STUNNED', '#eab308')
        setGameState({ ...state })
        gameStateRef.current = state
        setTimeout(() => advanceTurn(), 900)
        return
      }

      // Decrement conditions after ticks
      livingActor.conditions = livingActor.conditions
        .map((c) => ({ ...c, turns: c.turns > 0 ? c.turns - 1 : c.turns }))
        .filter((c) => c.turns !== 0)

      soundFX.playTurnStart()
      pushCombatLog(state, `★ **Turn of ${livingActor.name}** (Round ${curRound})`)
      setGameState({ ...state })
      gameStateRef.current = state
      setTimeout(() => executeEnemyTurn(actorId), 700)
    }
  }

  const advanceTurn = () => {
    if (!gameStateRef.current || !gameStateRef.current.combat.active) return
    const nextState = clone(gameStateRef.current)
    const block = getActiveSharedBlock(nextState)
    let lastBlockIdx = nextState.combat.turnIndex
    for (const id of block) {
      const idx = nextState.combat.order.indexOf(id)
      if (idx > lastBlockIdx) lastBlockIdx = idx
    }
    const nextIdx = (lastBlockIdx + 1) % nextState.combat.order.length
    const nextRound = nextState.combat.round + (lastBlockIdx + 1 >= nextState.combat.order.length ? 1 : 0)
    activateTurn(nextIdx, nextRound, nextState)
  }

  const endTurn = () => {
    if (!gameStateRef.current || !gameStateRef.current.combat.active || isEnemyTurnRunning) return
    const state = clone(gameStateRef.current)

    // Clear active targeting ability & range
    setTargetingAbilityId(null)
    rendererRef.current?.hideTargetingRange()

    // Current actor or currently selected party member in the active block
    const curActor = currentActor(state, selectedEntityId)
    if (curActor) {
      const stopResult = rendererRef.current?.stopAndGetPosition(curActor.id)
      if (stopResult) {
        state.entities[curActor.id].x = stopResult.position.x
        state.entities[curActor.id].z = stopResult.position.z
      }
    }
    plannedCombatMovementRef.current = null

    if (!curActor) {
      advanceTurn()
      return
    }

    if (!state.combat.combatantResources) state.combat.combatantResources = {}
    if (!state.combat.combatantResources[curActor.id]) {
      state.combat.combatantResources[curActor.id] = { actionAvailable: false, bonusAvailable: false, movementLeft: 0, turnEnded: true }
    } else {
      state.combat.combatantResources[curActor.id].turnEnded = true
      state.combat.combatantResources[curActor.id].movementLeft = 0
    }

    // Check shared block
    const block = getActiveSharedBlock(state)
    const remainingInBlock = block.filter((id) => {
      const res = state.combat.combatantResources?.[id]
      return !res?.turnEnded && (state.entities[id]?.hp ?? 0) > 0
    })

    if (remainingInBlock.length > 0) {
      // BG3 Mechanics: Switch to the next living ally in this shared initiative block!
      const nextId = remainingInBlock[0]
      setSelectedEntityId(nextId)
      const nextHero = state.entities[nextId]
      if (nextHero) {
        rendererRef.current?.focusUnit(nextHero.x, nextHero.z)
        const res = state.combat.combatantResources[nextId] || {
          actionAvailable: true,
          bonusAvailable: true,
          movementLeft: nextHero.speed || 6,
          turnEnded: false,
        }
        state.combat.actionAvailable = res.actionAvailable
        state.combat.bonusAvailable = res.bonusAvailable
        state.combat.movementLeft = res.movementLeft
        const newIdx = state.combat.order.indexOf(nextId)
        if (newIdx >= 0) state.combat.turnIndex = newIdx

        rendererRef.current?.showMovementRange({ x: nextHero.x, z: nextHero.z }, res.movementLeft)
      }
      setGameState(state)
      gameStateRef.current = state
    } else {
      // All members in block have ended their turn - advance past the block!
      let lastBlockIdx = state.combat.turnIndex
      for (const id of block) {
        const idx = state.combat.order.indexOf(id)
        if (idx > lastBlockIdx) lastBlockIdx = idx
      }
      const nextIdx = (lastBlockIdx + 1) % state.combat.order.length
      const nextRound = state.combat.round + (lastBlockIdx + 1 >= state.combat.order.length ? 1 : 0)
      activateTurn(nextIdx, nextRound, state)
    }
  }

  /** Routes any player or enemy ability through bespoke 3D delivery animations before invoking onImpact. */
  const playAbilityDeliveryAnimation = (
    actor: Entity,
    ab: Ability,
    targetPos: GridPoint,
    targetEntityId: string,
    onImpact: () => void
  ) => {
    const isInvis =
      ab.id === 'vanish' ||
      ab.id === 'hide' ||
      ab.id === 'shadow_walk' ||
      ab.id === 'smoke_veil' ||
      ab.id === 'shadow_teleport' ||
      ab.applies?.id === 'hidden'
    const fromPt = { x: actor.x, z: actor.z }
    const renderer = rendererRef.current

    if (ab.id === 'jump') {
      soundFX.playJump()
      onImpact()
      return
    }
    if (isInvis) {
      soundFX.playVanish()
      renderer?.playVanish(actor.id, onImpact)
      return
    }
    if (ab.id === 'meteor_strike') {
      soundFX.playFireSpell()
      renderer?.playCastPose(actor.id, targetPos)
      renderer?.spawnMeteorStrike(targetPos.x, targetPos.z, ab.radius || 3, onImpact)
      return
    }
    if (isSupportOrSelfAbility(ab, actor.id, targetEntityId)) {
      if (ab.kind === 'heal') soundFX.playHeal()
      else soundFX.playTurnStart()
      renderer?.playCastPose(actor.id, targetEntityId !== actor.id ? targetPos : undefined)
      const auraColor = ab.kind === 'heal' ? 0x10b981 : ab.damageType === 'radiant' ? 0xfbbf24 : 0x38bdf8
      renderer?.spawnBuffAura(targetPos.x, targetPos.z, auraColor)
      onImpact()
      return
    }
    if (ab.id === 'earthshaker' || ab.id === 'sunburst_slam') {
      soundFX.playJump()
      renderer?.playCastPose(actor.id, targetPos)
      const elev = renderer?.getElevationAt(actor.x, actor.z) ?? 0
      renderer?.spawnLandingImpact(actor.x + 0.5, elev, actor.z + 0.5)
      renderer?.spawnAoEBurst(targetPos.x, targetPos.z, ab.radius || 2, ab.id === 'sunburst_slam' ? 'radiant' : 'physical')
      onImpact()
      return
    }
    if (ab.id === 'whirlwind' || ab.id === 'blade_waltz') {
      soundFX.playSwordSlash()
      renderer?.spawnMeleeSlashArc(actor.id, targetPos, 'whirlwind')
      renderer?.playMeleeLunge(actor.id, targetPos, onImpact)
      return
    }
    if ((ab.range || 1) <= 1 && targetEntityId !== actor.id) {
      renderer?.spawnMeleeSlashArc(actor.id, targetPos, getMeleeSlashStyle(ab))
      renderer?.playMeleeLunge(actor.id, targetPos, () => {
        soundFX.playSwordSlash()
        onImpact()
      })
      return
    }

    const projKind = inferProjectileKind(ab)
    if (projKind === 'javelin') soundFX.playJavelinThrow()
    else if (projKind === 'arrow' || projKind === 'dagger') soundFX.playArrowShot()
    else if (projKind === 'fire' || projKind === 'fireball') soundFX.playFireSpell()
    else if (projKind === 'lightning') soundFX.playLightningSpell()
    else if (projKind === 'radiant') soundFX.playRadiantSpell()
    else if (projKind === 'eldritch') soundFX.playEldritchSpell()
    else if (projKind === 'psychic') soundFX.playPsychicSpell()
    else if (ab.damageType === 'necrotic') soundFX.playNecroticSpell()
    else soundFX.playFrostSpell()

    renderer?.playRangedProjectile(actor.id, fromPt, targetPos, projKind, () => {
      soundFX.playImpactHit()
      onImpact()
    })
  }

  /** Applies resolved effects, spawns AoE/chain/pillar VFX, gates flinch on actual hits, and logs combat outcomes. */
  const applyOutcomeWithFeedback = (
    nextState: GameState,
    actor: Entity,
    ab: Ability,
    centerPos: GridPoint,
    affectedTargets: Entity[],
    outcome: ReturnType<typeof resolveAbility>
  ) => {
    const renderer = rendererRef.current

    if (ab.radius && ab.radius > 0 && ab.id !== 'earthshaker' && ab.id !== 'sunburst_slam') {
      const burstKind =
        ab.damageType === 'fire'
          ? 'fire'
          : ab.damageType === 'cold'
            ? 'cold'
            : ab.kind === 'heal'
              ? 'heal'
              : ab.kind === 'buff' || ab.damageType === 'radiant'
                ? 'radiant'
                : ab.damageType === 'slashing' || ab.damageType === 'bludgeoning' || ab.damageType === 'piercing'
                  ? 'physical'
                  : 'arcane'
      renderer?.spawnAoEBurst(centerPos.x, centerPos.z, ab.radius, burstKind)

      if (ab.id === 'fireball' || ab.id === 'meteor_strike') {
        applyEffect(nextState, { type: 'spawn_surface', x: centerPos.x, z: centerPos.z, surface: 'fire', radius: 2 })
      } else if (ab.id === 'dragon_breath' || ab.id === 'ancient_cataclysm_breath') {
        applyEffect(nextState, { type: 'spawn_surface', x: centerPos.x, z: centerPos.z, surface: 'fire', radius: 1 })
      } else if (ab.id === 'frost_nova') {
        applyEffect(nextState, { type: 'spawn_surface', x: centerPos.x, z: centerPos.z, surface: 'ice', radius: 1 })
      } else if (ab.id === 'fan_of_knives') {
        applyEffect(nextState, { type: 'spawn_surface', x: centerPos.x, z: centerPos.z, surface: 'poison', radius: 1 })
      }
    }

    if (ab.id === 'divine_smite' || ab.id === 'searing_light' || ab.id === 'radiant_retribution' || ab.id === 'sunburst_slam' || ab.id === 'divine_intervention') {
      renderer?.spawnSmitePillar(centerPos.x, centerPos.z, 'radiant')
    } else if (ab.id === 'hellish_rebuke' || ab.id === 'hurl_through_hell') {
      renderer?.spawnSmitePillar(centerPos.x, centerPos.z, 'hellfire')
    } else if (ab.id === 'soul_rend' || ab.id === 'life_drain' || ab.id === 'hex' || ab.id === 'death_mark') {
      renderer?.spawnSmitePillar(centerPos.x, centerPos.z, 'eldritch')
    } else if (ab.id === 'stasis_lock' || ab.id === 'chronos_collapse' || ab.id === 'time_dilation') {
      renderer?.spawnSmitePillar(centerPos.x, centerPos.z, 'chronos')
    } else if (ab.id === 'ensnaring_grasp' || ab.id === 'hunters_mark' || ab.id === 'call_of_the_wild') {
      renderer?.spawnSmitePillar(centerPos.x, centerPos.z, 'nature')
    } else if ((ab.kind === 'heal' || ab.kind === 'buff') && affectedTargets.length > 0 && ab.applies?.id !== 'hidden') {
      const auraColor = ab.kind === 'heal' ? 0x10b981 : ab.damageType === 'radiant' ? 0xfbbf24 : 0x38bdf8
      for (const t of affectedTargets) renderer?.spawnBuffAura(t.x, t.z, auraColor)
    }

    if (ab.id === 'chain_lightning') {
      const arcPts = outcome.effects
        .flatMap((fx) => (fx.type === 'damage' && nextState.entities[fx.targetId] ? [{ x: nextState.entities[fx.targetId].x, z: nextState.entities[fx.targetId].z }] : []))
      renderer?.spawnChainLightningArcs({ x: actor.x, z: actor.z }, arcPts.length > 0 ? arcPts : [centerPos])
    }

    const impactedTargets = new Set<string>()
    let maxDamage = 0
    let hadKill = false
    const hasCrit = outcome.rolls.some((r) => r.kind === 'attack' && r.critical)
    for (const fx of outcome.effects) {
      const prevHp = fx.type === 'damage' ? (nextState.entities[fx.targetId]?.hp ?? 0) : 0
      applyEffect(nextState, fx)
      if (fx.type === 'damage') {
        const hitEnt = nextState.entities[fx.targetId]
        const px = hitEnt ? hitEnt.x : centerPos.x
        const pz = hitEnt ? hitEnt.z : centerPos.z
        maxDamage = Math.max(maxDamage, fx.amount)
        if (prevHp > 0 && hitEnt && hitEnt.hp <= 0) hadKill = true
        impactedTargets.add(fx.targetId)
        renderer?.spawnFloatingText(px, pz, `-${fx.amount}`, '#ef4444')
        if (fx.amount >= 8 || hadKill || hasCrit) {
          renderer?.stampCombatDecal(px, pz, damageTypeToDecalKind(fx.damageType || ab.damageType, ab.id), hasCrit || hadKill ? 1.35 : 0.95)
        }
      } else if (fx.type === 'heal') {
        const hitEnt = nextState.entities[fx.targetId]
        if (hitEnt) renderer?.spawnFloatingText(hitEnt.x, hitEnt.z, `+${fx.amount} HP`, '#2ecc71')
      } else if (fx.type === 'temp_hp') {
        const hitEnt = nextState.entities[fx.targetId]
        if (hitEnt) renderer?.spawnFloatingText(hitEnt.x, hitEnt.z, `+${fx.amount} Temp HP`, '#38bdf8')
      } else if (fx.type === 'condition') {
        const condEnt = nextState.entities[fx.targetId]
        if (condEnt) {
          const debuffSet = new Set(['prone', 'stunned', 'frozen', 'burning', 'blinded', 'slowed', 'rooted', 'marked', 'death_marked', 'hexed', 'holy_branded', 'viciously_mocked'])
          if (debuffSet.has(fx.condition.id) && fx.targetId !== actor.id) impactedTargets.add(fx.targetId)
          if (!(fx.condition.id === 'hidden' && fx.targetId === actor.id)) {
            renderer?.spawnFloatingText(condEnt.x, condEnt.z, fx.condition.name.toUpperCase(), '#c084fc')
          }
        }
      } else if (fx.type === 'remove_condition' && fx.conditionId === 'hidden') {
        soundFX.playReveal()
        const revElev = renderer?.getElevationAt(actor.x, actor.z) ?? 0
        renderer?.spawnRevealBurst(actor.x + 0.5, revElev + 0.6, actor.z + 0.5)
        renderer?.spawnFloatingText(actor.x, actor.z, '👁️ REVEALED!', '#f59e0b')
      } else if (fx.type === 'move') {
        const isChasmFall = outcome.lines.some((l) => l.includes('CHASM FALL'))
        const isCliffFall = outcome.lines.some((l) => l.includes('CLIFF FALL'))
        renderer?.animateKnockback(fx.targetId, fx.x, fx.z, undefined, {
          chasmFall: isChasmFall,
          elevationDrop: isCliffFall ? 1 : 0,
        })
        if (isChasmFall) {
          soundFX.playExplosion()
          renderer?.addCameraTrauma(0.62)
          renderer?.spawnFloatingText(fx.x, fx.z, '💀 CHASM FALL!', '#ef4444')
        } else if (isCliffFall) {
          soundFX.playLand()
          renderer?.addCameraTrauma(0.42)
          renderer?.stampCombatDecal(fx.x, fx.z, 'crater', 1.3)
          renderer?.spawnFloatingText(fx.x, fx.z, '⬇️ CLIFF FALL!', '#f97316')
        }
      }
    }

    for (const hitId of impactedTargets) {
      if (hitId !== actor.id) renderer?.playHitFlinch(hitId, { x: actor.x, z: actor.z })
    }

    const hitDir = { x: centerPos.x - actor.x, z: centerPos.z - actor.z }
    if (hasCrit) {
      renderer?.triggerHitStop(0.068)
      renderer?.addCameraTrauma(0.55, hitDir)
      renderer?.spawnShockwaveRing(centerPos.x, centerPos.z, 0xfbbf24, 2.2)
    } else if (maxDamage >= 12 || hadKill) {
      renderer?.triggerHitStop(0.048)
      renderer?.addCameraTrauma(0.38, hitDir)
    } else if (maxDamage > 0) {
      renderer?.addCameraTrauma(0.16, hitDir)
    }
    if (ab.radius && ab.radius > 0) {
      const ringColor = ab.damageType === 'fire' ? 0xf97316 : ab.damageType === 'cold' ? 0x38bdf8 : ab.damageType === 'radiant' ? 0xfbbf24 : 0xa855f7
      renderer?.spawnShockwaveRing(centerPos.x, centerPos.z, ringColor, Math.max(1.8, ab.radius * 1.15))
    }

    for (const r of outcome.rolls) {
      if (r.kind === 'attack') {
        if (r.critical) {
          soundFX.playCriticalHit()
          renderer?.spawnFloatingText(centerPos.x, centerPos.z, '💥 CRIT!', '#fbbf24')
        } else if (!r.success) {
          renderer?.spawnFloatingText(centerPos.x, centerPos.z, '🛡️ MISS!', '#94a3b8')
        }
      } else if (r.kind === 'save' && r.success) {
        renderer?.spawnFloatingText(centerPos.x, centerPos.z, '🛡️ SAVED!', '#94a3b8')
      }
    }

    outcome.lines.forEach((line, idx) => {
      pushCombatLog(nextState, line, outcome.rolls[idx] ?? outcome.rolls[0])
    })

    if ((ab.id === 'temporal_haste' || ab.id === 'call_of_the_wild') && nextState.combat.active) {
      if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
      for (const bt of affectedTargets) {
        const btRes = nextState.combat.combatantResources[bt.id]
        if (btRes) {
          btRes.movementLeft += 3
          if (ab.id === 'temporal_haste') btRes.extraActionAvailable = true
          if (bt.id === actor.id) {
            nextState.combat.movementLeft = btRes.movementLeft
          }
        }
      }
    }
  }

  const executeEnemyTurn = async (enemyId: string) => {
    setIsEnemyTurnRunning(true)
    try {
      await new Promise((r) => setTimeout(r, 650))

      if (!gameStateRef.current || !gameStateRef.current.combat.active) return
      const cur = gameStateRef.current
      const enemy = cur.entities[enemyId]
      if (!enemy || enemy.hp <= 0) return

      const livingParty = party(cur).filter((p) => p.hp > 0)
      if (livingParty.length === 0) return

      livingParty.sort((a, b) => chebyshev(a, enemy) - chebyshev(b, enemy))
      const tacticalPlan = chooseTacticalEnemyPlan(enemy, cur)

      // Opportunistic Tactical Barrel Shot or Cliff Shove!
      if (tacticalPlan && tacticalPlan.kind === 'shoot_barrel') {
        await new Promise<void>((resolve) => {
          playAbilityDeliveryAnimation(enemy, tacticalPlan.ability, tacticalPlan.targetPoint, '__env_barrel__', () => resolve())
        })
        const stateAfterBarrel = clone(gameStateRef.current!)
        const liveEnemy = stateAfterBarrel.entities[enemyId] || enemy
        pushCombatLog(stateAfterBarrel, `🧠 **Tactical Maneuver!** ${enemy.name} shoots the volatile barrel at (${tacticalPlan.targetPoint.x}, ${tacticalPlan.targetPoint.z})!`)
        runEnvironmentalAbility(stateAfterBarrel, liveEnemy, tacticalPlan.ability, tacticalPlan.targetPoint)
        setGameState(stateAfterBarrel)
        gameStateRef.current = stateAfterBarrel
        await new Promise((r) => setTimeout(r, 650))
        return
      }
      if (tacticalPlan && tacticalPlan.kind === 'cliff_shove' && tacticalPlan.targetEntityId) {
        const shoveTarget = cur.entities[tacticalPlan.targetEntityId]
        if (shoveTarget && shoveTarget.hp > 0) {
          await new Promise<void>((resolve) => {
            playAbilityDeliveryAnimation(enemy, ABILITIES['shove'], { x: shoveTarget.x, z: shoveTarget.z }, shoveTarget.id, () => resolve())
          })
          const stateAfterShove = clone(gameStateRef.current!)
          const liveEnemy = stateAfterShove.entities[enemyId] || enemy
          const liveTarget = stateAfterShove.entities[shoveTarget.id]
          if (liveTarget) {
            const outcome = resolveAbility(liveEnemy, ABILITIES['shove'], [liveTarget], {
              others: Object.values(stateAfterShove.entities),
              scene: stateAfterShove.scene || undefined,
              center: { x: liveTarget.x, z: liveTarget.z },
            })
            applyOutcomeWithFeedback(stateAfterShove, liveEnemy, ABILITIES['shove'], { x: liveTarget.x, z: liveTarget.z }, [liveTarget], outcome)
          }
          setGameState(stateAfterShove)
          gameStateRef.current = stateAfterShove
          await new Promise((r) => setTimeout(r, 650))
          return
        }
      }

      const target = (tacticalPlan?.targetEntityId && cur.entities[tacticalPlan.targetEntityId]) || livingParty[0]

      const availableAbilities = (enemy.abilities || [])
        .map((id) => ABILITIES[id])
        .filter((a): a is Ability => {
          if (!a) return false
          if (a.cost === 'reaction') return false
          if (a.uses && enemy.abilityUses && enemy.abilityUses[a.id] !== undefined && enemy.abilityUses[a.id] <= 0) {
            return false
          }
          return true
        })

      const pickBestEnemyAbility = (fromPos: GridPoint, primaryTarget: Entity): Ability => {
        if (availableAbilities.length === 0) return ABILITIES['rusty_scimitar']
        const dToTarget = chebyshev(fromPos, primaryTarget)
        let bestAb = availableAbilities[0]
        let bestAbScore = -Infinity
        for (const cand of availableAbilities) {
          const isSelfBuff = cand.target === 'self' && (cand.kind === 'buff' || cand.kind === 'heal')
          const inReach = isSelfBuff || isWithinAbilityRange(fromPos, primaryTarget, cand)
          const clusterCount = cand.radius
            ? livingParty.filter((p) => chebyshev(primaryTarget, p) <= (cand.radius || 0)).length
            : 1
          let score = 0
          if (inReach) score += 25
          if (isSelfBuff && (!cand.applies || !hasCondition(enemy, cand.applies.id))) score += 16
          if (cand.kind === 'heal' && enemy.hp < enemy.maxHp * 0.65) score += 22
          if (cand.radius && clusterCount >= 2) score += clusterCount * 14
          if (cand.uses) score += 8
          if (cand.applies) score += 6
          if ((cand.range || 1) > 1 && dToTarget > 2) score += 10
          if (score > bestAbScore) {
            bestAbScore = score
            bestAb = cand
          }
        }
        return bestAb
      }

      let ab = tacticalPlan?.ability || pickBestEnemyAbility(enemy, target)
      let maxRange = Math.max(1, ab.range || 1)

      let curX = enemy.x
      let curZ = enemy.z
      const dist = chebyshev(target, { x: curX, z: curZ })
      const needsRoleReposition = Boolean(
        tacticalPlan?.preferredMoveCell &&
        (tacticalPlan.preferredMoveCell.x !== curX || tacticalPlan.preferredMoveCell.z !== curZ) &&
        (dist > maxRange || tacticalPlan.role === 'ranged' || tacticalPlan.role === 'caster')
      )

      // 2. Tactical Movement: Use role-aware tactical destination or step toward target
      if (ab.target !== 'self' && (dist > maxRange || needsRoleReposition) && cur.scene) {
        const grid = buildGrid(cur.scene, { entities: Object.values(cur.entities), ignore: [enemyId] })
        const field = flood(grid, { x: curX, z: curZ }, 100)

        let bestCell: GridPoint | null = tacticalPlan?.preferredMoveCell ?? null
        let bestScore = Infinity
        let foundInRange = false

        if (!bestCell) {
          for (let cz = 0; cz < grid.d; cz++) {
            for (let cx = 0; cx < grid.w; cx++) {
              const ci = idx(grid, cx, cz)
              const walkDist = field.dist[ci]
              if (!Number.isFinite(walkDist)) continue

              const dTarget = chebyshev({ x: cx, z: cz }, target)
              const inRange = dTarget <= maxRange

              if (inRange) {
                if (!foundInRange || walkDist < bestScore) {
                  foundInRange = true
                  bestScore = walkDist
                  bestCell = { x: cx, z: cz }
                }
              } else if (!foundInRange) {
                if (dTarget < bestScore) {
                  bestScore = dTarget
                  bestCell = { x: cx, z: cz }
                }
              }
            }
          }
        }

        if (bestCell && (bestCell.x !== curX || bestCell.z !== curZ)) {
          const fullPath = pathTo(grid, field, bestCell)
          if (fullPath && fullPath.length > 0) {
            const maxSpeed = cur.combat.combatantResources?.[enemyId]?.movementLeft ?? effectiveSpeed(enemy, cur.combat.round, true)
            const stepPath = fullPath.slice(0, maxSpeed)
            if (stepPath.length > 0) {
              const stateDuringMove = clone(gameStateRef.current!)
              if (!stateDuringMove.combat.combatantResources) stateDuringMove.combat.combatantResources = {}

              let currentPt = { x: curX, z: curZ }
              const walkPath: GridPoint[] = [{ ...currentPt }]
              let enemyInterrupted = false

              for (const nextPt of stepPath) {
                if (canProvokeOpportunityAttack(stateDuringMove.entities[enemyId])) {
                  const livingHeroes = party(stateDuringMove).filter((p) => p.hp > 0)
                  for (const hero of livingHeroes) {
                    const heroRes = stateDuringMove.combat.combatantResources[hero.id]
                    if (
                      isLeavingMeleeReach(hero, currentPt, nextPt) &&
                      canReactorOpportunityAttack(hero, heroRes)
                    ) {
                      if (heroRes) heroRes.reactionAvailable = false
                      else {
                        stateDuringMove.combat.combatantResources[hero.id] = {
                          actionAvailable: true,
                          bonusAvailable: true,
                          reactionAvailable: false,
                          movementLeft: hero.speed || 6,
                          turnEnded: false,
                        }
                      }

                      const oppRes = resolveOpportunityAttack(hero, stateDuringMove.entities[enemyId], {
                        scene: stateDuringMove.scene || undefined,
                      })

                      for (const fx of oppRes.outcome.effects) {
                        applyEffect(stateDuringMove, fx)
                        if (fx.type === 'damage') {
                          rendererRef.current?.playHitFlinch(enemyId, { x: hero.x, z: hero.z })
                          rendererRef.current?.spawnFloatingText(currentPt.x, currentPt.z, `⚡ OPP ATK -${fx.amount}`, '#ef4444')
                          soundFX.playSwordSlash()
                        }
                      }
                      for (const line of oppRes.outcome.lines) {
                        pushCombatLog(stateDuringMove, line, oppRes.outcome.rolls[0])
                      }

                      if (oppRes.moverFell) {
                        enemyInterrupted = true
                        rendererRef.current?.spawnFloatingText(currentPt.x, currentPt.z, '💀 DEFEATED!', '#ef4444')
                        pushCombatLog(
                          stateDuringMove,
                          `🛑 **Movement Interrupted!** ${enemy.name} collapses at (${currentPt.x}, ${currentPt.z}) and was defeated by an Opportunity Attack!`
                        )
                        break
                      }
                    }
                  }
                }

                if (enemyInterrupted) break

                currentPt = nextPt
                walkPath.push(nextPt)
              }

              await new Promise<void>((resolve) => {
                rendererRef.current?.animatePath(enemyId, walkPath, () => resolve())
              })

              curX = currentPt.x
              curZ = currentPt.z

              stateDuringMove.entities[enemyId].x = curX
              stateDuringMove.entities[enemyId].z = curZ
              setGameState(stateDuringMove)
              gameStateRef.current = stateDuringMove
              await new Promise((r) => setTimeout(r, 350))

              if (enemyInterrupted || stateDuringMove.entities[enemyId].hp <= 0) {
                setTimeout(() => advanceTurn(), 600)
                return
              }
            }
          }
        }
      }

      // 3. Execute best ability in range (self-buffs/heals or offensive attacks)
      const currentCur = gameStateRef.current || cur
      const livingPartyNow = party(currentCur).filter((p) => p.hp > 0)
      livingPartyNow.sort((a, b) => chebyshev(a, { x: curX, z: curZ }) - chebyshev(b, { x: curX, z: curZ }))
      const attackTarget = livingPartyNow[0]
      if (attackTarget) {
        ab = pickBestEnemyAbility({ x: curX, z: curZ }, attackTarget)
      }

      const canCastSelf = ab.target === 'self'
      const inRange = attackTarget ? (canCastSelf || isWithinAbilityRange({ x: curX, z: curZ }, attackTarget, ab)) : false

      if (attackTarget && inRange) {
        const liveEnemyBefore = currentCur.entities[enemyId] || enemy
        const chosenTarget = canCastSelf ? liveEnemyBefore : attackTarget
        const targetPos = { x: chosenTarget.x, z: chosenTarget.z }

        await new Promise<void>((resolve) => {
          playAbilityDeliveryAnimation(liveEnemyBefore, ab, targetPos, chosenTarget.id, () => resolve())
        })

        const stateToUpdate = clone(gameStateRef.current!)
        const liveEnemyInUpdate = stateToUpdate.entities[enemyId]
        const affectedTargets = canCastSelf
          ? (ab.radius && ab.radius > 0 && ab.kind !== 'buff' && ab.kind !== 'heal'
            ? livingPartyNow.filter((p) => chebyshev(liveEnemyInUpdate, p) <= (ab.radius || 0)).map((p) => stateToUpdate.entities[p.id]).filter((e): e is Entity => Boolean(e))
            : [liveEnemyInUpdate].filter((e): e is Entity => Boolean(e)))
          : ab.radius && ab.radius > 0
            ? livingPartyNow
              .filter((p) => chebyshev(targetPos, p) <= (ab.radius || 0))
              .map((p) => stateToUpdate.entities[p.id])
              .filter((e): e is Entity => Boolean(e))
            : [stateToUpdate.entities[attackTarget.id]].filter((e): e is Entity => Boolean(e))

        if (ab.uses && liveEnemyInUpdate) {
          if (!liveEnemyInUpdate.abilityUses) liveEnemyInUpdate.abilityUses = initialUses(liveEnemyInUpdate.abilities || [])
          const curUses = liveEnemyInUpdate.abilityUses[ab.id] !== undefined ? liveEnemyInUpdate.abilityUses[ab.id] : ab.uses
          liveEnemyInUpdate.abilityUses[ab.id] = Math.max(0, curUses - 1)
        }

        const outcome = resolveAbility(liveEnemyInUpdate, ab, affectedTargets, {
          others: Object.values(stateToUpdate.entities),
          scene: stateToUpdate.scene || undefined,
          combatantResources: stateToUpdate.combat?.combatantResources,
          center: targetPos,
        })

        applyOutcomeWithFeedback(stateToUpdate, liveEnemyInUpdate, ab, targetPos, affectedTargets, outcome)
        setGameState(stateToUpdate)
        gameStateRef.current = stateToUpdate
        await new Promise((r) => setTimeout(r, 650))
      } else {
        const stateToUpdate = clone(gameStateRef.current!)
        pushCombatLog(stateToUpdate, `${enemy.name} advances into tactical position.`)
        setGameState(stateToUpdate)
        gameStateRef.current = stateToUpdate
        await new Promise((r) => setTimeout(r, 450))
      }
    } finally {
      setIsEnemyTurnRunning(false)
      advanceTurn()
    }
  }

  // -------------------------------------------------------------
  // Player Tactical Actions & BG3-style Targeting Execution
  // -------------------------------------------------------------
  const executeAbility = (actor: Entity, ab: Ability, target: Entity) => {
    if (isTileMovementAbility(ab)) return
    const curInitialState = gameStateRef.current || gameState
    if (!curInitialState) return

    const targetPos = { x: target.x, z: target.z }

    const onHitCallback = () => {
      const baseState = gameStateRef.current || gameState
      if (!baseState) return

      const liveTarget = baseState.entities[target.id] || target
      const liveActor = baseState.entities[actor.id] || actor

      // Gather AoE targets (Sculpted: offensive AoEs hit hostiles; heals/buffs hit allies; Blade Waltz hits hostiles even if target==='enemy')
      const gatherAoETargets = (stateObj: GameState, centerTarget: Entity): Entity[] => {
        if (!ab.radius || ab.radius <= 0) {
          return centerTarget.id === '__ground_tile__' ? [] : [centerTarget]
        }
        const isFriendlyAbility = ab.kind === 'heal' || ab.kind === 'buff'
        return Object.values(stateObj.entities).filter((ent) => {
          if (ent.hp <= 0 && ab.kind !== 'heal') return false
          if (chebyshev(centerTarget, ent) > (ab.radius || 0)) return false
          if (isFriendlyAbility) {
            return ent.faction === 'party' || ent.disposition === 'friendly'
          }
          if (ent.id === liveActor.id || ent.faction === 'party') return false
          return ent.faction === 'enemy' || ent.disposition === 'hostile' || (ent.id === centerTarget.id && centerTarget.id !== '__ground_tile__')
        })
      }

      // Process defeated enemies, award XP, gold, loot drops, and Dark One's Blessing Temp HP
      const processSlainEnemies = (stateObj: GameState, targetCandidates: Entity[]) => {
        const partyLvl = Math.max(1, ...party(stateObj).map((p) => p.level || 1))
        const casterInState = stateObj.entities[liveActor.id]
        const isFiendWarlock = Boolean(
          casterInState?.subclass?.toLowerCase() === 'fiend' ||
          casterInState?.passives?.some((p) => p.toLowerCase().includes("dark one"))
        )
        for (const cand of targetCandidates) {
          const targetAfter = stateObj.entities[cand.id]
          if (targetAfter && targetAfter.hp <= 0) {
            if (!stateObj.slain) stateObj.slain = []
            const record = `${targetAfter.name}${targetAfter.role ? ` (${targetAfter.role})` : ''}`
            if (!stateObj.slain.includes(record)) stateObj.slain.push(record)
            if (stateObj.scene?.npcs) {
              stateObj.scene.npcs = stateObj.scene.npcs.filter((sn) => sn.id !== cand.id && sn.name !== targetAfter.name)
            }
            if ((cand.faction === 'enemy' || cand.disposition === 'hostile') && !awardedEnemyIdsRef.current.has(cand.id)) {
              awardedEnemyIdsRef.current.add(cand.id)
              if (isFiendWarlock && casterInState && casterInState.hp > 0) {
                applyEffect(stateObj, { type: 'temp_hp', targetId: casterInState.id, amount: 4 })
                rendererRef.current?.spawnFloatingText(casterInState.x, casterInState.z, '+4 Temp HP', '#c084fc')
                pushCombatLog(stateObj, `🔥 **Dark One's Blessing:** ${casterInState.name} gains 4 Temp HP on slaying ${targetAfter.name}!`)
              }
              const earnedXp = targetAfter.xpValue || (targetAfter as any).xp || 60
              handleAwardXp(earnedXp, `Defeated ${targetAfter.name}`)

              const enemyLevel = targetAfter.level || 1
              const goldMin = Math.max(2, enemyLevel * 3)
              const goldMax = goldMin + Math.max(5, enemyLevel * 5)
              const goldDrop = Math.floor(goldMin + Math.random() * (goldMax - goldMin))
              if (goldDrop > 0) {
                applyEffect(stateObj, { type: 'give_gold', amount: goldDrop, reason: `Looted ${targetAfter.name}` })
                soundFX.playCoin()
                rendererRef.current?.spawnFloatingText(targetAfter.x, targetAfter.z, `+${goldDrop} Gold`, '#fbbf24')
              }

              const isBossFoe = Boolean(targetAfter.isBoss || (targetAfter.maxHp || 0) >= 40)
              const isEliteFoe = Boolean((targetAfter.maxHp || 0) >= 24)
              if (isBossFoe || isEliteFoe || Math.random() < 0.35) {
                const lootItem = rollProceduralLoot(partyLvl, isBossFoe)
                applyEffect(stateObj, { type: 'give_item', item: lootItem })
                pushCombatLog(
                  stateObj,
                  `🎁 **Loot Dropped!** ${targetAfter.name} dropped **${lootItem.name}** (${lootItem.rarity || 'uncommon'} — ${lootItem.description || 'spoils of battle'}).`
                )
                rendererRef.current?.spawnFloatingText(targetAfter.x, targetAfter.z, `🎁 ${lootItem.name}`, '#fbbf24')
              }
            }
          }
        }
      }

      // SURPRISE ATTACK OUTSIDE COMBAT: If attacking an enemy out of combat, start combat!
      if (!baseState.combat.active && (liveTarget.faction === 'enemy' || liveTarget.disposition === 'hostile')) {
        const nextState = clone(baseState)
        const targetInNext = nextState.entities[liveTarget.id]
        if (targetInNext) {
          targetInNext.faction = 'enemy'
          targetInNext.disposition = 'hostile'
          if (!targetInNext.template) targetInNext.isNpc = true
        }
        if (nextState.scene?.npcs) {
          const scNpc = nextState.scene.npcs.find((n) => n.id === liveTarget.id)
          if (scNpc) scNpc.disposition = 'hostile'
        }

        const resolvedTarget = targetInNext || liveTarget
        const resolvedActor = nextState.entities[liveActor.id] || liveActor
        const aoeTargets = gatherAoETargets(nextState, resolvedTarget)

        const outcome = resolveAbility(resolvedActor, ab, aoeTargets, {
          others: Object.values(nextState.entities),
          scene: nextState.scene || undefined,
          combatantResources: nextState.combat?.combatantResources,
          center: { x: resolvedTarget.x, z: resolvedTarget.z },
        })

        applyOutcomeWithFeedback(nextState, resolvedActor, ab, { x: resolvedTarget.x, z: resolvedTarget.z }, aoeTargets, outcome)
        runEnvironmentalAbility(nextState, resolvedActor, ab, { x: resolvedTarget.x, z: resolvedTarget.z })

        const nextActor = nextState.entities[liveActor.id]
        if (ab.uses && nextActor) {
          if (!nextActor.abilityUses) nextActor.abilityUses = initialUses(nextActor.abilities || [])
          const curUses = nextActor.abilityUses[ab.id] !== undefined ? nextActor.abilityUses[ab.id] : ab.uses
          nextActor.abilityUses[ab.id] = Math.max(0, curUses - 1)
        }

        processSlainEnemies(nextState, aoeTargets)

        const aliveEnemies = Object.values(nextState.entities).filter(
          (e) => (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile')) && e.hp > 0
        )
        if (aliveEnemies.length === 0) {
          if (liveTarget.id !== '__ground_tile__' || aoeTargets.length > 0) {
            pushCombatLog(nextState, `🎯 Silent Ambush! ${liveTarget.name} was eliminated before the chamber was alerted.`)
          }
          setGameState(nextState)
          gameStateRef.current = nextState
          return
        }

        for (const enemy of aliveEnemies) {
          if (enemy.id !== liveTarget.id && !hasCondition(enemy, 'surprised') && !enemy.feats?.includes('alert')) {
            enemy.conditions.push({ id: 'surprised', name: 'Surprised', turns: 1 })
            rendererRef.current?.spawnFloatingText(enemy.x, enemy.z, 'SURPRISED!', '#eab308')
          }
        }
        pushCombatLog(nextState, `⚡ **Ambush Strike!** Enemies caught off guard are Surprised and will skip their first turn!`)

        setGameState(nextState)
        gameStateRef.current = nextState

        startCombat(liveActor.id, ab.cost, undefined, nextState)
        return
      }

      // RESOLVE ABILITY WITHIN INITIATIVE
      const nextState = clone(baseState)
      const resolvedTarget = nextState.entities[liveTarget.id] || liveTarget
      const resolvedActor = nextState.entities[liveActor.id] || liveActor
      const aoeTargets = gatherAoETargets(nextState, resolvedTarget)

      const outcome = resolveAbility(resolvedActor, ab, aoeTargets, {
        others: Object.values(nextState.entities),
        scene: nextState.scene || undefined,
        combatantResources: nextState.combat?.combatantResources,
        center: { x: resolvedTarget.x, z: resolvedTarget.z },
      })

      applyOutcomeWithFeedback(nextState, resolvedActor, ab, { x: resolvedTarget.x, z: resolvedTarget.z }, aoeTargets, outcome)
      runEnvironmentalAbility(nextState, resolvedActor, ab, { x: resolvedTarget.x, z: resolvedTarget.z })

      const nextActor = nextState.entities[liveActor.id]
      if (ab.uses && nextActor) {
        if (!nextActor.abilityUses) nextActor.abilityUses = initialUses(nextActor.abilities || [])
        const curUses = nextActor.abilityUses[ab.id] !== undefined ? nextActor.abilityUses[ab.id] : ab.uses
        nextActor.abilityUses[ab.id] = Math.max(0, curUses - 1)
      }

      // Spend action point (using consumeCombatResource so Temporal Haste extraAction is consumed cleanly first)
      if (nextState.combat.active) {
        if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
        const res = nextState.combat.combatantResources[liveActor.id] || {
          actionAvailable: nextState.combat.actionAvailable,
          bonusAvailable: nextState.combat.bonusAvailable,
          reactionAvailable: true,
          movementLeft: nextState.combat.movementLeft,
          turnEnded: false,
        }
        consumeCombatResource(res, ab.cost)
        nextState.combat.combatantResources[liveActor.id] = res
        nextState.combat.actionAvailable = res.actionAvailable
        nextState.combat.bonusAvailable = res.bonusAvailable
        nextState.combat.reactionAvailable = res.reactionAvailable ?? true
      }

      processSlainEnemies(nextState, aoeTargets)

      const aliveEnemies = Object.values(nextState.entities).filter(
        (e) => (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile')) && e.hp > 0
      )
      if (nextState.combat.active && aliveEnemies.length === 0) {
        nextState.combat.active = false
        pushCombatLog(nextState, `🏆 **Victory!** All enemies in the chamber have fallen.`)
        soundFX.playCriticalHit()
        rendererRef.current?.hideMovementRange()
        rendererRef.current?.hideTargetingRange()
        setTimeout(() => {
          handleAwardXp(120, 'Chamber Cleared Encounter Bonus')
        }, 600)
        schedulePostCombatNarration('victory', 1050)
      }

      setGameState(nextState)
      gameStateRef.current = nextState
    }

    playAbilityDeliveryAnimation(actor, ab, targetPos, target.id, onHitCallback)
  }

  const handleUseAbility = (abilityId: string) => {
    if (!gameState || isEnemyTurnRunning) return
    const ab = ABILITIES[abilityId]
    if (!ab) return

    // Reactions are strictly off-turn automatic defensive triggers
    if (ab.cost === 'reaction') {
      soundFX.playClick()
      setGameState((cur) => cur ? {
        ...cur,
        log: [...cur.log, makeLog('system', `🛡️ ${ab.name} is a Reaction ability that triggers automatically when provoked.`)]
      } : cur)
      return
    }

    const actor = currentActor(gameState, selectedEntityId)
    if (!actor || actor.faction !== 'party') return

    if (actor.hp <= 0) {
      soundFX.playClick()
      setGameState((cur) => cur ? {
        ...cur,
        log: [...cur.log, makeLog('system', `⚠️ ${actor.name} is Downed & Incapacitated! A friendly conscious ally must initiate Help or cast healing to revive them.`)]
      } : cur)
      return
    }

    if (abilityId === 'healing_draught') {
      const draughtItem = (gameState.inventory || []).find(
        (i) => i.name.toLowerCase() === 'healing draught' || i.name.toLowerCase().includes('draught') || (i.kind === 'potion' && i.name.toLowerCase().includes('healing'))
      )
      if (!draughtItem || draughtItem.quantity <= 0) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', '⚠️ No Healing Draughts remaining in the party pack!')] } : cur)
        return
      }
    }

    if (ab.uses !== undefined) {
      const curUses = actor.abilityUses?.[ab.id] !== undefined ? actor.abilityUses[ab.id] : ab.uses
      if (curUses <= 0) {
        soundFX.playClick()
        const rechargeLabel = ab.recharge === 'short_rest' ? 'Short Rest (1h)' : ab.recharge === 'long_rest' ? 'Long Rest (8h)' : 'Rest'
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has no uses of ${ab.name} left! Requires a ${rechargeLabel} to recharge.`)] } : cur)
        return
      }
    }

    if (gameState.combat.active) {
      if (!isEntityInActiveBlock(gameState, actor.id)) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ It is not ${actor.name}'s turn in initiative!`)] } : cur)
        return
      }

      const res = gameState.combat.combatantResources?.[actor.id]
      const actionAvail = res ? (res.actionAvailable || Boolean(res.extraActionAvailable)) : gameState.combat.actionAvailable
      const bonusAvail = res ? res.bonusAvailable : gameState.combat.bonusAvailable

      if (ab.cost === 'action' && !actionAvail) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has already spent their Action this turn! Click End Turn to pass.`)] } : cur)
        return
      }

      if (ab.cost === 'bonus' && !bonusAvail) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has already spent their Bonus Action this turn!`)] } : cur)
        return
      }
    }

    // Dash utility: Double movement speed for the active turn
    if (abilityId === 'dash') {
      const nextState = clone(gameState)
      if (nextState.combat.active) {
        if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
        const res = nextState.combat.combatantResources[actor.id] || {
          actionAvailable: true,
          bonusAvailable: true,
          movementLeft: nextState.combat.movementLeft,
          turnEnded: false,
        }
        consumeCombatResource(res, 'action')
        res.movementLeft += (actor.speed || 6)
        nextState.combat.combatantResources[actor.id] = res
        nextState.combat.actionAvailable = res.actionAvailable
        nextState.combat.movementLeft = res.movementLeft
        rendererRef.current?.showMovementRange({ x: actor.x, z: actor.z }, res.movementLeft)
      }
      rendererRef.current?.playCastPose(actor.id)
      rendererRef.current?.spawnBuffAura(actor.x, actor.z, 0x38bdf8)
      pushCombatLog(nextState, `💨 ${actor.name} uses Dash, doubling movement this turn!`)
      soundFX.playTurnStart()
      setGameState(nextState)
      gameStateRef.current = nextState
      return
    }

    if (targetingAbilityId === abilityId) {
      setTargetingAbilityId(null)
      rendererRef.current?.hideTargetingRange()
      soundFX.playClick()
      return
    }

    if (
      ab.target === 'self' ||
      abilityId === 'whirlwind' ||
      (abilityId === 'healing_draught' && (!selectedEntityId || selectedEntityId === actor.id))
    ) {
      executeAbility(actor, ab, actor)
      return
    }

    if (ab.target === 'tile') {
      setTargetingAbilityId(abilityId)
      targetingAbilityIdRef.current = abilityId
      soundFX.playClick()
      const color = ab.id === 'jump' ? 0x38bdf8 : ab.id === 'shadow_step' || ab.id === 'shadow_teleport' ? 0xa855f7 : 0x06b6d4
      rendererRef.current?.showTargetingRange({ x: actor.x, z: actor.z }, ab.range || 6, color)
      const actionVerb = ab.id === 'jump' ? 'leap' : 'teleport'
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `🎯 **${ab.name} Armed**: Click an unoccupied destination tile within ${ab.range * 5} ft (${ab.range} cells) to ${actionVerb}. Press Esc to cancel.`)] } : cur)
      return
    }

    let preselectedTarget: Entity | undefined
    if (selectedEntityId && selectedEntityId !== actor.id) {
      const curState = gameStateRef.current || gameState
      const sel = curState.entities[selectedEntityId]
      if (sel) {
        const isEligibleAlly = sel.faction === 'party' && (sel.hp > 0 || ab.kind === 'heal' || ab.id === 'healing_draught')
        if (ab.target === 'enemy' && (sel.faction === 'enemy' || sel.faction === 'npc') && sel.hp > 0) preselectedTarget = sel
        else if (ab.target === 'ally' && isEligibleAlly) preselectedTarget = sel
        else if (ab.target === 'any' && (sel.hp > 0 || isEligibleAlly)) preselectedTarget = sel
      }
    }

    if (preselectedTarget && (!ab.radius || ab.radius <= 0)) {
      if (isWithinAbilityRange(actor, preselectedTarget, ab)) {
        if (preselectedTarget.faction === 'enemy' || preselectedTarget.faction === 'npc') {
          const isMelee = (ab.range || 1) <= 1
          const terrainMod = checkAttackTerrain(actor, preselectedTarget, (gameStateRef.current || gameState).scene || undefined, isMelee)
          if (terrainMod.blocked) {
            soundFX.playClick()
            setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `🚫 Line of sight blocked! Cannot attack ${preselectedTarget.name} through solid walls or obstacles.`)] } : cur)
            rendererRef.current?.spawnFloatingText(preselectedTarget.x, preselectedTarget.z, 'BLOCKED BY TERRAIN', '#ef4444')
            return
          }
        }
        if (ab.target === 'enemy' && preselectedTarget.faction === 'npc') {
          soundFX.playCombatAlert()
          const cur = gameStateRef.current || gameState
          const nextState = clone(cur)
          const targetInNext = nextState.entities[preselectedTarget.id]
          if (targetInNext) {
            targetInNext.faction = 'enemy'
            targetInNext.disposition = 'hostile'
            targetInNext.isNpc = true
          }
          if (nextState.scene?.npcs) {
            const scNpc = nextState.scene.npcs.find((n) => n.id === preselectedTarget.id)
            if (scNpc) scNpc.disposition = 'hostile'
          }
          pushCombatLog(
            nextState,
            `⚔️ **Aggression!** ${actor.name} attacks **${preselectedTarget.name}**! ${preselectedTarget.name} turns hostile!`
          )
          rendererRef.current?.spawnFloatingText(preselectedTarget.x, preselectedTarget.z, '⚔️ HOSTILE!', '#ef4444')

          if (nextState.combat.active && !nextState.combat.order.includes(preselectedTarget.id)) {
            nextState.combat.order.push(preselectedTarget.id)
            if (!nextState.combat.combatantResources) nextState.combat.combatantResources = {}
            nextState.combat.combatantResources[preselectedTarget.id] = {
              actionAvailable: true,
              bonusAvailable: true,
              movementLeft: targetInNext?.speed || 6,
              turnEnded: false,
            }
          }

          gameStateRef.current = nextState
          setGameState(nextState)
          executeAbility(actor, ab, targetInNext || preselectedTarget)
          return
        }
        executeAbility(actor, ab, preselectedTarget)
        return
      }
    }

    // Otherwise, ARM THE ABILITY and enter TARGETING MODE!
    setTargetingAbilityId(abilityId)
    targetingAbilityIdRef.current = abilityId
    soundFX.playClick()
    const rangeColor = ab.kind === 'heal' ? 0x2ecc71 : ab.radius && ab.radius > 0 ? 0xf97316 : 0xef4444
    rendererRef.current?.showTargetingRange({ x: actor.x, z: actor.z }, ab.range || 1, rangeColor)
    const targetKind =
      ab.id === 'help_ally'
        ? 'a downed or wounded ally'
        : ab.radius && ab.radius > 0
          ? `a target or any ground tile to center the ${ab.radius * 5} ft AoE blast`
          : ab.kind === 'heal' || ab.target === 'ally'
            ? 'an ally'
            : 'an enemy target, puzzle mechanism, or reactive obstacle'
    setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `🎯 **${ab.name} Armed**: Click ${targetKind} on the battlefield (Range: ${ab.range * 5} ft). Click again or press Esc to cancel.`)] } : cur)
  }

  // -------------------------------------------------------------
  // Inventory Consumption, BG3 Help & 5e Resting Handlers
  // -------------------------------------------------------------
  const handleHelpAlly = (rescuer: Entity, downedTarget: Entity) => {
    if (!gameState || isEnemyTurnRunning) return
    const ab = ABILITIES['help_ally']
    if (!ab) return

    if (rescuer.hp <= 0) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${rescuer.name} is Downed and cannot help!`)] } : cur)
      return
    }

    if (rescuer.id === downedTarget.id) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${rescuer.name} cannot use Help on themselves! A friendly conscious ally must initiate Help.`)] } : cur)
      return
    }

    if (gameState.combat.active) {
      if (!isEntityInActiveBlock(gameState, rescuer.id)) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ It is not ${rescuer.name}'s turn in initiative!`)] } : cur)
        return
      }
      const res = gameState.combat.combatantResources?.[rescuer.id]
      const actionAvail = res ? (res.actionAvailable || Boolean(res.extraActionAvailable)) : gameState.combat.actionAvailable
      if (!actionAvail) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${rescuer.name} has already spent their Action this turn! (Help requires 1 Action)`)] } : cur)
        return
      }

      if (!isWithinAbilityRange(rescuer, downedTarget, ab)) {
        const dist = chebyshev(rescuer, downedTarget)
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${rescuer.name} must move adjacent to ${downedTarget.name} (within 5 ft) to use Help! (${dist * 5} ft away)`)] } : cur)
        return
      }
    }

    executeAbility(rescuer, ab, downedTarget)
  }

  const handleUseItem = (itemName: string, targetId?: string, initiatorId?: string) => {
    if (!gameState) return
    const nextState = clone(gameState)
    const res = useInventoryItem(nextState, itemName, targetId, initiatorId)
    if (!res.success) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${res.message}`)] } : cur)
      return
    }

    soundFX.playHeal()
    if (res.target && res.amount && res.amount > 0) {
      rendererRef.current?.spawnFloatingText(res.target.x, res.target.z, `+${res.amount} HP`, '#2ecc71')
    }

    setGameState(nextState)
    gameStateRef.current = nextState
  }

  const handleShortRest = () => {
    if (!gameState) return
    if (gameState.combat.active) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', '⚠️ Cannot rest while actively engaged in combat!')] } : cur)
      return
    }

    const nextState = clone(gameState)
    const res = performShortRest(nextState)
    if (!res.success) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${res.message}`)] } : cur)
      return
    }

    soundFX.playHeal()
    for (const [mid, amount] of Object.entries(res.healed)) {
      if (amount > 0) {
        const ent = nextState.entities[mid]
        if (ent) rendererRef.current?.spawnFloatingText(ent.x, ent.z, `+${amount} HP (Rest)`, '#38bdf8')
      }
    }

    setGameState(nextState)
    gameStateRef.current = nextState
    triggerCompanionBanter(nextState, 'rest', 450)
    autoSaveAdventure(nextState)
  }

  const handleLongRest = () => {
    if (!gameState) return
    if (gameState.combat.active) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', '⚠️ Cannot rest while actively engaged in combat!')] } : cur)
      return
    }

    if (!gameState.scene?.isCamp) {
      soundFX.playClick()
      setGameState((cur) => cur ? {
        ...cur,
        log: [...cur.log, makeLog('system', '⛺ **Camp Required for Long Rest!**\n\nA full 8-hour Long Rest requires the safety of Camp Sanctuary. Use the **⛺ Camp** button above to make camp before resting for the night.')]
      } : cur)
      return
    }

    const nextState = clone(gameState)
    const res = performLongRest(nextState)
    if (!res.success) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${res.message}`)] } : cur)
      return
    }

    soundFX.playLevelUp()
    for (const mid of nextState.partyIds) {
      const ent = nextState.entities[mid]
      if (ent) rendererRef.current?.spawnFloatingText(ent.x, ent.z, '🛌 Full HP & Restored!', '#c084fc')
    }

    nextState.log.push(
      makeLog(
        'dm',
        `🌙 **Long Rest (8 Hours)**\n\nThe campfire embers crackle softly as darkness drapes across the haven. Watches are kept under the glittering stars. Wounds are tended, weapons honed, and magical reserves replenished.\n\nDawn breaks over the tree canopy, bathing the grove in warm morning light.\n\n✨ **All Hit Points, spell slots, and tactical abilities are fully replenished!**\n\n***\n\n### What do you do?\n* **[Freeform Action]** *Confer with your companions before heading out.*\n* **[Freeform Action]** *Check party equipment at the Camp Stash.*\n* **[Travel]** *Leave Camp and venture forth.*`,
        { speaker: 'Dungeon Master' }
      )
    )

    setGameState(nextState)
    gameStateRef.current = nextState
    triggerCompanionBanter(nextState, 'rest', 450)
    autoSaveAdventure(nextState)
  }

  const handleGoToCamp = (baseState?: GameState) => {
    const cur = baseState || gameState
    if (!cur) return
    if (cur.combat.active && !baseState) {
      openFleeCombatModal()
      return
    }
    if (cur.scene?.isCamp) {
      return
    }
    clearPostCombatNarrationTimer()

    const nextState = clone(cur)
    const prevSceneName = nextState.scene?.name || 'the dungeon'
    const originTheme = (nextState.scene?.theme || 'forest') as Theme
    nextState.preCampSceneId = nextState.scene?.id

    const prePos: Record<string, { x: number; z: number }> = {}
    for (const pid of nextState.partyIds) {
      const ent = nextState.entities[pid]
      if (ent) prePos[pid] = { x: ent.x, z: ent.z }
    }
    nextState.preCampPositions = prePos

    const campScene = buildCampBlueprint(originTheme)
    enterScene(nextState, campScene)
    awardedEnemyIdsRef.current.clear()
    setTargetingAbilityId(null)
    rendererRef.current?.hideTargetingRange()
    rendererRef.current?.hideMovementRange()

    const hearthItem = campScene.interactables?.find((i) => i.id === 'camp_campfire')
    const hearthLabel = hearthItem?.name || 'the central hearth'

    nextState.log.push(
      makeLog(
        'dm',
        buildZoneArrivalMessage(nextState, campScene, {
          mode: 'camp',
          fromSceneName: prevSceneName,
          hearthLabel,
        }),
        { speaker: 'Dungeon Master', ...sceneLogMeta(nextState) }
      )
    )
    updateZoneSummary(nextState, campScene)

    soundFX.playTurnStart()
    setGameState(nextState)
    gameStateRef.current = nextState
    triggerCompanionBanter(nextState, 'rest', 450)
    autoSaveAdventure(nextState)
  }

  const handleLeaveCamp = () => {
    if (!gameState || !gameState.scene?.isCamp) return

    const nextState = clone(gameState)
    const targetSceneId = nextState.preCampSceneId
    const targetScene = (targetSceneId && nextState.scenes?.[targetSceneId]) ||
      Object.values(nextState.scenes || {}).find((s) => !s.isCamp)

    if (!targetScene) {
      soundFX.playClick()
      setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', '⚠️ No previous location recorded to return to.')] } : cur)
      return
    }

    enterScene(nextState, targetScene)
    if (nextState.preCampPositions) {
      for (const [pid, pos] of Object.entries(nextState.preCampPositions)) {
        if (nextState.entities[pid] && pos) {
          nextState.entities[pid].x = pos.x
          nextState.entities[pid].z = pos.z
        }
      }
    }
    delete nextState.preCampSceneId
    delete nextState.preCampPositions

    awardedEnemyIdsRef.current.clear()
    setTargetingAbilityId(null)
    rendererRef.current?.hideTargetingRange()
    rendererRef.current?.hideMovementRange()

    nextState.log.push(
      makeLog(
        'dm',
        buildZoneArrivalMessage(nextState, targetScene, {
          mode: 'leave_camp',
        }),
        { speaker: 'Dungeon Master', ...sceneLogMeta(nextState) }
      )
    )
    updateZoneSummary(nextState, targetScene)

    soundFX.playLevelUp()
    setGameState(nextState)
    gameStateRef.current = nextState
    triggerCompanionBanter(nextState, 'rest', 450)
    autoSaveAdventure(nextState)
  }

  const openFleeCombatModal = () => {
    const curState = gameStateRef.current || gameState
    if (!curState || !curState.combat.active) return
    const actor = currentActor(curState, selectedEntityIdRef.current || selectedEntityId)
    if (!actor || actor.faction !== 'party' || !isEntityInActiveBlock(curState, actor.id) || isEnemyTurnRunning) {
      soundFX.playClick()
      const next = clone(curState)
      next.log.push(makeLog('system', '⚠️ Wait for a party member’s turn in initiative to attempt a Tactical Retreat!'))
      setGameState(next)
      gameStateRef.current = next
      return
    }
    soundFX.playClick()
    setShowFleeModal(true)
  }

  const finalizeSuccessfulCombatEscape = (
    nextState: GameState,
    actor: Entity,
    destination: 'previous_scene' | 'camp',
    destinationSceneId?: string,
    previousSceneId?: string
  ) => {
    // Downed companions are carried out and stabilized at 1 HP
    for (const pid of nextState.partyIds) {
      const hero = nextState.entities[pid]
      if (hero && hero.hp <= 0) {
        hero.hp = 1
        hero.deathSaves = { successes: 0, failures: 0, stabilized: true, dead: false }
        nextState.log.push(
          makeLog(
            'system',
            `🤝 **Companion Rescued!** Wounded ${hero.name} was carried to safety by the fellowship (stabilized at 1 HP).`
          )
        )
      }
    }

    // Clear combat state and visual indicators
    clearPostCombatNarrationTimer()
    nextState.combat.active = false
    awardedEnemyIdsRef.current.clear()
    setTargetingAbilityId(null)
    rendererRef.current?.hideTargetingRange()
    rendererRef.current?.hideMovementRange()
    rendererRef.current?.hidePath()

    const currentSceneName = nextState.scene?.name || 'the battlefield'

    if (destination === 'camp') {
      soundFX.playVanish()
      nextState.log.push(
        makeLog(
          'combat',
          `🏃💨 **Tactical Retreat!** ${actor.name} and the party broke away from battle in **${currentSceneName}** and retreated to **Camp Sanctuary**!`
        )
      )
      handleGoToCamp(nextState)
    } else {
      const targetScene =
        (destinationSceneId && nextState.scenes?.[destinationSceneId]) ||
        (previousSceneId && nextState.scenes?.[previousSceneId]) ||
        Object.values(nextState.scenes || {}).find(
          (s) => !s.isCamp && s.id !== nextState.scene?.id && s.name.toLowerCase().trim() !== currentSceneName.toLowerCase().trim()
        )

      if (targetScene) {
        soundFX.playVanish()
        enterScene(nextState, targetScene)
        nextState.log.push(
          makeLog(
            'combat',
            `🏃💨 **Tactical Retreat!** ${actor.name} leads the party in a desperate retreat from **${currentSceneName}**, falling back through the threshold into **${targetScene.name}**!`
          )
        )
        rendererRef.current?.spawnFloatingText(actor.x, actor.z, '🏃 ESCAPED!', '#38bdf8')
        soundFX.playTurnStart()
        setGameState(nextState)
        gameStateRef.current = nextState
        autoSaveAdventure(nextState)
      } else {
        soundFX.playVanish()
        nextState.log.push(
          makeLog(
            'combat',
            `🏃💨 **Tactical Retreat!** The party fell back from **${currentSceneName}** into **Camp Sanctuary** to catch their breath.`
          )
        )
        handleGoToCamp(nextState)
      }
    }

    // Trigger AI DM narration describing the tense retreat
    sendDMRequest({
      kind: 'narrate',
      message: `[Tactical Retreat: The fellowship has successfully disengaged and fled from combat in "${currentSceneName}" back to safety. Please narrate their breathless escape, tending to wounded companions, and the unresolved danger left behind.]`,
      actorId: actor.id,
      state: gameStateRef.current || nextState,
    })
  }

  const handleExecuteCombatEscape = async (
    destination: 'previous_scene' | 'camp',
    destinationSceneId?: string
  ) => {
    const curState = gameStateRef.current || gameState
    if (!curState || !curState.combat.active) return

    const actor = currentActor(curState, selectedEntityIdRef.current || selectedEntityId) || curState.entities[curState.leaderId]
    if (!actor || actor.faction !== 'party') return

    setShowFleeModal(false)

    // 1. Assess escape legality, spend 1 Action, resolve melee Opportunity Attacks, and roll vs Escape DC
    const nextState = clone(curState)
    const assessment = assessCombatEscape(nextState, actor.id)
    if (!assessment.canFlee) {
      soundFX.playClick()
      nextState.log.push(makeLog('system', `⚠️ ${assessment.reason || 'Cannot attempt a Tactical Retreat right now.'}`))
      setGameState(nextState)
      gameStateRef.current = nextState
      return
    }

    const preRoll =
      assessment.livingFoes.length > 0
        ? rollCheck(
          nextState.entities[actor.id],
          'agility',
          assessment.escapeDc,
          'Tactical Retreat',
          assessment.escapeAdvantage
        )
        : undefined

    const attempt = attemptCombatEscape(nextState, actor.id, {
      scene: nextState.scene || undefined,
      preRolledCheck: preRoll,
    })

    if (!attempt.allowed) {
      soundFX.playClick()
      nextState.log.push(makeLog('system', `⚠️ ${attempt.reason || 'Cannot attempt a Tactical Retreat right now.'}`))
      setGameState(nextState)
      gameStateRef.current = nextState
      return
    }

    for (const line of attempt.opportunity.lines) {
      pushCombatLog(nextState, line)
    }

    if (attempt.opportunity.damageDealt > 0) {
      soundFX.playCriticalHit()
      rendererRef.current?.playHitFlinch(actor.id, { x: actor.x, z: actor.z })
      rendererRef.current?.spawnFloatingText(actor.x, actor.z, `-${attempt.opportunity.damageDealt} HP`, '#ef4444')
    }

    // If opportunity attack downed the hero, Action is spent and escape fails immediately
    if (attempt.knockedDown) {
      soundFX.playClick()
      pushCombatLog(
        nextState,
        `💀 **Escape Thwarted!** ${actor.name} was struck down while attempting to flee and collapses unconscious!`
      )
      setGameState(nextState)
      gameStateRef.current = nextState
      autoSaveAdventure(nextState)
      return
    }

    // If uncontested (0 living hostiles), complete retreat immediately
    if (!attempt.roll) {
      finalizeSuccessfulCombatEscape(
        nextState,
        nextState.entities[actor.id] || actor,
        destination,
        destinationSceneId,
        assessment.previousSceneId
      )
      return
    }

    // Commit Action spent + any opportunity damage, then show d20 Escape Check roll in DiceRollModal
    setGameState(nextState)
    gameStateRef.current = nextState
    pendingRollRef.current = {
      entity: clone(nextState.entities[actor.id] || actor),
      attr: 'agility',
      dc: assessment.escapeDc,
      label: 'Tactical Retreat',
      actionContext: `Tactical Retreat (${destination === 'camp' ? 'Camp Sanctuary' : assessment.previousSceneName || 'Previous Area'})`,
      roll: attempt.roll,
      usedInspiration: false,
      retreat: {
        destination,
        destinationSceneId,
        previousSceneId: assessment.previousSceneId,
      },
    }
    soundFX.playDiceRoll()
    setActiveRoll(attempt.roll)
  }

  const handleSwapPartyMember = (benchId: string, activateId: string) => {
    if (!gameState) return
    const nextState = clone(gameState)
    const res = swapPartyAndCampMember(nextState, benchId, activateId)
    if (res.success) {
      soundFX.playClick()
      nextState.log.push(makeLog('system', res.message))
      autoSaveAdventure(nextState)
      setGameState(nextState)
      gameStateRef.current = nextState
    }
  }

  const handleSendToCamp = (memberId: string) => {
    if (!gameState) return
    const nextState = clone(gameState)
    const res = sendActiveMemberToCamp(nextState, memberId)
    if (res.success) {
      soundFX.playClick()
      nextState.log.push(makeLog('system', res.message))
      autoSaveAdventure(nextState)
      setGameState(nextState)
      gameStateRef.current = nextState
    }
  }

  const handleBringToParty = (campId: string) => {
    if (!gameState) return
    const nextState = clone(gameState)
    const res = bringCampCompanionToActive(nextState, campId)
    if (res.success) {
      soundFX.playClick()
      nextState.log.push(makeLog('system', res.message))
      autoSaveAdventure(nextState)
      setGameState(nextState)
      gameStateRef.current = nextState
    }
  }

  const handleRecruitCompanion = (name: string, role?: string) => {
    if (!gameState) return
    const nextState = clone(gameState)
    const fxLines = applyEffect(nextState, {
      type: 'recruit_npc',
      npcName: name,
    })
    soundFX.playTurnStart()
    for (const l of fxLines) {
      nextState.log.push(makeLog('system', l))
    }
    const cleanTarget = name.toLowerCase().replace(/[*_~`#[\]()!✦]/g, '').replace(/^the\s+/, '').trim()
    const companion =
      (cleanTarget
        ? Object.values(nextState.entities).find(
          (e) => e.faction === 'party' && e.name.toLowerCase().replace(/^the\s+/, '').trim().includes(cleanTarget)
        )
        : null) || Object.values(nextState.entities).find((e) => e.faction === 'party' && e.id.includes('recruited'))
    if (companion && nextState.partyIds.includes(companion.id)) {
      rendererRef.current?.spawnFloatingText(companion.x, companion.z, '🎉 RECRUITED!', '#2ecc71')
    }
    autoSaveAdventure(nextState)
    setGameState(nextState)
    gameStateRef.current = nextState
  }

  const handleKickCompanion = (memberId: string) => {
    if (!gameState) return
    const nextState = clone(gameState)
    const res = dismissCompanion(nextState, memberId)
    if (res.success) {
      soundFX.playClick()
      nextState.log.push(makeLog('system', res.message))
      autoSaveAdventure(nextState)
      setGameState(nextState)
      gameStateRef.current = nextState
    } else {
      soundFX.playClick()
      nextState.log.push(makeLog('system', `⚠️ ${res.message}`))
      setGameState(nextState)
      gameStateRef.current = nextState
    }
  }

  const handleTravelToScene = (theme: Theme, name: string, description: string) => {
    if (!gameState) return
    const nextState = clone(gameState)
    const norm = name.toLowerCase().trim()
    const retained =
      nextState.scenes?.[norm] ||
      Object.values(nextState.scenes || {}).find((s) => s.name.toLowerCase().trim() === norm)

    const partyEntities = (nextState.partyIds || []).map((id: string) => nextState.entities[id]).filter((e): e is Entity => Boolean(e))
    const partyLevel = partyEntities.length > 0 ? Math.max(...partyEntities.map((e: Entity) => e.level || 1)) : 1
    const isBossDest = /(boss|sanctum|throne|overlord|lair|convergence)/i.test(name)
    const targetDiff: Difficulty = isBossDest ? 'boss' : partyLevel >= 5 ? 'hard' : 'medium'

    const targetScene =
      retained ||
      generateScene(
        defaultSpec(theme, name, description, targetDiff, partyLevel, name)
      )
    enterScene(nextState, targetScene)
    awardedEnemyIdsRef.current.clear()
    setTargetingAbilityId(null)
    rendererRef.current?.hideTargetingRange()
    rendererRef.current?.hideMovementRange()

    const isReturn = Boolean(retained)
    const logHeader = isReturn ? '🚶 **Return to Known Grounds**' : '🚶 **Fast Travel**'
    const logBody = isReturn
      ? `The party journeys back to **${targetScene.name}**. Everything remains just as you left it.\n\n${targetScene.description}`
      : `The party journeys across the map and arrives at **${targetScene.name}**!\n\n${targetScene.description}`

    nextState.log.push(
      makeLog(
        'dm',
        buildZoneArrivalMessage(nextState, targetScene, {
          mode: 'travel',
          header: logHeader,
          body: logBody,
        }),
        { speaker: 'Dungeon Master', ...sceneLogMeta(nextState) }
      )
    )
    updateZoneSummary(nextState, targetScene)
    if (!isReturn) {
      handleAwardXp(35, `Explored ${targetScene.name}`)
    }
    setShowWorldMap(false)
    setGameState(nextState)
    gameStateRef.current = nextState
    autoSaveAdventure(nextState)
    soundFX.playLevelUp()
  }

  const handleArchitectRealm = (prompt: string) => {
    handleSendFreeformAction(`I journey to an uncharted realm: ${prompt}`, false)
  }

  const handleTalkToCompanion = (companion: Entity, topic: string) => {
    handleSendFreeformAction(`I speak with ${companion.name} at camp: "${topic}"`, true)
  }

  const handleTogglePartyGroupAll = () => {
    soundFX.playClick()
    setGameState((cur) => {
      if (!cur) return cur
      const next = clone(cur)
      const nowGrouped = togglePartyGroupAll(next)
      gameStateRef.current = next
      const leader = next.entities[next.leaderId] || party(next)[0]
      if (leader) {
        rendererRef.current?.spawnFloatingText(
          leader.x,
          leader.z,
          nowGrouped ? '🔗 ALL GROUPED' : '⛓️‍💥 UNGROUPED (SOLO)',
          nowGrouped ? '#38bdf8' : '#fbbf24'
        )
      }
      return next
    })
  }

  const handleSetMemberGroup = (memberId: string, group: string) => {
    soundFX.playClick()
    setGameState((cur) => {
      if (!cur) return cur
      const next = clone(cur)
      setPartyMemberGroup(next, memberId, group)
      gameStateRef.current = next
      const ent = next.entities[memberId]
      if (ent) {
        const label = group === 'solo' ? '⛓️‍💥 SOLO' : group === 'group2' ? '🟢 GROUP 2' : '🔵 GROUP 1'
        rendererRef.current?.spawnFloatingText(
          ent.x,
          ent.z,
          label,
          group === 'solo' ? '#94a3b8' : group === 'group2' ? '#10b981' : '#38bdf8'
        )
      }
      return next
    })
  }

  // Keyboard Spacebar shortcut for End Turn / Toggle Combat Mode & Esc to cancel targeting
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.code === 'Space') {
        e.preventDefault()
        if (gameState?.combat.active) {
          const actor = currentActor(gameState, selectedEntityId)
          if (actor && actor.faction === 'party' && !isEnemyTurnRunning) {
            endTurn()
          }
        } else {
          toggleTurnBasedMode()
        }
      } else if (e.code === 'Escape') {
        if (targetingAbilityId) {
          e.preventDefault()
          setTargetingAbilityId(null)
          rendererRef.current?.hideTargetingRange()
          soundFX.playClick()
        } else if (showQuestJournal) {
          e.preventDefault()
          setShowQuestJournal(false)
          soundFX.playClick()
        }
      } else if (e.code === 'KeyJ' || e.key === 'j' || e.key === 'J') {
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          setShowQuestJournal((prev) => !prev)
          soundFX.playClick()
        }
      } else if (e.code === 'KeyG' || e.key === 'g' || e.key === 'G') {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && gameState && !gameState.combat.active) {
          e.preventDefault()
          handleTogglePartyGroupAll()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [gameState, selectedEntityId, targetingAbilityId, isEnemyTurnRunning, showQuestJournal])

  const handleSendFreeformAction = async (text: string, isFreeCheck = false, explicitKind?: DMRequest['kind']) => {
    if (!gameState || isLoadingDM) return
    if (gameState.combat.active) {
      soundFX.playClick()
      return
    }
    const actor = currentActor(gameState, selectedEntityId) || gameState.entities[gameState.leaderId]
    if (!actor) return

    // Clean up empty, asterisk, or stage direction text
    const cleanActionPrompt =
      !text || text.trim() === '*' || /adjudicate/i.test(text)
        ? 'What happens next? Describe what I see.'
        : text.trim()

    // Freeform Combat Escape / Retreat Detection
    const isEscapeIntent = /\b(flee|fleeing|retreat|retreating|run away|escape|fall back|break engagement|run for the exit)\b/i.test(cleanActionPrompt)
    if (gameState.combat.active && isEscapeIntent) {
      openFleeCombatModal()
      return
    }

    // In Combat: Check turn, action availability, and tabletop physicality/range
    const isPureDialogue = /^(?:call out|shout|yell|speak|tell|taunt|say|whisper)\b/i.test(cleanActionPrompt) &&
      !/\b(attack|strike|hit|shoot|cast|bash|slash|smash|cleave|stab|fire|throw|shove)\b/i.test(cleanActionPrompt)

    if (gameState.combat.active) {
      if (!isEntityInActiveBlock(gameState, actor.id)) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ It is not ${actor.name}'s turn in initiative!`)] } : cur)
        return
      }

      const res = gameState.combat.combatantResources?.[actor.id]
      if (res?.turnEnded) {
        soundFX.playClick()
        setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has already ended their turn!`)] } : cur)
        return
      }

      if (!isFreeCheck && !isPureDialogue) {
        const actionAvail = res ? res.actionAvailable : gameState.combat.actionAvailable
        if (!actionAvail) {
          soundFX.playClick()
          setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ ${actor.name} has already spent their Action this turn! Freeform attacks and actions require 1 Action point in initiative.`)] } : cur)
          return
        }
      }

      // Natural language skill check detection: "Arcana roll", "investigation check", "perception roll"
      if (!isFreeCheck) {
        const detected = detectCheckPrompt(cleanActionPrompt)
        if (detected) {
          handleRollCheck(actor, detected.attr, detected.dc, detected.label, cleanActionPrompt)
          return
        }
      }

      // TABLETOP PHYSICALITY & RANGE CHECK FOR COMBAT ATTACKS / STRIKES
      const isAttackIntent = /\b(attack|strike|hit|swing|bring.*down|slash|smash|bash|cleave|stab|shoot|cast|fire|thrust|crush|slam|flurry of blows|unarmed strike|shield bash|warhammer|sword|hammer|blade|axe|bow|crossbow|dagger|mace)\b/i.test(cleanActionPrompt)

      if (isAttackIntent) {
        const livingHostiles = Object.values(gameState.entities).filter(
          (e) => (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile')) && e.hp > 0
        )

        if (livingHostiles.length > 0) {
          const pLower = cleanActionPrompt.toLowerCase()
          let targetEnemy = livingHostiles.find((e) => {
            const name = e.name.toLowerCase()
            if (pLower.includes(name)) return true
            const parts = name.split(/\s+/).filter((w) => w.length > 3)
            return parts.some((part) => pLower.includes(part))
          })

          if (!targetEnemy && selectedEntityId) {
            const sel = gameState.entities[selectedEntityId]
            if (sel && livingHostiles.some((h) => h.id === sel.id)) {
              targetEnemy = sel
            }
          }

          if (!targetEnemy) {
            targetEnemy = [...livingHostiles].sort((a, b) => {
              const da = Math.hypot(a.x - actor.x, a.z - actor.z)
              const db = Math.hypot(b.x - actor.x, b.z - actor.z)
              return da - db
            })[0]
          }

          if (targetEnemy) {
            const isRanged = /\b(shoot|bow|crossbow|shortbow|longbow|arrow|javelin|fireball|ray|bolt|magic missile|sling)\b/i.test(cleanActionPrompt)
            const maxRangeCells = isRanged ? 6 : 1
            const curDistChebyshev = Math.max(Math.abs(actor.x - targetEnemy.x), Math.abs(actor.z - targetEnemy.z))
            const isInRange = isRanged ? (curDistChebyshev <= maxRangeCells) : (curDistChebyshev <= 1)

            if (!isInRange) {
              const availableMovement = res?.movementLeft ?? gameState.combat.movementLeft ?? 0
              if (!gameState.scene) {
                soundFX.playClick()
                setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Out of Range! ${actor.name} cannot reach ${targetEnemy!.name}.`)] } : cur)
                return
              }

              const grid = buildGrid(gameState.scene, { entities: Object.values(gameState.entities), ignore: [actor.id] })
              const uncappedField = flood(grid, { x: actor.x, z: actor.z })
              const reachableAdj = adjacentReachable(grid, uncappedField, { x: targetEnemy.x, z: targetEnemy.z }, maxRangeCells)

              if (reachableAdj.length === 0) {
                soundFX.playClick()
                rendererRef.current?.spawnFloatingText(actor.x, actor.z, '⚠️ CANNOT REACH', '#ef4444')
                setGameState((cur) => cur ? { ...cur, log: [...cur.log, makeLog('system', `⚠️ Cannot Reach! ${actor.name} has no walkable path to ${targetEnemy!.name} through obstacles.`)] } : cur)
                return
              }

              const bestDest = reachableAdj[0]
              const approachPath = pathTo(grid, uncappedField, bestDest)
              const neededSteps = approachPath ? approachPath.length : 999

              if (availableMovement < neededSteps) {
                soundFX.playClick()
                rendererRef.current?.spawnFloatingText(actor.x, actor.z, '⚠️ OUT OF RANGE', '#ef4444')
                setGameState((cur) => cur ? {
                  ...cur,
                  log: [
                    ...cur.log,
                    makeLog(
                      'system',
                      `⚠️ Out of Range! ${actor.name} cannot reach ${targetEnemy!.name} (Distance: ${Math.round(curDistChebyshev * 5)}ft, Reach: ${maxRangeCells * 5}ft, Movement Remaining: ${availableMovement * 5}ft, Needed: ${neededSteps * 5}ft). Move closer on your next turn or use a ranged ability!`
                    )
                  ]
                } : cur)
                return
              }

              // SUFFICIENT MOVEMENT: Auto-approach the target!
              const moveState = clone(gameState)
              if (!moveState.combat.combatantResources) moveState.combat.combatantResources = {}

              let currentPt = { x: actor.x, z: actor.z }
              const walkedPoints: GridPoint[] = [{ ...currentPt }]
              let stepsTaken = 0
              let moverFell = false

              for (const nextPt of (approachPath || [])) {
                if (canProvokeOpportunityAttack(moveState.entities[actor.id])) {
                  for (const foe of livingHostiles) {
                    const foeRes = moveState.combat.combatantResources[foe.id]
                    if (
                      isLeavingMeleeReach(foe, currentPt, nextPt) &&
                      canReactorOpportunityAttack(foe, foeRes)
                    ) {
                      if (foeRes) foeRes.reactionAvailable = false
                      const oppRes = resolveOpportunityAttack(foe, moveState.entities[actor.id], {
                        scene: moveState.scene || undefined
                      })
                      for (const fx of oppRes.outcome.effects) {
                        applyEffect(moveState, fx)
                        if (fx.type === 'damage') {
                          rendererRef.current?.spawnFloatingText(currentPt.x, currentPt.z, `⚡ OPP ATK -${fx.amount}`, '#ef4444')
                          soundFX.playSwordSlash()
                        }
                      }
                      for (const l of oppRes.outcome.lines) {
                        pushCombatLog(moveState, l, oppRes.outcome.rolls[0])
                      }
                      if (oppRes.moverFell) {
                        moverFell = true
                        rendererRef.current?.spawnFloatingText(currentPt.x, currentPt.z, '💀 DOWNED!', '#ef4444')
                        pushCombatLog(
                          moveState,
                          `🛑 **Movement Interrupted!** ${actor.name} collapses at (${currentPt.x}, ${currentPt.z}) and cannot complete their charge!`
                        )
                        break
                      }
                    }
                  }
                }
                if (moverFell) break
                currentPt = nextPt
                walkedPoints.push(nextPt)
                stepsTaken++
              }

              const finalPoint = currentPt
              const remainingBudget = Math.max(0, availableMovement - stepsTaken)
              const updatedRes = moveState.combat.combatantResources[actor.id] || {
                actionAvailable: true,
                bonusAvailable: true,
                movementLeft: remainingBudget,
                turnEnded: false,
              }
              updatedRes.movementLeft = remainingBudget
              moveState.combat.combatantResources[actor.id] = updatedRes
              moveState.combat.movementLeft = remainingBudget

              rendererRef.current?.animatePath(actor.id, walkedPoints)
              moveState.entities[actor.id].x = finalPoint.x
              moveState.entities[actor.id].z = finalPoint.z

              moveState.log.push(
                makeLog(
                  'combat',
                  `🏃 **${actor.name}** advances ${stepsTaken * 5}ft to (${finalPoint.x}, ${finalPoint.z}) to engage **${targetEnemy.name}**!`,
                  sceneLogMeta(moveState)
                )
              )

              if (moverFell) {
                tagLogsWithCurrentScene(moveState)
                updateZoneSummary(moveState)
                setGameState(moveState)
                gameStateRef.current = moveState
                return
              }

              // Spend action point
              if (!isPureDialogue) {
                updatedRes.actionAvailable = false
                moveState.combat.actionAvailable = false
              }

              lockSceneLogChoices(moveState, moveState.scene?.id)
              moveState.log.push(makeLog('player', cleanActionPrompt, { speaker: actor.name, ...sceneLogMeta(moveState) }))
              tagLogsWithCurrentScene(moveState)
              updateZoneSummary(moveState)
              setGameState(moveState)
              gameStateRef.current = moveState

              await sendDMRequest({
                kind: 'action',
                message: cleanActionPrompt,
                actorId: actor.id,
                state: moveState,
              })
              return
            }
          }
        }
      }
    }

    // Natural language skill check detection for non-combat
    if (!gameState.combat.active && !isFreeCheck) {
      const detected = detectCheckPrompt(cleanActionPrompt)
      if (detected) {
        handleRollCheck(actor, detected.attr, detected.dc, detected.label, cleanActionPrompt)
        return
      }
    }

    const next = clone(gameState)
    if (!isFreeCheck && !isPureDialogue && next.combat.active) {
      if (!next.combat.combatantResources) next.combat.combatantResources = {}
      const res = next.combat.combatantResources[actor.id] || {
        actionAvailable: true,
        bonusAvailable: true,
        movementLeft: next.combat.movementLeft,
        turnEnded: false,
      }
      res.actionAvailable = false
      next.combat.combatantResources[actor.id] = res
      next.combat.actionAvailable = false
    }

    lockSceneLogChoices(next, next.scene?.id)
    next.log.push(makeLog('player', cleanActionPrompt, { speaker: actor.name, ...sceneLogMeta(next) }))
    updateZoneSummary(next)
    setGameState(next)
    gameStateRef.current = next

    const requestKind: DMRequest['kind'] =
      explicitKind ||
      (!next.combat.active &&
        !isFreeCheck &&
        isExplicitTravelAction({ kind: 'action', message: cleanActionPrompt, actorId: actor.id, state: next })
        ? 'travel'
        : 'action')

    await sendDMRequest({
      kind: requestKind,
      message: cleanActionPrompt,
      actorId: actor.id,
      state: next,
    })
  }

  const handleRollCheck = (
    entity: Entity,
    attr: Attribute,
    customDc?: number,
    customLabel?: string,
    actionContext?: string,
    hasAdvantage = false
  ) => {
    if (!gameState) return
    if (gameState.combat.active) {
      soundFX.playClick()
      return
    }

    const attrInfo = ATTRIBUTE_LABELS[attr] || { name: attr, icon: '🎲' }
    const baseLabel = customLabel || `${attrInfo.name} Check`
    const label = hasAdvantage ? `${baseLabel} (Advantage)` : baseLabel

    // Parse DC from latest DM prompt if not explicitly passed
    let dc = customDc
    if (!dc) {
      const lastDmMsg = [...gameState.log].reverse().find((l) => l.kind === 'dm')?.text || ''
      const dcMatch = lastDmMsg.match(/\bDC\s*(\d{1,2})\b/i)
      dc = dcMatch ? parseInt(dcMatch[1], 10) : 12
    }

    let roll = rollCheck(entity, attr, dc, label)
    if (hasAdvantage) {
      const alt = rollCheck(entity, attr, dc, label)
      if (alt.total > roll.total) roll = alt
    }
    pendingRollRef.current = {
      entity,
      attr,
      dc,
      label,
      actionContext,
      roll,
      usedInspiration: false,
    }
    soundFX.playDiceRoll()
    setActiveRoll(roll)
  }

  const handleConfirmRoll = (finalRollFromModal?: RollRecord) => {
    const pending = pendingRollRef.current
    setActiveRoll(null)
    pendingRollRef.current = null

    if (!pending || !gameStateRef.current) return

    const finalRoll = finalRollFromModal || pending.roll
    const entity = pending.entity
    const label = pending.label
    const actionContext = pending.actionContext
    const usedInspiration = pending.usedInspiration

    const d20 = finalRoll.dice[0] ?? finalRoll.total
    const outcomeIcon = finalRoll.success ? '✅' : '❌'
    const statusText = finalRoll.success ? 'Success' : 'Failure'
    const modVal = finalRoll.modifier || 0
    const modStr = modVal >= 0 ? `+ ${modVal}` : `- ${Math.abs(modVal)}`
    const inspiredTag = usedInspiration ? ' [Heroic Inspiration]' : ''
    const logText = `🎲 **${entity.name}** rolled **${label}**${inspiredTag}: ${d20} ${modStr} = **${finalRoll.total}** vs DC ${finalRoll.dc} (${outcomeIcon} ${statusText})`

    const cur = gameStateRef.current
    const next = clone(cur)
    lockSceneLogChoices(next, next.scene?.id)

    if (next.combat.active) {
      if (!next.combat.combatantResources) next.combat.combatantResources = {}
      const res = next.combat.combatantResources[entity.id] || {
        actionAvailable: true,
        bonusAvailable: true,
        movementLeft: next.combat.movementLeft,
        turnEnded: false,
      }
      const isPureDialogue = actionContext && /^(?:call out|shout|yell|speak|tell|taunt|say|whisper)\b/i.test(actionContext)
      if (!isPureDialogue) {
        res.actionAvailable = false
        next.combat.actionAvailable = false
      }
      next.combat.combatantResources[entity.id] = res
    }

    if (usedInspiration) {
      next.log.push(
        makeLog(
          'system',
          `✨ **Heroic Inspiration Invoked!** ${entity.name} spent 1 Heroic Inspiration to reroll with advantage (${next.inspiration ?? 0}/4 remaining).`,
          sceneLogMeta(next)
        )
      )
    }

    if (finalRoll.critical) {
      next.inspiration = Math.min(4, (next.inspiration ?? 1) + 1)
      next.log.push(
        makeLog(
          'system',
          `✨ **Heroic Inspiration Gained!** ${entity.name}'s Natural 20 inspires the party (${next.inspiration}/4 Inspiration).`,
          sceneLogMeta(next)
        )
      )
    }

    next.log.push(makeLog('roll', logText, { speaker: entity.name, roll: finalRoll, ...sceneLogMeta(next) }))
    updateZoneSummary(next)
    setGameState(next)
    gameStateRef.current = next

    if (pending.retreat) {
      const liveRetreatActor = next.entities[entity.id] || entity
      if (finalRoll.success) {
        finalizeSuccessfulCombatEscape(
          next,
          liveRetreatActor,
          pending.retreat.destination,
          pending.retreat.destinationSceneId,
          pending.retreat.previousSceneId
        )
      } else {
        soundFX.playClick()
        rendererRef.current?.spawnFloatingText(liveRetreatActor.x, liveRetreatActor.z, '🚫 ESCAPE FAILED!', '#ef4444')
        next.log.push(
          makeLog(
            'combat',
            `🚫 **Retreat Thwarted!** ${liveRetreatActor.name} failed the Agility Escape Check (${finalRoll.total} vs DC ${finalRoll.dc})! Hostiles cut off the escape route — combat continues (1 Action spent).`,
            sceneLogMeta(next)
          )
        )
        updateZoneSummary(next)
        setGameState(next)
        gameStateRef.current = next
        autoSaveAdventure(next)
      }
      return
    }

    // Send roll result to the DM ONLY AFTER player has accepted/decided on their roll
    const contextPrompt = actionContext ? ` Context: "${actionContext}".` : ''
    const inspiredNote = usedInspiration ? ' (Heroic Inspiration used with Advantage!)' : ''
    const xpReminder = finalRoll.success ? ' Remember to call award_xp to reward this successful check.' : ''
    const dmActionPrompt = `[Action:${contextPrompt} ${entity.name} rolled a ${finalRoll.total} on their ${label}${inspiredNote} (d20: ${d20} + ${signed(finalRoll.modifier || 0)}, DC ${finalRoll.dc} -> ${statusText.toUpperCase()}). Please narrate the consequence of this check.${xpReminder}]`

    sendDMRequest({
      kind: 'action',
      message: dmActionPrompt,
      actorId: entity.id,
      state: next,
    })
  }

  const handleCancelDMRequest = () => {
    if (dmAbortControllerRef.current) {
      dmAbortControllerRef.current.abort()
      dmAbortControllerRef.current = null
    }
    setIsLoadingDM(false)
    setAiGenerating(false)
  }

  const sendDMRequest = async (req: any) => {
    // If a request was already in flight, abort it first
    if (dmAbortControllerRef.current) {
      dmAbortControllerRef.current.abort()
      dmAbortControllerRef.current = null
    }

    const controller = new AbortController()
    dmAbortControllerRef.current = controller

    // 25-second safety timeout so the UI is NEVER permanently frozen
    const timeoutId = setTimeout(() => {
      if (dmAbortControllerRef.current === controller) {
        controller.abort(new Error('AI_DM_TIMEOUT'))
      }
    }, 25000)

    setIsLoadingDM(true)
    setAiGenerating(true)
    const rateConfig = getAIRateConfig()
    const rateCheck = checkRateLimit()

    const userGemini = getStoredGeminiKey()
    const userOpenAI = getStoredOpenAIKey()
    const serverHasGemini = Boolean(health?.providers?.gemini)
    const serverHasOpenAI = Boolean(health?.providers?.openai)
    const hasKey = Boolean(userGemini || userOpenAI || serverHasGemini || serverHasOpenAI)

    if (!hasKey) {
      clearTimeout(timeoutId)
      if (dmAbortControllerRef.current === controller) dmAbortControllerRef.current = null
      soundFX.playClick()
      setShowSettings(true)
      setGameState((cur) => {
        if (!cur) return cur
        const next = clone(cur)
        next.log.push(
          makeLog(
            'dm',
            `⚠️ **AI Dungeon Master Key Required**\n\nInfinity World requires an active AI Dungeon Master to narrate the adventure and respond to your actions. Please enter your free Google Gemini API key or OpenAI key in Settings (⚙️).`,
            { speaker: 'Dungeon Master', ...sceneLogMeta(next) }
          )
        )
        updateZoneSummary(next)
        return next
      })
      setIsLoadingDM(false)
      setAiGenerating(false)
      return
    }

    let effectiveProvider: AIProviderId = currentProvider

    // Handle pacing cooldown or rate limits
    if (!rateCheck.allowed) {
      if (rateCheck.waitMs && rateCheck.waitMs <= 3000) {
        // Short cooldown pause
        await new Promise((r) => setTimeout(r, rateCheck.waitMs))
      }
    }

    const startTime = Date.now()
    const activeModel = effectiveProvider === 'openai' ? rateConfig.openaiModel : rateConfig.geminiModel
    const curState = gameStateRef.current || gameState
    const resolvedReq = {
      ...req,
      state: req.state || curState,
      geminiModel: rateConfig.geminiModel,
      openaiModel: rateConfig.openaiModel,
    }

    try {
      let data: any = null
      let responseStatus = 200

      // 1. Direct browser client execution for Gemini when user entered their key in browser settings
      // (especially on online deployments like Vercel where the serverless runtime has no Gemini key)
      if (effectiveProvider === 'gemini' && userGemini && !serverHasGemini) {
        try {
          data = await callClientGeminiDM(resolvedReq, userGemini, {
            model: rateConfig.geminiModel,
            maxTokens: rateConfig.maxOutputTokens,
            temperature: rateConfig.temperature,
            signal: controller.signal,
          })
          responseStatus = 200
        } catch (clientErr: any) {
          console.warn('[AI Client] Direct Gemini call failed, trying server proxy /api/chat:', clientErr.message)
        }
      }

      // 2. Server proxy execution via /api/chat if not resolved directly
      if (!data) {
        let res = await fetch('/api/chat', {
          method: 'POST',
          headers: getAIHeaders(),
          signal: controller.signal,
          body: JSON.stringify({
            ...resolvedReq,
            provider: effectiveProvider,
            geminiApiKey: userGemini,
            openaiApiKey: userOpenAI,
          }),
        })

        // Rate limit 429 cross-provider failover
        if (res.status === 429 && rateConfig.autoCrossProviderFailover) {
          const backupProvider: AIProviderId | null =
            effectiveProvider === 'gemini' && (userOpenAI || serverHasOpenAI)
              ? 'openai'
              : effectiveProvider === 'openai' && (userGemini || serverHasGemini)
                ? 'gemini'
                : null

          if (backupProvider) {
            console.warn(`[AI Failover] Status 429 on ${effectiveProvider}. Failing over to ${backupProvider}.`)
            res = await fetch('/api/chat', {
              method: 'POST',
              headers: getAIHeaders(),
              signal: controller.signal,
              body: JSON.stringify({
                ...resolvedReq,
                provider: backupProvider,
                geminiApiKey: userGemini,
                openaiApiKey: userOpenAI,
              }),
            })
            effectiveProvider = backupProvider
          }
        }

        responseStatus = res.status
        try {
          data = await res.json()
        } catch (parseErr) {
          console.warn(`[AI DM Response] Failed to parse JSON (HTTP ${res.status}):`, parseErr)
          data = { error: `Server returned HTTP ${res.status}` }
        }

        // 3. Fallback to direct client-side Gemini if server /api/chat returned an error (504 timeout, 500 serverless error)
        if ((!res.ok || data?.error) && userGemini && effectiveProvider === 'gemini') {
          console.warn(`[AI Failover] /api/chat failed (${res.status} / ${data?.error}). Engaging direct browser Gemini execution!`)
          try {
            data = await callClientGeminiDM(resolvedReq, userGemini, {
              model: rateConfig.geminiModel,
              maxTokens: rateConfig.maxOutputTokens,
              temperature: rateConfig.temperature,
              signal: controller.signal,
            })
            responseStatus = 200
          } catch (clientFallbackErr: any) {
            console.error('[Client Gemini Fallback Failed]:', clientFallbackErr.message)
          }
        }
      }

      const latencyMs = Date.now() - startTime

      recordAIRequest({
        provider: effectiveProvider,
        model: activeModel,
        action: req.kind || 'action',
        latencyMs,
        status: responseStatus === 200 && !data?.error ? 'ok' : 'error',
        statusCode: responseStatus,
        promptLengthChars: req.message?.length || 100,
        responseLengthChars: data?.narration?.length || 200,
        errorMsg: responseStatus === 200 && !data?.error ? undefined : data?.error || `HTTP ${responseStatus}`,
      })

      const cur = gameStateRef.current || gameState
      if (cur) {
        const next = clone(cur)

        // Ensure returned rolls are recorded in chat history
        if (data.rolls && data.rolls.length > 0) {
          for (const r of data.rolls) {
            const d20 = r.dice?.[0] ?? r.total
            const outcomeIcon = r.success ? '✅' : '❌'
            const statusText = r.success ? 'Success' : 'Failure'
            const rMod = r.modifier || 0
            const rModStr = rMod >= 0 ? `+ ${rMod}` : `- ${Math.abs(rMod)}`
            const rollLogText = `🎲 **${r.label}**: ${d20} ${rModStr} = **${r.total}** vs DC ${r.dc} (${outcomeIcon} ${statusText})`
            const isDup = next.log.some(
              (l) => l.kind === 'roll' && l.roll && l.roll.total === r.total && l.roll.label === r.label
            )
            if (!isDup) {
              next.log.push(makeLog('roll', rollLogText, { speaker: 'Dungeon Master', roll: r, ...sceneLogMeta(next) }))
              if (r.critical) {
                next.inspiration = Math.min(4, (next.inspiration ?? 1) + 1)
                next.log.push(makeLog('system', `✨ **Heroic Inspiration Gained!** Critical success inspires the party (${next.inspiration}/4 Inspiration).`, sceneLogMeta(next)))
              }
            }
          }
        }

        // Purge any legacy placeholder messages from history
        next.log = next.log.filter((l) => {
          if (!l.text) return false
          const lower = l.text.toLowerCase()
          return (
            !lower.includes('adjudicates the scene') &&
            !lower.includes('adjudicate the scene') &&
            !(l.kind === 'player' && l.text.trim() === '*')
          )
        })

        let cleanNarration = ''
        if (data?.narration) {
          const sanitized = extractJsonAndSanitizeNarration(data.narration)
          cleanNarration = sanitized.cleanText || data.narration

          // Fallback: If DM narrated or stated an XP reward (e.g. "*(+50 XP)*") without emitting an award_xp effect, synthesize it here
          const hasXpEffect = (data.effects || []).some((e: any) => e.type === 'award_xp')
          if (!hasXpEffect) {
            const extractedXpCall = sanitized.extractedCalls.find((c) => c.name === 'award_xp')
            const xpAmount =
              (extractedXpCall ? Number(extractedXpCall.args?.amount) || 0 : 0) ||
              detectXpFromNarration(data.narration) ||
              detectXpFromNarration(cleanNarration)
            if (xpAmount > 0) {
              if (!data.effects) data.effects = []
              data.effects.push({ type: 'award_xp', amount: xpAmount })
            }
          }

          // Fallback: If DM narrated recruitment agreement without emitting recruit_npc tool call, synthesize it here
          const hasRecruitEffect = (data.effects || []).some((e: any) => e.type === 'recruit_npc')
          if (!hasRecruitEffect) {
            const recruitFx = detectRecruitmentFromNarration(cleanNarration, { ...resolvedReq, state: next })
            if (recruitFx) {
              if (!data.effects) data.effects = []
              data.effects.push(recruitFx)
            }
          }

          // Fallback: If DM narrated combat damage (e.g. "[Attack: 17 vs DEF 12 - Hit! 6 Bludgeoning Damage to Ash Ghoul A]") without emitting deal_damage tool call, synthesize it here
          const hasDamageEffect = (data.effects || []).some((e: any) => e.type === 'damage')
          if (!hasDamageEffect) {
            const extractedDmgCalls = sanitized.extractedCalls.filter((c) => c.name === 'deal_damage')
            if (extractedDmgCalls.length > 0) {
              if (!data.effects) data.effects = []
              for (const c of extractedDmgCalls) {
                const amt = Number(c.args?.amount) || 0
                const rawTarget = c.args?.targetId ? String(c.args.targetId) : ''
                const targetEnt = findEntity(next, rawTarget)
                if (amt > 0 && targetEnt) {
                  data.effects.push({
                    type: 'damage',
                    targetId: targetEnt.id,
                    amount: amt,
                    damageType: c.args?.damageType,
                  })
                }
              }
            }
            const textDamages = detectCombatDamageFromText(data.narration, next)
            for (const td of textDamages) {
              if (!data.effects) data.effects = []
              if (!data.effects.some((e: any) => e.type === 'damage' && e.targetId === td.targetId)) {
                data.effects.push({
                  type: 'damage',
                  targetId: td.targetId,
                  amount: td.amount,
                  damageType: td.damageType,
                })
              }
            }
          }
        }

        const pushDmNarrationOrError = () => {
          if (data?.narration) {
            const lastLog = next.log[next.log.length - 1]
            const isDuplicate = lastLog && lastLog.kind === 'dm' && lastLog.text.trim() === cleanNarration.trim()
            if (!isDuplicate && cleanNarration.trim()) {
              lockSceneLogChoices(next, next.scene?.id)
              next.log.push(makeLog('dm', cleanNarration, { speaker: 'Dungeon Master', xpApplied: true, ...sceneLogMeta(next) }))
            }
          } else if (data?.error) {
            next.log.push(
              makeLog(
                'dm',
                `⚠️ **AI Dungeon Master Notice**: ${data.error}. Please verify your API key in Settings (⚙️).`,
                { speaker: 'Dungeon Master', ...sceneLogMeta(next) }
              )
            )
          }
        }

        let pendingStartCombat: { fromDm?: boolean; spotterInfo?: { enemyName: string; heroName: string } } | null = null

        const applySingleEffect = (fx: any) => {
          if (fx.type === 'start_combat') {
            if (!next.combat.active || (next.combat.order || []).length === 0) {
              pendingStartCombat = { fromDm: true }
            }
            return
          }

          const prevEntityIds =
            fx.type === 'spawn_npc' || fx.type === 'spawn_enemy'
              ? new Set(Object.keys(next.entities))
              : null

          const fxLines = applyEffect(next, fx)

          if (fx.type === 'spawn_npc' || fx.type === 'spawn_enemy') {
            const addedEntities = prevEntityIds
              ? Object.values(next.entities).filter((e) => !prevEntityIds.has(e.id))
              : []
            for (const ent of addedEntities) {
              if (ent.faction === 'enemy' || ent.disposition === 'hostile') {
                soundFX.playCombatAlert()
                rendererRef.current?.spawnFloatingText(ent.x, ent.z, `⚔️ ${ent.name}!`, '#ef4444')
                pushCombatLog(next, `⚔️ **${ent.name}** enters the fray!`)
              } else {
                rendererRef.current?.spawnFloatingText(ent.x, ent.z, `${ent.name}`, '#10b981')
                for (const l of fxLines) {
                  next.log.push(makeLog('system', l, sceneLogMeta(next)))
                }
              }
            }
          } else if (fx.type === 'recruit_npc') {
            soundFX.playTurnStart()
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
            }
            const cleanTarget = fx.npcName
              ? fx.npcName.toLowerCase().replace(/[*_~`#[\]()!✦]/g, '').replace(/^the\s+/, '').trim()
              : ''
            const companion =
              (cleanTarget
                ? Object.values(next.entities).find(
                  (e) => e.faction === 'party' && e.name.toLowerCase().replace(/^the\s+/, '').trim().includes(cleanTarget)
                )
                : null) || Object.values(next.entities).find((e) => e.faction === 'party' && e.id.includes('recruited'))
            if (companion && next.partyIds.includes(companion.id)) {
              rendererRef.current?.spawnFloatingText(companion.x, companion.z, '🎉 RECRUITED!', '#2ecc71')
            }
          } else if (fx.type === 'swap_party_member' || fx.type === 'send_to_camp' || fx.type === 'bring_to_party' || fx.type === 'dismiss_companion') {
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
            }
          } else if (fx.type === 'damage') {
            const t = findEntity(next, fx.targetId) || next.entities[fx.targetId]
            if (t) {
              soundFX.playImpactHit()
              rendererRef.current?.spawnFloatingText(t.x, t.z, `-${fx.amount}`, '#e74c3c')
            }
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
            }
          } else if (fx.type === 'heal') {
            const t = findEntity(next, fx.targetId) || next.entities[fx.targetId]
            if (t) {
              soundFX.playHeal()
              rendererRef.current?.spawnFloatingText(t.x, t.z, `+${fx.amount} HP`, '#2ecc71')
            }
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
            }
          } else if (fx.type === 'award_xp') {
            setTimeout(() => {
              handleAwardXp(fx.amount, 'Dungeon Master Reward', false)
            }, 300)
          } else if (fx.type === 'give_gold') {
            soundFX.playCoin()
            const leader = next.entities[next.leaderId]
            if (leader) {
              rendererRef.current?.spawnFloatingText(leader.x, leader.z, `+${fx.amount} Gold`, '#fbbf24')
            }
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
            }
          } else if (fx.type === 'spend_gold') {
            soundFX.playCoin()
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
            }
          } else if (fx.type === 'condition' && fx.condition?.id === 'hidden') {
            soundFX.playVanish()
            rendererRef.current?.playVanish(fx.targetId)
          } else if (fx.type === 'remove_condition' && fx.conditionId === 'hidden') {
            soundFX.playReveal()
            const ent = next.entities[fx.targetId]
            if (ent) {
              rendererRef.current?.spawnRevealBurst(ent.x + 0.5, 0.6, ent.z + 0.5)
              rendererRef.current?.spawnFloatingText(ent.x, ent.z, '👁️ REVEALED!', '#f59e0b')
            }
          } else if (fx.type === 'set_disposition') {
            const ent = next.entities[fx.targetId] || findEntity(next, fx.targetId)
            if (ent && fx.disposition === 'hostile') {
              soundFX.playCombatAlert()
              rendererRef.current?.spawnFloatingText(ent.x, ent.z, '⚔️ HOSTILE!', '#ef4444')
            }
          } else if (fx.type === 'spawn_surface') {
            const burstKind = fx.surface === 'fire' ? 'fire' : fx.surface === 'ice' ? 'cold' : 'arcane'
            rendererRef.current?.spawnAoEBurst(fx.x, fx.z, fx.radius ?? 1, burstKind)
            rendererRef.current?.spawnFloatingText(fx.x, fx.z, `🌋 ${fx.surface.toUpperCase()}!`, '#f97316')
          } else if (fx.type === 'spawn_interactable') {
            rendererRef.current?.spawnFloatingText(fx.x ?? 7, fx.z ?? 7, `✨ ${fx.name}`, '#fbbf24')
          } else if (fx.type === 'move') {
            const ent = next.entities[fx.targetId]
            if (ent) rendererRef.current?.spawnFloatingText(ent.x, ent.z, '💨 MOVED!', '#38bdf8')
          } else if (fx.type === 'quest') {
            const isDone = fx.quest.status === 'done'
            const msg = isDone ? `🏆 Quest Complete: ${fx.quest.title}` : `📜 Quest Updated: ${fx.quest.title}`
            setSaveToast(msg)
            setTimeout(() => setSaveToast(null), 3500)
            if (isDone) soundFX.playLevelUp()
            else soundFX.playChestOpen()
          } else if (fx.type === 'faction_reputation') {
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
              showStoryToast(l.replace(/\*\*/g, ''), 'faction')
            }
          } else if (fx.type === 'companion_approval') {
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
              showStoryToast(l.replace(/\*\*/g, ''), fx.delta >= 0 ? 'approve' : 'disapprove')
            }
          } else if (fx.type === 'story_beat') {
            for (const l of fxLines) {
              next.log.push(makeLog('system', l, sceneLogMeta(next)))
              showStoryToast(l.replace(/\*\*/g, ''), 'story')
            }
          }
          if (fx.type === 'end_combat') {
            pendingStartCombat = null
            next.combat.active = false
            rendererRef.current?.hideMovementRange()
            rendererRef.current?.hideTargetingRange()
            triggerCompanionBanter(next, 'combat_victory', 600)
          }
          if (fx.type === 'new_scene') {
            clearPostCombatNarrationTimer()
            pendingStartCombat = null
            awardedEnemyIdsRef.current.clear()
            setTargetingAbilityId(null)
            rendererRef.current?.hideTargetingRange()
            rendererRef.current?.hideMovementRange()
            triggerCompanionBanter(next, 'scene_enter', 1650)
          }
        }

        // Apply any scene transitions (change_scene -> new_scene) BEFORE logging the AI's narration so zone arrival descriptions & options belong to the newly entered zone.
        // At most one new_scene effect and at most one dismiss_companion per targetId are applied per DM response so multi-pass calls can never duplicate them.
        const rawEffectsList: any[] = Array.isArray(data.effects) ? data.effects : []
        let keptNewScene = false
        const seenDismissIds = new Set<string>()
        const effectsList = rawEffectsList.filter((fx) => {
          if (fx?.type === 'new_scene') {
            if (keptNewScene) return false
            keptNewScene = true
            return true
          }
          if (fx?.type === 'dismiss_companion' && fx.targetId) {
            if (seenDismissIds.has(fx.targetId)) return false
            seenDismissIds.add(fx.targetId)
            return true
          }
          return true
        })
        const lastNewSceneIdx = effectsList.reduce((acc, fx, idx) => (fx?.type === 'new_scene' ? idx : acc), -1)
        if (lastNewSceneIdx >= 0) {
          for (const fx of orderEffectsForExecution(effectsList.slice(0, lastNewSceneIdx + 1))) {
            applySingleEffect(fx)
          }
          pushDmNarrationOrError()
          for (const fx of orderEffectsForExecution(effectsList.slice(lastNewSceneIdx + 1))) {
            applySingleEffect(fx)
          }
        } else {
          pushDmNarrationOrError()
          for (const fx of orderEffectsForExecution(effectsList)) {
            applySingleEffect(fx)
          }
        }

        // Check if active combat resolved from DM damage adjudication
        if (next.combat.active && hostiles(next).length === 0) {
          next.combat.active = false
          pushCombatLog(next, `🏆 **Victory!** All hostile creatures have been defeated.`)
          soundFX.playCriticalHit()
          rendererRef.current?.hideMovementRange()
          rendererRef.current?.hideTargetingRange()
        }

        // Check if interacting (e.g. opening doors) or spawning revealed hostiles in line of sight
        if (!next.combat.active && !pendingStartCombat && next.scene) {
          const livingEnemies = hostiles(next)
          const heroes = party(next)
          const g = buildGrid(next.scene, { entities: Object.values(next.entities) })
          for (const en of livingEnemies) {
            if (en.hp <= 0) continue
            for (const h of heroes) {
              if (h.hp <= 0) continue
              const dist = Math.hypot(en.x - h.x, en.z - h.z)
              const isHidden = hasCondition(h, 'hidden')
              const detectionRadius = isHidden ? 3.5 : 8.0
              if (dist <= detectionRadius && lineOfSight(g, { x: en.x, z: en.z }, { x: h.x, z: h.z })) {
                rendererRef.current?.spawnFloatingText(en.x, en.z, '❗ ALERT!', '#ef4444')
                pendingStartCombat = { spotterInfo: { enemyName: en.name, heroName: h.name } }
                break
              }
            }
            if (pendingStartCombat) break
          }
        }

        if (!data?.error) {
          next.pendingWorldEvents = []
        }
        tagLogsWithCurrentScene(next)
        updateZoneSummary(next, next.scene)
        gameStateRef.current = next
        autoSaveAdventure(next)
        setGameState(next)

        if (pendingStartCombat) {
          startCombat(undefined, undefined, pendingStartCombat.spotterInfo, next, {
            allowProvocationFallback: Boolean(pendingStartCombat.fromDm),
          })
        }
      }
    } catch (err: any) {
      console.error('DM Error:', err)
      const isTimeout =
        err?.name === 'AbortError' ||
        err?.message === 'AI_DM_TIMEOUT' ||
        err?.message?.includes('timeout') ||
        controller.signal.aborted
      setGameState((cur) => {
        if (!cur) return cur
        const next = clone(cur)
        const notice = isTimeout
          ? `⚠️ **AI Dungeon Master Request Timed Out (25s)**: The AI DM did not reply in time. Controls are unfrozen — you can submit your action again or check your API key in Settings (⚙️).`
          : `⚠️ **Connection Issue**: Could not connect to the AI Dungeon Master (${err.message || 'Network error'}). Please check your internet connection and API key in Settings (⚙️).`
        next.log.push(makeLog('dm', notice, { speaker: 'Dungeon Master', ...sceneLogMeta(next) }))
        updateZoneSummary(next)
        return next
      })
    } finally {
      clearTimeout(timeoutId)
      if (dmAbortControllerRef.current === controller) {
        dmAbortControllerRef.current = null
      }
      setIsLoadingDM(false)
      setAiGenerating(false)
    }
  }

  // -------------------------------------------------------------
  // Headless Blender 3D Scene Baking
  // -------------------------------------------------------------
  const handleBakeScene = async () => {
    if (!gameState?.scene || isBaking) return
    setIsBaking(true)
    soundFX.playClick()

    try {
      const res = await fetch('/api/bake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(gameState.scene),
      })
      const result = await res.json()

      if (result.ok && result.url) {
        soundFX.playCriticalHit()
        setGameState((cur) => {
          if (!cur || !cur.scene) return cur
          const next = { ...cur }
          next.scene = { ...next.scene!, bakedModelUrl: result.url }
          next.log.push(makeLog('system', `🎨 Blender 5.2 compiled and baked 3D scene in ${result.seconds?.toFixed(1)}s!`))
          gameStateRef.current = next
          autoSaveAdventure(next)
          return next
        })
      } else {
        console.warn('Bake failed:', result.error)
      }
    } catch (err: any) {
      console.error('Bake error:', err)
    } finally {
      setIsBaking(false)
    }
  }

  // -------------------------------------------------------------
  // Render View Router
  // -------------------------------------------------------------
  const loadingOverlay = isGeneratingWorld ? (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      width: '100vw',
      height: '100vh',
      background: 'radial-gradient(circle at 50% 35%, rgba(22, 30, 52, 0.96) 0%, rgba(5, 7, 12, 0.98) 85%)',
      backdropFilter: 'blur(14px)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999,
      padding: '24px',
    }}>
      <div style={{ fontSize: '52px', filter: 'drop-shadow(0 0 20px rgba(212,175,55,0.7))' }}>
        {selectedPremise.icon || '✨'}
      </div>
      <h2 className="gold-title" style={{ fontSize: '26px', marginTop: '18px', letterSpacing: '1.6px', textAlign: 'center' }}>
        DM Selecting Starting Zone &amp; Architecting 3D Realm...
      </h2>
      {selectedPremise.title?.trim() && (
        <div style={{ fontSize: '13.5px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '1.5px', marginTop: '8px', fontFamily: 'var(--font-title)', fontWeight: 700 }}>
          {selectedPremise.title}
        </div>
      )}
      {selectedPremise.text?.trim() && (
        <div
          className="fantasy-panel"
          style={{
            marginTop: '18px',
            maxWidth: '580px',
            padding: '14px 20px',
            borderColor: 'rgba(212, 175, 55, 0.4)',
            background: 'rgba(13, 18, 30, 0.85)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '10px', color: '#fbbf24', textTransform: 'uppercase', letterSpacing: '1.4px', fontWeight: 700, marginBottom: '6px' }}>
            Your Adventure Premise
          </div>
          <p style={{ color: '#e2e8f0', fontSize: '13.5px', lineHeight: 1.6, fontStyle: 'italic', margin: 0 }}>
            “{selectedPremise.text.trim()}”
          </p>
        </div>
      )}
      <p style={{ color: '#94a3b8', fontSize: '13px', maxWidth: '520px', textAlign: 'center', marginTop: '16px', lineHeight: 1.6 }}>
        Choosing the ideal starting environment, generating 3D terrain &amp; props, and placing interactive characters...
      </p>
    </div>
  ) : null

  if (view === 'landing') {
    return (
      <>
        {loadingOverlay}
        <LandingPage
          onStartNewGame={handleStartCreator}
          onQuickBattle={handleQuickBattle}
          onLoadSavedGame={handleLoadSavedGame}
          onStartWithSavedHero={handleStartWithSavedHero}
          currentProvider={currentProvider}
          onProviderChange={(p) => setCurrentProvider(p)}
        />
      </>
    )
  }

  if (view === 'creator') {
    return (
      <>
        {loadingOverlay}
        <CharacterCreator
          premisePreset={selectedPremise}
          onComplete={handleCharacterCreated}
          onCancel={() => setView('landing')}
        />
      </>
    )
  }

  // Gracefully handle momentarily uninitialized game state in game view
  if (!gameState) {
    return (
      <div
        style={{
          width: '100vw',
          height: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#07080d',
          color: '#fbbf24',
          gap: '16px',
        }}
      >
        <div style={{ fontSize: '42px', filter: 'drop-shadow(0 0 16px rgba(212,175,55,0.7))' }}>🌀</div>
        <div style={{ fontFamily: 'var(--font-title)', fontSize: '20px', letterSpacing: '1px' }}>
          Architecting 3D Realm...
        </div>
        <p style={{ color: '#94a3b8', fontSize: '13px' }}>Loading scene geometry, party miniatures, and narratives.</p>
        <button
          onClick={() => setView('landing')}
          className="fantasy-button"
          style={{ padding: '8px 18px', fontSize: '12px', marginTop: '12px' }}
        >
          🏰 Return to Main Menu
        </button>
      </div>
    )
  }

  const activeActor = currentActor(gameState, selectedEntityId)
  const partyList = party(gameState)
  const levelUpReadyHero = partyList.find((m) => canEntityLevelUp(m))

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden' }}>
      {loadingOverlay}
      {/* 3D WebGL Canvas */}
      <div ref={viewportRef} style={{ width: '100%', height: '100%' }} />

      {/* Top Global Navigation & Initiative Header Bar */}
      <header
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          zIndex: 50,
          pointerEvents: 'none',
          boxSizing: 'border-box',
          gap: '12px',
        }}
      >
        {/* Left Cluster: Save & Status Controls (Docked cleanly above Party Roster) */}
        <div className="hud-side-cluster" style={{ display: 'flex', alignItems: 'center', gap: '8px', pointerEvents: 'auto', flexShrink: 0, zIndex: 70, position: 'relative' }}>
          {/* Quick Save Button */}
          <button
            onClick={handleManualQuickSave}
            className="fantasy-button"
            style={{ padding: '6px 12px', fontSize: '11.5px', display: 'flex', alignItems: 'center', gap: '5px' }}
            title="Save your adventure progress immediately to browser storage"
          >
            <span>💾</span>
            <span className="hud-label">Save</span>
          </button>

          {/* Saved Adventures Slot Manager */}
          <button
            onClick={() => {
              soundFX.playClick()
              setShowSaveModal(true)
            }}
            className="fantasy-button"
            style={{ padding: '6px 10px', fontSize: '11.5px' }}
            title="Manage and name saved adventure slots"
          >
            📂
          </button>

          {/* Tactical Floor Grid Toggle Button */}
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setShowGrid((prev) => !prev)
            }}
            className="fantasy-button"
            aria-pressed={showGrid}
            style={{
              padding: '6px 11px',
              fontSize: '11.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              color: showGrid ? '#fde68a' : '#94a3b8',
              borderColor: showGrid ? 'rgba(212, 175, 55, 0.65)' : 'rgba(148, 163, 184, 0.3)',
              background: showGrid ? 'rgba(212, 175, 55, 0.14)' : 'rgba(15, 23, 42, 0.55)',
            }}
            title={showGrid ? 'Hide tactical tile grid on the floor' : 'Show tactical tile grid on the floor'}
          >
            <span>⊞</span>
            <span className="hud-label">{showGrid ? 'Grid: On' : 'Grid: Off'}</span>
          </button>

          {/* Stealth Sight Cones Toggle */}
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setShowSightCones((prev) => !prev)
            }}
            className="fantasy-button"
            aria-pressed={showSightCones}
            style={{
              padding: '6px 10px',
              fontSize: '11.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              color: showSightCones ? '#fca5a5' : '#94a3b8',
              borderColor: showSightCones ? 'rgba(239, 68, 68, 0.65)' : 'rgba(148, 163, 184, 0.3)',
              background: showSightCones ? 'rgba(239, 68, 68, 0.18)' : 'rgba(15, 23, 42, 0.55)',
            }}
            title="Toggle enemy stealth vision cones (auto-shows when Hidden)"
          >
            <span>👁️</span>
            <span className="hud-label">Sight</span>
          </button>

          {/* Missing API Key Warning Callout Pill */}
          {!hasAnyApiKey(health) && (
            <button
              onClick={() => {
                soundFX.playClick()
                setSettingsTab('keys')
                setShowSettings(true)
              }}
              className="fantasy-button"
              style={{
                padding: '6px 12px',
                fontSize: '11px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: 'linear-gradient(135deg, rgba(120, 53, 15, 0.45) 0%, rgba(69, 26, 3, 0.7) 100%)',
                borderColor: '#f59e0b',
                color: '#fed7aa',
                boxShadow: '0 0 10px rgba(245, 158, 11, 0.25)',
              }}
              title="No AI API key configured. Click to set up a free Google Gemini key or OpenAI key in Settings!"
            >
              <span style={{ fontSize: '13px' }}>⚠️</span>
              <span style={{ fontWeight: 'bold' }}>Key Required</span>
            </button>
          )}
        </div>

        {/* Center Cluster: BG3 Initiative Bar (Dead-center & strictly bounded to guarantee zero overlap) */}
        <div
          className="hud-center-cluster"
          style={{
            flex: '1 1 0',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minWidth: 0,
            zIndex: 60,
            overflow: 'hidden',
            maxHeight: '64px',
          }}
        >
          <div style={{ pointerEvents: 'auto', minWidth: 0, maxWidth: '100%', display: 'flex' }}>
            {gameState && (
              <InitiativeBar
                combat={gameState.combat}
                entities={gameState.entities}
                partyIds={gameState.partyIds}
                onEndTurn={endTurn}
                onToggleTurnBasedMode={toggleTurnBasedMode}
                onSelectEntity={handleSelectEntity}
                onFleeCombat={openFleeCombatModal}
                selectedEntityId={selectedEntityId}
                activeBlock={getActiveSharedBlock(gameState)}
                enemiesRemaining={hostiles(gameState).length}
                isProcessing={isEnemyTurnRunning}
              />
            )}
          </div>
        </div>

        {/* Right Cluster: Menu & Settings (Docked cleanly above DM Panel) */}
        <div className="hud-side-cluster" style={{ display: 'flex', alignItems: 'center', gap: '8px', pointerEvents: 'auto', flexShrink: 0, zIndex: 70, position: 'relative' }}>
          <button
            onClick={() => {
              soundFX.playClick()
              setShowWorldMap(true)
            }}
            className="fantasy-button"
            style={{
              padding: '6px 13px',
              fontSize: '11.5px',
              color: '#fbbf24',
              borderColor: 'rgba(212, 175, 55, 0.5)',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
            title="Open World Map & Waypoint Fast-Travel"
          >
            <span>🗺️</span>
            <span className="hud-label">World Map</span>
          </button>

          {gameState?.scene?.isCamp ? (
            <button
              onClick={() => {
                soundFX.playClick()
                handleLeaveCamp()
              }}
              className="fantasy-button"
              style={{
                padding: '6px 13px',
                fontSize: '11.5px',
                color: '#86efac',
                borderColor: '#22c55e',
                background: 'rgba(34, 197, 94, 0.18)',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                boxShadow: '0 0 12px rgba(34, 197, 94, 0.35)',
              }}
              title="Leave Camp & Return to Adventure"
            >
              <span>🚪</span>
              <span className="hud-label">Leave Camp</span>
            </button>
          ) : (
            <button
              onClick={() => {
                soundFX.playClick()
                handleGoToCamp()
              }}
              className="fantasy-button"
              style={{
                padding: '6px 13px',
                fontSize: '11.5px',
                color: gameState?.combat?.active ? '#fca5a5' : '#f59e0b',
                borderColor: gameState?.combat?.active ? 'rgba(239, 68, 68, 0.55)' : 'rgba(245, 158, 11, 0.5)',
                background: gameState?.combat?.active ? 'rgba(220, 38, 38, 0.15)' : undefined,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}
              title={gameState?.combat?.active ? 'Tactical Retreat: Flee from combat to Camp Sanctuary!' : 'Enter Camp / Safe Sanctuary & Companion Banter'}
            >
              <span>{gameState?.combat?.active ? '🏃' : '⛺'}</span>
              <span className="hud-label">{gameState?.combat?.active ? 'Flee to Camp' : 'Camp'}</span>
            </button>
          )}

          <button
            onClick={() => {
              soundFX.playClick()
              setView('landing')
            }}
            className="fantasy-button"
            style={{ padding: '6px 14px', fontSize: '11.5px' }}
            title="Return to Main Menu"
          >
            <span>🏰</span> <span className="hud-label">Main Menu</span>
          </button>

          <button
            onClick={() => {
              soundFX.playClick()
              setSettingsTab('keys')
              setShowSettings(true)
            }}
            className="fantasy-button"
            style={{ padding: '6px 12px', fontSize: '12px' }}
            title="Settings & Audio"
          >
            ⚙️
          </button>
        </div>
      </header>

      {/* BG3 Encounter / Initiative Alert Banner */}
      {combatAlertMessage && (
        <div
          style={{
            position: 'absolute',
            top: '68px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 100,
            background: 'linear-gradient(90deg, rgba(153, 27, 27, 0.95) 0%, rgba(185, 28, 28, 0.98) 50%, rgba(153, 27, 27, 0.95) 100%)',
            border: '2px solid #ef4444',
            boxShadow: '0 0 24px rgba(239, 68, 68, 0.6), 0 8px 30px rgba(0,0,0,0.85)',
            borderRadius: '6px',
            padding: '8px 24px',
            color: '#fff',
            fontFamily: 'var(--font-title)',
            fontSize: '13px',
            fontWeight: 'bold',
            letterSpacing: '0.8px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            pointerEvents: 'none',
          }}
        >
          <span style={{ fontSize: '17px' }}>⚔️</span>
          <span>{combatAlertMessage}</span>
        </div>
      )}

      {/* Left Party Roster & Stats */}
      {gameState && (
        <PartyRoster
          party={partyList}
          campCount={gameState.campPartyIds?.length || 0}
          activeId={activeActor?.id}
          inventory={gameState.inventory}
          gold={gameState.gold ?? 0}
          quests={gameState.quests}
          inCombat={gameState.combat.active}
          inspiration={gameState.inspiration ?? 1}
          partyGroups={gameState.partyGroups}
          companionApproval={gameState.companionApproval}
          onSelectMember={handleSelectEntity}
          onSetMemberGroup={handleSetMemberGroup}
          onToggleGroupAll={handleTogglePartyGroupAll}
          onOpenLevelUp={(entity) => setLevelingUpEntity(entity)}
          onOpenSheet={(entity) => setInspectingEntity(entity)}
          onOpenCampRoster={() => setShowCampRosterModal(true)}
          onOpenQuests={() => setShowQuestJournal(true)}
          isAtCamp={Boolean(gameState.scene?.isCamp)}
          onShortRest={handleShortRest}
          onLongRest={handleLongRest}
          onUseItem={handleUseItem}
          onHelpAlly={handleHelpAlly}
        />
      )}

      {/* Left-Bottom Independent Toggleable Combat Log */}
      {gameState && (
        <CombatLogPanel
          logs={gameState.log}
          scene={gameState.scene}
          isOpen={showCombatLog}
          onToggle={() => {
            userToggledCombatLogRef.current = true
            setShowCombatLog((prev) => {
              const next = !prev
              try {
                localStorage.setItem('infinity_world_show_combat_log', String(next))
              } catch {
                // Ignore storage failures
              }
              return next
            })
          }}
          combatRound={gameState.combat.round}
          isCombatActive={Boolean(gameState.combat.active)}
        />
      )}

      {/* Right DM Narration Feed */}
      {gameState && (
        <DMPanel
          logs={gameState.log}
          scene={gameState.scene}
          activeActor={activeActor}
          isCombatActive={Boolean(gameState.combat.active)}
          onOpenVoiceSettings={() => {
            setSettingsTab('voice')
            setShowSettings(true)
          }}
          isLoadingDM={isLoadingDM}
          currentProvider={currentProvider}
          onOpenRateSettings={() => {
            soundFX.playClick()
            setSettingsTab('rate')
            setShowSettings(true)
          }}
          onSelectOption={(optionText, check, tag, hasAdvantage) => {
            if (!activeActor || gameState.combat.active) return
            const trimmed = (optionText || '').trim()
            if (!trimmed || trimmed === '*' || /adjudicate/i.test(trimmed)) {
              handleSendFreeformAction('What happens next? Describe what I see.')
              return
            }
            const lower = trimmed.toLowerCase()
            const tagLower = (tag || '').toLowerCase()
            if (lower.includes('leave camp') || lower.includes('break camp') || lower.includes('depart camp')) {
              handleLeaveCamp()
              return
            }
            if (lower.includes('camp stash')) {
              const leader = gameState?.entities[gameState.leaderId] || activeActor
              if (leader) setInspectingEntity(leader)
              return
            }
            if (lower.includes('party management') || lower.includes('manage party') || lower.includes('camp roster') || lower.includes('swap companion')) {
              setShowCampRosterModal(true)
              return
            }
            if (
              lower.includes('long rest') ||
              lower.includes('take a rest') ||
              lower === 'rest' ||
              lower.includes('enter camp') ||
              lower.includes('make camp') ||
              lower.includes('set up camp') ||
              lower.includes('return to camp') ||
              lower.includes('head to camp') ||
              (tagLower.includes('camp') &&
                !lower.includes('leave') &&
                !lower.includes('break') &&
                !lower.includes('stash') &&
                !lower.includes('roster') &&
                !lower.includes('manage'))
            ) {
              handleLongRest()
              return
            }

            // Explicitly preserve and format recruitment intent so AI DM recognizes recruitment
            let actionPrompt = optionText
            if (isRecruitmentPlayerIntent(optionText, tag) && !actionPrompt.startsWith('[Recruit')) {
              actionPrompt = `[Recruit Party Member] "${optionText.replace(/^["']|["']$/g, '')}"`
            }

            const isTravelOption =
              /\b(travel|journey|depart|enter|leave|exit|return|venture|advance|proceed|cross)\b/i.test(tagLower)

            if (check && check.attr) {
              handleRollCheck(activeActor, check.attr as Attribute, check.dc, check.label, actionPrompt, Boolean(hasAdvantage))
            } else {
              handleSendFreeformAction(actionPrompt, false, isTravelOption ? 'travel' : undefined)
            }
          }}
        />
      )}

      {/* Bottom BG3 Action Bar */}
      {gameState && (
        <ActionBar
          activeEntity={activeActor}
          combat={gameState.combat}
          inventory={gameState.inventory}
          onUseAbility={handleUseAbility}
          onSendFreeformAction={handleSendFreeformAction}
          onRollCheck={(attr, dc, label, context) => {
            if (activeActor) handleRollCheck(activeActor, attr, dc, label, context)
          }}
          isLoading={isLoadingDM}
          onCancelDM={handleCancelDMRequest}
          onFleeCombat={openFleeCombatModal}
          targetingAbilityId={targetingAbilityId}
          selectedThrowItem={selectedThrowItem}
          onSelectThrowItem={(itemName) => {
            setSelectedThrowItem(itemName)
            setTargetingAbilityId('throw_item')
            targetingAbilityIdRef.current = 'throw_item'
            if (activeActor) {
              rendererRef.current?.showTargetingRange({ x: activeActor.x, z: activeActor.z }, 6, 0xf59e0b)
            }
          }}
          onCancelTargeting={() => {
            setTargetingAbilityId(null)
            targetingAbilityIdRef.current = null
            rendererRef.current?.hideTargetingRange()
          }}
          isActorTurn={!gameState.combat.active || (activeActor && isEntityInActiveBlock(gameState, activeActor.id) && !gameState.combat.combatantResources?.[activeActor.id]?.turnEnded)}
        />
      )}

      {/* BG3 Hover Tactical Hit-% Pill */}
      <TacticalHoverHud data={tacticalHover} />

      {/* Alt-Key World Highlight Tags */}
      {isAltHeld && altLabels.map((tag) => (
        <button
          key={tag.id}
          type="button"
          onClick={() => {
            if (tag.isExit) {
              handleTileClick({ x: tag.gx, z: tag.gz })
            } else if (!tag.isBarrel) {
              handleInteractableClick(tag.id)
            }
          }}
          style={{
            position: 'fixed',
            left: `${tag.x}px`,
            top: `${tag.y}px`,
            transform: 'translate(-50%, -100%)',
            zIndex: 245,
            padding: '2px 8px',
            borderRadius: '4px',
            background: tag.isBarrel ? 'rgba(127, 29, 29, 0.9)' : tag.isExit ? 'rgba(6, 78, 59, 0.92)' : 'rgba(15, 23, 42, 0.92)',
            border: `1px solid ${tag.isBarrel ? '#f97316' : tag.isExit ? '#34d399' : '#fbbf24'}`,
            color: '#f8fafc',
            fontSize: '10.5px',
            fontWeight: 700,
            cursor: tag.isBarrel ? 'default' : 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.75)',
            whiteSpace: 'nowrap',
          }}
        >
          {tag.label}
        </button>
      ))}

      {/* Quick Interact Popover (Loot, Lockpick, Disarm Trap, Fire Ballista) */}
      <QuickInteractPopover
        interactable={
          quickInteract && gameState?.scene
            ? gameState.scene.interactables.find((i) => i.id === quickInteract.interactableId) || null
            : null
        }
        screenX={quickInteract?.screenX ?? 0}
        screenY={quickInteract?.screenY ?? 0}
        isCombatActive={Boolean(gameState?.combat?.active)}
        onClose={() => setQuickInteract(null)}
        onAction={async (action: QuickInteractAction['id'], it) => {
          setQuickInteract(null)
          if (!gameState || !gameState.scene || !activeActor) return
          if (action === 'ask_dm') {
            if (gameState.combat.active) return
            if (it.type === 'chest') soundFX.playChestOpen()
            else soundFX.playClick()
            await sendDMRequest({
              kind: 'interact',
              message: it.name,
              actorId: activeActor.id,
              state: gameStateRef.current || gameState,
            })
            return
          }

          const nextState = clone(gameStateRef.current || gameState)
          const liveActor = nextState.entities[activeActor.id] || activeActor
          const liveIt = nextState.scene?.interactables.find((i) => i.id === it.id)
          if (!liveIt || !nextState.scene) return

          if (action === 'inspect') {
            soundFX.playClick()
            pushCombatLog(nextState, `👁️ **${liveIt.name}**: ${liveIt.description}`)
            setGameState(nextState)
            gameStateRef.current = nextState
            return
          }

          if (action === 'lockpick') {
            const roll = rollCheck(liveActor, 'agility', 13, `Lockpick ${liveIt.name}`)
            soundFX.playLockpick()
            if (roll.success) {
              liveIt.state = 'closed'
              pushCombatLog(nextState, `🗝️ **Unlocked!** ${liveActor.name} picks the lock on **${liveIt.name}** (${roll.total} vs DC 13)!`, roll)
              rendererRef.current?.spawnFloatingText(liveIt.x, liveIt.z, '🗝️ UNLOCKED!', '#34d399')
            } else {
              pushCombatLog(nextState, `🔒 ${liveActor.name} fails to pick **${liveIt.name}** (${roll.total} vs DC 13).`, roll)
              rendererRef.current?.spawnFloatingText(liveIt.x, liveIt.z, '🔒 RESISTED', '#f59e0b')
            }
            setGameState(nextState)
            gameStateRef.current = nextState
            return
          }

          if (action === 'loot') {
            liveIt.state = 'open'
            soundFX.playChestOpen()
            const partyLvl = Math.max(1, ...party(nextState).map((p) => p.level || 1))
            const goldAmt = liveIt.lootGold ?? Math.floor(8 + partyLvl * 6 + Math.random() * 14)
            applyEffect(nextState, { type: 'give_gold', amount: goldAmt, reason: `Looted ${liveIt.name}` })
            soundFX.playCoin()
            const items = liveIt.loot?.length ? liveIt.loot : [rollProceduralLoot(partyLvl, false)]
            for (const item of items) {
              applyEffect(nextState, { type: 'give_item', item })
            }
            const summary = `💰 **Looted ${liveIt.name}:** +${goldAmt} Gold & ${items.map((x) => x.name).join(', ')}!`
            pushCombatLog(nextState, summary)
            pushPendingWorldEvent(nextState, `${liveActor.name} looted ${liveIt.name}: ${goldAmt} gp and ${items.map((x) => x.name).join(', ')}.`)
            rendererRef.current?.spawnFloatingText(liveIt.x, liveIt.z, `+${goldAmt} gp`, '#fbbf24')
            triggerCompanionBanter(nextState, 'loot', 350)
            setGameState(nextState)
            gameStateRef.current = nextState
            return
          }

          if (action === 'disarm') {
            const disarmRes = disarmTrap(nextState.scene, liveActor, liveIt.id)
            soundFX.playLockpick()
            if (disarmRes.xpEarned > 0) handleAwardXp(disarmRes.xpEarned, `Disarmed ${liveIt.name}`)
            if (disarmRes.damageTaken > 0) {
              applyEffect(nextState, { type: 'damage', targetId: liveActor.id, amount: disarmRes.damageTaken, damageType: 'piercing' })
              soundFX.playImpactHit()
            }
            pushCombatLog(nextState, disarmRes.message, disarmRes.roll)
            pushPendingWorldEvent(nextState, disarmRes.message)
            rendererRef.current?.spawnFloatingText(liveIt.x, liveIt.z, disarmRes.disarmed ? '🖐️ DISARMED' : '⚠️ FAILED', disarmRes.disarmed ? '#34d399' : '#ef4444')
            setGameState(nextState)
            gameStateRef.current = nextState
            return
          }

          if (action === 'fire_ballista') {
            const foes = Object.values(nextState.entities).filter((e) => e.faction === 'enemy' && e.hp > 0)
              .sort((a, b) => Math.max(Math.abs(a.x - liveIt.x), Math.abs(a.z - liveIt.z)) - Math.max(Math.abs(b.x - liveIt.x), Math.abs(b.z - liveIt.z)))
            const foe = foes[0]
            if (!foe) {
              pushCombatLog(nextState, `🏹 No hostile targets in the ballista's firing arc!`)
              setGameState(nextState)
              gameStateRef.current = nextState
              return
            }
            soundFX.playJavelinThrow()
            const shot = fireSiegeBallista(nextState.scene, liveActor, liveIt.id, foe)
            pushCombatLog(nextState, shot.message, shot.roll)
            if (shot.hit) {
              applyEffect(nextState, { type: 'damage', targetId: foe.id, amount: shot.damage, damageType: 'piercing' })
              rendererRef.current?.spawnFloatingText(foe.x, foe.z, `-${shot.damage} BOLT!`, '#f97316')
              rendererRef.current?.addCameraTrauma(0.35, { x: foe.x - liveIt.x, z: foe.z - liveIt.z })
              rendererRef.current?.triggerHitStop(0.05)
              rendererRef.current?.stampCombatDecal(foe.x, foe.z, 'blood', 1.2)
              soundFX.playImpactHit()
            }
            if (nextState.combat.active && nextState.combat.combatantResources?.[liveActor.id]) {
              consumeCombatResource(nextState.combat.combatantResources[liveActor.id], 'action')
              nextState.combat.actionAvailable = nextState.combat.combatantResources[liveActor.id].actionAvailable
            }
            const ballistaVictory = nextState.combat.active && hostiles(nextState).length === 0
            if (ballistaVictory) {
              nextState.combat.active = false
              pushCombatLog(nextState, `🏆 **Victory!** All hostile creatures have been defeated.`)
              soundFX.playCriticalHit()
              rendererRef.current?.hideMovementRange()
              rendererRef.current?.hideTargetingRange()
            }
            setGameState(nextState)
            gameStateRef.current = nextState
            if (ballistaVictory) {
              schedulePostCombatNarration('victory', 850)
            }
          }
        }}
      />

      {/* Suspenseful BG3 d20 Dice Roll Modal */}
      {activeRoll && (
        <DiceRollModal
          roll={activeRoll}
          inspirationCount={gameState?.inspiration ?? 0}
          onUseInspiration={(rerolled) => {
            setGameState((cur) => {
              if (!cur) return cur
              const next = clone(cur)
              next.inspiration = Math.max(0, (next.inspiration ?? 1) - 1)
              gameStateRef.current = next
              return next
            })
            if (pendingRollRef.current) {
              pendingRollRef.current.roll = rerolled
              pendingRollRef.current.usedInspiration = true
            }
          }}
          onDismiss={(finalRoll) => {
            handleConfirmRoll(finalRoll)
          }}
        />
      )}

      {/* In-Game Settings Modal */}
      {showSettings && (
        <SettingsModal
          currentProvider={currentProvider}
          health={health}
          initialTab={settingsTab}
          onProviderChange={(p) => setCurrentProvider(p)}
          onHealthUpdate={(h) => setHealth(h)}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Persistent BG3 Level Up Ready Pill in HUD */}
      {levelUpReadyHero && !levelingUpEntity && !inspectingEntity && (
        <div
          style={{
            position: 'fixed',
            top: '72px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 110,
          }}
        >
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setLevelingUpEntity(levelUpReadyHero)
            }}
            className="fantasy-button gold-glow"
            style={{
              padding: '8px 22px',
              fontSize: '12.5px',
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.95) 0%, rgba(245, 158, 11, 0.95) 100%)',
              color: '#1a1005',
              borderColor: '#fbbf24',
              borderRadius: '20px',
              boxShadow: '0 0 24px rgba(245, 158, 11, 0.7), 0 4px 14px rgba(0,0,0,0.6)',
              cursor: 'pointer',
            }}
            title="Click to choose your subclass, feats, and ability boosts!"
          >
            <span>⭐</span>
            <span>{levelUpReadyHero.name} Level Up Ready (Level {levelUpReadyHero.level + 1})! Click to Level Up</span>
          </button>
        </div>
      )}

      {/* BG3 Floating XP Gain Notification */}
      <XpNotificationBanner
        notifications={xpNotifications}
        onDismiss={(id) => setXpNotifications((prev) => prev.filter((n) => n.id !== id))}
      />

      {/* BG3 Level Up Screen */}
      {levelingUpEntity && (
        <LevelUpModal
          entity={levelingUpEntity}
          onConfirm={handleLevelUpConfirm}
          onClose={() => setLevelingUpEntity(null)}
        />
      )}

      {/* Full BG3-style Character Sheet Modal with Equipment Manager */}
      {inspectingEntity && (
        <CharacterSheetModal
          entity={gameState?.entities[inspectingEntity.id] || inspectingEntity}
          gameState={gameState || undefined}
          inventory={gameState?.inventory}
          onUpdateEntity={(updatedEntity, updatedInventory) => {
            setGameState((cur) => {
              if (!cur) return cur
              const next = clone(cur)
              next.entities[updatedEntity.id] = updatedEntity
              if (updatedInventory) {
                next.inventory = updatedInventory
              }
              gameStateRef.current = next
              autoSaveAdventure(next)
              return next
            })
          }}
          onUseItem={(item) => handleUseItem(item.name, inspectingEntity.id)}
          onOpenLevelUp={(m) => {
            setInspectingEntity(null)
            setLevelingUpEntity(m)
          }}
          onSaveHeroToVault={(ent) => {
            setSaveToast(`⭐ "${ent.name}" (Lvl ${ent.level}) saved to Hero Vault!`)
            setTimeout(() => setSaveToast(null), 3500)
          }}
          onRollCheck={(ent, attr) => handleRollCheck(ent, attr)}
          onKickCompanion={handleKickCompanion}
          onClose={() => setInspectingEntity(null)}
        />
      )}

      {/* In-Game Saved Adventures Modal */}
      {showSaveModal && (
        <SavedGamesModal
          currentGameState={gameState}
          onLoadGame={handleLoadSavedGame}
          onClose={() => setShowSaveModal(false)}
        />
      )}

      {/* BG3 Overworld Atlas & Waypoint Map Modal */}
      {showWorldMap && gameState && (
        <WorldMapModal
          isOpen={showWorldMap}
          onClose={() => setShowWorldMap(false)}
          gameState={gameState}
          onTravelToScene={handleTravelToScene}
          onArchitectRealm={handleArchitectRealm}
          onGoToCamp={() => {
            setShowWorldMap(false)
            handleGoToCamp()
          }}
          isCombatActive={gameState.combat.active}
          isLoading={isLoadingDM}
        />
      )}

      {/* Camp Sanctuary & Companion Roster Management Modal (BG3 Style) */}
      {showCampRosterModal && gameState && (
        <CampRosterModal
          gameState={gameState}
          onClose={() => setShowCampRosterModal(false)}
          onSwapMembers={handleSwapPartyMember}
          onSendToCamp={handleSendToCamp}
          onBringToParty={handleBringToParty}
          onGoToCamp={handleGoToCamp}
          onKickMember={handleKickCompanion}
          onSetMemberGroup={handleSetMemberGroup}
          onToggleGroupAll={handleTogglePartyGroupAll}
        />
      )}

      {/* Quest Journal & Campaign Chronicles Modal */}
      {showQuestJournal && gameState && (
        <QuestJournalModal
          quests={gameState.quests || []}
          currentSceneName={gameState.scene?.name}
          campaignArc={gameState.campaignArc}
          factions={gameState.factions}
          recurringNpcs={gameState.recurringNpcs}
          onClose={() => setShowQuestJournal(false)}
          onAskAboutQuest={(quest) => {
            handleSendFreeformAction(
              `I want to focus on our quest: "${quest.title}". What clues, paths, or next steps lie before us?`,
              false
            )
          }}
        />
      )}

      {/* Tactical Combat Retreat Modal */}
      {showFleeModal && gameState && activeActor && (
        <FleeCombatModal
          isOpen={showFleeModal}
          onClose={() => setShowFleeModal(false)}
          gameState={gameState}
          actor={activeActor}
          onConfirmFlee={handleExecuteCombatEscape}
          isLoading={isLoadingDM}
        />
      )}

      {/* Story, Faction & Companion Approval Toast */}
      {storyToast && (
        <div
          style={{
            position: 'absolute',
            top: '68px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 155,
            background:
              storyToast.tone === 'approve'
                ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.94) 0%, rgba(6, 95, 70, 0.96) 100%)'
                : storyToast.tone === 'disapprove'
                ? 'linear-gradient(135deg, rgba(220, 38, 38, 0.94) 0%, rgba(127, 29, 29, 0.96) 100%)'
                : storyToast.tone === 'faction'
                ? 'linear-gradient(135deg, rgba(14, 116, 144, 0.94) 0%, rgba(15, 23, 42, 0.96) 100%)'
                : 'linear-gradient(135deg, rgba(146, 64, 14, 0.94) 0%, rgba(28, 25, 23, 0.96) 100%)',
            border: '1.5px solid rgba(251, 191, 36, 0.7)',
            boxShadow: '0 6px 24px rgba(0, 0, 0, 0.7)',
            borderRadius: '8px',
            padding: '8px 16px',
            color: '#fff',
            fontWeight: 600,
            fontSize: '12px',
            maxWidth: '520px',
            textAlign: 'center',
          }}
        >
          {storyToast.text}
        </div>
      )}

      {/* Save Toast Notification */}
      {saveToast && (
        <div
          style={{
            position: 'absolute',
            bottom: '80px',
            right: '24px',
            zIndex: 150,
            background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.95) 0%, rgba(5, 150, 105, 0.98) 100%)',
            border: '1.5px solid #34d399',
            boxShadow: '0 0 20px rgba(16, 185, 129, 0.5), 0 8px 30px rgba(0,0,0,0.8)',
            borderRadius: '6px',
            padding: '10px 18px',
            color: '#fff',
            fontWeight: 'bold',
            fontSize: '12.5px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          {saveToast}
        </div>
      )}
    </div>
  )
}
