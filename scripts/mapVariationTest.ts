import { generateScene, defaultSpec, sanitizeSpec, defaultLayout } from '../shared/sceneBuilder'
import { askOfflineDM } from '../server/ai/offline'
import { createStarterGameState, enterScene, applyEffect } from '../shared/state'
import { buildGrid, flood, idx } from '../shared/grid'
import { processGeminiFunctionCalls } from '../shared/aiGeminiShared'
import { OBSTACLE_HEIGHT } from '../shared/types'
import { resolveBiomePropSpec } from '../src/engine/PropInstancer'
import type { SceneBlueprint, SceneLayout, ObstacleType, PlacementZone } from '../shared/types'

console.log('=== [Infinity World] Running AI-Driven Map Variation & Wilderness Topography Tests ===')

// --- Test 1: Wilderness Procedural Topography & Archetypes ---
console.log('\n[Test 1] Testing procedural generation variance for "forest" open wilds...')
const scenes: SceneBlueprint[] = []
for (let i = 0; i < 5; i++) {
  const spec = defaultSpec('forest', `The Open Wilds ${i}`, 'Dense wild woods', 'light', 1, `wilds_seed_${i}`)
  spec.layout = 'open'
  const scene = generateScene(spec)
  scenes.push(scene)

  console.log(`Scene ${i + 1}: "${scene.name}" (${scene.width}x${scene.depth})`)
  console.log(`  - Obstacles: ${scene.obstacles.length} (trees: ${scene.obstacles.filter(o => o.type === 'tree').length}, rocks: ${scene.obstacles.filter(o => o.type === 'rock').length}, bushes: ${scene.obstacles.filter(o => o.type === 'bush').length})`)
  console.log(`  - Elevated tiles (height = 1): ${scene.heights?.filter(h => h > 0).length || 0}`)
  console.log(`  - Surfaces: ${scene.surfaces?.length || 0} (${scene.surfaces?.map(s => s.type).join(', ') || 'none'})`)

  if (scene.obstacles.length < 10) {
    throw new Error(`Scene ${i + 1} has insufficient obstacles (${scene.obstacles.length}). Procedural generation failed to populate wilderness!`)
  }

  // Reachability check
  const g = buildGrid(scene)
  const field = flood(g, scene.partySpawns[0])
  for (const exit of scene.exits) {
    if (!Number.isFinite(field.dist[idx(g, exit.x, exit.z)])) {
      throw new Error(`Exit "${exit.label}" at (${exit.x}, ${exit.z}) is unreachable in scene ${i + 1}!`)
    }
  }
}

// Verify that the 5 scenes are NOT identical
const obstacleSignatures = new Set(scenes.map(s => `${s.obstacles.length}_${s.heights?.filter(h => h > 0).length}_${s.surfaces?.length}`))
if (obstacleSignatures.size < 3) {
  throw new Error(`Expected at least 3 distinct obstacle/height/surface profiles across 5 wild scenes, but got ${obstacleSignatures.size}`)
}
console.log(`✓ Test 1 Passed: 5 consecutive wild scenes generated ${obstacleSignatures.size} distinct topographical profiles! All exits are reachable.`)

// --- Test 2: Offline DM Consecutive Wilderness Travel Variance ---
console.log('\n[Test 2] Testing consecutive AI/offline travel into the open wilds...')
const state = createStarterGameState()
const startSpec = defaultSpec('forest', 'Starting Glade', 'The start of the adventure', 'none', 1, 'start_seed')
enterScene(state, generateScene(startSpec))

const visitedSceneNames: string[] = [state.scene!.name]
const visitedLayouts: string[] = [state.scene!.layout || 'open']

for (let step = 1; step <= 4; step++) {
  const res = askOfflineDM({
    kind: 'action',
    actorId: state.leaderId,
    message: 'I venture deeper into the open wilds',
    state,
  })

  const newSceneFx = res.effects.find(e => e.type === 'new_scene')
  if (!newSceneFx || newSceneFx.type !== 'new_scene') {
    throw new Error(`Step ${step}: Offline DM failed to generate new_scene on wilderness travel!`)
  }

  const newScene = newSceneFx.scene
  console.log(`Travel Step ${step}: Arrived at "${newScene.name}" (Theme: ${newScene.theme}, Layout: ${newScene.layout || 'open'})`)

  if (visitedSceneNames.includes(newScene.name)) {
    throw new Error(`Step ${step}: Re-generated identical scene name "${newScene.name}"! Travel should visit distinct areas.`)
  }

  visitedSceneNames.push(newScene.name)
  visitedLayouts.push(newScene.layout || 'open')
  enterScene(state, newScene)
}

console.log(`Visited areas: ${visitedSceneNames.join(' -> ')}`)
console.log(`Layout distribution: ${visitedLayouts.join(', ')}`)
console.log('✓ Test 2 Passed: Consecutive wilderness travel dynamically rotates through unique destinations and diverse layouts without repetition!')

// --- Test 3: Misty Atmosphere & Sanitization ---
console.log('\n[Test 3] Testing "misty" atmosphere mood and layout sanitization...')
const rawAiSpec = {
  name: 'Misty Fen Hollow',
  theme: 'forest',
  layout: 'chasm',
  mood: 'misty',
  size: 'large',
  props: [{ type: 'tree', count: 8 }, { type: 'bush', count: 6 }],
}
const sanitized = sanitizeSpec(rawAiSpec)
if (sanitized.mood !== 'misty') {
  throw new Error(`SanitizeSpec failed to preserve "misty" mood! Got: ${sanitized.mood}`)
}
if (sanitized.layout !== 'chasm') {
  throw new Error(`SanitizeSpec failed to preserve "chasm" layout! Got: ${sanitized.layout}`)
}
const mistyScene = generateScene(sanitized)
if (mistyScene.ambient.fogLevel !== 'misty') {
  throw new Error(`Generated scene did not set fogLevel to "misty"! Got: ${mistyScene.ambient.fogLevel}`)
}
console.log(`✓ Test 3 Passed: "misty" atmospheric mood and "chasm" layout correctly configured (fogLevel: ${mistyScene.ambient.fogLevel}, sunIntensity: ${mistyScene.ambient.sunIntensity})!`)

// --- Test 4: Volcanic Terrain & "vulcano" Spelling Robustness ---
console.log('\n[Test 4] Testing "vulcano" intent, spelling robustness, and volcanic scene generation...')
const volcanoState = createStarterGameState()
const testTravelRes = askOfflineDM({
  kind: 'action',
  actorId: volcanoState.leaderId,
  message: 'lets go to the vulcano',
  state: volcanoState,
})
const vEffect = testTravelRes.effects.find(e => e.type === 'new_scene') as { type: 'new_scene'; scene: SceneBlueprint } | undefined
if (!vEffect || vEffect.scene.theme !== 'volcano') {
  throw new Error(`Expected theme "volcano" from "lets go to the vulcano", got: ${vEffect?.scene?.theme}`)
}
console.log(`✓ Test 4a Passed: "lets go to the vulcano" correctly generated a volcanic scene: "${vEffect.scene.name}" (Theme: ${vEffect.scene.theme})`)

// Verify volcanic topography features (obsidian rocks, lava fire surfaces, elevation)
const vScene = vEffect.scene
const fireSurfaces = vScene.surfaces?.filter(s => s.type === 'fire') || []
const rockObstacles = vScene.obstacles?.filter(o => o.type === 'rock' || o.type === 'rubble') || []
console.log(`  - Volcanic Fire / Lava Surfaces: ${fireSurfaces.length}`)
console.log(`  - Obsidian Rocks / Rubble: ${rockObstacles.length}`)
if (fireSurfaces.length === 0) {
  throw new Error('Expected volcanic scene to have fire/lava surfaces!')
}
if (rockObstacles.length === 0) {
  throw new Error('Expected volcanic scene to feature rock/rubble obstacles!')
}
console.log('✓ Test 4b Passed: Volcanic terrain accurately renders lava surfaces, obsidian rock formations, and crater topography!')

// --- Test 5: Intentional City Boulevard Composition & Anti-Clutter ---
console.log('\n[Test 5] Testing intentional city boulevard composition & anti-clutter guarantees...')
const cityBoulevardSpec = sanitizeSpec({
  name: 'Grand Midtown Avenue',
  description: 'Skyscrapers flank a wide paved city boulevard with a parked convoy of cars and street market stalls.',
  theme: 'city',
  layout: 'boulevard',
  mapShape: 'wide_boulevard',
  size: 'medium',
  difficulty: 'medium',
  intentionalProps: true,
  seed: 'city_intentional_test_1',
  props: [
    { type: 'skyscraper', count: 4, placement: 'row_north' },
    { type: 'city_car', count: 4, placement: 'line_ew' },
    { type: 'market_stall', count: 3, placement: 'sidewalk_row' },
  ],
})
const cityScene = generateScene(cityBoulevardSpec)
const skyscrapers = cityScene.obstacles.filter(o => o.type === 'skyscraper')
const cityCars = cityScene.obstacles.filter(o => o.type === 'city_car')
const marketStalls = cityScene.obstacles.filter(o => o.type === 'market_stall')
const unrequestedClutter = cityScene.obstacles.filter(o =>
  ['bush', 'tree', 'rubble', 'rock', 'crate', 'barrel'].includes(o.type)
)
if (skyscrapers.length < 4 || !skyscrapers.every(s => s.z <= 4)) {
  throw new Error(`Expected >= 4 northern row skyscrapers (z <= 4), got: ${JSON.stringify(skyscrapers)}`)
}
const carZs = cityCars.map(c => c.z)
if (cityCars.length < 4 || !cityCars.every(c => c.rot === 90) || Math.max(...carZs) - Math.min(...carZs) > 1) {
  throw new Error(`Expected >= 4 aligned city_cars with rot=90 on the E-W road band, got: ${JSON.stringify(cityCars)}`)
}
const stallZs = marketStalls.map(m => m.z)
if (marketStalls.length < 3 || Math.max(...stallZs) - Math.min(...stallZs) > 1) {
  throw new Error(`Expected >= 3 market_stalls along sidewalk_row, got: ${JSON.stringify(marketStalls)}`)
}
if (unrequestedClutter.length > 0) {
  throw new Error(`Expected zero unrequested clutter when intentionalProps=true, found: ${JSON.stringify(unrequestedClutter)}`)
}
console.log(
  `✓ Test 5 Passed: ${skyscrapers.length} aligned northern skyscrapers, ${cityCars.length} lined city_cars (rot=90), ${marketStalls.length} sidewalk market_stalls, and 0 random clutter!`
)

// --- Test 6: No Forced "4 Columns + Central Arch" in Courtyard & Room ---
console.log('\n[Test 6] Verifying courtyard & room do not force the repetitive 4-pillar + central-arch motif...')
for (const layout of ['courtyard', 'room'] as const) {
  for (const theme of ['ruins', 'temple', 'crypt', 'castle'] as const) {
    for (let i = 0; i < 3; i++) {
      const s = sanitizeSpec({
        name: `${theme} ${layout} ${i}`,
        description: `A ${theme} ${layout} encounter`,
        theme,
        layout,
        size: 'medium',
        difficulty: 'medium',
        intentionalProps: true,
        props: [],
        seed: `no_4pillars_${theme}_${layout}_${i}`,
      })
      const sc = generateScene(s)
      const cx = Math.floor(sc.width / 2)
      const cz = Math.floor(sc.depth / 2)
      const centerArches = sc.obstacles.filter(o => o.type === 'archway' && Math.abs(o.x - cx) <= 1 && Math.abs(o.z - cz) <= 1)
      const centerPillars = sc.obstacles.filter(o => o.type === 'pillar' && Math.abs(o.x - cx) <= 3 && Math.abs(o.z - cz) <= 3)
      if (centerArches.length > 0 && centerPillars.length >= 4) {
        throw new Error(`Detected forced central arch + 4-pillar square in ${theme}/${layout} (seed ${i})!`)
      }
      if (centerPillars.length >= 4) {
        throw new Error(`Detected 4+ clustered central pillars in ${theme}/${layout} (seed ${i}): ${JSON.stringify(centerPillars)}`)
      }
    }
  }
}
console.log('✓ Test 6 Passed: Courtyard and room variants cleanly avoid central arch + 4-pillar clichés!')

// --- Test 7: New Layouts & MapShape Reachability ---
console.log('\n[Test 7] Testing new layouts (boulevard, alleyway, crescent, bridge_crossing, compound) & mapShapes...')
const newLayoutCases = [
  { theme: 'city', layout: 'boulevard', mapShape: 'wide_boulevard' },
  { theme: 'cyberpunk', layout: 'alleyway', mapShape: 'deep_corridor' },
  { theme: 'ruins', layout: 'crescent', mapShape: 'crescent' },
  { theme: 'plains', layout: 'bridge_crossing', mapShape: 'hourglass' },
  { theme: 'castle', layout: 'compound', mapShape: 'l_bend' },
] as const

const floorSignatures = new Set<string>()
for (const c of newLayoutCases) {
  const s = sanitizeSpec({
    ...defaultSpec(c.theme, `Test ${c.layout}`, `Encounter on ${c.layout}`, 'medium', 1, `new_layout_${c.layout}`),
    layout: c.layout,
    mapShape: c.mapShape,
  })
  const sc = generateScene(s)
  const grid = buildGrid(sc)
  const spawn = sc.partySpawns[0]
  if (!spawn) throw new Error(`No partySpawn generated for ${c.layout}`)
  const reachable = flood(grid, spawn)
  for (const sp of sc.partySpawns) {
    const cellIdx = idx(grid, sp.x, sp.z)
    if (!Number.isFinite(grid.cost[cellIdx]) || !Number.isFinite(reachable.dist[cellIdx])) {
      throw new Error(`Party spawn (${sp.x},${sp.z}) unreachable in ${c.layout}/${c.mapShape}`)
    }
  }
  for (const ex of sc.exits) {
    const cellIdx = idx(grid, ex.x, ex.z)
    if (!Number.isFinite(grid.cost[cellIdx]) || !Number.isFinite(reachable.dist[cellIdx])) {
      throw new Error(`Exit (${ex.x},${ex.z}) unreachable in ${c.layout}/${c.mapShape}`)
    }
  }
  floorSignatures.add(`${sc.width}x${sc.depth}:${sc.floorOverrides?.length ?? 0}:${sc.heights?.filter(h => h !== 0).length ?? 0}`)
}
if (floorSignatures.size < 4) {
  throw new Error(`Expected varied dimensions/overrides/heights across new layouts, only got ${floorSignatures.size} unique signatures`)
}
console.log(`✓ Test 7 Passed: All 5 new layouts & mapShapes generated reachable battlemaps (${floorSignatures.size} distinct geometric profiles)!`)

// Test 8: Steampunk "THE SUMP-VAULT CISTERN" regression (no streetlight perimeter spam, rich thematic assets, canal water, full reachability)
console.log('\n[Test 8] Testing Steampunk Sump-Vault Cistern & urban streetlight regression...')
const cisternDesc =
  'Knee-deep in the foul-smelling, oil-slicked waters of the subterranean canal, you clutch the heavy bronze vault key stolen from the bleeding hands of a syndicate boss. Above, the boots of corrupt imperial magistrates echo over the grate, mobilizing their enforcers to seize the newly unearthed legion of slumbering iron golems before dawn breaks.'

const cisternDefaultLayout = defaultLayout('steampunk', `THE SUMP-VAULT CISTERN ${cisternDesc}`)
if (cisternDefaultLayout !== 'cistern_hub' && cisternDefaultLayout !== 'bridge_crossing') {
  throw new Error(`Expected defaultLayout for canal/cistern description to be 'cistern_hub' or 'bridge_crossing', got '${cisternDefaultLayout}'`)
}

const cisternSpec = sanitizeSpec({
  ...defaultSpec('steampunk', 'THE SUMP-VAULT CISTERN', cisternDesc, 'hard', 1, 'sump_vault_cistern_seed'),
  layout: 't_junction',
  width: 22,
  depth: 26,
  props: [{ type: 'crate', count: 2 }],
})
const cisternScene = generateScene(cisternSpec)

const gasLampCount = cisternScene.obstacles.filter(o => o.type === 'gas_lamp').length
if (gasLampCount > 10) {
  throw new Error(`Expected <= 10 gas_lamp obstacles in THE SUMP-VAULT CISTERN, got ${gasLampCount}`)
}

const obstacleTypes = new Set(cisternScene.obstacles.map(o => o.type))
for (const expectedAsset of ['steam_boiler', 'coal_cart', 'clockwork_kiosk'] as const) {
  if (!obstacleTypes.has(expectedAsset)) {
    throw new Error(`Expected signature steampunk asset '${expectedAsset}' in THE SUMP-VAULT CISTERN`)
  }
}

const canalWaterTiles = (cisternScene.surfaces ?? []).filter(s => s.type === 'water')
if (canalWaterTiles.length === 0) {
  throw new Error('Expected canal water surface tiles generated from subterranean canal description, got 0')
}

const cisternGrid = buildGrid(cisternScene)
const cisternSpawn = cisternScene.partySpawns[0]
if (!cisternSpawn) {
  throw new Error('Expected partySpawns[0] in THE SUMP-VAULT CISTERN')
}
const cisternReach = flood(cisternGrid, cisternSpawn)
for (const spawn of cisternScene.partySpawns) {
  const cIdx = idx(cisternGrid, spawn.x, spawn.z)
  if (!Number.isFinite(cisternGrid.cost[cIdx]) || !Number.isFinite(cisternReach.dist[cIdx])) {
    throw new Error(`Party spawn (${spawn.x},${spawn.z}) is not reachable in THE SUMP-VAULT CISTERN`)
  }
}
for (const ex of cisternScene.exits) {
  const cIdx = idx(cisternGrid, ex.x, ex.z)
  if (!Number.isFinite(cisternGrid.cost[cIdx]) || !Number.isFinite(cisternReach.dist[cIdx])) {
    throw new Error(`Exit '${ex.label}' at (${ex.x},${ex.z}) is not reachable in THE SUMP-VAULT CISTERN`)
  }
}

const urbanThemes = ['steampunk', 'city', 'cyberpunk'] as const
const urbanLayouts = [
  't_junction',
  'l_shape',
  'rotunda',
  'open',
  'crossroads',
  'boulevard',
  'bridge_crossing',
] as const
const streetlightTypes = new Set(['gas_lamp', 'street_light', 'cyber_street_light'])

for (const uTheme of urbanThemes) {
  for (const uLayout of urbanLayouts) {
    const uSpec = sanitizeSpec({
      ...defaultSpec(uTheme, `${uTheme} ${uLayout}`, `A bustling ${uTheme} district laid out as a ${uLayout}.`, 'medium', 1, `lamp_check_${uTheme}_${uLayout}`),
      layout: uLayout,
      width: 24,
      depth: 24,
    })
    const urbanScene = generateScene(uSpec)
    const lampCount = urbanScene.obstacles.filter(o => streetlightTypes.has(o.type)).length
    if (lampCount > 10) {
      throw new Error(`Too many streetlights (${lampCount} > 10) for ${uTheme}/${uLayout}`)
    }
  }
}

console.log(
  `✓ Test 8 Passed: Steampunk cistern has ${gasLampCount} gas_lamps, signature steampunk props, ${canalWaterTiles.length} canal water tiles, full reachability, and <= 10 streetlights across all 21 urban theme/layout pairs!`
)

// Test 9: Setpiece terrainFeatures, story-driven tactical enemies/NPCs/exits, & hidden secret reveal flow
console.log('\n[Test 9] Testing setpiece terrainFeatures, tactical spawns, secrets & DM reveal flow...')
const setpieceCases = [
  {
    name: 'cliff_ledge',
    theme: 'mountain' as const,
    feature: { kind: 'cliff_ledge' as const, position: 'north' as const, width: 4 },
    verify: (sc: SceneBlueprint) => {
      if (!sc.heights?.some(h => h >= 1)) throw new Error('cliff_ledge missing tier-1 elevation')
      if (!sc.obstacles.some(o => o.type === 'stairs')) throw new Error('cliff_ledge missing connecting stairs')
    },
  },
  {
    name: 'island_platform',
    theme: 'forest' as const,
    feature: { kind: 'island_platform' as const, position: 'center' as const, width: 5 },
    verify: (sc: SceneBlueprint) => {
      if (!sc.heights?.some(h => h === -1)) throw new Error('island_platform missing -1 moat')
      if (!(sc.surfaces ?? []).some(s => s.type === 'water')) throw new Error('island_platform missing moat water surface')
    },
  },
  {
    name: 'ritual_dais',
    theme: 'temple' as const,
    feature: { kind: 'ritual_dais' as const, position: 'north' as const },
    verify: (sc: SceneBlueprint) => {
      if (!sc.heights?.some(h => h >= 1)) throw new Error('ritual_dais missing elevated dais')
      if (!(sc.surfaces ?? []).some(s => s.type === 'blessed')) throw new Error('ritual_dais missing blessed corner glyphs')
    },
  },
  {
    name: 'ambush_balcony',
    theme: 'steampunk' as const,
    feature: { kind: 'ambush_balcony' as const },
    verify: (sc: SceneBlueprint) => {
      if ((sc.heights?.filter(h => h >= 1).length ?? 0) < 12) throw new Error('ambush_balcony missing flanking ledges')
      if (sc.obstacles.filter(o => o.type === 'stairs').length < 2) throw new Error('ambush_balcony missing balcony stairs')
    },
  },
  {
    name: 'secret_alcove',
    theme: 'crypt' as const,
    feature: { kind: 'secret_alcove' as const, position: 'east' as const },
    verify: (sc: SceneBlueprint) => {
      if (!(sc.floorOverrides ?? []).some(f => f.kind === 'checker')) throw new Error('secret_alcove missing checker interior floor')
      if (!sc.interactables.some(it => it.hidden)) throw new Error('secret_alcove scene missing hidden secret interactable')
    },
  },
]

for (const scCase of setpieceCases) {
  const sp = sanitizeSpec({
    ...defaultSpec(scCase.theme, `Test ${scCase.name}`, `Story arena with ${scCase.name}`, 'medium', 1, `setpiece_${scCase.name}`),
    layout: 'open',
    size: 'large',
    terrainFeatures: [scCase.feature],
  })
  const built = generateScene(sp)
  scCase.verify(built)
  const g = buildGrid(built)
  const spawn0 = built.partySpawns[0]
  if (!spawn0) throw new Error(`No partySpawn in ${scCase.name}`)
  const reach = flood(g, spawn0)
  for (const ps of built.partySpawns) {
    const ci = idx(g, ps.x, ps.z)
    if (!Number.isFinite(g.cost[ci]) || !Number.isFinite(reach.dist[ci])) {
      throw new Error(`Spawn (${ps.x},${ps.z}) unreachable in ${scCase.name}`)
    }
  }
  for (const ex of built.exits) {
    const ci = idx(g, ex.x, ex.z)
    if (!Number.isFinite(g.cost[ci]) || !Number.isFinite(reach.dist[ci])) {
      throw new Error(`Exit (${ex.x},${ex.z}) unreachable in ${scCase.name}`)
    }
  }
}

// Rich story-inclusive SceneSpec with tactical high_ground enemies, positioned NPCs, multi-side exits, and hidden secret
const storySpec = sanitizeSpec({
  name: 'Clockwork Sluiceway Ambush',
  description: 'Syndicate sharpshooters hold the elevated catwalks above a simmering subterranean canal.',
  theme: 'steampunk',
  layout: 'boulevard',
  size: 'large',
  mood: 'dim',
  intentionalProps: true,
  terrainFeatures: [
    { kind: 'ambush_balcony' },
    { kind: 'secret_alcove', position: 'east' },
  ],
  props: [
    { type: 'steam_boiler', count: 3, placement: 'row_north' },
    { type: 'coal_cart', count: 3, placement: 'convoy' },
    { type: 'clockwork_kiosk', count: 2, placement: 'sidewalk_row' },
  ],
  interactables: [
    { type: 'lever', name: 'Floodgate Release Lever', description: 'Heavy brass lever controlling the lower canal lock', placement: 'center', state: 'active', hidden: false },
    { type: 'chest', name: 'Syndicate Cipher Strongbox', description: 'Hidden brass strongbox inside the concealed alcove', placement: 'corner', state: 'locked', hidden: true },
  ],
  enemies: [
    { template: 'skeleton_archer', name: 'Syndicate Marksman', count: 2, placement: 'high_ground' },
    { template: 'chrono_golem', name: 'Vault Enforcer', count: 1, placement: 'chokepoint' },
  ],
  npcs: [
    { name: 'Inspector Ward', role: 'Guild Investigator', description: 'Brass-goggled detective crouching near the kiosk', disposition: 'friendly', dialogue: 'Get to cover — snipers on the catwalks!', placement: 'sidewalk_row' },
  ],
  exits: [
    { label: 'North Vault Gate', leadsTo: 'The Inner Clockwork Vault', side: 'north' },
    { label: 'East Maintenance Tunnel', leadsTo: 'Steamy Utility Conduits', side: 'east' },
  ],
})
const storyScene = generateScene(storySpec)
if (storyScene.enemies.length !== 3) {
  throw new Error(`Expected 3 enemies in storyScene, got ${storyScene.enemies.length}`)
}
const marksmenOnHighGround = storyScene.enemies
  .filter(e => e.name.includes('Marksman'))
  .filter(e => (storyScene.heights?.[e.z * storyScene.width + e.x] ?? 0) >= 1)
if (marksmenOnHighGround.length === 0) {
  throw new Error('Expected high_ground marksmen to spawn on elevated ambush_balcony tiles')
}
if (storyScene.exits.length !== 2 || !storyScene.exits.some(e => e.label === 'North Vault Gate') || !storyScene.exits.some(e => e.label === 'East Maintenance Tunnel')) {
  throw new Error('Expected both custom story exits to be preserved')
}
const secretObj = storyScene.interactables.find(i => i.hidden && i.name === 'Syndicate Cipher Strongbox')
if (!secretObj) {
  throw new Error('Expected hidden Syndicate Cipher Strongbox secret interactable in storyScene')
}

// Verify processGeminiFunctionCalls reveals hidden secret via interactable_state
const testState = createStarterGameState()
enterScene(testState, storyScene)
const actorId = testState.partyIds[0]
const explicitReveal = processGeminiFunctionCalls(
  [{ name: 'interactable_state', args: { interactableId: secretObj.name, state: 'open' } }],
  { kind: 'action', message: 'I pry open the hidden strongbox', actorId, state: testState },
  'You pop the brass latch open!'
)
if (!explicitReveal.effects.some(e => e.type === 'interactable_state' && e.hidden === false)) {
  throw new Error('Expected interactable_state tool call on hidden object to emit hidden: false')
}

const narrativeReveal = processGeminiFunctionCalls(
  [],
  { kind: 'action', message: '[Awareness Check • Roll: 18 vs DC 12 - Success] Search the east wall', actorId, state: testState },
  'Sweeping aside the soot-stained grating, you uncover the **Syndicate Cipher Strongbox**!'
)
if (!narrativeReveal.effects.some(e => e.type === 'interactable_state' && e.interactableId === secretObj.id && e.hidden === false)) {
  throw new Error('Expected narrative discovery of hidden secret to emit interactable_state reveal effect')
}

console.log('✓ Test 9 Passed: All 5 setpiece terrainFeatures, tactical enemy placements, custom NPCs/exits, and hidden secret reveals verified!')

// --- Test 10: Boat (ocean), Skyship (sky), and Tavern Proportions, Rigging & Outfitting ---
console.log('\n[Test 10] Verifying ocean/sky multi-tier ship rigging, center masts, and compact tavern taproom outfitting...')

if ((OBSTACLE_HEIGHT.ship_mast ?? 0) < 5.0) {
  throw new Error(`Expected OBSTACLE_HEIGHT.ship_mast >= 5.0, got ${OBSTACLE_HEIGHT.ship_mast}`)
}
for (const propType of ['ship_mast', 'table', 'cannon'] as const) {
  for (const checkTheme of ['ocean', 'sky', 'tavern'] as const) {
    const resolved = resolveBiomePropSpec({ type: propType, x: 1, z: 1 }, checkTheme)
    if (resolved !== null) {
      throw new Error(`Expected resolveBiomePropSpec(${propType}, ${checkTheme}) to return null so procedural high-detail builder runs, got ${JSON.stringify(resolved)}`)
    }
  }
}

const assertFullConnectivity = (bp: SceneBlueprint, label: string) => {
  const g = buildGrid(bp)
  const field = flood(g, bp.partySpawns[0])
  for (const ex of bp.exits) {
    if (!Number.isFinite(field.dist[idx(g, ex.x, ex.z)])) {
      throw new Error(`[${label}] Exit "${ex.label}" at (${ex.x}, ${ex.z}) is unreachable!`)
    }
  }
  for (const en of bp.enemies) {
    if (!Number.isFinite(field.dist[idx(g, en.x, en.z)])) {
      throw new Error(`[${label}] Enemy "${en.name}" at (${en.x}, ${en.z}) is unreachable!`)
    }
  }
  for (const npc of bp.npcs ?? []) {
    if (!Number.isFinite(field.dist[idx(g, npc.x, npc.z)])) {
      throw new Error(`[${label}] NPC "${npc.name}" at (${npc.x}, ${npc.z}) is unreachable!`)
    }
  }
  for (const inter of bp.interactables ?? []) {
    if (inter.hidden) continue
    const interReachable =
      Number.isFinite(field.dist[idx(g, inter.x, inter.z)]) ||
      [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => {
        const nx = inter.x + dx
        const nz = inter.z + dz
        return nx >= 0 && nx < bp.width && nz >= 0 && nz < bp.depth && Number.isFinite(field.dist[idx(g, nx, nz)])
      })
    if (!interReachable) {
      throw new Error(`[${label}] Interactable "${inter.name}" at (${inter.x}, ${inter.z}) is unreachable!`)
    }
  }
}

const shipCases: Array<{ label: string; spec: ReturnType<typeof defaultSpec> }> = [
  {
    label: 'ocean_standard',
    spec: sanitizeSpec({
      ...defaultSpec('ocean', 'The Crimson Galleon', 'Boarding clash across sunlit timber decks', 'medium', 2, 'ship_ocean_10'),
      width: 30,
      depth: 32,
      enemies: [{ template: 'pirate_raider', name: 'Deck Corsair', count: 3, placement: 'scattered' }],
      npcs: [{ name: 'Bosun Briggs', role: 'First Mate', description: 'Barking orders from the waist', disposition: 'friendly', dialogue: 'Trim the mainsail!', placement: 'center' }],
      interactables: [{ type: 'chest', name: 'Captain Powder Keg Chest', description: 'Bound in brass hoops', placement: 'center', state: 'closed', hidden: false }],
    }),
  },
  {
    label: 'sky_standard',
    spec: sanitizeSpec({
      ...defaultSpec('sky', 'Aetherwind Dreadnought', 'High-altitude skyship skirmish above cloud banks', 'medium', 3, 'ship_sky_10'),
      width: 28,
      depth: 30,
      enemies: [{ template: 'sky_corsair', name: 'Skywing Marauder', count: 3, placement: 'high_ground' }],
      interactables: [{ type: 'lever', name: 'Aether Rudder Lock', description: 'Brass helm stabilizer', placement: 'edge', state: 'active', hidden: false }],
    }),
  },
  {
    label: 'ocean_intentional_offcenter_guard',
    spec: sanitizeSpec({
      ...defaultSpec('ocean', 'Ironclad Corsair', 'Story-directed boarding battle with cursed cannons', 'hard', 2, 'ship_intentional_10'),
      intentionalProps: true,
      props: [
        { type: 'ship_mast', count: 3, placement: 'scattered' },
        { type: 'ship_mast', x: 3, z: 9 },
        { type: 'ship_wheel', count: 2, placement: 'center' },
        { type: 'ship_wheel', x: 5, z: 12 },
        { type: 'table', count: 1, placement: 'center' },
        { type: 'barrel', count: 4, placement: 'edge' },
      ],
      enemies: [{ template: 'pirate_raider', name: 'Boarding Bosun', count: 2, placement: 'center' }],
      interactables: [{ type: 'chest', name: 'Quartermaster Coffer', description: 'Ironbound sea chest', placement: 'center', state: 'locked', hidden: false }],
    }),
  },
]

for (const { label, spec } of shipCases) {
  const bp = generateScene(spec)
  if (bp.width < 16 || bp.width > 20 || bp.depth < 20 || bp.depth > 24) {
    throw new Error(`[${label}] Expected ship dims in [16..20]x[20..24], got ${bp.width}x${bp.depth}`)
  }
  const midX = Math.floor(bp.width / 2)
  const masts = bp.obstacles.filter((o) => o.type === 'ship_mast')
  if (masts.length < 1) {
    throw new Error(`[${label}] Expected centerline ship_mast(s), got 0`)
  }
  for (const m of masts) {
    if (m.x !== midX || (m.rot ?? 0) !== 0) {
      throw new Error(`[${label}] Expected ship_mast centered at x=${midX}, rot=0; got x=${m.x}, z=${m.z}, rot=${m.rot}`)
    }
  }
  const wheels = bp.obstacles.filter((o) => o.type === 'ship_wheel')
  if (wheels.length !== 1) {
    throw new Error(`[${label}] Expected exactly 1 ship_wheel, got ${wheels.length}`)
  }
  const wheelH = bp.heights?.[wheels[0].z * bp.width + wheels[0].x] ?? 0
  if (wheelH < 2) {
    throw new Error(`[${label}] Expected ship_wheel on raised Quarterdeck (heights >= 2), got height=${wheelH} at (${wheels[0].x}, ${wheels[0].z})`)
  }

  let hasForecastle = false
  let hasWaist = false
  let hasQuarterdeck = false
  for (let z = 0; z < bp.depth; z++) {
    for (let x = 0; x < bp.width; x++) {
      const h = bp.heights?.[z * bp.width + x] ?? 0
      if (h === 1) hasWaist = true
      if (h >= 2 && z < Math.floor(bp.depth / 2)) hasForecastle = true
      if (h >= 2 && z > Math.floor(bp.depth / 2)) hasQuarterdeck = true
    }
  }
  if (!hasForecastle || !hasWaist || !hasQuarterdeck) {
    throw new Error(`[${label}] Missing 3-zone deck tiers: forecastle=${hasForecastle}, waist=${hasWaist}, quarterdeck=${hasQuarterdeck}`)
  }
  assertFullConnectivity(bp, label)
  console.log(`  - Vessel "${label}" (${bp.width}x${bp.depth}): masts=${masts.length} @ x=${midX}, wheel=(${wheels[0].x},${wheels[0].z}, h=${wheelH}), 3 deck zones + full connectivity OK`)
}

const tavernLayouts: SceneLayout[] = ['room', 'l_shape', 'chamber_complex', 'hall']
for (const layout of tavernLayouts) {
  const tSpec = sanitizeSpec({
    ...defaultSpec('tavern', `The Gilded Flagon (${layout})`, 'A bustling warm taproom brawl around heavy oak tables', 'medium', 2, `tavern_${layout}_10`),
    layout,
    width: 30,
    depth: 32,
    structures: undefined,
    enemies: [{ template: 'bandit_thug', name: 'Rowdy Cutthroat', count: 3, placement: 'scattered' }],
    npcs: [{ name: 'Barkeep Greta', role: 'Innkeeper', description: 'Wiping a tankard behind the bar', disposition: 'friendly', dialogue: 'Watch the furniture!', placement: 'edge' }],
    interactables: [{ type: 'chest', name: 'Cellar Tip Jar', description: 'Heavy oak strongbox', placement: 'corner', state: 'closed', hidden: false }],
  })
  const tBp = generateScene(tSpec)
  if (tBp.width > 20 || tBp.depth > 20) {
    throw new Error(`[tavern:${layout}] Expected compact tavern dims <= 20x20, got ${tBp.width}x${tBp.depth}`)
  }
  if (!tBp.obstacles.some((o) => o.type === 'hearth_oven')) {
    throw new Error(`[tavern:${layout}] Expected hearth_oven in tavern`)
  }
  if (!tBp.obstacles.some((o) => o.type === 'barrel')) {
    throw new Error(`[tavern:${layout}] Expected barrel(s) in tavern`)
  }
  if (!tBp.floorOverrides?.some((f) => f.kind === 'carpet')) {
    throw new Error(`[tavern:${layout}] Expected carpet floorOverrides in tavern`)
  }
  const multiTables = tBp.obstacles.filter((o) => o.type === 'table' && ((o.w ?? 1) >= 2 || (o.d ?? 1) >= 2))
  if (multiTables.length < 4) {
    throw new Error(`[tavern:${layout}] Expected >= 4 multi-tile (2x1+) banquet tables, got ${multiTables.length}`)
  }
  assertFullConnectivity(tBp, `tavern:${layout}`)
  console.log(`  - Tavern "${layout}" (${tBp.width}x${tBp.depth}): hearth=${tBp.obstacles.filter(o => o.type === 'hearth_oven').length}, 2x1 tables=${multiTables.length}, barrels=${tBp.obstacles.filter(o => o.type === 'barrel').length}, carpet tiles=${tBp.floorOverrides?.filter(f => f.kind === 'carpet').length ?? 0}, connectivity OK`)
}

console.log('✓ Test 10 Passed: Ocean/skyship proportions, centerline rigged masts, multi-tier decks, and compact richly furnished taverns verified!')

// --- Test 11: Expanded Story Setpieces, 16 New 3D Assets, Alias Normalization, Formations & Deterministic Volcano Crescent ---
console.log('\n[Test 11] Testing 16 new assets, DM aliases, 3 terrain features, 3 structures, 4 formations, story synthesizer & volcano crescent...')

// 11a. All 16 new ObstacleTypes survive sanitizeSpec and place on appropriate themed maps
const newAssetCases: Array<{ type: ObstacleType; theme: SceneBlueprint['theme'] }> = [
  { type: 'siege_catapult', theme: 'castle' },
  { type: 'wooden_watchtower', theme: 'forest' },
  { type: 'merchant_wagon', theme: 'plains' },
  { type: 'blacksmith_anvil', theme: 'village' },
  { type: 'gibbet_cage', theme: 'crypt' },
  { type: 'arcane_circle', theme: 'temple' },
  { type: 'ballista_turret', theme: 'castle' },
  { type: 'collapse_trap', theme: 'crypt' },
  { type: 'alchemist_workbench', theme: 'steampunk' },
  { type: 'camp_tent_pavilion', theme: 'plains' },
  { type: 'crane_gantry', theme: 'steampunk' },
  { type: 'statue_gargoyle_perch', theme: 'sanguine' },
  { type: 'holo_command_table', theme: 'cyberpunk' },
  { type: 'server_mainframe', theme: 'cyberpunk' },
  { type: 'treasure_hoard', theme: 'cavern' },
  { type: 'banner_war_standard', theme: 'castle' },
]

for (const { type, theme } of newAssetCases) {
  const sp = sanitizeSpec({
    name: `Asset Probe ${type}`,
    description: `Isolated showcase for ${type}`,
    theme,
    layout: 'open',
    size: 'medium',
    mood: 'bright',
    intentionalProps: true,
    props: [{ type, count: 2, placement: 'center' }],
  })
  if (!sp.props.some((p) => p.type === type)) {
    throw new Error(`[Test 11a] sanitizeSpec failed to keep new asset "${type}" on theme "${theme}"`)
  }
  const bp = generateScene(sp)
  if (!bp.obstacles.some((o) => o.type === type)) {
    throw new Error(`[Test 11a] generateScene failed to place new asset "${type}" on theme "${theme}"`)
  }
}

// 11b. Common DM prompt alias normalization in sanitizeSpec
const aliasSpec = sanitizeSpec({
  name: 'Alias Normalization Test',
  description: 'Testing DM prompt alias normalization',
  theme: 'castle',
  layout: 'open',
  size: 'large',
  intentionalProps: true,
  props: [
    { type: 'wagon', count: 1, placement: 'center' },
    { type: 'anvil', count: 1, placement: 'edge' },
    { type: 'treasure_pile', count: 1, placement: 'north' },
    { type: 'catapult', count: 1, placement: 'siege_line' },
  ],
})
const expectedMapped: ObstacleType[] = ['merchant_wagon', 'blacksmith_anvil', 'treasure_hoard', 'siege_catapult']
for (const expectedType of expectedMapped) {
  if (!aliasSpec.props.some((p) => p.type === expectedType)) {
    throw new Error(`[Test 11b] Alias did not normalize to "${expectedType}"`)
  }
}
const cyberAliasSpec = sanitizeSpec({
  name: 'Cyber Alias Test',
  description: 'Data heist chamber',
  theme: 'cyberpunk',
  layout: 'open',
  size: 'medium',
  intentionalProps: true,
  props: [
    { type: 'holo_table', count: 1, placement: 'center' },
    { type: 'server_rack', count: 2, placement: 'colonnade' },
  ],
})
if (!cyberAliasSpec.props.some((p) => p.type === 'holo_command_table') || !cyberAliasSpec.props.some((p) => p.type === 'server_mainframe')) {
  throw new Error('[Test 11b] Cyber aliases holo_table/server_rack did not normalize properly')
}

// 11c. 3 new TerrainFeatures + 3 new Structures + 4 new PlacementZone formations + full connectivity
const featureAndFormationCases: Array<{
  label: string
  specRaw: any
  verify: (bp: SceneBlueprint) => void
}> = [
  {
    label: 'sniper_nest + siege_line',
    specRaw: {
      name: 'Northern Bastion Assault',
      description: 'An elevated sniper nest and siege line overlook a breached fortress approach.',
      theme: 'castle',
      layout: 'open',
      size: 'large',
      intentionalProps: true,
      terrainFeatures: [{ kind: 'sniper_nest', position: 'north' }],
      props: [{ type: 'siege_catapult', count: 3, placement: 'siege_line' }],
    },
    verify: (bp) => {
      if (!(bp.heights ?? []).some((h) => h >= 2)) throw new Error('sniper_nest missing height >= 2 tiles')
      if (!bp.obstacles.some((o) => o.type === 'siege_catapult')) throw new Error('siege_line missing siege_catapult obstacles')
    },
  },
  {
    label: 'collapsed_breach + ambush_corridor',
    specRaw: {
      name: 'Breached Keep Courtyard',
      description: 'Shattered masonry and flanking barricades mark a chaotic siege corridor.',
      theme: 'ruins',
      layout: 'open',
      size: 'large',
      intentionalProps: true,
      terrainFeatures: [{ kind: 'collapsed_breach', position: 'center' }],
      props: [{ type: 'barricade', count: 4, placement: 'ambush_corridor' }],
    },
    verify: (bp) => {
      if (!bp.obstacles.some((o) => o.type === 'rubble' || o.type === 'wall')) throw new Error('collapsed_breach missing rubble/wall geometry')
      if (bp.obstacles.filter((o) => o.type === 'barricade').length < 2) throw new Error('ambush_corridor missing barricades')
    },
  },
  {
    label: 'camp_perimeter + encampment_ring',
    specRaw: {
      name: 'Borderland Warband Encampment',
      description: 'Tattered banners encircle a burning camp brazier.',
      theme: 'plains',
      layout: 'open',
      size: 'large',
      intentionalProps: true,
      terrainFeatures: [{ kind: 'camp_perimeter', position: 'center' }],
      props: [{ type: 'banner_war_standard', count: 4, placement: 'encampment_ring' }],
    },
    verify: (bp) => {
      if (!bp.obstacles.some((o) => o.type === 'brazier_pedestal')) throw new Error('camp_perimeter missing central brazier_pedestal')
      if (bp.obstacles.filter((o) => o.type === 'banner_war_standard').length < 2) throw new Error('encampment_ring missing banner_war_standard props')
    },
  },
  {
    label: 'wizard_tower structure + ritual_circle',
    specRaw: {
      name: 'Arcane Observatory Grounds',
      description: 'A secluded wizard tower stands beside a glowing ritual ring.',
      theme: 'forest',
      layout: 'open',
      size: 'large',
      intentionalProps: true,
      structures: [{ kind: 'wizard_tower', name: 'Starfall Tower', placement: 'north' }],
      props: [{ type: 'brazier_pedestal', count: 4, placement: 'ritual_circle' }],
    },
    verify: (bp) => {
      if (!bp.obstacles.some((o) => o.type === 'arcane_circle') || !bp.obstacles.some((o) => o.type === 'alchemist_workbench')) {
        throw new Error('wizard_tower interior missing arcane_circle or alchemist_workbench')
      }
    },
  },
  {
    label: 'watchtower_post + market_bazaar structures',
    specRaw: {
      name: 'Frontier Garrison Bazaar',
      description: 'A fortified watchtower post overlooks a bustling timber market bazaar.',
      theme: 'village',
      layout: 'open',
      size: 'large',
      intentionalProps: true,
      structures: [
        { kind: 'watchtower_post', name: 'East Gate Watchpost', placement: 'northeast', width: 7, depth: 6 },
        { kind: 'market_bazaar', name: 'Silk Trader Hall', placement: 'northwest', width: 7, depth: 6 },
      ],
      props: [{ type: 'merchant_wagon', count: 2, placement: 'convoy' }],
    },
    verify: (bp) => {
      if (!bp.obstacles.some((o) => o.type === 'ballista_turret')) throw new Error('watchtower_post missing ballista_turret')
      if (!bp.obstacles.some((o) => o.type === 'market_stall')) throw new Error('market_bazaar missing market_stall')
    },
  },
]

for (const c of featureAndFormationCases) {
  const sp = sanitizeSpec(c.specRaw)
  const bp = generateScene(sp)
  c.verify(bp)
  assertFullConnectivity(bp, `Test 11c:${c.label}`)
}

// 11d. enrichSpecFromStoryContext auto-synthesizes terrainFeatures, convoy props, and tactical enemy placements
const minimalCaravanSpec = sanitizeSpec({
  name: "Royal Caravan Ambush on the King's Road",
  description: 'Bandit archers perch above the highway while heavily armed guards block the merchant wagon convoy.',
  theme: 'plains',
  layout: 'open',
  size: 'large',
  enemies: [
    { template: 'skeleton_archer', name: 'Bandit Archer', count: 2 },
    { template: 'skeleton_warrior', name: 'Roadblock Guard', count: 2 },
    { template: 'hobgoblin_warlord', name: 'Bandit Captain', count: 1, isBoss: true },
  ],
})
if (!minimalCaravanSpec.terrainFeatures?.some((f) => f.kind === 'road') || !minimalCaravanSpec.terrainFeatures?.some((f) => f.kind === 'ambush_balcony')) {
  throw new Error('[Test 11d] enrichSpecFromStoryContext failed to synthesize road + ambush_balcony for caravan ambush')
}
if (!minimalCaravanSpec.props.some((p) => p.type === 'merchant_wagon' && p.placement === 'convoy')) {
  throw new Error('[Test 11d] enrichSpecFromStoryContext failed to synthesize merchant_wagon convoy')
}
const archerPlacement = minimalCaravanSpec.enemies.find((e) => e.name.includes('Archer'))?.placement
const guardPlacement = minimalCaravanSpec.enemies.find((e) => e.name.includes('Guard'))?.placement
const bossPlacement = minimalCaravanSpec.enemies.find((e) => e.name.includes('Captain'))?.placement
if (archerPlacement !== 'high_ground' || guardPlacement !== 'chokepoint' || bossPlacement !== 'center') {
  throw new Error(`[Test 11d] Tactical enemy placement mismatch: archer=${archerPlacement}, guard=${guardPlacement}, boss=${bossPlacement}`)
}
const caravanBp = generateScene(minimalCaravanSpec)
assertFullConnectivity(caravanBp, 'Test 11d:caravan_ambush')

// 11e. Deterministic Volcano Crescent (Obsidian Caldera Rim) fire surface + rock guarantee
const obsidianSpec = sanitizeSpec({
  name: 'Obsidian Caldera Rim',
  description: 'Razor-sharp volcanic glass ridges overlooking glowing lakes of boiling magma.',
  theme: 'volcano',
  layout: 'crescent',
  mapShape: 'crescent',
  size: 'medium',
  mood: 'warm',
})
const obsidianBp = generateScene(obsidianSpec)
const fireSurfaceCount = (obsidianBp.surfaces ?? []).filter((s) => s.type === 'fire').length
const volcanoRockCount = obsidianBp.obstacles.filter((o) => o.type === 'rock' || o.type === 'rubble').length
if (fireSurfaceCount === 0) {
  throw new Error(`[Test 11e] Expected Obsidian Caldera Rim to have fire surfaces, got 0`)
}
if (volcanoRockCount < 2) {
  throw new Error(`[Test 11e] Expected Obsidian Caldera Rim to have >= 2 volcanic rock/rubble obstacles, got ${volcanoRockCount}`)
}
assertFullConnectivity(obsidianBp, 'Test 11e:Obsidian Caldera Rim')

console.log('✓ Test 11 Passed: All 16 new assets, DM alias normalization, 3 terrain features, 3 structures, 4 formations, story synthesizer, and volcano crescent guarantee verified!')

// ── Test 12: Coherent Outdoor/Indoor Villas, Architectural Flooring & Multi-Room Structures ──
console.log('\n[Test 12] Coherent island/outdoor villa conversion, architectural interior floors, multi-room partitions & dense furnishing...')

// 12a. Regression: "The Amber Villa Backroom" — island theme + chamber_complex from AI DM must convert to open beach + multi-room furnished villa
const villaSpec = sanitizeSpec({
  name: 'The Amber Villa Backroom',
  description: 'Exiled to the coastal villas after two tumultuous reigns, the aging demagogue forges royal edicts behind closed doors. Standing in a smoky backroom overlooking a boiling mob of laborers outside.',
  theme: 'island',
  layout: 'chamber_complex',
  size: 'medium',
  mood: 'bright',
  structures: [],
})
if (villaSpec.layout === 'chamber_complex' || villaSpec.layout === 'room' || villaSpec.layout === 'hall') {
  throw new Error(`[Test 12a] Expected island villa to convert out of bare walled layout, got layout=${villaSpec.layout}`)
}
if (!villaSpec.structures || villaSpec.structures.length === 0) {
  throw new Error('[Test 12a] Expected island villa sanitizeSpec to synthesize a walkable Villa structure')
}
const villaBp = generateScene(villaSpec)
const outerEdgeWallsVilla = villaBp.obstacles.filter(
  (o) =>
    o.type === 'wall' &&
    (o.x === 0 || o.z === 0 || o.x === villaBp.width - 1 || o.z === villaBp.depth - 1)
)
if (outerEdgeWallsVilla.length > 0) {
  throw new Error(`[Test 12a] Expected open natural beach perimeter on island villa map, found ${outerEdgeWallsVilla.length} outer edge walls`)
}
const villaArchways = villaBp.obstacles.filter((o) => o.type === 'archway')
if (villaArchways.length < 2) {
  throw new Error(`[Test 12a] Expected >= 2 archways (outer door + interior backroom partition doorway), got ${villaArchways.length}`)
}
const villaFloorOverrides = villaBp.floorOverrides ?? []
if (villaFloorOverrides.length < 60) {
  throw new Error(`[Test 12a] Expected >= 60 architectural floorOverrides inside multi-room Villa, got ${villaFloorOverrides.length}`)
}
const hasArchitecturalFloor = villaFloorOverrides.some((f) => f.kind === 'marble' || f.kind === 'wood' || f.kind === 'stone' || f.kind === 'carpet' || f.kind === 'checker')
if (!hasArchitecturalFloor) {
  throw new Error('[Test 12a] Expected marble/wood/stone/carpet floorOverrides inside Villa')
}
const villaFurnitureTypes = new Set([
  'table', 'bookshelf', 'weapon_rack', 'brazier_pedestal', 'hearth_oven',
  'royal_throne', 'alchemist_workbench', 'gothic_candelabra', 'barrel', 'crate', 'bar_counter',
])
const villaFurnitureCount = villaBp.obstacles.filter((o) => villaFurnitureTypes.has(o.type)).length
if (villaFurnitureCount < 6) {
  throw new Error(`[Test 12a] Expected >= 6 interior furniture props inside Villa, got ${villaFurnitureCount}`)
}
const villaCoastalProps = villaBp.obstacles.filter((o) => o.type === 'palm_tree' || o.type === 'tiki_torch' || o.type === 'coral_reef')
if (villaCoastalProps.length < 2) {
  throw new Error(`[Test 12a] Expected exterior coastal props outside the Villa, got ${villaCoastalProps.length}`)
}
assertFullConnectivity(villaBp, 'Test 12a:The Amber Villa Backroom')

// 12b. Direct generateScene with chamber_complex on island must still lay architectural floorOverrides (never raw sand inside walls)
const directIslandChamber = generateScene({
  name: 'Direct Island Sanctum Chamber',
  description: 'Inside a marble island manor wing.',
  theme: 'island',
  layout: 'chamber_complex',
  size: 'medium',
  mood: 'bright',
  props: [],
  interactables: [],
  enemies: [],
  npcs: [],
  exits: [],
}, 'test-12b')
if ((directIslandChamber.floorOverrides ?? []).length < 100) {
  throw new Error(`[Test 12b] Expected full architectural floorOverrides inside direct island chamber_complex, got ${(directIslandChamber.floorOverrides ?? []).length}`)
}
assertFullConnectivity(directIslandChamber, 'Test 12b:direct_island_chamber')

// 12c. Direct generateScene with compound on island must keep outer edge free of perimeter boxing walls
const directIslandCompound = generateScene({
  name: 'Coastal Smuggler Bastion',
  description: 'A walled northern bastion overlooking open sandy beach.',
  theme: 'island',
  layout: 'compound',
  size: 'medium',
  mood: 'bright',
  props: [],
  interactables: [],
  enemies: [],
  npcs: [],
  exits: [],
}, 'test-12c')
const compoundOuterEdgeWalls = directIslandCompound.obstacles.filter(
  (o) =>
    o.type === 'wall' &&
    (o.x === 0 || o.z === 0 || o.x === directIslandCompound.width - 1 || o.z === directIslandCompound.depth - 1)
)
if (compoundOuterEdgeWalls.length > 0) {
  throw new Error(`[Test 12c] Expected compound on island to keep outer perimeter natural (0 edge walls), got ${compoundOuterEdgeWalls.length}`)
}
if ((directIslandCompound.floorOverrides ?? []).length < 20) {
  throw new Error(`[Test 12c] Expected inner compound bastion to have floorOverrides, got ${(directIslandCompound.floorOverrides ?? []).length}`)
}
assertFullConnectivity(directIslandCompound, 'Test 12c:direct_island_compound')

// 12d. Multi-room walkable structures on forest, desert, plains, and village
const multiRoomCases = [
  { theme: 'forest' as const, layout: 'open' as const, kind: 'cottage' as const, name: 'Witchwood Manor Cottage' },
  { theme: 'desert' as const, layout: 'oasis_sanctum' as const, kind: 'temple_sanctum' as const, name: 'Sun-Baked Emir Villa' },
  { theme: 'plains' as const, layout: 'homestead' as const, kind: 'tavern_inn' as const, name: 'Crossroads Roadhouse Inn' },
  { theme: 'village' as const, layout: 'village_square' as const, kind: 'smithy_shop' as const, name: 'Master Forge Guildhouse' },
]
for (const mc of multiRoomCases) {
  const sSpec = sanitizeSpec({
    name: mc.name,
    description: `${mc.name} with partitioned front hall and private backroom chambers.`,
    theme: mc.theme,
    layout: mc.layout,
    size: 'medium',
    mood: 'bright',
    structures: [{ kind: mc.kind, name: mc.name, placement: 'north', width: 12, depth: 9 }],
  })
  const bp = generateScene(sSpec)
  const archCount = bp.obstacles.filter((o) => o.type === 'archway').length
  if (archCount < 2) {
    throw new Error(`[Test 12d:${mc.theme}/${mc.kind}] Expected >= 2 archways (outer door + interior partition doorway), got ${archCount}`)
  }
  const interiorFurnCount = bp.obstacles.filter((o) => villaFurnitureTypes.has(o.type) || o.type === 'blacksmith_anvil').length
  if (interiorFurnCount < 5) {
    throw new Error(`[Test 12d:${mc.theme}/${mc.kind}] Expected >= 5 interior furniture props, got ${interiorFurnCount}`)
  }
  if ((bp.floorOverrides ?? []).length < 50) {
    throw new Error(`[Test 12d:${mc.theme}/${mc.kind}] Expected >= 50 architectural floorOverrides, got ${(bp.floorOverrides ?? []).length}`)
  }
  assertFullConnectivity(bp, `Test 12d:${mc.theme}/${mc.kind}`)
}

console.log('✓ Test 12 Passed: Coherent island/outdoor villa conversion, open coastal grounds, architectural interior floors, multi-room partitions & dense furnishings verified!')

// --- Test 13: Sanguine/Architectural Perimeter Walls & Sewer Canal/Chamber Reachability ---
console.log('\n[Test 13] Testing sanguine architectural borders & sewer canal/chamber_complex full reachability...')

// 13a. Architectural themes on open & crossroads must build continuous perimeter walls instead of tree-swap border obstacles
for (const layout of ['open', 'crossroads'] as const) {
  const sangSpec = sanitizeSpec({
    name: `Sanguine Sanctum (${layout})`,
    description: 'Blood-lit ceremonial hall framed by dark crimson stone walls.',
    theme: 'sanguine',
    layout,
    size: 'medium',
    mood: 'dark',
  })
  const sangBp = generateScene(sangSpec, `test_13a_sanguine_${layout}`)
  const isOuterEdge = (o: { x: number; z: number; w?: number; d?: number }) =>
    o.x === 0 || o.z === 0 || o.x + (o.w ?? 1) >= sangBp.width || o.z + (o.d ?? 1) >= sangBp.depth
  const edgeWallTiles = sangBp.obstacles
    .filter((o) => o.type === 'wall' && isOuterEdge(o))
    .reduce((sum, o) => sum + (o.w ?? 1) * (o.d ?? 1), 0)
  const edgeClutter = sangBp.obstacles.filter(
    (o) => (o.type === 'pillar' || o.type === 'iron_portcullis') && isOuterEdge(o)
  )
  if (edgeWallTiles < 40) {
    throw new Error(`[Test 13a] Expected >= 40 perimeter wall tiles on sanguine/${layout}, got ${edgeWallTiles}`)
  }
  if (edgeClutter.length > 0) {
    throw new Error(`[Test 13a] Expected 0 pillar/iron_portcullis tiles on sanguine/${layout} outer border, got ${edgeClutter.length}`)
  }
  assertFullConnectivity(sangBp, `Test 13a:sanguine/${layout}`)
}

// 13b. Sewer chamber_complex with ns & ew canals (with and without explicit bridge) keeps north chamber & stairs dry & reachable
for (const orient of ['ns', 'ew'] as const) {
  for (const withBridge of [false, true]) {
    const feats = withBridge
      ? [
          { kind: 'canal' as const, orientation: orient, width: 2 },
          { kind: 'bridge' as const, orientation: orient === 'ns' ? ('ew' as const) : ('ns' as const), position: 'south' as const },
        ]
      : [{ kind: 'canal' as const, orientation: orient, width: 2 }]
    const sewerSpec = sanitizeSpec({
      name: `Sump Cistern (${orient}, bridge=${withBridge})`,
      description: 'Subterranean sewer canal splitting south antechamber and raised north sluice chamber.',
      theme: 'sewer',
      layout: 'chamber_complex',
      size: 'large',
      mood: 'dark',
      enemies: [
        { id: 'n_slime_1', name: 'Gutter Ooze West', template: 'ooze', x: 5, z: 3 },
        { id: 'n_slime_2', name: 'Gutter Ooze East', template: 'ooze', x: 22, z: 3 },
      ],
      terrainFeatures: feats,
    })
    sewerSpec.terrainFeatures = feats
    const sewerBp = generateScene(sewerSpec, `test_13b_sewer_${orient}_${withBridge}`)
    assertFullConnectivity(sewerBp, `Test 13b:sewer/${orient}/bridge=${withBridge}`)

    const g = buildGrid(sewerBp)
    const f = flood(g, sewerBp.partySpawns[0])
    const surfaceSet = new Set((sewerBp.surfaces ?? []).filter((s) => s.type === 'water' || s.type === 'fire').map((s) => `${s.x},${s.z}`))
    for (const st of sewerBp.obstacles.filter((o) => o.type === 'stairs')) {
      for (let x = st.x; x < st.x + (st.w ?? 1); x++) {
        for (let z = st.z; z < st.z + (st.d ?? 1); z++) {
          if (surfaceSet.has(`${x},${z}`)) {
            throw new Error(`[Test 13b] Stair tile (${x},${z}) in sewer/${orient} is flooded by liquid surface!`)
          }
        }
      }
    }

    // Count walkable vs unreachable tiles & verify no multi-tile disconnected region exists
    const N = sewerBp.width * sewerBp.depth
    const seen = new Uint8Array(N)
    const card: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    let maxStrandedRegion = 0
    for (let i = 0; i < N; i++) {
      if (seen[i] || !Number.isFinite(g.cost[i]) || Number.isFinite(f.dist[i])) continue
      const q = [i]
      seen[i] = 1
      let sz = 0
      while (q.length) {
        const c = q.pop()!
        sz++
        const cx = c % sewerBp.width
        const cz = (c / sewerBp.width) | 0
        for (const [dx, dz] of card) {
          const nx = cx + dx
          const nz = cz + dz
          if (nx < 0 || nx >= sewerBp.width || nz < 0 || nz >= sewerBp.depth) continue
          const ni = nz * sewerBp.width + nx
          if (seen[ni] || !Number.isFinite(g.cost[ni]) || Number.isFinite(f.dist[ni])) continue
          seen[ni] = 1
          q.push(ni)
        }
      }
      if (sz > maxStrandedRegion) maxStrandedRegion = sz
    }
    if (maxStrandedRegion > 1) {
      throw new Error(`[Test 13b] sewer/${orient}/bridge=${withBridge} left stranded walkable region of size ${maxStrandedRegion}`)
    }

    // Verify at least 50 walkable tiles in the northern chamber (z < floor(depth * 0.45)) are reachable on foot
    const northCutZ = Math.floor(sewerBp.depth * 0.45)
    let northReachable = 0
    for (let z = 1; z < northCutZ; z++) {
      for (let x = 1; x < sewerBp.width - 1; x++) {
        if (Number.isFinite(f.dist[z * sewerBp.width + x])) northReachable++
      }
    }
    if (northReachable < 50) {
      throw new Error(`[Test 13b] Expected >= 50 reachable walkable tiles in north sewer chamber, got ${northReachable}`)
    }
  }
}

console.log('✓ Test 13 Passed: Sanguine architectural walls & sewer canal/chamber_complex full north/south reachability verified!')

// --- Test 14: No Campfires Inside Taverns, Enclosed Rooms, or Walkable Structures ---
console.log('\n[Test 14] Verifying campfires are barred from taverns, indoor realms, and building structures (allowed outdoors only)...')

for (const layout of ['room', 'l_shape', 'chamber_complex'] as const) {
  const defaultTavern = generateScene(
    sanitizeSpec({
      name: `The Amber Tankard (${layout})`,
      description: 'Warm timber taproom with roaring stone fireplace and hearty ale barrels.',
      theme: 'tavern',
      layout,
      size: 'medium',
      mood: 'warm',
    }),
    `test_14_default_tavern_${layout}`
  )
  if (defaultTavern.interactables.some((it) => it.type === 'campfire')) {
    throw new Error(`[Test 14a] Default tavern (${layout}) unexpectedly placed an outdoor campfire!`)
  }
  if (!defaultTavern.obstacles.some((o) => o.type === 'hearth_oven')) {
    throw new Error(`[Test 14a] Tavern (${layout}) should feature a masonry hearth_oven fireplace!`)
  }

  // Even when a spec explicitly requests a campfire inside a tavern, sanitize/build converts it to an indoor brazier
  const forcedCampfireTavern = generateScene(
    sanitizeSpec({
      name: `Forced Hearth Tavern (${layout})`,
      description: 'A tavern with a fireplace requested.',
      theme: 'tavern',
      layout,
      size: 'medium',
      interactables: [{ type: 'campfire', name: 'Roaring Stone Hearth', description: 'Crackling fireplace.', placement: 'edge', state: 'lit' }],
    }),
    `test_14_forced_tavern_${layout}`
  )
  if (forcedCampfireTavern.interactables.some((it) => it.type === 'campfire')) {
    throw new Error(`[Test 14a] Explicit campfire spec in tavern (${layout}) was not sanitized to brazier!`)
  }
  if (!forcedCampfireTavern.interactables.some((it) => it.type === 'brazier')) {
    throw new Error(`[Test 14a] Expected tavern campfire fallback to convert to brazier in tavern (${layout})!`)
  }
}

// Outdoor map with walkable tavern_inn structure must keep any outdoor campfire off building floorOverrides,
// while forest open wilderness retains its outdoor campfire cleanly
const hybridStructureScene = generateScene(
  sanitizeSpec({
    name: 'Wayside Crossroads & Inn',
    description: 'An open forest road with a timber wayside inn and an abandoned trailside campfire outside.',
    theme: 'forest',
    layout: 'homestead',
    size: 'large',
    structures: [{ kind: 'tavern_inn', name: 'Wayside Inn', placement: 'north', width: 12, depth: 9 }],
    interactables: [{ type: 'campfire', name: 'Wayfarer Fire', description: 'Crackling embers outside in the dirt clearing.', placement: 'north' }],
  }),
  'test_14b_hybrid_structure'
)
const outdoorFire = hybridStructureScene.interactables.find((it) => it.type === 'campfire')
if (outdoorFire) {
  const fireFloor = (hybridStructureScene.floorOverrides ?? []).find((f) => f.x === outdoorFire.x && f.z === outdoorFire.z)
  if (fireFloor && ['carpet', 'marble', 'checker', 'wood'].includes(fireFloor.kind)) {
    throw new Error(`[Test 14b] Outdoor campfire spawned on interior floor tile "${fireFloor.kind}" at (${outdoorFire.x},${outdoorFire.z})!`)
  }
}

const wildOpenScene = generateScene(
  sanitizeSpec({
    name: 'Whispering Pine Glade',
    description: 'Open forest clearing under the stars.',
    theme: 'forest',
    layout: 'open',
    size: 'medium',
  }),
  'test_14c_wild_open'
)
if (!wildOpenScene.interactables.some((it) => it.type === 'campfire')) {
  throw new Error('[Test 14c] Open forest wilderness should retain its outdoor campfire!')
}

// Runtime spawn_interactable('campfire') inside a tavern converts cleanly to brazier
const rtState = createStarterGameState()
const tavernScene = generateScene(sanitizeSpec({ name: 'Oak & Flagons', description: 'Cozy tavern.', theme: 'tavern', layout: 'room', size: 'medium' }), 'test_14d_rt')
enterScene(rtState, tavernScene)
applyEffect(rtState, { type: 'spawn_interactable', interactableType: 'campfire', name: 'Taproom Hearth', description: 'Warm glowing embers.' })
const spawned = rtState.scene?.interactables.find((i) => i.name === 'Brass Ember Brazier' || i.name === 'Taproom Hearth')
if (!spawned || spawned.type !== 'brazier') {
  throw new Error(`[Test 14d] Expected runtime spawn_interactable('campfire') in tavern to convert to brazier, got ${spawned?.type}`)
}

console.log('✓ Test 14 Passed: Campfires cleanly blocked inside taverns, interior rooms, and walkable structures while preserved outdoors!')

// --- Test 15: Seamless Structure Doorways, Interior Wall-Matched Columns & Interior Prop Suite ---
console.log('\n[Test 15] Verifying seamless structure doorways, matched interior columns, and rich interior furnishings...')

const structureChecks: Array<{
  kind: 'tavern_inn' | 'cottage' | 'smithy_shop' | 'wizard_tower' | 'guard_barracks' | 'stone_dungeon' | 'temple_sanctum'
  expectedOneOf: string[]
  expectTimberPosts?: boolean
}> = [
  { kind: 'tavern_inn', expectedOneOf: ['bar_counter', 'wine_rack', 'hearth_oven'], expectTimberPosts: true },
  { kind: 'cottage', expectedOneOf: ['bed', 'wardrobe', 'study_desk'], expectTimberPosts: true },
  { kind: 'smithy_shop', expectedOneOf: ['blacksmith_anvil', 'weapon_rack', 'hearth_oven'] },
  { kind: 'wizard_tower', expectedOneOf: ['potion_rack', 'study_desk', 'bookshelf'] },
  { kind: 'guard_barracks', expectedOneOf: ['training_dummy', 'planning_map_table', 'weapon_rack'] },
  { kind: 'stone_dungeon', expectedOneOf: ['prison_bars', 'brazier_pedestal', 'sarcophagus'] },
  { kind: 'temple_sanctum', expectedOneOf: ['altar_lectern', 'pew_bench', 'holy_font'] },
]

for (const sc of structureChecks) {
  const sSpec = sanitizeSpec({
    name: `Interior Audit ${sc.kind}`,
    description: `Testing seamless doorways, interior columns, and furnishings for ${sc.kind}.`,
    theme: sc.kind === 'temple_sanctum' ? 'forest' : 'village',
    layout: 'homestead',
    size: 'large',
    structures: [{ kind: sc.kind, name: sc.kind, placement: 'north', width: 12, depth: 9 }],
  })
  const sBp = generateScene(sSpec, `test_15_${sc.kind}`)
  assertFullConnectivity(sBp, `Test 15:${sc.kind}`)

  const doorArches = sBp.obstacles.filter((o) => o.type === 'archway')
  if (doorArches.length === 0) {
    throw new Error(`[Test 15] Structure "${sc.kind}" generated no structural doorways!`)
  }
  for (const door of doorArches) {
    if (!door.wallStyle || (door.h ?? 2) > 1.6) {
      throw new Error(`[Test 15] Structure "${sc.kind}" doorway at (${door.x},${door.z}) missing wallStyle or exceeds 1.55m wall height (h=${door.h}, wallStyle=${door.wallStyle})`)
    }
  }

  const floorPillars = sBp.obstacles.filter((o) => o.type === 'pillar' || o.type === 'timber_post')
  for (const col of floorPillars) {
    const fHere = (sBp.floorOverrides ?? []).find((f) => f.x === col.x && f.z === col.z)
    if (fHere && ['wood', 'marble', 'stone', 'checker', 'carpet', 'dark_stone'].includes(fHere.kind)) {
      if ((col.h ?? 2.2) > 1.6) {
        throw new Error(`[Test 15] Interior column "${col.type}" in "${sc.kind}" towers above 1.55m structure walls (h=${col.h})!`)
      }
      if (col.type === 'pillar' && !col.wallStyle) {
        throw new Error(`[Test 15] Interior pillar in "${sc.kind}" missing wallStyle match!`)
      }
      if (sc.expectTimberPosts && col.type === 'pillar') {
        throw new Error(`[Test 15] Timber structure "${sc.kind}" emitted stone pillar instead of timber_post!`)
      }
    }
  }

  const presentTypes = new Set(sBp.obstacles.map((o) => o.type))
  const foundInterior = sc.expectedOneOf.filter((t) => presentTypes.has(t as typeof sBp.obstacles[number]['type']))
  if (foundInterior.length === 0) {
    throw new Error(`[Test 15] Structure "${sc.kind}" missing any expected interior furnishings (${sc.expectedOneOf.join(', ')}); got ${Array.from(presentTypes).join(', ')}`)
  }
}

// Runtime spawn_prop accepts aliases and preserves interior props on maps with walkable structures
const spawnState = createStarterGameState()
const villageWithInn = generateScene(
  sanitizeSpec({
    name: 'Oakbarrel Hamlet',
    description: 'Village square with a cozy tavern inn.',
    theme: 'village',
    layout: 'homestead',
    size: 'large',
    structures: [{ kind: 'tavern_inn', name: 'Oakbarrel Inn', placement: 'north', width: 12, depth: 9 }],
  }),
  'test_15_spawn_prop'
)
enterScene(spawnState, villageWithInn)
applyEffect(spawnState, { type: 'spawn_prop', obstacleType: 'bar' as typeof villageWithInn.obstacles[number]['type'], placement: 'center', count: 1 })
applyEffect(spawnState, { type: 'spawn_prop', obstacleType: 'lectern' as typeof villageWithInn.obstacles[number]['type'], placement: 'north', count: 1 })
applyEffect(spawnState, { type: 'spawn_prop', obstacleType: 'beam' as typeof villageWithInn.obstacles[number]['type'], placement: 'colonnade', count: 2 })
const obsTypesAfterSpawn = new Set((spawnState.scene?.obstacles ?? []).map((o) => o.type))
for (const expected of ['bar_counter', 'altar_lectern', 'timber_post']) {
  if (!obsTypesAfterSpawn.has(expected as typeof villageWithInn.obstacles[number]['type'])) {
    throw new Error(`[Test 15] Runtime spawn_prop alias resolution failed for "${expected}"`)
  }
}

console.log('✓ Test 15 Passed: Seamless doorways, structure-matched interior columns, and biome_interior assets verified!')

// --- Test 16: Sewer Layout Diversity & New Architectural Blueprints ---
console.log('\n[Test 16] Verifying sewer maps avoid repetitive boxes & all 6 new layouts build cleanly...')
const sewerLayoutsSeen = new Set<string>()
for (let i = 0; i < 8; i++) {
  const swSpec = defaultSpec('sewer', `Undercroft Drainage Sector ${i + 1}`, `Damp stone vaults and murky waterways below the city district ${i}`, 'medium', 3, `sewer_variety_seed_${i * 131 + 17}`)
  const swScene = generateScene(swSpec, `sewer_test_${i}`)
  sewerLayoutsSeen.add(swScene.layout || 'unknown')
  const grid = buildGrid(swScene)
  const spawn = swScene.partySpawns[0]
  if (!spawn) throw new Error(`[Test 16] Sewer map ${i} missing spawn`)
  const reachable = flood(grid, spawn)
  for (const ex of swScene.exits) {
    const c = idx(grid, ex.x, ex.z)
    if (!Number.isFinite(grid.cost[c]) || !Number.isFinite(reachable.dist[c])) {
      throw new Error(`[Test 16] Sewer map ${i} (${swScene.layout}) has unreachable exit at (${ex.x},${ex.z})`)
    }
  }
  const hasWaterOrCanal = (swScene.surfaces ?? []).some((s) => s.type === 'water' || s.type === 'poison') || (swScene.heights ?? []).some((h) => h < 0)
  if (!hasWaterOrCanal) {
    throw new Error(`[Test 16] Sewer map ${i} (${swScene.layout}) lacked any recessed canal or water/poison channel`)
  }
}
if (sewerLayoutsSeen.size < 4) {
  throw new Error(`[Test 16] Expected >= 4 distinct sewer layouts across 8 seeds, only got ${sewerLayoutsSeen.size}: ${Array.from(sewerLayoutsSeen).join(', ')}`)
}

const sixNewLayouts = [
  { theme: 'sewer', layout: 'sewer_canal' },
  { theme: 'sewer', layout: 'cistern_hub' },
  { theme: 'crypt', layout: 'multi_room_dungeon' },
  { theme: 'ruins', layout: 'tiered_aqueduct' },
  { theme: 'city', layout: 'dockside_pier' },
  { theme: 'castle', layout: 'sunken_arena' },
] as const
for (const entry of sixNewLayouts) {
  const spec = defaultSpec(entry.theme, `Test ${entry.layout}`, `Detailed ${entry.layout} chamber`, 'medium', 2, `new_arch_${entry.layout}`, { layout: entry.layout })
  const sc = generateScene(spec, `new_arch_scene_${entry.layout}`)
  if (sc.layout !== entry.layout) {
    throw new Error(`[Test 16] Expected layout '${entry.layout}', got '${sc.layout}'`)
  }
  const grid = buildGrid(sc)
  const spawn = sc.partySpawns[0]
  if (!spawn) throw new Error(`[Test 16] Missing spawn for ${entry.layout}`)
  const reachable = flood(grid, spawn)
  for (const ex of sc.exits) {
    const c = idx(grid, ex.x, ex.z)
    if (!Number.isFinite(grid.cost[c]) || !Number.isFinite(reachable.dist[c])) {
      throw new Error(`[Test 16] Layout '${entry.layout}' has unreachable exit at (${ex.x},${ex.z})`)
    }
  }
}
console.log(`✓ Test 16 Passed: Sewer maps produced ${sewerLayoutsSeen.size} unique layouts (${Array.from(sewerLayoutsSeen).join(', ')}) & all 6 new layouts verified!`)

console.log('\n=== [Infinity World] All Map Variation & Wilderness Topography Tests PASSED! ===')
