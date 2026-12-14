import { createPartyMember, resolveAbility, ABILITIES, hasCondition } from '../shared/rules'
import { defaultSpec, generateScene } from '../shared/sceneBuilder'
import { applyEffect } from '../shared/state'
import type { GameState } from '../shared/types'
import { soundFX } from '../src/audio/SoundFX'
import { WorldRenderer } from '../src/engine/WorldRenderer'

console.log('=== [Infinity World] Running Vanish & Invisibility Test Suite ===')

// 1. Verify Audio Methods exist
if (typeof soundFX.playVanish !== 'function' || typeof soundFX.playReveal !== 'function') {
  throw new Error('FAIL: soundFX.playVanish or playReveal is missing!')
}
console.log('✓ soundFX.playVanish and playReveal verified!')

// 2. Verify WorldRenderer Methods exist on prototype
if (
  typeof WorldRenderer.prototype.playVanish !== 'function' ||
  typeof WorldRenderer.prototype.spawnVanishSmoke !== 'function' ||
  typeof WorldRenderer.prototype.spawnRevealBurst !== 'function'
) {
  throw new Error('FAIL: WorldRenderer vanish / reveal methods missing!')
}
console.log('✓ WorldRenderer.prototype.playVanish, spawnVanishSmoke, and spawnRevealBurst verified!')

// 3. Test Mechanics: Vanish, Hide, Shadow Walk, Smoke Veil
const rogue = createPartyMember('shadowblade', 'Shadow Rogue', 'p1', true)
const dummyTarget = createPartyMember('vanguard', 'Target Dummy', 'e1', false)
dummyTarget.faction = 'enemy'

const state: GameState = {
  version: 1,
  campaignTitle: 'Vanish Test',
  premise: 'Testing stealth and invisibility.',
  scene: generateScene(defaultSpec('crypt', 'Shadow Vault', 'A dark chamber.', 'light', 1), 'scene_test'),
  entities: { [rogue.id]: rogue, [dummyTarget.id]: dummyTarget },
  partyIds: [rogue.id],
  leaderId: rogue.id,
  combat: { active: false, round: 0, order: [], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 0 },
  inventory: [],
  quests: [],
  log: [],
  summary: '',
  visited: [],
}

// 3a. Vanish
const vanishRes = resolveAbility(rogue, ABILITIES['vanish'], [rogue])
vanishRes.effects.forEach((fx) => applyEffect(state, fx))
if (!hasCondition(rogue, 'hidden')) {
  throw new Error('FAIL: Vanish did not grant Hidden condition!')
}
console.log('✓ Vanish action applied Hidden condition! Line:', vanishRes.lines[0])

// 3b. Attack breaks Hidden condition and reveals the unit
const attackRes = resolveAbility(rogue, ABILITIES['twin_daggers'], [dummyTarget])
const removeHiddenFx = attackRes.effects.find((fx) => fx.type === 'remove_condition' && fx.conditionId === 'hidden')
if (!removeHiddenFx) {
  throw new Error('FAIL: Attacking while Hidden did not produce remove_condition for hidden!')
}
attackRes.effects.forEach((fx) => applyEffect(state, fx))
if (hasCondition(rogue, 'hidden')) {
  throw new Error('FAIL: Attacking while Hidden did not clear Hidden condition!')
}
console.log('✓ Attacking cleanly stripped Hidden condition and triggered reveal!')

// 3c. Smoke Veil
const smokeRes = resolveAbility(rogue, ABILITIES['smoke_veil'], [rogue])
smokeRes.effects.forEach((fx) => applyEffect(state, fx))
if (!hasCondition(rogue, 'hidden')) {
  throw new Error('FAIL: Smoke Veil did not grant Hidden condition!')
}
console.log('✓ Smoke Veil applied Hidden condition! Line:', smokeRes.lines[0])

console.log('\n=== [Infinity World] All Vanish & Invisibility Tests PASSED! ===')

