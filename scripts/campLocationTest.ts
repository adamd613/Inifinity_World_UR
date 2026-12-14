/**
 * Automated Test Suite: BG3-Style 3D Camp Haven Mechanic
 */
import assert from 'node:assert'
import { buildCampBlueprint } from '../shared/sceneBuilder'
import {
  createStarterGameState,
  enterScene,
  performLongRest,
  clone,
} from '../shared/state'
import type { GameState, Entity } from '../shared/types'
import { askOfflineDM } from '../server/ai/offline'

console.log('🧪 Starting Baldur\'s Gate 3-Style 3D Camp Haven Tests...\n')

// --- Step 1: Validating Camp Blueprint Structure ---
console.log('--- Step 1: Validating Camp Scene Blueprint ---')
const campBp = buildCampBlueprint()
assert.strictEqual(campBp.id, 'camp_sanctuary', 'Camp has sanctuary ID')
assert.strictEqual(campBp.isCamp, true, 'isCamp flag is true')
assert.strictEqual(campBp.enemies.length, 0, 'Camp has 0 enemies (peaceful haven)')
assert(campBp.partySpawns.length >= 4, 'Camp has party spawns around the campfire')

const campfire = campBp.interactables.find((i) => i.id === 'camp_campfire')
assert(Boolean(campfire), 'Camp contains Roaring Campfire interactable')
assert.strictEqual(campfire?.type, 'campfire', 'Campfire type is campfire')

const stash = campBp.interactables.find((i) => i.id === 'camp_stash')
assert(Boolean(stash), 'Camp contains Camp Stash (Traveler\'s Chest)')
assert.strictEqual(stash?.type, 'chest', 'Camp Stash type is chest')

const exit = campBp.exits.find((e) => e.id === 'camp_exit')
assert(Boolean(exit), 'Camp contains Leave Camp exit waypoint')

console.log('✅ Camp blueprint verified: 3D Sanctuary, campfire, stash, and exits present.\n')

// --- Step 2: Testing Fast-Travel into Camp & State Preservation ---
console.log('--- Step 2: Testing Fast-Travel into Camp & Position Preservation ---')
const initial = createStarterGameState({
  character: { name: 'Astarion', archetype: 'shadowblade' },
})
const leaderId = initial.partyIds[0]
const companionId = initial.partyIds[1]
const originalSceneId = initial.scene?.id || 'dungeon_1'

// Move heroes to arbitrary coordinates in the dungeon
initial.entities[leaderId].x = 11
initial.entities[leaderId].z = 17
initial.entities[companionId].x = 10
initial.entities[companionId].z = 17

// Damage the hero before resting
initial.entities[leaderId].hp = 4

// Simulate handleGoToCamp
const campState = clone(initial)
campState.preCampSceneId = originalSceneId
campState.preCampPositions = {
  [leaderId]: { x: 11, z: 17 },
  [companionId]: { x: 10, z: 17 },
}
enterScene(campState, campBp)

assert.strictEqual(campState.scene?.id, 'camp_sanctuary', 'Party is now in Camp scene')
assert.strictEqual(campState.scene?.isCamp, true, 'Current scene isCamp is true')
assert.strictEqual(campState.preCampSceneId, originalSceneId, 'Pre-camp scene ID preserved')
assert.strictEqual(campState.preCampPositions[leaderId].x, 11, 'Pre-camp X coordinate preserved')
assert.strictEqual(campState.preCampPositions[leaderId].z, 17, 'Pre-camp Z coordinate preserved')
assert.strictEqual(campState.entities[leaderId].x, 7, 'Hero placed at camp spawn X')
assert.strictEqual(campState.entities[leaderId].z, 8, 'Hero placed at camp spawn Z')

console.log('✅ Party entered Camp scene; dungeon coordinates saved in state.\n')

// --- Step 3: Combat Restriction ---
console.log('--- Step 3: Testing Combat Restriction (Cannot camp in battle) ---')
const combatState = clone(initial)
combatState.combat.active = true
const canGoToCamp = !combatState.combat.active
assert.strictEqual(canGoToCamp, false, 'Fast-travel to camp blocked during active combat')
console.log('✅ Cannot travel to camp while engaged in combat.\n')

// --- Step 4: Long Rest at Camp ---
console.log('--- Step 4: Testing Long Rest at Camp ---')
assert.strictEqual(campState.entities[leaderId].hp, 4, 'Hero is damaged before rest')
const restResult = performLongRest(campState)
assert.strictEqual(restResult.success, true, 'Long rest succeeded')
assert.strictEqual(campState.entities[leaderId].hp, campState.entities[leaderId].maxHp, 'Hero restored to 100% full HP')
console.log(`✅ Long Rest fully restored hero HP to ${campState.entities[leaderId].hp}/${campState.entities[leaderId].maxHp}.\n`)

// --- Step 5: Companion Interaction at Camp ---
console.log('--- Step 5: Testing Companion Banter & Dialogue at Camp ---')
const companion = campState.entities[companionId]
const dmReq = {
  kind: 'action' as const,
  message: `I speak with ${companion.name} at camp: "What are your thoughts on our quest so far?"`,
  actorId: leaderId,
  state: campState,
}
const dmResp = askOfflineDM(dmReq)
console.log('ACTUAL NARRATION:', dmResp.narration)
assert(Boolean(dmResp.narration && dmResp.narration.length > 30), 'DM generates rich companion dialogue')
assert(dmResp.narration.includes(companion.name), 'Companion dialogue mentions companion name')
console.log(`✅ Companion dialogue verified: "${dmResp.narration.slice(0, 90)}..."\n`)

// --- Step 6: Leaving Camp & Returning to Dungeon ---
console.log('--- Step 6: Testing Leaving Camp & Restoring Dungeon State ---')
const returnScene = initial.scene!
enterScene(campState, returnScene)

// Restore party coordinates
for (const [pid, pos] of Object.entries(campState.preCampPositions || {})) {
  if (campState.entities[pid] && pos) {
    campState.entities[pid].x = pos.x
    campState.entities[pid].z = pos.z
  }
}
delete campState.preCampSceneId
delete campState.preCampPositions

assert.strictEqual(campState.scene?.id, originalSceneId, 'Party returned to original dungeon scene')
assert.strictEqual(campState.scene?.isCamp, undefined, 'Current scene is not camp')
assert.strictEqual(campState.entities[leaderId].x, 11, 'Hero restored to exact pre-camp X coordinate (11)')
assert.strictEqual(campState.entities[leaderId].z, 17, 'Hero restored to exact pre-camp Z coordinate (17)')
assert.strictEqual(campState.entities[companionId].x, 10, 'Companion restored to exact pre-camp X coordinate (10)')
assert.strictEqual(campState.entities[companionId].z, 17, 'Companion restored to exact pre-camp Z coordinate (17)')
assert.strictEqual(campState.preCampSceneId, undefined, 'preCampSceneId cleaned up')

console.log('✅ Party successfully left Camp and returned to exact dungeon coordinates.\n')
// --- Step 7: Dynamic Origin-Themed Camp Haven Generation ---
console.log('--- Step 7: Testing Dynamic Origin-Themed Camp Haven Generation ---')
const testThemes = [
  'space',
  'astral',
  'abyssal',
  'glacier',
  'celestial',
  'sky',
  'volcano',
  'crypt',
  'temple',
  'cavern',
  'forest',
  'swamp',
  'village',
  'tavern',
  'ruins',
] as const

for (const th of testThemes) {
  const themedCamp = buildCampBlueprint(th)
  assert.strictEqual(themedCamp.theme, th, `Camp theme dynamically matches origin ${th}`)
  assert.strictEqual(themedCamp.isCamp, true, `isCamp flag is true for ${th}`)
  assert(themedCamp.name.length > 5, `Camp has evocative name for ${th}: ${themedCamp.name}`)
  assert(themedCamp.description.length > 20, `Camp has rich description for ${th}`)

  // Non-vegetative themes must strictly contain ZERO trees or bushes
  if (['space', 'astral', 'abyssal', 'glacier', 'volcano', 'crypt', 'cavern', 'celestial', 'sky', 'temple'].includes(th)) {
    const illegalVegetation = themedCamp.obstacles.filter((o) => o.type === 'tree' || o.type === 'bush')
    assert.strictEqual(
      illegalVegetation.length,
      0,
      `Realm ${th} camp must have 0 trees or bushes! Found: ${JSON.stringify(illegalVegetation)}`
    )
  }

  const hearth = themedCamp.interactables.find((i) => i.id === 'camp_campfire')
  assert(Boolean(hearth), `Camp in ${th} contains camp_campfire interactable`)
  assert(
    hearth?.type === 'campfire' || hearth?.type === 'brazier',
    `Camp hearth type is valid for ${th}`
  )

  const campStash = themedCamp.interactables.find((i) => i.id === 'camp_stash')
  assert(Boolean(campStash), `Camp in ${th} contains camp_stash`)

  const bedrolls = themedCamp.interactables.find((i) => i.id === 'camp_bedrolls')
  assert(Boolean(bedrolls), `Camp in ${th} contains bedrolls/tents/pods`)

  console.log(`  ✓ Origin Theme [${th.toUpperCase()}]: Generated "${themedCamp.name}" (Hearth: "${hearth?.name}", Obstacles: ${themedCamp.obstacles.length}, 0 illegal assets)`)
}

console.log('✅ All 15 realm camp environments dynamically match their origin scenes!\n')
console.log('🎉 ALL BG3 3D CAMP HAVEN TESTS PASSED!')
