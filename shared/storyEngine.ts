/**
 * Infinite AI Story Engine & Living Party Helpers
 * Manages the hidden 3-act CampaignArc spine, dynamic faction reputation,
 * recurring NPC memory, companion approval tiers, class/race/origin dialogue tags,
 * and contextual party banter. 100% deterministic & Node-headless safe.
 */

import type {
  ApprovalTier,
  CampaignArc,
  CampaignBeat,
  Effect,
  Entity,
  FactionStanding,
  FactionTier,
  GameState,
  RecurringNpcMemory,
  Theme,
} from './types.js'
import { ARCHETYPES, RACES } from './rules.js'
import { getOrigin } from './origins.js'

export function computeFactionTier(reputation: number): FactionTier {
  if (reputation <= -50) return 'Hostile'
  if (reputation <= -15) return 'Unfriendly'
  if (reputation < 20) return 'Neutral'
  if (reputation < 55) return 'Friendly'
  return 'Allied'
}

export function computeApprovalTier(score: number): ApprovalTier {
  if (score <= -40) return 'Rival'
  if (score <= -10) return 'Cold'
  if (score < 15) return 'Neutral'
  if (score < 45) return 'Warm'
  if (score < 75) return 'Trusted'
  return 'Devoted'
}

function slugifyKey(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'faction'
}

/**
 * Deterministically seeds a grounded 3-act narrative campaign spine derived directly
 * from the campaign's premise, title, and starting theme.
 */
export function seedCampaignArcFromPremise(
  premise: string,
  title: string,
  theme: Theme
): CampaignArc {
  const cleanPremise = (premise || '').trim()
  const cleanTitle = (title || 'Uncharted Frontier').trim()

  // Extract a grounded conflict phrase directly from the premise without injecting cosmic cliches
  const lower = cleanPremise.toLowerCase()
  let threatSummary = `A mounting local crisis gripping the region around ${cleanTitle}`
  if (/cult|ritual|blood|lich|necromanc|undead|crypt|vampire|sanguine/.test(lower)) {
    threatSummary = 'A secret cabal or sovereign undead force tightening its hold from hidden sanctuaries'
  } else if (/pirate|corsair|sea|kraken|harbor|ship|smuggler|island|ocean/.test(lower)) {
    threatSummary = 'Lawless sea-raiders and cursed maritime relics threatening the shipping lanes'
  } else if (/syndicate|heist|guild|guard|mafia|cartel|mayor|city|cyber|corp|neon/.test(lower)) {
    threatSummary = 'A ruthless syndicate and corrupt power brokers fighting over street and vault control'
  } else if (/dragon|wyrm|goblin|raider|siege|bandit|orc|warlord|volcano/.test(lower)) {
    threatSummary = 'A predatory warband and entrenched stronghold unsettling the frontier'
  } else if (/steam|clockwork|aether|foundry|airship|sky|automaton/.test(lower)) {
    threatSummary = 'Rogue foundry magnates tampering with volatile aether engines above the city'
  } else if (/curse|blight|hag|forest|swamp|corruption|rot/.test(lower)) {
    threatSummary = 'A spreading territorial blight twisting the wilds and driving beasts into villages'
  } else if (/void|astral|star|warp|space|station|mind\s*flayer/.test(lower)) {
    threatSummary = 'A hostile planar incursion and psionic command nexus'
  }

  const snippet = cleanPremise.length > 110 ? `${cleanPremise.slice(0, 107)}...` : cleanPremise

  const beats: CampaignBeat[] = [
    {
      id: 'beat_act1_lead',
      act: 1,
      title: 'Initial Foothold & First Leads',
      summary: snippet
        ? `Uncover the truth behind "${cleanTitle}": ${snippet}`
        : `Investigate local rumors, forge alliances, and uncover the opening trail in ${cleanThemeLabel(theme)}.`,
      status: 'active',
    },
    {
      id: 'beat_act2_machinations',
      act: 2,
      title: 'Web of Alliances & Hidden Rivals',
      summary: `Confront the lieutenants, rival factions, and hidden stronghold fueling ${threatSummary.toLowerCase()}.`,
      status: 'upcoming',
    },
    {
      id: 'beat_act3_reckoning',
      act: 3,
      title: 'The Decisive Reckoning',
      summary: `Storm the heart of power behind ${cleanTitle} and decide the lasting fate of its people.`,
      status: 'upcoming',
    },
  ]

  return {
    act: 1,
    title: cleanTitle,
    overarchingThreat: threatSummary,
    beats,
    worldConsequences: [],
  }
}

function cleanThemeLabel(theme: Theme): string {
  return (theme || 'frontier').replace(/_/g, ' ')
}

export function ensureStoryState(state: GameState): void {
  if (!state.campaignArc) {
    state.campaignArc = seedCampaignArcFromPremise(
      state.premise,
      state.campaignTitle,
      state.scene?.theme || 'ruins'
    )
  }
  if (!state.factions) state.factions = {}
  if (!state.recurringNpcs) state.recurringNpcs = {}
  if (!state.companionApproval) state.companionApproval = {}

  const rosterIds = [...(state.partyIds || []), ...(state.campPartyIds || [])]
  for (const cid of rosterIds) {
    const ent = state.entities?.[cid]
    if (!ent || ent.isPlayer || cid === state.leaderId) continue
    if (!state.companionApproval[cid]) {
      state.companionApproval[cid] = {
        entityId: cid,
        score: 10,
        tier: computeApprovalTier(10),
        recentReason: 'Fellow traveler on the road ahead.',
      }
    }
  }
}

export function applyFactionReputation(
  state: GameState,
  factionName: string,
  delta: number,
  reason: string
): { line: string; standing: FactionStanding } {
  ensureStoryState(state)
  const cleanName = (factionName || 'Local Realm').trim()
  const key = slugifyKey(cleanName)
  const existing = state.factions![key] || {
    id: key,
    name: cleanName,
    reputation: 0,
    tier: 'Neutral' as FactionTier,
    notes: [],
  }

  const nextRep = Math.max(-100, Math.min(100, Math.round(existing.reputation + delta)))
  const nextTier = computeFactionTier(nextRep)
  const notes = [...existing.notes]
  if (reason?.trim()) {
    notes.push(`${delta >= 0 ? '+' : ''}${Math.round(delta)}: ${reason.trim()}`)
  }
  const standing: FactionStanding = {
    id: key,
    name: existing.name || cleanName,
    reputation: nextRep,
    tier: nextTier,
    notes: notes.slice(-6),
  }
  state.factions![key] = standing

  const sign = delta >= 0 ? `+${Math.round(delta)}` : `${Math.round(delta)}`
  const line = `🏛️ **${standing.name}** reputation ${sign} → **${standing.tier}** (${standing.reputation})${reason ? ` — ${reason}` : ''}`
  return { line, standing }
}

export function applyCompanionApproval(
  state: GameState,
  targetRef: string,
  delta: number,
  reason: string
): {
  line: string
  entityId: string
  companionName: string
  delta: number
  approval: CompanionApprovalResult
} | null {
  ensureStoryState(state)
  const refLower = (targetRef || '').toLowerCase().trim()
  const rosterIds = [...(state.partyIds || []), ...(state.campPartyIds || [])]

  // Match companion by exact ID or name/first-name (never apply approval onto the player avatar)
  let comp: Entity | undefined
  for (const cid of rosterIds) {
    const ent = state.entities?.[cid]
    if (!ent || ent.isPlayer || cid === state.leaderId) continue
    const eName = (ent.name || '').toLowerCase().trim()
    if (
      cid.toLowerCase() === refLower ||
      eName === refLower ||
      (refLower.length >= 3 && (eName.includes(refLower) || refLower.includes(eName.split(/\s+/)[0])))
    ) {
      comp = ent
      break
    }
  }
  if (!comp) return null

  const prev = state.companionApproval![comp.id] || {
    entityId: comp.id,
    score: 10,
    tier: computeApprovalTier(10),
  }
  const roundedDelta = Math.round(delta)
  const nextScore = Math.max(-100, Math.min(100, prev.score + roundedDelta))
  const nextTier = computeApprovalTier(nextScore)
  const updated: CompanionApprovalResult = {
    entityId: comp.id,
    score: nextScore,
    tier: nextTier,
    recentReason: reason?.trim() || prev.recentReason,
  }
  state.companionApproval![comp.id] = updated

  const verb = roundedDelta >= 0 ? 'approves' : 'disapproves'
  const icon = roundedDelta >= 0 ? '💛' : '💔'
  const line = `${icon} **${comp.name} ${verb}** (${roundedDelta >= 0 ? '+' : ''}${roundedDelta} → ${nextTier})${reason ? `: ${reason}` : ''}`
  return {
    line,
    entityId: comp.id,
    companionName: comp.name,
    delta: roundedDelta,
    approval: updated,
  }
}

type CompanionApprovalResult = NonNullable<GameState['companionApproval']>[string]

export function applyStoryBeat(
  state: GameState,
  fx: Extract<Effect, { type: 'story_beat' }>
): string {
  ensureStoryState(state)
  const arc = state.campaignArc!
  const summary = (fx.summary || '').trim()

  if (fx.action === 'advance_act') {
    const nextAct = Math.min(3, Math.max(1, arc.act + 1)) as 1 | 2 | 3
    // Resolve previous active beat and activate next act's beat
    for (const b of arc.beats) {
      if (b.act < nextAct && b.status !== 'resolved') {
        b.status = 'resolved'
        b.resolvedNote = b.resolvedNote || summary || 'Chapter concluded.'
      } else if (b.act === nextAct && b.status === 'upcoming') {
        b.status = 'active'
      }
    }
    arc.act = nextAct
    if (summary) {
      arc.worldConsequences.push({
        id: `cons_${Date.now().toString(36)}_${arc.worldConsequences.length}`,
        summary,
        sceneName: state.scene?.name,
        ts: Date.now(),
      })
    }
    return `📖 **Campaign Chapter — Act ${arc.act} Begins!** ${summary || fx.title || ''}`.trim()
  }

  if (fx.action === 'resolve_beat') {
    const targetTitle = (fx.title || '').toLowerCase().trim()
    let matched = arc.beats.find(
      (b) =>
        b.status === 'active' ||
        (targetTitle && b.title.toLowerCase().includes(targetTitle))
    )
    if (!matched) {
      matched = arc.beats.find((b) => b.status === 'upcoming')
    }
    if (matched) {
      matched.status = 'resolved'
      matched.resolvedNote = summary || matched.summary
    }
    const nextUpcoming = arc.beats.find((b) => b.status === 'upcoming')
    if (nextUpcoming) {
      nextUpcoming.status = 'active'
      if (nextUpcoming.act > arc.act) arc.act = nextUpcoming.act
    }
    if (summary) {
      arc.worldConsequences.push({
        id: `cons_${Date.now().toString(36)}_${arc.worldConsequences.length}`,
        summary,
        sceneName: state.scene?.name,
        ts: Date.now(),
      })
    }
    return `📜 **Story Milestone Resolved:** ${matched?.title || fx.title || 'Chapter Beat'}${summary ? ` — ${summary}` : ''}`
  }

  if (fx.action === 'set_twist') {
    arc.currentTwist = summary || fx.title || arc.currentTwist
    if (summary) {
      arc.worldConsequences.push({
        id: `cons_${Date.now().toString(36)}_${arc.worldConsequences.length}`,
        summary: `Plot Twist: ${summary}`,
        sceneName: state.scene?.name,
        ts: Date.now(),
      })
    }
    return `🌒 **A Twist Unfolds:** ${summary}`
  }

  if (fx.action === 'track_npc') {
    const npcName = (fx.npcName || fx.title || '').trim()
    if (npcName) {
      const key = slugifyKey(npcName)
      const prev = state.recurringNpcs![key]
      const slainLower = (state.slain || []).map((s) => s.toLowerCase())
      const isAlreadyDead = slainLower.some((s) => s.includes(npcName.toLowerCase()))
      state.recurringNpcs![key] = {
        id: key,
        name: prev?.name || npcName,
        role: fx.npcRole || prev?.role,
        lastSeenScene: state.scene?.name || prev?.lastSeenScene,
        attitude: fx.npcAttitude || prev?.attitude || 'neutral',
        summary: summary || prev?.summary || 'Encountered on the trail.',
        alive: isAlreadyDead ? false : prev ? prev.alive : true,
      }
      return `👤 **Contact Remembered — ${npcName}:** ${summary || 'Recorded in World Chronicle.'}`
    }
  }

  // Default: add_consequence
  if (summary) {
    arc.worldConsequences.push({
      id: `cons_${Date.now().toString(36)}_${arc.worldConsequences.length}`,
      summary,
      sceneName: state.scene?.name,
      ts: Date.now(),
    })
  }
  return `🌍 **World Consequence:** ${summary}`
}

export function markRecurringNpcSlain(state: GameState, name: string): void {
  if (!state.recurringNpcs || !name) return
  const clean = name.toLowerCase().trim()
  for (const mem of Object.values(state.recurringNpcs)) {
    if (mem.name.toLowerCase().trim() === clean || clean.includes(mem.name.toLowerCase().trim())) {
      mem.alive = false
    }
  }
}

/**
 * Matches a DM choice bracket tag against the active hero's Class, Race, or Origin
 * (e.g., "[Vanguard • Intimidation DC 12]", "[Elf]", "[Exiled Noble • Persuasion]").
 */
export function detectIdentityTagMatch(
  tag: string | undefined,
  actor?: Entity
): { kind: 'class' | 'race' | 'origin'; label: string } | null {
  if (!tag || !actor) return null
  const lower = tag.toLowerCase()

  const archName = actor.archetype ? ARCHETYPES[actor.archetype]?.name : undefined
  if (archName) {
    const aLower = archName.toLowerCase()
    const matchRegex = new RegExp(`\\b${aLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    if (matchRegex.test(lower)) {
      return { kind: 'class', label: archName }
    }
  }

  const raceDef = actor.race ? RACES[actor.race] : undefined
  const raceName = actor.raceName || raceDef?.name
  if (raceName) {
    const rLower = raceName.toLowerCase()
    const matchRegex = new RegExp(`\\b${rLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    if (matchRegex.test(lower)) {
      return { kind: 'race', label: raceName }
    }
  }

  const originDef = actor.origin ? getOrigin(actor.origin) : undefined
  if (originDef?.name) {
    const oLower = originDef.name.toLowerCase()
    const matchRegex = new RegExp(`\\b${oLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    if (matchRegex.test(lower)) {
      return { kind: 'origin', label: originDef.name }
    }
  }

  return null
}

export type BanterTrigger =
  | 'scene_enter'
  | 'combat_victory'
  | 'low_hp'
  | 'trap_spotted'
  | 'rest'
  | 'loot'

const ARCHETYPE_BANTER: Record<string, Record<BanterTrigger, string[]>> = {
  vanguard: {
    scene_enter: [
      'Eyes up. Check every flank before we advance.',
      'Good footing here — if iron talks, I hold the front.',
    ],
    combat_victory: [
      'Well fought! Nobody standing against us lasts long.',
      'Catch your breath and wipe the steel clean.',
    ],
    low_hp: ['Still standing! Patch me up and let me swing again.'],
    trap_spotted: ['Whoa — watch your boot! Trap rig just ahead!'],
    rest: ['Nothing beats sharpening blades beside a steady fire.'],
    loot: ['Fair spoils. Let us see what helps keep us alive.'],
  },
  shadowblade: {
    scene_enter: [
      'Notice the blind spots? Plenty of places to vanish.',
      'Quiet boots now. Every lock here has a price.',
    ],
    combat_victory: [
      'Clean work. Hardly left a trace behind.',
      'And that is why you always strike first from the shade.',
    ],
    low_hp: ['Okay, that stung more than expected! A potion, please?'],
    trap_spotted: ['Amateur tripwork ahead. Give me a second with my picks!'],
    rest: ['Even shadows need an hour off their feet.'],
    loot: ['Oh, now you are speaking my language. Shiny!'],
  },
  arcanist: {
    scene_enter: [
      'Do you feel that ambient resonance? Stay sharp.',
      'Fascinating architecture — tread lightly around the sigils.',
    ],
    combat_victory: [
      'Precision triumphs over brute force once again.',
      'Threat neutralized. Let us study what they were guarding.',
    ],
    low_hp: ['My wards are failing — cover me!'],
    trap_spotted: ['Wait! Unstable runes etched just ahead!'],
    rest: ['A moment to transcribe formulas and calm the mind.'],
    loot: ['Curious craftsmanship. Let me inspect the enchantments.'],
  },
  warden: {
    scene_enter: [
      'May the light guide our steps in this place.',
      'Tread with reverence — even dark stones remember older vows.',
    ],
    combat_victory: [
      'Mercy to the fallen, strength to those who endure.',
      'The storm passes. Are everyone’s wounds tended?',
    ],
    low_hp: ['Hold fast... I can still stand with a blessing.'],
    trap_spotted: ['Stay back! Danger lurks upon the floor ahead!'],
    rest: ['Let us tend wounds and share quiet gratitude.'],
    loot: ['Take only what serves our burden well.'],
  },
  ranger: {
    scene_enter: [
      'Fresh tracks across the ground... stay close.',
      'Wind carries scent cleanly here. Keep eyes on the perimeter.',
    ],
    combat_victory: [
      'Clean shots, no wasted arrows.',
      'Area is clear — checking for stragglers.',
    ],
    low_hp: ['Pinned down! Give me room to draw!'],
    trap_spotted: ['Hold! Pressure mechanism hidden right ahead!'],
    rest: ['I will take first watch while the embers settle.'],
    loot: ['Good salvage for the long trail ahead.'],
  },
  bard: {
    scene_enter: [
      'What acoustics! Remind me to compose a verse about this place.',
      'Charming ambiance, assuming nothing eats us before dinner.',
    ],
    combat_victory: [
      'Encore! Though maybe fewer bruised ribs next verse.',
      'Now THAT was a finale worthy of a tavern ballad!',
    ],
    low_hp: ['A little dramatic tension is fine, just not THIS much!'],
    trap_spotted: ['Hold the applause — nasty little snare right ahead!'],
    rest: ['Pull up a log, friends — time for a proper tune.'],
    loot: ['Oh, exquisite! A fine addition to the tour fund.'],
  },
  warlock: {
    scene_enter: [
      'Whispers echo thin between the stones here.',
      'Power lingers in the corners... tread carefully.',
    ],
    combat_victory: [
      'Shadows always claim their toll in the end.',
      'Ashes and silence. Just how I prefer it.',
    ],
    low_hp: ['The pact demands endurance... heal me soon.'],
    trap_spotted: ['Careful. Malice coils beneath those flagstones.'],
    rest: ['Even bound souls must rest before the next bargain.'],
    loot: ['Power takes many forms. Claim it before it fades.'],
  },
  monk: {
    scene_enter: [
      'Breathe steady. Still water sees every ripple.',
      'Balance your stance — uncertainty tests the mind first.',
    ],
    combat_victory: [
      'Discipline conquers fury.',
      'Center your breath; the clash has ended.',
    ],
    low_hp: ['Pain is fleeting, yet aid would be welcome.'],
    trap_spotted: ['Halt! Disturbed dust betrays a hidden snare ahead.'],
    rest: ['Stillness restores what motion spent.'],
    loot: ['Lighten only the burden we need carry.'],
  },
}

const GENERIC_BANTER: Record<BanterTrigger, string[]> = {
  scene_enter: ['Stay close and watch each corner.', 'Let us see what waits ahead.'],
  combat_victory: ['We prevailed! Check your gear and stay alert.'],
  low_hp: ['Need healing over here!'],
  trap_spotted: ['Careful! Hidden hazard spotted just ahead!'],
  rest: ['A welcome breather after the road.'],
  loot: ['A fine find for the party!'],
}

export function pickCompanionBanter(
  state: GameState,
  trigger: BanterTrigger,
  seedSalt = 0
): { entityId: string; speakerName: string; line: string } | null {
  const candidates = (state.partyIds || [])
    .map((id) => state.entities?.[id])
    .filter(
      (e): e is Entity =>
        Boolean(e) && !e.isPlayer && e.id !== state.leaderId && e.hp > 0
    )

  if (candidates.length === 0) return null

  const sceneTheme = state.scene?.theme || 'ruins'
  const hashSeed =
    (state.log?.length || 0) +
    (state.visited?.length || 0) * 7 +
    seedSalt +
    sceneTheme.length
  const chosen = candidates[Math.abs(hashSeed) % candidates.length]
  const pool =
    (chosen.archetype && ARCHETYPE_BANTER[chosen.archetype]?.[trigger]) ||
    GENERIC_BANTER[trigger]
  const line = pool[Math.abs(hashSeed * 3 + chosen.name.length) % pool.length]

  return {
    entityId: chosen.id,
    speakerName: chosen.name,
    line,
  }
}
