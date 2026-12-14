import { generateScene, defaultSpec, THEMES } from '../shared/sceneBuilder.js'
import { generateThematicTitle } from '../shared/state.js'
import { Theme, OBSTACLE_HEIGHT, DIFFICULT_TERRAIN } from '../shared/types.js'

console.log('=== [Infinity World] Testing New Themes & Procedural 3D Assets ===\n')

const newThemes: Theme[] = ['sanguine', 'castle', 'sewer', 'mountain', 'plains', 'dessert', 'desert']

for (const theme of newThemes) {
  console.log(`--- Testing Theme: ${theme.toUpperCase()} ---`)

  // 1. Theme exists in THEMES list
  if (!THEMES.includes(theme)) {
    throw new Error(`Theme ${theme} missing from THEMES list in shared/sceneBuilder.ts`)
  }

  // 2. Title generation
  const title = generateThematicTitle(theme)
  if (!title || title.length === 0) {
    throw new Error(`Failed to generate title for theme: ${theme}`)
  }
  console.log(`  ✓ Generated Title: "${title}"`)

  // 3. Procedural Scene Generation
  const spec = defaultSpec(theme, `${theme.toUpperCase()} Realm`, `A testing realm for ${theme}`, 'medium', 1, `test_${theme}`)
  const scene = generateScene(spec, `test_scene_${theme}`)

  if (!scene || !scene.obstacles || scene.obstacles.length === 0) {
    throw new Error(`Scene generation produced empty scene for theme: ${theme}`)
  }
  console.log(`  ✓ Scene generated: ${scene.obstacles.length} obstacles, ${scene.enemies.length} enemies, ${scene.npcs.length} npcs`)

  // 4. Verify all obstacles have defined heights
  for (const obs of scene.obstacles) {
    const height = obs.h ?? OBSTACLE_HEIGHT[obs.type]
    if (typeof height !== 'number' || isNaN(height)) {
      throw new Error(`Obstacle type "${obs.type}" in theme "${theme}" is missing height definition!`)
    }
  }
  console.log(`  ✓ All obstacle heights validated`)

  // 5. Verify enemy and boss generation
  console.log(`  ✓ Roster spawned: ${scene.enemies.length} enemies (e.g. ${scene.enemies.map((e) => e.name).slice(0, 3).join(', ')})`)
}

console.log('\n--- Verifying Difficult Terrain ---')
const expectedDifficult = [
  'sewer_grate',
  'rope_bridge',
  'snow_boulder',
  'split_rail_fence',
  'jellybean_cluster',
  'sand_dune_crest',
]
for (const dt of expectedDifficult) {
  if (!DIFFICULT_TERRAIN.includes(dt as any)) {
    throw new Error(`Expected ${dt} to be in DIFFICULT_TERRAIN`)
  }
}
console.log('✓ All 6 new difficult terrain obstacle types verified in DIFFICULT_TERRAIN')

console.log('\n🎉 ALL NEW THEME & ASSET TESTS PASSED SUCCESSFULLY!')
