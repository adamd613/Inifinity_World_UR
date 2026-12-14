/**
 * Test verifying that World Map only contains areas explored on the active adventure,
 * and does not pre-populate unvisited presets.
 */

import { createStarterGameState, enterScene, isCampScene } from '../shared/state.js'
import { defaultSpec, generateScene, buildCampBlueprint } from '../shared/sceneBuilder.js'
import type { GameState, SceneBlueprint, Theme } from '../shared/types.js'

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${msg}`)
    process.exit(1)
  }
  console.log(`✅ ${msg}`)
}

console.log('🧪 Starting World Map Explored-Only Areas Test...\n')

// Replicate the exact waypoint extraction function from WorldMapModal
interface Waypoint {
  id: string
  theme: Theme
  name: string
  tagline: string
  description: string
  type: 'hub' | 'wilds' | 'dungeon' | 'sacred' | 'astral'
}

function extractWaypointsForWorldMap(gameState: GameState): Waypoint[] {
  const currentScene = gameState.scene
  const visitedNames = gameState.visited || []

  const getWaypointType = (theme?: Theme): Waypoint['type'] => {
    if (theme === 'tavern' || theme === 'village') return 'hub'
    if (theme === 'crypt' || theme === 'temple' || theme === 'ruins' || theme === 'volcano') return 'dungeon'
    if (theme === 'astral') return 'astral'
    return 'wilds'
  }

  const allWaypoints: Waypoint[] = []
  const seenNames = new Set<string>()

  const findRetainedByName = (normName: string): SceneBlueprint | undefined => {
    if (!gameState.scenes) return undefined
    const direct = gameState.scenes[normName]
    if (direct && !isCampScene(direct, direct.name, gameState)) return direct
    return Object.values(gameState.scenes).find(
      (s) => s && !isCampScene(s, s.name, gameState) && s.name.toLowerCase().trim() === normName
    )
  }

  const pushScene = (sc: SceneBlueprint | undefined, fallbackName: string) => {
    const norm = fallbackName.toLowerCase().trim()
    const isCurrentNonCamp = Boolean(
      currentScene &&
      !isCampScene(currentScene, currentScene.name, gameState) &&
      currentScene.name.toLowerCase().trim() === norm
    )
    const activeSc = isCurrentNonCamp ? currentScene! : sc
    const resolvedTheme = activeSc?.theme
    allWaypoints.push({
      id: activeSc?.id || `visited_${norm}`,
      theme: resolvedTheme || 'ruins',
      name: activeSc?.name || fallbackName,
      tagline: isCurrentNonCamp
        ? resolvedTheme === 'tavern' || resolvedTheme === 'village'
          ? 'Current Settlement Hub'
          : 'Current Active Realm'
        : resolvedTheme === 'tavern' || resolvedTheme === 'village'
        ? 'Retained Settlement Hub'
        : activeSc
        ? 'Explored Realm'
        : 'Explored Frontier Realm',
      description:
        activeSc?.description ||
        (activeSc
          ? 'A previously visited realm preserved in your world atlas.'
          : 'A charted realm explored during your adventure.'),
      type: getWaypointType(resolvedTheme),
    })
  }

  // 1. Primary: visitedNames in first-visited chronological order (excluding Camp)
  for (const vName of visitedNames) {
    if (!vName) continue
    const lower = vName.toLowerCase().trim()
    if (seenNames.has(lower) || isCampScene(undefined, vName, gameState)) continue
    const retainedScene = findRetainedByName(lower)
    if (retainedScene && isCampScene(retainedScene, retainedScene.name, gameState)) continue
    seenNames.add(lower)
    pushScene(retainedScene, vName)
  }

  // 2. Fallback: retained non-camp scenes in gameState.scenes
  if (gameState.scenes) {
    for (const sc of Object.values(gameState.scenes)) {
      if (!sc || !sc.name || isCampScene(sc, sc.name, gameState)) continue
      const lower = sc.name.toLowerCase().trim()
      if (seenNames.has(lower)) continue
      seenNames.add(lower)
      pushScene(sc, sc.name)
    }
  }

  // 3. Fallback: current non-camp scene if not yet listed
  if (currentScene && currentScene.name && !isCampScene(currentScene, currentScene.name, gameState)) {
    const lower = currentScene.name.toLowerCase().trim()
    if (!seenNames.has(lower)) {
      seenNames.add(lower)
      pushScene(currentScene, currentScene.name)
    }
  }

  return allWaypoints
}

// 1. Fresh Adventure
console.log('--- Step 1: Fresh Game State ---')
const state = createStarterGameState({
  premisePreset: {
    id: 'starter_tavern',
    title: 'The Hearth & Tankard',
    theme: 'tavern',
    text: 'A cozy tavern with a roaring hearth.',
  },
})

const waypointsFresh = extractWaypointsForWorldMap(state)
console.log(`Waypoints count in fresh game: ${waypointsFresh.length}`)
assert(waypointsFresh.length === 1, 'Only 1 waypoint exists on a fresh adventure')
assert(waypointsFresh[0].name === state.scene!.name, 'Single waypoint is the active starting location')
assert(!waypointsFresh.some((w) => w.name === 'Sunken Catacombs'), 'Unvisited preset "Sunken Catacombs" is NOT on the map')
assert(!waypointsFresh.some((w) => w.name === 'Basalt Magma Caldera'), 'Unvisited preset "Basalt Magma Caldera" is NOT on the map')
assert(!waypointsFresh.some((w) => w.name === 'Astral Convergence'), 'Unvisited preset "Astral Convergence" is NOT on the map')

// 2. Journeying to a second area (Volcano)
console.log('\n--- Step 2: Journeying to a Second Area ---')
const volcanoScene = generateScene(defaultSpec('volcano', 'Obsidian Magma Chasm', 'Rivers of bubbling magma.', 'medium', 1))
enterScene(state, volcanoScene)

const waypointsAfterOneTravel = extractWaypointsForWorldMap(state)
console.log(`Waypoints count after journeying to volcano: ${waypointsAfterOneTravel.length}`)
assert(waypointsAfterOneTravel.length === 2, 'Exactly 2 waypoints exist after journeying to a second area')
assert(waypointsAfterOneTravel.some((w) => w.name === 'Obsidian Magma Chasm'), 'Obsidian Magma Chasm is now listed')
assert(waypointsAfterOneTravel.some((w) => w.name === 'The Hearth & Tankard'), 'Previous tavern is retained on the map')

// 3. Journeying to a third area (Glacier)
console.log('\n--- Step 3: Journeying to a Third Area ---')
const glacierScene = generateScene(defaultSpec('glacier', 'Frozen Glacial Scriptorium', 'Ancient frozen icy library.', 'medium', 1))
enterScene(state, glacierScene)

const waypointsAfterTwoTravels = extractWaypointsForWorldMap(state)
console.log(`Waypoints count after journeying to glacier: ${waypointsAfterTwoTravels.length}`)
assert(waypointsAfterTwoTravels.length === 3, 'Exactly 3 waypoints exist after journeying to a third area')
assert(waypointsAfterTwoTravels.some((w) => w.name === 'Frozen Glacial Scriptorium'), 'Frozen Glacial Scriptorium is listed')

// 4. Filtering Checks
console.log('\n--- Step 4: Category Filtering ---')
const hubs = waypointsAfterTwoTravels.filter((w) => w.type === 'hub')
const dungeons = waypointsAfterTwoTravels.filter((w) => w.type === 'dungeon' || w.type === 'sacred')
const wilds = waypointsAfterTwoTravels.filter((w) => w.type === 'wilds' || w.type === 'astral')

console.log(`Hubs: ${hubs.map((w) => w.name).join(', ')}`)
console.log(`Dungeons: ${dungeons.map((w) => w.name).join(', ')}`)
console.log(`Wilds: ${wilds.map((w) => w.name).join(', ')}`)

assert(hubs.length === 1 && hubs[0].name === 'The Hearth & Tankard', 'Hub filter correctly identifies tavern')
assert(dungeons.length === 1 && dungeons[0].name === 'Obsidian Magma Chasm', 'Dungeon filter correctly identifies volcano chasm')
assert(wilds.length === 1 && wilds[0].name === 'Frozen Glacial Scriptorium', 'Wilds filter correctly identifies glacier realm')

// 5. Camp exclusion check
console.log('\n--- Step 5: Camp Sanctuary Excluded from World Map Saved Locations ---')
const campScene = buildCampBlueprint('glacier')
enterScene(state, campScene)
const waypointsWhileAtCamp = extractWaypointsForWorldMap(state)
assert(waypointsWhileAtCamp.length === 3, 'Visiting Camp does not add a 4th waypoint to World Map')
assert(!waypointsWhileAtCamp.some((w) => w.name === campScene.name || w.id === 'camp_sanctuary'), 'Camp sanctuary is excluded from World Map saved locations')
assert(!state.visited.includes(campScene.name), 'Camp name is not stored in state.visited')
assert(!state.scenes?.['camp_sanctuary'], 'Camp blueprint is not stored in state.scenes')

// 6. Returning to earlier areas preserves first-visited order
console.log('\n--- Step 6: Consistent First-Visited Ordering Across Returns ---')
enterScene(state, volcanoScene)
let orderedNames = extractWaypointsForWorldMap(state).map((w) => w.name)
assert(
  JSON.stringify(orderedNames) === JSON.stringify(['The Hearth & Tankard', 'Obsidian Magma Chasm', 'Frozen Glacial Scriptorium']),
  `Returning to second region preserves first-visited order (${orderedNames.join(' -> ')})`
)

enterScene(state, glacierScene)
orderedNames = extractWaypointsForWorldMap(state).map((w) => w.name)
assert(
  JSON.stringify(orderedNames) === JSON.stringify(['The Hearth & Tankard', 'Obsidian Magma Chasm', 'Frozen Glacial Scriptorium']),
  `Returning to third region preserves first-visited order (${orderedNames.join(' -> ')})`
)

console.log('\n🎉 ALL WORLD MAP EXPLORED-ONLY TESTS PASSED!')

