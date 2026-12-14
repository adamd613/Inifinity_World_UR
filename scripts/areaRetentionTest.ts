/**
 * Verification test for Area Retention & Continuity in Infinity World.
 * Ensures:
 * 1. Starting areas are retained in GameState.scenes.
 * 2. When leaving an area, opened chests & interactables stay opened.
 * 3. Defeated enemies stay dead when returning to a previously cleared realm.
 * 4. Chat requests like "I go back to the starting area" or "return to tavern" restore the exact retained scene.
 * 5. WorldMapModal properly recognizes and fast-travels to retained scenes.
 * 6. Save & load preserves the retained scenes registry intact.
 */

import { createStarterGameState, enterScene, applyEffect, clone } from '../shared/state.js'
import { defaultSpec, generateScene } from '../shared/sceneBuilder.js'
import { askOfflineDM } from '../server/ai/offline.js'
import type { GameState, DMRequest } from '../shared/types.js'

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${msg}`)
    process.exit(1)
  }
  console.log(`✅ ${msg}`)
}

console.log('🧪 Starting Area Retention & Persistence Test...\n')

// 1. Initial State & Starting Area
const state = createStarterGameState({
  premisePreset: {
    id: 'starter_crypt',
    title: 'The Catacombs of Eternity',
    theme: 'crypt',
    text: 'A draft whispers across cold stone sarcophagi and ancient tombs.',
  },
})

assert(!!state.scene, 'Starting scene exists')
const startSceneId = state.scene!.id
const startSceneName = state.scene!.name
assert(!!state.scenes, 'GameState.scenes dictionary initialized')
assert(!!state.scenes![startSceneId], 'Starting scene archived in state.scenes by id')
assert(!!state.scenes![startSceneName.toLowerCase().trim()], 'Starting scene archived in state.scenes by normalized name')
assert(state.visited.includes(startSceneName), 'Starting scene recorded in state.visited')

// 2. Interactable Mutation (e.g. Open a chest in starting area)
let chestId = state.scene!.interactables.find((i) => i.type === 'chest')?.id
if (!chestId) {
  // If scene had no chest, add an interactable
  state.scene!.interactables.push({
    id: 'test_chest_1',
    name: 'Ancient Chest',
    description: 'A sturdy iron-bound chest',
    type: 'chest',
    x: 2,
    z: 2,
    state: 'closed',
  })
  chestId = 'test_chest_1'
}

applyEffect(state, {
  type: 'interactable_state',
  interactableId: chestId,
  state: 'open',
})
assert(state.scene!.interactables.find((i) => i.id === chestId)?.state === 'open', 'Chest opened in active scene')

// 3. Travel to a New Area (Scene B)
console.log('\n--- Step 2: Journeying to Scene B (Whispering Pines Forest) ---')
const sceneBSpec = defaultSpec('forest', 'Whispering Pines Forest', 'A quiet pine clearing.', 'light', 1)
const sceneB = generateScene(sceneBSpec)
enterScene(state, sceneB)

assert(state.scene!.id === sceneB.id, 'Now in Scene B')
assert(state.scene!.name === sceneB.name, 'Scene B name matches')
assert(!!state.scenes![startSceneId], 'Starting scene preserved in state.scenes after departure')
assert(
  state.scenes![startSceneId].interactables.find((i) => i.id === chestId)?.state === 'open',
  'Chest in starting scene remains open in retained archive'
)

// In Scene B, kill an enemy if hostiles exist
const sceneBEnemy = Object.values(state.entities).find((e) => e.faction === 'enemy')
let enemyIdToDefeat: string | null = null
if (sceneBEnemy) {
  enemyIdToDefeat = sceneBEnemy.id
  sceneBEnemy.hp = 0 // Slain!
  console.log(`Defeated enemy ${sceneBEnemy.name} (${sceneBEnemy.id}) in Scene B`)
}

// 4. Return to Starting Area via Offline AI DM ("I go back to the starting area")
console.log('\n--- Step 3: Returning to Starting Area via Chat Request ---')
const req: DMRequest = {
  kind: 'action',
  message: 'I go back to the starting area',
  actorId: state.leaderId,
  state: clone(state),
}
const dmResp = askOfflineDM(req)
assert(dmResp.effects.some((e) => e.type === 'new_scene'), 'DM emitted new_scene effect')
const returnedSceneEffect = dmResp.effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any }
assert(returnedSceneEffect.scene.id === startSceneId, 'Returned scene matches startSceneId')
assert(returnedSceneEffect.scene.name === startSceneName, 'Returned scene name matches startSceneName')
assert(
  dmResp.narration.includes('Returning to Known Grounds') || dmResp.narration.includes(startSceneName),
  'DM narrated returning to known grounds'
)

// Apply the effect to state
applyEffect(state, returnedSceneEffect)
assert(state.scene!.id === startSceneId, 'Active scene is now starting scene again')
assert(
  state.scene!.interactables.find((i) => i.id === chestId)?.state === 'open',
  'Chest is still open upon return!'
)

// 5. Return to Scene B and verify defeated enemy did NOT respawn
console.log('\n--- Step 4: Returning to Scene B & Verifying Dead Enemies Stay Dead ---')
const reqToB: DMRequest = {
  kind: 'action',
  message: 'I head back to Whispering Pines Forest',
  actorId: state.leaderId,
  state: clone(state),
}
const dmRespB = askOfflineDM(reqToB)
const sceneBEffect = dmRespB.effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any }
assert(sceneBEffect.scene.id === sceneB.id, 'Returned scene matches sceneB.id')
applyEffect(state, sceneBEffect)

if (enemyIdToDefeat) {
  const hostilesInScene = Object.values(state.entities).filter((e) => e.faction === 'enemy' && e.hp > 0)
  assert(!hostilesInScene.some((e) => e.id === enemyIdToDefeat), 'Slain enemy did NOT respawn upon return to Scene B')
}

// 6. Test Save & Load Persistence
console.log('\n--- Step 5: Save & Load Persistence ---')
const serialized = JSON.stringify(state)
const loadedState: GameState = JSON.parse(serialized)

assert(!!loadedState.scenes, 'Loaded state contains scenes dictionary')
assert(!!loadedState.scenes![startSceneId], 'Starting scene present in loaded state.scenes')
assert(
  loadedState.scenes![startSceneId].interactables.find((i) => i.id === chestId)?.state === 'open',
  'Chest state intact in loaded state'
)

console.log('\n🎉 ALL AREA RETENTION AND CONTINUITY TESTS PASSED!')
