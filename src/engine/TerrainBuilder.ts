import * as THREE from 'three'
import type { Obstacle, SceneBlueprint, Theme } from '../../shared/types'
import type { MaterialLibrary } from './MaterialLibrary'
import { buildProjectedTacticalGrid, type TacticalGridHandle } from './TacticalOverlayBuilder'

export interface TerrainThemePalette {
  topHex: string
  cliffHex: string
  trimHex: string
  trimRoughness: number
  trimMetalness: number
  cragHex: string
  roughRelief: number
}

export interface TerrainBuildResult {
  floorMesh: THREE.Mesh
  skirtMesh?: THREE.Mesh
}

interface TileRect {
  x: number
  z: number
  w: number
  d: number
}

function getTerrainThemePalette(theme: Theme): TerrainThemePalette {
  switch (theme) {
    case 'celestial':
      return { topHex: '#fef3c7', cliffHex: '#cbd5e1', trimHex: '#fbbf24', trimRoughness: 0.35, trimMetalness: 0.7, cragHex: '#94a3b8', roughRelief: 0.015 }
    case 'temple':
      return { topHex: '#d4c39b', cliffHex: '#7d725b', trimHex: '#b58925', trimRoughness: 0.4, trimMetalness: 0.6, cragHex: '#463f33', roughRelief: 0.02 }
    case 'crypt':
      return { topHex: '#3b3f4b', cliffHex: '#252932', trimHex: '#333947', trimRoughness: 0.62, trimMetalness: 0.25, cragHex: '#181b22', roughRelief: 0.025 }
    case 'ruins':
      return { topHex: '#565a54', cliffHex: '#3a3e38', trimHex: '#4c5247', trimRoughness: 0.72, trimMetalness: 0.15, cragHex: '#2a2e28', roughRelief: 0.04 }
    case 'volcano':
    case 'abyssal':
      return { topHex: '#2c1915', cliffHex: '#1d1210', trimHex: '#9a2912', trimRoughness: 0.55, trimMetalness: 0.25, cragHex: '#160d0b', roughRelief: 0.05 }
    case 'forest':
      return { topHex: '#3c4c34', cliffHex: '#322b23', trimHex: '#516942', trimRoughness: 0.78, trimMetalness: 0.08, cragHex: '#23281d', roughRelief: 0.045 }
    case 'swamp':
      return { topHex: '#2e3a28', cliffHex: '#21271c', trimHex: '#415438', trimRoughness: 0.8, trimMetalness: 0.08, cragHex: '#1b2016', roughRelief: 0.045 }
    case 'ocean':
      return { topHex: '#6d4729', cliffHex: '#331d0f', trimHex: '#b47218', trimRoughness: 0.42, trimMetalness: 0.68, cragHex: '#1d2939', roughRelief: 0.005 }
    case 'island':
      return { topHex: '#d4b483', cliffHex: '#6e5c45', trimHex: '#8d7552', trimRoughness: 0.75, trimMetalness: 0.1, cragHex: '#3b4a3c', roughRelief: 0.04 }
    case 'city':
      return { topHex: '#5c6674', cliffHex: '#39414e', trimHex: '#94a3b8', trimRoughness: 0.5, trimMetalness: 0.35, cragHex: '#1e2430', roughRelief: 0.01 }
    case 'cyberpunk':
      return { topHex: '#1e293b', cliffHex: '#0f172a', trimHex: '#ec4899', trimRoughness: 0.32, trimMetalness: 0.78, cragHex: '#111827', roughRelief: 0.005 }
    case 'steampunk':
      return { topHex: '#473424', cliffHex: '#2b211a', trimHex: '#d97706', trimRoughness: 0.35, trimMetalness: 0.8, cragHex: '#261e19', roughRelief: 0.01 }
    case 'space':
      return { topHex: '#1e293b', cliffHex: '#0c1322', trimHex: '#38bdf8', trimRoughness: 0.32, trimMetalness: 0.82, cragHex: '#1e2438', roughRelief: 0.004 }
    case 'sky':
      return { topHex: '#b4651e', cliffHex: '#451a03', trimHex: '#eab308', trimRoughness: 0.35, trimMetalness: 0.72, cragHex: '#6e7e98', roughRelief: 0.006 }
    case 'astral':
      return { topHex: '#2e264a', cliffHex: '#1a1530', trimHex: '#8b5cf6', trimRoughness: 0.38, trimMetalness: 0.65, cragHex: '#251e42', roughRelief: 0.04 }
    case 'sanguine':
      return { topHex: '#2b1019', cliffHex: '#190910', trimHex: '#be123c', trimRoughness: 0.45, trimMetalness: 0.45, cragHex: '#1b0b12', roughRelief: 0.025 }
    case 'castle':
      return { topHex: '#4b5161', cliffHex: '#313643', trimHex: '#d97706', trimRoughness: 0.48, trimMetalness: 0.48, cragHex: '#252a36', roughRelief: 0.02 }
    case 'sewer':
      return { topHex: '#252d23', cliffHex: '#181e17', trimHex: '#2e4a2b', trimRoughness: 0.78, trimMetalness: 0.15, cragHex: '#131814', roughRelief: 0.03 }
    case 'glacier':
      return { topHex: '#9cc4de', cliffHex: '#4c7794', trimHex: '#e0f2fe', trimRoughness: 0.28, trimMetalness: 0.25, cragHex: '#6f9dbd', roughRelief: 0.045 }
    case 'mountain':
      return { topHex: '#555d6e', cliffHex: '#3a4150', trimHex: '#7d889c', trimRoughness: 0.78, trimMetalness: 0.12, cragHex: '#2d3442', roughRelief: 0.05 }
    case 'plains':
      return { topHex: '#6d6938', cliffHex: '#4a412a', trimHex: '#8d8048', trimRoughness: 0.82, trimMetalness: 0.05, cragHex: '#3c422c', roughRelief: 0.035 }
    case 'desert':
      return { topHex: '#c49652', cliffHex: '#8c622b', trimHex: '#d97706', trimRoughness: 0.76, trimMetalness: 0.08, cragHex: '#785124', roughRelief: 0.035 }
    case 'dessert':
      return { topHex: '#e879a8', cliffHex: '#b4537c', trimHex: '#fda4af', trimRoughness: 0.55, trimMetalness: 0.1, cragHex: '#f4a2b8', roughRelief: 0.025 }
    default:
      return { topHex: '#353944', cliffHex: '#23262e', trimHex: '#474c58', trimRoughness: 0.65, trimMetalness: 0.18, cragHex: '#1d2028', roughRelief: 0.03 }
  }
}

function hash2D(x: number, z: number, seed = 1): number {
  const s = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453123
  return s - Math.floor(s)
}

function greedyMergePredicate(
  w: number,
  d: number,
  predicate: (x: number, z: number) => boolean
): TileRect[] {
  const used = new Uint8Array(w * d)
  const rects: TileRect[] = []

  for (let z = 0; z < d; z++) {
    for (let x = 0; x < w; x++) {
      const i = z * w + x
      if (used[i] || !predicate(x, z)) continue

      let rw = 1
      while (x + rw < w && !used[z * w + (x + rw)] && predicate(x + rw, z)) {
        rw++
      }

      let rd = 1
      outer: while (z + rd < d) {
        for (let dx = 0; dx < rw; dx++) {
          const ni = (z + rd) * w + (x + dx)
          if (used[ni] || !predicate(x + dx, z + rd)) break outer
        }
        rd++
      }

      for (let dz = 0; dz < rd; dz++) {
        for (let dx = 0; dx < rw; dx++) {
          used[(z + dz) * w + (x + dx)] = 1
        }
      }

      rects.push({ x, z, w: rw, d: rd })
    }
  }
  return rects
}

/**
 * Compiles 2.5D grid heightfields into unified greedy-merged plateaus, stratified cliff walls,
 * sunken chasms with -2 void abyss cutouts, sculpted staircases, and biome horizon vistas.
 */
export class TerrainBuilder {
  private animatedMaterials: THREE.ShaderMaterial[] = []
  private floatingClusters: { mesh: THREE.InstancedMesh; baseY: number; amp: number; speed: number }[] = []
  private spinningRotors: { mesh: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[] = []
  private driftingCloudSystem?: {
    mesh: THREE.InstancedMesh
    items: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; speed: number }[]
    minZ: number
    maxZ: number
  }
  private gridUniforms?: TacticalGridHandle['uniforms']
  private gridVisible = true
  private readonly cloudDummy = new THREE.Object3D()

  public buildPlayableFloor(
    bp: SceneBlueprint,
    floorMat: THREE.Material
  ): { floorMesh: THREE.Mesh; skirtMesh?: THREE.Mesh } {
    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const heights = bp.heights

    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    let vtx = 0

    let hasVoidCutout = false
    let minTier = 0

    if (!heights || heights.length < w * d) {
      positions.push(0, 0, 0, 0, 0, d, w, 0, d, w, 0, 0)
      for (let k = 0; k < 4; k++) normals.push(0, 1, 0)
      uvs.push(0, 1, 0, 0, 1, 0, 1, 1)
      indices.push(0, 1, 2, 0, 2, 3)
    } else {
      for (let i = 0; i < w * d; i++) {
        const t = heights[i]
        if (t === -2) hasVoidCutout = true
        else if (t < minTier) minTier = t
      }

      const emitFloorTier = (targetTier: number) => {
        const y = targetTier * 0.45
        const rects = greedyMergePredicate(w, d, (x, z) => (heights[z * w + x] || 0) === targetTier)
        for (const r of rects) {
          const x0 = r.x
          const z0 = r.z
          const x1 = r.x + r.w
          const z1 = r.z + r.d
          positions.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0)
          for (let k = 0; k < 4; k++) normals.push(0, 1, 0)
          uvs.push(x0 / w, 1 - z0 / d, x0 / w, 1 - z1 / d, x1 / w, 1 - z1 / d, x1 / w, 1 - z0 / d)
          indices.push(vtx, vtx + 1, vtx + 2, vtx, vtx + 2, vtx + 3)
          vtx += 4
        }
      }

      emitFloorTier(0)
      if (minTier < 0) {
        emitFloorTier(-1)
      }
    }

    const floorGeo = new THREE.BufferGeometry()
    floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    floorGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    floorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    floorGeo.setIndex(indices)
    if (positions.length > 0) {
      floorGeo.computeBoundingSphere()
    } else {
      floorGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(w / 2, 0, d / 2), 0)
    }

    const floorMesh = new THREE.Mesh(floorGeo, floorMat)
    floorMesh.receiveShadow = true
    floorMesh.userData = { isTerrainFloor: true }

    // Classic diorama base plinth only when board has flat bottom edge (no sunken basins or void cutouts)
    let skirtMesh: THREE.Mesh | undefined
    const isFloatingTheme = bp.theme === 'ocean' || bp.theme === 'sky' || bp.theme === 'space'
    if (!hasVoidCutout && minTier >= 0 && !isFloatingTheme) {
      const skirtGeo = new THREE.BoxGeometry(w + 0.36, 0.6, d + 0.36)
      const skirtMat = new THREE.MeshStandardMaterial({ color: 0x151820, roughness: 0.58, metalness: 0.12 })
      skirtMesh = new THREE.Mesh(skirtGeo, skirtMat)
      skirtMesh.position.set(w / 2, -0.32, d / 2)
      skirtMesh.receiveShadow = true
    }

    return { floorMesh, skirtMesh }
  }

  public buildElevation(
    bp: SceneBlueprint,
    materialLibrary: MaterialLibrary,
    elevationGroup: THREE.Group,
    getElevationAt: (x: number, z: number) => number
  ): void {
    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const heights = bp.heights
    const palette = getTerrainThemePalette(bp.theme)
    const cliffMat = materialLibrary.getCliffMaterial(bp.theme, palette.cliffHex)
    const plateauMat = materialLibrary.getPlateauTopMaterial(bp.theme, palette.topHex)
    const trimMat = new THREE.MeshStandardMaterial({
      color: palette.trimHex,
      roughness: palette.trimRoughness,
      metalness: palette.trimMetalness,
    })

    if (heights && heights.length >= w * d) {
      const getTier = (x: number, z: number): number => {
        if (x < 0 || x >= w || z < 0 || z >= d) return -2
        return heights[z * w + x] ?? 0
      }

      // 1. Greedy-merged raised plateau decks (tier >= 1)
      const distinctPositiveTiers = new Set<number>()
      for (let i = 0; i < w * d; i++) {
        if (heights[i] > 0) distinctPositiveTiers.add(heights[i])
      }

      const topPos: number[] = []
      const topNorm: number[] = []
      const topUv: number[] = []
      const topCol: number[] = []
      const topIdx: number[] = []
      let topVtx = 0

      for (const targetTier of distinctPositiveTiers) {
        const y = targetTier * 0.45
        const rects = greedyMergePredicate(w, d, (x, z) => (heights[z * w + x] ?? 0) === targetTier)
        for (const r of rects) {
          const x0 = r.x
          const z0 = r.z
          const x1 = r.x + r.w
          const z1 = r.z + r.d
          topPos.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0)
          for (let k = 0; k < 4; k++) {
            topNorm.push(0, 1, 0)
            topCol.push(0.95, 0.95, 0.95)
          }
          topUv.push(x0 * 0.5, z0 * 0.5, x0 * 0.5, z1 * 0.5, x1 * 0.5, z1 * 0.5, x1 * 0.5, z0 * 0.5)
          topIdx.push(topVtx, topVtx + 1, topVtx + 2, topVtx, topVtx + 2, topVtx + 3)
          topVtx += 4
        }
      }

      if (topPos.length > 0) {
        const topGeo = new THREE.BufferGeometry()
        topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3))
        topGeo.setAttribute('normal', new THREE.Float32BufferAttribute(topNorm, 3))
        topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2))
        topGeo.setAttribute('color', new THREE.Float32BufferAttribute(topCol, 3))
        topGeo.setIndex(topIdx)
        topGeo.computeBoundingSphere()
        const topMesh = new THREE.Mesh(topGeo, plateauMat)
        topMesh.receiveShadow = true
        topMesh.castShadow = true
        elevationGroup.add(topMesh)
      }

      // 2. Stratified rocky / masonry cliff walls + perimeter trim coping strips
      const cliffPos: number[] = []
      const cliffUv: number[] = []
      const cliffCol: number[] = []
      const cliffIdx: number[] = []
      let cliffVtx = 0

      const trimPos: number[] = []
      const trimIdx: number[] = []
      let trimVtx = 0

      const isFloatingHull = bp.theme === 'ocean' || bp.theme === 'sky' || bp.theme === 'space'
      const isMossy = bp.theme === 'forest' || bp.theme === 'swamp' || bp.theme === 'ruins'
      const isVolcanic = bp.theme === 'volcano' || bp.theme === 'abyssal'

      const emitWallSegment = (
        ax: number,
        az: number,
        bx: number,
        bz: number,
        nx: number,
        nz: number,
        yTop: number,
        yBot: number
      ) => {
        const bands = 3
        const rows = bands + 1
        const edgeHashId = Math.round((ax + bx) * 13 + (az + bz) * 37)

        for (let r = 0; r < rows; r++) {
          const frac = r / bands
          const y = THREE.MathUtils.lerp(yBot, yTop, frac)
          // Keep top (frac=1) and bottom (frac=0) grid seams exact; perturb middle rock strata along face normal
          const reliefMid = frac > 0 && frac < 1 ? (hash2D(ax + bx, az + bz, r + 5) - 0.35) * palette.roughRelief : 0
          const relA = reliefMid * (0.7 + hash2D(ax, az, r + edgeHashId) * 0.6)
          const relB = reliefMid * (0.7 + hash2D(bx, bz, r + edgeHashId) * 0.6)

          const pxA = ax + nx * relA
          const pzA = az + nz * relA
          const pxB = bx + nx * relB
          const pzB = bz + nz * relB

          // Ambient occlusion darkening at cliff base + moss/soot biome gradation
          const ao = 0.42 + frac * 0.6
          let cr = ao
          let cg = ao
          let cb = ao
          if (isMossy && frac > 0.45) {
            cr *= 0.85
            cg *= 1.08
            cb *= 0.78
          } else if (isVolcanic && frac < 0.35) {
            cr *= 1.25
            cg *= 0.72
            cb *= 0.62
          }

          cliffPos.push(pxA, y, pzA, pxB, y, pzB)
          cliffUv.push(0, y * 0.5, 0.5, y * 0.5)
          cliffCol.push(cr, cg, cb, cr, cg, cb)
        }

        for (let r = 0; r < bands; r++) {
          const row0 = cliffVtx + r * 2
          const row1 = row0 + 2
          // Quad corner loop aBot(0) -> bBot(1) -> bTop(3) -> aTop(2) matches outward normal
          cliffIdx.push(row0, row0 + 1, row1 + 1, row0, row1 + 1, row1)
        }
        cliffVtx += rows * 2
      }

      const emitRimTrim = (
        ax: number,
        az: number,
        bx: number,
        bz: number,
        nx: number,
        nz: number,
        yTop: number
      ) => {
        const halfThick = 0.065
        const y0 = yTop - 0.02
        const y1 = yTop + 0.032
        const inX = -nx * halfThick
        const inZ = -nz * halfThick
        const outX = nx * 0.025
        const outZ = nz * 0.025

        // 8 corners of a slim rectangular coping beam along [A..B]
        const p0x = ax + inX, p0z = az + inZ
        const p1x = bx + inX, p1z = bz + inZ
        const p2x = bx + outX, p2z = bz + outZ
        const p3x = ax + outX, p3z = az + outZ

        trimPos.push(
          p0x, y0, p0z, p1x, y0, p1z, p2x, y0, p2z, p3x, y0, p3z, // bottom 0..3
          p0x, y1, p0z, p1x, y1, p1z, p2x, y1, p2z, p3x, y1, p3z  // top 4..7
        )
        const b = trimVtx
        trimIdx.push(
          // top (+Y): p0,p3,p2,p1
          b + 4, b + 7, b + 6, b + 4, b + 6, b + 5,
          // outer face (normal +n): p3,p2,p6,p7
          b + 3, b + 2, b + 6, b + 3, b + 6, b + 7,
          // inner face (normal -n): p1,p0,p4,p5
          b + 1, b + 0, b + 4, b + 1, b + 4, b + 5
        )
        trimVtx += 8
      }

      // Check each tile and emit exposed directional cliffs where tierA > neighborTier
      for (let z = 0; z < d; z++) {
        for (let x = 0; x < w; x++) {
          const tierA = getTier(x, z)
          if (tierA === -2) continue
          const yTop = tierA * 0.45

          // +X neighbor: CCW order seen from +X is A=(x+1, z+1) -> B=(x+1, z)
          const tPosX = getTier(x + 1, z)
          if (tierA > tPosX) {
            const yBot = tPosX === -2 ? (isFloatingHull ? -0.95 : -3.4) : tPosX * 0.45
            emitWallSegment(x + 1, z + 1, x + 1, z, 1, 0, yTop, yBot)
            if (tierA >= 1 || tPosX === -2) emitRimTrim(x + 1, z + 1, x + 1, z, 1, 0, yTop)
          }

          // -X neighbor: CCW order seen from -X is A=(x, z) -> B=(x, z+1)
          const tNegX = getTier(x - 1, z)
          if (tierA > tNegX) {
            const yBot = tNegX === -2 ? (isFloatingHull ? -0.95 : -3.4) : tNegX * 0.45
            emitWallSegment(x, z, x, z + 1, -1, 0, yTop, yBot)
            if (tierA >= 1 || tNegX === -2) emitRimTrim(x, z, x, z + 1, -1, 0, yTop)
          }

          // +Z neighbor: CCW order seen from +Z is A=(x, z+1) -> B=(x+1, z+1)
          const tPosZ = getTier(x, z + 1)
          if (tierA > tPosZ) {
            const yBot = tPosZ === -2 ? (isFloatingHull ? -0.95 : -3.4) : tPosZ * 0.45
            emitWallSegment(x, z + 1, x + 1, z + 1, 0, 1, yTop, yBot)
            if (tierA >= 1 || tPosZ === -2) emitRimTrim(x, z + 1, x + 1, z + 1, 0, 1, yTop)
          }

          // -Z neighbor: CCW order seen from -Z is A=(x+1, z) -> B=(x, z)
          const tNegZ = getTier(x, z - 1)
          if (tierA > tNegZ) {
            const yBot = tNegZ === -2 ? (isFloatingHull ? -0.95 : -3.4) : tNegZ * 0.45
            emitWallSegment(x + 1, z, x, z, 0, -1, yTop, yBot)
            if (tierA >= 1 || tNegZ === -2) emitRimTrim(x + 1, z, x, z, 0, -1, yTop)
          }
        }
      }

      if (cliffPos.length > 0) {
        const cliffGeo = new THREE.BufferGeometry()
        cliffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cliffPos, 3))
        cliffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cliffUv, 2))
        cliffGeo.setAttribute('color', new THREE.Float32BufferAttribute(cliffCol, 3))
        cliffGeo.setIndex(cliffIdx)
        cliffGeo.computeVertexNormals()
        cliffGeo.computeBoundingSphere()

        const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat)
        cliffMesh.castShadow = true
        cliffMesh.receiveShadow = true
        elevationGroup.add(cliffMesh)
      }

      if (trimPos.length > 0) {
        const trimGeo = new THREE.BufferGeometry()
        trimGeo.setAttribute('position', new THREE.Float32BufferAttribute(trimPos, 3))
        trimGeo.setIndex(trimIdx)
        trimGeo.computeVertexNormals()
        trimGeo.computeBoundingSphere()

        const trimMesh = new THREE.Mesh(trimGeo, trimMat)
        trimMesh.receiveShadow = true
        trimMesh.castShadow = false
        elevationGroup.add(trimMesh)
      }
    }

    // 3. Sculpted beveled staircases from obstacles
    for (const obs of bp.obstacles || []) {
      if (obs.type === 'stairs') {
        elevationGroup.add(this.buildSculptedStaircase(bp, obs, getElevationAt, trimMat))
      }
    }

    // 4. Multi-tile structure interior floor overrides (PBR wood planks, marble, carpet, stone) — batched per kind
    if (bp.floorOverrides && bp.floorOverrides.length > 0) {
      type OverrideKind = Parameters<typeof materialLibrary.getOverrideMaterial>[0]
      const byKind = new Map<OverrideKind, { x: number; y: number; z: number }[]>()
      for (const fo of bp.floorOverrides) {
        if (fo.x < 0 || fo.x >= w || fo.z < 0 || fo.z >= d) continue
        const tier = heights?.[fo.z * w + fo.x] ?? 0
        if (tier < 0) continue
        const elevY = tier * 0.45
        let list = byKind.get(fo.kind)
        if (!list) {
          list = []
          byKind.set(fo.kind, list)
        }
        list.push({ x: fo.x + 0.5, y: elevY + 0.006, z: fo.z + 0.5 })
      }
      if (byKind.size > 0) {
        const tileGeo = new THREE.BoxGeometry(0.98, 0.012, 0.98)
        const mat4 = new THREE.Matrix4()
        for (const [kind, positions] of byKind) {
          const mat = materialLibrary.getOverrideMaterial(kind)
          if (positions.length === 1) {
            const p = positions[0]
            const tileMesh = new THREE.Mesh(tileGeo, mat)
            tileMesh.position.set(p.x, p.y, p.z)
            tileMesh.receiveShadow = true
            elevationGroup.add(tileMesh)
          } else {
            const inst = new THREE.InstancedMesh(tileGeo, mat, positions.length)
            inst.receiveShadow = true
            inst.castShadow = false
            for (let i = 0; i < positions.length; i++) {
              const p = positions[i]
              mat4.makeTranslation(p.x, p.y, p.z)
              inst.setMatrixAt(i, mat4)
            }
            inst.instanceMatrix.needsUpdate = true
            inst.computeBoundingSphere()
            elevationGroup.add(inst)
          }
        }
      }
    }
  }

  private buildSculptedStaircase(
    bp: SceneBlueprint,
    obs: Obstacle,
    getElevationAt: (x: number, z: number) => number,
    trimMat: THREE.Material
  ): THREE.Group {
    const ow = obs.w || 1
    const od = obs.d || 1
    const cx = obs.x + ow / 2
    const cz = obs.z + od / 2
    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const stairBaseTier = bp.heights ? (bp.heights[obs.z * w + obs.x] ?? 0) : 0
    const baseElev = Math.max(-0.45, stairBaseTier * 0.45)

    // Auto-orient toward neighboring higher plateau if rot omitted or if specified rot points away from higher terrain
    let rotDeg = obs.rot
    if (bp.heights) {
      const checkTier = (tx: number, tz: number) =>
        tx >= 0 && tx < w && tz >= 0 && tz < d ? (bp.heights![tz * w + tx] ?? 0) : stairBaseTier
      const nT = checkTier(obs.x, obs.z - 1)
      const sT = checkTier(obs.x, obs.z + od)
      const wT = checkTier(obs.x - 1, obs.z)
      const eT = checkTier(obs.x + ow, obs.z)
      const best = Math.max(nT, sT, eT, wT)
      const dirForRot = (r: number | undefined): number => {
        const norm = ((r ?? 0) % 360 + 360) % 360
        if (norm === 0) return nT
        if (norm === 180) return sT
        if (norm === 90) return wT
        if (norm === 270) return eT
        return stairBaseTier
      }
      if (rotDeg === undefined || (dirForRot(rotDeg) <= stairBaseTier && best > stairBaseTier)) {
        if (best > stairBaseTier) {
          if (best === nT) rotDeg = 0
          else if (best === sT) rotDeg = 180
          else if (best === wT) rotDeg = 90
          else rotDeg = 270
        } else if (rotDeg === undefined) {
          rotDeg = 0
        }
      }
    } else if (rotDeg === undefined) {
      rotDeg = 0
    }

    const stairGroup = new THREE.Group()
    stairGroup.position.set(cx, baseElev, cz)

    const isWood = bp.theme === 'tavern' || bp.theme === 'forest' || bp.theme === 'village' || bp.theme === 'ocean' || bp.theme === 'sky'
    const isGold = bp.theme === 'celestial' || bp.theme === 'temple'
    const isTech = bp.theme === 'space' || bp.theme === 'astral' || bp.theme === 'cyberpunk'

    const treadMat = new THREE.MeshStandardMaterial({
      color: isWood ? 0x6b472b : isGold ? 0xd9bd76 : isTech ? 0x475569 : 0x5c6068,
      roughness: isTech ? 0.38 : isGold ? 0.48 : 0.72,
      metalness: isTech ? 0.55 : isGold ? 0.25 : 0.1,
    })

    const stepCount = 5
    const totalH = 0.46
    for (let k = 0; k < stepCount; k++) {
      const stepH = ((k + 1) / stepCount) * totalH
      const stepDepth = (od * 0.98) / stepCount
      const treadGeo = new THREE.BoxGeometry(ow * 0.88, stepH, stepDepth * 1.02)
      const stepMesh = new THREE.Mesh(treadGeo, treadMat)
      const stepZ = (k - (stepCount - 1) / 2) * stepDepth
      stepMesh.position.set(0, stepH / 2, -stepZ)
      stepMesh.castShadow = true
      stepMesh.receiveShadow = true
      stairGroup.add(stepMesh)

      // Subtle step nosing lip for strong chiaroscuro silhouette separation
      const nosingGeo = new THREE.BoxGeometry(ow * 0.91, 0.025, 0.05)
      const nosing = new THREE.Mesh(nosingGeo, trimMat)
      nosing.position.set(0, stepH - 0.005, -stepZ + stepDepth * 0.46)
      nosing.castShadow = true
      stairGroup.add(nosing)
    }

    // Sloped masonry / iron stringer cheeks
    const railGeo = new THREE.BoxGeometry(0.08, totalH + 0.14, od * 0.98)
    const leftRail = new THREE.Mesh(railGeo, trimMat)
    leftRail.position.set(-ow * 0.46, (totalH + 0.14) / 2, 0)
    leftRail.castShadow = true
    const rightRail = new THREE.Mesh(railGeo, trimMat)
    rightRail.position.set(ow * 0.46, (totalH + 0.14) / 2, 0)
    rightRail.castShadow = true
    stairGroup.add(leftRail, rightRail)

    if (rotDeg) stairGroup.rotation.y = (rotDeg * Math.PI) / 180
    // Touch getElevationAt cleanly so caller symmetry stays consistent
    void getElevationAt(obs.x, obs.z)
    return stairGroup
  }

  /**
   * Surrounds the playable grid outside [0..w, 0..d] with atmospheric silhouettes, endless sea / magma / nebula vistas
   * inside a dedicated non-raycasted Group so camera orbit & mouse picking stay completely unobstructed.
   */
  public buildHorizonVista(bp: SceneBlueprint, horizonGroup: THREE.Group): void {
    this.animatedMaterials = []
    this.floatingClusters = []
    this.spinningRotors = []
    this.driftingCloudSystem = undefined

    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const cx = w / 2
    const cz = d / 2
    const boardRad = Math.max(w, d) * 0.56
    const palette = getTerrainThemePalette(bp.theme)
    const fogHex = bp.ambient?.fogColor || '#151923'

    // 1. Subterranean abyss basin / infinite ocean / magma chasm underlay below board
    if (bp.theme === 'ocean' || bp.theme === 'island') {
      const hasSunken = !!bp.heights?.some((h) => h === -1)
      const seaY = bp.theme === 'ocean' ? -0.02 : hasSunken ? -0.445 : -0.18
      const seaGeo = new THREE.RingGeometry(0.1, 130, 64, 1)
      seaGeo.rotateX(-Math.PI / 2)
      const seaMat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uTime: { value: 0 },
            uDeep: { value: new THREE.Color('#071a29') },
            uCrest: { value: new THREE.Color('#164e70') },
          },
        ]),
        vertexShader: /* glsl */ `
          varying vec3 vWorldPos;
          #include <fog_pars_vertex>
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vec4 mvPosition = viewMatrix * wp;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uDeep;
          uniform vec3 uCrest;
          varying vec3 vWorldPos;
          #include <fog_pars_fragment>
          void main() {
            vec2 p = vWorldPos.xz;
            float w = sin(p.x * 0.55 + uTime * 1.1) * cos(p.y * 0.45 - uTime * 0.85) * 0.5 + 0.5;
            float w2 = sin((p.x + p.y) * 1.1 - uTime * 1.6) * 0.5 + 0.5;
            vec3 col = mix(uDeep, uCrest, w * 0.65 + w2 * 0.35);
            gl_FragColor = vec4(col, 1.0);
            #include <fog_fragment>
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
        fog: true,
      })
      const seaMesh = new THREE.Mesh(seaGeo, seaMat)
      seaMesh.position.set(cx, seaY, cz)
      horizonGroup.add(seaMesh)
      this.animatedMaterials.push(seaMat)
    } else if (bp.theme === 'volcano' || bp.theme === 'abyssal') {
      const magmaGeo = new THREE.PlaneGeometry(240, 240)
      magmaGeo.rotateX(-Math.PI / 2)
      const magmaMat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          { uTime: { value: 0 } },
        ]),
        vertexShader: /* glsl */ `
          varying vec3 vWorldPos;
          #include <fog_pars_vertex>
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vec4 mvPosition = viewMatrix * wp;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec3 vWorldPos;
          #include <fog_pars_fragment>
          void main() {
            vec2 p = vWorldPos.xz * 0.18;
            float v = abs(sin(p.x + sin(p.y + uTime * 0.15)) + cos(p.y + cos(p.x - uTime * 0.12)));
            float glow = pow(max(0.0, 1.0 - v * 0.85), 2.5);
            vec3 col = mix(vec3(0.03, 0.02, 0.02), vec3(2.4, 0.55, 0.08), glow);
            gl_FragColor = vec4(col, 1.0);
            #include <fog_fragment>
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
        fog: true,
      })
      const magmaMesh = new THREE.Mesh(magmaGeo, magmaMat)
      magmaMesh.position.set(cx, -3.55, cz)
      horizonGroup.add(magmaMesh)
      this.animatedMaterials.push(magmaMat)
    } else if (bp.theme !== 'space' && bp.theme !== 'astral' && bp.theme !== 'sky') {
      // Dark chasm floor beneath dungeons / outdoor cliffs fading softly into fog
      const abyssGeo = new THREE.PlaneGeometry(220, 220)
      abyssGeo.rotateX(-Math.PI / 2)
      const abyssCol = new THREE.Color(fogHex).multiplyScalar(0.55)
      const abyssMat = new THREE.MeshBasicMaterial({ color: abyssCol })
      const abyssMesh = new THREE.Mesh(abyssGeo, abyssMat)
      abyssMesh.position.set(cx, -3.55, cz)
      horizonGroup.add(abyssMesh)
    }

    // 2. Starfield / Astral void dome OR Cloud-bank deck
    if (bp.theme === 'space' || bp.theme === 'astral') {
      const starCount = 480
      const starPos = new Float32Array(starCount * 3)
      for (let i = 0; i < starCount; i++) {
        const theta = hash2D(i, 1, 11) * Math.PI * 2
        const phi = Math.acos(2 * hash2D(i, 2, 17) - 1)
        const rad = 52 + hash2D(i, 3, 23) * 38
        starPos[i * 3] = cx + rad * Math.sin(phi) * Math.cos(theta)
        starPos[i * 3 + 1] = rad * Math.cos(phi) * 0.6
        starPos[i * 3 + 2] = cz + rad * Math.sin(phi) * Math.sin(theta)
      }
      const starGeo = new THREE.BufferGeometry()
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
      const starMat = new THREE.PointsMaterial({
        color: bp.theme === 'astral' ? 0xc4b5fd : 0xe0f2fe,
        size: 0.42,
        transparent: true,
        opacity: 0.85,
      })
      horizonGroup.add(new THREE.Points(starGeo, starMat))
    }

    if (bp.theme === 'sky') {
      // Sunlit sub-ship & horizon drifting sea of clouds passing far below the airship keel
      const cloudCount = 88
      const cloudGeo = new THREE.IcosahedronGeometry(1, 1)
      const cloudMat = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xbae6fd,
        emissiveIntensity: 0.22,
        roughness: 0.96,
        metalness: 0.0,
      })
      const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount)
      const dummy = new THREE.Object3D()
      const minDriftZ = cz - 54
      const maxDriftZ = cz + 54
      const cloudItems: {
        x: number
        y: number
        z: number
        sx: number
        sy: number
        sz: number
        ry: number
        speed: number
      }[] = []
      for (let i = 0; i < cloudCount; i++) {
        const isUnderShipBand = i < 32
        const px = isUnderShipBand
          ? cx + (hash2D(i, 4, 3) - 0.5) * 76
          : cx + Math.cos((i / cloudCount) * Math.PI * 2 + hash2D(i, 4, 3) * 0.4) * (boardRad + 14 + hash2D(i, 5, 7) * 32)
        const pz = isUnderShipBand
          ? minDriftZ + hash2D(i, 5, 9) * (maxDriftZ - minDriftZ)
          : cz + Math.sin((i / cloudCount) * Math.PI * 2 + hash2D(i, 4, 3) * 0.4) * (boardRad + 14 + hash2D(i, 5, 7) * 32)
        const py = isUnderShipBand
          ? -3.9 - hash2D(i, 6, 9) * 3.8
          : -2.6 - hash2D(i, 6, 9) * 3.4
        const sx = 5.4 + hash2D(i, 7, 1) * 7.2
        const sy = 1.05 + hash2D(i, 8, 2) * 1.15
        const sz = 4.2 + hash2D(i, 9, 4) * 5.8
        const ry = hash2D(i, 10, 8) * Math.PI
        const speed = 0.85 + hash2D(i, 11, 5) * 1.1
        cloudItems.push({ x: px, y: py, z: pz, sx, sy, sz, ry, speed })
        dummy.position.set(px, py, pz)
        dummy.scale.set(sx, sy, sz)
        dummy.rotation.set(0, ry, 0)
        dummy.updateMatrix()
        clouds.setMatrixAt(i, dummy.matrix)
      }
      clouds.instanceMatrix.needsUpdate = true
      horizonGroup.add(clouds)
      this.driftingCloudSystem = { mesh: clouds, items: cloudItems, minZ: minDriftZ, maxZ: maxDriftZ }

      // Distant floating inverted-spire sky islands around the horizon (never sharp upward mountain cones)
      const islandCount = 10
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9, metalness: 0.04 })
      const capMat = new THREE.MeshStandardMaterial({ color: 0x4d7c52, roughness: 0.85, metalness: 0.04 })
      const rimCloudMat = new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        emissive: 0xdbeafe,
        emissiveIntensity: 0.16,
        roughness: 0.95,
      })
      const spireGeo = new THREE.ConeGeometry(1, 2.3, 6)
      const capGeo = new THREE.CylinderGeometry(1.06, 0.92, 0.36, 7)
      const islandCluster = new THREE.InstancedMesh(spireGeo, rockMat, islandCount)
      const capCluster = new THREE.InstancedMesh(capGeo, capMat, islandCount)
      const collarCluster = new THREE.InstancedMesh(cloudGeo, rimCloudMat, islandCount)
      for (let i = 0; i < islandCount; i++) {
        const ang = (i / islandCount) * Math.PI * 2 + hash2D(i, 19, 13) * 0.25
        const rad = boardRad + 19 + hash2D(i, 20, 17) * 20
        const islandScale = 2.4 + hash2D(i, 21, 23) * 2.2
        const ix = cx + Math.cos(ang) * rad
        const iz = cz + Math.sin(ang) * rad
        const iy = -0.8 + (hash2D(i, 22, 29) - 0.35) * 3.0

        // Inverted rocky spire pointing downward
        dummy.position.set(ix, iy - islandScale * 1.15, iz)
        dummy.rotation.set(Math.PI, hash2D(i, 23, 31) * Math.PI, 0)
        dummy.scale.set(islandScale, islandScale * 1.1, islandScale * 0.88)
        dummy.updateMatrix()
        islandCluster.setMatrixAt(i, dummy.matrix)

        // Flat mossy sky-isle crown
        dummy.position.set(ix, iy + 0.12, iz)
        dummy.rotation.set(0, hash2D(i, 23, 31) * Math.PI, 0)
        dummy.scale.set(islandScale, 1.0, islandScale * 0.88)
        dummy.updateMatrix()
        capCluster.setMatrixAt(i, dummy.matrix)

        // Wispy cloud collar under each floating island
        dummy.position.set(ix, iy - islandScale * 0.65, iz)
        dummy.rotation.set(0, ang, 0)
        dummy.scale.set(islandScale * 1.35, 0.72, islandScale * 1.2)
        dummy.updateMatrix()
        collarCluster.setMatrixAt(i, dummy.matrix)
      }
      islandCluster.instanceMatrix.needsUpdate = true
      capCluster.instanceMatrix.needsUpdate = true
      collarCluster.instanceMatrix.needsUpdate = true
      horizonGroup.add(islandCluster, capCluster, collarCluster)
      this.floatingClusters.push(
        { mesh: islandCluster, baseY: 0, amp: 0.28, speed: 0.42 },
        { mesh: capCluster, baseY: 0, amp: 0.28, speed: 0.42 },
        { mesh: collarCluster, baseY: 0, amp: 0.28, speed: 0.42 }
      )

      // Unmistakable winged & propeller-driven airship exterior attached below/outside the hull
      this.buildAirshipExteriorRig(bp, horizonGroup)
    } else if (bp.theme === 'celestial') {
      const cloudCount = 36
      const cloudGeo = new THREE.IcosahedronGeometry(1, 1)
      const cloudMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        roughness: 0.92,
        metalness: 0.0,
      })
      const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount)
      const dummy = new THREE.Object3D()
      for (let i = 0; i < cloudCount; i++) {
        const ang = (i / cloudCount) * Math.PI * 2 + hash2D(i, 4, 3) * 0.3
        const rad = boardRad + 12 + hash2D(i, 5, 7) * 28
        dummy.position.set(cx + Math.cos(ang) * rad, -2.1 + hash2D(i, 6, 9) * 1.4, cz + Math.sin(ang) * rad)
        dummy.scale.set(4.5 + hash2D(i, 7, 1) * 5.0, 0.9 + hash2D(i, 8, 2) * 0.8, 3.6 + hash2D(i, 9, 4) * 4.0)
        dummy.rotation.y = ang
        dummy.updateMatrix()
        clouds.setMatrixAt(i, dummy.matrix)
      }
      clouds.instanceMatrix.needsUpdate = true
      horizonGroup.add(clouds)
      this.floatingClusters.push({ mesh: clouds, baseY: 0, amp: 0.16, speed: 0.45 })
    }

    // 3. Instanced distant biome silhouettes outside camera framing (skipped for 'sky' which uses sky islands)
    if (bp.theme === 'sky') return

    const isInterior =
      bp.theme === 'crypt' ||
      bp.theme === 'tavern' ||
      bp.theme === 'castle' ||
      bp.theme === 'temple' ||
      bp.theme === 'sewer' ||
      bp.theme === 'cavern' ||
      bp.theme === 'sanguine'

    const isUrban = bp.theme === 'city' || bp.theme === 'cyberpunk' || bp.theme === 'steampunk'
    const isWoodland = bp.theme === 'forest' || bp.theme === 'swamp' || bp.theme === 'plains' || bp.theme === 'village'
    const hasHeroLandmark = Boolean(bp.ambient?.landmarkVista && bp.ambient.landmarkVista !== 'none')

    const ringCount = isInterior ? 16 : 32
    const silGeo = isInterior || isUrban
      ? new THREE.BoxGeometry(1, 1, 1)
      : isWoodland
      ? new THREE.ConeGeometry(1, 2.2, 6)
      : new THREE.ConeGeometry(1, 1.8, 5)

    const silMat = new THREE.MeshStandardMaterial({
      color: isInterior ? new THREE.Color(fogHex).lerp(new THREE.Color(palette.cragHex), 0.45) : palette.cragHex,
      roughness: 0.9,
      metalness: isUrban ? 0.45 : 0.05,
    })

    const inst = new THREE.InstancedMesh(silGeo, silMat, ringCount)
    const dummy = new THREE.Object3D()
    for (let i = 0; i < ringCount; i++) {
      const ang = (i / ringCount) * Math.PI * 2 + hash2D(i, 12, 31) * 0.16
      const rad = boardRad + (isInterior ? 7.5 : 13) + hash2D(i, 13, 37) * (isInterior ? 8 : 22)
      // Keep southern camera-approach quadrant lower so isometric camera is never occluded
      const southernDamp = Math.sin(ang) > 0.25 && Math.cos(ang) > 0 ? 0.52 : 1.0
      // Dial back northern center silhouette cones when a bespoke Hero Horizon Landmark owns that skyline
      const northernVistaClear = hasHeroLandmark && Math.sin(ang) < -0.55 && Math.abs(Math.cos(ang)) < 0.5 ? 0.35 : 1.0
      const baseScaleW = isInterior ? 1.4 + hash2D(i, 14, 1) * 1.2 : 2.6 + hash2D(i, 14, 2) * 3.8
      const baseScaleH = (isInterior ? 3.8 : isUrban ? 8.5 : 5.4) * (0.65 + hash2D(i, 15, 3) * 0.75) * southernDamp * northernVistaClear
      const baseY = isInterior ? -1.4 : isUrban ? baseScaleH * 0.28 - 2.6 : baseScaleH * 0.34 - 2.4

      dummy.position.set(cx + Math.cos(ang) * rad, baseY, cz + Math.sin(ang) * rad)
      dummy.scale.set(baseScaleW, baseScaleH, baseScaleW * (0.8 + hash2D(i, 16, 4) * 0.4))
      dummy.rotation.set(0, ang + hash2D(i, 17, 5) * 0.9, (hash2D(i, 18, 6) - 0.5) * 0.08)
      dummy.updateMatrix()
      inst.setMatrixAt(i, dummy.matrix)
    }
    inst.instanceMatrix.needsUpdate = true
    horizonGroup.add(inst)

    if (bp.theme === 'space' || bp.theme === 'astral') {
      this.floatingClusters.push({ mesh: inst, baseY: 0, amp: 0.35, speed: 0.55 })
    }
  }

  /**
   * Constructs non-raycasted airship exterior geometry strictly below/outside deck tiles:
   * tapered under-hull bilge & brass keel, aether levitation coils, curved bow stem & gilded
   * bowsprit with glowing beacon, aft sky-rudder & twin stern propellers, and port/starboard
   * swept aero-wings with outrigger mini-dirigible buoyancy gondolas & spinning brass rotors.
   */
  private buildAirshipExteriorRig(bp: SceneBlueprint, horizonGroup: THREE.Group): void {
    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const heights = bp.heights

    let minX = w
    let maxX = -1
    let minZ = d
    let maxZ = -1
    const rowMinX = new Int32Array(d).fill(w)
    const rowMaxX = new Int32Array(d).fill(-1)
    const rowTierSum = new Float32Array(d)
    const rowCount = new Int32Array(d)

    if (heights && heights.length >= w * d) {
      for (let z = 0; z < d; z++) {
        for (let x = 0; x < w; x++) {
          const t = heights[z * w + x] ?? 0
          if (t >= 1) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (z < minZ) minZ = z
            if (z > maxZ) maxZ = z
            if (x < rowMinX[z]) rowMinX[z] = x
            if (x > rowMaxX[z]) rowMaxX[z] = x
            rowTierSum[z] += t
            rowCount[z]++
          }
        }
      }
    }

    if (maxX < minX || maxZ < minZ) {
      minX = 0
      maxX = w - 1
      minZ = 0
      maxZ = d - 1
      for (let z = 0; z < d; z++) {
        rowMinX[z] = minX
        rowMaxX[z] = maxX
        rowTierSum[z] = 1
        rowCount[z] = w
      }
    }

    const hullCenterX = (minX + maxX + 1) / 2
    const midZIdx = Math.round((minZ + maxZ) / 2)
    const midZWorld = (minZ + maxZ + 1) / 2
    const leftEdgeX = (rowCount[midZIdx] > 0 ? rowMinX[midZIdx] : minX)
    const rightEdgeX = (rowCount[midZIdx] > 0 ? rowMaxX[midZIdx] : maxX) + 1

    // Identify bow (-1 or +1 Z direction) from hull taper; break ties via lower deck vs quarterdeck
    const lowSpan = Math.min(maxZ, minZ + 1)
    const highSpan = Math.max(minZ, maxZ - 1)
    const widthLow = rowCount[lowSpan] > 0 ? rowMaxX[lowSpan] - rowMinX[lowSpan] + 1 : rowCount[minZ]
    const widthHigh = rowCount[highSpan] > 0 ? rowMaxX[highSpan] - rowMinX[highSpan] + 1 : rowCount[maxZ]
    let bowDir = -1
    if (Math.abs(widthLow - widthHigh) >= 1) {
      bowDir = widthLow < widthHigh ? -1 : 1
    } else {
      const avgLow = rowCount[lowSpan] > 0 ? rowTierSum[lowSpan] / rowCount[lowSpan] : 1
      const avgHigh = rowCount[highSpan] > 0 ? rowTierSum[highSpan] / rowCount[highSpan] : 1
      bowDir = avgLow > avgHigh ? 1 : -1
    }

    if (this.driftingCloudSystem) {
      // Clouds rush bow-to-stern relative to heading
      this.driftingCloudSystem.items.forEach((item) => {
        item.speed = Math.abs(item.speed) * -bowDir
      })
    }

    const bowRow = bowDir < 0 ? minZ : maxZ
    const sternRow = bowDir < 0 ? maxZ : minZ
    const bowCenterX = rowCount[bowRow] > 0 ? (rowMinX[bowRow] + rowMaxX[bowRow] + 1) / 2 : hullCenterX
    const sternCenterX = rowCount[sternRow] > 0 ? (rowMinX[sternRow] + rowMaxX[sternRow] + 1) / 2 : hullCenterX
    const bowZ = bowDir < 0 ? minZ : maxZ + 1
    const sternZ = bowDir < 0 ? maxZ + 1 : minZ
    const hullLen = Math.max(4, maxZ - minZ + 1)

    const mahoganyMat = new THREE.MeshStandardMaterial({ color: 0x3f1804, roughness: 0.72, metalness: 0.14 })
    const oakTrimMat = new THREE.MeshStandardMaterial({ color: 0x7c3f18, roughness: 0.64, metalness: 0.18 })
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.28, metalness: 0.85 })
    const canvasMat = new THREE.MeshStandardMaterial({ color: 0xf4ede0, roughness: 0.78, metalness: 0.04 })
    const balloonMat = new THREE.MeshStandardMaterial({ color: 0xede2cf, roughness: 0.62, metalness: 0.08 })
    const aetherMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.5,
      roughness: 0.18,
      metalness: 0.2,
    })

    const rig = new THREE.Group()

    // Helper: create a pitched 4-blade brass propeller registered for spinning animation
    const createBrassPropeller = (radius: number, spinSpeed: number): THREE.Group => {
      const propGroup = new THREE.Group()
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.42, 10), brassMat)
      hub.rotation.x = Math.PI / 2
      propGroup.add(hub)
      const bladeGeo = new THREE.BoxGeometry(0.16, radius, 0.035)
      for (let b = 0; b < 4; b++) {
        const arm = new THREE.Group()
        arm.rotation.z = (b * Math.PI) / 2
        const blade = new THREE.Mesh(bladeGeo, brassMat)
        blade.position.y = radius * 0.52
        blade.rotation.y = 0.34
        arm.add(blade)
        propGroup.add(arm)
      }
      this.spinningRotors.push({ mesh: propGroup, axis: 'z', speed: spinSpeed })
      return propGroup
    }

    // 1. Tapered under-hull bilge strakes & central mahogany/brass keel (strictly below yBot = -0.95)
    for (let z = minZ; z <= maxZ; z++) {
      if (rowCount[z] <= 0) continue
      const rCx = (rowMinX[z] + rowMaxX[z] + 1) / 2
      const rw = Math.max(1, rowMaxX[z] - rowMinX[z] + 1)
      const upperBilge = new THREE.Mesh(new THREE.BoxGeometry(rw * 0.78, 0.44, 1.02), mahoganyMat)
      upperBilge.position.set(rCx, -1.14, z + 0.5)
      const lowerBilge = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.7, rw * 0.48), 0.38, 1.02), oakTrimMat)
      lowerBilge.position.set(rCx, -1.5, z + 0.5)
      rig.add(upperBilge, lowerBilge)
    }
    const spineKeel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, hullLen - 0.3), oakTrimMat)
    spineKeel.position.set(hullCenterX, -1.82, midZWorld)
    const keelShoe = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, hullLen - 0.1), brassMat)
    keelShoe.position.set(hullCenterX, -2.02, midZWorld)
    rig.add(spineKeel, keelShoe)

    // 2. Downward Aether-Stone Levitation Coils beneath hull belly
    const coilPositions = [
      [hullCenterX, -1.78, minZ + hullLen * 0.28],
      [hullCenterX, -1.78, minZ + hullLen * 0.72],
      [hullCenterX - Math.max(1.2, (rightEdgeX - leftEdgeX) * 0.24), -1.32, midZWorld],
      [hullCenterX + Math.max(1.2, (rightEdgeX - leftEdgeX) * 0.24), -1.32, midZWorld],
    ]
    for (const [cx0, cy0, cz0] of coilPositions) {
      const coilRing = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.82, 0.24, 12), brassMat)
      coilRing.position.set(cx0, cy0, cz0)
      const coreGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.14, 12), aetherMat)
      coreGlow.position.set(cx0, cy0 - 0.08, cz0)
      rig.add(coilRing, coreGlow)
    }

    // 3. Prow Bow Stem + Upward Gilded Bowsprit + Beacon Lantern (+Z is local bow forward)
    const bowGroup = new THREE.Group()
    bowGroup.position.set(bowCenterX, 0.25, bowZ)
    bowGroup.rotation.y = bowDir > 0 ? 0 : Math.PI

    const bowStem = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.85, 0.85), mahoganyMat)
    bowStem.position.set(0, -0.78, 0.18)
    bowStem.rotation.x = -0.38
    const prowRam = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.35, 6), brassMat)
    prowRam.rotation.x = Math.PI / 2 - 0.15
    prowRam.position.set(0, -0.45, 0.65)
    bowGroup.add(bowStem, prowRam)

    const spritPivot = new THREE.Group()
    spritPivot.position.set(0, 0.18, 0.05)
    spritPivot.rotation.x = Math.PI / 2 - 0.26
    const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.16, 3.6, 8), oakTrimMat)
    bowsprit.position.y = 1.65
    spritPivot.add(bowsprit)
    for (const dist of [1.1, 2.2, 3.15]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 10), brassMat)
      band.position.y = dist
      spritPivot.add(band)
    }
    const jibStay = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.8, 6), canvasMat)
    jibStay.rotation.x = 0.22
    jibStay.position.set(0, 1.75, -0.32)
    spritPivot.add(jibStay)
    bowGroup.add(spritPivot)

    const prowLantern = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), aetherMat)
    prowLantern.position.set(0, 0.65, 3.15)
    const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 6), brassMat)
    lanternCap.position.set(0, 0.84, 3.15)
    bowGroup.add(prowLantern, lanternCap)
    rig.add(bowGroup)

    // 4. Aft Sky-Rudder, Stabilizer Tailplanes & Twin Stern Propellers (+Z is local aft)
    const sternGroup = new THREE.Group()
    sternGroup.position.set(sternCenterX, -0.15, sternZ)
    sternGroup.rotation.y = bowDir > 0 ? Math.PI : 0

    const rudderPost = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.75, 8), oakTrimMat)
    rudderPost.position.set(0, -0.42, 0.25)
    const rudderFin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.38, 2.15), canvasMat)
    rudderFin.position.set(0, -0.38, 1.28)
    const rudderTrim = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.14, 2.2), brassMat)
    rudderTrim.position.set(0, 0.3, 1.28)
    sternGroup.add(rudderPost, rudderFin, rudderTrim)

    for (const sSide of [-1, 1]) {
      const hStab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.09, 1.25), canvasMat)
      hStab.position.set(sSide * 1.35, -0.22, 1.1)
      hStab.rotation.y = -sSide * 0.28
      const stabSpar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.13, 0.16), brassMat)
      stabSpar.position.set(sSide * 1.35, -0.22, 0.62)
      stabSpar.rotation.y = -sSide * 0.28

      const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.1, 10), brassMat)
      nacelle.rotation.x = Math.PI / 2
      nacelle.position.set(sSide * 1.5, -0.35, 0.55)
      const sternProp = createBrassPropeller(0.72, sSide * 7.5)
      sternProp.position.set(sSide * 1.5, -0.35, 1.18)
      sternGroup.add(hStab, stabSpar, nacelle, sternProp)
    }
    rig.add(sternGroup)

    // 5. Port & Starboard Swept Aero-Wings + Engine Propellers + Wingtip Mini-Dirigible Pods
    for (const side of [-1, 1]) {
      const wingRootX = side < 0 ? leftEdgeX - 0.06 : rightEdgeX + 0.06
      const wingGroup = new THREE.Group()
      wingGroup.position.set(wingRootX, -0.24, midZWorld)

      const aeroArm = new THREE.Group()
      aeroArm.rotation.z = side * 0.11
      aeroArm.rotation.y = side * bowDir * 0.16

      const mainSpar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 4.7, 8), oakTrimMat)
      mainSpar.rotation.z = Math.PI / 2
      mainSpar.position.set(side * 2.35, 0, bowDir * 0.72)

      const brassEdge = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.12, 0.2), brassMat)
      brassEdge.position.set(side * 2.28, 0.02, bowDir * 0.92)

      const innerWing = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.07, 2.05), canvasMat)
      innerWing.position.set(side * 1.22, 0, -bowDir * 0.05)

      const outerWing = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.065, 1.55), canvasMat)
      outerWing.position.set(side * 3.35, 0.02, bowDir * 0.12)

      aeroArm.add(mainSpar, brassEdge, innerWing, outerWing)
      wingGroup.add(aeroArm)

      // Mid-wing motor nacelle + forward spinning 4-blade brass tractor propeller
      const engineNacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 1.55, 10), mahoganyMat)
      engineNacelle.rotation.x = Math.PI / 2
      engineNacelle.position.set(side * 2.25, -0.02, bowDir * 0.55)
      const engineCowl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.25, 10), brassMat)
      engineCowl.rotation.x = Math.PI / 2
      engineCowl.position.set(side * 2.25, -0.02, bowDir * 1.28)
      const wingProp = createBrassPropeller(1.15, side * 9.2)
      wingProp.position.set(side * 2.25, -0.02, bowDir * 1.52)
      if (bowDir < 0) wingProp.rotation.y = Math.PI
      wingGroup.add(engineNacelle, engineCowl, wingProp)

      // Wingtip Outrigger Mini-Dirigible Buoyancy Pod
      const podGroup = new THREE.Group()
      podGroup.position.set(side * 4.55, 0.12, -bowDir * 0.2)

      const podBody = new THREE.Mesh(new THREE.SphereGeometry(0.68, 14, 10), balloonMat)
      podBody.scale.set(0.95, 0.9, 3.25)
      podGroup.add(podBody)

      for (const ringZ of [-1.1, 0, 1.1]) {
        const ringScale = ringZ === 0 ? 1.0 : 0.86
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.66 * ringScale, 0.045, 6, 16), brassMat)
        hoop.position.z = ringZ
        podGroup.add(hoop)
      }
      // Small cruciform stabilizer tail on rear of outrigger pod
      const podTailV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.95, 0.72), canvasMat)
      podTailV.position.set(0, 0.05, -bowDir * 1.85)
      const podTailH = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.72), canvasMat)
      podTailH.position.set(0, 0, -bowDir * 1.85)
      const podTipBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), aetherMat)
      podTipBeacon.position.set(0, 0, bowDir * 2.22)

      // Angled twin brass struts linking wing spar cleanly onto pod hull
      for (const strutZ of [-0.55, 0.55]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.78, 6), brassMat)
        strut.position.set(-side * 0.25, -0.1, strutZ)
        strut.rotation.z = side * 0.52
        podGroup.add(strut)
      }
      podGroup.add(podTailV, podTailH, podTipBeacon)
      wingGroup.add(podGroup)

      rig.add(wingGroup)
    }

    horizonGroup.add(rig)
  }

  /**
   * Builds a sculpted tactical tile grid restricted to non-void, non-sunken tiles
   * (`tier >= 0`) at each tile's elevation so grid lines never float across `-2` void cutouts
   * or `-1` sunken chasms.
   */
  public buildTacticalGrid(bp: SceneBlueprint): THREE.Mesh {
    const handle = buildProjectedTacticalGrid(bp)
    this.gridUniforms = handle.uniforms
    this.gridUniforms.uGridOpacity.value = this.gridVisible ? 1.0 : 0.0
    return handle.mesh
  }

  public setGridVisible(visible: boolean): void {
    this.gridVisible = visible
    if (this.gridUniforms) {
      this.gridUniforms.uGridOpacity.value = visible ? 1.0 : 0.0
    }
  }

  public setHoveredTile(x: number | null, z: number | null): void {
    if (!this.gridUniforms) return
    if (x === null || z === null) {
      this.gridUniforms.uHoverTile.value.set(-999, -999)
    } else {
      this.gridUniforms.uHoverTile.value.set(x, z)
    }
  }

  public update(elapsedSec: number): void {
    for (const mat of this.animatedMaterials) {
      if (mat.uniforms?.uTime) {
        mat.uniforms.uTime.value = elapsedSec
      }
    }
    if (this.gridUniforms) {
      this.gridUniforms.uTime.value = elapsedSec
    }
    for (const cluster of this.floatingClusters) {
      cluster.mesh.position.y = cluster.baseY + Math.sin(elapsedSec * cluster.speed) * cluster.amp
    }
    for (const rotor of this.spinningRotors) {
      rotor.mesh.rotation[rotor.axis] = elapsedSec * rotor.speed
    }
    if (this.driftingCloudSystem) {
      const { mesh, items, minZ, maxZ } = this.driftingCloudSystem
      const span = maxZ - minZ
      for (let i = 0; i < items.length; i++) {
        const it = items[i]
        const rawZ = it.z + elapsedSec * it.speed
        const wrappedZ = minZ + ((((rawZ - minZ) % span) + span) % span)
        const bobY = it.y + Math.sin(elapsedSec * 0.4 + i) * 0.14
        this.cloudDummy.position.set(it.x, bobY, wrappedZ)
        this.cloudDummy.scale.set(it.sx, it.sy, it.sz)
        this.cloudDummy.rotation.set(0, it.ry, 0)
        this.cloudDummy.updateMatrix()
        mesh.setMatrixAt(i, this.cloudDummy.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  public dispose(): void {
    this.animatedMaterials = []
    this.floatingClusters = []
    this.spinningRotors = []
    this.driftingCloudSystem = undefined
    this.gridUniforms = undefined
  }
}
