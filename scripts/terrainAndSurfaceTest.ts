import assert from 'node:assert/strict'
import * as THREE from 'three'
import type { SceneBlueprint, Theme } from '../shared/types'
import { buildBlueprint, defaultSpec } from '../shared/sceneBuilder'
import type { MaterialLibrary } from '../src/engine/MaterialLibrary'
import { TerrainBuilder } from '../src/engine/TerrainBuilder'
import { SurfaceBuilder } from '../src/engine/SurfaceBuilder'

console.log('Running Phase 2 Terrain & Surface Geometry Tests...')

function createMockMaterialLibrary(): MaterialLibrary {
  const matCache = new Map<string, THREE.MeshStandardMaterial>()
  const make = (key: string, colorHex: string, vertexColors = false) => {
    let mat = matCache.get(key)
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: colorHex, vertexColors })
      matCache.set(key, mat)
    }
    return mat
  }
  return {
    getCliffMaterial: (theme: Theme, baseHex: string) => make(`cliff_${theme}`, baseHex, true),
    getPlateauTopMaterial: (theme: Theme, baseHex: string) => make(`plateau_${theme}`, baseHex, true),
    getOverrideMaterial: (kind: string) => make(`override_${kind}`, '#777777', false),
  } as unknown as MaterialLibrary
}

function makeBlueprint(overrides: Partial<SceneBlueprint>): SceneBlueprint {
  return {
    id: 'test-terrain-1',
    name: 'Test Terrain',
    description: 'Verification fixture',
    theme: 'ruins',
    width: 6,
    depth: 6,
    floorColor: '#3a3f45',
    ambient: {
      skyColor: '#1a2030',
      groundColor: '#12151e',
      fogColor: '#161b26',
      fogDensity: 0.015,
      sunColor: '#ffe4b5',
      sunIntensity: 1.4,
      timeOfDay: 'dusk',
    },
    obstacles: [],
    interactables: [],
    lights: [],
    partySpawns: [{ x: 1, z: 4 }],
    enemies: [],
    npcs: [],
    exits: [],
    ...overrides,
  }
}

function getElevationAtFromBp(bp: SceneBlueprint) {
  return (x: number, z: number): number => {
    if (!bp.heights) return 0
    const gx = Math.floor(x)
    const gz = Math.floor(z)
    if (gx < 0 || gx >= bp.width || gz < 0 || gz >= bp.depth) return 0
    const tier = bp.heights[gz * bp.width + gx] ?? 0
    return tier * 0.45
  }
}

// 1. Playable Floor Carving (-2 Void Cutouts & -1 Sunken Basins)
{
  const terrain = new TerrainBuilder()
  const floorMat = new THREE.MeshStandardMaterial({ color: '#444' })

  // Flat map with no cutouts emits rectangular floor + classic plinth skirt
  const flatBp = makeBlueprint({ width: 6, depth: 6 })
  const flatRes = terrain.buildPlayableFloor(flatBp, floorMat)
  assert.ok(flatRes.skirtMesh, 'Flat non-floating map should include diorama plinth skirtMesh')
  const flatPos = flatRes.floorMesh.geometry.getAttribute('position') as THREE.BufferAttribute
  assert.equal(flatPos.count, 4, 'Flat floor should be single quad')

  // Sculpted 6x6 map with -2 void corners, -1 sunken chasm moat, 0 middle, +1/+2 raised bastion
  // Rows (z=0..5), cols (x=0..5)
  const heights = [
    -2, -2, 1, 1, -2, -2,
    -2,  0, 1, 2,  0, -2,
    -1, -1, 0, 0, -1, -1,
     0,  0, 0, 0,  0,  0,
     0,  0, 1, 1,  0,  0,
    -2,  0, 0, 0,  0, -2,
  ]
  const sculptedBp = makeBlueprint({
    theme: 'volcano',
    heights,
    obstacles: [{ x: 1, z: 1, w: 1, d: 1, h: 0.45, type: 'stairs' }],
    floorOverrides: [
      { x: 2, z: 3, kind: 'marble' },
      { x: 0, z: 2, kind: 'marble' }, // sunken -1 should skip floorOverride
    ],
  })

  const sculpRes = terrain.buildPlayableFloor(sculptedBp, floorMat)
  assert.equal(sculpRes.skirtMesh, undefined, 'Cutout/sunken maps must suppress flat rectangular skirtMesh')

  const posAttr = sculpRes.floorMesh.geometry.getAttribute('position') as THREE.BufferAttribute
  const uvAttr = sculpRes.floorMesh.geometry.getAttribute('uv') as THREE.BufferAttribute
  const idxAttr = sculpRes.floorMesh.geometry.getIndex()
  assert.ok(idxAttr && idxAttr.count > 0, 'Sculpted floor should have indexed triangles')

  let hasSunkenVertex = false
  let voidOverlapCount = 0
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i)
    const py = posAttr.getY(i)
    const pz = posAttr.getZ(i)
    const u = uvAttr.getX(i)
    const v = uvAttr.getY(i)
    assert.ok(u >= -1e-6 && u <= 1 + 1e-6, `UV u=${u} should stay in [0..1]`)
    assert.ok(v >= -1e-6 && v <= 1 + 1e-6, `UV v=${v} should stay in [0..1]`)
    if (Math.abs(py + 0.45) < 1e-4) hasSunkenVertex = true
    // Corner tile (0,0) center is (0.5, 0.5) which is -2 void: check no triangle covers corner cell interior
    if (px === 0 && pz === 0) voidOverlapCount++
  }
  assert.ok(hasSunkenVertex, 'Sunken -1 chasm floor vertices must drop to -0.45')
  assert.equal(voidOverlapCount, 0, 'Cutout corner (0,0) must have zero floor vertices placed at (0,0)')

  // Verify elevation walls drop deep to -3.4 on volcano cutouts & stair group builds
  const elevGroup = new THREE.Group()
  const mockMatLib = createMockMaterialLibrary()
  terrain.buildElevation(sculptedBp, mockMatLib, elevGroup, getElevationAtFromBp(sculptedBp))
  assert.ok(elevGroup.children.length >= 4, 'Elevation group should contain plateau, cliffs, trim, stair group, and valid override')

  let minCliffY = Infinity
  let maxPlateauY = -Infinity
  let foundStairGroup = false
  let overrideCount = 0

  for (const child of elevGroup.children) {
    if (child instanceof THREE.Group) {
      foundStairGroup = true
      assert.ok(child.children.length >= 12, 'Sculpted staircase should have 5 treads + 5 nosings + 2 rails')
      // Stair at (1,1) borders (2,1) tier 1 (+X / East), so auto-orientation rotates toward East (270 deg)
      const deg = Math.round(((child.rotation.y * 180) / Math.PI + 360) % 360)
      assert.equal(deg, 270, 'Staircase at (1,1) should auto-orient toward higher eastern tier at (2,1)')
      continue
    }
    if (child instanceof THREE.Mesh) {
      const pos = child.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        const wy = pos.getY(i) + child.position.y
        if (wy < minCliffY) minCliffY = wy
        if (wy > maxPlateauY) maxPlateauY = wy
      }
      if (child.position.y > 0 && Math.abs(child.position.y - 0.006) < 0.002) {
        overrideCount++
      }
    }
  }
  assert.ok(foundStairGroup, 'Sculpted stair group should be added to elevationGroup')
  assert.ok(minCliffY <= -3.35, `Expected deep chasm cliffs down to -3.4 on volcano cutouts, got minY=${minCliffY}`)
  assert.ok(maxPlateauY >= 0.9, `Expected tier +2 plateau top at >= 0.90, got maxY=${maxPlateauY}`)
  assert.equal(overrideCount, 1, 'FloorOverride should render on tier >= 0 and skip sunken -1 cell')

  // Tactical grid mask skips -2 and -1 cells
  const grid = terrain.buildTacticalGrid(sculptedBp)
  const gPos = grid.geometry.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < gPos.count; i++) {
    assert.ok(gPos.getY(i) >= 0, 'Tactical grid lines must never emit below tier 0 (-1 sunken or -2 void)')
  }

  terrain.dispose()
}

// 2. Horizon Vistas & Island Sunken Water Level Separation
{
  const terrain = new TerrainBuilder()
  const horizonGroup = new THREE.Group()

  const islandBp = makeBlueprint({
    theme: 'island',
    heights: [
      -2, -1, 0, 0, -1, -2,
      -1,  0, 1, 1,  0, -1,
       0,  0, 1, 2,  0,  0,
       0,  0, 0, 0,  0,  0,
      -1,  0, 0, 0,  0, -1,
      -2, -1, 0, 0, -1, -2,
    ],
  })
  terrain.buildHorizonVista(islandBp, horizonGroup)
  assert.ok(horizonGroup.children.length >= 2, 'Island horizon group should include sea plane and distant silhouette ring')
  const seaMesh = horizonGroup.children[0] as THREE.Mesh
  assert.ok(
    seaMesh.position.y < -0.432,
    `Island outer sea (${seaMesh.position.y}) must sit below -1 lagoon water (-0.432) so lagoon surface is never occluded`
  )
  terrain.update(4.5)
  assert.equal((seaMesh.material as THREE.ShaderMaterial).uniforms.uTime.value, 4.5)

  // Space / Sky horizon vista floating clusters animate smoothly
  const spaceHorizon = new THREE.Group()
  const skyBp = makeBlueprint({ theme: 'sky' })
  terrain.buildHorizonVista(skyBp, spaceHorizon)
  terrain.update(1.75)
  assert.ok(spaceHorizon.children.length >= 2, 'Sky horizon vista should emit cloud clusters + distant silhouettes')

  terrain.dispose()
}

// 3. Greedy-Merged GLSL Surfaces, Shoreline Coastlines, and Ocean/Space Deduplication
{
  const surfBuilder = new SurfaceBuilder()
  const surfGroup = new THREE.Group()

  // 4x4 water lake (16 connected tiles: 4 pure interior tiles + 12 coastal tiles) plus magma pool & pit
  const obs = [
    { x: 0, z: 0, w: 4, d: 4, h: 0.1, type: 'water' as const },
    { x: 5, z: 0, w: 2, d: 2, h: 0.1, type: 'lava' as const },
    { x: 5, z: 3, w: 1, d: 1, h: 0.1, type: 'pit' as const },
  ]
  const bp = makeBlueprint({
    width: 8,
    depth: 8,
    theme: 'ruins',
    obstacles: obs,
    surfaces: [
      { x: 4, z: 4, type: 'fire' },
      { x: 4, z: 5, type: 'fire' },
      { x: 0, z: 5, type: 'ice' },
      { x: 1, z: 5, type: 'poison' },
      { x: 2, z: 5, type: 'blessed' },
      { x: 3, z: 5, type: 'mud' },
    ],
  })

  surfBuilder.build(bp, getElevationAtFromBp(bp), surfGroup)

  const byKind = new Map<string, THREE.Mesh>()
  for (const child of surfGroup.children) {
    const mesh = child as THREE.Mesh
    const kind = mesh.userData.surfaceType as string
    assert.ok(!byKind.has(kind), `Each surface kind (${kind}) must merge into a single draw call Mesh`)
    byKind.set(kind, mesh)
    const mat = mesh.material as THREE.ShaderMaterial
    assert.ok(mat.isShaderMaterial, `${kind} should use animated GLSL ShaderMaterial`)
    assert.ok(mat.fragmentShader.includes('#include <fog_fragment>'), `${kind} GLSL must include fog`)
    assert.ok(mat.fragmentShader.includes('#include <tonemapping_fragment>'), `${kind} GLSL must include ACES tonemapping`)
    assert.ok(mat.fragmentShader.includes('#include <colorspace_fragment>'), `${kind} GLSL must include sRGB output transform`)
  }

  assert.equal(byKind.size, 8, 'Should build all 8 surface kinds (water, lava, abyss_void, fire, ice, poison, blessed, mud)')

  // Verify greedy merge reduced interior splits (12 coastal 1x1 quads + 1 merged 2x2 interior quad = 13 quads = 52 verts < 64 unmerged)
  const waterGeo = byKind.get('water')!.geometry
  const wPos = waterGeo.getAttribute('position') as THREE.BufferAttribute
  const wShore = waterGeo.getAttribute('aShore') as THREE.BufferAttribute
  assert.ok(wShore, 'Water geometry must carry aShore attribute')
  assert.equal(wPos.count, 52, `4x4 water should greedy-merge 4 interior tiles into 13 quads (52 verts), got ${wPos.count}`)

  let sawInteriorZero = false
  let sawShoreOne = false
  for (let i = 0; i < wPos.count; i++) {
    const px = wPos.getX(i)
    const pz = wPos.getZ(i)
    const sh = wShore.getX(i)
    if (px === 1 && pz === 1 && sh === 0) sawInteriorZero = true
    if (px === 0 && pz === 0 && sh === 1) sawShoreOne = true
  }
  assert.ok(sawInteriorZero, 'Interior corner (1,1) of 4x4 lake must have aShore === 0')
  assert.ok(sawShoreOne, 'Outer corner (0,0) of 4x4 lake must have shoreline aShore === 1')

  // Animation uniform sync
  surfBuilder.update(7.25)
  const waterMat = byKind.get('water')!.material as THREE.ShaderMaterial
  assert.equal(waterMat.uniforms.uTime.value, 7.25, 'update() must advance uTime uniform')

  // Ocean skips redundant water obstacles while preserving explicit tactical surfaces
  const oceanGroup = new THREE.Group()
  const oceanBp = makeBlueprint({
    theme: 'ocean',
    obstacles: [{ x: 0, z: 0, w: 4, d: 4, h: 0.1, type: 'water' }],
    surfaces: [{ x: 3, z: 3, type: 'fire' }],
  })
  surfBuilder.build(oceanBp, getElevationAtFromBp(oceanBp), oceanGroup)
  assert.equal(oceanGroup.children.length, 1, 'Ocean theme should skip redundant water obstacle tiles')
  assert.equal((oceanGroup.children[0] as THREE.Mesh).userData.surfaceType, 'fire')

  surfBuilder.dispose()
}

// 4. Production Blueprints from shared/sceneBuilder (Island & Ocean hull integrity)
{
  const terrain = new TerrainBuilder()
  const surfaces = new SurfaceBuilder()
  const mockMatLib = createMockMaterialLibrary()
  const floorMat = new THREE.MeshStandardMaterial({ color: '#555' })

  for (const theme of ['ocean', 'island', 'volcano', 'crypt'] as Theme[]) {
    const spec = defaultSpec(theme, `${theme} arena`, `A detailed ${theme} battle`, 'medium', 3, `seed-${theme}`)
    const bp = buildBlueprint(spec, `bp-${theme}`)
    const floorRes = terrain.buildPlayableFloor(bp, floorMat)
    assert.ok(floorRes.floorMesh.geometry.getAttribute('position').count > 0, `${theme} blueprint must emit floor vertices`)
    const elevGroup = new THREE.Group()
    terrain.buildElevation(bp, mockMatLib, elevGroup, getElevationAtFromBp(bp))
    const horGroup = new THREE.Group()
    terrain.buildHorizonVista(bp, horGroup)
    const surfGroup = new THREE.Group()
    surfaces.build(bp, getElevationAtFromBp(bp), surfGroup)
    terrain.dispose()
    surfaces.dispose()
  }
}

console.log('ALL PHASE 2 TERRAIN & SURFACE TESTS PASSED!')
