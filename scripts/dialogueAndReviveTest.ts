import { askOfflineDM } from '../server/ai/offline'
import { getGeminiModelCandidates } from '../server/ai/gemini'
import { createPartyMember, resolveAbility, ABILITIES } from '../shared/rules'
import { generateScene, defaultSpec } from '../shared/sceneBuilder'
import { applyEffect } from '../shared/state'
import type { GameState } from '../shared/types'

console.log('=== [Infinity World] Running Dialogue & Revival Rules Verification ===')

// 1. Model Candidate Test: Deprecated models MUST NOT be selected, while active 2.5+ models remain available
const candidates = getGeminiModelCandidates('gemini-2.0-flash')
console.log('[Gemini Model Candidates]:', candidates)
if (candidates.includes('gemini-2.0-flash') || candidates.includes('gemini-1.5-flash')) {
  throw new Error('FAIL: Deprecated Gemini models were not filtered out!')
}
if (!candidates.includes('gemini-2.5-flash')) {
  throw new Error('FAIL: Active gemini-2.5-flash fallback model missing from candidates!')
}
if (candidates[0] !== 'gemini-flash-lite-latest') {
  throw new Error(`FAIL: Expected gemini-flash-lite-latest first, got ${candidates[0]}`)
}
console.log('✓ Gemini Model Candidates correctly prioritize active models and filter deprecated models!')

// 2. Dialogue Sequence Verification (Addressing User Screenshot Issue)
const p1 = createPartyMember('vanguard', 'Valen Ironheart', 'p1', true)
const comp = createPartyMember('shadowblade', 'Sable', 'p2', false)
const testScene = generateScene(defaultSpec('ruins', 'Ancient Sunken Crypt', 'Crumbling stone pillars line the damp corridor.', 'light', 1), 'scene_ruins_1')

const state: GameState = {
  version: 1,
  campaignTitle: 'Test Campaign',
  premise: 'Testing the infinite realm.',
  scene: testScene,
  entities: { [p1.id]: p1, [comp.id]: comp },
  partyIds: [p1.id, comp.id],
  leaderId: p1.id,
  combat: { active: false, round: 0, order: [], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 0 },
  inventory: [{ name: 'Healing Draught', quantity: 2, kind: 'potion' }],
  quests: [],
  log: [],
  summary: '',
  visited: [],
}

// Turn 1: "I want to leaver" (with typo)
const res1 = askOfflineDM({ kind: 'action', actorId: p1.id, message: 'I want to leaver', state })
console.log('\n[Turn 1: "I want to leaver"]')
console.log('Narration:', res1.narration.split('\n')[0])
const sceneFx1 = res1.effects.find((e) => e.type === 'new_scene')
if (!sceneFx1) throw new Error('FAIL: "I want to leaver" did not trigger new_scene!')
console.log('✓ Scene transition triggered successfully on typo "leaver"!')

// Turn 2: "I leave these ruins in search for a tavern"
const res2 = askOfflineDM({ kind: 'action', actorId: p1.id, message: 'I leave these ruins in search for a tavern', state })
console.log('\n[Turn 2: "I leave these ruins in search for a tavern"]')
console.log('Narration:', res2.narration.split('\n')[0])
const sceneFx2 = res2.effects.find((e) => e.type === 'new_scene') as any
if (!sceneFx2 || sceneFx2.scene.theme !== 'tavern') {
  throw new Error(`FAIL: Expected tavern scene, got ${sceneFx2?.scene?.theme}`)
}
console.log(`✓ Destination scene created with theme: ${sceneFx2.scene.theme} (${sceneFx2.scene.name})!`)

// Turn 3: "i CHECK THEM OUT" (Following up on scrape marks / clues)
const res3 = askOfflineDM({ kind: 'action', actorId: p1.id, message: 'i CHECK THEM OUT', state })
console.log('\n[Turn 3: "i CHECK THEM OUT"]')
console.log('Narration:', res3.narration.split('\n')[0])
const isInvestigation = res3.narration.includes('Investigation Discovery') || res3.narration.includes('Investigation Assessment')
if (!isInvestigation) throw new Error('FAIL: Investigation did not trigger!')
console.log('✓ Investigation dynamically resolved the clue, avoiding repetitive perception loop!')

// 3. BG3 Downed & Revive Rules Verification
console.log('\n--- Testing BG3 Revive & Incapacitated Rules ---')

// Set up 2 party members: Hero and Companion
const hero = Object.values(state.entities).find((e) => e.faction === 'party')!
const companion = createPartyMember('arcanist', 'Gale', 'comp_1', false)
state.entities[companion.id] = companion
state.partyIds.push(companion.id)

// Knock hero down to 0 HP
hero.hp = 0
hero.deathSaves = { successes: 0, failures: 0, stabilized: false, dead: false }
hero.conditions.push({ id: 'prone', name: 'Prone', turns: -1 })

// Test 3a: Downed hero cannot use Help on themselves
const selfHelpRes = resolveAbility(hero, ABILITIES['help_ally'], [hero])
if (selfHelpRes.lines.length > 0 && !selfHelpRes.lines[0].includes('cannot use Help on themselves')) {
  throw new Error(`FAIL: Downed hero was able to revive themselves: ${selfHelpRes.lines.join(' ')}`)
}
console.log('✓ Downed hero self-help correctly rejected!')

// Test 3b: Conscious ally uses Help on downed hero
const allyHelpRes = resolveAbility(companion, ABILITIES['help_ally'], [hero])
allyHelpRes.effects.forEach((fx) => applyEffect(state, fx))
if (hero.hp !== 1) {
  throw new Error(`FAIL: Expected hero HP to be 1 after Help, got ${hero.hp}`)
}
if (hero.deathSaves !== undefined) {
  throw new Error('FAIL: Death saves were not cleared after Help!')
}
if (hero.conditions.some((c) => c.id === 'prone')) {
  throw new Error('FAIL: Prone condition was not cleared after Help!')
}
console.log('✓ Conscious ally using Help successfully revived hero to 1 HP, cleared death saves, and cleared Prone!')

// 4. Natural Language Skill Adjudication & Roll Checks (Addressing User Screenshot Issue)
console.log('\n--- Testing Skill Rolls & Reaction Adjudication ---')
// Test 4a: "Arcana roll"
const rollRes1 = askOfflineDM({ kind: 'action', actorId: p1.id, message: 'Arcana roll', state })
console.log('[Test 4a: "Arcana roll"]')
console.log('Narration:', rollRes1.narration.split('\n')[0])
if (rollRes1.rolls.length === 0 || !rollRes1.narration.includes('Arcana Check')) {
  throw new Error(`FAIL: "Arcana roll" did not generate an Arcana check! Got: ${rollRes1.narration}`)
}
console.log('✓ Natural language "Arcana roll" correctly triggered Arcana check and adjudication!')

// Test 4b: "rolled an 18 arcana"
const rollRes2 = askOfflineDM({ kind: 'action', actorId: p1.id, message: 'I rolled an 18 on arcana', state })
console.log('\n[Test 4b: "I rolled an 18 on arcana"]')
console.log('Narration:', rollRes2.narration.split('\n')[0])
if (rollRes2.rolls.length === 0 || rollRes2.rolls[0].total !== 18 || !rollRes2.rolls[0].success) {
  throw new Error(`FAIL: Explicit total 18 was not honored! Total: ${rollRes2.rolls[0]?.total}`)
}
console.log('✓ Explicit roll total 18 correctly parsed and adjudicated as Success!')

// Test 4c: Bracketed option "[Arcana / Intellect DC 12] Study the bleeding reality tear closely"
const rollRes3 = askOfflineDM({ kind: 'action', actorId: p1.id, message: '[Arcana / Intellect DC 12] Study the bleeding reality tear closely', state })
console.log('\n[Test 4c: Bracketed DM Choice]')
console.log('Narration:', rollRes3.narration.split('\n')[0])
if (!rollRes3.narration.includes('Arcana Check') || rollRes3.rolls[0]?.dc !== 12) {
  throw new Error(`FAIL: Bracketed DC 12 Arcana option was not parsed correctly! DC: ${rollRes3.rolls[0]?.dc}`)
}
console.log('✓ Bracketed choice successfully triggered DC 12 Arcana check with custom reality tear narrative!')

// Test 5: "lets go to the vulcano"
console.log('\n--- Testing Volcano Biome Routing ---')
const volcanoRes = askOfflineDM({ kind: 'action', actorId: p1.id, message: 'lets go to the vulcano', state })
const volcanoFx = volcanoRes.effects.find((e) => e.type === 'new_scene') as any
if (!volcanoFx || volcanoFx.scene.theme !== 'volcano') {
  throw new Error(`FAIL: "lets go to the vulcano" did not transition to volcano theme! Got: ${volcanoFx?.scene?.theme}`)
}
console.log(`✓ "lets go to the vulcano" successfully transitioned to theme: ${volcanoFx.scene.theme} (${volcanoFx.scene.name})!`)

console.log('\n=== [Infinity World] All Dialogue & Revival Rules Tests PASSED! ===')
