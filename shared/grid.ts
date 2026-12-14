/** Tactical grid: walkability, movement cost, Dijkstra pathing and line of sight. */
import type { Entity, GridPoint, ObstacleType, SceneBlueprint } from './types.js'
import { DIFFICULT_TERRAIN } from './types.js'

export const SIGHT_BLOCKERS: ObstacleType[] = [
  'wall',
  'pillar',
  'tree',
  'statue',
  'bookshelf',
  'rock',
  'obelisk',
  'stalagmite',
  'barricade',
  'tent',
  'airlock_door',
  'iron_maiden',
  'warp_core',
  'ship_mast',
  'obsidian_spire',
  'frozen_relic',
  'ancient_menhir',
  'palm_tree',
  'shipwreck',
  'beach_shack',
  'wooden_watchtower',
  'camp_tent_pavilion',
  'server_mainframe',
  'frozen_pillar',
  'bramble_wall',
  'timber_post',
  'wardrobe',
  'potion_rack',
  'wine_rack',
]

export interface Grid {
  w: number
  d: number
  /** Movement cost to enter a cell. Infinity = blocked. */
  cost: Float32Array
  /** 1 if the cell blocks line of sight. */
  sight: Uint8Array
  /** Entity id occupying each cell ('' if none). */
  occupant: string[]
  /** Elevation tier per cell (0, 1, etc.). */
  heights?: number[]
  /** Set of cell indices that contain stairs. */
  stairs?: Set<number>
  /** Set of cell indices bridged by an active drawbridge / span at deck elevation. */
  bridged?: Set<number>
}

export const idx = (g: { w: number }, x: number, z: number) => z * g.w + x
export const inBounds = (g: { w: number; d: number }, x: number, z: number) => x >= 0 && z >= 0 && x < g.w && z < g.d

export interface GridOptions {
  entities?: Entity[]
  /** Entity ids that should not block (e.g. the mover itself). */
  ignore?: string[]
}

export function buildGrid(scene: SceneBlueprint, opts: GridOptions = {}): Grid {
  const w = scene.width
  const d = scene.depth
  const cost = new Float32Array(w * d).fill(1)
  const sight = new Uint8Array(w * d)
  const occupant: string[] = new Array(w * d).fill('')
  const stairs = new Set<number>()
  const bridged = new Set<number>()

  for (const o of scene.obstacles) {
    if (o.type === 'stairs' || o.type === 'rope_bridge' || o.type === 'climbable_ladder') {
      const ow = Math.max(1, o.w ?? 1)
      const od = Math.max(1, o.d ?? 1)
      for (let x = o.x; x < o.x + ow; x++) {
        for (let z = o.z; z < o.z + od; z++) {
          if (inBounds({ w, d }, x, z)) {
            stairs.add(z * w + x)
            cost[z * w + x] = 1
          }
        }
      }
      continue
    }
    if (o.type === 'archway' || o.type === 'ancient_root_arch' || o.type === 'sewer_grate') {
      const ow = Math.max(1, o.w ?? 1)
      const od = Math.max(1, o.d ?? 1)
      for (let x = o.x; x < o.x + ow; x++) {
        for (let z = o.z; z < o.z + od; z++) {
          if (inBounds({ w, d }, x, z)) {
            cost[z * w + x] = Math.min(cost[z * w + x], 1)
          }
        }
      }
      continue
    }

    const ow = Math.max(1, o.w ?? 1)
    const od = Math.max(1, o.d ?? 1)
    for (let x = o.x; x < o.x + ow; x++)
      for (let z = o.z; z < o.z + od; z++) {
        if (!inBounds({ w, d }, x, z)) continue
        const i = z * w + x
        if (DIFFICULT_TERRAIN.includes(o.type)) cost[i] = Math.max(cost[i], 2)
        else cost[i] = Infinity
        if (SIGHT_BLOCKERS.includes(o.type)) sight[i] = 1
      }
  }
  for (const it of scene.interactables) {
    if (it.hidden) continue
    const iw = Math.max(1, it.span?.w ?? 1)
    const id = Math.max(1, it.span?.d ?? 1)
    const isExtendedBridge = it.type === 'drawbridge' && (it.state === 'open' || it.state === 'active')
    const isBrokenWall = it.type === 'cracked_wall' && (it.state === 'open' || it.state === 'used')
    const isOpenDoor = it.type === 'door' && it.state === 'open'
    const isPassableType =
      it.type === 'corpse' ||
      it.type === 'sign' ||
      it.type === 'pressure_plate' ||
      it.type === 'hanging_chandelier' ||
      it.type === 'bear_trap' ||
      it.type === 'tripwire' ||
      it.type === 'arcane_mine' ||
      isOpenDoor ||
      isBrokenWall ||
      isExtendedBridge ||
      it.blocksMovement === false

    for (let cx = it.x; cx < it.x + iw; cx++) {
      for (let cz = it.z; cz < it.z + id; cz++) {
        if (!inBounds({ w, d }, cx, cz)) continue
        const ci = cz * w + cx
        if (isExtendedBridge) {
          bridged.add(ci)
          cost[ci] = 1
          continue
        }
        if (isPassableType && it.blocksMovement !== true) continue
        cost[ci] = Infinity
        if (
          (it.type === 'door' && it.state !== 'open') ||
          (it.type === 'cracked_wall' && it.state !== 'open' && it.state !== 'used')
        ) {
          sight[ci] = 1
        }
      }
    }
  }

  // 1. Sunken chasms, space void, and bottomless drops are impassable unless bridged or stairs
  if (scene.heights) {
    const hasElevatedShip = (scene.theme === 'ocean' || scene.theme === 'space' || scene.theme === 'sky') && scene.heights.some((h) => h >= 1)
    for (let i = 0; i < w * d; i++) {
      if ((scene.heights[i] < 0 || (hasElevatedShip && scene.heights[i] === 0)) && !stairs.has(i) && !bridged.has(i)) {
        cost[i] = Infinity
      }
    }
  }

  // 2. Hazardous liquid / deep water / molten lava surfaces are impassable unless bridged
  for (const s of scene.surfaces || []) {
    if (inBounds({ w, d }, s.x, s.z)) {
      const i = s.z * w + s.x
      if (bridged.has(i) || stairs.has(i)) continue
      if (s.type === 'water') {
        cost[i] = Infinity
      } else if (s.type === 'fire' && (scene.theme === 'volcano' || scene.theme === 'abyssal')) {
        cost[i] = Infinity
      } else if (s.type === 'oil' && Number.isFinite(cost[i])) {
        cost[i] = Math.max(cost[i], 2)
      }
    }
  }

  const ignore = new Set(opts.ignore ?? [])
  for (const e of opts.entities ?? []) {
    if (e.hp <= 0 || !inBounds({ w, d }, e.x, e.z)) continue
    occupant[e.z * w + e.x] = e.id
    if (!ignore.has(e.id)) cost[e.z * w + e.x] = Infinity
  }
  return { w, d, cost, sight, occupant, heights: scene.heights, stairs, bridged }
}

export function isWalkable(g: Grid, x: number, z: number): boolean {
  return inBounds(g, x, z) && Number.isFinite(g.cost[idx(g, x, z)])
}

const DIRS: [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
]

export interface PathField {
  dist: Float32Array
  prev: Int32Array
  start: GridPoint
}

/** Dijkstra flood from start; cells beyond maxCost stay Infinity. Diagonals may not cut blocked corners. */
export function flood(g: Grid, start: GridPoint, maxCost = Infinity): PathField {
  const n = g.w * g.d
  const dist = new Float32Array(n).fill(Infinity)
  const prev = new Int32Array(n).fill(-1)
  const s = idx(g, start.x, start.z)
  dist[s] = 0
  // Tiny binary heap of [cost, index]
  const heap: number[][] = [[0, s]]
  const push = (item: number[]) => {
    heap.push(item)
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heap[p][0] <= heap[i][0]) break
        ;[heap[p], heap[i]] = [heap[i], heap[p]]
      i = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let i = 0
      for (; ;) {
        const l = i * 2 + 1
        const r = l + 1
        let m = i
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r
        if (m === i) break
          ;[heap[m], heap[i]] = [heap[i], heap[m]]
        i = m
      }
    }
    return top
  }
  while (heap.length) {
    const [c, i] = pop()
    if (c > dist[i]) continue
    const x = i % g.w
    const z = (i / g.w) | 0
    for (const [dx, dz] of DIRS) {
      const nx = x + dx
      const nz = z + dz
      if (!inBounds(g, nx, nz)) continue
      const ni = idx(g, nx, nz)
      const step = g.cost[ni]
      if (!Number.isFinite(step)) continue
      if (dx !== 0 && dz !== 0) {
        if (!Number.isFinite(g.cost[idx(g, x + dx, z)]) || !Number.isFinite(g.cost[idx(g, x, z + dz)])) continue
      }
      // Stepping between different elevation tiers requires stairs (extended drawbridges rest flat at deck level 0)
      if (g.heights) {
        const h1 = g.bridged?.has(i) ? 0 : (g.heights[i] || 0)
        const h2 = g.bridged?.has(ni) ? 0 : (g.heights[ni] || 0)
        if (h1 !== h2) {
          if (dx !== 0 && dz !== 0) continue // Elevation changes must be cardinal (straight up/down stairs)
          const isStairStep = g.stairs ? (g.stairs.has(i) || g.stairs.has(ni)) : false
          if (!isStairStep) continue // Direct vertical cliff transition blocked without stairs
        }
      }
      const nc = c + step
      if (nc > maxCost || nc >= dist[ni]) continue
      dist[ni] = nc
      prev[ni] = i
      push([nc, ni])
    }
  }
  return { dist, prev, start }
}

export function pathTo(g: Grid, field: PathField, target: GridPoint): GridPoint[] | null {
  const t = idx(g, target.x, target.z)
  if (!Number.isFinite(field.dist[t])) return null
  const out: GridPoint[] = []
  let cur = t
  const s = idx(g, field.start.x, field.start.z)
  while (cur !== -1 && cur !== s) {
    out.push({ x: cur % g.w, z: (cur / g.w) | 0 })
    cur = field.prev[cur]
  }
  return out.reverse()
}

/** Bresenham line of sight between cell centres. Endpoints are not tested. */
export function lineOfSight(g: Grid, a: GridPoint, b: GridPoint): boolean {
  let x0 = a.x
  let z0 = a.z
  const x1 = b.x
  const z1 = b.z
  const dx = Math.abs(x1 - x0)
  const dz = Math.abs(z1 - z0)
  const sx = x0 < x1 ? 1 : -1
  const sz = z0 < z1 ? 1 : -1
  let err = dx - dz
  for (; ;) {
    if (x0 === x1 && z0 === z1) return true
    const e2 = err * 2
    if (e2 > -dz) {
      err -= dz
      x0 += sx
    }
    if (e2 < dx) {
      err += dx
      z0 += sz
    }
    if (x0 === x1 && z0 === z1) return true
    if (g.sight[idx(g, x0, z0)]) return false
  }
}

/** Nearest walkable cell to (x, z) via expanding rings. */
export function nearestFree(g: Grid, x: number, z: number, taken: Set<number> = new Set()): GridPoint | null {
  const cx = Math.min(g.w - 1, Math.max(0, Math.round(x)))
  const cz = Math.min(g.d - 1, Math.max(0, Math.round(z)))
  for (let r = 0; r < Math.max(g.w, g.d); r++) {
    for (let dx = -r; dx <= r; dx++)
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
        const nx = cx + dx
        const nz = cz + dz
        if (isWalkable(g, nx, nz) && !taken.has(idx(g, nx, nz))) return { x: nx, z: nz }
      }
  }
  return null
}

/** Free cells adjacent (Chebyshev 1) to a target, sorted by path cost from the field. */
export function adjacentReachable(g: Grid, field: PathField, target: GridPoint, range = 1): GridPoint[] {
  const out: { p: GridPoint; c: number }[] = []
  for (let dx = -range; dx <= range; dx++)
    for (let dz = -range; dz <= range; dz++) {
      if (dx === 0 && dz === 0) continue
      const x = target.x + dx
      const z = target.z + dz
      if (!inBounds(g, x, z)) continue
      const c = field.dist[idx(g, x, z)]
      if (Number.isFinite(c)) out.push({ p: { x, z }, c })
    }
  out.sort((a, b) => a.c - b.c)
  return out.map((o) => o.p)
}

