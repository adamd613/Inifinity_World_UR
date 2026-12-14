import assert from 'node:assert/strict'
import {
  applyEffect,
  clone,
  createStarterGameState,
  hostiles,
  orderEffectsForExecution,
} from '../shared/state.js'
import {
  processGeminiFunctionCalls,
  reconcileCombatEffects,
} from '../shared/aiGeminiShared.js'
import { resolveUnitVisualSpec } from '../src/engine/CharacterAssembler.js'
import type { DMRequest, Effect, Entity } from '../shared/types.js'

function createTavernStateWithFriendlyNpc(): { state: ReturnType<typeof createStarterGameState>; barkeepId: string } {
  const state = createStarterGameState({
    premisePreset: {
      id: 'test_tavern',
      title: 'The Hearth & Tankard',
      theme: 'tavern',
      text: 'A warm tavern with travelers.',
    },
  })

  // Clear existing non-party entities and add one deterministic friendly NPC
  for (const id of Object.keys(state.entities)) {
    if (state.entities[id].faction !== 'party') delete state.entities[id]
  }
  if (state.scene) {
    state.scene.enemies = []
    state.scene.npcs = []
  }

  const barkeepId = 'npc_garrick'
  const barkeep: Entity = {
    id: barkeepId,
    name: 'Garrick the Barkeep',
    faction: 'npc',
    isNpc: true,
    x: 6,
    z: 6,
    hp: 14,
    maxHp: 14,
    defense: 12,
    speed: 6,
    attributes: { might: 10, agility: 10, resilience: 10, intellect: 10, awareness: 10, presence: 12 },
    abilities: ['rusty_scimitar'],
    conditions: [],
    level: 1,
    xp: 0,
    color: '#10b981',
    disposition: 'friendly',
    role: 'Tavernkeeper',
    description: 'A friendly tavernkeeper wiping down the bar.',
  }
  state.entities[barkeepId] = barkeep
  state.scene?.npcs.push({
    id: barkeepId,
    name: barkeep.name,
    x: barkeep.x,
    z: barkeep.z,
    disposition: 'friendly',
    role: barkeep.role,
    description: barkeep.description || '',
  })

  return { state, barkeepId }
}

console.log('🧪 Running Hostile NPC Spawn & Friendly Preservation Tests...\n')

// Test 1: spawn_npc(disposition: 'hostile') + trigger_combat preserves friendly NPCs and spawns scaled hostile NPC
{
  const { state, barkeepId } = createTavernStateWithFriendlyNpc()
  const req: DMRequest = {
    kind: 'action',
    message: 'I scan the tavern entrance for trouble.',
    actorId: state.leaderId,
    state: clone(state),
  }
  const processed = processGeminiFunctionCalls(
    [
      {
        name: 'spawn_npc',
        args: {
          name: 'Vex the Cutthroat',
          role: 'Guild Assassin',
          description: 'A cloaked assassin stepping through the tavern doorway with twin daggers.',
          disposition: 'hostile',
          placement: 'edge',
        },
      },
      { name: 'trigger_combat', args: { reason: 'Vex the Cutthroat ambushes the party' } },
    ],
    req,
    'A cloaked assassin steps out of the shadows!'
  )

  for (const fx of orderEffectsForExecution(processed.effects)) {
    applyEffect(state, fx)
  }

  assert.equal(state.entities[barkeepId].faction, 'npc', 'Friendly barkeep faction must remain npc')
  assert.equal(state.entities[barkeepId].disposition, 'friendly', 'Friendly barkeep disposition must remain friendly')

  const vex = Object.values(state.entities).find((e) => e.name === 'Vex the Cutthroat')
  assert.ok(vex, 'Hostile NPC Vex the Cutthroat must spawn into state.entities')
  assert.equal(vex.isNpc, true, 'Hostile spawned NPC preserves isNpc: true')
  assert.equal(vex.faction, 'enemy', 'Hostile spawned NPC has faction: enemy')
  assert.equal(vex.disposition, 'hostile', 'Hostile spawned NPC has disposition: hostile')
  assert.ok((vex.xpValue || 0) > 0, 'Hostile spawned NPC has positive xpValue')
  assert.ok((vex.cr || 0) > 0, 'Hostile spawned NPC has positive CR')
  assert.equal(vex.color, '#dc2626', 'Hostile spawned NPC uses hostile red color')
  assert.ok(vex.abilities.length > 0, 'Hostile spawned NPC has combat abilities')
  assert.equal(hostiles(state).length, 1, 'Exactly 1 hostile exists (Vex, not Garrick)')
  console.log('✅ Test 1 passed: spawn_npc(hostile) + trigger_combat preserves friendly NPCs')
}

// Test 2: Reverse tool order (trigger_combat before spawn_npc) orders spawn_npc before start_combat and preserves friendly NPC
{
  const { state, barkeepId } = createTavernStateWithFriendlyNpc()
  const req: DMRequest = {
    kind: 'action',
    message: 'I listen for footsteps outside.',
    actorId: state.leaderId,
    state: clone(state),
  }
  const processed = processGeminiFunctionCalls(
    [
      { name: 'trigger_combat', args: { reason: 'Bandit ambush' } },
      {
        name: 'spawn_npc',
        args: {
          name: 'Blackthorn Bandit',
          role: 'Bandit Marauder',
          description: 'A scarred bandit rushing in.',
          disposition: 'hostile',
          placement: 'edge',
        },
      },
    ],
    req
  )

  const spawnIdx = processed.effects.findIndex((e) => e.type === 'spawn_npc')
  const startIdx = processed.effects.findIndex((e) => e.type === 'start_combat')
  assert.ok(spawnIdx >= 0 && startIdx > spawnIdx, 'spawn_npc must be ordered before start_combat even when trigger_combat came first')
  assert.ok(
    !processed.effects.some((e) => e.type === 'set_disposition' && e.targetId === barkeepId),
    'Must NOT emit set_disposition targeting friendly barkeep'
  )

  for (const fx of processed.effects) applyEffect(state, fx)
  assert.equal(state.entities[barkeepId].disposition, 'friendly')
  assert.equal(hostiles(state).length, 1)
  console.log('✅ Test 2 passed: Reverse tool order (trigger_combat before spawn_npc) keeps friendly NPC intact')
}

// Test 3: Multi-NPC squad spawn (count: 3, placement: 'edge') creates 3 distinct hostile NPCs on valid distinct tiles
{
  const { state, barkeepId } = createTavernStateWithFriendlyNpc()
  const req: DMRequest = {
    kind: 'action',
    message: 'Check the tavern entrance.',
    actorId: state.leaderId,
    state: clone(state),
  }
  const processed = processGeminiFunctionCalls(
    [
      {
        name: 'spawn_npc',
        args: {
          name: 'Redblade Marauder',
          role: 'Brigand',
          description: 'Armed street marauder.',
          disposition: 'hostile',
          count: 3,
          placement: 'edge',
        },
      },
      { name: 'trigger_combat', args: { reason: 'Redblade Marauders storm inside' } },
    ],
    req
  )

  for (const fx of orderEffectsForExecution(processed.effects)) applyEffect(state, fx)
  const spawned = Object.values(state.entities).filter((e) => e.name.startsWith('Redblade Marauder'))
  assert.equal(spawned.length, 3, 'Must spawn 3 distinct hostile squad members')
  const coords = new Set(spawned.map((e) => `${e.x},${e.z}`))
  assert.equal(coords.size, 3, 'All 3 spawned hostile NPCs must occupy distinct tiles')
  assert.equal(state.entities[barkeepId].disposition, 'friendly')
  console.log('✅ Test 3 passed: Multi-NPC squad spawn places 3 distinct hostile NPCs on distinct tiles')
}

// Test 4: Missing-spawn safeguard synthesizes hostile arrivals from trigger_combat reason
{
  const { state, barkeepId } = createTavernStateWithFriendlyNpc()
  const req: DMRequest = {
    kind: 'action',
    message: 'I raise my ale mug.',
    actorId: state.leaderId,
    state: clone(state),
  }
  const processed = processGeminiFunctionCalls(
    [{ name: 'trigger_combat', args: { reason: 'Two Crimson Syndicate thugs burst into the tavern' } }],
    req,
    'The tavern doors fly open as armed men stride inside!'
  )

  for (const fx of orderEffectsForExecution(processed.effects)) applyEffect(state, fx)
  assert.equal(state.entities[barkeepId].disposition, 'friendly', 'Barkeep must stay friendly')
  const thugs = Object.values(state.entities).filter((e) => e.name.includes('Crimson Syndicate Thug'))
  assert.equal(thugs.length, 2, 'Should synthesize 2 Crimson Syndicate Thug hostile NPCs')
  assert.ok(thugs.every((t) => t.faction === 'enemy' && t.disposition === 'hostile'))
  console.log('✅ Test 4 passed: Missing-spawn safeguard synthesizes 2 hostile thugs and preserves barkeep')
}

// Test 5: Deferred two-pass reconciliation uses Pass 2 narration
{
  const { state, barkeepId } = createTavernStateWithFriendlyNpc()
  const req: DMRequest = {
    kind: 'action',
    message: 'What happens at the door?',
    actorId: state.leaderId,
    state: clone(state),
  }
  const pass1 = processGeminiFunctionCalls(
    [{ name: 'trigger_combat', args: { reason: 'Ambush at the tavern entrance' } }],
    req,
    '',
    { deferEmptyCombatReconcile: true }
  )
  assert.equal(pass1.effects.filter((e) => e.type === 'spawn_npc').length, 0, 'Pass 1 defers synthesis when narration is empty')

  const pass2Narration = 'Three **Ironfang Bandits** kick open the door and level rusted crossbows at your table!'
  reconcileCombatEffects(pass1.effects, req, pass2Narration, pass1.combatReason)

  for (const fx of pass1.effects) applyEffect(state, fx)
  assert.equal(state.entities[barkeepId].disposition, 'friendly')
  const bandits = Object.values(state.entities).filter((e) => e.name.includes('Ironfang Bandit'))
  assert.equal(bandits.length, 3, 'Pass 2 reconciliation must spawn 3 Ironfang Bandits')
  console.log('✅ Test 5 passed: Deferred two-pass reconciliation spawns 3 Ironfang Bandits from Pass 2 narration')
}

// Test 6: Confused set_disposition for a non-existent new NPC converts into hostile spawn_npc
{
  const { state, barkeepId } = createTavernStateWithFriendlyNpc()
  const req: DMRequest = {
    kind: 'action',
    message: 'I watch the rafters.',
    actorId: state.leaderId,
    state: clone(state),
  }
  const processed = processGeminiFunctionCalls(
    [
      { name: 'set_disposition', args: { targetId: 'Shadow Assassin', disposition: 'hostile' } },
      { name: 'trigger_combat', args: { reason: 'Shadow Assassin drops from the rafters' } },
    ],
    req
  )

  const spawnFx = processed.effects.find((e) => e.type === 'spawn_npc' && e.name === 'Shadow Assassin')
  assert.ok(spawnFx, 'Non-existent set_disposition target must convert into hostile spawn_npc')
  for (const fx of orderEffectsForExecution(processed.effects)) applyEffect(state, fx)
  const assassin = Object.values(state.entities).find((e) => e.name === 'Shadow Assassin')
  assert.ok(assassin && assassin.faction === 'enemy' && assassin.disposition === 'hostile')
  assert.equal(state.entities[barkeepId].disposition, 'friendly')
  console.log('✅ Test 6 passed: set_disposition for non-existent NPC converts to hostile spawn_npc')
}

// Test 7: Mid-combat hostile spawn_npc adds reinforcement into state.combat.order and combatantResources
{
  const { state } = createTavernStateWithFriendlyNpc()
  state.combat = {
    active: true,
    round: 1,
    order: [...state.partyIds],
    turnIndex: 0,
    actionAvailable: true,
    bonusAvailable: true,
    movementLeft: 6,
    combatantResources: {},
  }

  applyEffect(state, {
    type: 'spawn_npc',
    id: 'npc_reinforce_1',
    name: 'Syndicate Crossbowman',
    role: 'Sharpshooter',
    description: 'A crossbowman bursting in mid-fight.',
    disposition: 'hostile',
    placement: 'edge',
  })

  assert.ok(state.combat.order.includes('npc_reinforce_1'), 'Mid-combat hostile spawn must enter combat.order')
  assert.ok(
    Boolean(state.combat.combatantResources?.['npc_reinforce_1']),
    'Mid-combat hostile spawn must initialize combatantResources'
  )
  assert.ok(
    state.entities['npc_reinforce_1'].abilities.includes('shortbow'),
    'Ranged hostile NPC role gets shortbow ability'
  )
  console.log('✅ Test 7 passed: Mid-combat hostile spawn_npc registers in combat.order and combatantResources')
}

// Test 8: Legitimate provocation preserved vs external target attack
{
  const { state, barkeepId } = createTavernStateWithFriendlyNpc()
  // 8a: Direct provocation of existing NPC
  const reqDirect: DMRequest = {
    kind: 'action',
    message: 'I am here to KILL you [attack]',
    actorId: state.leaderId,
    state: clone(state),
  }
  const directRes = processGeminiFunctionCalls([{ name: 'trigger_combat', args: {} }], reqDirect)
  assert.ok(
    directRes.effects.some((e) => e.type === 'set_disposition' && e.targetId === barkeepId && e.disposition === 'hostile'),
    'Direct provocation without external foe still turns existing NPC hostile'
  )

  // 8b: Player attacks external bounty hunters while Garrick is in the room
  const reqExternal: DMRequest = {
    kind: 'action',
    message: 'I attack the bounty hunters at the door',
    actorId: state.leaderId,
    state: clone(state),
  }
  const externalRes = processGeminiFunctionCalls([{ name: 'trigger_combat', args: {} }], reqExternal)
  assert.ok(
    !externalRes.effects.some((e) => e.type === 'set_disposition' && e.targetId === barkeepId),
    'Attacking external bounty hunters must NOT turn friendly Garrick hostile'
  )
  assert.ok(
    externalRes.effects.some((e) => e.type === 'spawn_npc' && e.disposition === 'hostile'),
    'External combat without explicit spawn synthesizes hostile newcomers instead'
  )
  console.log('✅ Test 8 passed: Direct provocation preserved while external foe attack does not blame bystander')
}

// Test 9: orderEffectsForExecution ordering guarantee
{
  const mixed: Effect[] = [
    { type: 'start_combat' },
    { type: 'damage', targetId: 'x', amount: 5 },
    { type: 'recruit_npc', npcName: 'Ally' },
    { type: 'set_disposition', targetId: 'npc_1', disposition: 'hostile' },
    { type: 'spawn_npc', name: 'New Foe', role: 'Bandit', description: 'Bandit', disposition: 'hostile' },
    { type: 'spawn_enemy', template: 'gnoll_hunter' },
  ]
  const ordered = orderEffectsForExecution(mixed)
  const types = ordered.map((e) => e.type)
  assert.deepEqual(types, ['spawn_npc', 'spawn_enemy', 'set_disposition', 'damage', 'recruit_npc', 'start_combat'])
  console.log('✅ Test 9 passed: orderEffectsForExecution sorts spawn -> set_disposition -> other -> start_combat')
}

// Test 10: resolveUnitVisualSpec equips hostile bandit/assassin NPCs with weapons
{
  const assassinSpec = resolveUnitVisualSpec(
    {
      id: 'npc_a',
      name: 'Shadow Assassin',
      role: 'Syndicate Cutthroat',
      faction: 'enemy',
      disposition: 'hostile',
      isNpc: true,
    },
    'tavern'
  )
  assert.equal(assassinSpec.kind, 'humanoid')
  assert.notEqual(assassinSpec.weaponStyle, 'none', 'Hostile assassin NPC must carry a weapon')

  const genericHostileSpec = resolveUnitVisualSpec(
    {
      id: 'npc_b',
      name: 'Rival Mercenary',
      role: 'Hired Blade',
      faction: 'enemy',
      disposition: 'hostile',
      isNpc: true,
    },
    'village'
  )
  assert.equal(genericHostileSpec.kind, 'humanoid')
  assert.notEqual(genericHostileSpec.weaponStyle, 'none', 'Generic hostile NPC must carry a weapon')
  console.log('✅ Test 10 passed: Hostile NPC visual specs resolve as armed humanoids')
}

console.log('\n🎉 ALL HOSTILE NPC SPAWN & FRIENDLY PRESERVATION TESTS PASSED!')
