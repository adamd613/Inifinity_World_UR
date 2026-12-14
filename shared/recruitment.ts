/**
 * Infinity World — Party Recruitment & Camp Roster System (BG3-Style)
 *
 * Rules:
 * 1. Active Party limit: Maximum 4 members active on the tactical grid at any time.
 * 2. Combined Roster limit: Maximum 8 members total (active party + camp sanctuary companions) per adventure.
 * 3. Recruitment eligibility: Friendly or neutral NPCs. Higher likelihood for natural adventurers
 *    (mercenaries, rangers, wanderers, hedge mages, exiles) and NPCs the party has engaged with for a while.
 * 4. Story integrity: Immovable, story-critical NPCs (mayors, storekeepers, tavernkeepers, stationary guildmasters)
 *    politely decline recruitment to preserve the integrity of the world.
 * 5. Camp Swapping: At camp, players can freely swap active party members out for camp companions.
 */

import type { ArchetypeId, Disposition, Entity, GameState, NpcSpawn, RaceId } from './types.js'
import { createPartyMember, getStarterEquipmentForClass, generateRandomCompanionProfile } from './rules.js'

export const MAX_ACTIVE_PARTY = 4
export const MAX_COMBINED_ROSTER = 8

// Roles that are anchored to their location to keep the story and world functional
const STORY_CRITICAL_ROLES = [
  'mayor',
  'governor',
  'ruler',
  'king',
  'queen',
  'barkeep',
  'tavernkeeper',
  'shopkeeper',
  'merchant',
  'trader',
  'blacksmith',
  'forge-master',
  'armorer',
  'guildmaster',
  'high priest',
  'innkeeper',
  'warden of the gate',
  'archon',
  'overseer',
]

// Roles that are naturally inclined toward adventure, mercenary work, or wandering
const ADVENTUROUS_ROLES = [
  'mercenary',
  'scout',
  'ranger',
  'hunter',
  'tracker',
  'warrior',
  'sellsword',
  'adventurer',
  'wanderer',
  'hedge mage',
  'apprentice',
  'scholar',
  'acolyte',
  'cleric',
  'healer',
  'skirmisher',
  'rogue',
  'thief',
  'assassin',
  'monk',
  'paladin',
  'bard',
  'skald',
  'minstrel',
  'outcast',
  'exile',
  'veteran',
  'survivor',
  'bounty hunter',
  'vagabond',
  'traveler',
  'knight-errant',
  'hermit',
  'guide',
  'wayfarer',
  'nomad',
  'pilgrim',
  'druid',
  'sorcerer',
  'warlock',
  'shaman',
  'crusader',
  'champion',
  'gladiator',
  'zealot',
  'initiate',
  'seeker',
  'pathfinder',
  'warden',
  'sentinel',
  'mystic',
]

/**
 * Checks whether an NPC has an immovable, story-critical occupation that must not leave their post.
 */
export function isNpcStoryCritical(npc: { name: string; role?: string; description?: string }): {
  critical: boolean
  reason?: string
} {
  // Check only name and role so backstory mentions (e.g., "once served a king") do not block recruitment
  const text = `${npc.name} ${npc.role || ''}`.toLowerCase()
  for (const crit of STORY_CRITICAL_ROLES) {
    const regex = new RegExp(`\\b${crit}\\b`, 'i')
    if (regex.test(text)) {
      if (crit === 'barkeep' || crit === 'tavernkeeper' || crit === 'innkeeper') {
        return { critical: true, reason: 'Must remain to look after the tavern and patrons.' }
      }
      if (crit === 'shopkeeper' || crit === 'merchant' || crit === 'trader') {
        return { critical: true, reason: 'Must tend their market stall and trade caravan.' }
      }
      if (crit === 'blacksmith' || crit === 'forge-master' || crit === 'armorer') {
        return { critical: true, reason: 'Must keep the bellows lit and the forge roaring for the settlement.' }
      }
      if (crit === 'mayor' || crit === 'governor' || crit === 'ruler' || crit === 'king' || crit === 'queen') {
        return { critical: true, reason: 'Bound by oath and duty to lead and protect the civilian settlement.' }
      }
      return { critical: true, reason: 'Their responsibilities bind them to this post.' }
    }
  }
  return { critical: false }
}

/**
 * Checks whether an NPC has an adventurous disposition or occupation.
 */
export function isNpcAdventurous(npc: { name: string; role?: string; description?: string }): boolean {
  const text = `${npc.name} ${npc.role || ''} ${npc.description || ''}`.toLowerCase()
  return ADVENTUROUS_ROLES.some((role) => text.includes(role))
}

/**
 * All 8 canonical hero class archetypes supported in the system.
 */
export const ALL_ARCHETYPES: ArchetypeId[] = [
  'vanguard',
  'shadowblade',
  'arcanist',
  'warden',
  'ranger',
  'bard',
  'warlock',
  'monk',
]

/**
 * Deduces the most thematic Hero Archetype (Class) for an NPC based on their title and description.
 * If no keyword matches, balances the party with variance by selecting a class not yet in the active party.
 */
export function deduceArchetypeFromNpc(
  npc: { name: string; role?: string; description?: string },
  existingPartyArchetypes?: ArchetypeId[]
): ArchetypeId {
  const text = `${npc.name} ${npc.role || ''} ${npc.description || ''}`.toLowerCase()

  // 1. Ranger: scouts, navigators, hunters, archers, horizon pathfinders, trackers
  if (
    text.includes('ranger') ||
    text.includes('scout') ||
    text.includes('navigator') ||
    text.includes('horizon') ||
    text.includes('hunter') ||
    text.includes('archer') ||
    text.includes('tracker') ||
    text.includes('guide') ||
    text.includes('pathfinder') ||
    text.includes('wayfinder') ||
    text.includes('bow') ||
    text.includes('arrow')
  ) {
    return 'ranger'
  }

  // 2. Arcanist: mages, wizards, scholars, sages, alchemists, tinkerers
  if (
    text.includes('mage') ||
    text.includes('wizard') ||
    text.includes('scholar') ||
    text.includes('sorcerer') ||
    text.includes('arcanist') ||
    text.includes('apprentice') ||
    text.includes('mystic') ||
    text.includes('alchemist') ||
    text.includes('tinkerer') ||
    text.includes('sage') ||
    text.includes('enchanter')
  ) {
    return 'arcanist'
  }

  // 3. Warden: clerics, priests, healers, acolytes, templars, druids, shamans
  if (
    text.includes('cleric') ||
    text.includes('priest') ||
    text.includes('healer') ||
    text.includes('acolyte') ||
    text.includes('templar') ||
    text.includes('warden') ||
    text.includes('druid') ||
    text.includes('shaman') ||
    text.includes('hermit') ||
    text.includes('holy') ||
    text.includes('blessed')
  ) {
    return 'warden'
  }

  // 4. Shadowblade: rogues, thieves, smugglers, corsairs, pirates, duelist, scoundrel, quartermaster
  if (
    text.includes('rogue') ||
    text.includes('thief') ||
    text.includes('assassin') ||
    text.includes('shadow') ||
    text.includes('scoundrel') ||
    text.includes('smuggler') ||
    text.includes('corsair') ||
    text.includes('pirate') ||
    text.includes('duelist') ||
    text.includes('blade') ||
    text.includes('fencer') ||
    text.includes('quartermaster') ||
    text.includes('cutpurse') ||
    text.includes('infiltrator')
  ) {
    return 'shadowblade'
  }

  // 5. Bard: minstrels, skalds, poets, balladeers, jesters
  if (
    text.includes('bard') ||
    text.includes('minstrel') ||
    text.includes('skald') ||
    text.includes('balladeer') ||
    text.includes('poet') ||
    text.includes('singer') ||
    text.includes('troubadour') ||
    text.includes('jester')
  ) {
    return 'bard'
  }

  // 6. Monk: brawlers, martial artists, miners, deep-vein diggers, ascetics
  if (
    text.includes('monk') ||
    text.includes('martial') ||
    text.includes('ascetic') ||
    text.includes('brawler') ||
    text.includes('boxer') ||
    text.includes('fist') ||
    text.includes('miner') ||
    text.includes('deep-vein') ||
    text.includes('quarry')
  ) {
    return 'monk'
  }

  // 7. Warlock: occult, witches, fiend pacts, void, hex, necromancer
  if (
    text.includes('warlock') ||
    text.includes('occult') ||
    text.includes('witch') ||
    text.includes('fiend') ||
    text.includes('pact') ||
    text.includes('necromancer') ||
    text.includes('cultist') ||
    text.includes('void') ||
    text.includes('hex')
  ) {
    return 'warlock'
  }

  // 8. Vanguard: knights, soldiers, fighters, warriors, sentinels, bulwarks, guards
  if (
    text.includes('vanguard') ||
    text.includes('knight') ||
    text.includes('warrior') ||
    text.includes('fighter') ||
    text.includes('soldier') ||
    text.includes('guard') ||
    text.includes('champion') ||
    text.includes('gladiator') ||
    text.includes('berserker') ||
    text.includes('bulwark') ||
    text.includes('sentinel') ||
    text.includes('paladin') ||
    text.includes('ironvow') ||
    text.includes('shield') ||
    text.includes('sellsword') ||
    text.includes('mercenary')
  ) {
    return 'vanguard'
  }

  // Dynamic variance fallback:
  // Instead of defaulting everyone to Vanguard, choose an archetype that is NOT currently
  // represented in the party so every new companion adds strategic variety!
  const pool =
    existingPartyArchetypes && existingPartyArchetypes.length > 0
      ? ALL_ARCHETYPES.filter((a) => !existingPartyArchetypes.includes(a))
      : ALL_ARCHETYPES
  const candidates = pool.length > 0 ? pool : ALL_ARCHETYPES

  let hash = 0
  for (let i = 0; i < npc.name.length; i++) {
    hash = (hash << 5) - hash + npc.name.charCodeAt(i)
    hash |= 0
  }
  return candidates[Math.abs(hash) % candidates.length]
}

/**
 * Deduces Race for an NPC or falls back to human.
 */
export function deduceRaceFromNpc(npc: { name: string; role?: string; description?: string }): RaceId {
  const text = `${npc.name} ${npc.role || ''} ${npc.description || ''}`.toLowerCase()
  if (text.includes('elf') || text.includes('elven')) return 'elf'
  if (text.includes('dwarf') || text.includes('dwarven')) return 'dwarf'
  if (text.includes('halfling') || text.includes('hin')) return 'halfling'
  if (text.includes('tiefling') || text.includes('hellborn')) return 'tiefling'
  if (text.includes('dragonborn') || text.includes('draconic')) return 'dragonborn'
  if (text.includes('orc') || text.includes('half-orc')) return 'orc'
  if (text.includes('gnome') || text.includes('gnomish')) return 'gnome'
  return 'human'
}

export type RecruitmentNarrativeTrigger = 'helped_out' | 'threat_survival' | 'high_rapport' | 'player_requested'

export interface RecruitmentCheckResult {
  eligible: boolean
  canJoinImmediately: boolean
  goesToCamp: boolean
  reason?: string
  highLikelihood: boolean
  interactionCount: number
  /**
   * Whether a recruitment dialogue option should be proactively presented to the player.
   * False on casual first meetings so players aren't spammed with recruitment options.
   * True only when naturally motivated: helped them out, warning of an upcoming threat, or high rapport.
   */
  proactiveOffer: boolean
  narrativeTrigger?: RecruitmentNarrativeTrigger | null
  narrativeReason?: string
  narrativeHook?: string
}

/**
 * Evaluates whether the party has helped an NPC, resolved local threats, or completed relevant quests.
 */
export function hasPartyHelpedNpc(
  state: GameState,
  npc: { id?: string; name: string; role?: string; description?: string; dialogue?: string }
): { helped: boolean; reason?: string } {
  const cleanName = npc.name.toLowerCase().replace(/^the\s+/, '').trim()
  const text = `${npc.name} ${npc.role || ''} ${npc.description || ''} ${npc.dialogue || ''}`.toLowerCase()

  // 1. Explicit tracked assistance in npcInteractions or flags
  if (
    (npc.id && state.npcInteractions?.[`helped_${npc.id}`]) ||
    state.npcInteractions?.[`helped_${cleanName}`] ||
    (npc as any).helpedByParty
  ) {
    return { helped: true, reason: 'The party directly aided or assisted them in their time of need.' }
  }

  // 2. Slain hostiles in current scene or campaign (party fought off monsters menacing this area / NPC)
  const deadFoesInScene = Object.values(state.entities).filter((e) => e.faction === 'enemy' && e.hp <= 0)
  const hasSlainFoes = deadFoesInScene.length > 0 || (state.slain && state.slain.length > 0)
  if (hasSlainFoes) {
    const npcInCurrentScene =
      (npc.id && state.entities[npc.id]) ||
      Object.values(state.entities).some((e) => e.name.toLowerCase().includes(cleanName))
    if (npcInCurrentScene) {
      return {
        helped: true,
        reason: 'The party eliminated dangerous hostiles and cleared out threats menacing this location.',
      }
    }
  }

  // 3. Completed quests in the adventure
  if (state.quests && state.quests.length > 0) {
    const completedQuests = state.quests.filter((q) => q.status === 'done')
    // Quest directly involving NPC or area
    const matchingQuest = completedQuests.find((q) => {
      const qText = `${q.title} ${q.description || ''} ${q.note || ''} ${q.location || ''}`.toLowerCase()
      return qText.includes(cleanName) || (state.scene?.name && qText.includes(state.scene.name.toLowerCase()))
    })
    if (matchingQuest) {
      return {
        helped: true,
        reason: `The party completed the quest "${matchingQuest.title}" which resolved their pressing troubles.`,
      }
    }
    // If the party has completed at least 1 quest overall and spoken with this NPC before
    const interactionCount =
      (npc.id && state.npcInteractions?.[npc.id]) ||
      state.npcInteractions?.[npc.name] ||
      state.npcInteractions?.[cleanName] ||
      0
    if (completedQuests.length > 0 && interactionCount >= 1) {
      return {
        helped: true,
        reason: 'The party is recognized as proven heroes who resolved quest crises across the realm.',
      }
    }
  }

  // 4. Inherent textual cues indicating rescue or salvation
  const rescueKeywords = ['saved', 'rescued', 'grateful', 'thank you', 'indebted', 'freed', 'cured', 'relieved']
  if (rescueKeywords.some((w) => text.includes(w))) {
    return {
      helped: true,
      reason: "They are visibly grateful for the party's intervention and rescue.",
    }
  }

  return { helped: false }
}

/**
 * Evaluates whether an NPC is warning of an impending threat and fears being left behind alone.
 */
export function isNpcFacingImpendingThreat(
  state: GameState,
  npc: { id?: string; name: string; role?: string; description?: string; dialogue?: string }
): { facingThreat: boolean; threatContext?: string } {
  const text = `${npc.name} ${npc.role || ''} ${npc.description || ''} ${npc.dialogue || ''}`.toLowerCase()

  // 1. Warning & Threat Keywords
  const threatKeywords = [
    'warn',
    'warning',
    'threat',
    'peril',
    'danger',
    'beware',
    'watch out',
    'horrors',
    'lurking',
    'beast',
    'monster',
    'fiend',
    'curse',
    'abomination',
    'patrols',
    'ambush',
    'ruin',
    'slaughter',
    'terrors',
  ]
  const hasThreatWarning = threatKeywords.some((kw) => text.includes(kw))

  // 2. Survival & Desperation Keywords (not wanting to be left behind)
  const survivalKeywords = [
    'survivor',
    'refugee',
    'stranded',
    'lost',
    'escaped',
    'captive',
    'prisoner',
    'hiding',
    'trapped',
    'alone',
    'desperate',
    "won't survive",
    "don't leave",
    'left behind',
    'leave me behind',
    'take me with you',
    'take me',
    'abandon',
    'die here',
    'frightened',
    'terrified',
  ]
  const hasSurvivalDesperation = survivalKeywords.some((kw) => text.includes(kw))

  // 3. Environmental Hazard / Active Hostiles
  const perilousThemes = [
    'crypt',
    'dungeon',
    'catacombs',
    'cavern',
    'ruins',
    'volcano',
    'glacier',
    'abyssal',
    'swamp',
    'space',
  ]
  const currentTheme = (state.scene?.theme || '').toLowerCase()
  const isDangerousEnvironment = perilousThemes.some((t) => currentTheme.includes(t))
  const hasActiveHostiles = Object.values(state.entities).some((e) => e.faction === 'enemy' && e.hp > 0)

  // Condition A: Explicit warning + survival desperation
  if (hasThreatWarning && hasSurvivalDesperation) {
    return {
      facingThreat: true,
      threatContext: 'They are actively warning of deadly horrors ahead and pleading not to be left behind alone.',
    }
  }

  // Condition B: Survivor / Refugee / Escaped / Stranded in any dangerous environment or with active hostiles
  if (hasSurvivalDesperation && (isDangerousEnvironment || hasActiveHostiles)) {
    return {
      facingThreat: true,
      threatContext: 'They are a lone survivor stranded in perilous territory, dreading being left behind.',
    }
  }

  // Condition C: Warning of threats in a dangerous environment
  if (hasThreatWarning && isDangerousEnvironment) {
    return {
      facingThreat: true,
      threatContext: `They are warning of imminent perils lurking in the ${currentTheme || 'region'} and seek safety in numbers.`,
    }
  }

  return { facingThreat: false }
}

/**
 * Evaluates whether an NPC can be recruited into the party or camp sanctuary.
 */
export function canOfferRecruitment(
  state: GameState,
  npc: { id?: string; name: string; role?: string; description?: string; dialogue?: string; disposition?: Disposition },
  options?: { isRecruitExecution?: boolean; playerInitiated?: boolean }
): RecruitmentCheckResult {
  const campIds = state.campPartyIds || []
  const combinedTotal = state.partyIds.length + campIds.length
  const cleanName = npc.name.toLowerCase().replace(/^the\s+/, '').trim()

  // Check if already in active party or camp
  const alreadyInRoster =
    state.partyIds.some((pid) => {
      const e = state.entities[pid]
      if (!e) return false
      const eClean = e.name.toLowerCase().replace(/^the\s+/, '').trim()
      return eClean === cleanName || e.id === npc.id
    }) ||
    campIds.some((cid) => {
      const e = state.entities[cid]
      if (!e) return false
      const eClean = e.name.toLowerCase().replace(/^the\s+/, '').trim()
      return eClean === cleanName || e.id === npc.id
    })

  if (alreadyInRoster) {
    return {
      eligible: false,
      canJoinImmediately: false,
      goesToCamp: false,
      reason: `${npc.name} is already a member of your company!`,
      highLikelihood: false,
      interactionCount: 0,
      proactiveOffer: false,
      narrativeTrigger: null,
    }
  }

  // Combatants / Hostiles cannot be recruited
  if (npc.disposition === 'hostile') {
    return {
      eligible: false,
      canJoinImmediately: false,
      goesToCamp: false,
      reason: `${npc.name} is openly hostile and will not join your cause!`,
      highLikelihood: false,
      interactionCount: 0,
      proactiveOffer: false,
      narrativeTrigger: null,
    }
  }

  // Combined adventure roster limit (Max 8)
  if (combinedTotal >= MAX_COMBINED_ROSTER) {
    return {
      eligible: false,
      canJoinImmediately: false,
      goesToCamp: false,
      reason: `Your company and campsite are at maximum capacity (8/8 companions). You cannot recruit any more members this adventure.`,
      highLikelihood: false,
      interactionCount: 0,
      proactiveOffer: false,
      narrativeTrigger: null,
    }
  }

  // Story integrity check
  const storyCheck = isNpcStoryCritical(npc)
  if (storyCheck.critical) {
    return {
      eligible: false,
      canJoinImmediately: false,
      goesToCamp: false,
      reason: `${npc.name} cannot abandon their post: ${storyCheck.reason}`,
      highLikelihood: false,
      interactionCount: 0,
      proactiveOffer: false,
      narrativeTrigger: null,
    }
  }

  // Track engagement history
  const interactionCount =
    (npc.id && state.npcInteractions?.[npc.id]) ||
    state.npcInteractions?.[npc.name] ||
    state.npcInteractions?.[cleanName] ||
    state.npcInteractions?.[npc.name.toLowerCase().trim()] ||
    0

  const adventurous = isNpcAdventurous(npc)
  const isExecution = !!options?.isRecruitExecution
  // Higher likelihood for adventurous roles, engaged NPCs, or explicit recruitment execution
  const highLikelihood = adventurous || interactionCount >= 2 || isExecution

  // If neutral and zero engagement and not adventurous (unless explicitly executing agreed recruitment)
  if (!isExecution && npc.disposition === 'neutral' && !adventurous && interactionCount < 1) {
    return {
      eligible: false,
      canJoinImmediately: false,
      goesToCamp: false,
      reason: `${npc.name} barely knows your party yet. Speak with them further before proposing fellowship.`,
      highLikelihood: false,
      interactionCount,
      proactiveOffer: false,
      narrativeTrigger: null,
    }
  }

  const canJoinImmediately = state.partyIds.length < MAX_ACTIVE_PARTY
  const goesToCamp = !canJoinImmediately

  // Evaluate natural narrative motivations for proactive recruitment
  const helpCheck = hasPartyHelpedNpc(state, npc)
  const threatCheck = isNpcFacingImpendingThreat(state, npc)
  const isHighRapport = interactionCount >= (adventurous ? 2 : 3)

  let proactiveOffer = false
  let narrativeTrigger: RecruitmentNarrativeTrigger | null = null
  let narrativeReason: string | undefined = undefined
  let narrativeHook: string | undefined = undefined

  if (isExecution || options?.playerInitiated) {
    proactiveOffer = true
    narrativeTrigger = 'player_requested'
    narrativeReason = 'Recruitment was explicitly initiated or requested by the player.'
  } else if (helpCheck.helped) {
    proactiveOffer = true
    narrativeTrigger = 'helped_out'
    narrativeReason = helpCheck.reason
    narrativeHook = `The party has helped ${npc.name} out (${helpCheck.reason}). Inspired by their valor or indebted to them, they offer their companionship on the road.`
  } else if (threatCheck.facingThreat) {
    proactiveOffer = true
    narrativeTrigger = 'threat_survival'
    narrativeReason = threatCheck.threatContext
    narrativeHook = `${npc.name} is terrified of the upcoming threats (${threatCheck.threatContext}) and desperately does not want to be left behind alone in this dangerous place! They warn the party of the perils ahead and offer to band together for mutual survival.`
  } else if (isHighRapport) {
    proactiveOffer = true
    narrativeTrigger = 'high_rapport'
    narrativeReason = `Established deep rapport across ${interactionCount} conversational exchanges.`
    narrativeHook = `Having conversed multiple times and built genuine trust and mutual respect, ${npc.name} is open to joining fellowship on the road.`
  }

  return {
    eligible: true,
    canJoinImmediately,
    goesToCamp,
    highLikelihood,
    interactionCount,
    proactiveOffer,
    narrativeTrigger,
    narrativeReason,
    narrativeHook,
  }
}

/**
 * Converts an NPC or NpcSpawn into a full playable Hero Entity.
 * Respects DM-specified archetype, race, or role overrides, or falls back to
 * smart keyword deduction and balanced party composition.
 */
export function convertNpcToCompanion(
  npc: Entity | NpcSpawn,
  partyLevel = 1,
  overrides?: {
    archetype?: ArchetypeId
    race?: RaceId
    role?: string
    existingPartyArchetypes?: ArchetypeId[]
    partyXp?: number
  }
): Entity {
  const archetype = overrides?.archetype || deduceArchetypeFromNpc(npc, overrides?.existingPartyArchetypes)
  const race = overrides?.race || deduceRaceFromNpc(npc)
  const heroId = npc.id.startsWith('hero_') ? npc.id : `hero_recruited_${npc.id}_${Date.now().toString(36)}`

  // Generate companion bio and personality profile
  const profile = generateRandomCompanionProfile(archetype, race)
  const roleText = overrides?.role || npc.role || `${archetype.charAt(0).toUpperCase() + archetype.slice(1)} Ally`
  const bio = npc.lore || npc.description || profile.bio

  const companion = createPartyMember(archetype, npc.name, heroId, false, {
    race,
    level: Math.max(1, partyLevel),
    xp: overrides?.partyXp,
    bio,
    appearance: (npc as any).appearance || undefined,
  })

  companion.role = roleText
  companion.description = npc.description || `A recruited traveling companion (${roleText}).`
  companion.faction = 'party'
  companion.isNpc = false
  companion.color = npc.color || companion.color || '#3b82f6'

  // Equip appropriate starter weapons and armor
  const starterGear = getStarterEquipmentForClass(archetype)
  companion.equipment = {
    ...starterGear.equipped,
  }

  return companion
}

export const COMPANY_TITLES = new Set([
  'captain',
  'quartermaster',
  'prospector',
  'brother',
  'sister',
  'father',
  'mother',
  'lord',
  'lady',
  'master',
  'mistress',
  'the',
  'sir',
  'dame',
])

/**
 * Checks whether an NPC name or persona is already part of the fellowship
 * (either currently in the active 4-hero party or resting at camp).
 *
 * Handles both full names and first names (e.g. "Zarith" matching "Zarith Ashscale"),
 * preventing accidental duplicate companion recruitment when a character acts or speaks.
 */
export function isNameAlreadyInCompany(rawName: string, state: GameState): boolean {
  const clean = rawName
    .toLowerCase()
    .replace(/[*_~`#[\]()!✦]/g, '')
    .replace(/^the\s+/, '')
    .trim()
  if (!clean || clean.length < 2) return false

  const allCompany = [...(state.partyIds || []), ...(state.campPartyIds || [])]
    .map((id) => state.entities?.[id])
    .filter((e): e is Entity => Boolean(e))

  const cleanTokens = clean.split(/\s+/).filter((t) => !COMPANY_TITLES.has(t))

  return allCompany.some((m) => {
    const mClean = m.name.toLowerCase().replace(/[*_~`#[\]()!✦]/g, '').replace(/^the\s+/, '').trim()
    if (mClean === clean) return true

    const mTokens = mClean.split(/\s+/).filter((t) => !COMPANY_TITLES.has(t))

    // 1. If both have multiple words, compare full clean names
    if (cleanTokens.length > 1 && mTokens.length > 1) {
      if (mClean === clean) return true
      if (mClean.startsWith(clean + ' ') || mClean.endsWith(' ' + clean)) return true
      if (clean.startsWith(mClean + ' ') || clean.endsWith(' ' + mClean)) return true
      return false
    }

    // 2. If one of them is a single word (e.g. "Zarith" vs "Zarith Ashscale", or "Vane" vs "Captain Vane"):
    if (cleanTokens.length === 1 && mTokens.length >= 1) {
      const single = cleanTokens[0]
      if (single.length >= 3 && (mTokens[0] === single || mTokens[mTokens.length - 1] === single)) {
        return true
      }
    }
    if (mTokens.length === 1 && cleanTokens.length >= 1) {
      const single = mTokens[0]
      if (single.length >= 3 && (cleanTokens[0] === single || cleanTokens[cleanTokens.length - 1] === single)) {
        return true
      }
    }

    // 3. Substring with boundary
    if (mClean.startsWith(clean + ' ') || mClean.endsWith(' ' + clean)) return true
    if (clean.startsWith(mClean + ' ') || clean.endsWith(' ' + mClean)) return true

    return false
  })
}

/**
 * Returns true if the player's action text or option tag clearly expresses intent
 * to recruit or invite an NPC into the party/company.
 */
export function isRecruitmentPlayerIntent(text: string, tag?: string): boolean {
  const combinedTag = (tag || '').trim()
  if (
    combinedTag &&
    /\b(?:recruit|enlist|offer\s+fellowship|invite)\b/i.test(combinedTag)
  ) {
    return true
  }

  const msg = (text || '').trim()
  if (!msg) return false

  return (
    /\[(?:Recruit|Invite|Offer\s+Fellowship|Enlist|Accept\s+(?:Companion|Follower|Offer|Ally))[^\]]*\]/i.test(msg) ||
    /\b(?:recruit|recruiting|enlist|enlisting)\b/i.test(msg) ||
    /\b(?:join|joining)\s+(?:our|my|the|your|us|me)\b/i.test(msg) ||
    /\b(?:come\s+with|come\s+along|travel\s+with|travel\s+alongside|fight\s+with|fight\s+alongside|stand\s+with|adventure\s+with|venture\s+with|journey\s+with|tag\s+along|band\s+together|team\s+up|accompany)\b/i.test(
      msg
    ) ||
    /\b(?:welcome|invite|hire|take)\s+(?:you|them|him|her|[A-Z][a-z]+)\s+(?:with\s+us|along|into\s+(?:the|our|my)\s+(?:party|company|fellowship)|as\s+(?:a|our)\s+(?:companion|ally|guide))\b/i.test(
      msg
    ) ||
    /\b(?:ask|convince|persuade|invite|offer)\b[^.!?\n]{0,45}\b(?:to\s+join|to\s+accompany|a\s+place\s+in\s+(?:the|our|my)\s+(?:party|company|fellowship))\b/i.test(
      msg
    ) ||
    /\baccept\s+(?:your|their|his|her|the)\s+(?:offer|company|companionship|allegiance|service|aid)\b/i.test(msg) ||
    /\bcount\s+me\s+in\b/i.test(msg)
  )
}

/**
 * Returns true when an actual living non-party NPC in the current entities or scene
 * matches `rawName` cleanly (preventing partial-name false collisions with existing party members).
 */
export function hasDistinctNonPartyNpc(rawName: string, state: GameState): boolean {
  const clean = rawName
    .toLowerCase()
    .replace(/[*_~`#[\]()!✦]/g, '')
    .replace(/^the\s+/, '')
    .trim()
  if (!clean || clean.length < 2) return false

  const companyIds = new Set([...(state.partyIds || []), ...(state.campPartyIds || [])])
  const matchesNpc = (name: string, id: string, alive: boolean): boolean => {
    if (!alive || companyIds.has(id)) return false
    const nClean = name.toLowerCase().replace(/[*_~`#[\]()!✦]/g, '').replace(/^the\s+/, '').trim()
    if (!nClean) return false
    if (nClean === clean || id.toLowerCase() === clean) return true
    const nTokens = nClean.split(/\s+/).filter((t) => !COMPANY_TITLES.has(t) && t.length >= 3)
    const cTokens = clean.split(/\s+/).filter((t) => !COMPANY_TITLES.has(t) && t.length >= 3)
    return nTokens.length > 0 && cTokens.length === 1 && nTokens.includes(cTokens[0])
  }

  for (const e of Object.values(state.entities || {})) {
    if (e.faction === 'party') continue
    if (matchesNpc(e.name, e.id, e.hp > 0 && e.disposition !== 'hostile')) return true
  }
  for (const sn of state.scene?.npcs || []) {
    if (matchesNpc(sn.name, sn.id, sn.disposition !== 'hostile')) return true
  }
  return false
}

/**
 * Scans the fellowship (party and camp) and removes any accidental duplicate clones
 * that share a name or persona with an existing player character or earlier recruited companion.
 */
export function removeDuplicateCompanyMembers(state: GameState): boolean {
  if (!state.partyIds) return false
  const allIds = [...state.partyIds, ...(state.campPartyIds || [])]
  const toRemove = new Set<string>()

  for (let i = 0; i < allIds.length; i++) {
    const idA = allIds[i]
    const eA = state.entities?.[idA]
    if (!eA || toRemove.has(idA)) continue

    const nameA = eA.name.toLowerCase().replace(/[*_~`#[\]()!✦]/g, '').replace(/^the\s+/, '').trim()
    const tokensA = nameA.split(/\s+/).filter((t) => !COMPANY_TITLES.has(t))

    for (let j = i + 1; j < allIds.length; j++) {
      const idB = allIds[j]
      const eB = state.entities?.[idB]
      if (!eB || toRemove.has(idB)) continue

      const nameB = eB.name.toLowerCase().replace(/[*_~`#[\]()!✦]/g, '').replace(/^the\s+/, '').trim()
      const tokensB = nameB.split(/\s+/).filter((t) => !COMPANY_TITLES.has(t))

      let isDuplicate = false
      if (nameA === nameB) {
        isDuplicate = true
      } else if (tokensA.length === 1 && tokensB.length >= 1) {
        if (tokensA[0].length >= 3 && (tokensB[0] === tokensA[0] || tokensB[tokensB.length - 1] === tokensA[0])) {
          isDuplicate = true
        }
      } else if (tokensB.length === 1 && tokensA.length >= 1) {
        if (tokensB[0].length >= 3 && (tokensA[0] === tokensB[0] || tokensA[tokensA.length - 1] === tokensB[0])) {
          isDuplicate = true
        }
      }

      if (isDuplicate) {
        // One of them is a duplicate. Keep the original player hero or earlier recruited companion.
        const isAClone = eA.id.includes('recruited') || !eA.isPlayer
        const isBClone = eB.id.includes('recruited') || !eB.isPlayer
        if (isBClone && (!isAClone || eB.name.length <= eA.name.length)) {
          toRemove.add(idB)
        } else if (isAClone) {
          toRemove.add(idA)
          break
        }
      }
    }
  }

  if (toRemove.size > 0) {
    for (const remId of toRemove) {
      state.partyIds = state.partyIds.filter((pid) => pid !== remId)
      if (state.campPartyIds) {
        state.campPartyIds = state.campPartyIds.filter((cid) => cid !== remId)
      }
      if (state.partyGroups) {
        delete state.partyGroups[remId]
      }
      if (state.combat?.order) {
        state.combat.order = state.combat.order.filter((oid) => oid !== remId)
      }
      delete state.entities[remId]
    }
    return true
  }
  return false
}
