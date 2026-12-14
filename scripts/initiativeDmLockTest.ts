/**
 * Verification Suite for Locking DM Choices & Freeform Actions During Initiative
 * + Seamless Post-Combat Narrative Continuation
 */
import assert from 'node:assert/strict'
import {
  applyEffect,
  buildPostCombatNarrationPrompt,
  createStarterGameState,
  makeLog,
  sceneLogMeta,
} from '../shared/state'
import { isDmChoiceLocked } from '../src/components/DMPanel'

console.log('=== Running Initiative DM Lock & Post-Combat Continuation Suite ===')

// 1. Pre-combat DM log starts unlocked, then locks on applyEffect({ type: 'start_combat' })
const state = createStarterGameState()
const scene = state.scene!
assert.ok(scene, 'Starter state must have an active scene')

const preCombatDm = makeLog(
  'dm',
  `The salt basin shimmers under twilight.\n\n* **[Action] Choice 1** Hold your ground.\n* **[Action] Choice 2** Advance cautiously.`,
  { speaker: 'Dungeon Master', ...sceneLogMeta(state) }
)
state.log.push(preCombatDm)

assert.equal(
  isDmChoiceLocked(preCombatDm, preCombatDm.id, scene, false),
  false,
  'Latest pre-combat DM choice should be unlocked before initiative starts'
)

// While in initiative (even before/without choicesLocked flag), isDmChoiceLocked returns true
assert.equal(
  isDmChoiceLocked(preCombatDm, preCombatDm.id, scene, true),
  true,
  'Active DM choices must lock immediately while in initiative'
)

// Entering combat via effect locks pre-existing scene DM choices permanently
applyEffect(state, { type: 'start_combat' })
assert.equal(state.combat.active, true)
assert.equal(
  preCombatDm.choicesLocked,
  true,
  'Pre-combat DM choices must be persisted as choicesLocked = true when combat starts'
)

// Even after combat ends, pre-combat choices stay locked as past choices
applyEffect(state, { type: 'end_combat' })
assert.equal(state.combat.active, false)
assert.equal(
  isDmChoiceLocked(preCombatDm, preCombatDm.id, scene, false),
  true,
  'Pre-combat choices must remain locked as past choices after combat ends'
)

// Fresh post-combat DM continuation entry becomes the only active choice block once out of initiative
const postCombatDm = makeLog(
  'dm',
  `Silence settles over ${scene.name}.\n\n* **[Investigate]** Inspect the fallen archers.\n* **[Travel]** Press deeper into the basin.`,
  { speaker: 'Dungeon Master', ...sceneLogMeta(state) }
)
state.log.push(postCombatDm)
assert.equal(
  isDmChoiceLocked(postCombatDm, postCombatDm.id, scene, false),
  false,
  'Post-combat DM continuation choices should be unlocked when out of initiative'
)
console.log('✅ Choice locking before, during, and after initiative verified')

// 2. buildPostCombatNarrationPrompt builds accurate context for victory and manual combat exit
const enemy = Object.values(state.entities).find((e) => e.faction === 'enemy')
if (enemy) {
  enemy.hp = 0
}
const victoryPrompt = buildPostCombatNarrationPrompt(state, 'victory')
assert.ok(victoryPrompt.includes('[Post-Combat Narrative Continuation'), 'Victory prompt should have continuation header')
assert.ok(victoryPrompt.includes(scene.name), 'Victory prompt should include current scene name')
if (enemy) {
  assert.ok(victoryPrompt.includes(enemy.name), 'Victory prompt should mention defeated enemy name')
}
assert.ok(
  victoryPrompt.includes('fresh [Tag] exploration choices'),
  'Victory prompt should instruct the DM to present fresh exploration choices'
)

const endedPrompt = buildPostCombatNarrationPrompt(state, 'combat_ended')
assert.ok(endedPrompt.includes('Initiative ended'), 'Combat-ended prompt should explain initiative ended')
assert.ok(endedPrompt.includes(scene.name), 'Combat-ended prompt should include scene name')
assert.ok(endedPrompt.includes('fresh [Tag] exploration choices'), 'Combat-ended prompt should ask for fresh choices')
console.log('✅ Post-combat DM continuation prompt generation verified')

console.log('=== ALL INITIATIVE DM LOCK CHECKS PASSED! ===')
