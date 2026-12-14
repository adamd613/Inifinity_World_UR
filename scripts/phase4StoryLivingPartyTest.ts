import assert from 'node:assert/strict'
import {
  seedCampaignArcFromPremise,
  computeFactionTier,
  computeApprovalTier,
  detectIdentityTagMatch,
  pickCompanionBanter,
  markRecurringNpcSlain,
} from '../shared/storyEngine.js'
import { createStarterGameState, applyEffect } from '../shared/state.js'
import {
  GEMINI_TOOLS_CONFIG,
  KNOWN_DM_TOOL_NAMES,
  processGeminiFunctionCalls,
} from '../shared/aiGeminiShared.js'
import { buildStateContext } from '../shared/aiPrompts.js'
import { ORIGINS } from '../shared/origins.js'
import { voiceManager } from '../src/utils/voiceManager.js'

console.log('Running Phase 4 Living Story Engine, Identity Dialogue, Banter & Neural Voice Tests...')

// 1. Premise-grounded CampaignArc seeding (no cosmic leakage for maritime premise)
const maritimeArc = seedCampaignArcFromPremise(
  'Ruthless corsairs and harbor smugglers are extorting Saltwind Docks.',
  'Saltwind Reckoning',
  'city'
)
assert.equal(maritimeArc.act, 1)
assert.equal(maritimeArc.title, 'Saltwind Reckoning')
assert.equal(maritimeArc.beats.length, 3)
assert.equal(maritimeArc.beats[0].status, 'active')
assert.equal(maritimeArc.beats[1].status, 'upcoming')
assert.equal(maritimeArc.beats[2].status, 'upcoming')
assert.ok(
  /sea-raiders|shipping lanes|Saltwind/i.test(maritimeArc.overarchingThreat),
  `Unexpected overarchingThreat: ${maritimeArc.overarchingThreat}`
)

// 2. Starter state initialization for story spine, factions, recurring NPCs & companion approval
const testOrigin = ORIGINS[0]
const state = createStarterGameState({
  premisePreset: {
    title: 'Shadow over Blackfen',
    text: 'A corrupt guild is smuggling blight-stained iron beneath Blackfen Bridge.',
    theme: 'city',
  },
  character: {
    id: 'char_player',
    name: 'Aldric',
    archetype: 'vanguard',
    race: 'elf',
    origin: testOrigin.id,
    color: '#c0392b',
    level: 2,
  },
})

assert.ok(state.campaignArc, 'Starter state must initialize campaignArc')
assert.ok(state.factions && typeof state.factions === 'object', 'Starter state must initialize factions')
assert.ok(state.recurringNpcs && typeof state.recurringNpcs === 'object', 'Starter state must initialize recurringNpcs')
assert.ok(state.companionApproval && typeof state.companionApproval === 'object', 'Starter state must initialize companionApproval')

const companionId = state.partyIds.find((id) => id !== state.leaderId)
assert.ok(companionId, 'Starter state should include at least one companion')
assert.equal(state.companionApproval![companionId].score, 10)
assert.equal(state.companionApproval![companionId].tier, 'Neutral')

// 3. Faction tier boundaries & applyEffect('faction_reputation')
assert.equal(computeFactionTier(-60), 'Hostile')
assert.equal(computeFactionTier(-20), 'Unfriendly')
assert.equal(computeFactionTier(0), 'Neutral')
assert.equal(computeFactionTier(25), 'Friendly')
assert.equal(computeFactionTier(70), 'Allied')

const facLines = applyEffect(state, {
  type: 'faction_reputation',
  factionName: 'Harbor Watch',
  delta: 25,
  reason: 'Saved patrol captain at the South Pier',
})
assert.ok(facLines.some((l) => l.includes('Harbor Watch') && l.includes('Friendly')))
assert.equal(state.factions!['harbor_watch']?.reputation, 25)
assert.equal(state.factions!['harbor_watch']?.tier, 'Friendly')

applyEffect(state, {
  type: 'faction_reputation',
  factionName: 'Harbor Watch',
  delta: 200,
  reason: 'Stopped the siege',
})
assert.equal(state.factions!['harbor_watch']?.reputation, 100, 'Faction reputation should clamp at +100')
assert.equal(state.factions!['harbor_watch']?.tier, 'Allied')

// 4. Companion approval tiers & applyEffect('companion_approval')
assert.equal(computeApprovalTier(-45), 'Rival')
assert.equal(computeApprovalTier(-15), 'Cold')
assert.equal(computeApprovalTier(5), 'Neutral')
assert.equal(computeApprovalTier(25), 'Warm')
assert.equal(computeApprovalTier(60), 'Trusted')
assert.equal(computeApprovalTier(85), 'Devoted')

const companionName = state.entities[companionId].name
const appLines = applyEffect(state, {
  type: 'companion_approval',
  targetId: companionName,
  delta: 40,
  reason: 'Spoke up for the trapped dockworkers',
})
assert.ok(appLines.some((l) => l.includes(companionName) && l.includes('+40')))
assert.equal(state.companionApproval![companionId].score, 50)
assert.equal(state.companionApproval![companionId].tier, 'Trusted')

// Player avatar must never get a companionApproval entry
const playerAppLines = applyEffect(state, {
  type: 'companion_approval',
  targetId: 'char_player',
  delta: 15,
  reason: 'Ignored player self-approval',
})
assert.equal(playerAppLines.length, 0)
assert.equal(state.companionApproval!['char_player'], undefined)

// 5. Story beats, twists, recurring NPC memory & slain tracking
applyEffect(state, {
  type: 'story_beat',
  action: 'track_npc',
  npcName: 'Captain Mara',
  npcRole: 'Smuggler Quartermaster',
  npcAttitude: 'wary',
  summary: 'Agreed to meet again at the Flooded Sluice.',
})
assert.equal(state.recurringNpcs!['captain_mara']?.alive, true)
assert.equal(state.recurringNpcs!['captain_mara']?.attitude, 'wary')

applyEffect(state, {
  type: 'story_beat',
  action: 'set_twist',
  summary: 'Harbor Watch Deputy Corvin secretly stamps the smugglers manifests.',
})
assert.ok(state.campaignArc!.currentTwist?.includes('Corvin'))

applyEffect(state, {
  type: 'story_beat',
  action: 'advance_act',
  summary: 'Smuggler ledger seized; pursuit shifts to the Undercroft.',
})
assert.equal(state.campaignArc!.act, 2)
assert.equal(state.campaignArc!.beats[0].status, 'resolved')
assert.equal(state.campaignArc!.beats[1].status, 'active')
assert.ok(state.campaignArc!.worldConsequences.length >= 2)

markRecurringNpcSlain(state, 'Captain Mara')
assert.equal(state.recurringNpcs!['captain_mara']?.alive, false)

// 6. Gemini tool registry & processGeminiFunctionCalls parsing
const declaredToolNames = new Set(
  GEMINI_TOOLS_CONFIG.flatMap((block: any) =>
    (block.functionDeclarations || []).map((f: any) => f.name)
  )
)
for (const toolName of [
  'update_faction_reputation',
  'update_companion_approval',
  'record_story_beat',
]) {
  assert.ok(declaredToolNames.has(toolName), `Missing Gemini tool declaration: ${toolName}`)
  assert.ok(KNOWN_DM_TOOL_NAMES.has(toolName), `Missing KNOWN_DM_TOOL_NAMES entry: ${toolName}`)
}

const processed = processGeminiFunctionCalls(
  [
    {
      name: 'update_faction_reputation',
      args: { factionName: 'Iron Guild', delta: -30, reason: 'Burned their warehouse' },
    },
    {
      name: 'update_companion_approval',
      args: { targetId: companionId, delta: 8, reason: 'Bold plan' },
    },
    {
      name: 'record_story_beat',
      args: { action: 'add_consequence', summary: 'Docks sealed after curfew' },
    },
  ],
  {
    kind: 'action',
    message: 'Signal the ambush',
    actorId: state.leaderId || 'char_player',
    state,
  }
)
assert.equal(processed.effects.length, 3)
assert.equal(processed.effects[0].type, 'faction_reputation')
assert.equal(processed.effects[1].type, 'companion_approval')
assert.equal(processed.effects[2].type, 'story_beat')

// 7. Identity tag matching (Class, Race, Origin -> BG3 Advantage cue)
const hero = state.entities[state.leaderId!]
assert.deepEqual(detectIdentityTagMatch('[Vanguard • Intimidation DC 12]', hero), {
  kind: 'class',
  label: 'Vanguard',
})
assert.deepEqual(detectIdentityTagMatch('[Elf • Perception DC 11]', hero), {
  kind: 'race',
  label: 'Elf',
})
assert.deepEqual(detectIdentityTagMatch(`[${testOrigin.name} • Persuasion]`, hero), {
  kind: 'origin',
  label: testOrigin.name,
})
assert.equal(detectIdentityTagMatch('[Athletics DC 12]', hero), null)

// 8. Companion banter deterministic triggers
const triggers = ['scene_enter', 'combat_victory', 'low_hp', 'trap_spotted', 'rest', 'loot'] as const
for (const trig of triggers) {
  const b = pickCompanionBanter(state, trig, 13)
  assert.ok(b, `Expected companion banter for trigger ${trig}`)
  assert.equal(b!.entityId, companionId)
  assert.ok(b!.line.length > 5)
}

// 9. Prompt state context injection
const ctx = buildStateContext(state, hero.id)
assert.ok(ctx.includes('[CAMPAIGN STORY SPINE'), 'buildStateContext must include [CAMPAIGN STORY SPINE')
assert.ok(ctx.includes('[FACTION REPUTATION]'), 'buildStateContext must include [FACTION REPUTATION]')
assert.ok(ctx.includes('[RECURRING NPCS & CONTACTS]'), 'buildStateContext must include [RECURRING NPCS & CONTACTS]')
assert.ok(ctx.includes('[ACTIVE HERO IDENTITY & COMPANION APPROVAL]'), 'buildStateContext must include [ACTIVE HERO IDENTITY & COMPANION APPROVAL]')
assert.ok(ctx.includes(testOrigin.name), 'Identity section must include active hero Origin name')

// 10. Voice manager headless defaults & sanitization
const vCfg = voiceManager.getConfig()
assert.equal(vCfg.ttsEngine, 'neural')
assert.equal(vCfg.neuralVoice, 'onyx')
const cleaned = voiceManager.cleanTextForSpeech('**Alert!** [DC 14] — Check the *rune* 🎲.')
assert.ok(!cleaned.includes('*') && !cleaned.includes('🎲') && cleaned.includes('Difficulty class 14'))

console.log('✅ All Phase 4 Living Story, Identity, Banter & Voice tests passed!')
