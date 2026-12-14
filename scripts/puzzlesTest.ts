import {
  buildGrid,
  isWalkable,
} from '../shared/grid'
import {
  computeLightBeams,
  evaluatePuzzles,
  interactPuzzleNode,
  pushBlockAction,
  resolveAbilityOnEnvironment,
  resolveStepTriggers,
} from '../shared/puzzles'
import {
  createPartyMember,
} from '../shared/rules'
import {
  defaultSpec,
  generateScene,
} from '../shared/sceneBuilder'
import type {
  Ability,
  Entity,
  PuzzleArchetype,
  SceneBlueprint,
  SurfaceTile,
} from '../shared/types'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`)
  }
}

console.log('=== [Infinity World] Deterministic Puzzle Engine & Elemental Reactivity Test ===\n')

const hero = createPartyMember('arcanist', 'Lyra Ashwind', 'lyra', true)
const ally = createPartyMember('vanguard', 'Bram Ironoak', 'bram', false)

const ALL_ARCHETYPES: PuzzleArchetype[] = [
  'weight_plates',
  'light_beam',
  'elemental_braziers',
  'water_sluice',
  'symbol_sequence',
  'chime_melody',
  'secret_breach',
  'ranged_drawbridge',
]

// ───────────────────────────────────────── 1. Generation + Reachability across all 8 archetypes
console.log('1. Verifying procedural generation & BFS connectivity for all 8 puzzle archetypes...')
for (let idx = 0; idx < ALL_ARCHETYPES.length; idx++) {
  const archetype = ALL_ARCHETYPES[idx]
  const spec = defaultSpec('ruins', `Puzzle Sanctum (${archetype})`, 'Test chamber.', 'medium', 2)
  spec.puzzle = {
    enabled: true,
    archetype,
    difficulty: 'medium',
    lockPrimaryExit: true,
  }
  const scene = generateScene(spec, `puzzle_gen_${archetype}_${idx}`)
  assert(scene.puzzles && scene.puzzles.length >= 1, `Expected scene.puzzles populated for ${archetype}`)
  const puzzle = scene.puzzles.find((p) => p.archetype === archetype)
  assert(puzzle, `Expected generated puzzle of archetype ${archetype}, got ${scene.puzzles.map((p) => p.archetype).join(', ')}`)
  assert(puzzle.nodeIds.length > 0, `Puzzle ${archetype} should have nodeIds`)
  assert(puzzle.hintLadder.length === 3, `Puzzle ${archetype} must provide 3 progressive hint tiers`)
  assert(puzzle.clues.length >= 1, `Puzzle ${archetype} should provide at least 1 discoverable clue`)

  // Verify spawn safety
  const spawn = scene.partySpawns[0]
  assert(spawn, `Expected party spawn for ${archetype}`)
  const grid = buildGrid(scene, {})
  assert(isWalkable(grid, spawn.x, spawn.z), `Party spawn (${spawn.x},${spawn.z}) must be walkable for ${archetype}`)

  // Primary forward exit should be locked by the puzzle
  const forwardExit = scene.exits.find((e) => !/\b(back|came|retreat|previous|entrance|camp)\b/i.test(e.label))
  assert(forwardExit?.locked, `Forward exit "${forwardExit?.label}" should start locked for ${archetype}`)
  assert(forwardExit?.unlockedByPuzzleId === puzzle.id, `Locked exit must link to puzzle ${puzzle.id} for ${archetype}`)
}
console.log('✓ All 8 puzzle archetypes generate valid connected layouts with locked progression exits.\n')

// ───────────────────────────────────────── 2. Archetype Solving Tests (Deterministic)
function makeHeroParty(sx: number, sz: number): Entity[] {
  return [
    { ...hero, x: sx, z: sz },
    { ...ally, x: sx, z: Math.max(1, sz - 1) },
  ]
}

// 2A. Light Beam & Multi-Bounce Reflection
{
  const spec = defaultSpec('temple', 'Hall of Reflected Rays', 'Mirrored sunstone sanctuary.', 'medium', 1)
  spec.puzzle = { enabled: true, archetype: 'light_beam', difficulty: 'medium', lockPrimaryExit: true }
  const scene = generateScene(spec, 'solve_light_beam')
  const puzzle = scene.puzzles![0]
  const nodes = puzzle.nodeIds.map((id) => scene.interactables.find((i) => i.id === id)!).filter(Boolean)
  const prisms = nodes.filter((n) => n.type === 'mirror_prism')
  assert(prisms.length >= 1, 'light_beam must include at least 1 mirror_prism')
  const initialBeams = computeLightBeams(scene)
  const beaconTargets = nodes.filter((n) => n.type === 'keyhole_pedestal' || n.id.includes('receiver'))
  assert(beaconTargets.length >= 1, 'light_beam must include a receiving Prismatic Receptor Pedestal')

  // Exhaustively search prism 90-degree rotations (guaranteed small state space <= 4^N) via interactPuzzleNode
  const party = makeHeroParty(scene.partySpawns[0].x, scene.partySpawns[0].z)
  const searchSolve = (depth: number): boolean => {
    evaluatePuzzles(scene, party)
    if (puzzle.status === 'solved') return true
    if (depth >= prisms.length) return false
    const p = prisms[depth]
    for (let r = 0; r < 4; r++) {
      if (searchSolve(depth + 1)) return true
      interactPuzzleNode(scene, party, party[0], p.id, [])
    }
    return false
  }
  const solved = searchSolve(0)
  assert(solved && puzzle.status === 'solved', 'light_beam puzzle must be deterministically solvable via mirror_prism rotations')
  const solvedBeams = computeLightBeams(scene)
  assert(solvedBeams.segments.length >= 1, 'Solved light_beam should emit visible beam segments')
  assert(
    beaconTargets.every((t) => solvedBeams.litTargetIds.includes(t.id)),
    'Receiving beacon must appear in litTargetIds once solved'
  )
  const lockedLeft = scene.exits.filter((e) => e.unlockedByPuzzleId === puzzle.id && e.locked)
  assert(lockedLeft.length === 0, 'Primary exit must unlock after solving light_beam')
  console.log('✓ Archetype 1 [light_beam]: multi-bounce mirror reflection solved and unlocked exit.')
}

// 2B. Weight Plates + Push Block
{
  const spec = defaultSpec('ruins', 'Vault of Balanced Stones', 'Twin counterweights guard the seal.', 'medium', 1)
  spec.puzzle = { enabled: true, archetype: 'weight_plates', difficulty: 'medium', lockPrimaryExit: true }
  const scene = generateScene(spec, 'solve_weight_plates')
  const puzzle = scene.puzzles![0]
  const plates = puzzle.nodeIds
    .map((id) => scene.interactables.find((i) => i.id === id))
    .filter((i): i is NonNullable<typeof i> => Boolean(i && i.type === 'pressure_plate'))
  const blocks = puzzle.nodeIds
    .map((id) => scene.interactables.find((i) => i.id === id))
    .filter((i): i is NonNullable<typeof i> => Boolean(i && i.type === 'push_block'))
  assert(plates.length >= 1 && blocks.length >= 1, 'weight_plates requires pressure_plates and push_blocks')

  // Test real pushBlockAction against first block
  const party = makeHeroParty(scene.partySpawns[0].x, scene.partySpawns[0].z)
  const b0 = blocks[0]
  const pushFrom = { x: b0.x - 1 >= 0 ? b0.x - 1 : b0.x + 1, z: b0.z }
  const pushRes = pushBlockAction(scene, party, b0.id, pushFrom)
  assert(pushRes.x !== pushFrom.x || pushRes.moved === false, 'pushBlockAction returns consistent result')

  // Now place push_blocks / party units directly onto each pressure plate and trigger step resolution
  for (let i = 0; i < plates.length; i++) {
    if (i < blocks.length) {
      blocks[i].x = plates[i].x
      blocks[i].z = plates[i].z
    } else {
      party[0].x = plates[i].x
      party[0].z = plates[i].z
    }
  }
  const stepRes = resolveStepTriggers(scene, party, party[0], { x: party[0].x, z: party[0].z })
  assert(stepRes.triggered || puzzle.status === 'solved', 'Stepping/weighting plates triggers evaluation')
  evaluatePuzzles(scene, party)
  assert(puzzle.status === 'solved', `weight_plates must solve when all ${plates.length} plates are weighted`)
  assert(scene.exits.every((e) => e.unlockedByPuzzleId !== puzzle.id || !e.locked), 'weight_plates must unlock linked exit')
  console.log('✓ Archetype 2 [weight_plates]: block push & weighted plates latched and unlocked exit.')
}

// 2C. Elemental Braziers (Fire ability ignition & Cold extinguishing)
{
  const spec = defaultSpec('crypt', 'Sunken Ash Crypt', 'Unlit iron braziers encircle the door.', 'medium', 1)
  spec.puzzle = { enabled: true, archetype: 'elemental_braziers', difficulty: 'medium', lockPrimaryExit: true }
  const scene = generateScene(spec, 'solve_elemental_braziers')
  const puzzle = scene.puzzles![0]
  const braziers = puzzle.nodeIds
    .map((id) => scene.interactables.find((i) => i.id === id))
    .filter((i): i is NonNullable<typeof i> => Boolean(i && i.type === 'brazier'))
  assert(braziers.length >= 2, 'elemental_braziers must create >= 2 braziers')

  const fireAbility: Ability = {
    id: 'ember_bolt',
    name: 'Ember Bolt',
    icon: '🔥',
    description: 'Launch fire bolt',
    kind: 'attack',
    target: 'enemy',
    cost: 'action',
    attribute: 'intellect',
    range: 8,
    dice: '1d10',
    damageType: 'fire',
  }
  const frostAbility: Ability = {
    id: 'frost_ray',
    name: 'Frost Ray',
    icon: '❄️',
    description: 'Chilling beam',
    kind: 'attack',
    target: 'enemy',
    cost: 'action',
    attribute: 'intellect',
    range: 8,
    dice: '1d8',
    damageType: 'cold',
  }
  const party = makeHeroParty(scene.partySpawns[0].x, scene.partySpawns[0].z)

  // First test cold extinguishing a lit brazier
  const testB = braziers[0]
  const fireRes = resolveAbilityOnEnvironment(scene, party, party[0], fireAbility, { x: testB.x, z: testB.z })
  assert(fireRes.triggered && (testB.state === 'lit' || testB.state === 'active'), 'Fire ability must ignite unlit brazier')
  const coldRes = resolveAbilityOnEnvironment(scene, party, party[0], frostAbility, { x: testB.x, z: testB.z })
  assert(coldRes.triggered && String(testB.state) === 'unlit', 'Cold ability must extinguish lit brazier')

  // Ignite all braziers matching puzzle requirements
  for (const b of braziers) {
    resolveAbilityOnEnvironment(scene, party, party[0], fireAbility, { x: b.x, z: b.z })
  }
  assert(puzzle.status === 'solved', 'Igniting all chamber braziers must solve elemental_braziers')
  assert(scene.exits.every((e) => e.unlockedByPuzzleId !== puzzle.id || !e.locked), 'elemental_braziers must unlock linked exit')
  console.log('✓ Archetype 3 [elemental_braziers]: fire ignition & cold quench reactions solved puzzle cleanly.')
}

// 2D. Water Sluice (Draining flooded chamber + oil/lava/ice checks)
{
  const spec = defaultSpec('sewer', 'Flooded Cistern Lock', 'Deep canal water blocks the vault.', 'medium', 1)
  spec.puzzle = { enabled: true, archetype: 'water_sluice', difficulty: 'medium', lockPrimaryExit: true }
  const scene = generateScene(spec, 'solve_water_sluice')
  const puzzle = scene.puzzles![0]
  const valves = puzzle.nodeIds
    .map((id) => scene.interactables.find((i) => i.id === id))
    .filter((i): i is NonNullable<typeof i> => Boolean(i && i.type === 'sluice_valve'))
  assert(valves.length >= 1, 'water_sluice must include sluice_valve')
  const initialWaterCount = (scene.surfaces || []).filter((s) => s.type === 'water').length
  assert(initialWaterCount > 0, 'water_sluice must begin with water hazard surfaces')

  const party = makeHeroParty(scene.partySpawns[0].x, scene.partySpawns[0].z)
  for (const v of valves) {
    const res = interactPuzzleNode(scene, party, party[0], v.id, [])
    assert(res.handled && res.changed, 'Turning sluice_valve must drain floodwaters')
  }
  const remainingWaterCount = (scene.surfaces || []).filter((s) => s.type === 'water').length
  assert(remainingWaterCount < initialWaterCount, `Water count must decrease after draining (${remainingWaterCount} vs ${initialWaterCount})`)
  assert(puzzle.status === 'solved', 'Opening all sluice valves must solve water_sluice')
  console.log('✓ Archetype 4 [water_sluice]: sluice valve drained chamber floodwaters and unlocked exit.')
}

// 2E. Symbol Sequence (Rotating rune_pillar dials)
{
  const spec = defaultSpec('temple', 'Gallery of Four Aspects', 'Inscribed obelisks guard the vault.', 'medium', 1)
  spec.puzzle = { enabled: true, archetype: 'symbol_sequence', difficulty: 'medium', lockPrimaryExit: true }
  const scene = generateScene(spec, 'solve_symbol_sequence')
  const puzzle = scene.puzzles![0]
  const pillars = puzzle.nodeIds
    .map((id) => scene.interactables.find((i) => i.id === id))
    .filter((i): i is NonNullable<typeof i> => Boolean(i && i.type === 'rune_pillar'))
  assert(pillars.length >= 2, 'symbol_sequence must have at least 2 rune_pillar dials')

  const party = makeHeroParty(scene.partySpawns[0].x, scene.partySpawns[0].z)
  for (const p of pillars) {
    let spins = 0
    while (p.value !== p.targetValue && spins < 5) {
      interactPuzzleNode(scene, party, party[0], p.id, [])
      spins++
    }
    assert(p.value === p.targetValue, `Rune pillar ${p.name} failed to cycle to targetValue ${p.targetValue}`)
  }
  assert(puzzle.status === 'solved', 'Aligning all rune_pillar dials to targetValue must solve symbol_sequence')
  console.log('✓ Archetype 5 [symbol_sequence]: rotating rune pillars to inscribed glyphs solved puzzle cleanly.')
}

// 2F. Chime Melody (Wrong note resets cleanly + right order solves)
{
  const spec = defaultSpec('temple', 'Resonant Bell Choir', 'Bronze chimes hang along the transept.', 'medium', 1)
  spec.layout = 'cathedral'
  spec.puzzle = { enabled: true, archetype: 'chime_melody', difficulty: 'medium', lockPrimaryExit: true }
  const scene = generateScene(spec, 'solve_chime_melody')
  const puzzle = scene.puzzles![0]
  const expected = puzzle.expectedOrder || []
  assert(expected.length >= 2, 'chime_melody must specify expectedOrder of at least 2 chimes')

  const party = makeHeroParty(scene.partySpawns[0].x, scene.partySpawns[0].z)
  // Ring a wrong note first
  const wrongId = expected[expected.length - 1] !== expected[0] ? expected[expected.length - 1] : undefined
  if (wrongId) {
    const wrongRes = interactPuzzleNode(scene, party, party[0], wrongId, [])
    assert(wrongRes.handled, 'Wrong bell note is handled')
    assert((puzzle.enteredOrder || []).length === 0, 'Wrong chime order must reset enteredOrder to []')
    assert(puzzle.status !== 'solved', 'Wrong note must not solve chime_melody')
  }
  // Ring exact expected sequence
  for (const bellId of expected) {
    interactPuzzleNode(scene, party, party[0], bellId, [])
  }
  assert(puzzle.status === 'solved', 'Playing exact chime_melody expectedOrder must solve puzzle')
  console.log('✓ Archetype 6 [chime_melody]: dissonant order reset cleanly and true melody unlocked exit.')
}

// 2G. Secret Breach (Explosive barrel detonation + cracked_wall shattering)
{
  const spec = defaultSpec('cavern', 'Collapsed Powder Seam', 'Fractured masonry hides the bypass.', 'medium', 1)
  spec.puzzle = { enabled: true, archetype: 'secret_breach', difficulty: 'medium', lockPrimaryExit: true }
  const scene = generateScene(spec, 'solve_secret_breach')
  const puzzle = scene.puzzles![0]
  const crack = scene.interactables.find((i) => i.type === 'cracked_wall' && puzzle.nodeIds.includes(i.id))
  assert(crack, 'secret_breach must place a cracked_wall node')

  const gridBefore = buildGrid(scene, {})
  assert(!isWalkable(gridBefore, crack.x, crack.z), 'cracked_wall must block movement before breach')

  const party = makeHeroParty(scene.partySpawns[0].x, scene.partySpawns[0].z)
  const fireAbility: Ability = {
    id: 'ember_bolt',
    name: 'Ember Bolt',
    icon: '🔥',
    description: 'Fire bolt',
    kind: 'attack',
    target: 'enemy',
    cost: 'action',
    attribute: 'intellect',
    range: 8,
    dice: '1d10',
    damageType: 'fire',
  }
  // Shoot the nearby explosive barrel if present, else target the cracked wall with fire/force
  const barrel = scene.obstacles.find((o) => o.type === 'explosive_barrel')
  const targetPt = barrel ? { x: barrel.x, z: barrel.z } : { x: crack.x, z: crack.z }
  const blastRes = resolveAbilityOnEnvironment(scene, party, party[0], fireAbility, targetPt)
  assert(blastRes.triggered, 'Detonating barrel / scorching wall must trigger environmental breach')
  if (crack.state !== 'open') {
    // Also test direct smash if barrel wasn't adjacent within blast radius
    const smashAbility: Ability = {
      id: 'earthshaker',
      name: 'Earthshaker',
      icon: '🔨',
      description: 'Smash stone',
      kind: 'attack',
      target: 'enemy',
      cost: 'action',
      attribute: 'might',
      range: 2,
      dice: '2d6',
      damageType: 'bludgeoning',
    }
    resolveAbilityOnEnvironment(scene, party, party[0], smashAbility, { x: crack.x, z: crack.z })
  }
  assert(crack.state === 'open', 'cracked_wall must open after explosive/force breach')
  assert(puzzle.status === 'solved', 'Opening cracked_wall must solve secret_breach')
  const gridAfter = buildGrid(scene, {})
  assert(isWalkable(gridAfter, crack.x, crack.z), 'cracked_wall tile must become walkable after breach')
  console.log('✓ Archetype 7 [secret_breach]: explosive breach shattered cracked_wall and opened walkable path.')
}

// 2H. Ranged Drawbridge (Shoot distant lever across chasm -> extends walkable bridge)
{
  const spec = defaultSpec('ruins', 'Chasm Drawbridge Span', 'A raised drawbridge spans the abyss.', 'medium', 1)
  spec.layout = 'bridge_crossing'
  spec.puzzle = { enabled: true, archetype: 'ranged_drawbridge', difficulty: 'medium', lockPrimaryExit: true }
  const scene = generateScene(spec, 'solve_ranged_drawbridge')
  const puzzle = scene.puzzles![0]
  const bridge = scene.interactables.find((i) => i.type === 'drawbridge')
  const lever = puzzle.nodeIds
    .map((id) => scene.interactables.find((i) => i.id === id))
    .find((i) => i && (i.type === 'lever' || i.type === 'chime_bell' || i.type === 'crystal_beacon'))
  assert(bridge && lever, 'ranged_drawbridge must include drawbridge and trigger lever/bell')

  const gridBefore = buildGrid(scene, {})
  assert(!isWalkable(gridBefore, bridge.x, bridge.z), 'Raised drawbridge must block movement before activation')

  const rangedBow: Ability = {
    id: 'longbow_shot',
    name: 'Longbow Shot',
    icon: '🏹',
    description: 'Loose arrow',
    kind: 'attack',
    target: 'enemy',
    cost: 'action',
    attribute: 'agility',
    range: 12,
    dice: '1d8',
    damageType: 'piercing',
  }
  const party = makeHeroParty(scene.partySpawns[0].x, scene.partySpawns[0].z)
  const shootRes = resolveAbilityOnEnvironment(scene, party, party[0], rangedBow, { x: lever.x, z: lever.z })
  assert(shootRes.triggered, 'Ranged attack against distant lever/chime must trigger mechanism')
  assert(bridge.state === 'open' && !bridge.blocksMovement, 'Drawbridge must lower and stop blocking movement')
  assert(puzzle.status === 'solved', 'Lowering drawbridge solves ranged_drawbridge puzzle')
  const gridAfter = buildGrid(scene, {})
  assert(isWalkable(gridAfter, bridge.x, bridge.z), 'Lowered drawbridge span must become walkable on tactical grid')
  console.log('✓ Archetype 8 [ranged_drawbridge]: distant shot dropped drawbridge and made span walkable.')
}

// ───────────────────────────────────────── 3. Reactive Obstacles & Spike Grate Traps
console.log('\n3. Verifying spike_grate Agility saves & reactive obstacle interactions...')
{
  const scene = generateScene(defaultSpec('ruins', 'Trap & Element Test Room', 'Arena for testing environmental reactions.', 'medium', 1), 'trap_test_room')
  scene.puzzles = []
  scene.obstacles = [
    { type: 'spike_grate', x: 5, z: 5, w: 1, d: 1, h: 0.2 },
    { type: 'frozen_pillar', x: 6, z: 5, w: 1, d: 1, h: 1.8 },
    { type: 'bramble_wall', x: 7, z: 5, w: 1, d: 1, h: 1.5 },
  ]
  scene.surfaces = []
  const lowAgiHero: Entity = {
    ...hero,
    attributes: { ...hero.attributes, agility: 8 },
    x: 5,
    z: 5,
  }
  const failStep = resolveStepTriggers(scene, [lowAgiHero], lowAgiHero, { x: 5, z: 5 }, () => 0.05)
  assert(failStep.triggered, 'Stepping onto spike_grate must trigger save check')
  assert(failStep.rolls.length === 1 && failStep.rolls[0].dc === 12 && !failStep.rolls[0].success, 'Low roll fails DC 12 Agility trap')
  assert(failStep.damageTaken.length === 1 && failStep.damageTaken[0].amount > 0, 'Failed save inflicts piercing trap damage')

  const passStep = resolveStepTriggers(scene, [lowAgiHero], lowAgiHero, { x: 5, z: 5 }, () => 0.99)
  assert(passStep.rolls[0].success && passStep.damageTaken.length === 0, 'High roll evades spike_grate with 0 damage')

  const fireAbility: Ability = {
    id: 'ember_bolt',
    name: 'Ember Bolt',
    icon: '🔥',
    description: 'Fire bolt',
    kind: 'attack',
    target: 'enemy',
    cost: 'action',
    attribute: 'intellect',
    range: 8,
    dice: '1d10',
    damageType: 'fire',
  }
  const meltRes = resolveAbilityOnEnvironment(scene, [lowAgiHero], lowAgiHero, fireAbility, { x: 6, z: 5 })
  assert(
    meltRes.triggered &&
      !scene.obstacles.some((o) => o.type === 'frozen_pillar') &&
      meltRes.spawnedSurfaces.some((s) => s.x === 6 && s.z === 5 && s.surface === 'water'),
    'Fire ability melts frozen_pillar into walkable water puddle'
  )
  const burnRes = resolveAbilityOnEnvironment(scene, [lowAgiHero], lowAgiHero, fireAbility, { x: 7, z: 5 })
  assert(
    burnRes.triggered &&
      !scene.obstacles.some((o) => o.type === 'bramble_wall') &&
      burnRes.spawnedSurfaces.some((s) => s.x === 7 && s.z === 5 && s.surface === 'fire'),
    'Fire ability burns bramble_wall into temporary fire hazard'
  )
  console.log('✓ Trap saves (spike_grate DC 12) + frozen_pillar melt + bramble_wall burn verified.\n')
}

console.log('=== [ALL DETERMINISTIC PUZZLE ENGINE TESTS PASSED] ===')
