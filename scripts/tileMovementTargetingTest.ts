/**
 * Verification Suite for Tile-Movement Targeting (Jump, Shadow Step, Fey Step):
 *  - Ensures tile-movement classification distinguishes movement from projectiles/Throw
 *  - Prevents jumping onto friendly NPCs, hostile enemies, party allies, obstacles, same tile, or out-of-range tiles
 *  - Allows jumping onto unoccupied walkable tiles (including tiles where previous occupants are dead)
 */
import assert from 'node:assert/strict'
import { ABILITIES, isTileMovementAbility, validateTileMovementDestination } from '../shared/rules'
import { createStarterGameState } from '../shared/state'
import type { Entity } from '../shared/types'

console.log('=== Running Tile Movement Targeting Verification Suite ===')

// 1. Classification checks
assert.equal(isTileMovementAbility(ABILITIES['jump']), true, 'jump must be a tile movement ability')
assert.equal(isTileMovementAbility(ABILITIES['shadow_step']), true, 'shadow_step must be a tile movement ability')
assert.equal(isTileMovementAbility(ABILITIES['shadow_teleport']), true, 'shadow_teleport must be a tile movement ability')
assert.equal(isTileMovementAbility(ABILITIES['fey_step']), true, 'fey_step must be a tile movement ability')

assert.equal(isTileMovementAbility(ABILITIES['throw_item']), false, 'throw_item is allowed to target entities and must not be classified as tile movement')
assert.equal(isTileMovementAbility(ABILITIES['ember_bolt']), false)
assert.equal(isTileMovementAbility(ABILITIES['fireball']), false)
assert.equal(isTileMovementAbility(ABILITIES['strike']), false)
assert.equal(isTileMovementAbility(ABILITIES['healing_draught']), false)
console.log('✅ Tile-movement vs attack/throw classification verified')

// 2. Destination validation checks
const state = createStarterGameState()
const actor = state.entities[state.leaderId]
actor.x = 5
actor.z = 5

const scene = state.scene!
// Clear obstacles around test region so we have deterministic empty & blocked tiles
scene.obstacles = [{ type: 'pillar', x: 7, z: 5, w: 1, d: 1 }]

const friendlyNpc: Entity = {
  ...actor,
  id: 'npc_merchant',
  name: 'Merchant Rowan',
  faction: 'npc',
  disposition: 'friendly',
  x: 6,
  z: 5,
  hp: 14,
  maxHp: 14,
}

const hostileEnemy: Entity = {
  ...actor,
  id: 'enemy_goblin',
  name: 'Goblin Raider',
  faction: 'enemy',
  disposition: 'hostile',
  x: 5,
  z: 7,
  hp: 12,
  maxHp: 12,
}

const partyAlly: Entity = {
  ...actor,
  id: 'hero_ally',
  name: 'Lyra Silverwind',
  faction: 'party',
  x: 4,
  z: 6,
  hp: 16,
  maxHp: 16,
}

const slainEnemy: Entity = {
  ...actor,
  id: 'slain_skeleton',
  name: 'Fallen Skeleton',
  faction: 'enemy',
  disposition: 'hostile',
  x: 6,
  z: 6,
  hp: 0,
  maxHp: 10,
}

const entities = [actor, friendlyNpc, hostileEnemy, partyAlly, slainEnemy]
const jump = ABILITIES['jump']

// Reject friendly NPC tile
const onNpc = validateTileMovementDestination(actor, { x: friendlyNpc.x, z: friendlyNpc.z }, jump, scene, entities)
assert.equal(onNpc.ok, false)
assert.equal(onNpc.reason, 'occupied')
assert.equal(onNpc.occupant?.id, friendlyNpc.id)
assert.ok(onNpc.message?.includes(friendlyNpc.name))

// Reject hostile enemy tile
const onEnemy = validateTileMovementDestination(actor, { x: hostileEnemy.x, z: hostileEnemy.z }, jump, scene, entities)
assert.equal(onEnemy.ok, false)
assert.equal(onEnemy.reason, 'occupied')
assert.equal(onEnemy.occupant?.id, hostileEnemy.id)

// Reject party ally tile
const onAlly = validateTileMovementDestination(actor, { x: partyAlly.x, z: partyAlly.z }, jump, scene, entities)
assert.equal(onAlly.ok, false)
assert.equal(onAlly.reason, 'occupied')

// Reject same tile
const onSelf = validateTileMovementDestination(actor, { x: actor.x, z: actor.z }, jump, scene, entities)
assert.equal(onSelf.ok, false)
assert.equal(onSelf.reason, 'same_tile')

// Reject out of range (> 5 cells)
const outOfRange = validateTileMovementDestination(actor, { x: 11, z: 5 }, jump, scene, entities)
assert.equal(outOfRange.ok, false)
assert.equal(outOfRange.reason, 'out_of_range')

// Reject solid obstacle tile
const onObstacle = validateTileMovementDestination(actor, { x: 7, z: 5 }, jump, scene, entities)
assert.equal(onObstacle.ok, false)
assert.equal(onObstacle.reason, 'obstructed')

// Allow empty walkable tile within 5 cells
const onEmpty = validateTileMovementDestination(actor, { x: 8, z: 6 }, jump, scene, entities)
assert.equal(onEmpty.ok, true, 'Empty walkable tile within Jump range must be valid')

// Allow tile with dead/slain entity
const onSlain = validateTileMovementDestination(actor, { x: slainEnemy.x, z: slainEnemy.z }, jump, scene, entities)
assert.equal(onSlain.ok, true, 'Tile with defeated creature (0 HP) should be jumpable')

console.log('✅ Tile-movement validation (occupied NPCs, allies, enemies, obstacles, range, dead tiles) verified')
console.log('=== ALL TILE MOVEMENT TARGETING CHECKS PASSED! ===')
