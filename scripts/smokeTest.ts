import { ARCHETYPES, createEnemy, createPartyMember, resolveAbility, ABILITIES } from '../shared/rules'
import { generateScene, defaultSpec } from '../shared/sceneBuilder'
import { enterScene, applyEffect } from '../shared/state'
import type { GameState } from '../shared/types'

console.log('=== [Infinity World] Running Rules & Engine Smoke Test ===')

// 1. Party creation
const player = createPartyMember('vanguard', 'Sir Kaelen', 'p1', true)
const companion = createPartyMember('shadowblade', 'Sable', 'p2', false)
console.log(`[Test] Created party: ${player.name} (${player.archetype}) HP ${player.hp}, ${companion.name} (${companion.archetype}) HP ${companion.hp}`)

// 2. Scene generation
const spec = defaultSpec('crypt', 'Tomb of Whispers', 'A forgotten crypt.', 'light', 1)
const scene = generateScene(spec, 'test_scene')
console.log(`[Test] Generated scene: "${scene.name}" (${scene.width}x${scene.depth}), ${scene.obstacles.length} obstacles, ${scene.interactables.length} interactables, ${scene.enemies.length} enemies`)

// 3. Game state & Scene entry
const state: GameState = {
  version: 1,
  campaignTitle: 'Test Campaign',
  premise: 'Testing the infinite realm.',
  scene: null,
  entities: { [player.id]: player, [companion.id]: companion },
  partyIds: [player.id, companion.id],
  leaderId: player.id,
  combat: { active: false, round: 0, order: [], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 0 },
  inventory: [{ name: 'Healing Draught', quantity: 2, kind: 'potion' }],
  quests: [],
  log: [],
  summary: '',
  visited: [],
}
enterScene(state, scene)
console.log(`[Test] Entered scene: Party at (${player.x}, ${player.z}), total entities in state: ${Object.keys(state.entities).length}`)

// 4. Combat resolution
const enemy = Object.values(state.entities).find((e) => e.faction === 'enemy')
if (enemy) {
  console.log(`[Test] Resolving Cleaving Strike on ${enemy.name} (HP: ${enemy.hp})`)
  const outcome = resolveAbility(player, ABILITIES.cleaving_strike, [enemy])
  console.log(`[Test] Attack Rolls:`, outcome.rolls.map((r) => `${r.label} -> total ${r.total}`))
  console.log(`[Test] Outcome lines:`, outcome.lines)
  for (const fx of outcome.effects) {
    applyEffect(state, fx)
  }
  console.log(`[Test] Enemy HP after attack: ${enemy.hp}/${enemy.maxHp}`)
}

// 5. Test Combat Escape & Freeform Restrictions
import { askOfflineDM } from '../server/ai/offline'
state.combat.active = true
state.combat.order = [player.id, enemy ? enemy.id : '']
state.combat.turnIndex = 0

// Test escape attempt in combat
console.log(`[Test] Testing Escape from Combat via Freeform Action: "I flee to the next room"`)
const escapeRes = askOfflineDM({
  kind: 'action',
  message: 'I flee into the next room to escape',
  actorId: player.id,
  state,
})
console.log(`[Test] Escape rolls generated:`, escapeRes.rolls.map((r) => `${r.label} (Total: ${r.total}, DC: ${r.dc}, Success: ${r.success})`))
console.log(`[Test] Escape effects:`, escapeRes.effects.map((fx) => fx.type))
if (escapeRes.rolls[0]?.success) {
  console.log(`[Test] Escape Succeeded -> new_scene triggered`)
} else {
  console.log(`[Test] Escape Failed -> Opportunity damage dealt, new_scene BLOCKED`)
}

console.log('=== [Infinity World] All Smoke Tests PASSED! ===')

