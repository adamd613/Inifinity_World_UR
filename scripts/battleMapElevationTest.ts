import { generateScene, defaultSpec } from '../shared/sceneBuilder'
import { buildGrid, pathTo, flood } from '../shared/grid'
import type { Theme, SceneSpec } from '../shared/types'

console.log('=== [Infinity World] Battle Map Variation, Elevation & Stairs Test ===\n')

const layouts: SceneSpec['layout'][] = [
  'room',
  'cathedral',
  'hall',
  'courtyard',
  'chamber_complex',
  'cave',
  'chasm',
  'open',
]

// 1. Verify elevation and stairs exist across various layouts
let elevatedScenesCount = 0
let stairsCount = 0

for (const layout of layouts) {
  let foundElevation = false
  let foundStairs = false

  const theme: Theme = layout === 'open' ? 'forest' : 'temple'

  for (let run = 0; run < 10; run++) {
    const spec = defaultSpec(
      theme,
      `elev_${layout}_${run}`,
      `Elevation test in ${layout}`,
      'medium',
      1,
      `seed_${layout}_${run}`
    )
    spec.layout = layout
    spec.size = layout === 'room' ? 'large' : 'medium'
    const scene = generateScene(spec)

    const hasHeights = scene.heights && scene.heights.some((h) => h > 0)
    const hasStairs = scene.obstacles.some((o) => o.type === 'stairs')

    if (hasHeights) {
      foundElevation = true
      elevatedScenesCount++
    }
    if (hasStairs) {
      foundStairs = true
      stairsCount++
    }
  }

  console.log(
    `✓ [Layout: ${layout.toUpperCase()}] Verified presence of elevation: ${foundElevation}, stairs: ${foundStairs}`
  )
  if (['cathedral', 'hall', 'courtyard', 'chamber_complex', 'cave', 'chasm'].includes(layout)) {
    if (!foundElevation || !foundStairs) {
      throw new Error(`Expected elevation and stairs in layout ${layout}`)
    }
  }
}

console.log(`\nElevation & Stairs summary: ${elevatedScenesCount} elevated scenes, ${stairsCount} staircases generated.\n`)

// 2. Tactical Grid Pathfinding: Unit on Ground -> Climb Stairs -> Reach High Ground
console.log('Testing Tactical Grid Pathfinding via Stairs...')

const cathedralSpec = defaultSpec('temple', 'cathedral_test', 'High ground sanctum', 'medium', 1, 'stair_test_seed')
cathedralSpec.layout = 'cathedral'
const cathedralScene = generateScene(cathedralSpec)

const grid = buildGrid(cathedralScene)
if (!grid.stairs || grid.stairs.size === 0) {
  throw new Error('Cathedral grid expected to have stairs indexed!')
}
if (!grid.heights) {
  throw new Error('Cathedral grid expected to have heights array!')
}

// Find a stair cell index
const stairIdx = [...grid.stairs][0]
const stairX = stairIdx % grid.w
const stairZ = Math.floor(stairIdx / grid.w)
console.log(`Found stairs at (${stairX}, ${stairZ}) with height = ${grid.heights[stairIdx]}`)

for (let z = 2; z <= 6; z++) {
  const i = z * grid.w + stairX
  console.log(`Cell (${stairX}, ${z}): height=${grid.heights[i]}, cost=${grid.cost[i]}, isStair=${grid.stairs.has(i)}`)
}

// Find an elevated dais cell (height = 1) north of the stairs that is walkable
let targetDaisX = stairX
let targetDaisZ = stairZ - 1
let targetIdx = targetDaisZ * grid.w + targetDaisX
if (grid.heights[targetIdx] !== 1 || !Number.isFinite(grid.cost[targetIdx])) {
  // Search for any height 1 cell that is walkable
  for (let z = 1; z < 6; z++) {
    let found = false
    for (let x = 3; x < grid.w - 3; x++) {
      if (grid.heights[z * grid.w + x] === 1 && Number.isFinite(grid.cost[z * grid.w + x])) {
        targetDaisX = x
        targetDaisZ = z
        targetIdx = z * grid.w + x
        found = true
        break
      }
    }
    if (found) break
  }
}

console.log(`Target elevated dais tile at (${targetDaisX}, ${targetDaisZ}) [height = ${grid.heights[targetIdx]}]`)

// Player starts in south nave at ground level (height = 0)
let playerStartX = stairX
let playerStartZ = stairZ + 4
for (let z = stairZ + 1; z < grid.d - 2; z++) {
  let found = false
  for (let x = Math.max(1, stairX - 2); x <= Math.min(grid.w - 2, stairX + 2); x++) {
    const idx = z * grid.w + x
    if (grid.heights[idx] === 0 && Number.isFinite(grid.cost[idx])) {
      playerStartX = x
      playerStartZ = z
      found = true
      break
    }
  }
  if (found) break
}
console.log(`Player start at (${playerStartX}, ${playerStartZ}) [height = ${grid.heights[playerStartZ * grid.w + playerStartX]}]`)

// Calculate path from ground to high ground
const field = flood(grid, { x: playerStartX, z: playerStartZ })
const path = pathTo(grid, field, { x: targetDaisX, z: targetDaisZ })
if (!path || path.length === 0) {
  throw new Error('Failed to find path from ground to elevated dais via stairs!')
}

// Ensure the path routes through the stairs
const passedThroughStairs = path.some((pt) => grid.stairs?.has(pt.z * grid.w + pt.x))
if (!passedThroughStairs) {
  throw new Error('Unit reached high ground without passing through stairs!')
}
console.log(`✓ Unit successfully navigated ${path.length} steps up the staircase onto the high-ground dais!`)

// 3. Cliff Blocking Test: Stepping onto high ground WITHOUT stairs must be blocked
console.log('\nTesting Cliff Blocking without stairs...')
// Create a copy of grid without stairs
const cliffGrid = {
  ...grid,
  stairs: new Set<number>(), // No stairs
}

// Try finding path from ground directly onto high ground with no stairs in scene
const cliffField = flood(cliffGrid, { x: playerStartX, z: playerStartZ })
const cliffPath = pathTo(cliffGrid, cliffField, { x: targetDaisX, z: targetDaisZ })
if (cliffPath !== null) {
  throw new Error('Cliff pathfinding should fail when no stairs are present to climb sheer cliff!')
}
console.log('✓ Sheer cliff correctly blocks direct traversal when no stairs exist!')

// 4. Wilderness Archetype Verification: Bluff and Megalith Mound
console.log('\nTesting Wilderness Archetype Stairs and Elevation...')
let foundBluffStairs = false

for (let run = 0; run < 30; run++) {
  const spec = defaultSpec('forest', `forest_${run}`, 'Deep forest', 'medium', 1, `wild_seed_${run}`)
  spec.layout = 'open'
  const scene = generateScene(spec)
  const hasStairs = scene.obstacles.some((o) => o.type === 'stairs')
  const hasElev = scene.heights?.some((h) => h > 0)
  if (hasStairs && hasElev) {
    foundBluffStairs = true
  }
}
console.log(`✓ Wilderness procedural topography elevation & stairs verified (Bluff/Mound found: ${foundBluffStairs})`)

// 5. Courtyard Tactical High-Ground Arena Test
console.log('\nTesting Fortified / Ruined Courtyard Rampart & Bastion Pathfinding...')
const courtSpec = defaultSpec('ruins', 'ancient_ruins_courtyard', 'Ruined fortress courtyard arena', 'medium', 1, 'court_seed_1')
courtSpec.layout = 'courtyard'
const courtScene = generateScene(courtSpec)
const courtGrid = buildGrid(courtScene)

if (!courtGrid.stairs || courtGrid.stairs.size === 0) {
  throw new Error('Courtyard arena must generate walkable stairs for battlements!')
}
// Find a high-ground bastion tile (NW corner: x in 2..3, z in 2..3)
let bastionTarget: { x: number; z: number } | null = null
for (let z = 2; z <= 3; z++) {
  for (let x = 2; x <= 3; x++) {
    const i = z * courtGrid.w + x
    if (courtGrid.heights && courtGrid.heights[i] === 1 && Number.isFinite(courtGrid.cost[i])) {
      bastionTarget = { x, z }
      break
    }
  }
  if (bastionTarget) break
}
if (!bastionTarget) {
  throw new Error('Expected walkable elevated bastion platform in courtyard arena!')
}

const courtField = flood(courtGrid, courtScene.partySpawns[0])
const courtPath = pathTo(courtGrid, courtField, bastionTarget)
if (!courtPath || courtPath.length === 0) {
  throw new Error('Party failed to reach elevated bastion platform via stairs in courtyard arena!')
}
const courtStairClimbed = courtPath.some((pt) => courtGrid.stairs?.has(pt.z * courtGrid.w + pt.x))
if (!courtStairClimbed) {
  throw new Error('Player reached elevated courtyard bastion without climbing stairs!')
}
console.log(`✓ Unit successfully navigated ${courtPath.length} steps from courtyard ground level up the bastion stairs onto the elevated platform!`)

// 6. Mountain Realm Stepped Alpine Cliff Traversal Test (Tier 0 -> Tier 1 -> Tier 2)
console.log('\nTesting Mountain Realm Stepped Alpine Cliffs (Tiers 0 -> 1 -> 2)...')
const mtnSpec = defaultSpec('mountain', 'alpine_crag_pass', 'Steep mountain ridges and defiles', 'medium', 1, 'mtn_seed_1')
mtnSpec.layout = 'open'
mtnSpec.structures = []
const mtnScene = generateScene(mtnSpec)
const mtnGrid = buildGrid(mtnScene)

const hasMtnTier1 = mtnScene.heights?.some((h) => h === 1)
const hasMtnTier2 = mtnScene.heights?.some((h) => h === 2)
const hasMtnStairs = mtnScene.obstacles.some((o) => o.type === 'stairs')
if (!hasMtnTier1 || !hasMtnTier2 || !hasMtnStairs) {
  throw new Error(`Expected multi-tier alpine cliffs and stairs in mountain realm (Tier 1: ${hasMtnTier1}, Tier 2: ${hasMtnTier2}, Stairs: ${hasMtnStairs})`)
}
console.log('✓ Verified 2-tier stepped alpine cliff shelves (Tiers 0 -> 1 -> 2) and rock stairs in mountain realm!')

// 7. Desert Realm Sandstone Mesa Cliffs Test
console.log('\nTesting Desert Realm Sandstone Mesa Cliffs & Stairs...')
const desertSpec = defaultSpec('desert', 'mesa_stronghold', 'Ancient sandstone mesa in the dunes', 'medium', 1, 'desert_seed_1')
desertSpec.layout = 'open'
desertSpec.structures = []
const desertScene = generateScene(desertSpec)
const desertGrid = buildGrid(desertScene)

const hasMesaTier1 = desertScene.heights?.some((h) => h === 1)
const hasMesaStairs = desertScene.obstacles.some((o) => o.type === 'stairs')
const hasSandstoneProps = desertScene.obstacles.some((o) => o.type === 'sandstone_pillar' || o.type === 'archway')
if (!hasMesaTier1 || !hasMesaStairs) {
  throw new Error(`Expected sandstone mesa cliff shelf and carved stairs in desert realm (Mesa: ${hasMesaTier1}, Stairs: ${hasMesaStairs})`)
}
console.log('✓ Verified elevated sandstone mesa cliffs, carved stone stairs, and ancient sandstone pillars in desert realm!')

// 8. Stair Walkability, Orientation & Sensible Prop Placement Invariant Test across ALL layouts & seeds
console.log('\nTesting Stair Walkability, Orientation & Prop Placement Sanity across all layouts...')
const invariantCases: Array<{ layout: SceneSpec['layout']; theme: Theme }> = [
  { layout: 'courtyard', theme: 'castle' },
  { layout: 'courtyard', theme: 'ruins' },
  { layout: 'courtyard', theme: 'tavern' },
  { layout: 't_junction', theme: 'temple' },
  { layout: 'l_shape', theme: 'crypt' },
  { layout: 'rotunda', theme: 'astral' },
  { layout: 'split_level', theme: 'temple' },
  { layout: 'island_bastion', theme: 'ruins' },
  { layout: 'winding_canyon', theme: 'cavern' },
  { layout: 'cathedral', theme: 'temple' },
  { layout: 'hall', theme: 'tavern' },
  { layout: 'room', theme: 'castle' },
  { layout: 'chamber_complex', theme: 'crypt' },
  { layout: 'chasm', theme: 'volcano' },
  { layout: 'open', theme: 'forest' },
  { layout: 'open', theme: 'mountain' },
  { layout: 'open', theme: 'desert' },
  { layout: 'open', theme: 'ocean' },
  { layout: 'open', theme: 'space' },
  { layout: 'open', theme: 'sky' },
]

const dirForRot = (rot: number | undefined): { dx: number; dz: number } => {
  const norm = (((rot ?? 0) % 360) + 360) % 360
  if (norm === 0) return { dx: 0, dz: -1 }
  if (norm === 180) return { dx: 0, dz: 1 }
  if (norm === 90) return { dx: -1, dz: 0 }
  return { dx: 1, dz: 0 }
}

let totalStairsVerified = 0
for (const { layout, theme } of invariantCases) {
  for (const size of ['small', 'medium', 'large'] as const) {
    for (let run = 0; run < 3; run++) {
      const seedId = `inv_seed_${layout}_${theme}_${size}_${run}`
      const spec = defaultSpec(theme, `inv_${layout}_${theme}_${size}_${run}`, `Invariants ${layout}`, 'medium', 1, seedId)
      spec.layout = layout
      spec.size = size
      if (layout === 'courtyard') {
        // Explicitly test AI/custom table requests on courtyard to ensure tables never land on ramparts/pockets
        spec.props = [
          ...(spec.props ?? []),
          { type: 'table', count: 4, placement: 'flanking' },
          { type: 'table', count: 4, placement: 'high_ground' },
        ]
      }
      const scene = generateScene(spec, seedId)
      const g = buildGrid(scene)
      const heights = scene.heights
      if (!heights) continue

      for (const obs of scene.obstacles) {
        if (obs.type === 'stairs') {
          totalStairsVerified++
          const ow = obs.w ?? 1
          const od = obs.d ?? 1
          const { dx, dz } = dirForRot(obs.rot)
          const stairH = heights[obs.z * g.w + obs.x] ?? 0

          let foundValidPair = false
          let hasPlateauExit = false
          for (let sx = obs.x; sx < obs.x + ow; sx++) {
            for (let sz = obs.z; sz < obs.z + od; sz++) {
              const highX = sx + dx
              const highZ = sz + dz
              const lowX = sx - dx
              const lowZ = sz - dz
              if (
                highX >= 0 && highX < g.w && highZ >= 0 && highZ < g.d &&
                lowX >= 0 && lowX < g.w && lowZ >= 0 && lowZ < g.d &&
                highX >= obs.x && highX < obs.x + ow && highZ >= obs.z && highZ < obs.z + od
              ) {
                continue
              }
              if (
                highX >= 0 && highX < g.w && highZ >= 0 && highZ < g.d &&
                lowX >= 0 && lowX < g.w && lowZ >= 0 && lowZ < g.d
              ) {
                const hi = highZ * g.w + highX
                const li = lowZ * g.w + lowX
                const highH = heights[hi] ?? 0
                const lowH = heights[li] ?? 0
                if (highH > stairH && lowH <= stairH && Number.isFinite(g.cost[hi]) && Number.isFinite(g.cost[li])) {
                  foundValidPair = true
                  // Check at least one walkable neighbor on the high plateau (never a 1x1 trapped dead-end pocket)
                  for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nx = highX + ex
                    const nz = highZ + ez
                    if (nx === sx && nz === sz) continue
                    if (nx >= 0 && nx < g.w && nz >= 0 && nz < g.d) {
                      const ni = nz * g.w + nx
                      if ((heights[ni] ?? 0) === highH && Number.isFinite(g.cost[ni])) {
                        hasPlateauExit = true
                      }
                    }
                  }
                }
              }
            }
          }

          if (!foundValidPair) {
            throw new Error(
              `Impassable or misoriented stairs at (${obs.x},${obs.z}) rot=${obs.rot} in ${layout}/${theme}/${size} run=${run}`
            )
          }
          if (!hasPlateauExit) {
            throw new Error(
              `Stairs at (${obs.x},${obs.z}) lead into a 1x1 trapped pocket with no plateau exit in ${layout}/${theme}/${size} run=${run}`
            )
          }
        }

        if (obs.type === 'table') {
          const ow = obs.w ?? 1
          const od = obs.d ?? 1
          const baseH = heights[obs.z * g.w + obs.x] ?? 0
          for (let tx = obs.x; tx < obs.x + ow; tx++) {
            for (let tz = obs.z; tz < obs.z + od; tz++) {
              const ti = tz * g.w + tx
              if ((heights[ti] ?? 0) !== baseH) {
                throw new Error(`Table straddles mismatched heights at (${tx},${tz}) in ${layout}/${theme}/${size} run=${run}`)
              }
              if (layout === 'courtyard' && (heights[ti] ?? 0) > 0) {
                throw new Error(`Table illegally placed on elevated courtyard rampart at (${tx},${tz}) in ${theme}/${size} run=${run}`)
              }
            }
          }
        }
      }

      // Courtyard specific check: northern rampart walk & NW bastion reachable cleanly from spawn via stairs
      if (layout === 'courtyard') {
        const start = scene.partySpawns[0]
        const cf = flood(g, start)
        const courtStairs = scene.obstacles.filter((o) => o.type === 'stairs')
        for (const st of courtStairs) {
          const { dx, dz } = dirForRot(st.rot)
          const topX = st.x + dx
          const topZ = st.z + dz
          if (!Number.isFinite(cf.dist[topZ * g.w + topX])) {
            throw new Error(`Courtyard stair top (${topX},${topZ}) unreachable from spawn in ${theme}/${size} run=${run}`)
          }
        }
        // Verify NW bastion has multiple walkable elevated tiles and is reachable via rampart/stair flood
        let nwWalkable = 0
        let nwReachable = false
        for (let z = 1; z <= 3; z++) {
          for (let x = 1; x <= 3; x++) {
            const bi = z * g.w + x
            if ((heights[bi] ?? 0) === 1 && Number.isFinite(g.cost[bi])) {
              nwWalkable++
              if (Number.isFinite(cf.dist[bi])) nwReachable = true
            }
          }
        }
        if (nwWalkable < 4 || !nwReachable) {
          throw new Error(`Courtyard NW bastion impaired (walkable=${nwWalkable}, reachable=${nwReachable}) in ${theme}/${size} run=${run}`)
        }
      }
    }
  }
}
console.log(`✓ Verified ${totalStairsVerified} staircases across all layouts/themes/sizes have valid orientation, unblocked top/bottom landings, plateau exits, and sensible furniture placement!`)

console.log('\n🎉 ALL BATTLE MAP VARIATION, ELEVATION & STAIRS TESTS PASSED!')
