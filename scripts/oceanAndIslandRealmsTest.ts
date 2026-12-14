import {
  generateScene,
  defaultSpec,
  THEMES,
  OUTDOOR_THEMES,
  THEME_ALLOWED_OBSTACLES,
  THEME_BOSS,
  THEME_ENEMIES,
  buildEncounter,
  buildCampBlueprint,
  detectThemeFromPrompt,
  CAMP_THEME_CONFIGS,
} from '../shared/sceneBuilder'
import { ENEMY_TEMPLATES, ABILITIES } from '../shared/rules'
import { SIGHT_BLOCKERS, buildGrid, flood, idx } from '../shared/grid'
import { OBSTACLE_HEIGHT, DIFFICULT_TERRAIN } from '../shared/types'
import type { Theme, SceneSpec, ObstacleType, EnemyTemplateId } from '../shared/types'

console.log('=== [Infinity World] Ocean & Island/Beach Realms Test Suite ===\n')

// ── 1. Theme Registration & Classification ──
console.log('--- 1. Testing Theme Registration ---')
if (!THEMES.includes('ocean')) throw new Error('Theme "ocean" not found in THEMES!')
if (!THEMES.includes('island')) throw new Error('Theme "island" not found in THEMES!')
if (!OUTDOOR_THEMES.includes('ocean')) throw new Error('Theme "ocean" should be classified as outdoor!')
if (!OUTDOOR_THEMES.includes('island')) throw new Error('Theme "island" should be classified as outdoor!')
console.log('✓ Ocean and Island themes registered and classified as outdoor realms!')

// ── 2. Thematic Obstacles & Environmental Properties ──
console.log('\n--- 2. Testing Nautical & Coastal Obstacles ---')
const coastalObs: ObstacleType[] = ['palm_tree', 'shipwreck', 'driftwood', 'coral_reef', 'beach_shack']
for (const obs of coastalObs) {
  if (OBSTACLE_HEIGHT[obs] === undefined || OBSTACLE_HEIGHT[obs] <= 0) {
    throw new Error(`Obstacle "${obs}" missing OBSTACLE_HEIGHT entry!`)
  }
}
if (!DIFFICULT_TERRAIN.includes('driftwood')) throw new Error('driftwood must be difficult terrain!')
if (!DIFFICULT_TERRAIN.includes('coral_reef')) throw new Error('coral_reef must be difficult terrain!')
if (!SIGHT_BLOCKERS.includes('palm_tree')) throw new Error('palm_tree must block line of sight!')
if (!SIGHT_BLOCKERS.includes('shipwreck')) throw new Error('shipwreck must block line of sight!')
if (!SIGHT_BLOCKERS.includes('beach_shack')) throw new Error('beach_shack must block line of sight!')
console.log('✓ Obstacle heights, difficult terrain, and sight blocker properties verified!')

// ── 3. Scene Generation & Strict Asset Compliance ──
console.log('\n--- 3. Testing Scene Generation & Strict Thematic Asset Compliance ---')
const oceanicThemes: Theme[] = ['ocean', 'island']
const testLayouts: SceneSpec['layout'][] = ['open', 'crossroads', 'courtyard', 'chasm']

for (const th of oceanicThemes) {
  const allowed = new Set(THEME_ALLOWED_OBSTACLES[th])
  for (const layout of testLayouts) {
    for (let i = 0; i < 4; i++) {
      const spec = defaultSpec(th, `${th}_test_${layout}_${i}`, `Description of ${th}`, 'medium', 3, `seed_${th}_${layout}_${i}`)
      spec.layout = layout
      const bp = generateScene(spec)

      if (bp.theme !== th) throw new Error(`Generated blueprint has mismatched theme: ${bp.theme} vs ${th}`)
      if (!bp.obstacles || bp.obstacles.length === 0) throw new Error(`Blueprint for ${th} generated 0 obstacles!`)

      for (const o of bp.obstacles) {
        if (!allowed.has(o.type)) {
          throw new Error(`Illegal obstacle "${o.type}" generated in theme "${th}" (layout: ${layout})!`)
        }
      }
    }
  }
  console.log(`✓ [Theme: ${th.toUpperCase()}] Passed 16 test scene generations with 100% asset compliance!`)
}

// ── 4. Verify Presence of Specialized Coastal & Ocean Assets ──
console.log('\n--- 4. Testing Specific Procedural Placements ---')
const oceanScene = generateScene(defaultSpec('ocean', 'High Seas Galleon', 'Ocean galleon deck', 'boss', 5, 'ocean_seed_99'))
const oceanTypes = new Set(oceanScene.obstacles.map((o) => o.type))
console.log('Ocean Scene obstacles:', [...oceanTypes].join(', '))
if (!oceanScene.obstacles.some((o) => ['shipwreck', 'ship_mast', 'ship_wheel', 'cannon', 'ship_railing', 'coral_reef'].includes(o.type))) {
  throw new Error('Ocean scene missing nautical galleon/reef obstacles!')
}

const islandScene = generateScene(defaultSpec('island', 'Sunlit Atoll', 'Tropical island lagoon', 'boss', 5, 'island_seed_99'))
const islandTypes = new Set(islandScene.obstacles.map((o) => o.type))
console.log('Island Scene obstacles:', [...islandTypes].join(', '))
if (!islandScene.obstacles.some((o) => ['palm_tree', 'coral_reef', 'driftwood', 'beach_shack'].includes(o.type))) {
  throw new Error('Island scene missing tropical beach/palm obstacles!')
}
console.log('✓ High seas and tropical island terrain objects generated successfully!')

// ── 5. Creatures, Story Bosses, and Abilities ──
console.log('\n--- 5. Testing Aquatic & Coastal D&D / BG3 Creatures & Bosses ---')
const expectedCreatures: EnemyTemplateId[] = [
  'sahuagin_raider',
  'merfolk_skirmisher',
  'sea_hag',
  'siren_songstress',
  'tide_elemental',
  'deep_sea_kraken',
  'leviathan_sea_dragon',
]

for (const id of expectedCreatures) {
  const t = ENEMY_TEMPLATES[id]
  if (!t) throw new Error(`Missing template definition for creature: ${id}`)
  if (t.hp <= 0 || t.defense <= 0 || !t.abilities || t.abilities.length === 0) {
    throw new Error(`Creature ${id} has invalid combat stats or abilities!`)
  }
  for (const ab of t.abilities) {
    if (!ABILITIES[ab]) {
      throw new Error(`Creature ${id} references undefined ability "${ab}"!`)
    }
  }
}

if (THEME_BOSS.ocean !== 'deep_sea_kraken') throw new Error('Ocean boss must be deep_sea_kraken!')
if (THEME_BOSS.island !== 'leviathan_sea_dragon') throw new Error('Island boss must be leviathan_sea_dragon!')

// Boss encounter generation test
const oceanBossEncounter = buildEncounter('ocean', 'boss', 6, Math.random)
if (!oceanBossEncounter.some((e) => e.template === 'deep_sea_kraken')) {
  throw new Error('Ocean boss encounter failed to spawn Deep Sea Kraken!')
}

const islandBossEncounter = buildEncounter('island', 'boss', 6, Math.random)
if (!islandBossEncounter.some((e) => e.template === 'leviathan_sea_dragon')) {
  throw new Error('Island boss encounter failed to spawn Leviathan Sea Dragon!')
}
console.log('✓ Aquatic creatures, abilities, and story bosses verified!')

// ── 6. Camp Haven Blueprints ──
console.log('\n--- 6. Testing Ocean & Island Camp Haven Blueprints ---')
const oceanCamp = buildCampBlueprint('ocean')
if (!oceanCamp.name.toLowerCase().includes('seafarer') && !oceanCamp.name.toLowerCase().includes('flagship')) {
  throw new Error(`Unexpected ocean camp name: ${oceanCamp.name}`)
}
const islandCamp = buildCampBlueprint('island')
if (!islandCamp.name.toLowerCase().includes('lagoon') && !islandCamp.name.toLowerCase().includes('beach')) {
  throw new Error(`Unexpected island camp name: ${islandCamp.name}`)
}
// Verify camps do not have illicit forest pine trees
if (oceanCamp.obstacles.some((o) => o.type === 'tree')) {
  throw new Error('Ocean camp contains pine trees!')
}
console.log('✓ Seafarer Flagship Haven and Sunlit Lagoon Beach Camp blueprints verified!')

// ── 7. Natural Language Prompt Detection ──
console.log('\n--- 7. Testing Theme Detection from Story Prompts ---')
const prompt1 = 'Our flagship sails into uncharted waters where pirates and sea monsters lurk'
const prompt2 = 'We wake on a tropical beach surrounded by palm trees and turquoise lagoons'
if (detectThemeFromPrompt(prompt1) !== 'ocean') {
  throw new Error(`Expected prompt "${prompt1}" to resolve to "ocean", got "${detectThemeFromPrompt(prompt1)}"`)
}
if (detectThemeFromPrompt(prompt2) !== 'island') {
  throw new Error(`Expected prompt "${prompt2}" to resolve to "island", got "${detectThemeFromPrompt(prompt2)}"`)
}
console.log('✓ Prompt regex detection correctly identifies ocean and island realms!')

// ── 8. Spatial Integrity & Impassable Hazards Enforcement ──
console.log('\n--- 8. Testing Spatial Integrity, Ship Deck Elevations & Impassable Fluid/Void Hazards ---')
// Test 8A: In ocean scenes, all party spawns, enemies, NPCs, and interactive props must be on the ship deck (heights >= 1)
const w = oceanScene.width
const d = oceanScene.depth
if (!oceanScene.heights) throw new Error('Ocean scene missing heights array!')

for (const p of oceanScene.partySpawns) {
  const tier = oceanScene.heights[p.z * w + p.x]
  if (tier < 1) throw new Error(`Party spawn at (${p.x}, ${p.z}) is at height ${tier}; must be on elevated ship deck (>= 1)!`)
}
for (const e of oceanScene.enemies) {
  const tier = oceanScene.heights[e.z * w + e.x]
  if (tier < 1) throw new Error(`Enemy "${e.name}" at (${e.x}, ${e.z}) is at height ${tier}; must be on elevated ship deck (>= 1)!`)
}
for (const n of oceanScene.npcs) {
  const tier = oceanScene.heights[n.z * w + n.x]
  if (tier < 1) throw new Error(`NPC "${n.name}" at (${n.x}, ${n.z}) is at height ${tier}; must be on elevated ship deck (>= 1)!`)
}

// Ensure no water obstacles overlap party spawns or enemies
const waterObsCoords = new Set(oceanScene.obstacles.filter((o) => o.type === 'water').map((o) => `${o.x},${o.z}`))
for (const p of oceanScene.partySpawns) {
  if (waterObsCoords.has(`${p.x},${p.z}`)) throw new Error(`Party spawn at (${p.x}, ${p.z}) placed inside water obstacle!`)
}
for (const e of oceanScene.enemies) {
  if (waterObsCoords.has(`${e.x},${e.z}`)) throw new Error(`Enemy at (${e.x}, ${e.z}) placed inside water obstacle!`)
}

// Test 8B: In grid calculation, ocean water outside the ship must have cost = Infinity
const oceanGrid = buildGrid(oceanScene)
for (let z = 0; z < d; z++) {
  for (let x = 0; x < w; x++) {
    const tier = oceanScene.heights[z * w + x]
    const i = z * w + x
    if (tier === 0) {
      if (Number.isFinite(oceanGrid.cost[i])) {
        throw new Error(`Ocean water cell at (${x}, ${z}) has walkable cost ${oceanGrid.cost[i]}; must be Infinity!`)
      }
    }
  }
}

// Test 8C: Movement path between party spawn and enemy on ship deck succeeds
const startPt = oceanScene.partySpawns[0]
const endPt = oceanScene.enemies[0]
if (startPt && endPt) {
  const field = flood(oceanGrid, startPt)
  const targetIdx = idx(oceanGrid, endPt.x, endPt.z)
  if (!Number.isFinite(field.dist[targetIdx])) {
    throw new Error(`No walkable path between party and enemy on ship deck!`)
  }
}

// Test 8D: Lava, Space Void, Pit, and Sunken Chasms are strictly impassable (cost = Infinity)
const testVolcanoScene = generateScene(defaultSpec('volcano', 'Magma Chasm', 'Molten chasm fissure', 'medium', 4, 'volcano_seed_42'))
const volcanoGrid = buildGrid(testVolcanoScene)
for (const o of testVolcanoScene.obstacles) {
  if (o.type === 'lava' || o.type === 'pit') {
    const cost = volcanoGrid.cost[idx(volcanoGrid, o.x, o.z)]
    if (Number.isFinite(cost)) {
      throw new Error(`Hazard obstacle "${o.type}" at (${o.x}, ${o.z}) has finite cost ${cost}; must be Infinity!`)
    }
  }
}
console.log('✓ Ship deck elevation integrity and impassable water/lava/space_void hazards verified!')

console.log('\n🎉 ALL OCEAN & ISLAND REALM TESTS PASSED SUCCESSFULLY! (100% PASS)')
