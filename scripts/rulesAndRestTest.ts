/**
 * Rules, Inventory Consumption & 5e Resting System Test Suite
 */
import { ABILITIES, resolveAbility, initialUses, checkAttackTerrain, rollDeathSave } from '../shared/rules'
import type { SceneBlueprint } from '../shared/types'
import {
  createStarterGameState,
  performShortRest,
  performLongRest,
  useInventoryItem,
  applyEffect,
  enterScene,
} from '../shared/state'
import { buildCampBlueprint } from '../shared/sceneBuilder'

console.log('=== [Infinity World] Running Rules, Inventory & Resting Tests ===')

// 1. Initial State Inventory
const state = createStarterGameState({
  character: {
    name: 'Sir Valen',
    archetype: 'vanguard',
  },
})

const hero = state.entities[state.partyIds[0]]
const companion = state.entities[state.partyIds[1]]

console.log(`[Init Hero] ${hero.name} (${hero.archetype}) HP: ${hero.hp}/${hero.maxHp}`)
console.log(`[Init Inventory]`, state.inventory)

const draught = state.inventory.find((i) => i.name === 'Healing Draught')
if (!draught || draught.quantity !== 2) {
  throw new Error(`Expected 2 Healing Draughts, got ${draught?.quantity}`)
}
console.log('✓ Initial inventory verified (2x Healing Draught, 4x Rations)')

// 2. Ability Uses Initialization
const secondWindUses = hero.abilityUses?.['second_wind']
if (secondWindUses !== 1) {
  throw new Error(`Expected second_wind uses to be 1, got ${secondWindUses}`)
}
console.log(`✓ Hero ability uses initialized: Second Wind (${secondWindUses}/1)`)

// 3. Resolve Healing Draught via resolveAbility -> removes item
hero.hp = 5
console.log(`[Damaged Hero] HP: ${hero.hp}/${hero.maxHp}`)

const ability = ABILITIES['healing_draught']
const outcome = resolveAbility(hero, ability, [hero])

const removeFx = outcome.effects.find((fx) => fx.type === 'remove_item')
if (!removeFx || removeFx.type !== 'remove_item' || removeFx.itemName !== 'Healing Draught') {
  throw new Error('resolveAbility for healing_draught did not emit remove_item effect!')
}

for (const fx of outcome.effects) {
  applyEffect(state, fx)
}

const draughtAfterUse = state.inventory.find((i) => i.name === 'Healing Draught')
if (!draughtAfterUse || draughtAfterUse.quantity !== 1) {
  throw new Error(`Expected 1 Healing Draught remaining, got ${draughtAfterUse?.quantity}`)
}
console.log(`✓ resolveAbility successfully consumed 1 Healing Draught (${draughtAfterUse.quantity} remaining)`)

// 4. Test useInventoryItem direct consumption & depletion
const useRes1 = useInventoryItem(state, 'Healing Draught', hero.id)
if (!useRes1.success) {
  throw new Error(`useInventoryItem failed: ${useRes1.message}`)
}
console.log(`[Use Item Result] ${useRes1.message}`)

const draughtDepleted = state.inventory.find((i) => i.name === 'Healing Draught')
if (draughtDepleted) {
  throw new Error('Healing Draught was not removed from inventory after quantity reached 0!')
}
console.log('✓ Healing Draught depleted to 0 and cleanly removed from party pack!')

// 5. Attempting to use depleted item fails
const useResEmpty = useInventoryItem(state, 'Healing Draught', hero.id)
if (useResEmpty.success) {
  throw new Error('useInventoryItem succeeded when item was empty!')
}
console.log(`✓ Attempting to use empty item correctly rejected: "${useResEmpty.message}"`)

// 6. Test Rations consumption
const rationsBefore = state.inventory.find((i) => i.name === 'Rations')
if (!rationsBefore || rationsBefore.quantity !== 4) {
  throw new Error(`Expected 4 Rations, got ${rationsBefore?.quantity}`)
}
const rationRes = useInventoryItem(state, 'Rations', hero.id)
if (!rationRes.success) throw new Error('Ration consumption failed')
const rationsAfter = state.inventory.find((i) => i.name === 'Rations')
if (!rationsAfter || rationsAfter.quantity !== 3) {
  throw new Error(`Expected 3 Rations left, got ${rationsAfter?.quantity}`)
}
console.log('✓ Rations consumed and decremented quantity (4 -> 3)')

// 7. Test 5e Ability Recharge and Resting System
// Give hero a short-rest ability (second_wind) and a long-rest ability (radiant_mend)
hero.abilities.push('radiant_mend')
hero.abilityUses = {
  second_wind: 0, // expended (1/short rest)
  radiant_mend: 0, // expended (3/long rest)
} as Record<string, number>
hero.hp = 6 // Wounded

console.log(`[Hero Before Short Rest] HP: ${hero.hp}/${hero.maxHp}, second_wind: ${hero.abilityUses.second_wind}, radiant_mend: ${hero.abilityUses.radiant_mend}`)

// In Combat Rest Check: cannot rest in combat
state.combat.active = true
const inCombatRest = performShortRest(state)
if (inCombatRest.success) {
  throw new Error('performShortRest succeeded while in combat!')
}
console.log(`✓ Resting during active combat correctly blocked: "${inCombatRest.message}"`)
state.combat.active = false

// Perform 5e Short Rest (1 Hour)
const shortRestRes = performShortRest(state)
if (!shortRestRes.success) {
  throw new Error(`performShortRest failed: ${shortRestRes.message}`)
}
console.log(`[Short Rest] HP healed: ${shortRestRes.healed[hero.id]}, Hero HP now: ${hero.hp}/${hero.maxHp}`)
console.log(`[Short Rest Recharges]`, shortRestRes.rechargedAbilities)

if (hero.abilityUses['second_wind'] !== 1) {
  throw new Error(`Expected second_wind to recharge to 1 on short rest, got ${hero.abilityUses['second_wind']}`)
}
if (hero.abilityUses['radiant_mend'] !== 0) {
  throw new Error(`radiant_mend (long_rest ability) should NOT recharge on short rest!`)
}
console.log('✓ Short Rest correctly rolled Hit Dice and recharged short_rest abilities (Second Wind) while leaving long_rest abilities expended!')

// 8. Perform 5e Long Rest (8 Hours / Camp)
// Add conditions to hero
hero.conditions.push({ id: 'poisoned', name: 'Poisoned', turns: 2 })
hero.conditions.push({ id: 'burning', name: 'Burning', turns: 2 })
hero.hp = 8

console.log(`[Hero Before Long Rest] HP: ${hero.hp}/${hero.maxHp}, conditions: ${hero.conditions.map((c) => c.id).join(', ')}`)

// 8a. Verify Long Rest outside of Camp is blocked
const outsideCampRes = performLongRest(state)
if (outsideCampRes.success) {
  throw new Error('performLongRest should NOT succeed outside of Camp Sanctuary!')
}
if (!outsideCampRes.message.includes('Camp')) {
  throw new Error(`Expected message to state Camp is required, got: ${outsideCampRes.message}`)
}
console.log('✓ Long Rest outside Camp correctly rejected: "A Long Rest (8 Hours) requires a safe sanctuary! Retreat to Camp before resting for the night."')

// 8b. Enter Camp Sanctuary and perform Long Rest
enterScene(state, buildCampBlueprint())
const longRestRes = performLongRest(state)
if (!longRestRes.success) {
  throw new Error(`performLongRest failed at camp: ${longRestRes.message}`)
}

if (hero.hp !== hero.maxHp) {
  throw new Error(`Expected hero HP to be fully restored (${hero.maxHp}), got ${hero.hp}`)
}
if (hero.conditions.some((c) => c.id === 'poisoned' || c.id === 'burning')) {
  throw new Error('Long rest failed to cleanse negative temporary conditions!')
}
const usesAfter = (hero.abilityUses || {}) as Record<string, number>
if (usesAfter['second_wind'] !== 1 || usesAfter['radiant_mend'] !== 3) {
  throw new Error(`Long rest failed to recharge all abilities: ${JSON.stringify(hero.abilityUses)}`)
}
console.log(`✓ Long Rest fully restored HP (${hero.hp}/${hero.maxHp}), cleansed conditions, and recharged all short & long rest abilities!`)

// 9. Terrain, Line of Sight, Cover & Obscuration Tests
console.log('\n--- Testing Terrain Attack Modifiers ---')
const testScene: Partial<SceneBlueprint> & { width: number; depth: number; obstacles: any[]; ambient: any } = {
  theme: 'crypt',
  width: 12,
  depth: 12,
  description: 'Test Chamber',
  obstacles: [
    // Solid wall at (4, 2)
    { x: 4, z: 2, type: 'wall' },
    // Low crate at (4, 5)
    { x: 4, z: 5, type: 'crate' },
  ],
  interactables: [],
  ambient: {
    skyColor: '#000000',
    groundColor: '#000000',
    fogColor: '#000000',
    fogDensity: 0,
    sunColor: '#ffffff',
    sunIntensity: 1,
    timeOfDay: 'underground',
    fogLevel: 'clear',
  },
}

const attacker = { ...hero, x: 2, z: 2 }
const targetBehindWall = { ...companion, id: 't_wall', x: 6, z: 2 }
const losRes = checkAttackTerrain(attacker, targetBehindWall, testScene as SceneBlueprint, false)
if (!losRes.blocked) {
  throw new Error('Expected attack to be blocked by solid wall obstacle!')
}
console.log(`✓ Line of sight correctly blocked by solid wall obstacle: "${losRes.blockedReason}"`)

// Partial cover: target at (5, 5) behind crate at (4, 5) from attacker at (2, 5)
const targetBehindCrate = { ...companion, id: 't_crate', x: 5, z: 5 }
const attackerCrate = { ...hero, x: 2, z: 5 }
const coverRes = checkAttackTerrain(attackerCrate, targetBehindCrate, testScene as SceneBlueprint, false)
if (coverRes.coverBonus !== 2) {
  throw new Error(`Expected +2 Cover Bonus from low obstacle, got ${coverRes.coverBonus}`)
}
console.log(`✓ Partial obstacle cover correctly awards +2 Defense: "${coverRes.coverReason}"`)

// Fog Obscuration
testScene.ambient.fogLevel = 'dense'
const distantTarget = { ...companion, id: 't_dist', x: 9, z: 5 }
const fogRes = checkAttackTerrain(attackerCrate, distantTarget, testScene as SceneBlueprint, false)
if (!fogRes.obscured) {
  throw new Error('Expected dense fog to impose obscuration disadvantage on distant target!')
}
console.log(`✓ Dense fog correctly imposes disadvantage on distant ranged attack: "${fogRes.obscuredReason}"`)

// 10. Downed State & 5e Death Saving Throws Tests
console.log('\n--- Testing Downed State & D&D 5e Death Saves ---')
// Apply lethal damage to companion
companion.hp = 10
applyEffect(state, { type: 'damage', targetId: companion.id, amount: 20 })

if (companion.hp !== 0) {
  throw new Error(`Expected companion HP to be 0, got ${companion.hp}`)
}
if (!companion.deathSaves || companion.deathSaves.dead || companion.deathSaves.stabilized) {
  throw new Error('Downed party character was not initialized with 5e deathSaves structure!')
}
if (!companion.conditions.some((c) => c.id === 'prone')) {
  throw new Error('Downed party character did not gain prone condition!')
}
console.log(`✓ Lethal damage knocked ${companion.name} unconscious without deleting them! Death saves initialized: 0✓ 0✗, Prone condition active.`)

// Test Death Save: Success roll (e.g. 14)
const saveSuccess = rollDeathSave(companion, () => 0.65) // 0.65 * 20 = 13 + 1 = 14
if (saveSuccess.newDeathSaves.successes !== 1 || saveSuccess.stabilized) {
  throw new Error(`Expected 1 success on roll >= 10, got ${saveSuccess.newDeathSaves.successes}`)
}
console.log(`✓ Death save roll >= 10 adds 1 success: "${saveSuccess.summary}"`)

// Test 3 Successes = Stabilized
companion.deathSaves = { successes: 2, failures: 1, stabilized: false, dead: false }
const saveStabilize = rollDeathSave(companion, () => 0.5) // roll 11
if (!saveStabilize.stabilized || !saveStabilize.newDeathSaves.stabilized) {
  throw new Error('Expected 3rd success to stabilize the hero!')
}
console.log(`✓ 3rd death save success successfully stabilizes hero: "${saveStabilize.summary}"`)

// Test Critical Failure (Nat 1) = 2 Failures
companion.deathSaves = { successes: 0, failures: 0, stabilized: false, dead: false }
const saveNat1 = rollDeathSave(companion, () => 0.0) // roll 1
if (saveNat1.newDeathSaves.failures !== 2) {
  throw new Error(`Expected Natural 1 to add 2 failures, got ${saveNat1.newDeathSaves.failures}`)
}
console.log(`✓ Natural 1 death save correctly applies 2 failures: "${saveNat1.summary}"`)

// Test 3 Failures = Dead
companion.deathSaves = { successes: 0, failures: 2, stabilized: false, dead: false }
const saveDead = rollDeathSave(companion, () => 0.1) // roll 3 (failure)
if (!saveDead.dead || !saveDead.newDeathSaves.dead) {
  throw new Error('Expected 3rd failure to result in dead=true!')
}
console.log(`✓ 3rd death save failure correctly marks character as dead: "${saveDead.summary}"`)

// Test Natural 20 = Instant 1 HP Revival!
companion.hp = 0
companion.deathSaves = { successes: 1, failures: 2, stabilized: false, dead: false }
const saveNat20 = rollDeathSave(companion, () => 0.999) // roll 20
if (!saveNat20.revived || saveNat20.newDeathSaves.failures !== 0 || saveNat20.newDeathSaves.successes !== 0) {
  throw new Error('Expected Natural 20 to trigger revived=true and reset saves!')
}
console.log(`✓ Natural 20 instantly triggers heroic adrenaline revival: "${saveNat20.summary}"`)

// Test Healing Draught on Downed Character Revives Them
companion.hp = 0
companion.deathSaves = { successes: 1, failures: 2, stabilized: false, dead: false }
state.inventory.push({
  name: 'Healing Draught',
  quantity: 1,
  kind: 'potion',
  description: 'Restores 2d4+2 HP.',
})

const reviveRes = useInventoryItem(state, 'Healing Draught', companion.id)
if (!reviveRes.success) {
  throw new Error(`Healing Draught revive failed: ${reviveRes.message}`)
}
if (companion.hp <= 0) {
  throw new Error(`Expected companion HP > 0 after drinking draught, got ${companion.hp}`)
}
if (companion.deathSaves !== undefined) {
  throw new Error('Death saves were not cleared upon receiving healing!')
}
if (companion.conditions.some((c) => c.id === 'prone')) {
  throw new Error('Prone condition was not cleared upon revival!')
}
console.log(`✓ Administering a Healing Draught revives downed hero (${companion.hp}/${companion.maxHp} HP), clears death saves, and stands them back up!`)

console.log('=== [Infinity World] All Rules, Inventory & Resting Tests PASSED! ===')
