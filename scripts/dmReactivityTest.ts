import { askOfflineDM } from '../server/ai/offline'
import { createPartyMember, createEnemy } from '../shared/rules'
import { defaultSpec, generateScene } from '../shared/sceneBuilder'
import { enterScene } from '../shared/state'
import type { GameState } from '../shared/types'

console.log('=== [DM Reactivity & Clue Progression Test] ===\n')

const player = createPartyMember('vanguard', 'Valen Ironheart', 'valen', true)
const companion = createPartyMember('shadowblade', 'Saris Shadowblade', 'saris', false)

const spec = defaultSpec('ruins', 'Sunken Ruins Vault', 'Ancient crumbling stone halls.', 'medium', 1)
const scene = generateScene(spec, 'vault_1')

const state: GameState = {
  version: 1,
  campaignTitle: 'The Hearth & Tankard',
  premise: 'Seeking refuge from a chilly autumn rain.',
  scene: null,
  entities: { [player.id]: player, [companion.id]: companion },
  partyIds: [player.id, companion.id],
  leaderId: player.id,
  combat: { active: false, round: 0, order: [], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 30 },
  summary: 'Test summary',
  inventory: [{ name: 'Healing Draught', quantity: 2, kind: 'potion' }],
  quests: [],
  log: [],
  visited: [],
}
enterScene(state, scene)

// TEST 1: "I want to leaver" (Typo / colloquial out of combat)
console.log('--- TEST 1: User types "I want to leaver" ---')
const res1 = askOfflineDM({
  kind: 'action',
  message: 'I want to leaver',
  actorId: player.id,
  state,
})
console.log('Narration:\n', res1.narration)
console.log('Effects:', res1.effects.map((e) => e.type))
const hasSceneChange1 = res1.effects.some((e) => e.type === 'new_scene')
if (!hasSceneChange1) {
  throw new Error('TEST 1 FAILED: "I want to leaver" should have triggered new_scene transition!')
}
console.log('✅ TEST 1 PASSED: Scene transitioned when user asked to leaver!\n')

// TEST 2: "I leave these ruins in search for a tavern"
console.log('--- TEST 2: User types "I leave these ruins in search for a tavern" ---')
const res2 = askOfflineDM({
  kind: 'action',
  message: 'I leave these ruins in search for a tavern',
  actorId: player.id,
  state,
})
console.log('Narration:\n', res2.narration)
const newSceneFx = res2.effects.find((e) => e.type === 'new_scene') as any
if (!newSceneFx || newSceneFx.scene.theme !== 'tavern') {
  throw new Error('TEST 2 FAILED: Expected new_scene with theme "tavern", got: ' + newSceneFx?.scene?.theme)
}
console.log('✅ TEST 2 PASSED: Transitioned to tavern with theme "tavern" and custom tavern description!\n')

// TEST 3: "i CHECK THEM OUT" (Examining scrape marks & mechanisms)
console.log('--- TEST 3: User types "i CHECK THEM OUT" ---')
const res3 = askOfflineDM({
  kind: 'action',
  message: 'i CHECK THEM OUT',
  actorId: player.id,
  state,
})
console.log('Narration:\n', res3.narration)
console.log('Rolls:', res3.rolls.map((r) => `${r.label}: ${r.total} (Success: ${r.success})`))
console.log('Effects:', res3.effects.map((e) => e.type))
const hasInvestigationRoll = res3.rolls.some((r) => r.label.includes('Investigation'))
if (!hasInvestigationRoll) {
  throw new Error('TEST 3 FAILED: Expected Investigation check roll!')
}
if (res3.narration.includes('peers through the gloom. [Awareness Check: 18 - Success!] You notice scrape marks')) {
  throw new Error('TEST 3 FAILED: Still returning looped scrape marks message!')
}
console.log('✅ TEST 3 PASSED: Investigated clues without repeating or looping!\n')

// TEST 4: Combat Escape (In Combat)
console.log('--- TEST 4: Escape during active combat ---')
state.combat.active = true
state.entities['foe_1'] = createEnemy('ash_ghoul', 'foe_1', 'Iron Automaton', 5, 5)

const res4 = askOfflineDM({
  kind: 'action',
  message: 'I try to flee to the next room',
  actorId: player.id,
  state,
})
console.log('Narration:\n', res4.narration)
console.log('Rolls:', res4.rolls.map((r) => `${r.label}: ${r.total} vs DC ${r.dc} (Success: ${r.success})`))
console.log('Effects:', res4.effects.map((e) => e.type))

if (res4.rolls[0].success) {
  if (!res4.effects.some((e) => e.type === 'new_scene') || !res4.effects.some((e) => e.type === 'end_combat')) {
    throw new Error('TEST 4 FAILED: Successful escape must end combat and trigger new_scene')
  }
} else {
  if (!res4.effects.some((e) => e.type === 'damage') || res4.effects.some((e) => e.type === 'new_scene')) {
    throw new Error('TEST 4 FAILED: Failed escape must deal opportunity damage and block new_scene')
  }
  if (!res4.narration.includes('cannot leave while actively engaged in combat')) {
    throw new Error('TEST 4 FAILED: Must explain why player cannot leave')
  }
}
console.log('✅ TEST 4 PASSED: Combat escape properly adjudicated!\n')

// TEST 5: Short Rest & Long Rest via Chat
state.combat.active = false
console.log('--- TEST 5: Rest requests via chat ---')
const resShortRest = askOfflineDM({
  kind: 'action',
  message: 'Let us take a short rest here',
  actorId: player.id,
  state,
})
console.log('Short Rest Narration:\n', resShortRest.narration)
if (!resShortRest.effects.some((e) => e.type === 'heal')) {
  throw new Error('TEST 5 FAILED: Short rest should heal player')
}

const resLongRest = askOfflineDM({
  kind: 'action',
  message: 'We make camp for a long rest',
  actorId: player.id,
  state,
})
console.log('Long Rest Narration:\n', resLongRest.narration)
if (!resLongRest.effects.some((e) => e.type === 'heal')) {
  throw new Error('TEST 5 FAILED: Long rest should heal player')
}
console.log('✅ TEST 5 PASSED: Resting handled via chat!\n')

// TEST 6: Arbitrary dynamic player input
console.log('--- TEST 6: Freeform dynamic player input ---')
const resDynamic = askOfflineDM({
  kind: 'action',
  message: 'I juggle three daggers while humming a tavern tune',
  actorId: player.id,
  state,
})
console.log('Dynamic Narration:\n', resDynamic.narration)
if (!resDynamic.narration.includes('juggle three daggers while humming a tavern tune')) {
  throw new Error('TEST 6 FAILED: Dynamic fallback did not acknowledge player input!')
}
if (resDynamic.narration.includes('scrape marks')) {
  throw new Error('TEST 6 FAILED: Fallback should not mention scrape marks!')
}
console.log('✅ TEST 6 PASSED: Freeform action dynamically acknowledged without loops!\n')

console.log('🎉 ALL REACTIVITY & DM TESTS PASSED SUCCESSFULLY! 🎉')
