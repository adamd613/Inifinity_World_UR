/**
 * Infinity World — Adventure & Character Browser Storage Manager
 * Persists campaign game states and character creation vaults to localStorage.
 * 100% client-side, private, and offline-compatible.
 */

import type { GameState, ArchetypeId, RaceId, Attributes, Appearance } from '../../shared/types'
import {
  party,
  awardXp,
  syncCompanyXp,
  rebuildAllZoneSummaries,
  tagLogsWithCurrentScene,
  pruneCampFromWorldAtlas,
  isPlaceholderSceneName,
} from '../../shared/state'
import { removeDuplicateCompanyMembers } from '../../shared/recruitment'
import { detectXpFromNarration } from '../../shared/aiGeminiShared'

export interface SavedAdventureMeta {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  isAutoSave?: boolean
  campaignTitle: string
  premiseTitle: string
  theme: string
  leaderName: string
  leaderClass: ArchetypeId
  leaderRace: RaceId
  leaderLevel: number
  partyCount: number
  sceneName: string
  turnsCount: number
  logCount: number
}

export interface SavedAdventure extends SavedAdventureMeta {
  gameState: GameState
}

export interface SavedCharacter {
  id: string
  name: string
  pronouns?: string
  archetype: ArchetypeId
  race: RaceId
  raceName: string
  origin: string
  traits: string[]
  attributes: Attributes
  appearance: Appearance
  bio?: string
  color?: string
  level?: number
  xp?: number
  maxHp?: number
  hp?: number
  defense?: number
  speed?: number
  subclass?: string
  subclassName?: string
  feats?: string[]
  abilities?: string[]
  passives?: string[]
  campaignsPlayed?: number
  lastAdventureTitle?: string
  createdAt: number
  updatedAt: number
}

const STORAGE_KEYS = {
  ADVENTURES: 'infinity_world_saved_adventures_v1',
  AUTOSAVE: 'infinity_world_autosave_v1',
  CHARACTERS: 'infinity_world_saved_characters_v1',
}

let saveSubscribers: (() => void)[] = []

function notifySubscribers() {
  for (const sub of saveSubscribers) {
    try {
      sub()
    } catch (e) {
      console.warn('Error in save subscriber:', e)
    }
  }
}

export function subscribeSaves(cb: () => void): () => void {
  saveSubscribers.push(cb)
  return () => {
    saveSubscribers = saveSubscribers.filter((s) => s !== cb)
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractMeta(gameState: GameState, id: string, title: string, isAutoSave = false, createdAt?: number): SavedAdventureMeta {
  const partyList = party(gameState)
  const leader = gameState.entities[gameState.leaderId] || partyList[0]

  return {
    id,
    title,
    createdAt: createdAt || Date.now(),
    updatedAt: Date.now(),
    isAutoSave,
    campaignTitle: gameState.campaignTitle || 'Infinity World Campaign',
    premiseTitle: gameState.scene?.name || 'Tabletop Adventure',
    theme: gameState.scene?.theme || 'crypt',
    leaderName: leader?.name || 'Hero',
    leaderClass: (leader?.archetype as ArchetypeId) || 'vanguard',
    leaderRace: (leader?.race as RaceId) || 'human',
    leaderLevel: leader?.level || 1,
    partyCount: partyList.length,
    sceneName: gameState.scene?.name || 'Unknown Chamber',
    turnsCount: gameState.combat?.round || 1,
    logCount: gameState.log?.length || 0,
  }
}

// ---------------------------------------------------------------------------
// Adventures (Campaign Game State Saves)
// ---------------------------------------------------------------------------

export function sanitizeGameStateLogs(state: GameState): GameState {
  if (!state || !state.log) return state

  let xpToAward = 0
  const questsToUpdate: Array<{ title: string; note: string; status: 'active' | 'done' | 'failed' }> = []

  const cleanedLogs = state.log.map((l) => {
    if (!l.text) return l
    let text = l.text
    let xpApplied = l.xpApplied

    // Check for unapplied XP awards in DM or system logs:
    // e.g. [Award XP: 150], *(+50 XP)*, (+50 XP), **+50 XP**, "You gain 50 XP"
    if (l.kind === 'dm' || l.kind === 'system') {
      const detectedXp = detectXpFromNarration(text)
      if (detectedXp > 0 && !xpApplied) {
        xpToAward += detectedXp
        xpApplied = true
      }
      text = text.replace(/\[(?:Award\s+XP|XP\s+Award|Awarded\s+XP|Gain\s+XP|XP):\s*\+?(\d+)(?:\s*XP)?(?:\s*\(?[^\])]*\)?)?\]/gi, '')
    }

    // Check for unapplied Quest commands in log: e.g. [Manage Quest: "..." - Objective Updated: "..."]
    const questMatch = text.match(/\[(?:Manage\s+Quest|Quest\s+Updated|New\s+Quest|Quest\s+Complete|Quest):\s*([^\]]+)\]/i)
    if (questMatch) {
      const inner = questMatch[1]
      const quotedStrings: string[] = []
      const quoteRegex = /["'“”]([^"'“”]+)["'“”]/g
      let qm: RegExpExecArray | null
      while ((qm = quoteRegex.exec(inner)) !== null) {
        quotedStrings.push(qm[1].trim())
      }
      if (quotedStrings.length >= 2) {
        questsToUpdate.push({
          title: quotedStrings[0],
          note: quotedStrings[quotedStrings.length - 1],
          status: /complete|done|resolved/i.test(questMatch[0]) ? 'done' : 'active',
        })
      }
      text = text.replace(/\[(?:Manage\s+Quest|Quest\s+Updated|New\s+Quest|Quest\s+Complete|Quest\s+Completed|Quest\s+Failed|Quest):\s*([^\]]+)\]/gi, '')
    }

    return { ...l, text: text.trim(), ...(xpApplied ? { xpApplied: true } : {}) }
  }).filter((l) => {
    if (!l.text) return false
    const lower = l.text.toLowerCase()
    return (
      !lower.includes('adjudicates the scene') &&
      !lower.includes('adjudicate the scene') &&
      !(l.kind === 'player' && l.text.trim() === '*')
    )
  })

  // Retroactively award unapplied narrative XP to all party members
  if (xpToAward > 0) {
    awardXp(state, xpToAward, false)
  }

  // Clean up any accidental duplicate companion clones
  removeDuplicateCompanyMembers(state)

  // Synchronize fellowship XP progression & ensure active party cap (<= 4 members)
  syncCompanyXp(state)

  // Retroactively update quests if matching quest hasn't been updated
  if (questsToUpdate.length > 0 && state.quests) {
    for (const qu of questsToUpdate) {
      const targetTitle = qu.title.trim().toLowerCase()
      const found = state.quests.find((x) => {
        const xt = (x.title || '').trim().toLowerCase()
        return xt === targetTitle || xt.includes(targetTitle) || targetTitle.includes(xt)
      })
      if (found && found.note !== qu.note) {
        if (!found.history) found.history = []
        if (found.note) found.history.push({ text: found.note, status: found.status, timestamp: Date.now() })
        found.note = qu.note
        found.status = qu.status
        found.updatedAt = Date.now()
      }
    }
  }

  const result: GameState = {
    ...state,
    log: cleanedLogs,
  }
  if (result.scene) {
    tagLogsWithCurrentScene(result)
  }
  pruneCampFromWorldAtlas(result)

  // Prune any accidental placeholder exit locations (e.g. "back the way the party came") from legacy saves
  const prunedPlaceholderSceneIds = new Set<string>()
  if (result.scenes) {
    for (const [key, sc] of Object.entries(result.scenes)) {
      const scName = sc?.name || key
      if (!sc || isPlaceholderSceneName(scName) || isPlaceholderSceneName(key)) {
        if (sc?.id) prunedPlaceholderSceneIds.add(sc.id)
        delete result.scenes[key]
      }
    }
  }
  if (Array.isArray(result.visited)) {
    result.visited = result.visited.filter((v) => v && !isPlaceholderSceneName(v))
  }
  if (result.zoneSummaries) {
    for (const [key, summary] of Object.entries(result.zoneSummaries)) {
      if (
        !summary ||
        prunedPlaceholderSceneIds.has(key) ||
        prunedPlaceholderSceneIds.has(summary.sceneId) ||
        isPlaceholderSceneName(summary.sceneName) ||
        isPlaceholderSceneName(key)
      ) {
        delete result.zoneSummaries[key]
      }
    }
  }

  rebuildAllZoneSummaries(result)
  return result
}

/**
 * Retrieve all manually saved adventures from browser localStorage.
 */
export function getSavedAdventures(): SavedAdventure[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ADVENTURES)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedAdventure[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((save) => ({
        ...save,
        gameState: sanitizeGameStateLogs(save.gameState),
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  } catch (err) {
    console.warn('Failed to load saved adventures from localStorage:', err)
    return []
  }
}

/**
 * Retrieve current auto-save if present.
 */
export function getAutoSave(): SavedAdventure | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AUTOSAVE)
    if (!raw) return null
    const save = JSON.parse(raw) as SavedAdventure
    return {
      ...save,
      gameState: sanitizeGameStateLogs(save.gameState),
    }
  } catch (err) {
    console.warn('Failed to load autosave from localStorage:', err)
    return null
  }
}

/**
 * Get the newest playable adventure (either latest manual save or auto-save).
 */
export function getLatestPlayableAdventure(): SavedAdventure | null {
  const autosave = getAutoSave()
  const manuals = getSavedAdventures()
  const newestManual = manuals[0]

  if (!autosave && !newestManual) return null
  if (autosave && !newestManual) return autosave
  if (!autosave && newestManual) return newestManual

  return autosave!.updatedAt >= newestManual!.updatedAt ? autosave : newestManual
}

/**
 * Manually save an adventure slot.
 */
export function saveAdventure(gameState: GameState, customTitle?: string): SavedAdventure {
  const cleanState = sanitizeGameStateLogs(gameState)
  const saves = getSavedAdventures()
  const leader = cleanState.entities[cleanState.leaderId] || Object.values(cleanState.entities)[0]
  const defaultTitle = `${leader?.name || 'Hero'} in ${cleanState.scene?.name || 'Adventure'}`
  const id = `save_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`

  const meta = extractMeta(cleanState, id, customTitle?.trim() || defaultTitle, false)
  const fullSave: SavedAdventure = {
    ...meta,
    gameState: cleanState,
  }

  // Prepend new save, capping at 10 slots to preserve localStorage quota
  const updated = [fullSave, ...saves].slice(0, 10)
  try {
    localStorage.setItem(STORAGE_KEYS.ADVENTURES, JSON.stringify(updated))
  } catch (err) {
    console.warn('LocalStorage full, dropping oldest saves:', err)
    const trimmed = [fullSave, ...saves.slice(0, 4)]
    localStorage.setItem(STORAGE_KEYS.ADVENTURES, JSON.stringify(trimmed))
  }

  notifySubscribers()
  return fullSave
}

/**
 * Silently record auto-save to browser storage.
 */
export function autoSaveAdventure(gameState: GameState): SavedAdventure {
  const cleanState = sanitizeGameStateLogs(gameState)
  const leader = cleanState.entities[cleanState.leaderId] || Object.values(cleanState.entities)[0]
  const id = 'autosave'
  const title = `Auto-Save: ${leader?.name || 'Party'} at ${cleanState.scene?.name || 'Adventure'}`

  const meta = extractMeta(cleanState, id, title, true)
  const fullSave: SavedAdventure = {
    ...meta,
    gameState: cleanState,
  }

  try {
    localStorage.setItem(STORAGE_KEYS.AUTOSAVE, JSON.stringify(fullSave))
  } catch (err) {
    console.warn('Auto-save write failed:', err)
  }

  notifySubscribers()
  return fullSave
}

/**
 * Delete a specific manual adventure save by ID.
 */
export function deleteAdventure(id: string): void {
  if (id === 'autosave') {
    try {
      localStorage.removeItem(STORAGE_KEYS.AUTOSAVE)
    } catch {}
  } else {
    const saves = getSavedAdventures().filter((s) => s.id !== id)
    try {
      localStorage.setItem(STORAGE_KEYS.ADVENTURES, JSON.stringify(saves))
    } catch {}
  }
  notifySubscribers()
}

export interface CharacterAdventureSummary {
  id: string
  title: string
  campaignTitle: string
  sceneName: string
  theme: string
  updatedAt: number
  isAutoSave?: boolean
  turnsCount: number
  isCleared: boolean
  leaderName: string
  leaderLevel: number
  partyCount: number
  gameState: GameState
}

/**
 * Retrieve all saved adventures (manual and auto-save) that include this hero.
 */
export function getAdventuresForCharacter(char: SavedCharacter): CharacterAdventureSummary[] {
  const manuals = getSavedAdventures()
  const auto = getAutoSave()
  const all: SavedAdventure[] = []
  if (auto) all.push(auto)
  for (const m of manuals) {
    if (!all.some((a) => a.id === m.id)) all.push(m)
  }

  const results: CharacterAdventureSummary[] = []
  const charNameLower = (char.name || '').trim().toLowerCase()

  for (const save of all) {
    const isLeader = (save.leaderName || '').trim().toLowerCase() === charNameLower
    const inParty = save.gameState?.entities
      ? Object.values(save.gameState.entities).some(
          (e) => (e.id === char.id || (e.name || '').trim().toLowerCase() === charNameLower) && e.faction === 'party'
        )
      : false

    if (isLeader || inParty) {
      const enemies = save.gameState?.entities
        ? Object.values(save.gameState.entities).filter((e) => e.faction === 'enemy' && e.hp > 0)
        : []
      const isCleared = !save.gameState?.combat?.active && enemies.length === 0

      results.push({
        id: save.id,
        title: save.title,
        campaignTitle: save.campaignTitle || 'Infinity World Campaign',
        sceneName: save.sceneName || 'Chamber',
        theme: save.theme || 'crypt',
        updatedAt: save.updatedAt,
        isAutoSave: save.isAutoSave,
        turnsCount: save.turnsCount || 1,
        isCleared,
        leaderName: save.leaderName,
        leaderLevel: save.leaderLevel || 1,
        partyCount: save.partyCount || 1,
        gameState: save.gameState,
      })
    }
  }

  return results
}

// ---------------------------------------------------------------------------
// Character Vault (Saved Heroes)
// ---------------------------------------------------------------------------

/**
 * Retrieve all custom characters saved in browser vault.
 */
export function getSavedCharacters(): SavedCharacter[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CHARACTERS)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedCharacter[]
    return Array.isArray(parsed) ? parsed.sort((a, b) => b.updatedAt - a.updatedAt) : []
  } catch (err) {
    console.warn('Failed to load character vault from localStorage:', err)
    return []
  }
}

/**
 * Save or update a hero in the Character Vault.
 * Preserves the hero's level, XP, chosen subclass, feats, and abilities.
 */
export function saveCharacter(char: any): SavedCharacter {
  const existing = getSavedCharacters()
  const id = char.id && !char.id.startsWith('hero_temp') ? char.id : `vault_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`

  const savedChar: SavedCharacter = {
    id,
    name: char.name || 'Hero',
    pronouns: char.pronouns || 'they/them',
    archetype: char.archetype || 'vanguard',
    race: char.race || 'human',
    raceName: char.raceName || 'Human',
    origin: char.origin || 'folk_hero',
    traits: Array.isArray(char.traits) ? char.traits : [],
    attributes: char.attributes || { might: 14, agility: 12, resilience: 14, intellect: 10, awareness: 12, presence: 10 },
    appearance: char.appearance || { skin: '#e0ac69', hair: '#2c221e', cloth: '#8b0000', metal: '#c0c0c0', body: 'athletic', headgear: 'circlet', hairStyle: 'short', weapon: 'sword_shield' },
    bio: char.bio || '',
    color: char.color || char.appearance?.cloth || '#8b0000',
    level: typeof char.level === 'number' ? char.level : 1,
    xp: typeof char.xp === 'number' ? char.xp : 0,
    maxHp: char.maxHp,
    hp: char.maxHp, // Restored heroes embark with full health
    defense: char.defense,
    speed: char.speed,
    subclass: char.subclass,
    subclassName: char.subclassName,
    feats: Array.isArray(char.feats) ? char.feats : [],
    abilities: Array.isArray(char.abilities) ? char.abilities : undefined,
    passives: Array.isArray(char.passives) ? char.passives : undefined,
    campaignsPlayed: (char.campaignsPlayed || 0) + 1,
    lastAdventureTitle: char.lastAdventureTitle,
    createdAt: char.createdAt || Date.now(),
    updatedAt: Date.now(),
  }

  // Update if existing ID, otherwise prepend
  const nextList = [savedChar, ...existing.filter((c) => c.id !== id)].slice(0, 25)
  try {
    localStorage.setItem(STORAGE_KEYS.CHARACTERS, JSON.stringify(nextList))
  } catch (err) {
    console.warn('Character vault save failed:', err)
  }

  notifySubscribers()
  return savedChar
}

/**
 * Save an active hero from an ongoing game state into the Character Vault.
 * Keeps hero progression separate from the adventure's world save.
 */
export function saveHeroFromGameState(state: GameState, entityId?: string): SavedCharacter {
  const targetId = entityId || state.leaderId || state.partyIds[0]
  const entity = state.entities[targetId] || Object.values(state.entities).find((e) => e.faction === 'party' && e.isPlayer) || Object.values(state.entities)[0]
  if (!entity) throw new Error('No hero found in game state')

  return saveCharacter({
    id: entity.id.startsWith('vault_') ? entity.id : `vault_${entity.name.toLowerCase().replace(/\s+/g, '_')}_${entity.id.slice(-4)}`,
    name: entity.name,
    pronouns: entity.pronouns,
    archetype: entity.archetype,
    race: entity.race,
    raceName: entity.raceName,
    origin: entity.origin,
    traits: entity.traits,
    attributes: entity.attributes,
    appearance: entity.appearance,
    bio: entity.bio,
    color: entity.color,
    level: entity.level || 1,
    xp: entity.xp || 0,
    maxHp: entity.maxHp,
    defense: entity.defense,
    speed: entity.speed,
    subclass: entity.subclass,
    subclassName: entity.subclassName,
    feats: entity.feats,
    abilities: entity.abilities,
    passives: entity.passives,
    lastAdventureTitle: state.campaignTitle || state.scene?.name,
  })
}

/**
 * Remove a hero from the Character Vault.
 */
export function deleteCharacter(id: string): void {
  const existing = getSavedCharacters().filter((c) => c.id !== id)
  try {
    localStorage.setItem(STORAGE_KEYS.CHARACTERS, JSON.stringify(existing))
  } catch {}
  notifySubscribers()
}

/**
 * Export an adventure save slot or active GameState as a downloadable JSON file.
 */
export function exportAdventureAsFile(saveOrState: SavedAdventure | GameState, filename?: string): void {
  const isGameState = !('gameState' in saveOrState)
  const fullSave: SavedAdventure = isGameState
    ? {
        ...extractMeta(saveOrState as GameState, 'export', `${(saveOrState as GameState).campaignTitle || 'Adventure'} Export`, false),
        gameState: saveOrState as GameState,
      }
    : (saveOrState as SavedAdventure)

  const jsonStr = JSON.stringify(fullSave, null, 2)
  const blob = new Blob([jsonStr], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const safeTitle = (fullSave.title || 'infinity_adventure').toLowerCase().replace(/[^a-z0-9_-]/g, '_')
  a.href = url
  a.download = filename || `${safeTitle}_${new Date().toISOString().slice(0, 10)}.infinitysave.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * Import an adventure from a JSON file and add it to saved adventures in browser data.
 */
export async function importAdventureFromFile(file: File): Promise<SavedAdventure> {
  const text = await file.text()
  const parsed = JSON.parse(text)
  const gameState: GameState = parsed.gameState ? parsed.gameState : parsed
  if (!gameState || !gameState.scene || !gameState.entities) {
    throw new Error('Invalid save file format. Expected a valid Infinity World GameState.')
  }

  // Ensure scenes dictionary exists
  if (!gameState.scenes) gameState.scenes = {}
  if (gameState.scene) {
    gameState.scenes[gameState.scene.id] = gameState.scene
    gameState.scenes[gameState.scene.name.toLowerCase().trim()] = gameState.scene
  }

  const title = parsed.title || `Imported: ${gameState.campaignTitle || gameState.scene.name}`
  const saved = saveAdventure(gameState, title)
  return saved
}
