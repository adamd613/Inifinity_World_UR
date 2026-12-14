import { generateScene, defaultSpec, THEME_ALLOWED_OBSTACLES } from '../shared/sceneBuilder'
import type { Theme, SceneSpec } from '../shared/types'

console.log('=== [Infinity World] Thematic Obstacle & Environmental Asset Validation ===\n')

const themesToTest: Theme[] = [
  'space',
  'astral',
  'abyssal',
  'celestial',
  'sky',
  'glacier',
  'volcano',
  'crypt',
  'cavern',
  'temple',
  'ruins',
  'forest',
  'swamp',
  'village',
  'tavern',
  'ocean',
  'island',
]

const layouts: SceneSpec['layout'][] = ['open', 'crossroads', 'chasm', 'hall', 'cathedral']

let totalScenesTested = 0

for (const theme of themesToTest) {
  const allowed = new Set(THEME_ALLOWED_OBSTACLES[theme] || [])
  for (const layout of layouts) {
    for (let run = 0; run < 5; run++) {
      totalScenesTested++
      const spec = defaultSpec(theme, `${theme}_scene_${run}`, `Description of ${theme}`, 'medium', 1, `seed_${layout}_${run}`)
      spec.layout = layout
      const scene = generateScene(spec)

      // Verify every obstacle in scene is strictly allowed for this theme
      for (const obs of scene.obstacles) {
        if (!allowed.has(obs.type)) {
          throw new Error(
            `Illegal obstacle "${obs.type}" found in theme "${theme}" (layout: ${layout}) at (${obs.x}, ${obs.z})! Allowed: ${[...allowed].join(', ')}`
          )
        }
        if (theme === 'space' && (obs.type === 'tree' || obs.type === 'bush')) {
          throw new Error(`CRITICAL: Found ${obs.type} in SPACE environment!`)
        }
      }
    }
  }
  console.log(`✓ [Theme: ${theme.toUpperCase()}] Verified across 25 scenes with multiple layouts: 100% thematic asset compliance!`)
}

console.log(`\n🎉 ALL ${totalScenesTested} SCENE BLUEPRINTS VERIFIED! Zero illegal assets or trees in space!`)

// --- Step 2: Validate Sci-Fi Starship Obstacles in Space Environment ---
console.log('\n--- Step 2: Testing Sci-Fi Starship Terrain Objects in Space ---')
const spaceSpec = defaultSpec('space', 'Starship Hyperion - Bridge', 'Command bridge of an interstellar dreadnought', 'hard', 5, 'starship_seed_1')
spaceSpec.layout = 'hall'
const spaceScene = generateScene(spaceSpec)
const spaceObsTypes = new Set(spaceScene.obstacles.map((o) => o.type))
console.log('Space Scene Obstacles:', [...spaceObsTypes].join(', '))
const hasSciFiAssets = spaceScene.obstacles.some((o) =>
  ['sci_fi_console', 'conduit_pipe', 'cryo_pod', 'warp_core', 'airlock_door'].includes(o.type)
)
if (!hasSciFiAssets) {
  throw new Error('Expected space scene to generate sci-fi starship terrain assets!')
}
console.log('✓ Sci-Fi Starship assets verified in space environment!')

// --- Step 3: Validate Seafaring Ship Deck Obstacles in Nautical Adventure ---
console.log('\n--- Step 3: Testing Nautical Seafaring Ship Deck Terrain Objects ---')
const seaSpec = defaultSpec('village', 'The Crimson Galleon - Main Deck', 'A formidable naval warship sailing the stormy high seas', 'medium', 3, 'sea_seed_1')
seaSpec.layout = 'hall'
const seaScene = generateScene(seaSpec)
const seaObsTypes = new Set(seaScene.obstacles.map((o) => o.type))
console.log('Sea Ship Scene Obstacles:', [...seaObsTypes].join(', '))
const hasNauticalAssets = seaScene.obstacles.some((o) =>
  ['ship_mast', 'ship_wheel', 'cannon', 'cargo_net', 'ship_anchor', 'ship_railing'].includes(o.type)
)
if (!hasNauticalAssets) {
  throw new Error('Expected ship scene to generate nautical seafaring deck assets!')
}
console.log('✓ Seafaring ship deck assets verified in nautical ship adventure!')
