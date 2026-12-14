/**
 * Pure game-state operations shared by client and server.
 * The server applies DM effects to a scratch copy (so later tool calls see updated HP etc.),
 * the client applies the exact same effects to the real state.
 */
import type { CombatState, Effect, Entity, GameState, Item, LogEntry, SceneBlueprint, SceneLayout, SceneSpec, Attribute, ArchetypeId, Theme, RaceId, PlacementZone, Quest, ZoneSummary } from './types.js'
import { ARCHETYPES, createEnemy, createNpc, inferGenderPresentation, initialUses, levelForXp, maxHpFor, createPartyMember, CLASS_LEVEL_UNLOCKS, ABILITIES, FEATS, SUBCLASSES, attrMod, generateHeroName, getRandomFirstName, createRandomCompanion, generateRandomCompanionProfile, getStarterEquipmentForClass, XP_THRESHOLDS, defaultAppearanceFor, resolveArmorThemeForScene, applyZoneCosmeticTheme } from './rules.js'
import { enrichItemStats } from './equipment.js'
import { MAX_ACTIVE_PARTY, MAX_COMBINED_ROSTER, canOfferRecruitment, convertNpcToCompanion, deduceArchetypeFromNpc, deduceRaceFromNpc, hasDistinctNonPartyNpc, isNameAlreadyInCompany, removeDuplicateCompanyMembers } from './recruitment.js'
import { buildGrid, idx, nearestFree } from './grid.js'
import { drainSurfaceArea, evaluatePuzzles, applyPuzzleReward, type PuzzleEvaluationResult } from './puzzles.js'
import { resolveSurfaceAlchemy } from './surfaceAlchemy.js'
import { applyCompanionApproval, applyFactionReputation, applyStoryBeat, ensureStoryState, markRecurringNpcSlain } from './storyEngine.js'
import { ARCHITECTURAL_FLOOR_KINDS, defaultSpec, generateScene, detectThemeFromPrompt, isPeacefulTheme, normalizeObstacleType, sanitizeCampfireInteractable, toThematicObstacle } from './sceneBuilder.js'
import { calculateEncounterRating, xpToCr, type EncounterRating } from './combatRating.js'
import { extractProtagonistNameFromPremise } from './creativeSparks.js'

export const STATE_VERSION = 1

export function emptyCombat(): CombatState {
  return { active: false, round: 0, order: [], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 0 }
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`
}

export function makeLog(kind: LogEntry['kind'], text: string, extra: Partial<LogEntry> = {}): LogEntry {
  return { id: uid('log'), kind, text, ts: Date.now(), ...extra }
}

/** Appends a concise map/puzzle event notice to the state's pending DM sync queue (deduplicated, bounded). */
export function pushPendingWorldEvent(state: GameState, note: string) {
  const clean = note.trim()
  if (!clean) return
  if (!state.pendingWorldEvents) state.pendingWorldEvents = []
  if (!state.pendingWorldEvents.includes(clean)) {
    state.pendingWorldEvents.push(clean)
    if (state.pendingWorldEvents.length > 10) {
      state.pendingWorldEvents = state.pendingWorldEvents.slice(-10)
    }
  }
}

export function applyPuzzleEvalRewards(state: GameState, evalRes: PuzzleEvaluationResult, lines: string[]) {
  for (const m of evalRes.messages) lines.push(m)
  if (evalRes.xpEarned > 0) lines.push(...awardXp(state, evalRes.xpEarned))
  if (evalRes.goldEarned > 0) lines.push(giveGold(state, evalRes.goldEarned, 'puzzle reward').message)
  for (const item of evalRes.itemsEarned) {
    addItem(state.inventory, item)
    lines.push(`🎒 Received ${item.quantity > 1 ? item.quantity + '× ' : ''}${item.name}.`)
  }
}

/** Returns scene metadata fields to attach to a LogEntry when a scene is active. */
export function sceneLogMeta(state?: GameState | null): Partial<LogEntry> {
  if (!state?.scene) return {}
  return {
    sceneId: state.scene.id,
    sceneName: state.scene.name,
    visitNumber: state.scene.visitCount || 1,
  }
}

/** Returns true if the given LogEntry belongs to the specified SceneBlueprint. */
export function isLogForScene(log: LogEntry, scene?: SceneBlueprint | null): boolean {
  if (!scene) return true
  if (log.sceneId && log.sceneId === scene.id) return true
  if (log.sceneName && scene.name && log.sceneName.toLowerCase().trim() === scene.name.toLowerCase().trim()) {
    return true
  }
  return false
}

/** Locks clickable choice buttons inside DM log entries so past decisions cannot be re-triggered. */
export function lockSceneLogChoices(state: GameState, sceneIdOrName?: string): void {
  if (!state?.log) return
  const normRef = sceneIdOrName ? sceneIdOrName.toLowerCase().trim() : undefined
  for (const entry of state.log) {
    if (entry.kind !== 'dm') continue
    if (!normRef) {
      entry.choicesLocked = true
    } else if (
      entry.sceneId === sceneIdOrName ||
      (entry.sceneName && entry.sceneName.toLowerCase().trim() === normRef)
    ) {
      entry.choicesLocked = true
    }
  }
}

/** Builds a concise, context-rich prompt so the AI DM seamlessly continues exploration after combat/initiative ends. */
export function buildPostCombatNarrationPrompt(
  state: GameState,
  outcome: 'victory' | 'combat_ended' = 'victory'
): string {
  const sceneName = state.scene?.name || 'this area'
  const defeatedFoes = Array.from(
    new Set(
      Object.values(state.entities)
        .filter((e) => (e.faction === 'enemy' || e.disposition === 'hostile') && e.hp <= 0)
        .map((e) => e.name)
    )
  ).slice(0, 6)

  const heroes = party(state)
  const woundedHeroes = heroes.filter((h) => h.hp > 0 && h.hp < h.maxHp * 0.5).map((h) => h.name)
  const downedHeroes = heroes.filter((h) => h.hp <= 0).map((h) => h.name)

  const partyNotes: string[] = []
  if (downedHeroes.length > 0) partyNotes.push(`Downed/unconscious: ${downedHeroes.join(', ')}`)
  if (woundedHeroes.length > 0) partyNotes.push(`Wounded (<50% HP): ${woundedHeroes.join(', ')}`)
  if (partyNotes.length === 0) partyNotes.push('Party stands ready and cohesive')

  const interactables = (state.scene?.interactables || [])
    .filter((i) => !i.hidden && i.state !== 'open' && i.state !== 'used')
    .slice(0, 3)
    .map((i) => i.name)
  const exits = (state.scene?.exits || [])
    .slice(0, 3)
    .map((ex) => `${ex.label}${ex.locked ? ' (sealed)' : ''}`)

  const details: string[] = []
  if (defeatedFoes.length > 0) details.push(`Fallen foes: ${defeatedFoes.join(', ')}`)
  details.push(`Party condition: ${partyNotes.join('; ')}`)
  if (interactables.length > 0) details.push(`Notable nearby features: ${interactables.join(', ')}`)
  if (exits.length > 0) details.push(`Available exits: ${exits.join(', ')}`)

  if (outcome === 'victory') {
    return `[Post-Combat Narrative Continuation: Victory in "${sceneName}"! ${details.join(' | ')}. Combat/initiative has just ended with all hostile threats vanquished. Seamlessly narrate the immediate aftermath as the dust settles—fallen foes, echoes in the chamber, and companions catching their breath—and offer 2-3 fresh [Tag] exploration choices for what the party does next.]`
  }

  return `[Post-Combat Narrative Continuation: Initiative ended in "${sceneName}". ${details.join(' | ')}. No hostile threats remain active and the party is returning to free exploration. Seamlessly continue the narrative of the scene and offer 2-3 fresh [Tag] exploration choices for what the party does next.]`
}

/** Backfills sceneId, sceneName, and visitNumber on any untagged logs using state.scene. */
export function tagLogsWithCurrentScene(state: GameState): void {
  if (!state?.scene || !state?.log) return
  const meta = sceneLogMeta(state)
  for (const entry of state.log) {
    if (!entry.sceneId) entry.sceneId = meta.sceneId
    if (!entry.sceneName) entry.sceneName = meta.sceneName
    if (entry.visitNumber === undefined) entry.visitNumber = meta.visitNumber
  }
}

function stripDmOptionsForSummary(rawText: string): string {
  if (!rawText) return ''
  const noJson = rawText.replace(/```(?:json)?[\s\S]*?```/gi, '').trim()
  const lines = noJson.split('\n')
  const kept: string[] = []
  let hitChoiceSection = false

  for (const line of lines) {
    const t = line.trim()
    if (!t) continue
    if (
      t === '***' ||
      t === '---' ||
      t === '___' ||
      /^(?:#{1,4}|\*\*)?\s*(?:what do you do|what is your next move|what will you do|how do you proceed|choices|options)/i.test(t)
    ) {
      hitChoiceSection = true
      continue
    }
    const isBracketOption = /^(?:[-*•]|\d+[.)])\s*(?:\*\*)?\[[^\]]+\]/.test(t)
    const isBoldOption = /^(?:[-*•]|\d+[.)])\s*\*\*[^*]{2,48}?\*\*\s*[:\-–—]/.test(t)
    if (isBracketOption || isBoldOption || (hitChoiceSection && /^(?:[-*•]|\d+[.)])\s+/.test(t))) {
      continue
    }
    if (/adjudicates?\s*(?:the\s+scene)?/i.test(t)) continue
    kept.push(t.replace(/\*\*/g, ''))
  }

  return kept.join(' ').replace(/\s+/g, ' ').trim()
}

function takeSentences(text: string, maxSentences: number, maxChars: number, fromEnd = false): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const parts = clean.split(/(?<=[.!?])\s+/).filter(Boolean)
  if (parts.length === 0) return clean.slice(0, maxChars)
  const slice = fromEnd ? parts.slice(-maxSentences) : parts.slice(0, maxSentences)
  let joined = slice.join(' ').trim()
  if (joined.length > maxChars) {
    joined = `${joined.slice(0, maxChars - 1).trimEnd()}…`
  }
  return joined
}

/** Computes and stores a ZoneSummary for the target scene (defaults to state.scene) and refreshes state.summary. */
export function updateZoneSummary(state: GameState, targetScene?: SceneBlueprint | null): ZoneSummary | null {
  const scene = targetScene || state.scene
  if (!scene || !scene.name) return null
  if (!state.zoneSummaries) state.zoneSummaries = {}

  const zoneLogs = (state.log || []).filter((l) => isLogForScene(l, scene))
  const existing = state.zoneSummaries[scene.id] || state.zoneSummaries[scene.name.toLowerCase().trim()]

  // 1. Narrative Summary from DM logs in this zone
  const dmProseEntries = zoneLogs
    .filter((l) => l.kind === 'dm' && l.text && !l.text.startsWith('⚠️'))
    .map((l) => stripDmOptionsForSummary(l.text))
    .map((t) =>
      t
        .replace(/^⛺\s*Campfire Haven\s*/i, '')
        .replace(/^🚶\s*(?:Leaving Camp|Return to Known Grounds|Fast Travel)\s*:?\s*/i, '')
        .trim()
    )
    .filter((t) => t.length > 12)

  let narrativeSummary = ''
  if (dmProseEntries.length === 0) {
    narrativeSummary = scene.description || existing?.narrativeSummary || `Explored ${scene.name}.`
  } else if (dmProseEntries.length === 1) {
    narrativeSummary = takeSentences(dmProseEntries[0], 3, 280)
  } else {
    const opening = takeSentences(dmProseEntries[0], 2, 160)
    const latest = takeSentences(dmProseEntries[dmProseEntries.length - 1], 2, 160, true)
    if (!latest || opening.includes(latest) || latest.includes(opening)) {
      narrativeSummary = opening.length >= latest.length ? opening : latest
    } else {
      narrativeSummary = `${opening} ${latest}`
    }
  }

  // 2. Key Events / Milestones from rolls, combat, system rewards, and player choices
  const keyEvents: string[] = []
  const seenEvents = new Set<string>()
  const pushEvent = (raw: string) => {
    const clean = raw.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
    if (!clean) return
    const key = clean.toLowerCase()
    if (seenEvents.has(key)) return
    seenEvents.add(key)
    keyEvents.push(clean.length > 110 ? `${clean.slice(0, 107)}…` : clean)
  }

  for (const l of zoneLogs) {
    if (l.roll && l.roll.kind !== 'initiative') {
      const r = l.roll
      const dcPart = r.dc ? ` vs DC ${r.dc} (${r.success ? 'Success' : 'Failure'})` : ''
      pushEvent(`🎲 ${r.label}: ${r.total}${dcPart}`)
      continue
    }
    if (l.kind === 'combat') {
      if (
        /victory|defeated|slain|retreat|ambush|eliminated|falls unconscious|hostile/i.test(l.text)
      ) {
        pushEvent(l.text.split('\n')[0])
      }
      continue
    }
    if (l.kind === 'system') {
      if (
        /level up|recruited|acquired|gold|quest|short rest|long rest|revealed|inspiration|used|opened|unlocked|consumed/i.test(
          l.text
        ) &&
        !/api key/i.test(l.text)
      ) {
        pushEvent(l.text.split('\n')[0])
      }
      continue
    }
    if (l.kind === 'player' && l.text.trim() && l.text.trim() !== '*') {
      pushEvent(`🗣️ ${l.text.trim()}`)
    }
  }

  const trimmedEvents = keyEvents.slice(-8)

  // 3. Status Snapshot
  const isLiveScene = Boolean(state.scene && (state.scene.id === scene.id || state.scene.name.toLowerCase().trim() === scene.name.toLowerCase().trim()))
  const livingEnemiesCount = isLiveScene
    ? Object.values(state.entities || {}).filter(
      (e) => e.hp > 0 && (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile'))
    ).length
    : (scene.enemies || []).length
  const livingNpcCount = isLiveScene
    ? Object.values(state.entities || {}).filter(
      (e) => e.hp > 0 && e.faction === 'npc' && e.disposition !== 'hostile'
    ).length
    : (scene.npcs || []).filter((n) => n.disposition !== 'hostile').length
  const alteredInteractables = (scene.interactables || []).filter(
    (i) => i.state && i.state !== 'closed' && i.state !== 'unlit'
  ).length

  const statusParts: string[] = []
  if (scene.isCamp) {
    statusParts.push('⛺ Safe Camp Sanctuary')
    const campCount = (state.campPartyIds || []).length
    if (campCount > 0) statusParts.push(`${campCount} companion${campCount > 1 ? 's' : ''} at camp`)
  } else {
    statusParts.push(
      livingEnemiesCount === 0
        ? '✓ Cleared of hostiles'
        : `⚔️ ${livingEnemiesCount} hostile${livingEnemiesCount > 1 ? 's' : ''} remaining`
    )
    if (livingNpcCount > 0) {
      statusParts.push(`${livingNpcCount} NPC${livingNpcCount > 1 ? 's' : ''}`)
    }
    if (alteredInteractables > 0) {
      statusParts.push(`${alteredInteractables} object${alteredInteractables > 1 ? 's' : ''} used/opened`)
    }
  }

  const summary: ZoneSummary = {
    sceneId: scene.id,
    sceneName: scene.name,
    theme: scene.theme,
    visitCount: Math.max(scene.visitCount || 1, existing?.visitCount || 1),
    lastVisitedAt: Date.now(),
    narrativeSummary,
    keyEvents: trimmedEvents,
    statusSnapshot: statusParts.join(' • '),
  }

  state.zoneSummaries[scene.id] = summary
  state.zoneSummaries[scene.name.toLowerCase().trim()] = summary

  // Refresh global rolling campaign summary across visited zones
  const uniqueChronicle: ZoneSummary[] = []
  const seenIds = new Set<string>()
  const visitedOrder = state.visited || []
  for (const vName of visitedOrder) {
    const zs = state.zoneSummaries[vName.toLowerCase().trim()]
    if (zs && !seenIds.has(zs.sceneId)) {
      seenIds.add(zs.sceneId)
      uniqueChronicle.push(zs)
    }
  }
  for (const zs of Object.values(state.zoneSummaries)) {
    if (zs && !seenIds.has(zs.sceneId)) {
      seenIds.add(zs.sceneId)
      uniqueChronicle.push(zs)
    }
  }
  state.summary = uniqueChronicle
    .map((z) => `[${z.sceneName} (${z.statusSnapshot})]: ${takeSentences(z.narrativeSummary, 2, 160)}`)
    .join('\n')

  return summary
}

/** Rebuilds ZoneSummary records for all scenes retained in state (useful when loading older saves). */
export function rebuildAllZoneSummaries(state: GameState): void {
  if (!state) return
  if (!state.zoneSummaries) state.zoneSummaries = {}
  const processedIds = new Set<string>()
  if (state.scenes) {
    for (const sc of Object.values(state.scenes)) {
      if (sc && !processedIds.has(sc.id)) {
        processedIds.add(sc.id)
        updateZoneSummary(state, sc)
      }
    }
  }
  if (state.scene && !processedIds.has(state.scene.id)) {
    updateZoneSummary(state, state.scene)
  }
}

/**
 * Generates a fresh DM arrival/return narration (plus zone-scoped action choices)
 * whenever the party enters Camp, leaves Camp, or travels between zones.
 */
export function buildZoneArrivalMessage(
  state: GameState,
  targetScene: SceneBlueprint,
  options: {
    mode: 'camp' | 'leave_camp' | 'travel'
    fromSceneName?: string
    hearthLabel?: string
    header?: string
    body?: string
  }
): string {
  const visitNum = targetScene.visitCount || 1
  const summaryKey = targetScene.id
  const priorSummary =
    state.zoneSummaries?.[summaryKey] ||
    state.zoneSummaries?.[targetScene.name.toLowerCase().trim()]
  const companionNames = (state.campPartyIds || [])
    .map((id) => state.entities[id]?.name)
    .filter(Boolean) as string[]

  if (options.mode === 'camp') {
    const returnLabel = options.fromSceneName || 'your previous region'
    const hearth = options.hearthLabel || 'Campfire'
    const header =
      visitNum > 1
        ? `⛺ **Returned to ${targetScene.name}** *(Visit #${visitNum})*`
        : `⛺ **${targetScene.name}**`
    const campCue =
      companionNames.length > 0
        ? `\n\nWaiting around camp: **${companionNames.join('**, **')}**.`
        : ''
    const memoryCue =
      visitNum > 1 && priorSummary?.statusSnapshot
        ? `\n\n> **Sanctuary Log:** ${priorSummary.statusSnapshot}`
        : ''

    return (
      `${header}\n\n` +
      `The party retreats from **${returnLabel}** to the sanctuary of camp. ${targetScene.description}${campCue}\n\n` +
      `Here you can catch your breath, speak with your companions, manage party gear at the **Camp Stash**, or take a **Long Rest** at **${hearth}** to restore all health and spell slots.${memoryCue}\n\n` +
      `***\n\n### What do you do at camp?\n` +
      `* **[Rest]** *Take a full 8-hour Long Rest to restore all health and spell slots.*\n` +
      `* **[Freeform Action]** *Confer with your companions around the sanctuary.*\n` +
      `* **[Freeform Action]** *Inspect the Camp Stash to manage weapons and equipment.*\n` +
      `* **[Travel]** *Leave Camp and return to ${returnLabel}.*`
    )
  }

  const headerText =
    options.header ||
    (options.mode === 'leave_camp'
      ? `🚶 **Leaving Camp — ${targetScene.name}**${visitNum > 1 ? ` *(Visit #${visitNum})*` : ''}`
      : `🗺️ **Arriving in ${targetScene.name}**`)
  const bodyText =
    options.body ||
    (options.mode === 'leave_camp'
      ? `The party breaks camp, shoulders their packs, and returns to **${targetScene.name}**, refreshed and ready for adventure.\n\n${targetScene.description}`
      : targetScene.description)

  const memoryCue =
    visitNum > 1 && priorSummary?.statusSnapshot
      ? `\n\n> **Zone Memory (Visit #${visitNum}):** ${priorSummary.statusSnapshot}`
      : ''

  const entities = Object.values(state.entities || {})
  const livingFoes = entities.filter(
    (e) => (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile')) && e.hp > 0
  )
  const friendlyNpcs = entities.filter(
    (e) => e.faction === 'npc' && e.disposition !== 'hostile' && e.hp > 0
  )
  const notableObj = (targetScene.interactables || []).find(Boolean)

  const choiceLines: string[] = []
  if (livingFoes.length > 0) {
    choiceLines.push(
      `* **[Stealth]** *Survey ${livingFoes[0].name} and scout positions before engaging (${livingFoes.length} hostile${livingFoes.length === 1 ? '' : 's'} nearby).*`
    )
    choiceLines.push(
      `* **[Combat]** *Advance directly toward ${livingFoes[0].name} ready for battle.*`
    )
  } else if (friendlyNpcs.length > 0) {
    choiceLines.push(
      `* **[Talk]** *Speak with ${friendlyNpcs[0].name} about local events and leads.*`
    )
  }
  if (notableObj) {
    choiceLines.push(
      `* **[Investigate]** *Examine ${notableObj.name} closely for clues, loot, or secrets.*`
    )
  } else {
    choiceLines.push(
      `* **[Investigate]** *Scout ${targetScene.name} for tracks, hidden caches, or points of interest.*`
    )
  }
  choiceLines.push(`* **[Freeform Action]** *Take your own custom approach in ${targetScene.name}.*`)

  const separator = options.mode === 'travel' && !options.header?.endsWith('\n') ? ': ' : '\n\n'
  const introBlock = options.mode === 'travel' && options.header && options.body
    ? `${options.header}${separator}${options.body}`
    : `${headerText}\n\n${bodyText}`

  return (
    `${introBlock}${memoryCue}\n\n` +
    `***\n\n### What do you do?\n` +
    choiceLines.join('\n')
  )
}

export function clone<T>(v: T): T {
  return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v))
}

export function party(state: GameState): Entity[] {
  const activeIds = (state.partyIds || []).slice(0, MAX_ACTIVE_PARTY)
  return activeIds.map((id) => state.entities[id]).filter(Boolean)
}

/**
 * Returns all companions currently resting at camp.
 */
export function getCampCompanions(state: GameState): Entity[] {
  return (state.campPartyIds || []).map((id) => state.entities[id]).filter(Boolean)
}

/**
 * Returns all recruited company members across both the active party and the camp roster.
 */
export function getAllRosterMembers(state: GameState): Entity[] {
  const active = party(state)
  const camp = getCampCompanions(state)
  return [...active, ...camp]
}
export const getAllCompanyMembers = getAllRosterMembers

/**
 * Synchronizes XP and progression across all fellowship members (active party and camp companions).
 * Ensures no companion is stranded with less XP than their level threshold, and
 * synchronizes companions resting at camp to the active party's benchmark XP so they never fall behind.
 * Also strictly enforces that the active party does not exceed 4 members (excess stays at camp).
 */
export function syncCompanyXp(state: GameState): boolean {
  if (!state.campPartyIds) state.campPartyIds = []

  // Clean up any accidental duplicate companion clones
  removeDuplicateCompanyMembers(state)

  // Strict Active Party Cap (Max 4): Relocate any excess beyond 4 to camp
  if (state.partyIds.length > MAX_ACTIVE_PARTY) {
    const excess = state.partyIds.splice(MAX_ACTIVE_PARTY)
    for (const eid of excess) {
      if (!state.campPartyIds.includes(eid)) {
        state.campPartyIds.push(eid)
      }
    }
  }
  // Ensure partyIds and campPartyIds are disjoint
  state.campPartyIds = state.campPartyIds.filter((cid) => !state.partyIds.includes(cid))

  const activeHeroes = party(state)
  if (activeHeroes.length === 0) return false

  // Benchmark XP from the active party
  const benchmarkXp = Math.max(0, ...activeHeroes.map((h) => h.xp || 0))

  let modified = false
  const company = getAllRosterMembers(state)

  for (const comp of company) {
    const lvl = Math.max(1, comp.level || 1)
    const minLevelXp = XP_THRESHOLDS[lvl - 1] || 0
    if (typeof comp.xp !== 'number' || Number.isNaN(comp.xp)) {
      comp.xp = minLevelXp
      modified = true
    }

    // 1. Ensure companion XP is never below the baseline floor of their current level
    if (comp.xp < minLevelXp) {
      comp.xp = minLevelXp
      modified = true
    }

    // 2. Synchronize camp companion XP if they lagged behind active adventurers
    if (benchmarkXp > comp.xp) {
      comp.xp = benchmarkXp
      modified = true
    }
  }

  return modified
}

export function living(state: GameState): Entity[] {
  return Object.values(state.entities).filter((e) => e.hp > 0)
}

export function hostiles(state: GameState): Entity[] {
  return Object.values(state.entities).filter((e) => e.hp > 0 && (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile')))
}

/** Computes the D&D 5e-style Combat Rating and difficulty classification for the active encounter. */
export function getEncounterRating(state: GameState): EncounterRating {
  const livingParty = party(state).filter((p) => p.hp > 0)
  const currentHostiles = hostiles(state)
  return calculateEncounterRating(
    livingParty.length > 0 ? livingParty : party(state),
    currentHostiles
  )
}

/** Fuzzy lookup by id or (case-insensitive, markdown-stripped) name — LLMs sometimes use names with bolding/markdown. */
export function findEntity(state: GameState, ref: string | undefined): Entity | undefined {
  if (!ref) return undefined
  if (state.entities[ref]) return state.entities[ref]
  const cleaned = ref.replace(/[*_~`#[\]()!✦]/g, '').toLowerCase().trim()
  const all = Object.values(state.entities)
  const exact = all.find((e) => e.name.toLowerCase() === cleaned)
  if (exact) return exact
  const partial = all.find(
    (e) => e.name.toLowerCase().includes(cleaned) || (cleaned.length > 2 && cleaned.includes(e.name.toLowerCase()))
  )
  if (partial) return partial
  const r = ref.toLowerCase().trim()
  return all.find((e) => e.name.toLowerCase() === r) ?? all.find((e) => e.name.toLowerCase().includes(r) || r.includes(e.name.toLowerCase()))
}

/**
 * Returns true if the given scene or scene name refers to a party Camp sanctuary
 * (which has its own dedicated header action rather than being a saved World Map location).
 */
export function isCampScene(
  scene?: SceneBlueprint | null,
  name?: string,
  state?: GameState | null
): boolean {
  if (scene?.isCamp || scene?.id === 'camp_sanctuary') return true
  const norm = name?.toLowerCase().trim()
  if (!norm) return false
  if (norm === 'camp_sanctuary') return true

  if (state?.scenes) {
    const direct = state.scenes[norm]
    if (direct && (direct.isCamp || direct.id === 'camp_sanctuary')) return true
    for (const s of Object.values(state.scenes)) {
      if (s && s.name?.toLowerCase().trim() === norm && (s.isCamp || s.id === 'camp_sanctuary')) {
        return true
      }
    }
  }

  if (state?.zoneSummaries) {
    const directSummary = state.zoneSummaries[norm]
    if (
      directSummary &&
      (directSummary.sceneId === 'camp_sanctuary' ||
        directSummary.statusSnapshot?.includes('Safe Camp Sanctuary'))
    ) {
      return true
    }
    for (const z of Object.values(state.zoneSummaries)) {
      if (
        z &&
        z.sceneName?.toLowerCase().trim() === norm &&
        (z.sceneId === 'camp_sanctuary' || z.statusSnapshot?.includes('Safe Camp Sanctuary'))
      ) {
        return true
      }
    }
  }

  return false
}

/**
 * True if a scene name is a generic exit placeholder (never a real navigable region).
 */
export function isPlaceholderSceneName(name?: string): boolean {
  const n = (name || '').trim()
  if (!n) return false
  return /^(?:back\s+the\s+way\s+the\s+party\s+came|the\s+way\s+you\s+came|deeper\s+into\s+the\s+unknown|somewhere\s+unknown|previous_location)$/i.test(n)
}

/**
 * Removes any Camp sanctuary entries from `state.visited` and `state.scenes`
 * so Camp never appears as a saved World Map location while keeping its ZoneSummary log metadata intact.
 */
export function pruneCampFromWorldAtlas(state: GameState): void {
  if (!state) return
  if (Array.isArray(state.visited)) {
    state.visited = state.visited.filter((v) => v && !isCampScene(undefined, v, state))
  }
  if (state.scenes) {
    for (const [key, sc] of Object.entries(state.scenes)) {
      if (!sc || isCampScene(sc, sc.name || key, state) || key === 'camp_sanctuary') {
        delete state.scenes[key]
      }
    }
  }
}

/** Move into a new scene: party at the entry, scene enemies/NPCs spawned, combat cleared. Retains all created areas for future returns. */
export function enterScene(state: GameState, scene: SceneBlueprint): void {
  if (!state.scenes) state.scenes = {}

  // 1. Strict Active Party Cap Enforcement (Max 4):
  // Guarantee active party never exceeds 4 heroes! Any excess beyond 4 MUST stay at camp!
  if (!state.campPartyIds) state.campPartyIds = []
  if (state.partyIds.length > MAX_ACTIVE_PARTY) {
    const excess = state.partyIds.splice(MAX_ACTIVE_PARTY)
    for (const eid of excess) {
      if (!state.campPartyIds.includes(eid)) {
        state.campPartyIds.push(eid)
      }
    }
  }
  state.campPartyIds = state.campPartyIds.filter((cid) => !state.partyIds.includes(cid))

  // 2. Synchronize fellowship XP so all companions stay on pace
  syncCompanyXp(state)

  // If leaving an existing scene, archive its latest state (e.g. looted chests, defeated enemies, living NPCs)
  if (state.scene) {
    // Tag any untagged logs from the outgoing scene, lock its historical DM choices, and refresh its ZoneSummary
    tagLogsWithCurrentScene(state)
    lockSceneLogChoices(state, state.scene.id)

    const livingEnemyIds = new Set(
      Object.values(state.entities)
        .filter((e) => e.faction === 'enemy' && e.hp > 0)
        .map((e) => e.id)
    )
    state.scene.enemies = state.scene.enemies.filter((se) => livingEnemyIds.has(se.id))

    // Preserve NPC statuses (slain NPCs stay dead; disposition changes persist)
    const livingNpcIds = new Set(
      Object.values(state.entities)
        .filter((e) => (e.faction === 'npc' || e.isNpc === true) && e.hp > 0)
        .map((e) => e.id)
    )
    state.scene.npcs = (state.scene.npcs || []).filter((sn) => livingNpcIds.has(sn.id))
    for (const sn of state.scene.npcs) {
      const live = state.entities[sn.id]
      if (live && live.disposition) {
        sn.disposition = live.disposition
      }
    }

    if (!isCampScene(state.scene, state.scene.name, state)) {
      state.scenes[state.scene.id] = state.scene
      state.scenes[state.scene.name.toLowerCase().trim()] = state.scene
    }
    updateZoneSummary(state, state.scene)
  }

  // Check if destination scene was previously created and retained
  const normDest = scene.name.toLowerCase().trim()
  const isDestCamp = isCampScene(scene, scene.name, state)
  const retained = isDestCamp
    ? undefined
    : state.scenes[scene.id] ||
    state.scenes[normDest] ||
    Object.values(state.scenes).find((s) => s.name.toLowerCase().trim() === normDest)

  const activeScene = retained || scene
  if (isDestCamp) {
    const prevVisits =
      state.zoneSummaries?.[scene.id]?.visitCount ||
      state.zoneSummaries?.[normDest]?.visitCount ||
      0
    activeScene.visitCount = prevVisits + 1
  } else {
    activeScene.visitCount = (activeScene.visitCount || 0) + 1
  }

  // Lock any historical DM decision options from prior visits to this destination scene
  lockSceneLogChoices(state, activeScene.id)
  if (activeScene.name) {
    lockSceneLogChoices(state, activeScene.name)
  }

  for (const id of Object.keys(state.entities)) if (state.entities[id].faction !== 'party') delete state.entities[id]
  state.scene = activeScene
  // Tag any untagged logs (e.g. starter narration created before enterScene) to the newly entered scene
  tagLogsWithCurrentScene(state)
  state.combat = emptyCombat()
  const members = party(state)
  // Leader first
  members.sort((a, b) => (a.id === state.leaderId ? -1 : b.id === state.leaderId ? 1 : 0))
  const grid = buildGrid(activeScene)
  const taken = new Set<number>()
  members.forEach((m, i) => {
    const s = activeScene.partySpawns[i] ?? activeScene.partySpawns[0] ?? { x: 1, z: 1 }
    const p = nearestFree(grid, s.x, s.z, taken) ?? s
    taken.add(idx(grid, p.x, p.z))
    m.x = p.x
    m.z = p.z
    m.conditions = m.conditions.filter((c) => c.turns < 0)
  })
  if (state.gold === undefined) {
    state.gold = getPartyGold(state)
  }
  syncGoldItem(state)
  const partyLevel = Math.max(1, ...members.map((m) => m.level || 1))
  for (const e of activeScene.enemies) state.entities[e.id] = createEnemy(e.template, e.id, e.name, e.x, e.z, partyLevel)
  const companyIds = new Set([...state.partyIds, ...(state.campPartyIds || [])])
  const companyNames = new Set(
    getAllRosterMembers(state).map((m) => m.name.toLowerCase().trim())
  )
  for (const n of activeScene.npcs) {
    // Prevent recruited party/camp companions from ever duplicate-spawning as scene NPCs
    if (companyIds.has(n.id) || companyNames.has(n.name.toLowerCase().trim())) {
      continue
    }
    const isSlain = state.slain && (state.slain.includes(n.name) || state.slain.some((s) => s.startsWith(n.name)))
    if (isSlain) continue
    state.entities[n.id] = createNpc(n)
  }

  // If this is Camp Sanctuary, place camp companions so they physically appear in 3D around the haven!
  if (activeScene.isCamp && state.campPartyIds && state.campPartyIds.length > 0) {
    const campCompanionSlots = [
      { x: 3, z: 4 },
      { x: 11, z: 4 },
      { x: 5, z: 8 },
      { x: 9, z: 8 },
    ]
    state.campPartyIds.forEach((cid, idxSlot) => {
      const campHero = state.entities[cid]
      if (campHero) {
        const slot = campCompanionSlots[idxSlot % campCompanionSlots.length]
        const freePos = nearestFree(grid, slot.x, slot.z, taken) ?? slot
        taken.add(idx(grid, freePos.x, freePos.z))
        campHero.x = freePos.x
        campHero.z = freePos.z

        // Ensure camp companions are represented in scene.npcs for 3D placement & camp dialogue!
        if (!activeScene.npcs.some((n) => n.id === campHero.id)) {
          activeScene.npcs.push({
            id: campHero.id,
            name: campHero.name,
            x: campHero.x,
            z: campHero.z,
            description: `${campHero.name}, resting companion at camp.`,
            disposition: 'friendly',
            role: campHero.archetype || 'vanguard',
            dialogue: '"Good to see you resting, friend. Let me know when you need me in the vanguard."',
          })
        }
      }
    })
  } else if (!activeScene.isCamp && state.campPartyIds && state.campPartyIds.length > 0) {
    // When not in Camp Sanctuary, keep camp companions safely resting off-grid (-999, -999)
    for (const cid of state.campPartyIds) {
      const campHero = state.entities[cid]
      if (campHero) {
        campHero.x = -999
        campHero.z = -999
      }
    }
  }

  if (!isDestCamp) {
    if (!state.visited.some((v) => v.toLowerCase().trim() === normDest)) {
      state.visited.push(activeScene.name)
    }
    state.scenes[activeScene.id] = activeScene
    state.scenes[normDest] = activeScene
  }
  pruneCampFromWorldAtlas(state)
  updateZoneSummary(state, activeScene)
}

function addItem(inv: Item[], item: Item) {
  const enriched = enrichItemStats(item)
  const existing = inv.find((i) => i.name.toLowerCase() === enriched.name.toLowerCase())
  if (existing) {
    existing.quantity += Math.max(1, enriched.quantity || 1)
    if (!existing.slot && enriched.slot) existing.slot = enriched.slot
    if (!existing.bonuses && enriched.bonuses) existing.bonuses = enriched.bonuses
    if (!existing.rarity && enriched.rarity) existing.rarity = enriched.rarity
  } else {
    inv.push({ ...enriched, quantity: Math.max(1, enriched.quantity || 1) })
  }
}

export interface LevelUpChoices {
  attributeBoosts?: Partial<Record<Attribute, number>>
  chosenSubclassId?: string
  chosenFeatId?: string
  unlockedAbilityId?: string
}

export function applyLevelUp(
  state: GameState,
  entityId: string,
  choices: LevelUpChoices = {}
): {
  success: boolean
  newLevel: number
  newMaxHp: number
  abilityName?: string
  subclassName?: string
  featName?: string
} {
  const m = state.entities[entityId]
  if (!m || m.faction !== 'party' || !m.archetype) {
    return { success: false, newLevel: m?.level || 1, newMaxHp: m?.maxHp || 10 }
  }

  const nextLevel = m.level + 1
  m.level = nextLevel

  // 1. Subclass Specialization
  let subclassName: string | undefined
  if (choices.chosenSubclassId && SUBCLASSES[choices.chosenSubclassId]) {
    const sc = SUBCLASSES[choices.chosenSubclassId]
    m.subclass = sc.id
    m.subclassName = sc.name
    subclassName = sc.name
    if (!m.passives) m.passives = []
    if (!m.passives.includes(sc.passiveName)) {
      m.passives.push(sc.passiveName)
    }
    // Subclass passives mechanical boosts
    if (sc.id === 'juggernaut') {
      m.defense += 1
    } else if (sc.id === 'shadow_dancer') {
      m.defense += 1
      m.speed += 1
    }
  }

  // 2. Feats vs Attribute Score Improvement
  let featName: string | undefined
  if (choices.chosenFeatId && FEATS[choices.chosenFeatId]) {
    const feat = FEATS[choices.chosenFeatId]
    if (!m.feats) m.feats = []
    if (!m.feats.includes(feat.id)) {
      m.feats.push(feat.id)
    }
    featName = feat.name

    // Apply feat mechanical bonuses
    if (feat.id === 'tough') {
      m.maxHp += nextLevel * 3
    } else if (feat.id === 'mobile') {
      m.speed += 2
    } else if (feat.id === 'heavy_armor_master') {
      m.defense += 1
    }
  } else if (choices.attributeBoosts) {
    // Apply attribute boosts
    for (const [attr, boost] of Object.entries(choices.attributeBoosts)) {
      if (boost && m.attributes[attr as Attribute] !== undefined) {
        m.attributes[attr as Attribute] += boost
      }
    }
  }

  // 3. Recalculate Max HP & heal
  const arch = ARCHETYPES[m.archetype]
  const oldMaxHp = m.maxHp
  let baseCalculatedHp = maxHpFor({ ...arch, attributes: m.attributes }, nextLevel)
  if (m.feats?.includes('tough')) {
    baseCalculatedHp += nextLevel * 3
  }
  m.maxHp = Math.max(m.maxHp, baseCalculatedHp)
  m.hp = Math.min(m.maxHp, m.hp + (m.maxHp - oldMaxHp))

  // 4. Unlock Ability: Check chosen ability, subclass ability, or base class unlock
  let abilityName: string | undefined
  let abilityToUnlock = choices.unlockedAbilityId

  if (!abilityToUnlock && m.subclass && SUBCLASSES[m.subclass]) {
    const scUnlock = SUBCLASSES[m.subclass].unlocksByLevel[nextLevel]
    if (scUnlock) abilityToUnlock = scUnlock.abilityId
  }

  if (!abilityToUnlock) {
    const classUnlock = CLASS_LEVEL_UNLOCKS[m.archetype]?.[nextLevel]
    if (classUnlock) abilityToUnlock = classUnlock.abilityId
  }

  if (abilityToUnlock && !m.abilities.includes(abilityToUnlock)) {
    m.abilities.push(abilityToUnlock)
    abilityName = ABILITIES[abilityToUnlock]?.name || abilityToUnlock
  }

  // 5. Replenish ability uses
  m.abilityUses = initialUses(m.abilities)

  // 6. Log adventure entry
  const parts: string[] = [`⭐ **LEVEL UP!** ${m.name} reached Level ${nextLevel}! (Max HP: ${m.maxHp})`]
  if (subclassName) parts.push(`Specialization: **${subclassName}**`)
  if (abilityName) parts.push(`New Power: **${abilityName}**`)
  if (featName) parts.push(`New Feat: **${featName}**`)
  state.log.push(makeLog('system', parts.join(' | '), sceneLogMeta(state)))
  updateZoneSummary(state)

  return { success: true, newLevel: nextLevel, newMaxHp: m.maxHp, abilityName, subclassName, featName }
}

export function awardXp(state: GameState, amount: number, autoLevel = false): string[] {
  const lines: string[] = []
  const validAmount = Math.round(Number(amount) || 0)
  if (validAmount <= 0) return lines

  // Synchronize fellowship progression before awarding new experience
  syncCompanyXp(state)

  // Shared Fellowship XP: Award experience to all company members (active party AND camp companions)!
  const company = getAllRosterMembers(state)
  const visitedIds = new Set<string>()
  for (const m of company) {
    visitedIds.add(m.id)
    m.xp = (Number(m.xp) || 0) + validAmount
    const targetLevel = levelForXp(m.xp)
    if (targetLevel > m.level && m.archetype) {
      if (autoLevel) {
        applyLevelUp(state, m.id)
        lines.push(`⭐ ${m.name} reached Level ${m.level}! (Max HP ${m.maxHp})`)
      } else {
        lines.push(`⭐ ${m.name} has gained enough experience to LEVEL UP! (Level ${targetLevel} Ready)`)
      }
    }
  }
  // Ensure any other party-faction entity in state.entities also receives the XP
  for (const ent of Object.values(state.entities || {})) {
    if (ent && ent.faction === 'party' && !visitedIds.has(ent.id)) {
      ent.xp = (Number(ent.xp) || 0) + validAmount
    }
  }
  return [`The party gains ${validAmount} XP.`, ...lines]
}

export function orderEffectsForExecution<T extends { type?: string }>(list: T[]): T[] {
  const priority = (t?: string): number => {
    if (t === 'spawn_enemy' || t === 'spawn_npc') return 0
    if (t === 'set_disposition') return 1
    if (t === 'start_combat' || t === 'end_combat') return 3
    return 2
  }
  return list
    .map((item, idx) => ({ item, idx, p: priority(item?.type) }))
    .sort((a, b) => (a.p !== b.p ? a.p - b.p : a.idx - b.idx))
    .map((entry) => entry.item)
}

function resolveDynamicSpawnOrigin(
  state: GameState,
  placement?: PlacementZone,
  isHostile?: boolean
): { x: number; z: number } {
  const scene = state.scene
  const w = Math.max(6, scene?.width || 16)
  const d = Math.max(6, scene?.depth || 16)
  const clampX = (val: number) => Math.max(1, Math.min(w - 2, Math.round(val)))
  const clampZ = (val: number) => Math.max(1, Math.min(d - 2, Math.round(val)))
  const cx = Math.floor(w / 2)
  const cz = Math.floor(d / 2)
  const leader = state.entities[state.leaderId] || party(state)[0]

  if (placement) {
    switch (placement) {
      case 'north':
      case 'row_north':
        return { x: clampX(cx), z: clampZ(2) }
      case 'south':
      case 'row_south':
        return { x: clampX(cx), z: clampZ(d - 3) }
      case 'east':
      case 'row_east':
        return { x: clampX(w - 3), z: clampZ(cz) }
      case 'west':
      case 'row_west':
        return { x: clampX(2), z: clampZ(cz) }
      case 'center':
        return { x: clampX(cx), z: clampZ(cz) }
      case 'chokepoint':
      case 'barricade_line':
        return { x: clampX(cx), z: clampZ(Math.floor(d * 0.35)) }
      case 'high_ground': {
        if (scene?.heights && scene.heights.length === w * d) {
          const g = buildGrid(scene, { entities: Object.values(state.entities) })
          let best: { x: number; z: number } | null = null
          let bestDist = -1
          for (let cellIdx = 0; cellIdx < scene.heights.length; cellIdx++) {
            if (scene.heights[cellIdx] >= 1 && Number.isFinite(g.cost[cellIdx])) {
              const hx = cellIdx % w
              const hz = Math.floor(cellIdx / w)
              const dist = leader ? Math.hypot(hx - leader.x, hz - leader.z) : 0
              if (dist > bestDist) {
                bestDist = dist
                best = { x: hx, z: hz }
              }
            }
          }
          if (best) return best
        }
        return { x: clampX(cx), z: clampZ(Math.floor(d * 0.25)) }
      }
      case 'flanking':
      case 'ambush_corridor': {
        if (leader) {
          const fx = leader.x < cx ? Math.min(w - 3, leader.x + 4) : Math.max(2, leader.x - 4)
          const fz = leader.z < cz ? Math.min(d - 3, leader.z + 3) : Math.max(2, leader.z - 3)
          return { x: clampX(fx), z: clampZ(fz) }
        }
        return { x: clampX(cx + 3), z: clampZ(cz) }
      }
      case 'corner': {
        const corners = [
          { x: clampX(2), z: clampZ(2) },
          { x: clampX(w - 3), z: clampZ(2) },
          { x: clampX(2), z: clampZ(d - 3) },
          { x: clampX(w - 3), z: clampZ(d - 3) },
        ]
        if (leader) {
          corners.sort((a, b) => Math.hypot(b.x - leader.x, b.z - leader.z) - Math.hypot(a.x - leader.x, a.z - leader.z))
        }
        return corners[0]
      }
      case 'edge': {
        const edges = [
          { x: clampX(cx), z: clampZ(2) },
          { x: clampX(cx), z: clampZ(d - 3) },
          { x: clampX(2), z: clampZ(cz) },
          { x: clampX(w - 3), z: clampZ(cz) },
        ]
        if (leader) {
          edges.sort((a, b) => Math.hypot(b.x - leader.x, b.z - leader.z) - Math.hypot(a.x - leader.x, a.z - leader.z))
        }
        return edges[0]
      }
      default:
        break
    }
  }

  if (isHostile) {
    if (scene?.exits && scene.exits.length > 0 && leader) {
      const sortedExits = [...scene.exits].sort(
        (a, b) => Math.hypot(b.x - leader.x, b.z - leader.z) - Math.hypot(a.x - leader.x, a.z - leader.z)
      )
      const farExit = sortedExits[0]
      const ex = clampX(farExit.x === 0 ? 1 : farExit.x >= w - 1 ? w - 2 : farExit.x)
      const ez = clampZ(farExit.z === 0 ? 1 : farExit.z >= d - 1 ? d - 2 : farExit.z)
      if (Math.hypot(ex - leader.x, ez - leader.z) >= 4) {
        return { x: ex, z: ez }
      }
    }
    if (leader) {
      const tx = leader.x < cx ? Math.min(w - 3, leader.x + 6) : Math.max(2, leader.x - 6)
      const tz = leader.z < cz ? Math.min(d - 3, leader.z + 5) : Math.max(2, leader.z - 5)
      return { x: clampX(tx), z: clampZ(tz) }
    }
    return { x: clampX(cx), z: clampZ(2) }
  }

  return { x: clampX(cx), z: clampZ(cz) }
}

function chooseNpcCombatAbilities(role?: string, description?: string): string[] {
  const combined = `${role || ''} ${description || ''}`
  if (/\b(archer|bow|crossbow|sniper|ranger|hunter|sharpshooter|marksman|gunner|musket|rifle|pistol|scout)\b/i.test(combined)) {
    return ['shortbow', 'rusty_scimitar']
  }
  if (/\b(mage|wizard|sorcerer|warlock|arcanist|cultist|occultist|witch|shaman|necromancer|alchemist|scholar|priest|cleric|acolyte|inquisitor)\b/i.test(combined)) {
    return ['ember_bolt', 'rusty_scimitar']
  }
  if (/\b(assassin|rogue|thief|cutthroat|bandit|brigand|outlaw|smuggler|spy|stalker|shadow)\b/i.test(combined)) {
    return ['twin_daggers', 'shortbow']
  }
  return ['cleaving_strike']
}

function registerHostileIntoActiveCombat(state: GameState, entity: Entity): void {
  if (!state.combat?.active || entity.hp <= 0) return
  if (entity.faction !== 'enemy' && entity.disposition !== 'hostile') return
  if (!Array.isArray(state.combat.order)) state.combat.order = []
  if (!state.combat.order.includes(entity.id)) {
    state.combat.order.push(entity.id)
  }
  if (!state.combat.combatantResources) state.combat.combatantResources = {}
  if (!state.combat.combatantResources[entity.id]) {
    state.combat.combatantResources[entity.id] = {
      actionAvailable: true,
      bonusAvailable: true,
      reactionAvailable: true,
      movementLeft: entity.speed || 6,
      turnEnded: false,
    }
  }
}

/** Apply a single effect. Returns human-readable log lines. Combat/turn effects are left to the caller. */
export function applyEffect(state: GameState, fx: Effect): string[] {
  const lines: string[] = []
  switch (fx.type) {
    case 'damage': {
      const t = findEntity(state, fx.targetId)
      if (!t || t.hp <= 0) break
      let remainingDmg = Math.max(0, Math.round(fx.amount))
      if ((t.tempHp || 0) > 0 && remainingDmg > 0) {
        const absorbed = Math.min(t.tempHp || 0, remainingDmg)
        t.tempHp = (t.tempHp || 0) - absorbed
        remainingDmg -= absorbed
      }
      t.hp = Math.max(0, t.hp - remainingDmg)
      if (t.hp === 0) {
        if (t.faction === 'party') {
          t.deathSaves = { successes: 0, failures: 0, stabilized: false, dead: false }
          if (!t.conditions.some((c) => c.id === 'prone')) {
            t.conditions.push({ id: 'prone', name: 'Prone', turns: -1 })
          }
          lines.push(`💀 **${t.name} falls unconscious!** Their body collapses to the ground and must roll Death Saving Throws on their turns!`)
        } else {
          lines.push(`☠️ ${t.name} is defeated!`)
          if (!state.slain) state.slain = []
          const record = `${t.name}${t.role ? ` (${t.role})` : ''}`
          if (!state.slain.includes(record)) state.slain.push(record)
          markRecurringNpcSlain(state, t.name)
          if (state.scene?.npcs) {
            state.scene.npcs = state.scene.npcs.filter((sn) => sn.id !== t.id && sn.name !== t.name)
          }
        }
      }
      break
    }
    case 'heal': {
      const t = findEntity(state, fx.targetId)
      if (!t) break
      const wasDown = t.hp <= 0
      t.hp = Math.min(t.maxHp, t.hp + Math.max(0, Math.round(fx.amount)))
      if (wasDown && t.hp > 0) {
        t.deathSaves = undefined
        t.conditions = t.conditions.filter((c) => c.id !== 'prone')
        lines.push(`✨ **${t.name} is healed and rises back to their feet!**`)
      }
      break
    }
    case 'temp_hp': {
      const t = findEntity(state, fx.targetId)
      if (!t || t.hp <= 0) break
      const amt = Math.max(0, Math.round(fx.amount))
      t.tempHp = Math.max(t.tempHp || 0, amt)
      break
    }
    case 'condition': {
      const t = findEntity(state, fx.targetId)
      if (!t || !fx.condition?.id) break
      if (
        fx.condition.id === 'prone' &&
        (t.subclass?.toLowerCase() === 'juggernaut' || t.passives?.some((p) => p.toLowerCase().includes('iron plate')))
      ) {
        lines.push(`🛡️ **Iron Plate**: ${t.name} stands firm and cannot be knocked Prone!`)
        break
      }
      t.conditions = t.conditions.filter((c) => c.id !== fx.condition.id)
      t.conditions.push({ ...fx.condition })
      break
    }
    case 'remove_condition': {
      const t = findEntity(state, fx.targetId)
      if (t) t.conditions = t.conditions.filter((c) => c.id !== fx.conditionId)
      break
    }
    case 'move': {
      const t = findEntity(state, fx.targetId)
      if (!t || !state.scene) break
      const g = buildGrid(state.scene, { entities: Object.values(state.entities), ignore: [t.id] })
      const p = nearestFree(g, fx.x, fx.z)
      if (p) {
        t.x = p.x
        t.z = p.z
      }
      break
    }
    case 'spawn_enemy': {
      if (!state.scene) break
      const id = fx.id ?? uid('foe')
      const g = buildGrid(state.scene, { entities: Object.values(state.entities) })
      const spawnOrigin =
        fx.x !== undefined && fx.z !== undefined
          ? { x: fx.x, z: fx.z }
          : fx.placement
          ? resolveDynamicSpawnOrigin(state, fx.placement, true)
          : { x: Math.floor(state.scene.width / 2), z: 2 }
      const p = nearestFree(g, spawnOrigin.x, spawnOrigin.z) ?? { x: 1, z: 1 }
      const partyEntities = (state.partyIds || []).map((pid: string) => state.entities[pid]).filter((e): e is Entity => Boolean(e))
      const partyLevel = partyEntities.length > 0 ? Math.max(...partyEntities.map((e: Entity) => e.level || 1)) : 1
      const created = createEnemy(fx.template, id, fx.name, p.x, p.z, partyLevel)
      state.entities[id] = created
      if (!state.scene.enemies.some((e) => e.id === id)) {
        state.scene.enemies.push({
          id,
          name: created.name,
          template: created.template || fx.template,
          x: p.x,
          z: p.z,
          ...(created.isBoss ? { isBoss: true } : {}),
        })
      }
      registerHostileIntoActiveCombat(state, created)
      lines.push(`${created.name} appears!`)
      break
    }
    case 'spawn_npc': {
      if (!state.scene) break
      const id = fx.id ?? uid('npc')
      const isHostile = fx.disposition === 'hostile'
      const g = buildGrid(state.scene, { entities: Object.values(state.entities) })
      const spawnOrigin =
        fx.x !== undefined && fx.z !== undefined
          ? { x: fx.x, z: fx.z }
          : resolveDynamicSpawnOrigin(state, fx.placement, isHostile)
      const p = nearestFree(g, spawnOrigin.x, spawnOrigin.z) ?? { x: 1, z: 1 }
      const partyEntities = (state.partyIds || []).map((pid: string) => state.entities[pid]).filter((e): e is Entity => Boolean(e))
      const partyLevel = partyEntities.length > 0 ? Math.max(...partyEntities.map((e: Entity) => e.level || 1)) : 1
      const abilities = chooseNpcCombatAbilities(fx.role, fx.description)
      const scaledMaxHp = isHostile ? 12 + partyLevel * 5 : 14
      const scaledDefense = isHostile ? Math.min(18, 12 + Math.floor((partyLevel - 1) / 2)) : 12
      const combatStat = isHostile ? 12 + Math.floor((partyLevel - 1) / 2) : 10
      const xpValue = isHostile
        ? partyLevel <= 1
          ? 50
          : partyLevel === 2
          ? 100
          : partyLevel === 3
          ? 200
          : 200 + (partyLevel - 3) * 150
        : 50
      const disposition = fx.disposition ?? 'friendly'
      const dialogue =
        fx.dialogue ||
        (isHostile ? '"Draw steel — you will not leave here alive!"' : `${fx.name} nods in greeting.`)

      const inferredNpc = inferGenderPresentation(`${fx.name} ${fx.role} ${fx.description}`)
      const npcBodyFrame =
        fx.bodyFrame ??
        (fx.gender === 'female' ? 'feminine' : fx.gender === 'nonbinary' ? 'androgynous' : fx.gender === 'male' ? 'masculine' : inferredNpc.bodyFrame)
      const npcPronouns =
        fx.gender === 'female' ? 'she/her' : fx.gender === 'nonbinary' ? 'they/them' : fx.gender === 'male' ? 'he/him' : inferredNpc.pronouns
      const newNpc: Entity = {
        id,
        name: fx.name,
        faction: isHostile ? 'enemy' : 'npc',
        x: p.x,
        z: p.z,
        hp: scaledMaxHp,
        maxHp: scaledMaxHp,
        defense: scaledDefense,
        speed: 6,
        attributes: {
          might: combatStat,
          agility: combatStat,
          resilience: combatStat,
          intellect: 10,
          awareness: 10,
          presence: 10,
        },
        abilities,
        abilityUses: initialUses(abilities),
        conditions: [],
        level: isHostile ? partyLevel : 1,
        xp: 0,
        xpValue,
        ...(isHostile ? { cr: xpToCr(xpValue), aggroRadius: 8 } : {}),
        color: isHostile ? '#dc2626' : disposition === 'neutral' ? '#d4a373' : '#10b981',
        description: fx.description,
        disposition,
        role: fx.role,
        dialogue,
        pronouns: npcPronouns,
        ...(fx.race ? { race: fx.race } : {}),
        appearance: {
          skin: '#e0ac69',
          hair: '#3d271d',
          cloth: isHostile ? '#7f1d1d' : '#334155',
          accent: '#d4af37',
          headgear: 'none',
          bodyType: npcBodyFrame === 'feminine' ? 'slender' : 'average',
          bodyFrame: npcBodyFrame,
          hairStyle: fx.hairStyle ?? (npcBodyFrame === 'feminine' ? 'wavy' : npcBodyFrame === 'androgynous' ? 'swept' : 'short'),
          facialHair: 'none',
        },
        isNpc: true,
      }
      state.entities[id] = newNpc
      if (!state.scene.npcs) state.scene.npcs = []
      if (!state.scene.npcs.some((n) => n.id === id)) {
        state.scene.npcs.push({
          id,
          name: fx.name,
          role: fx.role,
          description: fx.description,
          disposition,
          dialogue,
          ...(fx.gender ? { gender: fx.gender } : {}),
          bodyFrame: npcBodyFrame,
          ...(fx.race ? { race: fx.race } : {}),
          ...(fx.hairStyle ? { hairStyle: fx.hairStyle } : {}),
          x: p.x,
          z: p.z,
        })
      }
      if (isHostile) {
        registerHostileIntoActiveCombat(state, newNpc)
      }
      lines.push(
        isHostile
          ? `⚔️ ${newNpc.name} (${newNpc.role}) enters the fray!`
          : `${newNpc.name} (${newNpc.role}) arrives!`
      )
      break
    }
    case 'recruit_npc': {
      const npcId = fx.npcId
      const cleanTargetName = (fx.npcName || '')
        .toLowerCase()
        .replace(/[*_~`#[\]()!✦]/g, '')
        .replace(/^the\s+/, '')
        .trim()

      // Guard: Never recruit a character who is already part of the fellowship!
      if (npcId && (state.partyIds.includes(npcId) || (state.campPartyIds || []).includes(npcId))) {
        return lines
      }
      if (cleanTargetName && !hasDistinctNonPartyNpc(cleanTargetName, state) && isNameAlreadyInCompany(cleanTargetName, state)) {
        return lines
      }

      let foundNpc: Entity | undefined = npcId ? state.entities[npcId] : undefined

      // 1. Exact match in state.entities (ignoring leading "the ")
      if (!foundNpc && cleanTargetName) {
        foundNpc = Object.values(state.entities).find((e) => {
          if (e.faction === 'party') return false
          const eClean = e.name.toLowerCase().replace(/^the\s+/, '').trim()
          return eClean === cleanTargetName || e.id === fx.npcName
        })
      }

      // 2. Substring / partial match in state.entities
      if (!foundNpc && cleanTargetName) {
        foundNpc = Object.values(state.entities).find((e) => {
          if (e.faction === 'party') return false
          const eClean = e.name.toLowerCase().replace(/^the\s+/, '').trim()
          return (
            eClean.includes(cleanTargetName) ||
            cleanTargetName.includes(eClean) ||
            (e.role && cleanTargetName.includes(e.role.toLowerCase()))
          )
        })
      }

      // 3. Match in scene.npcs if not yet in state.entities
      if (!foundNpc && state.scene?.npcs) {
        const sn = state.scene.npcs.find((n) => {
          const nClean = n.name.toLowerCase().replace(/^the\s+/, '').trim()
          return (
            (npcId && n.id === npcId) ||
            (cleanTargetName && (nClean === cleanTargetName || nClean.includes(cleanTargetName) || cleanTargetName.includes(nClean)))
          )
        })
        if (sn) {
          foundNpc = state.entities[sn.id] || createNpc(sn)
        }
      }

      // 4. Fallback: If no explicit name was specified and only 1 living non-party, non-hostile NPC exists, recruit them!
      if (!foundNpc && !cleanTargetName) {
        const candidateEntities = Object.values(state.entities).filter(
          (e) => e.faction !== 'party' && (e.isNpc || e.faction === 'npc') && e.hp > 0 && e.disposition !== 'hostile'
        )
        if (candidateEntities.length === 1) {
          foundNpc = candidateEntities[0]
        } else if (state.scene?.npcs && state.scene.npcs.length === 1) {
          const sn = state.scene.npcs[0]
          foundNpc = state.entities[sn.id] || createNpc(sn)
        }
      }

      // 5. Fallback: Most recently interacted NPC (only if no explicit target name)
      if (!foundNpc && !cleanTargetName && state.npcInteractions) {
        const candidateEntities = Object.values(state.entities).filter(
          (e) => e.faction !== 'party' && (e.isNpc || e.faction === 'npc') && e.hp > 0 && e.disposition !== 'hostile'
        )
        const sorted = candidateEntities.sort((a, b) => {
          const aCount = state.npcInteractions?.[a.id] || state.npcInteractions?.[a.name] || 0
          const bCount = state.npcInteractions?.[b.id] || state.npcInteractions?.[b.name] || 0
          return bCount - aCount
        })
        if (sorted[0] && (state.npcInteractions[sorted[0].id] || state.npcInteractions[sorted[0].name])) {
          foundNpc = sorted[0]
        }
      }

      // 6. Dynamic Narrative NPC Fallback (e.g. AI-introduced or player-requested companions like Althea)
      // When an NPC is introduced in narrative or requested by the player, synthesize an NPC entity
      // so recruitment never fails due to missing pre-baked tokens!
      if (!foundNpc && (cleanTargetName || fx.npcName)) {
        const rawName = (fx.npcName || cleanTargetName)
          .replace(/[*_~`#[\]()!✦]/g, '')
          .replace(/^the\s+/i, '')
          .trim()
        const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1)

        // Extra safeguard: Never synthesize a duplicate of an existing fellowship companion
        if (isNameAlreadyInCompany(displayName, state)) {
          return lines
        }

        const recentContext = [...state.log]
          .reverse()
          .slice(0, 8)
          .map((l) => l.text)
          .join(' ')

        const partyMembers = party(state)
        const partyLevel = Math.max(1, ...partyMembers.map((m) => m.level || 1))
        const existingPartyArchetypes = partyMembers.map((m) => m.archetype).filter(Boolean) as ArchetypeId[]

        const inferredArchetype =
          fx.archetype ||
          deduceArchetypeFromNpc(
            {
              name: displayName,
              description: recentContext,
            },
            existingPartyArchetypes
          )
        const inferredRace =
          fx.race ||
          deduceRaceFromNpc({
            name: displayName,
            description: recentContext,
          })

        foundNpc = {
          id: `npc_recruited_${displayName.toLowerCase()}_${Date.now().toString(36)}`,
          name: displayName,
          faction: 'npc',
          isNpc: true,
          role: fx.role || (inferredArchetype === 'ranger' ? 'Wayfinder Archer' : `${inferredArchetype.charAt(0).toUpperCase() + inferredArchetype.slice(1)} Ally`),
          description: `A steadfast adventuring companion who joined your company's journey.`,
          disposition: 'friendly',
          archetype: inferredArchetype,
          raceName: inferredRace,
          level: partyLevel,
          hp: 14 + partyLevel * 2,
          maxHp: 14 + partyLevel * 2,
          speed: 6,
          defense: 14,
          attributes: { vigor: 12, agility: 14, intellect: 12, spirit: 13 },
          abilities: [],
        } as unknown as Entity
      }

      if (!foundNpc) {
        lines.push(`⚠️ Cannot recruit: NPC was not found.`)
        break
      }

      const recCheck = canOfferRecruitment(state, foundNpc, { isRecruitExecution: true })
      if (!recCheck.eligible) {
        lines.push(`⚠️ Recruitment declined: ${recCheck.reason}`)
        break
      }

      const partyMembers = party(state)
      const partyLevel = Math.max(1, ...partyMembers.map((m) => m.level || 1))
      const leader = state.entities[state.leaderId] || partyMembers[0]
      const partyBenchmarkXp = Math.max(
        XP_THRESHOLDS[partyLevel - 1] || 0,
        ...partyMembers.map((m) => m.xp || 0),
        leader?.xp || 0
      )
      const existingPartyArchetypes = partyMembers.map((m) => m.archetype).filter(Boolean) as ArchetypeId[]
      const companion = convertNpcToCompanion(foundNpc, partyLevel, {
        archetype: fx.archetype,
        race: fx.race,
        role: fx.role,
        existingPartyArchetypes,
        partyXp: partyBenchmarkXp,
      })

      // Retain previous NPC coordinates if valid; otherwise place near leader
      if (foundNpc.x !== undefined && foundNpc.z !== undefined) {
        companion.x = foundNpc.x
        companion.z = foundNpc.z
      } else if (state.scene) {
        const g = buildGrid(state.scene, { entities: Object.values(state.entities) })
        const leader = state.entities[state.leaderId] || partyMembers[0]
        const p = leader ? nearestFree(g, leader.x, leader.z) ?? { x: leader.x, z: leader.z } : { x: 1, z: 1 }
        companion.x = p.x
        companion.z = p.z
      }

      // Clean up previous NPC entity references completely to prevent ghost tokens
      const targetClean = foundNpc.name.toLowerCase().replace(/^the\s+/, '').trim()
      for (const [eid, ent] of Object.entries(state.entities)) {
        if (
          eid === foundNpc.id ||
          ent.id === foundNpc.id ||
          (ent.faction !== 'party' && ent.name.toLowerCase().replace(/^the\s+/, '').trim() === targetClean)
        ) {
          delete state.entities[eid]
        }
      }

      // Remove from scene NPCs
      if (state.scene?.npcs) {
        state.scene.npcs = state.scene.npcs.filter(
          (n) => n.id !== foundNpc!.id && n.name.toLowerCase().replace(/^the\s+/, '').trim() !== targetClean
        )
      }

      // Register new companion
      state.entities[companion.id] = companion

      if (state.partyIds.length < MAX_ACTIVE_PARTY && fx.targetDestination !== 'camp') {
        // Joins active tactical party!
        state.partyIds.push(companion.id)
        setPartyMemberGroup(state, companion.id, DEFAULT_PARTY_GROUP)
        lines.push(`🎉 **${companion.name}** (${companion.role || companion.archetype}) has joined your active party! (${state.partyIds.length}/${MAX_ACTIVE_PARTY} active heroes)`)
      } else {
        // Sent to Camp Haven!
        if (!state.campPartyIds) state.campPartyIds = []
        state.campPartyIds.push(companion.id)
        if (!state.scene?.isCamp) {
          companion.x = -999
          companion.z = -999
        }
        const combined = state.partyIds.length + state.campPartyIds.length
        lines.push(`🏕️ **${companion.name}** has joined your fellowship! With your active party at full capacity (4/4), they have journeyed to wait for you at the Campfire Haven. (${combined}/${MAX_COMBINED_ROSTER} companions recruited)`)
      }
      break
    }
    case 'swap_party_member': {
      const res = swapPartyAndCampMember(state, fx.benchId, fx.activateId)
      lines.push(res.message)
      break
    }
    case 'send_to_camp': {
      const res = sendActiveMemberToCamp(state, fx.targetId)
      lines.push(res.message)
      break
    }
    case 'bring_to_party': {
      const res = bringCampCompanionToActive(state, fx.targetId)
      lines.push(res.message)
      break
    }
    case 'dismiss_companion': {
      const res = dismissCompanion(state, fx.targetId)
      lines.push(res.message)
      break
    }
    case 'remove_entity': {
      const t = findEntity(state, fx.targetId)
      if (t && t.faction !== 'party') delete state.entities[t.id]
      break
    }
    case 'set_disposition': {
      const t = findEntity(state, fx.targetId)
      if (!t || t.faction === 'party') break
      t.disposition = fx.disposition
      if (!t.template) t.isNpc = true
      if (state.scene?.npcs) {
        const scNpc = state.scene.npcs.find((n) => n.id === t.id || n.name.toLowerCase() === t.name.toLowerCase())
        if (scNpc) scNpc.disposition = fx.disposition
      }
      if (fx.disposition === 'hostile') {
        t.faction = 'enemy'
        registerHostileIntoActiveCombat(state, t)
        lines.push(`${t.name} turns hostile!`)
      } else if (t.faction === 'enemy') {
        t.faction = 'npc'
        lines.push(`${t.name} stands down.`)
      }
      break
    }
    case 'give_item':
      if (fx.item.name.toLowerCase() === 'gold coins' || fx.item.name.toLowerCase() === 'gold') {
        const res = giveGold(state, fx.item.quantity)
        lines.push(res.message)
      } else {
        addItem(state.inventory, fx.item)
        lines.push(`🎒 Received ${fx.item.quantity > 1 ? fx.item.quantity + '× ' : ''}${fx.item.name}.`)
      }
      break
    case 'remove_item': {
      if (fx.itemName.toLowerCase() === 'gold coins' || fx.itemName.toLowerCase() === 'gold') {
        const res = spendGold(state, fx.quantity)
        lines.push(res.message)
      } else {
        const it = state.inventory.find((i) => i.name.toLowerCase() === fx.itemName.toLowerCase())
        if (it) {
          it.quantity -= Math.max(1, fx.quantity || 1)
          if (it.quantity <= 0) {
            state.inventory = state.inventory.filter((i) => i !== it)
            lines.push(`🎒 ${it.name} depleted and removed from party pack.`)
          } else {
            lines.push(`🎒 Used 1× ${it.name} (${it.quantity} remaining in pack).`)
          }
        }
      }
      break
    }
    case 'give_gold': {
      const res = giveGold(state, fx.amount, fx.reason)
      lines.push(res.message)
      break
    }
    case 'spend_gold': {
      const res = spendGold(state, fx.amount, fx.reason)
      lines.push(res.message)
      break
    }
    case 'award_xp':
      lines.push(...awardXp(state, fx.amount))
      break
    case 'interactable_state': {
      const it = state.scene?.interactables.find((i) => i.id === fx.interactableId || i.name.toLowerCase() === String(fx.interactableId).toLowerCase())
      if (!it || !state.scene) break
      if (fx.state) it.state = fx.state
      if (typeof fx.rot === 'number') it.rot = fx.rot
      if (fx.value !== undefined) it.value = fx.value
      if (typeof fx.x === 'number' && typeof fx.z === 'number') {
        it.x = Math.max(1, Math.min(state.scene.width - 2, Math.round(fx.x)))
        it.z = Math.max(1, Math.min(state.scene.depth - 2, Math.round(fx.z)))
      }
      if (it.type === 'cracked_wall' || it.type === 'drawbridge' || it.type === 'door') {
        it.blocksMovement = !(it.state === 'open' || it.state === 'used' || it.state === 'active')
      }
      if (typeof fx.hidden === 'boolean') {
        if (it.hidden && !fx.hidden) lines.push(`You discover: ${it.name}.`)
        it.hidden = fx.hidden
      }
      const evalRes = evaluatePuzzles(state.scene, state.entities)
      applyPuzzleEvalRewards(state, evalRes, lines)
      break
    }
    case 'spawn_surface': {
      if (!state.scene) break
      const alchemy = resolveSurfaceAlchemy(
        state.scene,
        fx.x,
        fx.z,
        fx.surface,
        fx.radius ?? 0,
        state.entities
      )
      for (const dmg of alchemy.chainDamage) {
        const ent = state.entities[dmg.targetId]
        if (!ent || ent.hp <= 0) continue
        ent.hp = Math.max(0, ent.hp - dmg.amount)
        if (dmg.condition) {
          const condExists = ent.conditions.find((c) => c.id === dmg.condition!.id)
          if (condExists) condExists.turns = Math.max(condExists.turns, dmg.condition.turns)
          else ent.conditions.push({ ...dmg.condition })
        }
        lines.push(`${dmg.reason}: ${ent.name} takes ${dmg.amount} ${dmg.damageType} damage!`)
      }
      for (const msg of alchemy.messages) {
        lines.push(msg)
      }
      const count = alchemy.changedTiles.length
      if (count > 0 && alchemy.messages.length === 0) {
        const surfLabels: Record<string, string> = {
          fire: '🔥 Blazing Fire',
          ice: '❄️ Slick Ice',
          poison: '☠️ Toxic Poison',
          water: '💧 Shallow Water',
          blessed: '✨ Consecrated Ground',
          mud: '🟫 Thick Mud',
          oil: '🛢️ Slick Oil',
          electrified_water: '⚡ Electrified Water',
          steam: '💨 Obscuring Steam',
          blood: '🩸 Crimson Blood',
          lava: '🌋 Molten Lava',
        }
        lines.push(`${surfLabels[fx.surface] || fx.surface} spreads across ${count} tile${count > 1 ? 's' : ''}!`)
      }
      break
    }
    case 'spawn_interactable': {
      if (!state.scene) break
      const leader = state.entities[state.leaderId] ?? party(state)[0]
      const g = buildGrid(state.scene, { entities: Object.values(state.entities) })
      const tx = fx.x ?? (leader ? leader.x + 1 : Math.floor(state.scene.width / 2))
      const tz = fx.z ?? (leader ? leader.z : Math.floor(state.scene.depth / 2))
      const p = nearestFree(g, tx, tz) ?? { x: Math.max(1, Math.min(state.scene.width - 2, tx)), z: Math.max(1, Math.min(state.scene.depth - 2, tz)) }
      const newIntId = fx.id || uid('int')
      const exists = state.scene.interactables.some((i) => i.name.toLowerCase() === fx.name.toLowerCase())
      if (!exists) {
        const onIndoorFloor = Boolean(
          state.scene.floorOverrides?.some((f) => f.x === p.x && f.z === p.z && ARCHITECTURAL_FLOOR_KINDS.has(f.kind))
        )
        const sanitized = sanitizeCampfireInteractable(
          {
            type: fx.interactableType || 'chest',
            name: fx.name,
            description: fx.description || `A newly revealed ${fx.interactableType || 'object'}.`,
          },
          state.scene.theme,
          state.scene.layout,
          onIndoorFloor
        )
        state.scene.interactables.push({
          id: newIntId,
          type: sanitized.type,
          name: sanitized.name,
          description: sanitized.description || `A newly revealed ${sanitized.type}.`,
          x: p.x,
          z: p.z,
          state: fx.state ?? (sanitized.type === 'brazier' || sanitized.type === 'campfire' ? 'lit' : 'closed'),
          hidden: fx.hidden ?? false,
          rot: fx.rot,
          value: fx.value,
          puzzleId: fx.puzzleId,
          blocksMovement:
            sanitized.type === 'pressure_plate' || sanitized.type === 'sign' || sanitized.type === 'corpse'
              ? false
              : sanitized.type === 'drawbridge' || sanitized.type === 'cracked_wall' || sanitized.type === 'door'
              ? !(fx.state === 'open' || fx.state === 'used' || fx.state === 'active')
              : true,
        })
        lines.push(`✨ Revealed on the battlefield: **${sanitized.name}** (${p.x}, ${p.z})!`)
      }
      break
    }
    case 'spawn_prop': {
      if (!state.scene) break
      const leader = state.entities[state.leaderId] ?? party(state)[0]
      const normalizedType = normalizeObstacleType(String(fx.obstacleType ?? 'barrel'))
      const interiorSpawnSet = new Set([
        'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack',
        'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars',
        'table', 'bookshelf', 'hearth_oven', 'weapon_rack', 'blacksmith_anvil',
        'royal_throne', 'suit_of_armor', 'brazier_pedestal', 'gothic_candelabra', 'alchemist_workbench',
      ])
      const hasStructures = Boolean(
        state.scene.floorOverrides?.some((f) => ARCHITECTURAL_FLOOR_KINDS.has(f.kind)) ||
        state.scene.obstacles.some((o) => Boolean(o.wallStyle))
      )
      const isSciFiMap = state.scene.theme === 'space' || state.scene.theme === 'astral' || state.scene.theme === 'cyberpunk'
      const safeType =
        hasStructures && !isSciFiMap && interiorSpawnSet.has(normalizedType)
          ? normalizedType
          : toThematicObstacle(state.scene.theme, normalizedType)
      const count = Math.max(1, Math.min(10, fx.count ?? 1))
      const w = state.scene.width
      const d = state.scene.depth
      const cx = Math.floor(w / 2)
      const cz = Math.floor(d / 2)
      let placed = 0

      const isHeavyWeapon = ['cannon', 'turret_emplacement', 'harpoon_ballista'].includes(safeType)
      const isFence = ['ship_railing', 'fence'].includes(safeType)
      const isWallObj = [
        'bookshelf', 'iron_maiden', 'cryo_pod', 'cryo_tube', 'airlock_door', 'server_rack',
        'sci_fi_console', 'weapon_rack', 'hearth_oven', 'vending_kiosk', 'vending_automat',
        'med_pod', 'metro_entrance', 'newsstand', 'phone_booth', 'clockwork_kiosk', 'cyber_kiosk',
        'neon_kiosk', 'bus_stop', 'dumpster', 'trash_dumpster', 'conduit_pipe', 'steam_pipe', 'plasma_conduit',
        'wardrobe', 'potion_rack', 'wine_rack', 'bed', 'study_desk', 'prison_bars', 'altar_lectern', 'blacksmith_anvil'
      ].includes(safeType)
      const isMonument = [
        'pillar', 'timber_post', 'statue', 'obelisk', 'stasis_obelisk', 'runic_monolith', 'totem_pole',
        'hellfire_pillar', 'celestial_orrery', 'winged_reliquary', 'incense_burner', 'wind_turbine_aeolian',
        'gothic_candelabra', 'brazier_pedestal', 'training_dummy', 'suit_of_armor', 'royal_throne'
      ].includes(safeType)

      const effectivePlacement: PlacementZone | undefined =
        fx.placement ??
        (isHeavyWeapon
          ? 'edge'
          : isFence
            ? 'edge'
            : safeType === 'security_turret'
              ? 'corner'
              : isWallObj
                ? 'edge'
                : isMonument && count >= 2
                  ? 'flanking'
                  : isMonument
                    ? 'corner'
                    : undefined)

      for (let k = 0; k < count; k++) {
        const g = buildGrid(state.scene, { entities: Object.values(state.entities) })
        let targetX = fx.x ?? (effectivePlacement ? cx : leader ? leader.x + 2 : cx)
        let targetZ = fx.z ?? (effectivePlacement ? cz : leader ? leader.z : cz)

        if (fx.x === undefined || fx.z === undefined) {
          switch (effectivePlacement) {
            case 'center':
              targetX = cx + (k % 2 === 0 ? -1 : 1)
              targetZ = cz
              break
            case 'north':
              targetX = cx + (k - Math.floor(count / 2)) * 2
              targetZ = Math.max(2, Math.floor(d * 0.22))
              break
            case 'south':
              targetX = cx + (k - Math.floor(count / 2)) * 2
              targetZ = Math.min(d - 3, Math.floor(d * 0.75))
              break
            case 'east':
              targetX = Math.min(w - 3, Math.floor(w * 0.78))
              targetZ = cz + (k - Math.floor(count / 2)) * 2
              break
            case 'west':
              targetX = Math.max(2, Math.floor(w * 0.22))
              targetZ = cz + (k - Math.floor(count / 2)) * 2
              break
            case 'flanking':
              targetX = k % 2 === 0 ? Math.max(2, cx - 3) : Math.min(w - 3, cx + 3)
              targetZ = cz - Math.floor(k / 2) * 2
              break
            case 'high_ground': {
              const hiIdx = state.scene.heights?.findIndex((h, idxCell) => h >= 1 && Number.isFinite(g.cost[idxCell])) ?? -1
              if (hiIdx >= 0) {
                targetX = hiIdx % w
                targetZ = Math.floor(hiIdx / w)
              } else {
                targetZ = Math.max(2, Math.floor(d * 0.25))
              }
              break
            }
            case 'ring': {
              const ang = (k * Math.PI * 2) / Math.max(3, count)
              targetX = Math.round(cx + Math.cos(ang) * 3)
              targetZ = Math.round(cz + Math.sin(ang) * 3)
              break
            }
            case 'corner':
              targetX = k % 2 === 0 ? 2 : w - 3
              targetZ = k < 2 ? 2 : d - 3
              break
            case 'edge':
              targetX = k % 2 === 0 ? 1 : w - 2
              targetZ = Math.min(d - 3, Math.max(2, cz + (k - 1) * 2))
              break
            case 'row_north':
              targetX = Math.max(2, Math.min(w - 3, 2 + Math.round(((k + 0.5) * Math.max(2, w - 5)) / count)))
              targetZ = 2
              break
            case 'row_south':
              targetX = Math.max(2, Math.min(w - 3, 2 + Math.round(((k + 0.5) * Math.max(2, w - 5)) / count)))
              targetZ = Math.max(2, d - 3)
              break
            case 'row_west':
              targetX = 2
              targetZ = Math.max(2, Math.min(d - 3, 2 + Math.round(((k + 0.5) * Math.max(2, d - 5)) / count)))
              break
            case 'row_east':
              targetX = Math.max(2, w - 3)
              targetZ = Math.max(2, Math.min(d - 3, 2 + Math.round(((k + 0.5) * Math.max(2, d - 5)) / count)))
              break
            case 'avenue_flank':
            case 'colonnade':
              targetX = k % 2 === 0 ? Math.max(2, cx - 3) : Math.min(w - 3, cx + 3)
              targetZ = Math.max(2, Math.min(d - 3, 3 + Math.floor(k / 2) * 3))
              break
            case 'line_ns':
              targetX = fx.x ?? cx
              targetZ = Math.max(2, Math.min(d - 3, 3 + k * 2))
              break
            case 'line_ew':
            case 'convoy':
              targetX = Math.max(2, Math.min(w - 3, 3 + k * 2))
              targetZ = fx.z ?? cz
              break
            case 'curbside':
            case 'sidewalk_row':
            case 'market_row':
              targetX = Math.max(2, Math.min(w - 3, 3 + k * 2))
              targetZ = Math.max(2, cz - 3)
              break
            case 'chokepoint':
            case 'barricade_line':
              targetX = Math.max(2, Math.min(w - 3, cx - Math.floor(count / 2) + k))
              targetZ = fx.z ?? cz
              break
          }
        }

        const p = nearestFree(g, targetX, targetZ)
        if (p) {
          let chosenRot = 0
          if (fx.rot !== undefined) {
            chosenRot = fx.rot
          } else if (isHeavyWeapon) {
            // Point outward away from center of map/room
            chosenRot = p.x < cx ? 270 : 90
            if (p.z <= 2) chosenRot = 180
            else if (p.z >= d - 3) chosenRot = 0
          } else if (effectivePlacement === 'flanking') {
            chosenRot = p.x < cx ? 90 : 270
          } else if (isWallObj) {
            // Face inward away from adjacent perimeter wall
            if (p.x <= 2) chosenRot = 90
            else if (p.x >= w - 3) chosenRot = 270
            else if (p.z <= 2) chosenRot = 0
            else if (p.z >= d - 3) chosenRot = 180
          }

          state.scene.obstacles.push({
            type: safeType,
            x: p.x,
            z: p.z,
            rot: chosenRot,
            ...(safeType === 'timber_post' ? { h: 1.55 } : {}),
          })
          placed++
        }
      }
      if (placed > 0) {
        lines.push(`🏗️ Placed ${placed}x **${safeType.replace(/_/g, ' ')}** on the battlefield!`)
      }
      break
    }
    case 'inspiration': {
      const prev = state.inspiration ?? 1
      state.inspiration = Math.max(0, Math.min(4, prev + fx.delta))
      if (state.inspiration > prev) {
        lines.push(`✨ **Heroic Inspiration Gained!** (${state.inspiration}/4 Inspiration available for d20 rerolls)`)
      }
      break
    }
    case 'faction_reputation': {
      const res = applyFactionReputation(state, fx.factionName, fx.delta, fx.reason)
      lines.push(res.line)
      break
    }
    case 'companion_approval': {
      const res = applyCompanionApproval(state, fx.targetId, fx.delta, fx.reason)
      if (res) lines.push(res.line)
      break
    }
    case 'story_beat': {
      const line = applyStoryBeat(state, fx)
      if (line) lines.push(line)
      break
    }
    case 'quest': {
      const targetTitle = (fx.quest.title || '').trim().toLowerCase()
      // Find exact or substring match so minor model phrasing variations match existing quests
      const q = state.quests.find((x) => {
        const xt = (x.title || '').trim().toLowerCase()
        return xt === targetTitle || xt.includes(targetTitle) || targetTitle.includes(xt)
      })
      if (q) {
        const wasDone = q.status === 'done'
        q.status = fx.quest.status
        if (fx.quest.note && fx.quest.note !== q.note) {
          if (!q.history) q.history = []
          if (q.note) {
            q.history.push({
              text: q.note,
              status: q.status,
              timestamp: q.updatedAt || q.startedAt || Date.now(),
            })
          }
          q.note = fx.quest.note
          q.updatedAt = Date.now()
        }
        if (fx.quest.result) q.result = fx.quest.result
        if (fx.quest.category && !q.category) q.category = fx.quest.category
        if (fx.quest.location && !q.location) q.location = fx.quest.location
        if (fx.quest.description && !q.description) q.description = fx.quest.description
        if (fx.quest.rewards && !q.rewards) q.rewards = fx.quest.rewards
        if (fx.quest.status === 'done' && !wasDone) {
          q.completedAt = Date.now()
          if (!q.result) q.result = fx.quest.note || 'Quest objective successfully completed.'
          lines.push(`📜 Quest complete: ${q.title}`)
          state.inspiration = Math.min(4, (state.inspiration ?? 1) + 1)
          lines.push(`✨ **Heroic Inspiration Gained!** (${state.inspiration}/4 Inspiration)`)
        }
      } else {
        const newQ: Quest = {
          ...fx.quest,
          startedAt: Date.now(),
          location: fx.quest.location || state.scene?.name,
          category: fx.quest.category || (fx.quest.title.toLowerCase().startsWith('explore') ? 'exploration' : 'side'),
          history: fx.quest.note ? [{ text: fx.quest.note, status: fx.quest.status, timestamp: Date.now() }] : [],
        }
        state.quests.push(newQ)
        lines.push(`📜 New quest: ${fx.quest.title}`)
      }
      break
    }
    case 'modify_terrain': {
      if (!state.scene) break
      const sc = state.scene
      if (fx.action === 'toggle_bridge') {
        const bridges = sc.interactables.filter(
          (i) => i.type === 'drawbridge' && (!fx.interactableId || i.id === fx.interactableId || i.name.toLowerCase() === fx.interactableId.toLowerCase())
        )
        for (const br of bridges) {
          const nextOpen = br.state !== 'open' && br.state !== 'active'
          br.state = nextOpen ? 'open' : 'closed'
          br.blocksMovement = !nextOpen
          lines.push(nextOpen ? `🌉 ${br.name} lowers across the gap!` : `⛓️ ${br.name} draws upright!`)
        }
        applyPuzzleEvalRewards(state, evaluatePuzzles(sc, state.entities), lines)
      } else if (fx.action === 'drain_surface') {
        const drained = drainSurfaceArea(
          sc,
          fx.surface || 'water',
          typeof fx.x === 'number' && typeof fx.z === 'number' ? { x: Math.round(fx.x), z: Math.round(fx.z), radius: fx.radius ?? 3 } : undefined
        )
        if (drained > 0) lines.push(`💧 Drained ${drained} ${fx.surface || 'water'} tile(s), revealing walkable ground.`)
      } else if (fx.action === 'flood_surface') {
        if (!sc.surfaces) sc.surfaces = []
        const cx = Math.round(fx.x ?? Math.floor(sc.width / 2))
        const cz = Math.round(fx.z ?? Math.floor(sc.depth / 2))
        const rad = Math.max(0, Math.min(4, Math.round(fx.radius ?? 1)))
        const surf = fx.surface || 'water'
        let added = 0
        for (let dz = -rad; dz <= rad; dz++) {
          for (let dx = -rad; dx <= rad; dx++) {
            const tx = cx + dx
            const tz = cz + dz
            if (tx < 1 || tz < 1 || tx >= sc.width - 1 || tz >= sc.depth - 1) continue
            const exIdx = sc.surfaces.findIndex((s) => s.x === tx && s.z === tz)
            if (exIdx >= 0) sc.surfaces[exIdx].type = surf
            else sc.surfaces.push({ x: tx, z: tz, type: surf })
            added++
          }
        }
        if (added > 0) lines.push(`🌊 ${surf} fills ${added} tile(s) around (${cx}, ${cz}).`)
      } else if (fx.action === 'set_elevation' && typeof fx.x === 'number' && typeof fx.z === 'number') {
        if (!sc.heights) sc.heights = new Array(sc.width * sc.depth).fill(0)
        const cx = Math.round(fx.x)
        const cz = Math.round(fx.z)
        const rad = Math.max(0, Math.min(3, Math.round(fx.radius ?? 0)))
        const targetH = Math.max(-1, Math.min(2, Math.round(fx.height ?? 0)))
        let changed = 0
        for (let dz = -rad; dz <= rad; dz++) {
          for (let dx = -rad; dx <= rad; dx++) {
            const tx = cx + dx
            const tz = cz + dz
            if (tx < 1 || tz < 1 || tx >= sc.width - 1 || tz >= sc.depth - 1) continue
            sc.heights[tz * sc.width + tx] = targetH
            changed++
          }
        }
        if (changed > 0) lines.push(`⛰️ Terrain elevation shifts to tier ${targetH} around (${cx}, ${cz}).`)
      }
      break
    }
    case 'remove_prop': {
      if (!state.scene) break
      const tx = Math.round(fx.x)
      const tz = Math.round(fx.z)
      const before = state.scene.obstacles.length
      state.scene.obstacles = state.scene.obstacles.filter((o) => {
        const ow = Math.max(1, o.w ?? 1)
        const od = Math.max(1, o.d ?? 1)
        const hitsCoord = tx >= o.x && tx < o.x + ow && tz >= o.z && tz < o.z + od
        if (!hitsCoord) return true
        if (o.type === 'wall') return true // keep perimeter structure safe
        if (fx.obstacleType && o.type !== fx.obstacleType) return true
        return false
      })
      if (state.scene.obstacles.length < before) {
        if (fx.spawnRubble) {
          state.scene.obstacles.push({ type: 'rubble', x: tx, z: tz, preserveType: true })
        }
        lines.push(`💥 Obstacle cleared at (${tx}, ${tz}).`)
        applyPuzzleEvalRewards(state, evaluatePuzzles(state.scene, state.entities), lines)
      }
      break
    }
    case 'move_prop': {
      if (!state.scene) break
      const sc = state.scene
      const fxX = Math.round(fx.fromX)
      const fxZ = Math.round(fx.fromZ)
      const toX = Math.max(1, Math.min(sc.width - 2, Math.round(fx.toX)))
      const toZ = Math.max(1, Math.min(sc.depth - 2, Math.round(fx.toZ)))
      const pushIt = sc.interactables.find((i) => i.x === fxX && i.z === fxZ && i.type === 'push_block')
      if (pushIt) {
        pushIt.x = toX
        pushIt.z = toZ
        pushIt.state = 'used'
        lines.push(`🪨 ${pushIt.name} slides to (${toX}, ${toZ}).`)
        applyPuzzleEvalRewards(state, evaluatePuzzles(sc, state.entities), lines)
      } else {
        const obs = sc.obstacles.find((o) => o.x === fxX && o.z === fxZ && (!fx.obstacleType || o.type === fx.obstacleType))
        if (obs) {
          obs.x = toX
          obs.z = toZ
          lines.push(`🪨 Moved ${obs.type.replace(/_/g, ' ')} to (${toX}, ${toZ}).`)
          applyPuzzleEvalRewards(state, evaluatePuzzles(sc, state.entities), lines)
        }
      }
      break
    }
    case 'puzzle_update': {
      if (!state.scene?.puzzles?.length) break
      const puzzle = state.scene.puzzles.find(
        (p) => p.id === fx.puzzleId || p.title.toLowerCase() === String(fx.puzzleId).toLowerCase()
      )
      if (!puzzle) break
      if (typeof fx.hintTierUsed === 'number') {
        puzzle.hintTierUsed = Math.max(puzzle.hintTierUsed, Math.min(3, Math.round(fx.hintTierUsed)))
      }
      if (typeof fx.revealClueIndex === 'number' && puzzle.clues[fx.revealClueIndex]) {
        const clue = puzzle.clues[fx.revealClueIndex]
        if (!clue.revealed) {
          clue.revealed = true
          lines.push(`🔍 Clue discovered: ${clue.text}`)
        }
      }
      if (Array.isArray(fx.enteredOrder)) {
        puzzle.enteredOrder = [...fx.enteredOrder]
      }
      if (fx.status && fx.status !== puzzle.status) {
        puzzle.status = fx.status
        if (fx.status === 'solved') {
          const out = {
            unlockedExits: [] as string[],
            messages: [`✨ Puzzle Solved: ${puzzle.title}${fx.reason ? ` (${fx.reason})` : ''}!`],
            xpEarned: 0,
            goldEarned: 0,
            itemsEarned: [] as Item[],
          }
          if (fx.awardRewards !== false) {
            for (const reward of puzzle.rewards) {
              applyPuzzleReward(state.scene, reward, puzzle.id, out)
            }
          }
          applyPuzzleEvalRewards(state, { changed: true, solvedIds: [puzzle.id], ...out }, lines)
        }
      }
      break
    }
    case 'unlock_exit': {
      if (!state.scene) break
      const needle = String(fx.exitIdOrLabel).toLowerCase()
      const ex = state.scene.exits.find(
        (e) => e.id.toLowerCase() === needle || e.label.toLowerCase().includes(needle)
      )
      if (ex) {
        const nextLocked = fx.locked ?? false
        ex.locked = nextLocked
        if (!nextLocked) {
          delete ex.lockReason
          lines.push(`🔓 Way open: **${ex.label}**${fx.reason ? ` — ${fx.reason}` : ''}!`)
        } else {
          ex.lockReason = fx.reason || 'Sealed until the obstacle or puzzle is overcome.'
          lines.push(`🔒 Sealed exit: **${ex.label}** (${ex.lockReason}).`)
        }
      }
      break
    }
    case 'new_scene':
      enterScene(state, fx.scene)
      break
    case 'start_combat':
      state.combat.active = true
      lockSceneLogChoices(state, state.scene?.id)
      break
    case 'end_combat':
      state.combat.active = false
      break
    case 'reaction_spent': {
      if (state.combat && state.combat.combatantResources) {
        const res = state.combat.combatantResources[fx.targetId]
        if (res) res.reactionAvailable = false
      }
      break
    }
    case 'turn_cost':
      if (fx.action) state.combat.actionAvailable = false
      if (fx.bonus) state.combat.bonusAvailable = false
      break
  }
  if (
    state.scene &&
    [
      'damage',
      'spawn_npc',
      'spawn_enemy',
      'set_disposition',
      'recruit_npc',
      'give_item',
      'give_gold',
      'spend_gold',
      'interactable_state',
      'spawn_interactable',
      'spawn_surface',
      'spawn_prop',
      'modify_terrain',
      'remove_prop',
      'move_prop',
      'puzzle_update',
      'unlock_exit',
      'quest',
      'end_combat',
    ].includes(fx.type)
  ) {
    updateZoneSummary(state)
  }
  return lines
}

export function getActiveSharedBlock(state: GameState): string[] {
  if (!state.combat.active || state.combat.order.length === 0) return []
  const curIdx = state.combat.turnIndex % state.combat.order.length
  const currentId = state.combat.order[curIdx]
  const currentEntity = state.entities[currentId]
  if (!currentEntity || currentEntity.hp <= 0) return [currentId]

  // If enemy, enemies take turns individually
  if (currentEntity.faction !== 'party') return [currentId]

  // If party member, gather all contiguous living party members starting from curIdx (BG3 Shared Initiative)
  const block: string[] = []
  for (let i = curIdx; i < state.combat.order.length; i++) {
    const id = state.combat.order[i]
    const ent = state.entities[id]
    if (ent && ent.faction === 'party' && ent.hp > 0) {
      block.push(id)
    } else {
      break
    }
  }
  return block.length > 0 ? block : [currentId]
}

export function isEntityInActiveBlock(state: GameState, entityId: string): boolean {
  return getActiveSharedBlock(state).includes(entityId)
}

export function currentActor(state: GameState, selectedEntityId?: string | null): Entity | undefined {
  if (!state) return undefined
  if (!state.combat.active) {
    if (selectedEntityId && state.entities[selectedEntityId] && state.entities[selectedEntityId].faction === 'party') {
      return state.entities[selectedEntityId]
    }
    return state.entities[state.leaderId]
  }
  // In combat: if the selected party member belongs to the active shared initiative block, they are the active actor
  if (selectedEntityId && isEntityInActiveBlock(state, selectedEntityId)) {
    return state.entities[selectedEntityId]
  }
  return state.entities[state.combat.order[state.combat.turnIndex]]
}

export interface StarterOptions {
  character?: Partial<Entity>
  companion?: Partial<Entity>
  premisePreset?: {
    id?: string
    title?: string
    text?: string
    theme?: string
    protagonistName?: string
    startingLevel?: number
    preferredLayout?: SceneLayout | 'auto'
    preferredWaterway?: SceneSpec['waterway']
    preferredVerticality?: SceneSpec['verticality']
  }
  customScene?: SceneBlueprint
  openingNarration?: string
  startingLevel?: number
}

export function generateThematicTitle(theme: Theme = 'ruins'): string {
  const titles: Record<Theme, string[]> = {
    crypt: ['Tomb of the Obsidian King', 'The Weeping Catacombs', 'Cenotaph of Broken Oaths', 'Shadows of the Ashen Vault'],
    forest: ['Curse of the Whispering Boughs', 'The Sylvan Eclipse', 'Heart of the Thornwood', 'Wrath of the Greenwood'],
    tavern: ['The Smuggler’s Reckoning', 'Night of the Crimson Tankard', 'A Conspiracy at Lowspire', 'The Gilded Trap'],
    cavern: ['The Abyssal Vein', 'Hollow of the Blind Wurm', 'Descent into Echoing Deep', 'Veins of Sunken Silver'],
    temple: ['The Sunstone Heresy', 'Sanctum of the Silent Star', 'Chrono-Forge of Eternity', 'The Clockwork Prophecy'],
    village: ['The Black Marsh Tithe', 'Strangers of Duskhaven', 'Night of the Red Harvest', 'Siege of Oakhollow'],
    swamp: ['The Drowned Idol', 'Mire of the Pale Witch', 'The Sunken Sepulcher', 'Fever of the Bog Reavers'],
    ruins: ['Remnants of the Sky-Citadel', 'The Shattered Waygate', 'Echoes of the High Arcanum', 'Citadel of Glass and Ash'],
    volcano: ['Caldera of the Ash Wyrm', 'The Molten Citadel', 'Fissures of the Fire-Peak', 'Embers of the Deep Earth'],
    glacier: ['The Frozen Precipice', 'Rime of the Frost-Spire', 'Tomb of the Glacial King', 'The Ever-Winter Pass'],
    astral: ['Secrets of the Astral Fringe', 'Nexus of the Shattered Void', 'Echoes of the Starlit Rift', 'The Celestial Crossing'],
    sky: ['Voyage of the Aether-Skyship', 'Skyship Sovereign of the Clouds', 'Wrath of the Tempest Sky', 'Flight of the Cloud-Cruiser', 'Isles of the Azure Wind'],
    abyssal: ['Depths of the Nether-Chasm', 'Crucible of the Pit Lord', 'Flames of the Demon Gate', 'The Bloodstone Desolation'],
    space: ['The Deep Space Expanse', 'Voyage of the Astral Dreadnought', 'Singularity of the Void', 'Orbit of the Shattered Star'],
    celestial: ['The Empyrean Court', 'Sanctuary of the Sun-Gems', 'Dawn of the Solar Sovereign', 'Terraces of the Radiant Archon'],
    ocean: ['The Leviathan Abyss', 'Galleon of the Drowned Corsair', 'Maelstrom Trench', 'Secrets of the Sunken Flagship'],
    island: ['The Forbidden Coral Atoll', 'Castaway Shore of Skulls', 'Lagoon of the Siren Queen', 'The Palm Isle Sanctuary'],
    city: ['Lockdown in Metro Central', 'Shadows of 5th Avenue', 'The Concrete Labyrinth', 'Blackout on Crown Boulevard'],
    cyberpunk: ['Protocol Zero: Neo-Veridia', 'Ghost in the Arcology Spire', 'Syndicate of the Neon Grid', 'Overclocked Horizon'],
    steampunk: ['The Clockwork Foundry', 'Brass & Aether', 'Gears of the Steam-Citadel', 'The Ironclad Conspiracy'],
    sanguine: ['The Crimson Masquerade', 'Covenant of the Sanguine Spire', 'Bloodlines of the Midnight Court', 'Chalice of the Undying'],
    castle: ['Crown of the Iron Bastion', 'Siege of the High Keep', 'The King’s Last Stand', 'Court of the Sovereign Blade'],
    sewer: ['Shadows of the Low Cistern', 'The Sludge-Gate Conspiracy', 'Labyrinth of the Iron Pipes', 'The Vermin King’s Dominion'],
    mountain: ['The Frost-Crag Ascent', 'Echoes of the Alpine Pass', 'Wrath of the Peak-Dwellers', 'Cairns of the High Summit'],
    plains: ['The Golden Frontier', 'Whispers of the Windmill Plains', 'Riders of the Prairie Sun', 'The Harvest Moon Reckoning'],
    dessert: ['Kingdom of the Sugar Spires', 'The Confectionery Labyrinth', 'Sweet Doom of Candyland', 'Frosting of the Biscuit Keep'],
    desert: ['The Sunbaked Mirage', 'Oasis of the Dune Sovereign', 'Whispering Sands of Karnak', 'Relics of the Dust Sea'],
  }
  const pool = titles[theme] || titles.ruins
  return pool[Math.floor(Math.random() * pool.length)]
}

export function createStarterGameState(options: StarterOptions = {}): GameState {
  const starterLevel = Math.max(
    1,
    options.startingLevel ||
    options.premisePreset?.startingLevel ||
    options.character?.level ||
    1
  )

  const premiseText = options.premisePreset?.text || 'A tear in the weave has shaken the kingdom. You awaken at the entrance of a sealed forgotten crypt.'
  const chosenTheme = options.premisePreset?.theme
  const isPremiseDriven = !chosenTheme || chosenTheme === 'premise_driven' || (chosenTheme as string) === 'auto'
  const starterTheme: Theme = options.customScene?.theme
    ? options.customScene.theme
    : isPremiseDriven
      ? detectThemeFromPrompt(premiseText, options.premisePreset?.title || '', 'ruins')
      : (chosenTheme as Theme)
  const starterArmorTheme = resolveArmorThemeForScene(starterTheme, premiseText)

  const chosenArchetype = (options.character?.archetype || 'vanguard') as ArchetypeId
  const chosenRace = (options.character?.race || 'human') as RaceId
  const premiseHeroName = extractProtagonistNameFromPremise(
    options.premisePreset?.text,
    options.premisePreset?.protagonistName
  )
  const defaultRandomName = premiseHeroName || generateHeroName(chosenRace, chosenArchetype)

  const playerChar = options.character || {
    id: 'char_player',
    name: defaultRandomName,
    archetype: chosenArchetype,
    race: chosenRace,
    color: '#c0392b',
    level: starterLevel,
  }

  const effectivePlayerName =
    !playerChar.name || playerChar.name === 'Hero'
      ? defaultRandomName
      : playerChar.name

  const targetPlayerLevel = playerChar.level && playerChar.level > 1 ? playerChar.level : starterLevel

  // Ensure appearance & helmet match the starting zone if not explicitly customized
  let resolvedPlayerAppearance = playerChar.appearance
    ? { ...playerChar.appearance }
    : defaultAppearanceFor(chosenArchetype, starterTheme, premiseText)
  if (!resolvedPlayerAppearance.armorTheme) {
    resolvedPlayerAppearance = applyZoneCosmeticTheme(
      resolvedPlayerAppearance,
      chosenArchetype,
      starterArmorTheme,
      starterTheme
    )
  }

  const playerEntity = createPartyMember(
    playerChar.archetype || 'vanguard',
    effectivePlayerName,
    playerChar.id || 'char_player',
    true,
    {
      race: playerChar.race,
      traits: playerChar.traits,
      attributes: playerChar.attributes,
      appearance: resolvedPlayerAppearance,
      bio: playerChar.bio,
      pronouns: playerChar.pronouns,
      origin: playerChar.origin,
      level: targetPlayerLevel,
      xp: playerChar.xp,
      maxHp: playerChar.maxHp,
      hp: playerChar.hp,
      defense: playerChar.defense,
      speed: playerChar.speed,
      subclass: playerChar.subclass,
      subclassName: playerChar.subclassName,
      feats: playerChar.feats,
      abilities: playerChar.abilities,
      passives: playerChar.passives,
    }
  )

  if (playerChar.color) playerEntity.color = playerChar.color

  // Companion for tactical party dynamics
  let companionEntity: Entity

  if (options.companion && options.companion.name) {
    const cArch = (options.companion.archetype || 'shadowblade') as ArchetypeId
    const compApp = options.companion.appearance
      ? { armorTheme: starterArmorTheme, ...options.companion.appearance }
      : defaultAppearanceFor(cArch, starterTheme, premiseText)
    companionEntity = createPartyMember(
      cArch,
      options.companion.name,
      options.companion.id || 'char_companion',
      false,
      {
        race: options.companion.race,
        traits: options.companion.traits,
        appearance: compApp,
        bio: options.companion.bio,
        pronouns: options.companion.pronouns,
        level: options.companion.level || starterLevel,
        xp: options.companion.xp,
      }
    )
  } else {
    companionEntity = createRandomCompanion(
      playerChar.archetype as ArchetypeId,
      playerChar.race as RaceId,
      'char_companion',
      starterLevel,
      starterTheme
    )
  }

  const rawTitle = options.premisePreset?.title?.trim()
  const campaignTitle = rawTitle && rawTitle.length > 0 ? rawTitle : generateThematicTitle(starterTheme)
  const uniqueSeed = `${starterTheme}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`

  const isPeaceful = isPeacefulTheme(starterTheme) || (starterTheme === 'forest' && !premiseText.toLowerCase().includes('ambush') && !premiseText.toLowerCase().includes('attack'))
  const difficulty = isPeaceful ? 'none' : 'light'

  const initialDirectives: GameState['mapDirectives'] | undefined =
    options.premisePreset?.preferredLayout || options.premisePreset?.preferredWaterway || options.premisePreset?.preferredVerticality
      ? {
          layout: options.premisePreset.preferredLayout ?? 'auto',
          ...(options.premisePreset.preferredWaterway ? { waterway: options.premisePreset.preferredWaterway } : {}),
          ...(options.premisePreset.preferredVerticality ? { verticality: options.premisePreset.preferredVerticality } : {}),
        }
      : undefined

  const starterScene = options.customScene || generateScene(
    defaultSpec(starterTheme, campaignTitle, premiseText, difficulty, starterLevel, uniqueSeed, {
      ...(options.premisePreset?.preferredLayout && options.premisePreset.preferredLayout !== 'auto'
        ? { layout: options.premisePreset.preferredLayout }
        : {}),
      ...(options.premisePreset?.preferredWaterway ? { waterway: options.premisePreset.preferredWaterway } : {}),
      ...(options.premisePreset?.preferredVerticality ? { verticality: options.premisePreset.preferredVerticality } : {}),
    }),
    `scene_${uniqueSeed}`
  )

  let defaultNarration = options.openingNarration
  if (!defaultNarration) {
    if (starterTheme === 'tavern') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nWarm amber light washes over the oak tables and benches. The roaring hearth crackles merrily, and the tavernkeeper nods to you from behind the bar. You are in peaceful exploration mode — talk to patrons, inspect the notice board, or order an ale!`
    } else if (starterTheme === 'forest') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nDappled sunlight filters down through the dense pine canopy, dancing across the woodland trail and the embers of the camp. A gentle breeze stirs the fern bushes, carrying the scent of rich forest earth.`
    } else if (starterTheme === 'village') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nThe sunlit village square buzzes with peaceful morning activity. Fresh water gurgles in the central stone well, merchant carts line the perimeter, and local guards keep a watchful eye.`
    } else if (starterTheme === 'crypt') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nA chill draft whispers across cold stone sarcophagi and ancient funerary carvings. Shadows flicker against the catacomb walls as pale dust settles upon forgotten tombs.`
    } else if (starterTheme === 'cavern') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nLuminous crystal clusters cast an eerie azure glow across jagged stalagmites and trickling subterranean pools.`
    } else if (starterTheme === 'temple') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nGolden sunbeams pierce high clerestories, illuminating sacred stone pillars and the radiant sunstone altar dais.`
    } else if (starterTheme === 'city') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nSodium streetlamps cast sharp amber beams across rain-slicked asphalt intersections. Towering skyscrapers frame the bustling avenues as distant sirens echo through the metropolis.`
    } else if (starterTheme === 'cyberpunk') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nTowering holographic billboards and neon arcology spires pulse in vivid magenta and cyan. Anti-gravity hovercars glide along elevated sky-lanes as hard-light barriers hum in the damp night air.`
    } else if (starterTheme === 'steampunk') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nHissing copper steam boilers and spinning clockwork gears echo across Victorian herringbone cobblestones. Plumes of white steam drift beneath glowing wrought-iron gas lamps and moored dirigibles.`
    } else if (starterTheme === 'sanguine') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nCrimson mist curls across polished obsidian flagstones. Dark gothic spires pierce the moonlit sky, where bubbling blood fountains and candelabras cast deep ruby shadows upon the vampire court.`
    } else if (starterTheme === 'castle') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nHigh stone battlements and crenellated turrets stand proud against the horizon. Suits of polished plate armor flank grand banners, and the royal throne dais gleams under torchlit arches.`
    } else if (starterTheme === 'sewer') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nDamp mossy brickwork and dripping iron pipe junctions echo with the gurgle of subterranean drainage. Green sludge trickles past rusted grates and service ladders into dark cisterns.`
    } else if (starterTheme === 'mountain') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nHowling alpine winds whip snow flurries across jagged granite peaks and twisted mountain pines. Ancient stone trail cairns mark the treacherous path across swaying rope bridges.`
    } else if (starterTheme === 'plains') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nGolden grasslands ripple in the sunlit breeze like an endless amber sea. Weathered timber windmills creak in the distance beside rolled haystacks and rustic split-rail fences.`
    } else if (starterTheme === 'dessert') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nA delightful confectionery kingdom unfolds before you! Waffle cone pavements sparkle with rainbow sprinkles, while giant cupcakes, peppermint candy canes, and pink frosting fountains sweeten the air.`
    } else if (starterTheme === 'desert') {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}\n\nBlinding sunlight warms golden sand dunes rippled by the desert winds. Fluted sandstone pillars and towering saguaro cacti watch over a hidden oasis well and nomadic silk pavilions.`
    } else {
      defaultNarration = `Welcome to **Infinity World**.\n\n${premiseText}`
    }
  }

  const startingGold = Math.max(50, 50 + (starterLevel - 1) * 75)

  const initialGameState: GameState = {
    version: 1,
    campaignTitle,
    premise: premiseText,
    scene: null,
    entities: {
      [playerEntity.id]: playerEntity,
      [companionEntity.id]: companionEntity,
    },
    partyIds: [playerEntity.id, companionEntity.id],
    leaderId: playerEntity.id,
    combat: { active: false, round: 0, order: [], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 0 },
    gold: startingGold,
    inventory: [
      {
        name: 'Gold Coins',
        quantity: startingGold,
        kind: 'treasure',
        description: `Standard minted gold coins (${startingGold} gp) used for trading, tavern fare, and purchasing equipment.`,
      },
      { name: 'Healing Draught', quantity: 2, kind: 'potion', description: 'Restores 2d4+2 HP.' },
      { name: "Alchemist's Fire", quantity: 1, kind: 'potion', description: 'Throwable volatile flask (2d6 fire AoE + fire surface; detonates Oil & Poison).' },
      { name: 'Oil Flask', quantity: 1, kind: 'potion', description: 'Throwable oil flask (coats radius 1 in flammable slick Oil; Agility save or Prone).' },
      { name: 'Water Jug', quantity: 1, kind: 'potion', description: 'Throwable water jug (creates conductive wet ground, extinguishes fire into obscuring Steam).' },
      { name: 'Rations', quantity: 4, kind: 'misc', description: 'Dried trail food.' },
      ...getStarterEquipmentForClass(playerChar.archetype as ArchetypeId).stash,
      ...(companionEntity.archetype ? getStarterEquipmentForClass(companionEntity.archetype).stash : []),
    ],
    quests: [
      { title: `Explore ${starterScene.name}`, status: 'active', note: starterScene.description || 'Take in your surroundings and explore.' },
    ],
    log: [
      {
        id: 'log_start',
        kind: 'dm',
        text: defaultNarration,
        ts: Date.now(),
      },
    ],
    summary: '',
    zoneSummaries: {},
    visited: [],
    slain: [],
    scenes: {},
    inspiration: 1,
    partyGroups: {
      [playerEntity.id]: DEFAULT_PARTY_GROUP,
      [companionEntity.id]: DEFAULT_PARTY_GROUP,
    },
    ...(initialDirectives ? { mapDirectives: initialDirectives } : {}),
  }

  enterScene(initialGameState, starterScene)
  ensureStoryState(initialGameState)
  return initialGameState
}

export interface UseItemResult {
  success: boolean
  message: string
  amount?: number
  target?: Entity
}

/** Consume an item from party inventory (e.g. Healing Draught, Rations). */
export function useInventoryItem(state: GameState, itemName: string, targetId?: string, initiatorId?: string): UseItemResult {
  const itemIndex = state.inventory.findIndex(
    (i) => i.name.toLowerCase() === itemName.toLowerCase() || i.name.toLowerCase().includes(itemName.toLowerCase())
  )
  if (itemIndex === -1) {
    return { success: false, message: `No "${itemName}" found in the party inventory!` }
  }

  const item = state.inventory[itemIndex]
  if (item.quantity <= 0) {
    state.inventory.splice(itemIndex, 1)
    return { success: false, message: `No "${itemName}" remaining in inventory!` }
  }

  const initiator = initiatorId ? state.entities[initiatorId] : undefined
  if (initiator && initiator.hp <= 0) {
    return { success: false, message: `${initiator.name} is Downed and incapacitated! A conscious ally must administer items or Help.` }
  }

  const members = party(state)
  const target = (targetId ? state.entities[targetId] : undefined) ||
    (initiator && initiator.hp > 0 ? initiator : undefined) ||
    members.find((m) => m.hp > 0) ||
    state.entities[state.leaderId] ||
    members[0]

  if (!target) {
    return { success: false, message: 'No valid target selected to use this item.' }
  }

  // BG3 rule: A downed character cannot administer items to themselves!
  if (target.hp <= 0 && initiator && initiator.id === target.id) {
    return { success: false, message: `${target.name} is Downed and cannot revive themselves! A conscious ally must initiate Help or administer healing.` }
  }

  const rescuerName = initiator && initiator.id !== target.id ? initiator.name : undefined

  const nameLower = item.name.toLowerCase()
  let healAmount = 0
  let logText = ''

  if (nameLower.includes('healing draught') || nameLower.includes('potion') || item.kind === 'potion') {
    // 2d4+2 HP restoration
    const roll = Math.floor(Math.random() * 4) + 1 + (Math.floor(Math.random() * 4) + 1) + 2
    healAmount = roll
    const oldHp = target.hp
    target.hp = Math.min(target.maxHp, target.hp + healAmount)
    const actualHeal = target.hp - oldHp
    if (oldHp <= 0 && target.hp > 0) {
      target.deathSaves = undefined
      target.conditions = target.conditions.filter((c) => c.id !== 'prone')
      logText = rescuerName
        ? `🧪 **${rescuerName}** administers a **${item.name}** to downed ally **${target.name}**, restoring **${actualHeal} HP** and reviving them back to their feet!`
        : `🧪 **${target.name}** was administered a **${item.name}**, recovering **${actualHeal} HP** and rising back to their feet!`
    } else {
      logText = rescuerName
        ? `🧪 **${rescuerName}** administers a **${item.name}** to **${target.name}**, restoring **${actualHeal} HP** (${target.hp}/${target.maxHp}).`
        : `🧪 **${target.name}** drinks a **${item.name}**, restoring **${actualHeal} HP** (${target.hp}/${target.maxHp}).`
    }
  } else if (nameLower.includes('ration') || nameLower.includes('food') || item.kind === 'misc') {
    // 1d4+2 HP nourishment
    const roll = Math.floor(Math.random() * 4) + 1 + 2
    healAmount = roll
    const oldHp = target.hp
    target.hp = Math.min(target.maxHp, target.hp + healAmount)
    const actualHeal = target.hp - oldHp
    if (oldHp <= 0 && target.hp > 0) {
      target.deathSaves = undefined
      target.conditions = target.conditions.filter((c) => c.id !== 'prone')
      logText = rescuerName
        ? `🍞 **${rescuerName}** feeds **${item.name}** to downed ally **${target.name}**, recovering **${actualHeal} HP** and reviving them!`
        : `🍞 **${target.name}** was fed **${item.name}**, recovering **${actualHeal} HP** and rising back to their feet!`
    } else {
      logText = `🍞 **${target.name}** consumes **${item.name}**, recovering **${actualHeal} HP** (${target.hp}/${target.maxHp}).`
    }
  } else {
    logText = `🎒 **${target.name}** uses **${item.name}**.`
  }

  // Decrement quantity and remove if 0
  item.quantity -= 1
  if (item.quantity <= 0) {
    state.inventory.splice(itemIndex, 1)
    logText += ` (All consumed from pack)`
  } else {
    logText += ` (${item.quantity} remaining in pack)`
  }

  state.log.push(makeLog('system', logText, sceneLogMeta(state)))
  updateZoneSummary(state)
  return { success: true, message: logText, amount: healAmount, target }
}

/** Get current party gold count. */
export function getPartyGold(state: GameState): number {
  if (typeof state.gold === 'number') return Math.max(0, state.gold)
  const item = (state.inventory || []).find(
    (i) => i.name.toLowerCase() === 'gold coins' || i.name.toLowerCase() === 'gold'
  )
  return item ? Math.max(0, item.quantity) : 0
}

/** Synchronize the 'Gold Coins' item in party inventory with state.gold. */
export function syncGoldItem(state: GameState): void {
  const current = typeof state.gold === 'number' ? Math.max(0, state.gold) : 0
  if (!state.inventory) state.inventory = []
  const itemIndex = state.inventory.findIndex(
    (i) => i.name.toLowerCase() === 'gold coins' || i.name.toLowerCase() === 'gold'
  )
  if (itemIndex >= 0) {
    if (current <= 0) {
      state.inventory.splice(itemIndex, 1)
    } else {
      state.inventory[itemIndex].quantity = current
    }
  } else if (current > 0) {
    state.inventory.unshift({
      name: 'Gold Coins',
      quantity: current,
      kind: 'treasure',
      description: 'Standard minted gold coins used for commerce, tavern fare, supplies, and gear.',
    })
  }
}

export interface GoldTransactionResult {
  success: boolean
  amount: number
  total: number
  message: string
}

/** Award gold to party treasury and synchronize bag inventory. */
export function giveGold(state: GameState, amount: number, reason?: string): GoldTransactionResult {
  const amt = Math.max(0, Math.round(amount || 0))
  if (state.gold === undefined) state.gold = getPartyGold(state)
  state.gold += amt
  syncGoldItem(state)
  const reasonText = reason ? ` (${reason})` : ''
  const msg = `🪙 Acquired ${amt} Gold${reasonText} (Total: ${state.gold} gp).`
  return { success: true, amount: amt, total: state.gold, message: msg }
}

/** Deduct gold from party treasury for purchases, fees, or bribes. */
export function spendGold(state: GameState, amount: number, reason?: string): GoldTransactionResult {
  const amt = Math.max(0, Math.round(amount || 0))
  if (state.gold === undefined) state.gold = getPartyGold(state)
  const current = state.gold
  if (current < amt) {
    const reasonText = reason ? ` for ${reason}` : ''
    return {
      success: false,
      amount: 0,
      total: current,
      message: `Not enough gold${reasonText}! Needed ${amt} gp, but party only has ${current} gp.`,
    }
  }
  state.gold -= amt
  syncGoldItem(state)
  const reasonText = reason ? ` for ${reason}` : ''
  const msg = `🪙 Spent ${amt} Gold${reasonText} (Remaining: ${state.gold} gp).`
  return { success: true, amount: amt, total: state.gold, message: msg }
}

export interface RestResult {
  success: boolean
  message: string
  healed: Record<string, number>
  rechargedAbilities: Record<string, string[]>
  restType: 'short' | 'long'
}

/**
 * 5e Short Rest (1 Hour):
 * Allowed outside combat. Party members spend Hit Dice (1d8 + resilience modifier, min 4 HP)
 * to recover health, and recharge all abilities with recharge: 'short_rest' (Second Wind, Fey Step, etc.).
 */
export function performShortRest(state: GameState): RestResult {
  if (state.combat.active) {
    return {
      success: false,
      message: 'Cannot rest while actively engaged in combat!',
      healed: {},
      rechargedAbilities: {},
      restType: 'short',
    }
  }

  const members = party(state)
  const healed: Record<string, number> = {}
  const rechargedAbilities: Record<string, string[]> = {}

  for (const m of members) {
    if (m.deathSaves?.dead) continue // Irrevocably dead characters need high magic revivify
    const wasDown = m.hp <= 0

    // In 5e: 1 Hit Die roll (1d8 + Resilience mod, min 4 HP)
    const resMod = Math.max(0, attrMod(m.attributes.resilience ?? 10))
    const hitDieRoll = Math.floor(Math.random() * 8) + 1 + resMod
    const healAmount = Math.max(4, hitDieRoll)
    const oldHp = m.hp
    m.hp = Math.min(m.maxHp, m.hp + healAmount)
    const actualHeal = m.hp - oldHp
    healed[m.id] = actualHeal

    if (wasDown && m.hp > 0) {
      m.deathSaves = undefined
      m.conditions = m.conditions.filter((c) => c.id !== 'prone')
    }

    // Recharge abilities with recharge === 'short_rest'
    if (!m.abilityUses) m.abilityUses = {}
    const rechargedForMember: string[] = []
    for (const aid of m.abilities || []) {
      const ab = ABILITIES[aid]
      if (ab?.uses && ab.recharge === 'short_rest') {
        if (m.abilityUses[aid] !== ab.uses) {
          m.abilityUses[aid] = ab.uses
          rechargedForMember.push(ab.name)
        }
      }
    }
    rechargedAbilities[m.id] = rechargedForMember
  }

  const logLines = [
    `🏕️ **Short Rest Completed (1 Hour)**: The party bandages wounds and catches their breath.`,
    ...members
      .filter((m) => m.hp > 0)
      .map((m) => {
        const hpText = healed[m.id] > 0 ? `+${healed[m.id]} HP (${m.hp}/${m.maxHp})` : `HP Full (${m.hp}/${m.maxHp})`
        const recharges = (rechargedAbilities[m.id] || []).length > 0
          ? ` • Recharged: ${rechargedAbilities[m.id].join(', ')}`
          : ''
        return `• **${m.name}**: ${hpText}${recharges}`
      }),
  ]
  state.log.push(makeLog('system', logLines.join('\n'), sceneLogMeta(state)))
  updateZoneSummary(state)

  return {
    success: true,
    message: 'Short rest completed.',
    healed,
    rechargedAbilities,
    restType: 'short',
  }
}

/**
 * 5e Long Rest (8 Hours / Camp Sanctuary):
 * Allowed outside combat ONLY when resting at Camp Sanctuary.
 * Fully restores all party members to 100% max HP,
 * cures temporary conditions (poisoned, burning, frozen, stunned, prone),
 * and recharges ALL limited abilities and spell slots.
 */
export function performLongRest(state: GameState, options?: { force?: boolean }): RestResult {
  if (state.combat.active) {
    return {
      success: false,
      message: 'Cannot rest while actively engaged in combat!',
      healed: {},
      rechargedAbilities: {},
      restType: 'long',
    }
  }

  // Baldur's Gate 3 / 5e Rule: Long rest strictly requires the safe haven of Camp Sanctuary!
  if (!options?.force && !state.scene?.isCamp) {
    return {
      success: false,
      message: 'A Long Rest (8 Hours) requires a safe sanctuary! Retreat to Camp before resting for the night.',
      healed: {},
      rechargedAbilities: {},
      restType: 'long',
    }
  }

  const members = party(state)
  const healed: Record<string, number> = {}
  const rechargedAbilities: Record<string, string[]> = {}

  for (const m of members) {
    const oldHp = m.hp
    m.hp = m.maxHp
    healed[m.id] = m.maxHp - oldHp

    // Clear negative conditions and death saves
    m.conditions = m.conditions.filter((c) => c.id === 'warded' || c.id === 'blessed' || c.turns < 0)
    m.deathSaves = undefined

    // Recharge all abilities
    m.abilityUses = initialUses(m.abilities || [])
    rechargedAbilities[m.id] = (m.abilities || [])
      .filter((aid) => ABILITIES[aid]?.uses)
      .map((aid) => ABILITIES[aid].name)
  }

  // Also fully restore any companions resting at Camp Sanctuary
  if (state.campPartyIds) {
    for (const cid of state.campPartyIds) {
      const campHero = state.entities[cid]
      if (campHero) {
        campHero.hp = campHero.maxHp
        campHero.conditions = []
        campHero.deathSaves = undefined
        campHero.abilityUses = initialUses(campHero.abilities || [])
      }
    }
  }

  const logLines = [
    `🛌 **Long Rest Completed (8 Hours / Camp)**: The party makes camp, tending wounds and studying grimoires. All HP, conditions, and heroic abilities are fully restored!`,
    ...members.map((m) => `• **${m.name}**: Full HP (${m.maxHp}/${m.maxHp}) • All abilities ready`),
  ]
  state.log.push(makeLog('system', logLines.join('\n'), sceneLogMeta(state)))
  updateZoneSummary(state)

  return {
    success: true,
    message: 'Long rest completed. Party restored to full strength.',
    healed,
    rechargedAbilities,
    restType: 'long',
  }
}

// ─────────────────────────────────────────── Camp & Party Management Helpers (BG3 Style)

/**
 * Swaps an active party member out for a companion resting at camp.
 */
export function swapPartyAndCampMember(
  state: GameState,
  benchPartyId: string,
  activateCampId: string
): { success: boolean; message: string } {
  if (!state.campPartyIds) state.campPartyIds = []

  const benchEntity = state.entities[benchPartyId]
  const activateEntity = state.entities[activateCampId]

  if (!benchEntity || !activateEntity) {
    return { success: false, message: 'Invalid party member or camp companion ID.' }
  }

  if (benchEntity.isPlayer || benchPartyId === state.leaderId) {
    return { success: false, message: `${benchEntity.name} is the party leader and cannot be benched to camp!` }
  }

  const partyIdx = state.partyIds.indexOf(benchPartyId)
  if (partyIdx === -1) {
    return { success: false, message: `${benchEntity.name} is not in the active party.` }
  }

  const campIdx = state.campPartyIds.indexOf(activateCampId)
  if (campIdx === -1) {
    return { success: false, message: `${activateEntity.name} is not in the camp roster.` }
  }

  // Swap coordinate positions if in tactical/camp space
  activateEntity.x = benchEntity.x
  activateEntity.z = benchEntity.z

  state.partyIds[partyIdx] = activateCampId
  state.campPartyIds[campIdx] = benchPartyId
  setPartyMemberGroup(state, activateCampId, DEFAULT_PARTY_GROUP)

  // Synchronize progression and ensure active party cap
  syncCompanyXp(state)

  return {
    success: true,
    message: `🔄 Swapped companions: **${activateEntity.name}** has joined the active party, while **${benchEntity.name}** rests at camp.`,
  }
}

/**
 * Sends an active party companion to rest at Camp (active party must retain at least 1 member).
 */
export function sendActiveMemberToCamp(
  state: GameState,
  memberId: string
): { success: boolean; message: string } {
  if (!state.campPartyIds) state.campPartyIds = []

  const member = state.entities[memberId]
  if (!member) return { success: false, message: 'Party member not found.' }

  if (member.isPlayer || memberId === state.leaderId) {
    return { success: false, message: `${member.name} is the party leader and must remain in the active party!` }
  }

  if (state.partyIds.length <= 1) {
    return { success: false, message: 'You must have at least one hero in your active party!' }
  }

  const idx = state.partyIds.indexOf(memberId)
  if (idx === -1) return { success: false, message: `${member.name} is not in the active party.` }

  state.partyIds.splice(idx, 1)
  if (!state.campPartyIds.includes(memberId)) {
    state.campPartyIds.push(memberId)
  }

  return {
    success: true,
    message: `🏕️ **${member.name}** has returned to rest at Camp. (${state.partyIds.length}/${MAX_ACTIVE_PARTY} active party)`,
  }
}

/**
 * Brings a companion resting at Camp into the active traveling party (max 4).
 */
export function bringCampCompanionToActive(
  state: GameState,
  campId: string
): { success: boolean; message: string } {
  if (!state.campPartyIds) state.campPartyIds = []

  const companion = state.entities[campId]
  if (!companion) return { success: false, message: 'Camp companion not found.' }

  if (state.partyIds.length >= MAX_ACTIVE_PARTY) {
    return { success: false, message: `Active party is full (maximum ${MAX_ACTIVE_PARTY} heroes). Swap out a companion instead.` }
  }

  const idx = state.campPartyIds.indexOf(campId)
  if (idx === -1) return { success: false, message: `${companion.name} is not resting at camp.` }

  state.campPartyIds.splice(idx, 1)
  if (!state.partyIds.includes(campId)) {
    state.partyIds.push(campId)
    setPartyMemberGroup(state, campId, DEFAULT_PARTY_GROUP)
  }

  // Synchronize progression and ensure active party cap
  syncCompanyXp(state)

  if (state.scene) {
    const leader = state.entities[state.leaderId] || party(state)[0]
    const g = buildGrid(state.scene, { entities: Object.values(state.entities) })
    const p = leader ? nearestFree(g, leader.x, leader.z) ?? { x: leader.x, z: leader.z } : { x: 1, z: 1 }
    companion.x = p.x
    companion.z = p.z
  }

  return {
    success: true,
    message: `⚔️ **${companion.name}** has joined the active traveling party! (${state.partyIds.length}/${MAX_ACTIVE_PARTY} active heroes)`,
  }
}

/**
 * Permanently dismisses / kicks a companion from the active party and camp sanctuary.
 * The main player character / party leader cannot be dismissed or kicked.
 */
export function dismissCompanion(
  state: GameState,
  memberId: string
): { success: boolean; message: string } {
  if (!state.campPartyIds) state.campPartyIds = []

  // Resolve member by ID or by name
  let member: Entity | undefined = state.entities[memberId]
  if (!member) {
    const clean = memberId.toLowerCase().replace(/[*_~`#[\]()!✦]/g, '').replace(/^the\s+/, '').trim()
    member = Object.values(state.entities).find(
      (e) => (e.faction === 'party' || state.campPartyIds?.includes(e.id)) && e.name.toLowerCase().replace(/^the\s+/, '').trim() === clean
    )
  }

  if (!member) return { success: false, message: 'Companion not found.' }

  if (member.isPlayer || member.id === state.leaderId) {
    return {
      success: false,
      message: `Cannot dismiss ${member.name}: your main character / party leader cannot be removed from the company!`,
    }
  }

  // Remove from active party
  const pIdx = state.partyIds.indexOf(member.id)
  if (pIdx !== -1) {
    state.partyIds.splice(pIdx, 1)
  }

  // Remove from camp roster
  const cIdx = state.campPartyIds.indexOf(member.id)
  if (cIdx !== -1) {
    state.campPartyIds.splice(cIdx, 1)
  }

  // Clean up combat turn if in initiative
  if (state.combat?.active) {
    state.combat.order = state.combat.order.filter((id) => id !== member!.id)
    if (state.combat.combatantResources) {
      delete state.combat.combatantResources[member.id]
    }
  }

  // Clean up entity token from entities
  delete state.entities[member.id]
  if (state.partyGroups) {
    delete state.partyGroups[member.id]
  }

  return {
    success: true,
    message: `👋 **${member.name}** has departed your company and parted ways with the fellowship.`,
  }
}

export const DEFAULT_PARTY_GROUP = 'group1'

/**
 * Gets the party movement group for an entity ('group1' | 'group2' | 'solo').
 * Defaults to 'group1' so all active party members start grouped together.
 */
export function getPartyMemberGroup(state: GameState, entityId: string): string {
  return state.partyGroups?.[entityId] || DEFAULT_PARTY_GROUP
}

/**
 * Assigns an active party member to a group ('group1' | 'group2' | 'solo').
 */
export function setPartyMemberGroup(state: GameState, entityId: string, group: string): void {
  if (!state.partyGroups) state.partyGroups = {}
  state.partyGroups[entityId] = group
}

/**
 * Sets all active party members to the given group ('group1' to group all, 'solo' to ungroup all).
 */
export function setAllPartyMembersGroup(state: GameState, group: string): void {
  if (!state.partyGroups) state.partyGroups = {}
  for (const pid of state.partyIds) {
    state.partyGroups[pid] = group
  }
}

/**
 * Toggles party between all grouped in 'group1' and all ungrouped in 'solo'.
 * Returns true if now grouped, false if ungrouped.
 */
export function togglePartyGroupAll(state: GameState): boolean {
  const isAnyGrouped = state.partyIds.some((pid) => getPartyMemberGroup(state, pid) !== 'solo')
  const newGroup = isAnyGrouped ? 'solo' : DEFAULT_PARTY_GROUP
  setAllPartyMembersGroup(state, newGroup)
  return newGroup !== 'solo'
}

/**
 * Returns all active companions who should follow the moving actor in exploration mode.
 * - If actor is 'solo', returns [] (no followers).
 * - Otherwise returns all other living active party members sharing the actor's group.
 */
export function getGroupFollowers(state: GameState, actorId: string): Entity[] {
  const actorGroup = getPartyMemberGroup(state, actorId)
  if (actorGroup === 'solo') return []

  const activeParty = party(state)
  return activeParty.filter(
    (ent) => ent.id !== actorId && ent.hp > 0 && getPartyMemberGroup(state, ent.id) === actorGroup
  )
}




