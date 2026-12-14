import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import type { Interactable, SceneBlueprint } from '../shared/types'
import { PropInstancer, resolveBiomePropSpec, computePropPlacement } from '../src/engine/PropInstancer'
import { InteractableAnimator, computeInteractableTargetMetrics } from '../src/engine/InteractableAnimator'
import {
  buildAnimatedRangeRing,
  buildAoEZoneOverlay,
  buildGroundMistOverlay,
  buildProjectedTacticalGrid,
  buildSelectionRingMesh,
  buildTacticalPathRibbon,
  renderFloatingCombatCanvas,
} from '../src/engine/TacticalOverlayBuilder'
import { PostProcessingPipeline } from '../src/engine/PostProcessingPipeline'
import { TerrainBuilder } from '../src/engine/TerrainBuilder'

console.log('Running Phase 4 Biome Props, Animated Interactables & Tactical Overlay Tests...')

const PUBLIC_DIR = path.resolve(process.cwd(), 'public')
const MANIFEST_PATH = path.join(PUBLIC_DIR, 'assets', 'manifest.json')

interface ParsedGlb {
  nodes: Array<{ name?: string; mesh?: number }>
  meshes?: Array<{ name?: string; primitives?: Array<{ attributes?: Record<string, number> }> }>
  accessors?: Array<{ min?: number[]; max?: number[] }>
  extensionsRequired?: string[]
}

function readGlbJson(relUrl: string): { parsed: ParsedGlb; byteLength: number } {
  const fullPath = path.join(PUBLIC_DIR, relUrl.replace(/^\//, ''))
  assert.ok(fs.existsSync(fullPath), `Missing prop GLB asset file: ${fullPath}`)
  const buf = fs.readFileSync(fullPath)
  assert.ok(buf.byteLength > 20, `GLB too small: ${fullPath}`)
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `Invalid GLTF magic in ${relUrl}`)
  assert.equal(buf.readUInt32LE(4), 2, `Expected GLTF v2 in ${relUrl}`)
  const jsonLen = buf.readUInt32LE(12)
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, `First GLB chunk must be JSON in ${relUrl}`)
  const jsonStr = buf.subarray(20, 20 + jsonLen).toString('utf8').replace(/\0+$/, '')
  return {
    parsed: JSON.parse(jsonStr) as ParsedGlb,
    byteLength: buf.byteLength,
  }
}

// -----------------------------------------------------------------------------
// 1. Validate manifest.json `packs.props` and all 6 Blender 5.2 Draco GLB binaries
// -----------------------------------------------------------------------------
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
assert.ok(manifest.packs?.props, 'manifest.packs.props must exist')

const expectedPacks: Record<string, string[]> = {
  biome_wilderness: [
    'prop_tree_oak',
    'prop_tree_dead',
    'prop_tree_palm',
    'prop_tree_pine',
    'prop_rock_crag',
    'prop_rock_lava',
    'prop_rock_ice',
    'prop_snow_boulder',
    'prop_hollow_log',
    'prop_bush',
    'prop_mushroom',
    'prop_stalagmite',
    'prop_saguaro_cactus',
  ],
  biome_dungeon: [
    'prop_pillar_gothic',
    'prop_pillar_temple',
    'prop_obelisk',
    'prop_sarcophagus',
    'prop_rubble',
    'prop_bone_pile',
    'prop_crystal',
    'prop_archway',
    'prop_statue',
    'prop_barricade',
  ],
  biome_tavern: [
    'prop_crate',
    'prop_barrel',
    'prop_table',
    'prop_bookshelf',
    'prop_banner',
    'prop_tent',
    'prop_wall_cap',
  ],
  biome_nautical: [
    'prop_cannon',
    'prop_ship_mast',
    'prop_anchor',
    'prop_coffin',
    'prop_haystack',
    'prop_shipwreck',
    'prop_tide_pool_rock',
    'prop_driftwood',
    'prop_coral_reef',
  ],
  biome_arcane_scifi: [
    'prop_pillar_tech',
    'prop_console',
    'prop_warp_core',
    'prop_steampunk_gear',
    'prop_steampunk_pipe',
  ],
  biome_interior: [
    'prop_timber_post',
    'prop_bar_counter',
    'prop_bed',
    'prop_wardrobe',
    'prop_study_desk',
    'prop_potion_rack',
    'prop_wine_rack',
    'prop_pew_bench',
    'prop_planning_map_table',
    'prop_altar_lectern',
    'prop_training_dummy',
    'prop_prison_bars',
    'prop_weapon_rack',
    'prop_hearth_oven',
    'prop_blacksmith_anvil',
    'prop_royal_throne',
    'prop_suit_of_armor',
    'prop_brazier_pedestal',
    'prop_gothic_candelabra',
  ],
  interactables_kit: [
    'it_chest_base',
    'it_chest_lid',
    'it_door_frame',
    'it_door_leaf',
    'it_lever_base',
    'it_lever_arm',
    'it_brazier',
    'it_campfire',
    'it_altar',
    'it_bookstand',
    'it_portal_arch',
    'it_well',
    'it_sign',
  ],
}

for (const [packKey, reqNodes] of Object.entries(expectedPacks)) {
  const url = manifest.packs.props[packKey]
  assert.equal(url, `/assets/props/${packKey}.glb`, `Unexpected manifest URL for ${packKey}`)
  const { parsed, byteLength } = readGlbJson(url)
  assert.ok(byteLength > 5_000 && byteLength < 200_000, `${packKey} size out of range: ${byteLength}`)
  assert.ok(parsed.extensionsRequired?.includes('KHR_draco_mesh_compression'), `${packKey} missing Draco extension`)

  const nodeNames = new Set((parsed.nodes || []).map((n) => n.name))
  for (const node of reqNodes) {
    assert.ok(nodeNames.has(node), `${packKey}.glb missing expected node "${node}"`)
  }

  if (packKey === 'biome_wilderness') {
    const palmNode = (parsed.nodes || []).find((n) => n.name === 'prop_tree_palm')
    assert.ok(palmNode && palmNode.mesh !== undefined, 'prop_tree_palm must reference a mesh')
    const palmMesh = parsed.meshes?.[palmNode.mesh!]
    const prims = palmMesh?.primitives ?? []
    assert.ok(prims.length >= 4, `prop_tree_palm should have multi-material primitives (>= 4), got ${prims.length}`)
    let maxPalmY = -Infinity
    for (const prim of prims) {
      const posIdx = prim.attributes?.POSITION
      if (posIdx !== undefined) {
        const acc = parsed.accessors?.[posIdx]
        if (acc?.max && acc.max[1] > maxPalmY) maxPalmY = acc.max[1]
      }
    }
    assert.ok(maxPalmY > 2.8, `prop_tree_palm natural glTF height should exceed 2.8m, got ${maxPalmY.toFixed(2)}m`)
  }
}

// -----------------------------------------------------------------------------
// 2. PropInstancer mapping, GPU batching, 2.5D height placement & wind sway
// -----------------------------------------------------------------------------
assert.equal(resolveBiomePropSpec({ type: 'tree', x: 1, z: 1 }, 'forest')?.nodeName, 'prop_tree_oak')
assert.equal(resolveBiomePropSpec({ type: 'tree', x: 1, z: 1 }, 'crypt')?.nodeName, 'prop_tree_dead')
assert.equal(resolveBiomePropSpec({ type: 'tree', x: 1, z: 1 }, 'island')?.nodeName, 'prop_tree_palm')
assert.equal(resolveBiomePropSpec({ type: 'tree', x: 1, z: 1 }, 'mountain')?.nodeName, 'prop_tree_pine')
const palmSpec = resolveBiomePropSpec({ type: 'palm_tree', x: 1, z: 1 }, 'island')
assert.equal(palmSpec?.nodeName, 'prop_tree_palm')
assert.ok((palmSpec?.baseHeight ?? 0) > 2.8, 'Palm prop baseHeight should match full tree height')
assert.equal(resolveBiomePropSpec({ type: 'alpine_pine', x: 1, z: 1 }, 'mountain')?.nodeName, 'prop_tree_pine')
assert.equal(resolveBiomePropSpec({ type: 'driftwood', x: 1, z: 1 }, 'island')?.nodeName, 'prop_driftwood')
assert.equal(resolveBiomePropSpec({ type: 'coral_reef', x: 1, z: 1 }, 'island')?.nodeName, 'prop_coral_reef')
assert.equal(resolveBiomePropSpec({ type: 'tide_pool_rock', x: 1, z: 1 }, 'island')?.nodeName, 'prop_tide_pool_rock')
assert.equal(resolveBiomePropSpec({ type: 'snow_boulder', x: 1, z: 1 }, 'glacier')?.nodeName, 'prop_snow_boulder')
assert.equal(resolveBiomePropSpec({ type: 'hollow_log', x: 1, z: 1 }, 'forest')?.nodeName, 'prop_hollow_log')
assert.equal(resolveBiomePropSpec({ type: 'shipwreck', x: 1, z: 1, w: 1, d: 1 }, 'island')?.nodeName, 'prop_shipwreck')
assert.equal(resolveBiomePropSpec({ type: 'shipwreck', x: 1, z: 1, w: 3, d: 2 }, 'island'), null)
assert.equal(resolveBiomePropSpec({ type: 'pillar', x: 2, z: 2 }, 'cyberpunk')?.nodeName, 'prop_pillar_tech')
assert.equal(resolveBiomePropSpec({ type: 'pillar', x: 2, z: 2 }, 'temple')?.nodeName, 'prop_pillar_temple')
assert.equal(resolveBiomePropSpec({ type: 'pillar', x: 2, z: 2 }, 'crypt')?.nodeName, 'prop_pillar_gothic')

// Seamless structural doorways & structure-matched interior columns
assert.equal(resolveBiomePropSpec({ type: 'archway', wallStyle: 'stone', x: 4, z: 4 }, 'village'), null)
assert.equal(resolveBiomePropSpec({ type: 'archway', x: 4, z: 4 }, 'crypt')?.nodeName, 'prop_archway')
assert.equal(resolveBiomePropSpec({ type: 'pillar', wallStyle: 'timber', x: 4, z: 4 }, 'village')?.nodeName, 'prop_timber_post')
assert.equal(resolveBiomePropSpec({ type: 'pillar', wallStyle: 'stone', x: 4, z: 4 }, 'city'), null)
assert.equal(resolveBiomePropSpec({ type: 'pillar', x: 4, z: 4 }, 'tavern')?.nodeName, 'prop_timber_post')
assert.equal(resolveBiomePropSpec({ type: 'timber_post', x: 4, z: 4 }, 'forest')?.nodeName, 'prop_timber_post')

// Dedicated biome_interior mappings & multi-tile fitFootprint placement
const interiorTypes = [
  ['bar_counter', 'prop_bar_counter'],
  ['bed', 'prop_bed'],
  ['wardrobe', 'prop_wardrobe'],
  ['study_desk', 'prop_study_desk'],
  ['potion_rack', 'prop_potion_rack'],
  ['wine_rack', 'prop_wine_rack'],
  ['pew_bench', 'prop_pew_bench'],
  ['planning_map_table', 'prop_planning_map_table'],
  ['altar_lectern', 'prop_altar_lectern'],
  ['training_dummy', 'prop_training_dummy'],
  ['prison_bars', 'prop_prison_bars'],
  ['weapon_rack', 'prop_weapon_rack'],
  ['hearth_oven', 'prop_hearth_oven'],
  ['blacksmith_anvil', 'prop_blacksmith_anvil'],
  ['royal_throne', 'prop_royal_throne'],
  ['suit_of_armor', 'prop_suit_of_armor'],
  ['brazier_pedestal', 'prop_brazier_pedestal'],
  ['gothic_candelabra', 'prop_gothic_candelabra'],
] as const
assert.equal(resolveBiomePropSpec({ type: 'table', x: 3, z: 3 }, 'tavern'), null, 'table uses procedural multi-tile table+chairs builder')
for (const [obsType, expectedNode] of interiorTypes) {
  const spec = resolveBiomePropSpec({ type: obsType, x: 3, z: 3 }, 'tavern')
  assert.ok(spec, `Expected BiomePropSpec for interior prop "${obsType}"`)
  assert.equal(spec.nodeName, expectedNode, `Unexpected nodeName for "${obsType}"`)
}
assert.equal(resolveBiomePropSpec({ type: 'rock', x: 3, z: 3 }, 'volcano')?.nodeName, 'prop_rock_lava')
assert.equal(resolveBiomePropSpec({ type: 'rock', x: 3, z: 3 }, 'glacier')?.nodeName, 'prop_rock_ice')
assert.equal(resolveBiomePropSpec({ type: 'wall', x: 0, z: 0 }, 'crypt'), null)
assert.equal(resolveBiomePropSpec({ type: 'tree', x: 0, z: 0, w: 3, d: 3 }, 'forest'), null)

const sampleBp: SceneBlueprint = {
  id: 'phase4_test_map',
  name: 'Test Glade',
  description: 'Phase 4 prop & tactical overlay test arena',
  theme: 'forest',
  width: 10,
  depth: 10,
  floorColor: '#3c4c34',
  ambient: {
    skyColor: '#223344',
    groundColor: '#1b2818',
    fogColor: '#1a2520',
    fogDensity: 0.02,
    sunColor: '#ffffff',
    sunIntensity: 1.0,
    timeOfDay: 'day',
  },
  heights: (() => {
    const arr = new Array(100).fill(0)
    arr[2 * 10 + 3] = 2 // tier 2 => y = 0.90
    arr[4 * 10 + 4] = -2 // chasm void
    return arr
  })(),
  obstacles: [
    { type: 'tree', x: 1, z: 1, w: 1, d: 1 },
    { type: 'tree', x: 3, z: 2, w: 1, d: 1 },
    { type: 'tree', x: 6, z: 6, w: 1, d: 1 },
    { type: 'rock', x: 2, z: 5, w: 1, d: 1 },
    { type: 'rock', x: 7, z: 3, w: 1, d: 1 },
    { type: 'wall', x: 0, z: 0, w: 1, d: 1 },
  ],
  interactables: [],
  lights: [],
  partySpawns: [],
  enemies: [],
  npcs: [],
  exits: [],
}

const elevatedPlacement = computePropPlacement(sampleBp.obstacles[1], sampleBp, resolveBiomePropSpec(sampleBp.obstacles[1], 'forest')!)
assert.ok(Math.abs(elevatedPlacement.cy - 0.9) < 1e-6, `Expected tier 2 height 0.9, got ${elevatedPlacement.cy}`)

const instancer = new PropInstancer()
const obstacleGroup = new THREE.Group()
const { handledObstacles, summaries } = instancer.buildProps(sampleBp, obstacleGroup, null)

assert.equal(handledObstacles.size, 5, 'Should instance 3 trees + 2 rocks, leaving wall untouched')
assert.equal(summaries.length, 2, 'Should batch into 2 prop batches (oak + rock)')

const instancedMeshes = obstacleGroup.children.filter((c): c is THREE.InstancedMesh => (c as THREE.InstancedMesh).isInstancedMesh)
assert.equal(instancedMeshes.length, 3, 'Fallback oak has 2 primitives (trunk+crown) + rock 1 primitive = 3 InstancedMeshes')
const treeBatch = instancedMeshes.find((m) => m.name.includes('prop_tree_oak'))
assert.ok(treeBatch && treeBatch.count === 3, 'Tree batch must render all 3 trees in a single InstancedMesh')
assert.ok(treeBatch.instanceColor, 'InstancedMesh should carry per-instance color variation buffer')

const matTmp = new THREE.Matrix4()
const posTmp = new THREE.Vector3()
treeBatch.getMatrixAt(1, matTmp)
posTmp.setFromMatrixPosition(matTmp)
assert.ok(Math.abs(posTmp.y - 0.9) < 0.01, `Elevated tree instance y should be 0.9, got ${posTmp.y}`)

instancer.update(2.25)
instancer.clearCurrentMeshes(obstacleGroup)
assert.equal(obstacleGroup.children.length, 0)
instancer.dispose()

// -----------------------------------------------------------------------------
// 3. InteractableAnimator diffing, hidden filtering & smooth tween transitions
// -----------------------------------------------------------------------------
const chestClosed = computeInteractableTargetMetrics('chest', 'closed')
const chestOpen = computeInteractableTargetMetrics('chest', 'open')
assert.equal(chestClosed.chestLidAngle, 0)
assert.ok(chestOpen.chestLidAngle < -1.4, 'Opened chest lid should swing backward around rear hinge')

const animator = new InteractableAnimator()
const interactableGroup = new THREE.Group()
const initialItems: Interactable[] = [
  { id: 'c1', type: 'chest', x: 2, z: 2, name: 'Oak Chest', description: '', state: 'closed' },
  { id: 'd1', type: 'door', x: 4, z: 1, name: 'Iron Door', description: '', state: 'closed' },
  { id: 'f1', type: 'campfire', x: 5, z: 5, name: 'Campfire', description: '', state: 'lit' },
  { id: 'hidden1', type: 'chest', x: 8, z: 8, name: 'Secret', description: '', state: 'closed', hidden: true },
]

animator.sync(initialItems, interactableGroup, () => 0, null)
assert.equal(animator.getEntryCount(), 3, 'Hidden interactable must not be mounted')
assert.equal(interactableGroup.children.length, 3)

// Toggle states cleanly without recreating groups
const toggledItems: Interactable[] = [
  { id: 'c1', type: 'chest', x: 2, z: 2, name: 'Oak Chest', description: '', state: 'open' },
  { id: 'd1', type: 'door', x: 4, z: 1, name: 'Iron Door', description: '', state: 'open' },
  { id: 'f1', type: 'campfire', x: 5, z: 5, name: 'Campfire', description: '', state: 'unlit' },
]
animator.sync(toggledItems, interactableGroup, () => 0, null)
assert.equal(animator.getEntryCount(), 3)

// Initial angle shouldn't teleport to end state on frame 0, then smoothly converges over ticks
const beforeTick = animator.getEntrySnapshot('c1')!
assert.equal(beforeTick.currentLidAngle, 0)
for (let step = 0; step < 30; step++) {
  animator.update(0.05, step * 0.05)
}
const afterTicks = animator.getEntrySnapshot('c1')!
assert.ok(afterTicks.currentLidAngle < -1.5, `Chest lid should smoothly lerp toward open (-1.58), got ${afterTicks.currentLidAngle}`)
assert.ok(animator.getEntrySnapshot('d1')!.currentDoorAngle < -1.3, 'Door should swing toward open angle')
assert.ok(animator.getEntrySnapshot('f1')!.currentFlame < 0.05, 'Unlit campfire flame intensity should extinguish')

animator.clear(interactableGroup)
assert.equal(interactableGroup.children.length, 0)
animator.dispose()

// -----------------------------------------------------------------------------
// 4. Diegetic Tactical Overlays & Projected Grid
// -----------------------------------------------------------------------------
const grid = buildProjectedTacticalGrid(sampleBp)
assert.equal(grid.mesh.name, 'ProjectedTacticalGrid')
assert.equal(grid.uniforms.uGridOpacity.value, 1.0)
const posCount = grid.mesh.geometry.attributes.position.count
// 100 tiles minus 1 chasm tile (-2 at (4,4)) = 99 visible tiles * 6 vertices = 594
assert.equal(posCount, 99 * 6, `Expected 99 non-void tiles * 6 verts = 594, got ${posCount}`)
grid.mesh.geometry.dispose()
;(grid.mesh.material as THREE.Material).dispose()

const terrain = new TerrainBuilder()
const gridObj = terrain.buildTacticalGrid(sampleBp)
assert.ok((gridObj as THREE.Mesh).isMesh, 'TerrainBuilder.buildTacticalGrid should now emit projected ShaderMaterial mesh')
const gridMat = (gridObj as THREE.Mesh).material as THREE.ShaderMaterial
assert.equal(gridMat.uniforms.uGridOpacity.value, 1.0)
terrain.setGridVisible(false)
assert.equal(gridMat.uniforms.uGridOpacity.value, 0.0, 'Hiding grid must set uGridOpacity to 0')
const rebuiltGrid = terrain.buildTacticalGrid(sampleBp)
assert.equal((rebuiltGrid.material as THREE.ShaderMaterial).uniforms.uGridOpacity.value, 0.0, 'Grid hidden preference must persist across scene rebuilds')
terrain.setGridVisible(true)
assert.equal((rebuiltGrid.material as THREE.ShaderMaterial).uniforms.uGridOpacity.value, 1.0)
gridObj.geometry.dispose()
gridMat.dispose()
rebuiltGrid.geometry.dispose()
;(rebuiltGrid.material as THREE.Material).dispose()
terrain.setHoveredTile(3, 5)
terrain.update(1.5)
terrain.dispose()

const mist = buildGroundMistOverlay(sampleBp)
assert.equal(mist.mesh.name, 'SeamlessGroundMist')
assert.ok(mist.mesh.material instanceof THREE.ShaderMaterial, 'Ground mist must use procedural ShaderMaterial (no tiled canvas)')
assert.ok(mist.uniforms.uOpacity.value > 0 && mist.uniforms.uOpacity.value < 0.5)
assert.ok((mist.mesh.material as THREE.ShaderMaterial).fragmentShader.includes('vWorldPos.xz'), 'Ground mist must sample seamless world-space coordinates')
mist.mesh.geometry.dispose()
;(mist.mesh.material as THREE.Material).dispose()

const moveRing = buildAnimatedRangeRing(4, 'move')
assert.equal(moveRing.uniforms.uMode.value, 0)
assert.equal((moveRing.mesh.material as THREE.ShaderMaterial).blending, THREE.NormalBlending)
moveRing.mesh.geometry.dispose()
;(moveRing.mesh.material as THREE.Material).dispose()

const selHaloA = buildSelectionRingMesh()
const selHaloB = buildSelectionRingMesh()
assert.equal(selHaloA.name, 'halo')
assert.equal(selHaloA.visible, false)
assert.equal(selHaloA.geometry, selHaloB.geometry, 'Selection ring geometry should be cached & shared')
const haloBox = new THREE.Box3().setFromObject(selHaloA)
const haloSize = new THREE.Vector3()
haloBox.getSize(haloSize)
assert.ok(haloSize.x <= 1.3 && haloSize.z <= 1.3, `Expected compact plinth selection ring, got ${haloSize.x}x${haloSize.z}`)
assert.equal(PostProcessingPipeline.shouldExcludeFromPostGbuffer(selHaloA), true)
;(selHaloA.material as THREE.Material).dispose()
;(selHaloB.material as THREE.Material).dispose()

const aoeZone = buildAoEZoneOverlay(2.5, '#f97316')
assert.equal(aoeZone.group.name, 'AoEZoneOverlay')

const ribbon = buildTacticalPathRibbon(
  [
    { x: 1, z: 1 },
    { x: 2, z: 2 },
    { x: 3, z: 2 },
  ],
  (x, z) => (x === 3 && z === 2 ? 0.9 : 0)
)
assert.ok(ribbon && ribbon.points.length === 3)
assert.ok(Math.abs(ribbon.points[2].y - 0.99) < 0.001, 'Path spline must conform to tile elevation')

// Verify PropInstancer batches interior kit primitives while delegating wallStyle piers & doorways to WorldRenderer
const barSpec = resolveBiomePropSpec({ type: 'bar_counter', x: 3, z: 3, w: 2, d: 1 }, 'tavern')!
const wideBarPlacement = computePropPlacement({ type: 'bar_counter', x: 3, z: 3, w: 2, d: 1, rot: 0 }, sampleBp, barSpec)
const tallAutoBarPlacement = computePropPlacement({ type: 'bar_counter', x: 3, z: 3, w: 1, d: 2 }, sampleBp, barSpec)
assert.ok(wideBarPlacement.scaleX > wideBarPlacement.scaleZ * 1.4, '2x1 bar_counter should stretch along X')
assert.ok(Math.abs(Math.abs(tallAutoBarPlacement.yaw) - Math.PI / 2) < 0.01, '1x2 fitFootprint prop without rot should auto-rotate ~90deg to fit Z span')

const interiorInstancer = new PropInstancer()
const interiorGroup = new THREE.Group()
const interiorTestBp: SceneBlueprint = {
  ...sampleBp,
  obstacles: [
    { type: 'timber_post', x: 2, z: 2, h: 1.55 },
    { type: 'bar_counter', x: 3, z: 2, w: 2, d: 1 },
    { type: 'bed', x: 6, z: 2, w: 2, d: 1 },
    { type: 'wardrobe', x: 8, z: 2 },
    { type: 'prison_bars', x: 5, z: 4, w: 2, d: 1 },
    { type: 'archway', x: 4, z: 6, wallStyle: 'stone', h: 1.55 },
    { type: 'pillar', x: 7, z: 6, wallStyle: 'stone', h: 1.55 },
  ],
}
const interiorResult = interiorInstancer.buildProps(interiorTestBp, interiorGroup, null)
assert.equal(interiorResult.handledObstacles.size, 5, 'Should instance all 5 biome_interior props while leaving wallStyle archway & pier for WorldRenderer')
interiorInstancer.clearCurrentMeshes(interiorGroup)
interiorInstancer.dispose()

// Headless Node safety for Canvas2D helper
assert.equal(renderFloatingCombatCanvas('CRIT! 24', '#fbbf24'), null)

console.log('PASSED all Phase 4 Biome Props, Interactable Animator & Tactical Overlay checks!')

