import * as THREE from 'three'
import type { SceneBlueprint, Theme } from '../../shared/types'
import { disposeObject3D } from './disposeUtils'

export type StoryDecalKind =
  | 'cracks'
  | 'moss'
  | 'blood_old'
  | 'scorch_old'
  | 'rune_etched'
  | 'ash_drift'
  | 'grime'
  | 'frost_rime'

export type CombatDecalKind = 'blood' | 'scorch' | 'frost' | 'crater' | 'acid'

type AnyDecalKind = StoryDecalKind | CombatDecalKind

const textureCache = new Map<AnyDecalKind, THREE.Texture>()
let sharedPlaneGeo: THREE.PlaneGeometry | null = null

function getSharedDecalPlaneGeo(): THREE.PlaneGeometry {
  if (!sharedPlaneGeo) {
    sharedPlaneGeo = new THREE.PlaneGeometry(1, 1)
    sharedPlaneGeo.rotateX(-Math.PI / 2)
  }
  return sharedPlaneGeo
}

function deterministicHash(x: number, z: number, salt: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453123
  return s - Math.floor(s)
}

function stringSeed(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) % 10000
}

const DECAL_PALETTE: Record<AnyDecalKind, [number, number, number, number]> = {
  cracks: [28, 30, 34, 155],
  moss: [54, 96, 38, 165],
  blood_old: [92, 16, 18, 175],
  scorch_old: [22, 18, 16, 175],
  rune_etched: [72, 196, 245, 195],
  ash_drift: [88, 84, 80, 145],
  grime: [42, 38, 32, 145],
  frost_rime: [186, 232, 250, 175],
  blood: [135, 12, 18, 220],
  scorch: [18, 14, 12, 225],
  frost: [152, 225, 255, 205],
  crater: [34, 30, 26, 210],
  acid: [128, 214, 42, 210],
}

function createDecalTexture(kind: AnyDecalKind): THREE.Texture {
  const cached = textureCache.get(kind)
  if (cached) return cached

  const [r, g, b, alpha] = DECAL_PALETTE[kind]

  if (typeof document === 'undefined') {
    // Headless Node fallback DataTexture (16x16 radial falloff)
    const size = 16
    const data = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5) / size * 2 - 1
        const dy = (y + 0.5) / size * 2 - 1
        const dist = Math.hypot(dx, dy)
        const falloff = Math.max(0, Math.min(1, 1 - dist))
        const off = (y * size + x) * 4
        data[off] = r
        data[off + 1] = g
        data[off + 2] = b
        data[off + 3] = Math.round(alpha * falloff)
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
    tex.needsUpdate = true
    textureCache.set(kind, tex)
    return tex
  }

  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, size, size)

  const cx = size / 2
  const cy = size / 2

  if (kind === 'cracks' || kind === 'crater') {
    if (kind === 'crater') {
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.45)
      grad.addColorStop(0, `rgba(18, 16, 14, 0.88)`)
      grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.55)`)
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(cx, cy, size * 0.45, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${kind === 'crater' ? 0.92 : 0.78})`
    ctx.lineCap = 'round'
    const branches = kind === 'crater' ? 9 : 6
    for (let i = 0; i < branches; i++) {
      const ang = (i / branches) * Math.PI * 2 + 0.35
      ctx.lineWidth = kind === 'crater' ? 3.2 : 2.2
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      const midR = size * 0.22
      const endR = size * (0.36 + (i % 3) * 0.05)
      ctx.lineTo(cx + Math.cos(ang + 0.12) * midR, cy + Math.sin(ang + 0.12) * midR)
      ctx.lineTo(cx + Math.cos(ang - 0.08) * endR, cy + Math.sin(ang - 0.08) * endR)
      ctx.stroke()
    }
  } else if (kind === 'rune_etched') {
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.72)`
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.arc(cx, cy, size * 0.36, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2)
    ctx.stroke()
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(a) * size * 0.22, cy + Math.sin(a) * size * 0.22)
      ctx.lineTo(cx + Math.cos(a) * size * 0.36, cy + Math.sin(a) * size * 0.36)
      ctx.stroke()
    }
  } else {
    // Organic splatter / moss / scorch / frost / grime / blood blob
    const baseRad = size * (kind === 'scorch' || kind === 'scorch_old' ? 0.44 : 0.36)
    const grad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, baseRad)
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha / 255})`)
    grad.addColorStop(0.65, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.62) / 255})`)
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(cx, cy, baseRad, 0, Math.PI * 2)
    ctx.fill()

    const droplets = kind === 'blood' || kind === 'acid' || kind === 'frost' ? 10 : 6
    for (let i = 0; i < droplets; i++) {
      const a = (i / droplets) * Math.PI * 2 + (i % 2) * 0.3
      const dist = baseRad * (0.55 + (i % 3) * 0.22)
      const dr = size * (0.045 + (i % 3) * 0.025)
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.72) / 255})`
      ctx.beginPath()
      ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, dr, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  textureCache.set(kind, tex)
  return tex
}

function getBiomeStoryPalette(theme: Theme | string, biome?: string): StoryDecalKind[] {
  const key = `${theme} ${biome || ''}`.toLowerCase()
  if (/volcano|volcanic|abyss|hell|infernal/.test(key)) {
    return ['scorch_old', 'ash_drift', 'cracks', 'scorch_old']
  }
  if (/glacier|frost|ice|snow|mountain/.test(key)) {
    return ['frost_rime', 'cracks', 'frost_rime', 'grime']
  }
  if (/crypt|sanguine|dungeon|sewer|ruins/.test(key)) {
    return ['cracks', 'blood_old', 'grime', 'rune_etched']
  }
  if (/cyber|space|astral|steampunk|temple|arcane/.test(key)) {
    return ['rune_etched', 'scorch_old', 'cracks', 'grime']
  }
  if (/forest|swamp|island|plains/.test(key)) {
    return ['moss', 'cracks', 'grime', 'moss']
  }
  return ['cracks', 'grime', 'moss', 'ash_drift']
}

function createDecalMaterial(kind: AnyDecalKind, opacityMultiplier = 1.0): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    map: createDecalTexture(kind),
    transparent: true,
    opacity: Math.max(0.15, Math.min(1.0, opacityMultiplier)),
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  return mat
}

/**
 * Deterministically scatters crisp environmental storytelling floor decals across walkable tiles.
 * Hard-capped at `maxCount` (default 36, 18 for performance tier) and excluded from post G-buffers.
 */
export function buildSceneStoryDecals(
  bp: SceneBlueprint,
  getElevationAt: (x: number, z: number) => number,
  options: { maxCount?: number } = {}
): THREE.Group {
  const group = new THREE.Group()
  group.name = 'storyDecalsGroup'
  group.userData.skipPostGbufferSubtree = true
  group.userData.excludeFromPostGbuffer = true

  const maxCount = Math.max(0, options.maxCount ?? 36)
  if (maxCount === 0 || !bp.width || !bp.depth) return group

  const blocked = new Set<string>()
  for (const obs of bp.obstacles || []) {
    const w = obs.w || 1
    const d = obs.d || 1
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < d; dz++) {
        blocked.add(`${obs.x + dx},${obs.z + dz}`)
      }
    }
  }

  const palette = getBiomeStoryPalette(bp.theme, `${bp.name || ''} ${bp.description || ''}`)
  const seed = stringSeed(bp.id || bp.name || 'scene')
  const geo = getSharedDecalPlaneGeo()

  const candidates: Array<{ x: number; z: number; h: number }> = []
  for (let z = 1; z < bp.depth - 1; z++) {
    for (let x = 1; x < bp.width - 1; x++) {
      if (blocked.has(`${x},${z}`)) continue
      const tier = bp.heights ? bp.heights[z * bp.width + x] ?? 0 : 0
      if (tier <= -2) continue // Skip chasm abyss voids
      const h = deterministicHash(x, z, seed)
      if (h > 0.72) {
        candidates.push({ x, z, h })
      }
    }
  }

  candidates.sort((a, b) => b.h - a.h)
  const limit = Math.min(maxCount, candidates.length)

  for (let i = 0; i < limit; i++) {
    const c = candidates[i]
    const h2 = deterministicHash(c.x, c.z, seed + 17)
    const h3 = deterministicHash(c.x, c.z, seed + 53)
    const kind = palette[Math.floor(h2 * palette.length) % palette.length]
    const mat = createDecalMaterial(kind, 0.72 + h3 * 0.22)
    const mesh = new THREE.Mesh(geo, mat)
    mesh.userData.excludeFromPostGbuffer = true
    mesh.renderOrder = 2

    const elev = getElevationAt(c.x, c.z)
    const jitterX = (h2 - 0.5) * 0.24
    const jitterZ = (h3 - 0.5) * 0.24
    mesh.position.set(c.x + 0.5 + jitterX, elev + 0.025, c.z + 0.5 + jitterZ)
    mesh.rotation.y = h3 * Math.PI * 2
    const scale = 0.75 + h2 * 0.65
    mesh.scale.set(scale, 1, scale)

    group.add(mesh)
  }

  return group
}

/**
 * Ring-buffered dynamic battle aftermath decals (blood splatters, scorch marks, frost patches, impact craters, acid pools).
 * Enforces `maxDecals = 40` and excludes every mesh from GTAO/Bokeh G-buffers.
 */
export class CombatDecalPool {
  public readonly group = new THREE.Group()
  private entries: THREE.Mesh[] = []
  private readonly maxDecals: number

  constructor(maxDecals = 40) {
    this.maxDecals = Math.max(1, maxDecals)
    this.group.name = 'combatDecalsGroup'
    this.group.userData.skipPostGbufferSubtree = true
    this.group.userData.excludeFromPostGbuffer = true
  }

  public get count(): number {
    return this.entries.length
  }

  public stamp(worldX: number, worldZ: number, worldY: number, kind: CombatDecalKind, scale = 1.0): THREE.Mesh {
    while (this.entries.length >= this.maxDecals) {
      const oldest = this.entries.shift()
      if (oldest) {
        this.group.remove(oldest)
        disposeObject3D(oldest, new Set([getSharedDecalPlaneGeo()]))
      }
    }

    const mesh = new THREE.Mesh(getSharedDecalPlaneGeo(), createDecalMaterial(kind, 0.92))
    mesh.userData.excludeFromPostGbuffer = true
    mesh.renderOrder = 3
    const jitterAngle = deterministicHash(worldX, worldZ, this.entries.length + 11) * Math.PI * 2
    mesh.position.set(worldX, worldY + 0.036 + (this.entries.length % 5) * 0.001, worldZ)
    mesh.rotation.y = jitterAngle
    const s = Math.max(0.55, Math.min(2.6, scale))
    mesh.scale.set(s, 1, s)

    this.group.add(mesh)
    this.entries.push(mesh)
    return mesh
  }

  public clear(): void {
    const shared = new Set<unknown>([getSharedDecalPlaneGeo()])
    for (const m of this.entries) {
      this.group.remove(m)
      disposeObject3D(m, shared)
    }
    this.entries = []
  }

  public dispose(): void {
    this.clear()
  }
}
