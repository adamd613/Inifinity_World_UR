import * as THREE from 'three'
import type { ArchetypeId, Entity, GameState, SceneBlueprint } from '../shared/types'
import { buildGrid, isWalkable } from '../shared/grid'
import { resolveSurfaceAlchemy, applyLightningToSurfaces } from '../shared/surfaceAlchemy'
import {
  ABILITIES,
  checkAttackTerrain,
  chooseTacticalEnemyPlan,
  computeTacticalHitPreview,
  createPartyMember,
  resolveAbility,
  resolveKnockbackPhysics,
  resolveSurfaceEffect,
  resolveThrowItem,
} from '../shared/rules'
import { createStarterGameState, applyEffect } from '../shared/state'
import {
  checkPassivePerception,
  disarmTrap,
  fireSiegeBallista,
  resolveAbilityOnEnvironment,
  resolveStepTriggers,
} from '../shared/puzzles'
import { SurfaceBuilder } from '../src/engine/SurfaceBuilder'
import { InteractableAnimator } from '../src/engine/InteractableAnimator'
import { buildBallisticPreviewArc, buildEnemySightConesGroup } from '../src/engine/TacticalOverlayBuilder'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

function makeScene(overrides: Partial<SceneBlueprint> = {}): SceneBlueprint {
  const width = overrides.width ?? 14
  const depth = overrides.depth ?? 14
  return {
    id: 'test_phase2_scene',
    name: 'Test Obsidian Arena',
    description: 'Arena for Phase 2 mechanics',
    theme: 'ruins',
    width,
    depth,
    floorColor: '#2a2d34',
    ambient: {
      skyColor: '#1e293b',
      groundColor: '#0f172a',
      fogColor: '#1e293b',
      fogDensity: 0.01,
      sunColor: '#ffffff',
      sunIntensity: 1.0,
      timeOfDay: 'day',
      fogLevel: 'clear',
    },
    obstacles: [],
    interactables: [],
    lights: [],
    partySpawns: [{ x: 2, z: 7 }],
    enemies: [],
    npcs: [],
    exits: [{ id: 'ex1', x: 12, z: 7, label: 'North Gate', leadsTo: 'next' }],
    heights: new Array(width * depth).fill(0),
    surfaces: [],
    ...overrides,
  }
}

function makeHero(id: string, name: string, archetype: ArchetypeId, x: number, z: number): Entity {
  const h = createPartyMember(archetype, name, id)
  h.x = x
  h.z = z
  return h
}

function makeEnemy(id: string, x: number, z: number, extra: Partial<Entity> = {}): Entity {
  return {
    id,
    name: `Enemy ${id}`,
    faction: 'enemy',
    x,
    z,
    hp: 24,
    maxHp: 24,
    defense: 12,
    speed: 6,
    attributes: { might: 12, agility: 12, resilience: 12, intellect: 10, awareness: 10, presence: 8 },
    abilities: ['rusty_scimitar'],
    conditions: [],
    level: 2,
    xp: 0,
    color: '#ef4444',
    ...extra,
  }
}

console.log('=== PHASE 2: BG3 COMBAT SANDBOX & INTERACTABLES VERIFICATION ===')

// 1. Elemental Surface Alchemy Matrix
{
  const scene = makeScene({
    surfaces: [
      { x: 5, z: 5, type: 'oil' },
      { x: 6, z: 5, type: 'oil' },
      { x: 7, z: 5, type: 'oil' },
    ],
  })
  const orc = makeEnemy('orc1', 7, 5)
  const res = resolveSurfaceAlchemy(scene, 5, 5, 'fire', 0, { orc1: orc }, () => 0.5)
  assert(scene.surfaces!.every((s) => s.x >= 5 && s.x <= 7 && s.type === 'fire'), 'oil + fire ignites entire connected cluster')
  assert(res.chainDamage.some((d) => d.targetId === 'orc1' && d.damageType === 'fire' && d.amount > 0), 'connected oil inferno damages enemy standing at far end')

  // poison + fire detonation
  const pScene = makeScene({ surfaces: [{ x: 4, z: 4, type: 'poison' }, { x: 4, z: 5, type: 'poison' }] })
  const foeP = makeEnemy('foeP', 4, 5)
  const pRes = resolveSurfaceAlchemy(pScene, 4, 4, 'fire', 0, { foeP }, () => 0.5)
  assert(pScene.surfaces!.every((s) => s.type === 'fire'), 'poison + fire detonates connected poison into fire')
  assert(pRes.chainDamage.some((d) => d.targetId === 'foeP'), 'poison detonation hurts occupant')

  // water/blood + lightning -> electrified_water
  const wScene = makeScene({ surfaces: [{ x: 3, z: 3, type: 'water' }, { x: 4, z: 3, type: 'blood' }] })
  const foeW = makeEnemy('foeW', 4, 3)
  const lRes = applyLightningToSurfaces(wScene, 3, 3, 0, { foeW }, () => 0.05)
  assert(wScene.surfaces!.every((s) => s.type === 'electrified_water'), 'lightning electrifies connected water & blood tiles')
  assert(lRes.chainDamage.some((d) => d.targetId === 'foeW' && d.condition?.id === 'stunned'), 'electrified water stuns on failed Resilience save')

  // water + fire -> steam + ranged obscuration
  const sScene = makeScene({ surfaces: [{ x: 5, z: 6, type: 'water' }] })
  resolveSurfaceAlchemy(sScene, 5, 6, 'fire', 0, undefined, () => 0.5)
  assert(sScene.surfaces![0].type === 'steam', 'water + fire transforms into steam cloud')
  const sniper = makeHero('sniper', 'Kael', 'ranger', 2, 6)
  const farFoe = makeEnemy('far', 8, 6)
  const terrainMod = checkAttackTerrain(sniper, farFoe, sScene, false)
  assert(terrainMod.obscured && terrainMod.obscuredReason?.includes('Steam'), 'steam along line of fire imposes Obscured Disadvantage')

  // ice + fire -> water
  const iScene = makeScene({ surfaces: [{ x: 5, z: 5, type: 'ice' }] })
  resolveSurfaceAlchemy(iScene, 5, 5, 'fire', 0)
  assert(iScene.surfaces![0].type === 'water', 'ice + fire melts to water')

  // surface step effects
  const oilStep = resolveSurfaceEffect(foeW, 'oil', () => 0.05)
  assert(oilStep.effects.some((e) => e.type === 'condition' && e.condition.id === 'prone'), 'oil surface trips Prone on failed Agility save')
  const elecStep = resolveSurfaceEffect(foeW, 'electrified_water', () => 0.05)
  assert(elecStep.effects.some((e) => e.type === 'damage' && e.damageType === 'lightning'), 'electrified_water deals lightning damage on step')
}
console.log('✅ Test 1 passed: Surface Alchemy Matrix & Effects')

// 2. Shove & Knockback Physics
{
  const heights = new Array(14 * 14).fill(0)
  // Raised cliff at x <= 5 (tier 2), ground at x = 6..8 (tier 0), chasm at x = 9 (tier -2)
  for (let z = 0; z < 14; z++) {
    for (let x = 0; x <= 5; x++) heights[z * 14 + x] = 2
    heights[z * 14 + 9] = -2
  }
  const cliffScene = makeScene({
    heights,
    obstacles: [{ type: 'wall', x: 3, z: 5 }],
  })
  const pusher = makeHero('p1', 'Bran', 'vanguard', 4, 5)
  const cliffFoe = makeEnemy('cf1', 5, 5, { hp: 30, maxHp: 30 })

  // Cliff drop: push from (4,5) -> (5,5) off tier 2 down to tier 0 at (6,5) / (7,5)
  const cliffKb = resolveKnockbackPhysics(cliffFoe, pusher, 2, { scene: cliffScene, others: [pusher, cliffFoe], rng: () => 0.5 })
  assert(cliffKb.elevationDrop === 2, `expected elevationDrop=2, got ${cliffKb.elevationDrop}`)
  assert(cliffKb.fallDamage >= 2, 'cliff drop deals 2d6 fall damage')
  assert(cliffKb.effects.some((e) => e.type === 'condition' && e.condition.id === 'prone'), 'cliff fall knocks target Prone')

  // Wall slam collision (+1d4)
  const wallFoe = makeEnemy('wf1', 4, 5)
  const wallPusher = makeHero('p2', 'Monk', 'monk', 5, 5)
  const wallKb = resolveKnockbackPhysics(wallFoe, wallPusher, 2, { scene: cliffScene, others: [wallPusher, wallFoe], rng: () => 0.5 })
  assert(wallKb.collided && wallKb.collisionDamage > 0, 'shoving into wall at (3,5) deals collision damage')

  // Bottomless chasm knockout
  const edgeFoe = makeEnemy('ef1', 8, 5, { hp: 45, maxHp: 45 })
  const edgePusher = makeHero('p3', 'Bran', 'vanguard', 7, 5)
  const chasmKb = resolveKnockbackPhysics(edgeFoe, edgePusher, 2, { scene: cliffScene, others: [edgePusher, edgeFoe], rng: () => 0.5 })
  assert(chasmKb.chasmFall && chasmKb.fallDamage >= 999, 'standard enemy shoved into -2 chasm suffers instant chasm knockout')

  // Backwards-compatible scene-less shove
  const simpleFoe = makeEnemy('sf1', 6, 5)
  const simpleShove = resolveAbility(pusher, ABILITIES['shove'], [simpleFoe], { rng: () => 0.05 })
  assert(simpleShove.effects.some((e) => e.type === 'move' && e.x === 7 && e.z === 5), 'scene-less shove moves 1 tile')
}
console.log('✅ Test 2 passed: Shove & Knockback Physics (Cliff, Wall, Chasm)')

// 3. Throw & Barrelmancy System
{
  const state = createStarterGameState()
  assert(state.inventory.some((i) => i.name === "Alchemist's Fire"), 'starter inventory includes Alchemist Fire')
  assert(state.inventory.some((i) => i.name === 'Oil Flask'), 'starter inventory includes Oil Flask')
  assert(state.inventory.some((i) => i.name === 'Water Jug'), 'starter inventory includes Water Jug')

  const actor = state.entities[state.leaderId]
  const downedAlly = makeHero('ally2', 'Lyra', 'warden', 6, 6)
  downedAlly.hp = 0
  state.entities[downedAlly.id] = downedAlly

  const throwHeal = resolveThrowItem(actor, 'Healing Draught', { x: 6, z: 6 }, state.scene, state.entities, () => 0.5)
  assert(throwHeal.effects.some((e) => e.type === 'heal' && e.targetId === downedAlly.id && e.amount > 0), 'splashed Healing Draught heals downed ally at range')
  for (const fx of throwHeal.effects) applyEffect(state, fx)
  assert(state.entities[downedAlly.id].hp > 0, 'downed ally revived by thrown Healing Draught')

  // Alchemist Fire over Oil Slick triggers oil inferno
  const arena = makeScene({
    surfaces: [{ x: 6, z: 6, type: 'oil' }, { x: 7, z: 6, type: 'oil' }],
  })
  const goblin = makeEnemy('gob1', 7, 6)
  const throwFire = resolveThrowItem(actor, "Alchemist's Fire", { x: 6, z: 6 }, arena, { [actor.id]: actor, gob1: goblin }, () => 0.5)
  assert(arena.surfaces!.every((s) => s.type === 'fire'), "Alchemist's Fire ignites Oil slick across connected cluster")
  assert(throwFire.effects.some((e) => e.type === 'damage' && e.targetId === 'gob1'), 'thrown Alchemist Fire + Oil damages foe')
}
console.log('✅ Test 3 passed: Throw & Barrelmancy System')

// 4. High-Impact Setpiece Interactables, Destructibles & Passive Perception Traps
{
  const scene = makeScene({
    obstacles: [
      { type: 'oil_barrel', x: 5, z: 5 },
      { type: 'water_barrel', x: 9, z: 9 },
    ],
    interactables: [
      { id: 'chan1', type: 'hanging_chandelier', x: 7, z: 7, name: 'Iron Chandelier', description: 'Lit chandelier', state: 'lit', blocksMovement: false },
      { id: 'trap1', type: 'bear_trap', x: 4, z: 7, name: 'Bear Trap', description: 'Hidden steel jaws', state: 'active', hidden: true, perceptionDC: 12, trapDC: 12, blocksMovement: false },
      { id: 'trap2', type: 'arcane_mine', x: 8, z: 7, name: 'Arcane Mine', description: 'Rune mine', state: 'active', hidden: false, blocksMovement: false },
      { id: 'bal1', type: 'siege_ballista', x: 2, z: 3, name: 'Gate Ballista', description: 'Heavy ballista' },
    ],
  })
  const ranger = makeHero('r1', 'Fael', 'ranger', 2, 7)
  ranger.attributes.awareness = 16
  ranger.attributes.agility = 16
  const foes: Record<string, Entity> = { r1: ranger, e1: makeEnemy('e1', 7, 7), e2: makeEnemy('e2', 8, 7) }

  // Grid check: hanging chandelier & traps remain walkable!
  const g = buildGrid(scene)
  assert(isWalkable(g, 7, 7), 'tile under hanging_chandelier is walkable')
  assert(isWalkable(g, 4, 7), 'trap tile is walkable')
  assert(!isWalkable(g, 2, 3), 'siege_ballista blocks tile')

  // Passive perception reveals trap within 3 cells
  ranger.x = 3
  ranger.z = 7
  const perc = checkPassivePerception(scene, ranger, () => 0.5)
  assert(perc.spotted.length === 1 && !scene.interactables.find((i) => i.id === 'trap1')!.hidden, 'Passive Perception spots hidden Bear Trap within 3 cells')

  // Disarm spotted trap
  const disarm = disarmTrap(scene, ranger, 'trap1', () => 0.95)
  assert(disarm.disarmed && disarm.xpEarned === 25, 'disarmTrap disables trap and awards 25 XP')

  // Step onto arcane mine triggers blast
  const stepMine = resolveStepTriggers(scene, foes, foes.e2, { x: 8, z: 7 }, () => 0.5)
  assert(stepMine.triggered && stepMine.damageTaken.some((d) => d.targetId === 'e2' && d.damageType === 'force'), 'stepping on arcane_mine deals AoE force damage')

  // Drop hanging_chandelier via ranged bowshot
  const chanRes = resolveAbilityOnEnvironment(scene, foes, ranger, ABILITIES['shortbow'], { x: 7, z: 7 }, () => 0.5)
  assert(chanRes.triggered && chanRes.blastAreaDamage && chanRes.blastAreaDamage.radius === 2, 'shooting chandelier triggers radius-2 crash AoE')
  assert(chanRes.spawnedSurfaces.some((s) => s.surface === 'fire'), 'lit chandelier spawns fire surface')

  // Oil barrel ruptures via fire spell
  const oilBarrelRes = resolveAbilityOnEnvironment(scene, foes, ranger, ABILITIES['ember_bolt'], { x: 5, z: 5 }, () => 0.5)
  assert(oilBarrelRes.triggered && oilBarrelRes.blastAreaDamage, 'ember_bolt on oil_barrel ruptures into inferno')
  assert(!scene.obstacles.some((o) => o.type === 'oil_barrel'), 'oil_barrel removed on rupture')

  // Fire siege_ballista
  const balRes = fireSiegeBallista(scene, ranger, 'bal1', foes.e1, () => 0.95)
  assert(balRes.ok && balRes.hit && balRes.damage > 0 && balRes.knockbackSteps === 1, 'siege_ballista deals 3d8 piercing + knockback')
}
console.log('✅ Test 4 passed: Chandelier, Barrels, Traps, Perception & Ballista')

// 5. Tactical Hit Preview Accuracy
{
  const heights = new Array(14 * 14).fill(0)
  heights[2 * 14 + 2] = 2 // High ground for archer at (2,2)
  const scene = makeScene({ heights, obstacles: [{ type: 'wall', x: 5, z: 2 }] })
  const archer = makeHero('a1', 'Vex', 'ranger', 2, 2)
  const lowFoe = makeEnemy('lf', 2, 6, { defense: 12 })
  const previewHG = computeTacticalHitPreview(archer, lowFoe, ABILITIES['shortbow'], scene, [archer, lowFoe])
  assert(previewHG.highGround && previewHG.hitChancePct >= 50 && previewHG.hitChancePct <= 95, 'High ground grants +2 bonus in tactical preview')

  const wallFoe = makeEnemy('wf', 7, 2)
  const previewBlocked = computeTacticalHitPreview(archer, wallFoe, ABILITIES['shortbow'], scene, [archer, wallFoe])
  assert(previewBlocked.blocked && previewBlocked.hitChancePct === 0, 'Blocked LoS reports BLOCKED 0% in preview')
}
console.log('✅ Test 5 passed: BG3 Tactical Hit-% Preview')

// 6. Role-Aware Tactical Enemy AI
{
  const heights = new Array(14 * 14).fill(0)
  heights[2 * 14 + 9] = 2 // Sniper perch at (9,2)
  const barrelScene = makeScene({
    heights,
    obstacles: [{ type: 'explosive_barrel', x: 6, z: 6 }],
    surfaces: [{ x: 8, z: 3, type: 'fire' }],
  })
  const archerEnemy = makeEnemy('e_arch', 9, 5, { abilities: ['crude_bow'] })
  const h1 = makeHero('h1', 'Hero1', 'vanguard', 5, 6)
  const h2 = makeHero('h2', 'Hero2', 'arcanist', 6, 7)
  const dummyState: GameState = {
    version: 1,
    campaignTitle: 'T',
    premise: 'T',
    scene: barrelScene,
    entities: { e_arch: archerEnemy, h1, h2 },
    partyIds: ['h1', 'h2'],
    leaderId: 'h1',
    combat: { active: true, round: 1, order: ['e_arch', 'h1', 'h2'], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 6 },
    gold: 0,
    inventory: [],
    quests: [],
    log: [],
    summary: '',
    visited: [],
    slain: [],
  }
  const barrelPlan = chooseTacticalEnemyPlan(archerEnemy, dummyState)
  assert(barrelPlan && barrelPlan.kind === 'shoot_barrel', 'ranged enemy targets explosive_barrel when 2+ heroes stand nearby')

  // Remove barrel -> archer should prefer climbing high ground and avoiding fire
  barrelScene.obstacles = []
  const perchPlan = chooseTacticalEnemyPlan(archerEnemy, dummyState)
  assert(perchPlan && perchPlan.role === 'ranged' && perchPlan.preferredMoveCell, 'ranged enemy computes role-aware move cell')
  assert(
    !(perchPlan.preferredMoveCell.x === 8 && perchPlan.preferredMoveCell.z === 3),
    'ranged enemy avoids fire tile when repositioning'
  )

  // Brute cliff shove check
  heights[8 * 14 + 5] = -2 // Chasm at (5,8)
  const brute = makeEnemy('brute1', 5, 6, { attributes: { might: 18, agility: 10, resilience: 14, intellect: 8, awareness: 8, presence: 8 } })
  const edgeHero = makeHero('eh', 'Edgy', 'arcanist', 5, 7)
  dummyState.entities = { brute1: brute, eh: edgeHero }
  const shovePlan = chooseTacticalEnemyPlan(brute, dummyState)
  assert(shovePlan && shovePlan.kind === 'cliff_shove', 'brute identifies adjacent chasm shove opportunity')
}
console.log('✅ Test 6 passed: Role-Aware Tactical Enemy AI')

// 7. Three.js Headless Engine Smoke Tests (SurfaceBuilder, InteractableAnimator, TacticalOverlayBuilder)
{
  const surfBuilder = new SurfaceBuilder()
  const surfGrp = new THREE.Group()
  const sScene = makeScene({
    surfaces: [
      { x: 2, z: 2, type: 'oil' },
      { x: 3, z: 2, type: 'electrified_water' },
      { x: 4, z: 2, type: 'steam' },
      { x: 5, z: 2, type: 'blood' },
    ],
  })
  surfBuilder.build(sScene, () => 0, surfGrp)
  assert(surfGrp.children.length === 4, `expected 4 rendered surface meshes, got ${surfGrp.children.length}`)
  const steamMesh = surfGrp.children.find((c) => c.userData?.surfaceType === 'steam')
  assert(steamMesh?.userData?.excludeFromPostGbuffer === true, 'steam surface excluded from post G-buffer')
  surfBuilder.dispose()

  const intAnim = new InteractableAnimator()
  const intGrp = new THREE.Group()
  intAnim.sync(
    [
      { id: 'c1', type: 'hanging_chandelier', x: 2, z: 2, name: 'Chandelier', description: '', state: 'lit' },
      { id: 'b1', type: 'siege_ballista', x: 3, z: 2, name: 'Ballista', description: '' },
      { id: 't1', type: 'bear_trap', x: 4, z: 2, name: 'Bear Trap', description: '', state: 'active' },
      { id: 't2', type: 'tripwire', x: 5, z: 2, name: 'Tripwire', description: '', state: 'active' },
      { id: 't3', type: 'arcane_mine', x: 6, z: 2, name: 'Arcane Mine', description: '', state: 'active' },
    ],
    intGrp,
    () => 0
  )
  assert(intGrp.children.length === 5, 'InteractableAnimator constructs all 5 new Phase 2 interactables cleanly')
  intAnim.clear(intGrp)

  const arcGrp = buildBallisticPreviewArc({ x: 2, z: 2 }, { x: 6, z: 6 }, () => 0, 'high_ground')
  assert(arcGrp.userData.excludeFromPostGbuffer === true && arcGrp.children.length >= 2, 'BallisticPreviewArc sets G-buffer exclusion')

  const conesGrp = buildEnemySightConesGroup([makeEnemy('e1', 7, 7)], sScene, () => 0, [{ x: 2, z: 2 }])
  assert(conesGrp.userData.excludeFromPostGbuffer === true && conesGrp.children.length === 1, 'EnemySightCones builds clipped mesh with G-buffer exclusion')
}
console.log('✅ Test 7 passed: Headless Three.js Engine Smoke Tests')
console.log('\n🎉 ALL PHASE 2 TACTICAL SANDBOX & INTERACTABLE TESTS PASSED!')
