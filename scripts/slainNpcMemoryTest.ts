import assert from 'node:assert'
import { createStarterGameState, enterScene, applyEffect } from '../shared/state'
import { buildStateContext } from '../server/ai/prompts'
import { askOfflineDM } from '../server/ai/offline'
import { defaultSpec, generateScene } from '../shared/sceneBuilder'
import type { GameState, Entity } from '../shared/types'

console.log('=== [Infinity World] Slain NPC Tracking & World Reactivity Test ===\n')

// Step 1: Start in a village scene with Captain Orson and Merchant Dania
const state = createStarterGameState()
const villageSpec = defaultSpec('village', 'Oakhollow Village', 'A peaceful village with market square', 'none', 1, 'slain_test_seed')
const villageScene = generateScene(villageSpec)
enterScene(state, villageScene)

const orson = Object.values(state.entities).find((e) => e.name.includes('Orson'))
const dania = Object.values(state.entities).find((e) => e.name.includes('Dania'))

assert(Boolean(orson), 'Captain Orson exists in village')
assert(Boolean(dania), 'Merchant Dania exists in village')
console.log(`[Step 1] Initial village state: Found ${orson!.name} (HP: ${orson!.hp}) and ${dania!.name} (HP: ${dania!.hp})`)

// Verify initial State Context shows both as living
let context = buildStateContext(state, state.leaderId)
assert(context.includes('Captain Orson'), 'Initial context includes Captain Orson in living entities')
assert(context.includes('Merchant Dania'), 'Initial context includes Merchant Dania in living entities')
assert(!context.includes('[DEAD / SLAIN CORPSE in this scene]'), 'No dead corpses initially')
console.log('✓ Initial state context correctly lists both NPCs as living.\n')

// Step 2: Party engages and slays Captain Orson
console.log('[Step 2] Slaying Captain Orson with lethal damage...')
const hero = state.entities[state.leaderId]
orson!.disposition = 'hostile'

// Apply lethal damage to Captain Orson
const damageLines = applyEffect(state, {
  type: 'damage',
  targetId: orson!.id,
  amount: 999,
})
console.log('Damage result:', damageLines)
assert.strictEqual(orson!.hp, 0, 'Captain Orson HP is 0')
assert(state.slain && state.slain.some((s) => s.includes('Orson')), 'state.slain records Captain Orson')
assert(!state.scene?.npcs.some((n) => n.id === orson!.id), 'Captain Orson removed from scene.npcs')
console.log(`✓ Captain Orson HP is 0, added to state.slain: [${state.slain.join(', ')}]`)
console.log(`✓ Removed from state.scene.npcs (remaining NPCs: ${state.scene?.npcs.map(n => n.name).join(', ')})\n`)

// Step 3: Verify buildStateContext distinguishes living from deceased
console.log('[Step 3] Verifying AI state context memory of slain NPC...')
state.log.push({
  id: 'combat_kill',
  kind: 'combat',
  text: '💀 Captain Orson is defeated!',
  ts: Date.now(),
})
state.log.push({
  id: 'combat_win',
  kind: 'combat',
  text: '🏆 Victory! All enemies in the chamber have fallen.',
  ts: Date.now(),
})

context = buildStateContext(state, state.leaderId)

// Must NOT list Captain Orson as living
const livingSection = context.split('Living Entities in Current Scene:')[1]?.split('Permanently Slain & Deceased Characters')[0] || ''
assert(!livingSection.includes('Captain Orson'), 'Captain Orson is NOT in Living Entities in Current Scene')
assert(livingSection.includes('Merchant Dania'), 'Merchant Dania is in Living Entities in Current Scene')

// MUST list Captain Orson under Permanently Slain & Deceased
const slainSection = context.split('Permanently Slain & Deceased Characters')[1]?.split('Inventory:')[0] || ''
assert(slainSection.includes('Captain Orson'), 'Captain Orson is explicitly in Permanently Slain & Deceased Characters')

// MUST preserve combat defeat in recentLogs
const recentSection = (context.split('Current Zone Conversation & Recent Context:')[1] || context.split('Recent Conversation & Narrative Context:')[1])?.split('Party Roster:')[0] || ''
assert(recentSection.includes('Captain Orson is defeated'), 'Recent combat defeat is preserved in recentLogs context')
console.log('✓ buildStateContext correctly segregates living vs slain NPCs and retains kill logs in context!\n')

// Step 4: Verify offline DM does not talk to dead NPC
console.log('[Step 4] Testing offline DM reaction to speaking with dead NPC...')
const deadTalkResp = askOfflineDM({
  kind: 'interact',
  actorId: state.leaderId,
  message: 'I speak with Captain Orson',
  state,
})
console.log('Narration when speaking to dead Orson:', deadTalkResp.narration)
assert(deadTalkResp.narration.toLowerCase().includes('dead') || deadTalkResp.narration.toLowerCase().includes('lifeless'), 'DM recognizes Orson is dead and will not speak')
console.log('✓ Attempting to speak to dead NPC correctly acknowledges their death.\n')

// Step 5: Leave scene and return, verify Orson is NOT resurrected
console.log('[Step 5] Leaving village and returning; verifying permanent death persistence...')
const forestSpec = defaultSpec('forest', 'Greenwood Trail', 'A quiet forest path', 'none', 1, 'slain_test_forest')
const forestScene = generateScene(forestSpec)
enterScene(state, forestScene)

assert.strictEqual(state.scene?.name, 'Greenwood Trail')
console.log('Moved to:', state.scene?.name)

// Return to Oakhollow Village
enterScene(state, villageScene)
console.log('Returned to:', state.scene?.name)

const orsonAfterReturn = Object.values(state.entities).find((e) => e.name.includes('Orson'))
const daniaAfterReturn = Object.values(state.entities).find((e) => e.name.includes('Dania'))

assert(!orsonAfterReturn, 'Captain Orson is NOT resurrected upon returning to village')
assert(Boolean(daniaAfterReturn), 'Merchant Dania is present upon returning to village')
console.log('✓ Captain Orson remains permanently dead upon returning to village (Merchant Dania is present)!\n')

console.log('🎉 ALL SLAIN NPC MEMORY & WORLD REACTIVITY TESTS PASSED!')

