import { createPartyMember, resolveAbility, ABILITIES } from '../shared/rules'
import { applyEffect, createStarterGameState, enterScene, performLongRest } from '../shared/state'
import { defaultSpec, generateScene } from '../shared/sceneBuilder'
import { askOfflineDM } from '../server/ai/offline'

console.log('=== [Baldur\'s Gate 3 Immersion & World Building Test] ===\n')

// 1. Test Party Tactical Toolkit
console.log('--- 1. Testing Party BG3 Tactical Toolkit ---')
const hero = createPartyMember('vanguard', 'Sir Kaelen', 'vanguard_1', true)
const companion = createPartyMember('arcanist', 'Ilyra Vey', 'arcanist_1', false)

const expectedTactics = ['dash', 'shove', 'jump', 'hide', 'help_ally', 'dip', 'healing_draught']
for (const tactic of expectedTactics) {
  if (!hero.abilities.includes(tactic)) {
    throw new Error(`TEST 1 FAILED: Hero missing tactical ability "${tactic}"!`)
  }
  if (!companion.abilities.includes(tactic)) {
    throw new Error(`TEST 1 FAILED: Companion missing tactical ability "${tactic}"!`)
  }
}
console.log('✅ TEST 1 PASSED: All party members equipped with BG3 tactical toolkit:', expectedTactics.join(', '), '\n')

// 2. Test Help / Revive Downed Ally
console.log('--- 2. Testing "Help" Action on Downed Ally ---')
companion.hp = 0
companion.deathSaves = { successes: 1, failures: 1, stabilized: false, dead: false }
companion.conditions.push({ id: 'prone', name: 'Prone', turns: -1 })

const helpOutcome = resolveAbility(hero, ABILITIES['help_ally'], [companion])
console.log('Help Outcome lines:', helpOutcome.lines)
console.log('Help Effects:', helpOutcome.effects.map((e) => e.type))

for (const fx of helpOutcome.effects) {
  const dummyState: any = { entities: { [companion.id]: companion }, scene: null, combat: { active: false } }
  applyEffect(dummyState, fx)
}

if (companion.hp !== 1) {
  throw new Error(`TEST 2 FAILED: Expected companion HP to be 1, got ${companion.hp}`)
}
if (companion.conditions.some((c) => c.id === 'prone')) {
  throw new Error(`TEST 2 FAILED: Prone condition should be cleared upon revival!`)
}
if (companion.deathSaves !== undefined) {
  throw new Error(`TEST 2 FAILED: Death saves should be cleared upon revival!`)
}
console.log('✅ TEST 2 PASSED: Help action revives downed companion to 1 HP and clears prone/death saves!\n')

// 3. Test Shove Knockback
console.log('--- 3. Testing Shove Knockback & Prone ---')
hero.x = 5
hero.z = 5
const targetEnemy: any = {
  id: 'foe_dummy',
  name: 'Goblin Scout',
  faction: 'enemy',
  hp: 15,
  maxHp: 15,
  defense: 10,
  speed: 30,
  x: 6,
  z: 5,
  attributes: { might: 8, agility: 12, resilience: 10, intellect: 8, awareness: 10, presence: 8 },
  conditions: [],
  traits: [],
  abilities: [],
}

// Force rng to fail the save
const failRng = () => 0.1
const shoveOutcome = resolveAbility(hero, ABILITIES['shove'], [targetEnemy], { rng: failRng })
console.log('Shove lines:', shoveOutcome.lines)
console.log('Shove effects:', shoveOutcome.effects)

const moveFx = shoveOutcome.effects.find((e) => e.type === 'move') as any
if (!moveFx || moveFx.x !== 7) {
  throw new Error(`TEST 3 FAILED: Expected enemy shoved from (6,5) to (7,5), got ${JSON.stringify(moveFx)}`)
}
const proneFx = shoveOutcome.effects.find((e) => e.type === 'condition' && e.condition?.id === 'prone')
if (!proneFx) {
  throw new Error(`TEST 3 FAILED: Expected prone condition applied to shoved foe!`)
}
console.log('✅ TEST 3 PASSED: Shove knocks foe backward and applies prone!\n')

// 4. Test Dip Weapon
console.log('--- 4. Testing Dip Weapon ---')
const dipOutcome = resolveAbility(hero, ABILITIES['dip'], [hero])
console.log('Dip lines:', dipOutcome.lines)
const blessedFx = dipOutcome.effects.find((e) => e.type === 'condition' && (e.condition?.id === 'dipped' || e.condition?.id === 'blessed'))
if (!blessedFx) {
  throw new Error('TEST 4 FAILED: Expected blessed/coated weapon condition from Dip!')
}
console.log('✅ TEST 4 PASSED: Dip weapon successfully coats weapon for elemental attacks!\n')

// 5. Test AI World Architect (Uncharted Realm Generation)
console.log('--- 5. Testing AI World Architect (Uncharted Realm) ---')
const state = createStarterGameState({
  character: hero,
})

const realmRes = askOfflineDM({
  kind: 'travel',
  message: 'I journey to an uncharted realm: A floating shattered crystal citadel drifting above thunderclouds',
  actorId: hero.id,
  state,
})
console.log('World Architect Narration:\n', realmRes.narration)
const realmFx = realmRes.effects.find((e) => e.type === 'new_scene') as any
if (!realmFx || realmFx.scene.theme !== 'astral') {
  throw new Error('TEST 5 FAILED: Expected new_scene with theme "astral", got: ' + realmFx?.scene?.theme)
}
console.log('✅ TEST 5 PASSED: AI World Architect generated custom 3D realm with theme "astral"!\n')

// 6. Test Companion Camp Banter
console.log('--- 6. Testing Companion Camp Banter ---')
const campRes = askOfflineDM({
  kind: 'action',
  message: 'I speak with Ilyra Vey at camp: "What are your thoughts on our quest so far?"',
  actorId: hero.id,
  state: {
    ...state,
    entities: { [hero.id]: hero, [companion.id]: companion },
    partyIds: [hero.id, companion.id],
  },
})
console.log('Camp Banter Narration:\n', campRes.narration)
if (!campRes.narration.includes('Ilyra Vey')) {
  throw new Error('TEST 6 FAILED: Companion banter should feature Ilyra Vey!')
}
console.log('✅ TEST 6 PASSED: Companion camp conversation smoothly rendered!\n')

console.log('🎉 ALL BALDUR\'S GATE 3 IMMERSION & WORLD BUILDING TESTS PASSED! 🎉')
