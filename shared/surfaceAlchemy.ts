/**
 * Elemental Surface Alchemy Matrix (BG3-inspired environmental chain reactions).
 * Pure, zero-DOM shared module used by both rules/puzzles and state application.
 */
import type { Condition, Entity, GridPoint, SceneBlueprint, SurfaceTile, SurfaceType } from './types.js'
import { attrMod, rollD20, rollDice, type Rng } from './dice.js'

export interface SurfaceChainDamage {
  targetId: string
  amount: number
  damageType: string
  condition?: Condition
  x: number
  z: number
  reason: string
}

export interface SurfaceBlastEvent {
  x: number
  z: number
  radius: number
  kind: 'fire' | 'lightning' | 'cold' | 'steam'
}

export interface SurfaceAlchemyResult {
  changedTiles: SurfaceTile[]
  chainDamage: SurfaceChainDamage[]
  blasts: SurfaceBlastEvent[]
  messages: string[]
}

function getLivingEntities(entities?: Record<string, Entity> | Entity[]): Entity[] {
  if (!entities) return []
  const list = Array.isArray(entities) ? entities : Object.values(entities)
  return list.filter((e) => e && e.hp > 0)
}

/** 8-neighbor BFS over matching existing surface tiles in `scene.surfaces`. */
export function collectConnectedSurface(
  scene: SceneBlueprint,
  seedX: number,
  seedZ: number,
  matchTypes: SurfaceType[],
  maxTiles = 28
): GridPoint[] {
  const surfaces = scene.surfaces || []
  const lookup = new Map<string, SurfaceTile>()
  for (const s of surfaces) {
    if (matchTypes.includes(s.type)) {
      lookup.set(`${s.x},${s.z}`, s)
    }
  }
  const seedKey = `${seedX},${seedZ}`
  if (!lookup.has(seedKey)) return []

  const visited = new Set<string>([seedKey])
  const queue: GridPoint[] = [{ x: seedX, z: seedZ }]
  const out: GridPoint[] = []

  while (queue.length > 0 && out.length < maxTiles) {
    const cur = queue.shift()!
    out.push(cur)
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue
        const nx = cur.x + dx
        const nz = cur.z + dz
        const nk = `${nx},${nz}`
        if (!visited.has(nk) && lookup.has(nk)) {
          visited.add(nk)
          queue.push({ x: nx, z: nz })
        }
      }
    }
  }
  return out
}

function setSurfaceTile(scene: SceneBlueprint, x: number, z: number, type: SurfaceType): SurfaceTile {
  if (!scene.surfaces) scene.surfaces = []
  const existing = scene.surfaces.find((s) => s.x === x && s.z === z)
  if (existing) {
    existing.type = type
    return existing
  }
  const tile: SurfaceTile = { x, z, type }
  scene.surfaces.push(tile)
  return tile
}

/**
 * Resolves spawning `incoming` surface across `(cx, cz)` within Chebyshev `radius`,
 * triggering connected surface chain reactions:
 * - oil + fire -> Inferno (2d6 fire + Burning on connected oil tiles -> fire)
 * - poison + fire -> Toxic Gas Detonation (2d6 fire on connected poison tiles -> fire)
 * - water / blood + electrified_water -> Electrified Water chain (1d8 lightning + DC 12 Resilience vs Stunned)
 * - water + fire -> Steam Cloud
 * - water / blood + ice -> Ice Sheet
 * - ice + fire -> Water
 * - steam + ice -> Water
 */
export function resolveSurfaceAlchemy(
  scene: SceneBlueprint,
  cx: number,
  cz: number,
  incoming: SurfaceType,
  radius = 0,
  entities?: Record<string, Entity> | Entity[],
  rng: Rng = Math.random
): SurfaceAlchemyResult {
  if (!scene.surfaces) scene.surfaces = []
  const res: SurfaceAlchemyResult = {
    changedTiles: [],
    chainDamage: [],
    blasts: [],
    messages: [],
  }

  const rad = Math.max(0, Math.min(4, Math.round(radius)))
  const rx = Math.round(cx)
  const rz = Math.round(cz)
  const living = getLivingEntities(entities)
  const damagedEntityIds = new Set<string>()
  const handledCoords = new Set<string>()
  const notedMessages = new Set<string>()
  const pushMsg = (msg: string) => {
    if (!notedMessages.has(msg)) {
      notedMessages.add(msg)
      res.messages.push(msg)
    }
  }

  const igniteConnected = (seedX: number, seedZ: number, poolType: 'oil' | 'poison') => {
    const cluster = collectConnectedSurface(scene, seedX, seedZ, [poolType])
    for (const pt of cluster) {
      handledCoords.add(`${pt.x},${pt.z}`)
      res.changedTiles.push(setSurfaceTile(scene, pt.x, pt.z, 'fire'))
    }
    res.blasts.push({ x: seedX, z: seedZ, radius: Math.max(1, rad + 1), kind: 'fire' })
    pushMsg(
      poolType === 'oil'
        ? `🔥💥 Oil slick ignites in a roaring inferno across ${cluster.length} tile${cluster.length > 1 ? 's' : ''}!`
        : `☠️💥 Toxic fumes detonate in a fiery blast across ${cluster.length} tile${cluster.length > 1 ? 's' : ''}!`
    )
    const coordSet = new Set(cluster.map((p) => `${p.x},${p.z}`))
    for (const ent of living) {
      if (damagedEntityIds.has(ent.id)) continue
      if (coordSet.has(`${ent.x},${ent.z}`)) {
        damagedEntityIds.add(ent.id)
        const dmg = rollDice('2d6', rng).total
        res.chainDamage.push({
          targetId: ent.id,
          amount: dmg,
          damageType: 'fire',
          condition: { id: 'burning', name: 'Burning', turns: 2 },
          x: ent.x,
          z: ent.z,
          reason: poolType === 'oil' ? 'Oil Inferno' : 'Poison Detonation',
        })
      }
    }
  }

  const electrifyConnected = (seedX: number, seedZ: number) => {
    const cluster = collectConnectedSurface(scene, seedX, seedZ, ['water', 'blood', 'electrified_water'])
    for (const pt of cluster) {
      handledCoords.add(`${pt.x},${pt.z}`)
      res.changedTiles.push(setSurfaceTile(scene, pt.x, pt.z, 'electrified_water'))
    }
    res.blasts.push({ x: seedX, z: seedZ, radius: Math.max(1, rad + 1), kind: 'lightning' })
    pushMsg(
      `⚡ Electrical current surges across ${cluster.length} wet tile${cluster.length > 1 ? 's' : ''}!`
    )
    const coordSet = new Set(cluster.map((p) => `${p.x},${p.z}`))
    for (const ent of living) {
      if (damagedEntityIds.has(ent.id)) continue
      if (coordSet.has(`${ent.x},${ent.z}`)) {
        damagedEntityIds.add(ent.id)
        const dmg = rollDice('1d8', rng).total
        const d20 = rollD20('none', rng)
        const saveTotal = d20.kept + attrMod(ent.attributes?.resilience ?? 10)
        const stunned = d20.kept !== 20 && (d20.kept === 1 || saveTotal < 12)
        res.chainDamage.push({
          targetId: ent.id,
          amount: dmg,
          damageType: 'lightning',
          ...(stunned ? { condition: { id: 'stunned', name: 'Stunned', turns: 1 } } : {}),
          x: ent.x,
          z: ent.z,
          reason: 'Electrified Water',
        })
      }
    }
  }

  for (let dz = -rad; dz <= rad; dz++) {
    for (let dx = -rad; dx <= rad; dx++) {
      const tx = rx + dx
      const tz = rz + dz
      if (tx < 1 || tz < 1 || tx >= scene.width - 1 || tz >= scene.depth - 1) continue
      const key = `${tx},${tz}`
      if (handledCoords.has(key)) continue

      const existing = scene.surfaces.find((s) => s.x === tx && s.z === tz)
      const prev = existing?.type

      if (prev && prev !== incoming) {
        if ((prev === 'oil' && incoming === 'fire') || (prev === 'fire' && incoming === 'oil')) {
          setSurfaceTile(scene, tx, tz, 'oil')
          igniteConnected(tx, tz, 'oil')
          continue
        }
        if ((prev === 'poison' && incoming === 'fire') || (prev === 'fire' && incoming === 'poison')) {
          setSurfaceTile(scene, tx, tz, 'poison')
          igniteConnected(tx, tz, 'poison')
          continue
        }
        if (
          ((prev === 'water' || prev === 'blood') && incoming === 'electrified_water') ||
          (prev === 'electrified_water' && (incoming === 'water' || incoming === 'blood'))
        ) {
          setSurfaceTile(scene, tx, tz, 'water')
          electrifyConnected(tx, tz)
          continue
        }
        if ((prev === 'water' && incoming === 'fire') || (prev === 'fire' && incoming === 'water')) {
          handledCoords.add(key)
          res.changedTiles.push(setSurfaceTile(scene, tx, tz, 'steam'))
          res.blasts.push({ x: tx, z: tz, radius: 1, kind: 'steam' })
          pushMsg('💨 Scalding steam erupts where fire meets water, obscuring sightlines!')
          continue
        }
        if (((prev === 'water' || prev === 'blood') && incoming === 'ice') || (prev === 'ice' && (incoming === 'water' || incoming === 'blood'))) {
          handledCoords.add(key)
          res.changedTiles.push(setSurfaceTile(scene, tx, tz, 'ice'))
          continue
        }
        if ((prev === 'ice' && incoming === 'fire') || (prev === 'fire' && incoming === 'ice')) {
          handledCoords.add(key)
          res.changedTiles.push(setSurfaceTile(scene, tx, tz, 'water'))
          continue
        }
        if (prev === 'steam' && incoming === 'ice') {
          handledCoords.add(key)
          res.changedTiles.push(setSurfaceTile(scene, tx, tz, 'water'))
          continue
        }
      }

      handledCoords.add(key)
      res.changedTiles.push(setSurfaceTile(scene, tx, tz, incoming))
    }
  }

  return res
}

/** Electrifies any connected `water` or `blood` surfaces touched by a lightning strike within radius. */
export function applyLightningToSurfaces(
  scene: SceneBlueprint,
  cx: number,
  cz: number,
  radius = 0,
  entities?: Record<string, Entity> | Entity[],
  rng: Rng = Math.random
): SurfaceAlchemyResult {
  const out: SurfaceAlchemyResult = {
    changedTiles: [],
    chainDamage: [],
    blasts: [],
    messages: [],
  }
  if (!scene.surfaces?.length) return out

  const rad = Math.max(0, Math.round(radius))
  const seenTargets = new Set<string>()
  const wetSeeds = scene.surfaces
    .filter(
      (s) =>
        (s.type === 'water' || s.type === 'blood') &&
        Math.max(Math.abs(s.x - cx), Math.abs(s.z - cz)) <= rad
    )
    .map((s) => ({ x: s.x, z: s.z }))

  for (const seed of wetSeeds) {
    const stillWet = scene.surfaces.find((s) => s.x === seed.x && s.z === seed.z && (s.type === 'water' || s.type === 'blood'))
    if (!stillWet) continue
    const r = resolveSurfaceAlchemy(scene, seed.x, seed.z, 'electrified_water', 0, entities, rng)
    out.changedTiles.push(...r.changedTiles)
    out.blasts.push(...r.blasts)
    for (const m of r.messages) {
      if (!out.messages.includes(m)) out.messages.push(m)
    }
    for (const dmg of r.chainDamage) {
      if (!seenTargets.has(dmg.targetId)) {
        seenTargets.add(dmg.targetId)
        out.chainDamage.push(dmg)
      }
    }
  }

  return out
}
