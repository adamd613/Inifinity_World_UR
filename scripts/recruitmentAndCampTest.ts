/**
 * Comprehensive Automated Test Suite:
 * NPC Recruitment, Story Integrity, and Baldur's Gate 3-Style Camp Roster Management
 */
import assert from 'node:assert'
import {
  canOfferRecruitment,
  convertNpcToCompanion,
  deduceArchetypeFromNpc,
  isNpcAdventurous,
  isNpcStoryCritical,
  isNameAlreadyInCompany,
  isRecruitmentPlayerIntent,
  removeDuplicateCompanyMembers,
  MAX_ACTIVE_PARTY,
  MAX_COMBINED_ROSTER,
} from '../shared/recruitment'
import {
  applyEffect,
  awardXp,
  bringCampCompanionToActive,
  createStarterGameState,
  enterScene,
  getAllRosterMembers,
  getCampCompanions,
  party,
  performLongRest,
  sendActiveMemberToCamp,
  swapPartyAndCampMember,
  syncCompanyXp,
  getPartyMemberGroup,
  setPartyMemberGroup,
  setAllPartyMembersGroup,
  togglePartyGroupAll,
  getGroupFollowers,
  DEFAULT_PARTY_GROUP,
} from '../shared/state'
import { getXpProgress, XP_THRESHOLDS } from '../shared/rules'
import { buildCampBlueprint, generateScene, defaultSpec } from '../shared/sceneBuilder'
import { askOfflineDM } from '../server/ai/offline'
import { detectRecruitmentFromNarration, processGeminiFunctionCalls } from '../shared/aiGeminiShared'
import type { GameState, NpcSpawn } from '../shared/types'

console.log('=== [Infinity World] NPC Recruitment & BG3 Camp Roster System Tests ===\n')

// -----------------------------------------------------------------------------
// Test 1: Story Integrity & NPC Archetype Deduction
// -----------------------------------------------------------------------------
console.log('--- Test 1: Story Integrity & Class Deduction ---')
const townMayor = { name: 'Mayor Justinian', role: 'Town Mayor & Magistrate', description: 'Governs the valley town.' }
const barkeep = { name: 'Barkeep Barnaby', role: 'Tavernkeeper & Innkeeper', description: 'Tends the foaming ale taps.' }
const blacksmith = { name: 'Torvin', role: 'Village Blacksmith & Forge-Master', description: 'Keeps the settlement armory supplied.' }
const wanderingRanger = { name: 'Lyra Swiftfoot', role: 'Wilderness Scout & Ranger', description: 'A hooded tracker carrying a recurve bow.' }
const hedgeMage = { name: 'Aldous', role: 'Arcane Scholar & Apprentice', description: 'A studious scholar carrying grimoires.' }
const sellsword = { name: 'Krag Ironjaw', role: 'Veteran Mercenary & Sellsword', description: 'A scarred warrior clad in ringmail.' }

assert.strictEqual(isNpcStoryCritical(townMayor).critical, true, 'Mayor is story-critical')
assert.strictEqual(isNpcStoryCritical(barkeep).critical, true, 'Barkeep is story-critical')
assert.strictEqual(isNpcStoryCritical(blacksmith).critical, true, 'Blacksmith is story-critical')
assert.strictEqual(isNpcStoryCritical(wanderingRanger).critical, false, 'Ranger is not story-critical')
assert.strictEqual(isNpcStoryCritical(sellsword).critical, false, 'Mercenary is not story-critical')

assert.strictEqual(isNpcAdventurous(wanderingRanger), true, 'Ranger is adventurous')
assert.strictEqual(isNpcAdventurous(sellsword), true, 'Sellsword is adventurous')
assert.strictEqual(isNpcAdventurous(hedgeMage), true, 'Mage apprentice is adventurous')

assert.strictEqual(deduceArchetypeFromNpc(wanderingRanger), 'ranger', 'Ranger archetype deduced')
assert.strictEqual(deduceArchetypeFromNpc(hedgeMage), 'arcanist', 'Arcanist archetype deduced')
assert.strictEqual(deduceArchetypeFromNpc(sellsword), 'vanguard', 'Vanguard archetype deduced')
console.log('✓ Story integrity checks and class deductions verified!\n')

// -----------------------------------------------------------------------------
// Test 2: Recruitment Eligibility & Affinity Engagement Progression
// -----------------------------------------------------------------------------
console.log('--- Test 2: Recruitment Eligibility & Engagement ---')
const testState: GameState = createStarterGameState()
assert.strictEqual(testState.partyIds.length, 2, 'Starter party has 2 heroes')

// Story-critical NPC rejected
const mayorCheck = canOfferRecruitment(testState, townMayor)
assert.strictEqual(mayorCheck.eligible, false, 'Mayor cannot be recruited (breaks story)')
assert(mayorCheck.reason?.includes('duty') || mayorCheck.reason?.includes('settlement'), 'Clear reason provided')

// Adventurous ranger is immediately eligible with high likelihood
const rangerCheck = canOfferRecruitment(testState, wanderingRanger)
assert.strictEqual(rangerCheck.eligible, true, 'Ranger is eligible')
assert.strictEqual(rangerCheck.canJoinImmediately, true, 'Can join active party immediately (2 < 4)')
assert.strictEqual(rangerCheck.goesToCamp, false, 'Does not need to go to camp yet')
assert.strictEqual(rangerCheck.highLikelihood, true, 'High likelihood due to adventurous occupation')

// Neutral civilian with 0 engagement requires engagement first
const shyVillager = { name: 'Elora', role: 'Herbal Gatherer', description: 'A quiet herb gatherer.', disposition: 'neutral' as const }
const villagerCheck1 = canOfferRecruitment(testState, shyVillager)
assert.strictEqual(villagerCheck1.eligible, false, 'Requires engagement first')

// After talking twice:
if (!testState.npcInteractions) testState.npcInteractions = {}
testState.npcInteractions['Elora'] = 2
const villagerCheck2 = canOfferRecruitment(testState, shyVillager)
assert.strictEqual(villagerCheck2.eligible, true, 'Eligible after 2 interactions')
assert.strictEqual(villagerCheck2.highLikelihood, true, 'High likelihood after engaging for a while')
console.log('✓ Recruitment eligibility and interaction progression verified!\n')

// -----------------------------------------------------------------------------
// Test 3: Active Party Cap (Max 4 Members)
// -----------------------------------------------------------------------------
console.log('--- Test 3: Active Party Cap (Max 4 Members) ---')
// Recruit Lyra into active party
applyEffect(testState, {
  type: 'spawn_npc',
  name: 'Lyra Swiftfoot',
  role: 'Wilderness Scout & Ranger',
  description: 'A hooded tracker carrying a recurve bow.',
  disposition: 'friendly',
})
const recResult1 = applyEffect(testState, {
  type: 'recruit_npc',
  npcName: 'Lyra Swiftfoot',
})
assert.strictEqual(testState.partyIds.length, 3, 'Party now has 3 active members')
const lyraHero = Object.values(testState.entities).find((e) => e.name === 'Lyra Swiftfoot')
assert(Boolean(lyraHero), 'Lyra registered as hero entity')
assert.strictEqual(lyraHero?.faction, 'party', 'Faction is party')
assert.strictEqual(lyraHero?.archetype, 'ranger', 'Archetype is ranger')
assert(lyraHero?.abilities.includes('aimed_shot') || lyraHero?.abilities.includes('dash'), 'Has ranger abilities')

// Recruit Krag into active party (4th member -> fills party to cap!)
applyEffect(testState, {
  type: 'spawn_npc',
  name: 'Krag Ironjaw',
  role: 'Veteran Mercenary & Sellsword',
  description: 'A scarred warrior clad in ringmail.',
  disposition: 'friendly',
})
const recResult2 = applyEffect(testState, {
  type: 'recruit_npc',
  npcName: 'Krag Ironjaw',
})
assert.strictEqual(testState.partyIds.length, 4, 'Active party is now capped at 4 members')
console.log(`✓ Active party reached maximum capacity: ${party(testState).map((p) => p.name).join(', ')} (4/4)\n`)

// -----------------------------------------------------------------------------
// Test 4: Overflow into Camp Sanctuary Roster (BG3 Style)
// -----------------------------------------------------------------------------
console.log('--- Test 4: Overflow into Camp Sanctuary Roster ---')
// With active party at 4/4, recruit Aldous
applyEffect(testState, {
  type: 'spawn_npc',
  name: 'Aldous the Sage',
  role: 'Arcane Scholar & Apprentice',
  description: 'A studious scholar carrying grimoires.',
  disposition: 'friendly',
})
const recResult3 = applyEffect(testState, {
  type: 'recruit_npc',
  npcName: 'Aldous the Sage',
})
assert.strictEqual(testState.partyIds.length, 4, 'Active party remains strictly at 4')
assert.strictEqual(testState.campPartyIds?.length, 1, 'Aldous went to Camp Sanctuary!')
const aldousCampHero = Object.values(testState.entities).find((e) => e.name === 'Aldous the Sage')
assert(Boolean(aldousCampHero), 'Aldous registered in entities')
assert.strictEqual(aldousCampHero?.faction, 'party', 'Aldous has party faction')
assert(testState.campPartyIds?.includes(aldousCampHero!.id), 'Aldous ID in campPartyIds')

// Recruit 3 more companions to camp (filling camp roster to 4 -> total company 8)
const moreCompanions = [
  { name: 'Brother Corwin', role: 'Traveling Cleric & Acolyte' },
  { name: 'Finnian Greencloak', role: 'Wandering Minstrel & Bard' },
  { name: 'Silas the Shadow', role: 'Exiled Rogue & Smuggler' },
]

for (const comp of moreCompanions) {
  applyEffect(testState, {
    type: 'spawn_npc',
    name: comp.name,
    role: comp.role,
    description: `A traveling ${comp.role}.`,
    disposition: 'friendly',
  })
  applyEffect(testState, {
    type: 'recruit_npc',
    npcName: comp.name,
  })
}

assert.strictEqual(testState.partyIds.length, 4, 'Active party still 4')
assert.strictEqual(testState.campPartyIds?.length, 4, 'Camp roster now has 4 companions')
const totalRoster = testState.partyIds.length + (testState.campPartyIds?.length || 0)
assert.strictEqual(totalRoster, 8, 'Total company reached MAX_COMBINED_ROSTER = 8')
console.log(`✓ Camp roster filled: ${getCampCompanions(testState).map((c) => c.name).join(', ')} (Total company: 8/8)\n`)

// -----------------------------------------------------------------------------
// Test 5: Total Combined Roster Cap (Max 8 Capped)
// -----------------------------------------------------------------------------
console.log('--- Test 5: Maximum Combined Roster Enforcement (Max 8) ---')
applyEffect(testState, {
  type: 'spawn_npc',
  name: 'Ninth Companion',
  role: 'Mercenary Archer',
  description: 'Looking to join.',
  disposition: 'friendly',
})
const ninthCheck = canOfferRecruitment(testState, { name: 'Ninth Companion', role: 'Mercenary Archer' })
assert.strictEqual(ninthCheck.eligible, false, 'Cannot recruit 9th companion (capped at 8)')
assert(ninthCheck.reason?.includes('maximum capacity') || ninthCheck.reason?.includes('8/8'), 'Clear capacity limit reason')

const ninthRecResult = applyEffect(testState, {
  type: 'recruit_npc',
  npcName: 'Ninth Companion',
})
assert.strictEqual(testState.partyIds.length, 4, 'Party stays 4')
assert.strictEqual(testState.campPartyIds?.length, 4, 'Camp stays 4')
console.log('✓ Maximum 8 company members strictly enforced!\n')

// -----------------------------------------------------------------------------
// Test 6: Camp Companion Swapping Mechanics
// -----------------------------------------------------------------------------
console.log('--- Test 6: Companion Swapping (Active Party ⇄ Camp Sanctuary) ---')
const leaderId = testState.leaderId
const activeCompanionId = testState.partyIds.find((id) => id !== leaderId)!
const campCompanionId = testState.campPartyIds![0]

const activeCompName = testState.entities[activeCompanionId].name
const campCompName = testState.entities[campCompanionId].name

// 1. Prevent benching leader
const leaderBenchResult = swapPartyAndCampMember(testState, leaderId, campCompanionId)
assert.strictEqual(leaderBenchResult.success, false, 'Leader cannot be benched')

// 2. Swap valid companion
const swapResult = swapPartyAndCampMember(testState, activeCompanionId, campCompanionId)
assert.strictEqual(swapResult.success, true, 'Swap succeeded')
assert(testState.partyIds.includes(campCompanionId), `${campCompName} is now in active party`)
assert(testState.campPartyIds!.includes(activeCompanionId), `${activeCompName} is now resting at camp`)
assert.strictEqual(testState.partyIds.length, 4, 'Active party remains 4')
assert.strictEqual(testState.campPartyIds!.length, 4, 'Camp companions remains 4')

// 3. Send active member to camp (decreasing active to 3, increasing camp to 5)
const sendRes = sendActiveMemberToCamp(testState, campCompanionId)
assert.strictEqual(sendRes.success, true, 'Sent companion to camp')
assert.strictEqual(testState.partyIds.length, 3, 'Active party is now 3')
assert.strictEqual(testState.campPartyIds!.length, 5, 'Camp companions is now 5')

// 4. Bring companion from camp to active party
const bringRes = bringCampCompanionToActive(testState, campCompanionId)
assert.strictEqual(bringRes.success, true, 'Brought companion back to active party')
assert.strictEqual(testState.partyIds.length, 4, 'Active party back to 4')
assert.strictEqual(testState.campPartyIds!.length, 4, 'Camp companions back to 4')
console.log('✓ Companion swapping, benching to camp, and inviting to party verified!\n')

// -----------------------------------------------------------------------------
// Test 7: Camp 3D Haven Visualization & Full Long Rest
// -----------------------------------------------------------------------------
console.log('--- Test 7: Camp 3D Haven & Long Rest Full Healing ---')
const campScene = buildCampBlueprint()
enterScene(testState, campScene)
assert.strictEqual(testState.scene?.isCamp, true, 'Current scene is Camp')

// In Camp Sanctuary, camp companions appear in scene.npcs
for (const cid of testState.campPartyIds!) {
  const campHero = testState.entities[cid]
  const inNpcs = testState.scene?.npcs.some((n) => n.id === campHero.id)
  assert.strictEqual(inNpcs, true, `Camp companion ${campHero.name} is placed as 3D NPC in camp haven`)
}

// Damage active heroes and camp companions
testState.entities[testState.partyIds[0]].hp = 3
testState.entities[testState.campPartyIds![0]].hp = 5

const restRes = performLongRest(testState)
assert.strictEqual(restRes.success, true, 'Long rest succeeded')
assert.strictEqual(testState.entities[testState.partyIds[0]].hp, testState.entities[testState.partyIds[0]].maxHp, 'Active hero fully healed')
assert.strictEqual(testState.entities[testState.campPartyIds![0]].hp, testState.entities[testState.campPartyIds![0]].maxHp, 'Camp companion fully healed')
console.log('✓ Camp companions appear visually in camp and are restored by Long Rest!\n')

// -----------------------------------------------------------------------------
// Test 8: Offline DM Recruitment Adjudication & Natural Threat/Help Hooks
// -----------------------------------------------------------------------------
console.log('--- Test 8: Offline DM Recruitment Adjudication ---')
const freshState = createStarterGameState()
applyEffect(freshState, {
  type: 'spawn_npc',
  name: 'Aron the Woodsman',
  role: 'Frontier Ranger & Guide',
  description: 'A rugged ranger warning travelers of the wilderness horrors.',
  dialogue: 'Beware the shadow-beasts deeper in the woods... they slaughtered my scouting pack! Do not leave me behind in this darkness!',
  disposition: 'friendly',
})

// 1. Interacting with ranger who is warning of threat & dreading being left behind offers [Recruit Party Member]
const dmInteractResp = askOfflineDM({
  kind: 'interact',
  message: 'I approach and speak with Aron the Woodsman.',
  actorId: freshState.leaderId,
  state: freshState,
})
assert(dmInteractResp.narration.includes('Recruit Party Member'), 'Offers Recruit Party Member dialogue option when warning of threat')

// 2. Selecting recruitment action triggers recruit_npc effect
const dmRecruitResp = askOfflineDM({
  kind: 'action',
  message: 'I ask Aron the Woodsman to recruit and join our company on the road.',
  actorId: freshState.leaderId,
  state: freshState,
})
assert(dmRecruitResp.effects.some((fx) => fx.type === 'recruit_npc'), 'Offline DM generated recruit_npc effect')
assert(dmRecruitResp.narration.includes('Aron the Woodsman'), 'Narration mentions recruited companion')
console.log('✓ Offline DM dialogue options and recruitment execution verified!\n')

// -----------------------------------------------------------------------------
// Test 9: Real User Scenario - Narrative Agreement Fallback & Name Cleaning
// (Frostbitten Hermit on Glacier)
// -----------------------------------------------------------------------------
console.log('--- Test 9: Real User Scenario - Narrative Agreement & Markdown Cleaning ---')
const glacierState = createStarterGameState()
assert.strictEqual(glacierState.partyIds.length, 2, 'Initial party has 2 heroes')

// Spawn the Frostbitten Hermit NPC
applyEffect(glacierState, {
  type: 'spawn_npc',
  name: 'Frostbitten Hermit',
  role: 'Hermit & Ice Guide',
  description: 'An old hermit in a wolfskin cloak with a carved mammoth-bone staff.',
  disposition: 'friendly',
  x: 5,
  z: 7,
})
const hermitNpc = Object.values(glacierState.entities).find((e) => e.name === 'Frostbitten Hermit')
assert(Boolean(hermitNpc), 'Frostbitten Hermit spawned in entities')
assert.strictEqual(hermitNpc?.faction, 'npc', 'Hermit starts as NPC')
const origX = hermitNpc!.x
const origZ = hermitNpc!.z
assert(typeof origX === 'number' && typeof origZ === 'number', 'Hermit has valid grid coordinates')

// Narration generated by Gemini in user screenshot
const realNarration = `*The passes are treacherous, and the dead walk the barrows,* the hermit rasps, pulling his wolfskin cloak tighter against the bitter gale. *If you share your hearth-rations, I will guide you through the weeping crevasse.*

✦[The **Frostbitten Hermit** agrees to join your company as a guide!]`

// Test narrative detection fallback
const detectedEffect = detectRecruitmentFromNarration(realNarration, {
  kind: 'action',
  message: 'Join our company on the road; your knowledge of these ice passes could save our lives.',
  actorId: glacierState.leaderId,
  state: glacierState,
})
assert(Boolean(detectedEffect), 'Recruitment successfully detected from DM narrative text')
assert.strictEqual(detectedEffect?.type, 'recruit_npc')
assert.strictEqual(detectedEffect?.npcName, 'Frostbitten Hermit', 'Target NPC name resolved correctly')

// Execute the recruit_npc effect with markdown formatting from DM
const recruitLines = applyEffect(glacierState, {
  type: 'recruit_npc',
  npcName: '**Frostbitten Hermit**',
})
assert(recruitLines.length > 0, 'applyEffect returned confirmation lines')
assert.strictEqual(glacierState.partyIds.length, 3, 'Party increased from 2 to 3 members')

// Verify former NPC entity is cleaned up and companion entity registered
const formerNpc = Object.values(glacierState.entities).find((e) => e.faction === 'npc' && e.name === 'Frostbitten Hermit')
assert.strictEqual(formerNpc, undefined, 'Old NPC entity removed')

const companionHero = Object.values(glacierState.entities).find((e) => e.faction === 'party' && e.name === 'Frostbitten Hermit')
assert(Boolean(companionHero), 'New party hero entity created for Frostbitten Hermit')
assert.strictEqual(companionHero?.faction, 'party', 'Faction changed to party')
assert.strictEqual(companionHero?.x, origX, 'Position x preserved where NPC was standing')
assert.strictEqual(companionHero?.z, origZ, 'Position z preserved where NPC was standing')
assert(companionHero?.archetype === 'warden' || companionHero?.archetype === 'ranger', 'Appropriate archetype deduced')
console.log(`✓ Real user scenario passed: ${companionHero?.name} (${companionHero?.archetype}) seamlessly joined party at (${companionHero?.x}, ${companionHero?.z})!\n`)

console.log('--- Test 10: Companion Dismissal / Kick (Cannot kick main character) ---')
// 1. Attempting to kick party leader / main character must fail
const leaderKickAttempt = applyEffect(glacierState, {
  type: 'dismiss_companion',
  targetId: glacierState.leaderId,
})
assert(leaderKickAttempt.some((l) => l.includes('Cannot dismiss') || l.includes('cannot be removed')), 'Leader kick rejected')
assert(glacierState.partyIds.includes(glacierState.leaderId), 'Party leader remains in partyIds')

// 2. Kicking non-leader companion succeeds
const companionIdToKick = companionHero!.id
const compKickLines = applyEffect(glacierState, {
  type: 'dismiss_companion',
  targetId: companionIdToKick,
})
assert(compKickLines.some((l) => l.includes('departed your company')), 'Companion kick confirmation logged')
assert(!glacierState.partyIds.includes(companionIdToKick), 'Companion removed from active partyIds')
assert(!glacierState.entities[companionIdToKick], 'Companion entity token removed')
assert.strictEqual(glacierState.partyIds.length, 2, 'Party length decreased back to 2')
console.log('✓ Companion dismissal verified: non-leader companion kicked cleanly while main character is protected!\n')

console.log('--- Test 11: Guarding Against Premature Recruitment on Initial NPC Interaction ---')
const cavernState = createStarterGameState()
applyEffect(cavernState, {
  type: 'spawn_npc',
  name: 'Prospector Harek',
  role: 'Deep-Vein Dwarf Miner',
  description: 'A soot-streaked dwarf miner carrying a heavy pickaxe.',
  disposition: 'friendly',
  x: 4,
  z: 4,
})
const harekNpc = Object.values(cavernState.entities).find((e) => e.name === 'Prospector Harek')
assert(Boolean(harekNpc), 'Prospector Harek exists as an NPC')
assert.strictEqual(harekNpc?.faction, 'npc')
assert.strictEqual(cavernState.partyIds.length, 2, 'Party starts with 2 heroes')

// Scenario from user screenshot:
// Player approaches and speaks with Prospector Harek.
// DM narrates greeting and offers choices:
// 1. [Recruit Party Member] "Join our company on the road..."
// 2. [Persuasion Check DC 12] "..."
// And DM prematurely calls recruit_npc during choice presentation!
const choiceNarration = `Prospector Harek lowers his soot-streaked miner's cap, his gaze darting nervously toward the inky black ripples. "Mind yer step," he mutters.

1. [Recruit Party Member] "Join our company on the road; we need a dwarf who knows these crumbling depths."
2. [Persuasion Check DC 12] "We can protect each other from whatever is creeping up from the crevices."
3. [Insight Check DC 12] "Study Harek's anxious glances."`

const prematureCalls = [{ name: 'recruit_npc', args: { npcName: 'Prospector Harek' } }]
const initialReq = {
  kind: 'interact' as const,
  actorId: cavernState.leaderId,
  state: cavernState,
  message: 'I approach and speak with Prospector Harek (Deep-Vein Dwarf Miner). They greet the party: "Mind yer step..." Please narrate their reaction and present in-character conversational dialogue choices.',
}

// 1. processGeminiFunctionCalls must discard premature recruit_npc call
const processedInitial = processGeminiFunctionCalls(prematureCalls, initialReq, choiceNarration)
assert.strictEqual(
  processedInitial.effects.some((e) => e.type === 'recruit_npc'),
  false,
  'Premature recruit_npc tool call successfully ignored during initial dialogue presentation'
)

// 2. detectRecruitmentFromNarration must return null
const detectedPremature = detectRecruitmentFromNarration(choiceNarration, initialReq)
assert.strictEqual(
  detectedPremature,
  null,
  'detectRecruitmentFromNarration returned null because player has not selected recruit yet'
)
assert.strictEqual(cavernState.partyIds.length, 2, 'Party remains at 2 members; NPC not recruited prematurely')
console.log('✓ Premature recruitment avoided on dialogue presentation!\n')

console.log('--- Test 12: Player Selecting Recruitment Choice Recruits NPC Upon Acceptance ---')
// Player now selects Choice 1:
const playerRecruitChoiceReq = {
  kind: 'action' as const,
  actorId: cavernState.leaderId,
  state: cavernState,
  message: '[Recruit Party Member] "Join our company on the road; we need a dwarf who knows these crumbling depths."',
}

const agreementNarration = `Prospector Harek lets out a gruff laugh and shoulders his pickaxe. "Aye, anything's better than dying alone in this gloom. Count me in with yer company!"`
const legitimateCalls = [{ name: 'recruit_npc', args: { npcName: 'Prospector Harek' } }]

const processedChoice = processGeminiFunctionCalls(legitimateCalls, playerRecruitChoiceReq, agreementNarration)
assert.strictEqual(
  processedChoice.effects.some((e) => e.type === 'recruit_npc'),
  true,
  'recruit_npc effect accepted when player chose recruitment'
)

for (const fx of processedChoice.effects) {
  applyEffect(cavernState, fx)
}
assert.strictEqual(cavernState.partyIds.length, 3, 'Prospector Harek recruited after player selected Choice 1')
const harekHero = Object.values(cavernState.entities).find((e) => e.faction === 'party' && e.name === 'Prospector Harek')
assert(Boolean(harekHero), 'Prospector Harek is now an active party member')
console.log('✓ Legitimate recruitment succeeded when player chose recruitment and NPC agreed!\n')

console.log('--- Test 13: Default All Active Members to Same Group (Group 1) & Multi-Follower Resolution ---')
const partyGroupState = createStarterGameState()
const [hero1Id, hero2Id] = partyGroupState.partyIds
assert.strictEqual(getPartyMemberGroup(partyGroupState, hero1Id), DEFAULT_PARTY_GROUP, 'Hero 1 defaults to group1')
assert.strictEqual(getPartyMemberGroup(partyGroupState, hero2Id), DEFAULT_PARTY_GROUP, 'Hero 2 defaults to group1')

// Add a 3rd and 4th companion into active party
applyEffect(partyGroupState, {
  type: 'spawn_npc',
  name: 'Krag Ironjaw',
  role: 'Veteran Mercenary & Sellsword',
  description: 'A battle-scarred warrior.',
  disposition: 'friendly',
})
applyEffect(partyGroupState, { type: 'recruit_npc', npcName: 'Krag Ironjaw' })

applyEffect(partyGroupState, {
  type: 'spawn_npc',
  name: 'Lyra Swiftfoot',
  role: 'Wilderness Scout & Ranger',
  description: 'A hooded tracker carrying a bow.',
  disposition: 'friendly',
})
applyEffect(partyGroupState, { type: 'recruit_npc', npcName: 'Lyra Swiftfoot' })

assert.strictEqual(partyGroupState.partyIds.length, 4, 'Full party of 4 heroes')
// All 4 heroes default to the same group ('group1')!
for (const pid of partyGroupState.partyIds) {
  assert.strictEqual(getPartyMemberGroup(partyGroupState, pid), 'group1', `Party member ${pid} defaults to group1`)
}

// When leader moves, ALL other 3 party members follow! (Fixes bug where only 1 companion followed)
const allFollowers = getGroupFollowers(partyGroupState, hero1Id)
assert.strictEqual(allFollowers.length, 3, 'All 3 active companions follow leader when grouped together')
console.log('✓ All active party members default to same group (Group 1), and all 3 companions follow leader!\n')

console.log('--- Test 14: BG3-Style Grouping, Solo Scouting, Sub-Groups & Global Toggle ---')
const krag = party(partyGroupState).find((p) => p.name.includes('Krag'))!
const lyra = party(partyGroupState).find((p) => p.name.includes('Lyra'))!

// 1. Ungroup Lyra (set to solo for stealth/scouting)
setPartyMemberGroup(partyGroupState, lyra.id, 'solo')
assert.strictEqual(getPartyMemberGroup(partyGroupState, lyra.id), 'solo')

// Leader moves: Lyra stays put, only Hero 2 and Krag follow!
const followersAfterLyraSolo = getGroupFollowers(partyGroupState, hero1Id)
assert.strictEqual(followersAfterLyraSolo.length, 2, '2 companions follow leader; Lyra stays put')
assert(!followersAfterLyraSolo.some((f) => f.id === lyra.id), 'Solo scout Lyra does not follow leader')

// Lyra moves: Nobody follows Lyra! (Solo control)
const lyraFollowers = getGroupFollowers(partyGroupState, lyra.id)
assert.strictEqual(lyraFollowers.length, 0, 'Nobody follows Lyra when she moves solo')

// 2. Sub-grouping: Put Krag and Lyra in Group 2 (Flanking Team)
setPartyMemberGroup(partyGroupState, krag.id, 'group2')
setPartyMemberGroup(partyGroupState, lyra.id, 'group2')

// Moving Krag moves Lyra with him! (Group 2 operates together)
const kragFollowers = getGroupFollowers(partyGroupState, krag.id)
assert.strictEqual(kragFollowers.length, 1, 'Group 2 companion (Lyra) follows Krag')
assert.strictEqual(kragFollowers[0].id, lyra.id, 'Lyra follows Krag')

// Moving Leader (in Group 1) only moves Hero 2!
const leaderFollowers = getGroupFollowers(partyGroupState, hero1Id)
assert.strictEqual(leaderFollowers.length, 1, 'Only Group 1 partner (Hero 2) follows leader')
assert.strictEqual(leaderFollowers[0].id, hero2Id)

// 3. Global Toggle (Shortcut G): Toggle all to Solo
const nowGroupedAfterToggle1 = togglePartyGroupAll(partyGroupState)
assert.strictEqual(nowGroupedAfterToggle1, false, 'togglePartyGroupAll ungroups all to solo')
for (const pid of partyGroupState.partyIds) {
  assert.strictEqual(getPartyMemberGroup(partyGroupState, pid), 'solo', 'Member is solo')
  assert.strictEqual(getGroupFollowers(partyGroupState, pid).length, 0, 'No followers when solo')
}

// 4. Global Toggle (Shortcut G): Toggle all back to Group 1
const nowGroupedAfterToggle2 = togglePartyGroupAll(partyGroupState)
assert.strictEqual(nowGroupedAfterToggle2, true, 'togglePartyGroupAll re-groups all to group1')
for (const pid of partyGroupState.partyIds) {
  assert.strictEqual(getPartyMemberGroup(partyGroupState, pid), 'group1', 'Member is back in group1')
}
assert.strictEqual(getGroupFollowers(partyGroupState, hero1Id).length, 3, 'All 3 follow leader again')
console.log('✓ BG3-style individual solo unchaining, sub-groups, and global toggle verified!\n')

// -----------------------------------------------------------------------------
// Test 15: Real User Scenario - Captain Vane Recruitment ("join me thne")
// -----------------------------------------------------------------------------
console.log('--- Test 15: Captain Vane Recruitment ("join me thne" & Narrative Agreement) ---')
const vaneState: GameState = createStarterGameState()
// Add a 3rd member (Barakas Ashvow) so party is 3/4, matching the screenshot
const thirdHero = convertNpcToCompanion({
  id: 'npc_tilly',
  name: 'Quartermaster Tilly',
  role: 'Ship quartermaster and supply keeper',
  faction: 'npc',
  hp: 12,
  maxHp: 12,
} as any, 1, { archetype: 'shadowblade' })
vaneState.entities[thirdHero.id] = thirdHero
vaneState.partyIds.push(thirdHero.id)
assert.strictEqual(vaneState.partyIds.length, 3, 'Party starts at 3/4 members')

const userVaneMsg = 'join me thne'
const dmVaneNarration = `Captain Vane grins broadly at your summons, stowing his brass spyglass into his coat pocket and stepping forward with a decisive stride. "That's the spirit, captain! Count me in," he declares, officially joining your company's ranks as your seasoned horizon scout and navigator.

With Quartermaster Tilly already securing the lines and Captain Vane now sworn to your banner, your active vanguard stands complete at four souls ready to brave the freezing deeps.

▶ TRAVEL (CHOICE 1)
Head onward deeper into the uncharted frost-drowned ocean.

▶ INTERACT (CHOICE 2)
Inspect the Sunken Buccaneer's Coffer.`

// 1. Verify narrative recruitment detection detects Captain Vane despite choices at the end
const detectedVane = detectRecruitmentFromNarration(dmVaneNarration, {
  message: userVaneMsg,
  state: vaneState,
  kind: 'action',
  actorId: vaneState.partyIds[0],
})

assert(detectedVane, 'Recruitment successfully detected from narrative agreement')
assert.strictEqual(detectedVane?.npcName, 'Captain Vane')

// 2. Apply recruitment effect and verify class is Ranger (scout & navigator), not Vanguard!
const recruitVaneFx = {
  type: 'recruit_npc' as const,
  npcName: detectedVane!.npcName,
  archetype: 'ranger' as const,
  role: 'Horizon Scout and Navigator',
}
const vaneLines = applyEffect(vaneState, recruitVaneFx)
assert.strictEqual(vaneState.partyIds.length, 4, 'Party is now complete at 4/4 heroes!')
const recruitedVaneHero = vaneState.entities[vaneState.partyIds[3]]
assert(recruitedVaneHero, 'Captain Vane hero entity exists in party')
assert.strictEqual(recruitedVaneHero.name, 'Captain Vane')
assert.strictEqual(recruitedVaneHero.archetype, 'ranger', 'Captain Vane is a Ranger (not all recruits are Vanguard!)')
console.log('✓ Captain Vane recruitment and Ranger class deduction verified!\n')

// -----------------------------------------------------------------------------
// Test 16: Archetype Variance & Fallback Party Balancing
// -----------------------------------------------------------------------------
console.log('--- Test 16: Archetype Variance & Fallback Balancing ---')
// Check specific thematic deductions
const miner = { name: 'Prospector Harek', role: 'Deep-Vein Dwarf Miner', description: 'Tough miner with calloused fists.' }
const navigator = { name: 'Captain Vane', role: 'Horizon Scout and Navigator', description: 'Experienced sea captain with a spyglass.' }
const smuggler = { name: 'Quartermaster Tilly', role: 'Smuggler and Quartermaster', description: 'Skilled cutpurse managing cargo.' }
const skald = { name: 'Bragi', role: 'Fjord Skald & Balladeer', description: 'Sings sagas of ancient storms.' }
const witch = { name: 'Morrigan', role: 'Occult Swamp Witch', description: 'Pact magic practitioner.' }

assert.strictEqual(deduceArchetypeFromNpc(miner), 'monk', 'Deep-vein miner deduced as Monk')
assert.strictEqual(deduceArchetypeFromNpc(navigator), 'ranger', 'Horizon scout and navigator deduced as Ranger')
assert.strictEqual(deduceArchetypeFromNpc(smuggler), 'shadowblade', 'Quartermaster smuggler deduced as Shadowblade')
assert.strictEqual(deduceArchetypeFromNpc(skald), 'bard', 'Skald deduced as Bard')
assert.strictEqual(deduceArchetypeFromNpc(witch), 'warlock', 'Occult witch deduced as Warlock')

// Check fallback variance when role has no keywords (e.g. "Mysterious Wanderer")
const generic1 = { name: 'Roland', role: 'Wanderer', description: 'A traveler on the road.' }
const generic2 = { name: 'Gwen', role: 'Traveler', description: 'An adventurer from afar.' }
const existingPartyArchetypes = ['vanguard', 'arcanist'] as const
const deducedGeneric1 = deduceArchetypeFromNpc(generic1, [...existingPartyArchetypes])
const deducedGeneric2 = deduceArchetypeFromNpc(generic2, [...existingPartyArchetypes])

assert.notStrictEqual(deducedGeneric1, 'vanguard', 'Generic recruit avoids duplicate Vanguard when Vanguard is in party')
assert.notStrictEqual(deducedGeneric2, 'arcanist', 'Generic recruit avoids duplicate Arcanist when Arcanist is in party')
console.log(`✓ Diverse class variance verified (Miner -> ${deduceArchetypeFromNpc(miner)}, Roland -> ${deducedGeneric1}, Gwen -> ${deducedGeneric2})!\n`)

// -----------------------------------------------------------------------------
// Test 17: Natural Recruitment Triggers (Impending Threat, Helping Out, Rapport)
// -----------------------------------------------------------------------------
console.log('--- Test 17: Natural Recruitment Triggers ---')
const naturalState = createStarterGameState()

// 1. Casual first meeting in town: Eligible if asked, but does NOT proactively spam recruitment
const dockArtificer = {
  name: 'Chief Artificer Barnaby Cogsworth',
  role: 'Steamwork Engineer',
  description: 'Tuning steam valves at the docks.',
  disposition: 'friendly' as const,
}
const casualCheck = canOfferRecruitment(naturalState, dockArtificer)
assert.strictEqual(casualCheck.eligible, true, 'Physically eligible to join company')
assert.strictEqual(casualCheck.proactiveOffer, false, 'Does NOT spam recruitment on casual first meeting')
assert.strictEqual(casualCheck.narrativeTrigger, null, 'No narrative recruitment trigger yet')

// 2. Warning of Upcoming Threat & Dread of Being Left Behind
const terrifiedScout = {
  name: 'Darius the Scout',
  role: 'Vanguard Scout',
  description: 'Bloodied and shivering, pointing toward the dungeon depths.',
  dialogue: 'Beware the lurking horrors in the lower crypt... they slaughtered everyone! Please, do not leave me behind in this dark place!',
  disposition: 'friendly' as const,
}
const threatCheck = canOfferRecruitment(naturalState, terrifiedScout)
assert.strictEqual(threatCheck.eligible, true, 'Terrified scout is eligible')
assert.strictEqual(threatCheck.proactiveOffer, true, 'Proactively offers recruitment due to impending threat')
assert.strictEqual(threatCheck.narrativeTrigger, 'threat_survival', 'Trigger classified as threat_survival')
assert(threatCheck.narrativeHook?.includes('terrif') || threatCheck.narrativeHook?.includes('threat'), 'Provides contextual survival hook')

// 3. Helping Them Out: Defeated hostiles in current scene
const woundedHerbalist = {
  id: 'ent_herbalist_1',
  name: 'Talia the Herbalist',
  role: 'Traveling Healer',
  description: 'An herbalist trapped near monster remains.',
  disposition: 'friendly' as const,
}
naturalState.entities['ent_herbalist_1'] = {
  id: 'ent_herbalist_1',
  name: 'Talia the Herbalist',
  x: 4,
  z: 4,
  hp: 10,
  maxHp: 10,
  defense: 10,
  speed: 6,
  level: 1,
  attributes: { might: 10, agility: 10, resilience: 10, intellect: 12, awareness: 14, presence: 12 },
  abilities: [],
  conditions: [],
  xp: 0,
  faction: 'npc',
  color: '#3498db',
}
naturalState.slain = ['Gnarlkin Marauder (Lvl 1)']
const helpedCheck = canOfferRecruitment(naturalState, woundedHerbalist)
assert.strictEqual(helpedCheck.eligible, true, 'Herbalist is eligible')
assert.strictEqual(helpedCheck.proactiveOffer, true, 'Proactively offers recruitment after party cleared threats')
assert.strictEqual(helpedCheck.narrativeTrigger, 'helped_out', 'Trigger classified as helped_out')
assert(helpedCheck.narrativeHook?.includes('helped') || helpedCheck.narrativeHook?.includes('valor'), 'Provides contextual gratitude hook')

// 4. Proven Rapport: 3+ interactions in town
const tavernBard = {
  name: 'Minstrel Liam',
  role: 'Wandering Bard',
  description: 'Plucking a lute by the hearth.',
  disposition: 'friendly' as const,
}
naturalState.npcInteractions = naturalState.npcInteractions || {}
naturalState.npcInteractions['Minstrel Liam'] = 3
const rapportCheck = canOfferRecruitment(naturalState, tavernBard)
assert.strictEqual(rapportCheck.eligible, true, 'Bard is eligible')
assert.strictEqual(rapportCheck.proactiveOffer, true, 'Proactively offers recruitment after building rapport')
assert.strictEqual(rapportCheck.narrativeTrigger, 'high_rapport', 'Trigger classified as high_rapport')

// 5. Player-Initiated Recruitment: Player explicitly asks, regardless of proactive trigger
const explicitCheck = canOfferRecruitment(naturalState, dockArtificer, { playerInitiated: true })
assert.strictEqual(explicitCheck.eligible, true, 'Explicit recruitment request is evaluated')
assert.strictEqual(explicitCheck.proactiveOffer, true, 'Player initiated request allows offer evaluation')
assert.strictEqual(explicitCheck.narrativeTrigger, 'player_requested')
console.log('✓ Natural recruitment triggers (Threat Warning, Helping Out, Rapport, Player Choice) verified!\n')

// -----------------------------------------------------------------------------
// Test 18: Shared Fellowship & Camp XP Synchronization
// -----------------------------------------------------------------------------
console.log('--- Test 18: Shared Fellowship & Camp XP Synchronization ---')
const xpState = createStarterGameState()
// Bring active party to 4 members
applyEffect(xpState, { type: 'recruit_npc', npcName: 'Gloom Stalker Althea' })
applyEffect(xpState, { type: 'recruit_npc', npcName: 'Open Hand Monk Brian' })
assert.strictEqual(xpState.partyIds.length, 4, 'Active party is full (4 heroes)')

// Advance active party to Level 2 with 560 XP (matching user screenshot: 260 / 600)
for (const p of party(xpState)) {
  p.level = 2
  p.xp = 560
}

// Recruit 5th companion into camp (Human Warlock)
applyEffect(xpState, {
  type: 'spawn_npc',
  name: 'Malakor the Warlock',
  role: 'Eldritch Scholar & Warlock',
  description: 'A shadowy spellcaster bound to an otherworldly patron.',
  disposition: 'friendly',
})
applyEffect(xpState, {
  type: 'recruit_npc',
  npcName: 'Malakor the Warlock',
  archetype: 'warlock',
})
assert.strictEqual(xpState.partyIds.length, 4, 'Active party still 4')
assert.strictEqual(xpState.campPartyIds?.length, 1, 'Malakor placed into camp roster')

const malakor = xpState.entities[xpState.campPartyIds![0]]
assert(Boolean(malakor), 'Malakor exists in entities')
assert.strictEqual(malakor.level, 2, 'Recruited at party level (Level 2)')
// Baseline Recruitment XP Fix: New recruit starts with party's benchmark XP (560), NOT 0!
assert.strictEqual(malakor.xp, 560, 'Malakor initialized with party benchmark XP (560), not 0')

// Shared Fellowship XP: Award 40 XP to company
awardXp(xpState, 40)
assert.strictEqual(party(xpState)[0].xp, 600, 'Active hero gained 40 XP (now 600)')
assert.strictEqual(malakor.xp, 600, 'Camp companion Malakor gained shared fellowship XP (now 600)')

// Simulate legacy save bug where camp member had 0 XP at Level 2
malakor.xp = 0
assert.strictEqual(malakor.xp, 0, 'Simulated lagging 0 XP state')
syncCompanyXp(xpState)
assert.strictEqual(malakor.xp, 600, 'syncCompanyXp automatically caught Malakor up to party benchmark (600 XP)')

// Swap Malakor into active party
const benchHeroId = xpState.partyIds[1]
const swapXpRes = swapPartyAndCampMember(xpState, benchHeroId, malakor.id)
assert.strictEqual(swapXpRes.success, true, 'Swapped Malakor into active party')
assert(xpState.partyIds.includes(malakor.id), 'Malakor is now in active party')

// Verify UI progress matches existing party members: 300 / 600 (50%)
const progressLeader = getXpProgress(party(xpState)[0].xp, 2)
const progressMalakor = getXpProgress(malakor.xp, 2)
assert.strictEqual(progressMalakor.currentTierXp, progressLeader.currentTierXp, 'Malakor current tier XP matches party (300)')
assert.strictEqual(progressMalakor.tierTargetXp, 600, 'Tier needed XP is 600')
assert.strictEqual(progressMalakor.percent, progressLeader.percent, 'XP progress bar matches party (50%)')
console.log('✓ Shared Fellowship XP, recruitment baseline XP, and auto-sync verified!\n')

// -----------------------------------------------------------------------------
// Test 19: Strict Active Party Cap (Max 4 Members) on Scene Change
// -----------------------------------------------------------------------------
console.log('--- Test 19: Strict Active Party Cap (Max 4) on Scene Change ---')
const sceneCapState = createStarterGameState()
applyEffect(sceneCapState, { type: 'recruit_npc', npcName: 'Hero Three' })
applyEffect(sceneCapState, { type: 'recruit_npc', npcName: 'Hero Four' })
applyEffect(sceneCapState, { type: 'recruit_npc', npcName: 'Camp Companion Five' })

assert.strictEqual(sceneCapState.partyIds.length, 4, 'Active party is 4')
assert.strictEqual(sceneCapState.campPartyIds?.length, 1, 'Camp roster is 1')

// Simulate anomalous condition where a 5th hero was pushed into partyIds
const fifthHeroId = sceneCapState.campPartyIds![0]
sceneCapState.partyIds.push(fifthHeroId)
assert.strictEqual(sceneCapState.partyIds.length, 5, 'Artificially expanded to 5 partyIds')

// 1. party(state) helper strictly slices to MAX_ACTIVE_PARTY (4)
assert.strictEqual(party(sceneCapState).length, 4, 'party(state) strictly returns at most 4 members')

// 2. enterScene enforces party cap: relocates any excess beyond 4 to camp
const newDungeonScene = generateScene(defaultSpec('ruins', 'Sunken Crypts', 'Damp stone corridors.', 'medium', 2))
enterScene(sceneCapState, newDungeonScene)

assert.strictEqual(sceneCapState.partyIds.length, 4, 'enterScene capped active partyIds back to 4')
assert.strictEqual(party(sceneCapState).length, 4, 'Active party length is 4')
assert(sceneCapState.campPartyIds?.includes(fifthHeroId), '5th hero was safely kept in campPartyIds')
assert(!sceneCapState.partyIds.includes(fifthHeroId), '5th hero is NOT in active party')

// 3. Camp companions in non-camp scenes are stationed off-grid (-999, -999)
const campEntity = sceneCapState.entities[fifthHeroId]
assert.strictEqual(campEntity.x, -999, 'Camp companion x is -999 (off-grid)')
assert.strictEqual(campEntity.z, -999, 'Camp companion z is -999 (off-grid)')

// 4. Scene NPCs do not contain camp companions
assert(!sceneCapState.scene?.npcs.some((n) => n.id === fifthHeroId), 'New scene npcs does not contain camp companion')

// 5. syncCompanyXp also enforces active cap <= 4
sceneCapState.partyIds.push(fifthHeroId)
assert.strictEqual(sceneCapState.partyIds.length, 5)
syncCompanyXp(sceneCapState)
assert.strictEqual(sceneCapState.partyIds.length, 4, 'syncCompanyXp relocates excess back to camp')
console.log('✓ Strict Active Party Cap (Max 4) on Scene Change & Sync verified!\n')

// -----------------------------------------------------------------------------
// Test 18: Guard Against False Recruitment on Character Action ("Zarith steps forward")
// -----------------------------------------------------------------------------
console.log('--- Test 18: Guard Against False Recruitment ("Zarith steps forward") & Duplicate Purging ---')
const actionState: GameState = createStarterGameState()
// Setup party: Morwen Fairchild and Zarith Ashscale (Dragonborn Shadowblade)
actionState.partyIds = [actionState.partyIds[0]]
actionState.entities[actionState.partyIds[0]].name = 'Morwen Fairchild'
const zarithHero = convertNpcToCompanion({
  id: 'hero_zarith_ashscale',
  name: 'Zarith Ashscale',
  role: 'Dragonborn Shadowblade',
  faction: 'party',
  hp: 12,
  maxHp: 12,
} as any, 1, { archetype: 'shadowblade' })
actionState.entities[zarithHero.id] = zarithHero
actionState.partyIds.push(zarithHero.id)
assert.strictEqual(actionState.partyIds.length, 2, 'Party has Morwen and Zarith Ashscale')

// 1. Verify isNameAlreadyInCompany correctly identifies "Zarith" as already belonging to the company
assert.strictEqual(isNameAlreadyInCompany('Zarith', actionState), true, 'First name "Zarith" recognized as in company')
assert.strictEqual(isNameAlreadyInCompany('Zarith Ashscale', actionState), true, 'Full name "Zarith Ashscale" recognized as in company')
assert.strictEqual(isNameAlreadyInCompany('Morwen', actionState), true, 'First name "Morwen" recognized as in company')
assert.strictEqual(isNameAlreadyInCompany('Valerie', actionState), false, 'New NPC "Valerie" is not in company')

// 2. Real user narrative where character steps forward to take a coin pouch
const lootingAction = 'Take the pouch of ancient silver coins from the concealed compartment.'
const lootingNarration = `Zarith steps forward and reaches into the newly revealed stone recess, her gloved fingers wrapping around the worn leather pouch of ancient silver coins. As she lifts it free, the coins give a satisfying, heavy jingle, and a faint, sweet scent of preserved herbs drifts from the fabric. Valerie smiles approvingly, adjusting her hood. "A fine find, Zarith. Those coins date back to the old Ohio City charter—they might still hold value with the right antiquarian."

What would you like to do next in the courtyard?

▶ GIVE ITEM (CHOICE 1)
Zarith secures the pouch of ancient silver coins into the party inventory.

▶ EXAMINE (CHOICE 2)
Inspect the glowing arcane scroll left beside the coin pouch in the concealed compartment.`

const detectedFromLooting = detectRecruitmentFromNarration(lootingNarration, {
  message: lootingAction,
  state: actionState,
  kind: 'action',
  actorId: zarithHero.id,
})

assert.strictEqual(detectedFromLooting, null, 'No recruitment detected when existing character Zarith steps forward to loot')

// 3. Verify applyEffect also ignores recruit_npc if target name matches an existing company member
const ignoredFx = applyEffect(actionState, {
  type: 'recruit_npc',
  npcName: 'Zarith',
})
assert.strictEqual(ignoredFx.length, 0, 'applyEffect cleanly rejects recruiting duplicate of existing companion')
assert.strictEqual(actionState.partyIds.length, 2, 'Party size remains 2, no phantom Zarith created')

// 4. Verify removeDuplicateCompanyMembers purges accidental clones if one was created
const clonedZarith = {
  id: 'npc_recruited_zarith_test123',
  name: 'Zarith',
  faction: 'party' as const,
  hp: 10,
  maxHp: 10,
} as any
actionState.entities[clonedZarith.id] = clonedZarith
actionState.partyIds.push(clonedZarith.id)
assert.strictEqual(actionState.partyIds.length, 3, 'Injected duplicate Zarith')

const purged = removeDuplicateCompanyMembers(actionState)
assert.strictEqual(purged, true, 'removeDuplicateCompanyMembers successfully detected and purged duplicate')
assert.strictEqual(actionState.partyIds.length, 2, 'Party returned to 2 members')
assert(!actionState.entities[clonedZarith.id], 'Clone entity removed')
assert(actionState.entities[zarithHero.id], 'Original hero Zarith Ashscale preserved')
console.log('✓ False recruitment on narrative action prevented & duplicate companion purging verified!\n')

// -----------------------------------------------------------------------------
// Test 20: Regression — Combat "Fire a ..." Not Dismissing Companions + Pick-Recruit & Accept Flow
// -----------------------------------------------------------------------------
console.log('--- Test 20: Combat Dismiss Guard & Pick-Recruit + NPC Accepts Flow ---')
const combatDismissState: GameState = createStarterGameState()
const vondreCompanion = convertNpcToCompanion(
  {
    id: 'npc_vondre_lark',
    name: 'Vondre Lark',
    role: 'Horizon Archer',
    faction: 'npc',
    hp: 16,
    maxHp: 16,
  } as any,
  1,
  { archetype: 'ranger' }
)
combatDismissState.entities[vondreCompanion.id] = vondreCompanion
combatDismissState.partyIds.push(vondreCompanion.id)

const fireShotResult = processGeminiFunctionCalls(
  [],
  {
    kind: 'action',
    message: "Fire a ranged shot at the flickering weak point in the Seraph's shield.",
    actorId: combatDismissState.partyIds[0],
    state: combatDismissState,
  },
  'Elliot Ness fires his sidearm toward the Seraph.'
)
assert.strictEqual(
  fireShotResult.effects.some((e) => e.type === 'dismiss_companion'),
  false,
  '"Fire a ranged shot..." must NOT dismiss Vondre Lark'
)

const explicitKickResult = processGeminiFunctionCalls(
  [],
  {
    kind: 'action',
    message: 'Kick Vondre Lark from the party',
    actorId: combatDismissState.partyIds[0],
    state: combatDismissState,
  },
  'Vondre Lark departs.'
)
assert.strictEqual(
  explicitKickResult.effects.some((e) => e.type === 'dismiss_companion' && e.targetId === vondreCompanion.id),
  true,
  'Explicit kick command with party context still dismisses Vondre Lark'
)

// Pick-Recruit + NPC Accepts scenarios
assert.strictEqual(isRecruitmentPlayerIntent('Ask Lyra to accompany us', 'Invite'), true, 'Invite / accompany detected as recruitment intent')
assert.strictEqual(isRecruitmentPlayerIntent("Fire a ranged shot at the Seraph's shield", 'Action'), false, 'Combat shot is not recruitment intent')

const recruitFlowState: GameState = createStarterGameState()
// 1. Existing companion "Detective Vance", plus two living NPCs in scene: "Eli" (with backstory mentioning a king) and "Vance"
const detectiveVance = convertNpcToCompanion(
  { id: 'hero_detective_vance', name: 'Detective Vance', role: 'Investigator', faction: 'npc', hp: 14, maxHp: 14 } as any,
  1,
  { archetype: 'shadowblade' }
)
recruitFlowState.entities[detectiveVance.id] = detectiveVance
recruitFlowState.partyIds.push(detectiveVance.id)

const eliNpc = {
  id: 'npc_eli_1',
  name: 'Eli',
  role: 'Exiled Scout',
  description: 'Once guarded the King before the fall.',
  faction: 'npc' as const,
  isNpc: true,
  disposition: 'friendly' as const,
  hp: 14,
  maxHp: 14,
  maxMp: 0,
  mp: 0,
  x: 4,
  z: 4,
  speed: 6,
  defense: 12,
  attributes: { vigor: 11, agility: 14, intellect: 11, spirit: 12 },
  abilities: [],
} as any
const secondVanceNpc = {
  ...eliNpc,
  id: 'npc_vance_2',
  name: 'Vance',
  role: 'Wandering Duelist',
  description: 'A nimble sellsword.',
  x: 5,
  z: 4,
}
recruitFlowState.entities[eliNpc.id] = eliNpc
recruitFlowState.entities[secondVanceNpc.id] = secondVanceNpc

assert.strictEqual(isNpcStoryCritical(eliNpc).critical, false, 'NPC whose backstory mentions a king is not marked story-critical')

// 2. Player picks recruit option for Eli -> NPC accepts despite negative clause ("can't stay") and pronouns
const eliAcceptedFx = detectRecruitmentFromNarration(
  `Eli shakes his head at the burning gate. "I can't stay here any longer—I'll join you!" He shoulders his pack and steps beside you.`,
  {
    kind: 'action',
    message: '[Recruit Party Member] "Ask Eli to accompany us."',
    actorId: recruitFlowState.partyIds[0],
    state: recruitFlowState,
  }
)
assert(eliAcceptedFx, 'Detects Eli accepting even with "can\'t stay" in dialogue and 2 NPCs in scene')
assert.strictEqual(eliAcceptedFx?.npcId, eliNpc.id, 'Resolved exact NPC entity Eli')

// 3. Player picks recruit Persuasion roll -> FAILURE -> NPC declines -> MUST NOT recruit
const eliRefusedOnFail = detectRecruitmentFromNarration(
  `Eli shakes his head firmly. "I cannot join your company right now; my duty keeps me here."`,
  {
    kind: 'action',
    message: '[Action: Context: "[Recruit Party Member] \\"Convince Eli to join us\\"". Elliot rolled a 7 on their Persuasion Check (d20: 5 + 2, DC 13 -> FAILURE). Please narrate the consequence of this check.]',
    actorId: recruitFlowState.partyIds[0],
    state: recruitFlowState,
  }
)
assert.strictEqual(eliRefusedOnFail, null, 'Failed Persuasion recruitment check must not recruit NPC')

// 4. Player picks recruit Persuasion roll -> SUCCESS -> NPC accepts ("Lead the way, I'm ready") using pronouns only
const eliAcceptedAfterRoll = detectRecruitmentFromNarration(
  `He smiles and grasps your forearm firmly. "Lead the way—I'm ready to watch your back on the road."`,
  {
    kind: 'action',
    message: '[Action: Context: "[Recruit Party Member] \\"Convince Eli to accompany us\\"". Elliot rolled a 17 on their Persuasion Check (d20: 15 + 2, DC 13 -> SUCCESS). Please narrate the consequence of this check.]',
    actorId: recruitFlowState.partyIds[0],
    state: recruitFlowState,
  }
)
assert(eliAcceptedAfterRoll, 'Successful Persuasion recruitment check + affirmative prose recruits named target NPC')
assert.strictEqual(eliAcceptedAfterRoll?.npcId, eliNpc.id, 'Identifies Eli from the recruit choice context even when prose uses pronouns')

// 5. Recruiting distinct scene NPC "Vance" succeeds even though "Detective Vance" is already in party
const vanceToolFx = processGeminiFunctionCalls(
  [{ name: 'recruit_npc', args: { npcName: 'Vance', archetype: 'shadowblade' } }],
  {
    kind: 'action',
    message: '[Recruit Party Member] "Invite Vance to join our party."',
    actorId: recruitFlowState.partyIds[0],
    state: recruitFlowState,
  },
  `Vance nods and agrees to accompany you.\n* **[Recruit Party Member]** Ask Eli to join too.`
)
assert.strictEqual(
  vanceToolFx.effects.some((e) => e.type === 'recruit_npc' && (e as any).npcName === 'Vance'),
  true,
  'Explicit recruit_npc call for distinct scene NPC succeeds when player picked recruit option'
)
applyEffect(recruitFlowState, vanceToolFx.effects.find((e) => e.type === 'recruit_npc')!)
assert(
  recruitFlowState.partyIds.some((id) => recruitFlowState.entities[id]?.name === 'Vance'),
  'Distinct scene NPC "Vance" added to active party'
)
console.log('✓ Combat dismiss guard & pick-recruit + NPC accepts flow verified!\n')

console.log('🎉 ALL RECRUITMENT, STORY INTEGRITY & CAMP ROSTER TESTS PASSED!')

