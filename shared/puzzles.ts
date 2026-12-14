/**
 * Deterministic Zelda / BG3 / Classic-D&D Puzzle Engine.
 *
 * Pure leaf module (imports only types, grid, dice) shared by sceneBuilder,
 * game state effects, Three.js beam/interactable rendering, AI DM sync, and App runtime.
 */
import type {
  Ability,
  Attribute,
  Condition,
  Entity,
  GridPoint,
  Interactable,
  Item,
  Obstacle,
  PuzzleArchetype,
  PuzzleClue,
  PuzzleReward,
  RollRecord,
  SceneBlueprint,
  ScenePuzzle,
  ScenePuzzleSpec,
  SurfaceType,
  Theme,
} from './types.js'
import { SIGHT_BLOCKERS, buildGrid, inBounds, isWalkable } from './grid.js'
import { Rng, attrMod, hashString, mulberry32, rollD20, rollDice } from './dice.js'
import { applyLightningToSurfaces, resolveSurfaceAlchemy } from './surfaceAlchemy.js'

export const RUNE_GLYPHS = ['SOL', 'LUNA', 'TERRA', 'VENTUS'] as const

const SIGHT_BLOCKER_SET = new Set<string>(SIGHT_BLOCKERS)

const HEAVY_PROP_OBSTACLES = new Set<string>([
  'crate',
  'barrel',
  'explosive_barrel',
  'rock',
  'boulder',
  'statue',
])

export function rotToDir(rot: number | undefined): { dx: number; dz: number; label: string } {
  const norm = (((rot ?? 0) % 360) + 360) % 360
  if (norm === 90) return { dx: 1, dz: 0, label: 'East' }
  if (norm === 180) return { dx: 0, dz: 1, label: 'South' }
  if (norm === 270) return { dx: -1, dz: 0, label: 'West' }
  return { dx: 0, dz: -1, label: 'North' }
}

/** Reflects an incoming cardinal beam vector off a 45° prism mirror. */
export function reflectMirrorDir(dx: number, dz: number, rot: number | undefined): { dx: number; dz: number } {
  const norm = (((rot ?? 0) % 180) + 180) % 180
  if (norm === 0) {
    // '\' diagonal mirror: N<->W, E<->S
    return { dx: dz, dz: dx }
  }
  // '/' diagonal mirror: N<->E, S<->W
  return { dx: -dz, dz: -dx }
}

export interface LightBeamSegment {
  fromX: number
  fromZ: number
  toX: number
  toZ: number
  color: string
  sourceId: string
}

export interface LightBeamResult {
  segments: LightBeamSegment[]
  litTargetIds: string[]
}

function beamColorForElement(element?: Interactable['element']): string {
  if (element === 'fire') return '#f97316'
  if (element === 'cold') return '#38bdf8'
  if (element === 'radiant') return '#fde047'
  return '#67e8f9'
}

/** Casts orthogonal/mirrored crystal light beams across the blueprint grid. */
export function computeLightBeams(scene: SceneBlueprint): LightBeamResult {
  const segments: LightBeamSegment[] = []
  const litTargets = new Set<string>()
  const w = scene.width
  const d = scene.depth

  const blockedCells = new Set<number>()
  for (const o of scene.obstacles) {
    if (!SIGHT_BLOCKER_SET.has(o.type)) continue
    const ow = Math.max(1, o.w ?? 1)
    const od = Math.max(1, o.d ?? 1)
    for (let x = o.x; x < o.x + ow; x++) {
      for (let z = o.z; z < o.z + od; z++) {
        if (inBounds({ w, d }, x, z)) blockedCells.add(z * w + x)
      }
    }
  }

  const byCell = new Map<number, Interactable[]>()
  for (const it of scene.interactables) {
    if (it.hidden) continue
    const iw = Math.max(1, it.span?.w ?? 1)
    const id = Math.max(1, it.span?.d ?? 1)
    for (let cx = it.x; cx < it.x + iw; cx++) {
      for (let cz = it.z; cz < it.z + id; cz++) {
        if (!inBounds({ w, d }, cx, cz)) continue
        const key = cz * w + cx
        const arr = byCell.get(key)
        if (arr) arr.push(it)
        else byCell.set(key, [it])
      }
    }
  }

  for (const beacon of scene.interactables) {
    if (beacon.hidden || beacon.type !== 'crystal_beacon') continue
    if (beacon.state === 'inactive' || beacon.state === 'closed') continue

    const color = beamColorForElement(beacon.element)
    let curX = beacon.x
    let curZ = beacon.z
    let { dx, dz } = rotToDir(beacon.rot)
    let bounces = 0
    const seenRays = new Set<string>()

    while (bounces <= 8) {
      const rayKey = `${curX},${curZ},${dx},${dz}`
      if (seenRays.has(rayKey)) break
      seenRays.add(rayKey)

      let segStartX = curX
      let segStartZ = curZ
      let nx = curX + dx
      let nz = curZ + dz
      let reflected = false

      while (inBounds({ w, d }, nx, nz)) {
        const key = nz * w + nx
        if (blockedCells.has(key)) {
          // Terminate cleanly just before solid geometry face
          segments.push({ fromX: segStartX, fromZ: segStartZ, toX: nx - dx * 0.4, toZ: nz - dz * 0.4, color, sourceId: beacon.id })
          break
        }

        const cellIts = byCell.get(key) || []
        const blocker = cellIts.find(
          (i) =>
            i.type === 'push_block' ||
            (i.type === 'door' && i.state !== 'open') ||
            (i.type === 'cracked_wall' && i.state !== 'open' && i.state !== 'used')
        )
        if (blocker) {
          segments.push({ fromX: segStartX, fromZ: segStartZ, toX: nx - dx * 0.35, toZ: nz - dz * 0.35, color, sourceId: beacon.id })
          break
        }

        const receiver = cellIts.find(
          (i) => i.id !== beacon.id && (i.type === 'keyhole_pedestal' || i.type === 'crystal_beacon')
        )
        if (receiver) {
          litTargets.add(receiver.id)
          segments.push({ fromX: segStartX, fromZ: segStartZ, toX: nx, toZ: nz, color, sourceId: beacon.id })
          break
        }

        const mirror = cellIts.find((i) => i.type === 'mirror_prism')
        if (mirror) {
          segments.push({ fromX: segStartX, fromZ: segStartZ, toX: nx, toZ: nz, color, sourceId: beacon.id })
          const nextDir = reflectMirrorDir(dx, dz, mirror.rot)
          dx = nextDir.dx
          dz = nextDir.dz
          curX = nx
          curZ = nz
          bounces += 1
          reflected = true
          break
        }

        nx += dx
        nz += dz
      }

      if (!reflected) {
        if (!inBounds({ w, d }, nx, nz)) {
          segments.push({
            fromX: segStartX,
            fromZ: segStartZ,
            toX: nx - dx * 0.5,
            toZ: nz - dz * 0.5,
            color,
            sourceId: beacon.id,
          })
        }
        break
      }
    }
  }

  return { segments, litTargetIds: Array.from(litTargets) }
}

function toEntityList(entities?: Record<string, Entity> | Entity[]): Entity[] {
  if (!entities) return []
  return Array.isArray(entities) ? entities : Object.values(entities)
}

/** True if a living character, push_block, or heavy barrel/crate depresses tile (x, z). */
export function isTileWeighted(
  scene: SceneBlueprint,
  entities: Record<string, Entity> | Entity[] | undefined,
  x: number,
  z: number
): boolean {
  const entList = toEntityList(entities)
  if (entList.some((e) => e.hp > 0 && e.x === x && e.z === z)) return true
  if (
    scene.interactables.some(
      (it) =>
        !it.hidden &&
        it.type === 'push_block' &&
        x >= it.x &&
        x < it.x + Math.max(1, it.span?.w ?? 1) &&
        z >= it.z &&
        z < it.z + Math.max(1, it.span?.d ?? 1)
    )
  ) {
    return true
  }
  if (
    scene.obstacles.some(
      (o) =>
        HEAVY_PROP_OBSTACLES.has(o.type) &&
        x >= o.x &&
        x < o.x + Math.max(1, o.w ?? 1) &&
        z >= o.z &&
        z < o.z + Math.max(1, o.d ?? 1)
    )
  ) {
    return true
  }
  return false
}

/** Removes matching surface tiles (and sunken water obstacles/chasm floor if draining water). */
export function drainSurfaceArea(
  scene: SceneBlueprint,
  surface: SurfaceType = 'water',
  region?: { x: number; z: number; radius?: number }
): number {
  let cleared = 0
  const inArea = (tx: number, tz: number) => {
    if (!region || typeof region.radius !== 'number') return true
    return Math.max(Math.abs(tx - region.x), Math.abs(tz - region.z)) <= region.radius
  }

  if (scene.surfaces?.length) {
    const kept: typeof scene.surfaces = []
    for (const s of scene.surfaces) {
      if (s.type === surface && inArea(s.x, s.z)) {
        cleared += 1
        if (surface === 'water' && scene.heights) {
          const i = s.z * scene.width + s.x
          if (i >= 0 && i < scene.heights.length && scene.heights[i] < 0) {
            scene.heights[i] = 0
          }
        }
      } else {
        kept.push(s)
      }
    }
    scene.surfaces = kept
  }

  if (surface === 'water') {
    const keptObs: Obstacle[] = []
    for (const o of scene.obstacles) {
      if (o.type === 'water' && inArea(o.x, o.z)) {
        cleared += 1
        if (scene.heights) {
          const ow = Math.max(1, o.w ?? 1)
          const od = Math.max(1, o.d ?? 1)
          for (let ox = o.x; ox < o.x + ow; ox++) {
            for (let oz = o.z; oz < o.z + od; oz++) {
              if (inBounds({ w: scene.width, d: scene.depth }, ox, oz)) {
                const i = oz * scene.width + ox
                if (scene.heights[i] < 0) scene.heights[i] = 0
              }
            }
          }
        }
      } else {
        keptObs.push(o)
      }
    }
    scene.obstacles = keptObs
  }

  return cleared
}

export interface PuzzleEvaluationResult {
  changed: boolean
  solvedIds: string[]
  unlockedExits: string[]
  messages: string[]
  xpEarned: number
  goldEarned: number
  itemsEarned: Item[]
}

export function applyPuzzleReward(
  scene: SceneBlueprint,
  reward: PuzzleReward,
  puzzleId: string,
  out: Pick<PuzzleEvaluationResult, 'unlockedExits' | 'messages' | 'xpEarned' | 'goldEarned' | 'itemsEarned'>
) {
  switch (reward.kind) {
    case 'unlock_interactable': {
      const target = scene.interactables.find((i) => i.id === reward.targetId)
      if (!target) break
      target.hidden = false
      target.blocksMovement = false
      if (target.type === 'door') {
        target.state = 'open'
        out.messages.push(`The sealed ${target.name} unlocks and swings open!`)
      } else if (target.type === 'chest') {
        target.state = 'closed'
        out.messages.push(`The ${target.name} clicks unlocked!`)
      } else {
        target.state = 'active'
        out.messages.push(`${target.name} awakens.`)
      }
      break
    }
    case 'unlock_exit': {
      for (const ex of scene.exits) {
        if ((reward.targetId && ex.id === reward.targetId) || ex.unlockedByPuzzleId === puzzleId) {
          if (ex.locked) {
            ex.locked = false
            delete ex.lockReason
            out.unlockedExits.push(ex.label)
            out.messages.push(`Exit unlocked: ${ex.label}!`)
          }
        }
      }
      break
    }
    case 'extend_bridge': {
      const bridges = scene.interactables.filter(
        (i) => i.type === 'drawbridge' && (!reward.targetId || i.id === reward.targetId)
      )
      for (const br of bridges) {
        br.hidden = false
        br.state = 'open'
        br.blocksMovement = false
        out.messages.push(`${br.name} slams into place, spanning the gap!`)
      }
      break
    }
    case 'drain_surface': {
      const drained = drainSurfaceArea(scene, reward.surface || 'water')
      if (drained > 0) {
        out.messages.push(`Sluice gates grind open — floodwaters drain away, exposing firm stone footing!`)
      }
      break
    }
    case 'clear_obstacle': {
      const wall = scene.interactables.find((i) => i.id === reward.targetId)
      if (wall) {
        wall.state = 'open'
        wall.blocksMovement = false
        out.messages.push(`${wall.name} collapses into passable rubble!`)
      }
      break
    }
    case 'reveal_interactable': {
      const target = scene.interactables.find((i) => i.id === reward.targetId)
      if (target) {
        target.hidden = false
        if (target.type === 'chest' && target.state === 'locked') target.state = 'closed'
        out.messages.push(`Hidden chamber fixture revealed: ${target.name}!`)
      }
      break
    }
    case 'award_xp': {
      if ((reward.amount ?? 0) > 0) out.xpEarned += reward.amount!
      break
    }
    case 'give_gold': {
      if ((reward.amount ?? 0) > 0) out.goldEarned += reward.amount!
      break
    }
    case 'give_item': {
      if (reward.item) out.itemsEarned.push(reward.item)
      break
    }
  }
}

function nodeMatchesExpectedSymbol(it: Interactable): boolean {
  if (it.targetValue === undefined) return it.state === 'active'
  if (typeof it.targetValue === 'number') {
    return it.rot === it.targetValue || Number(it.value) === it.targetValue
  }
  return String(it.value ?? '').toUpperCase() === String(it.targetValue).toUpperCase()
}

/**
 * Deterministically evaluates dynamic pressure plates, crystal light beams,
 * and every ScenePuzzle on `scene`, applying structural rewards cleanly.
 */
export function evaluatePuzzles(
  scene: SceneBlueprint,
  entities?: Record<string, Entity> | Entity[]
): PuzzleEvaluationResult {
  const res: PuzzleEvaluationResult = {
    changed: false,
    solvedIds: [],
    unlockedExits: [],
    messages: [],
    xpEarned: 0,
    goldEarned: 0,
    itemsEarned: [],
  }
  const entList = toEntityList(entities)
  const puzzles = scene.puzzles || []
  const puzzleById = new Map(puzzles.map((p) => [p.id, p]))

  // 1. Update light beams and crystal receivers
  const beams = computeLightBeams(scene)
  const litSet = new Set(beams.litTargetIds)
  for (const it of scene.interactables) {
    if (it.hidden) continue
    const parent = it.puzzleId ? puzzleById.get(it.puzzleId) : undefined
    if (it.type === 'pressure_plate') {
      if (parent?.status === 'solved') continue
      const weighted = isTileWeighted(scene, entList, it.x, it.z)
      const nextState = weighted ? 'active' : 'inactive'
      if (it.state !== nextState) {
        it.state = nextState
        res.changed = true
      }
    } else if (it.type === 'keyhole_pedestal' && parent?.archetype === 'light_beam') {
      if (parent.status === 'solved') continue
      const nextState = litSet.has(it.id) ? 'active' : 'inactive'
      if (it.state !== nextState) {
        it.state = nextState
        res.changed = true
      }
    }
  }

  // 2. Evaluate each puzzle state
  for (const puzzle of puzzles) {
    if (puzzle.status === 'solved' || puzzle.status === 'failed') continue
    const nodes = puzzle.nodeIds
      .map((id) => scene.interactables.find((i) => i.id === id))
      .filter((i): i is Interactable => Boolean(i))

    let solved = false
    let partial = false

    switch (puzzle.archetype) {
      case 'weight_plates': {
        const plates = nodes.filter((n) => n.type === 'pressure_plate')
        if (plates.length > 0) {
          const activeCount = plates.filter((p) => p.state === 'active').length
          solved = activeCount === plates.length
          partial = activeCount > 0 && !solved
        }
        break
      }
      case 'light_beam': {
        const receivers = nodes.filter((n) => n.type === 'keyhole_pedestal')
        const targets = receivers.length > 0 ? receivers : nodes.slice(-1)
        if (targets.length > 0) {
          const litCount = targets.filter((t) => litSet.has(t.id) || t.state === 'active').length
          solved = litCount === targets.length
          partial = litCount > 0 && !solved
        }
        break
      }
      case 'elemental_braziers': {
        const braziers = nodes.filter((n) => n.type === 'brazier')
        if (braziers.length > 0) {
          const litCount = braziers.filter((b) =>
            b.targetValue ? String(b.state) === String(b.targetValue) : b.state === 'lit' || b.state === 'active'
          ).length
          solved = litCount === braziers.length
          partial = litCount > 0 && !solved
        }
        break
      }
      case 'water_sluice': {
        const valves = nodes.filter((n) => n.type === 'sluice_valve')
        if (valves.length > 0) {
          const openCount = valves.filter((v) => v.state === 'open' || v.state === 'active').length
          solved = openCount === valves.length
          partial = openCount > 0 && !solved
        }
        break
      }
      case 'symbol_sequence': {
        const pillars = nodes.filter((n) => n.type === 'rune_pillar')
        if (pillars.length > 0) {
          const matchCount = pillars.filter(nodeMatchesExpectedSymbol).length
          solved = matchCount === pillars.length
          partial = matchCount > 0 && !solved
        }
        break
      }
      case 'chime_melody': {
        const exp = puzzle.expectedOrder || []
        const ent = puzzle.enteredOrder || []
        if (exp.length > 0) {
          solved = ent.length === exp.length && exp.every((id, idx) => id === ent[idx])
          partial = ent.length > 0 && !solved
        }
        break
      }
      case 'secret_breach': {
        const breaches = nodes.filter((n) => n.type === 'cracked_wall' || n.type === 'lever' || n.type === 'keyhole_pedestal')
        if (breaches.length > 0) {
          const doneCount = breaches.filter((b) => b.state === 'open' || b.state === 'used' || b.state === 'active').length
          solved = doneCount === breaches.length
          partial = doneCount > 0 && !solved
        }
        break
      }
      case 'ranged_drawbridge': {
        const triggers = nodes.filter((n) => n.type === 'lever' || n.type === 'chime_bell' || n.type === 'crystal_beacon')
        const bridges = nodes.filter((n) => n.type === 'drawbridge')
        const bridgeDown = bridges.some((b) => b.state === 'open' || b.state === 'active')
        const triggersDone = triggers.length > 0 && triggers.every((t) => t.state === 'active' || t.state === 'open' || t.state === 'lit')
        solved = bridgeDown || triggersDone
        partial = triggers.some((t) => t.state === 'active' || t.state === 'open' || t.state === 'lit') && !solved
        break
      }
    }

    if (partial && puzzle.status === 'unsolved') {
      puzzle.status = 'in_progress'
      res.changed = true
    }

    if (solved) {
      puzzle.status = 'solved'
      res.changed = true
      res.solvedIds.push(puzzle.id)
      res.messages.push(`✨ Puzzle Solved: ${puzzle.title}!`)
      // Latch nodes cleanly so stepping off won't lock players out after completion
      for (const n of nodes) {
        if (n.type === 'pressure_plate' || n.type === 'keyhole_pedestal' || n.type === 'rune_pillar') {
          n.state = 'active'
        } else if (n.type === 'drawbridge') {
          n.state = 'open'
          n.blocksMovement = false
        }
      }
      for (const reward of puzzle.rewards) {
        applyPuzzleReward(scene, reward, puzzle.id, res)
      }
    }
  }

  return res
}

export interface PushBlockResult {
  moved: boolean
  fromX: number
  fromZ: number
  x: number
  z: number
  message: string
  evaluation?: PuzzleEvaluationResult
}

/** Pushes a heavy `push_block` 1 tile away from `moverPos`, testing collisions & evaluating pressure plates. */
export function pushBlockAction(
  scene: SceneBlueprint,
  entities: Record<string, Entity> | Entity[],
  blockId: string,
  moverPos: GridPoint
): PushBlockResult {
  const block = scene.interactables.find((i) => i.id === blockId && i.type === 'push_block')
  if (!block) {
    return { moved: false, fromX: moverPos.x, fromZ: moverPos.z, x: moverPos.x, z: moverPos.z, message: 'No movable block found.' }
  }

  const fromX = block.x
  const fromZ = block.z
  const rawDx = block.x - moverPos.x
  const rawDz = block.z - moverPos.z
  const candidates: [number, number][] = []
  if (Math.abs(rawDx) >= Math.abs(rawDz)) {
    if (rawDx !== 0) candidates.push([Math.sign(rawDx), 0])
    if (rawDz !== 0) candidates.push([0, Math.sign(rawDz)])
  } else {
    if (rawDz !== 0) candidates.push([0, Math.sign(rawDz)])
    if (rawDx !== 0) candidates.push([Math.sign(rawDx), 0])
  }
  if (candidates.length === 0) {
    candidates.push([1, 0], [-1, 0], [0, 1], [0, -1])
  }

  const entList = toEntityList(entities)
  const grid = buildGrid(scene, { entities: entList })
  const fromElev = scene.heights?.[fromZ * scene.width + fromX] ?? 0

  for (const [dx, dz] of candidates) {
    const tx = fromX + dx
    const tz = fromZ + dz
    if (!inBounds(grid, tx, tz)) continue
    if (!isWalkable(grid, tx, tz)) continue
    const toElev = scene.heights?.[tz * scene.width + tx] ?? 0
    if (toElev !== fromElev) continue
    // Prevent stacking on top of non-plate interactables
    const blockerIt = scene.interactables.find(
      (i) =>
        !i.hidden &&
        i.id !== block.id &&
        i.type !== 'pressure_plate' &&
        tx >= i.x &&
        tx < i.x + Math.max(1, i.span?.w ?? 1) &&
        tz >= i.z &&
        tz < i.z + Math.max(1, i.span?.d ?? 1)
    )
    if (blockerIt) continue

    block.x = tx
    block.z = tz
    block.state = 'used'
    const evaluation = evaluatePuzzles(scene, entList)
    const landedPlate = scene.interactables.some((i) => !i.hidden && i.type === 'pressure_plate' && i.x === tx && i.z === tz)
    const msg = landedPlate
      ? `You heave the ${block.name} onto the pressure plate at (${tx}, ${tz}) — a heavy mechanical click echoes!`
      : `You slide the ${block.name} to (${tx}, ${tz}).`
    return { moved: true, fromX, fromZ, x: tx, z: tz, message: msg, evaluation }
  }

  return {
    moved: false,
    fromX,
    fromZ,
    x: fromX,
    z: fromZ,
    message: `The ${block.name} cannot slide further in that direction — its path is blocked.`,
  }
}

export interface InteractNodeResult {
  handled: boolean
  changed: boolean
  message: string
  discoveredClues: PuzzleClue[]
  consumedItemName?: string
  evaluation?: PuzzleEvaluationResult
}

/**
 * Deterministic puzzle interaction when a party member clicks/interacts with an interactable.
 * Returns `handled: false` for narrative/roleplay fixtures that still belong to normal DM flow.
 */
export function interactPuzzleNode(
  scene: SceneBlueprint,
  entities: Record<string, Entity> | Entity[],
  actor: Entity,
  interactableId: string,
  inventory: Item[] = []
): InteractNodeResult {
  const it = scene.interactables.find((i) => i.id === interactableId)
  if (!it) {
    return { handled: false, changed: false, message: 'Nothing found there.', discoveredClues: [] }
  }

  const puzzles = scene.puzzles || []
  const parent = it.puzzleId ? puzzles.find((p) => p.id === it.puzzleId) : undefined
  const discoveredClues: PuzzleClue[] = []
  for (const p of puzzles) {
    for (const c of p.clues) {
      if (c.sourceInteractableId === it.id && !c.revealed) {
        c.revealed = true
        discoveredClues.push(c)
      }
    }
  }

  switch (it.type) {
    case 'push_block': {
      const pushed = pushBlockAction(scene, entities, it.id, { x: actor.x, z: actor.z })
      return {
        handled: true,
        changed: pushed.moved,
        message: pushed.message,
        discoveredClues,
        evaluation: pushed.evaluation,
      }
    }
    case 'pressure_plate': {
      const evaluation = evaluatePuzzles(scene, entities)
      const msg =
        it.state === 'active'
          ? `${it.name} is depressed beneath weight (${actor.x === it.x && actor.z === it.z ? actor.name : 'weighted'}).`
          : `${it.name} sits slightly proud of the floor — heavy weight will depress it.`
      return { handled: true, changed: evaluation.changed, message: msg, discoveredClues, evaluation }
    }
    case 'mirror_prism': {
      const nextRot = ((((it.rot ?? 0) + 90) % 360) as 0 | 90 | 180 | 270)
      it.rot = nextRot
      it.state = 'active'
      const orientation = nextRot % 180 === 0 ? 'NW-SE (\\)' : 'NE-SW (/)'
      const evaluation = evaluatePuzzles(scene, entities)
      return {
        handled: true,
        changed: true,
        message: `You pivot ${it.name} to ${orientation} orientation (${nextRot}°).`,
        discoveredClues,
        evaluation,
      }
    }
    case 'crystal_beacon': {
      const nextRot = ((((it.rot ?? 0) + 90) % 360) as 0 | 90 | 180 | 270)
      it.rot = nextRot
      it.state = 'active'
      const dir = rotToDir(nextRot).label
      const evaluation = evaluatePuzzles(scene, entities)
      return {
        handled: true,
        changed: true,
        message: `You align ${it.name} to project its beam ${dir} (${nextRot}°).`,
        discoveredClues,
        evaluation,
      }
    }
    case 'rune_pillar': {
      const nextRot = ((((it.rot ?? 0) + 90) % 360) as 0 | 90 | 180 | 270)
      it.rot = nextRot
      const glyphIdx = Math.floor(nextRot / 90) % RUNE_GLYPHS.length
      it.value = RUNE_GLYPHS[glyphIdx]
      it.state = nodeMatchesExpectedSymbol(it) ? 'active' : 'inactive'
      const evaluation = evaluatePuzzles(scene, entities)
      return {
        handled: true,
        changed: true,
        message: `You turn ${it.name} with a low stone grind to face ${RUNE_GLYPHS[glyphIdx]} (${nextRot}°).`,
        discoveredClues,
        evaluation,
      }
    }
    case 'chime_bell': {
      if (parent && parent.archetype === 'chime_melody') {
        if (parent.status === 'solved') {
          return {
            handled: true,
            changed: false,
            message: `${it.name} chimes with lingering resonance; its lock is already undone.`,
            discoveredClues,
          }
        }
        const entered = [...(parent.enteredOrder || []), it.id]
        const stepIdx = entered.length - 1
        const expected = parent.expectedOrder || []
        if (expected.length > 0 && expected[stepIdx] !== it.id) {
          parent.enteredOrder = []
          parent.attempts = (parent.attempts ?? 0) + 1
          for (const id of parent.nodeIds) {
            const bell = scene.interactables.find((i) => i.id === id && i.type === 'chime_bell')
            if (bell) bell.state = 'inactive'
          }
          return {
            handled: true,
            changed: true,
            message: `You strike ${it.name}, but a dissonant chord echoes and the chime sequence resets!`,
            discoveredClues,
          }
        }
        parent.enteredOrder = entered
        it.state = 'active'
        const evaluation = evaluatePuzzles(scene, entities)
        return {
          handled: true,
          changed: true,
          message: `You strike ${it.name} (${it.value ?? stepIdx + 1}) — pure resonance fills the chamber (${entered.length}/${expected.length || entered.length}).`,
          discoveredClues,
          evaluation,
        }
      }
      it.state = it.state === 'active' ? 'inactive' : 'active'
      const evaluation = evaluatePuzzles(scene, entities)
      return {
        handled: true,
        changed: true,
        message: `You strike ${it.name}, sending a clear tone ringing across the chamber.`,
        discoveredClues,
        evaluation,
      }
    }
    case 'sluice_valve': {
      it.state = it.state === 'open' || it.state === 'active' ? 'closed' : 'open'
      const evaluation = evaluatePuzzles(scene, entities)
      return {
        handled: true,
        changed: true,
        message:
          it.state === 'open'
            ? `You crank ${it.name} open with a groan of ancient ironworm gears!`
            : `You heave ${it.name} shut.`,
        discoveredClues,
        evaluation,
      }
    }
    case 'brazier': {
      if (parent || it.puzzleId || it.targetValue !== undefined) {
        it.state = it.state === 'lit' ? 'unlit' : 'lit'
        const evaluation = evaluatePuzzles(scene, entities)
        return {
          handled: true,
          changed: true,
          message:
            it.state === 'lit'
              ? `Using sparks and tinder, you kindle ${it.name} into bright flame!`
              : `You douse the flames of ${it.name}.`,
          discoveredClues,
          evaluation,
        }
      }
      return { handled: false, changed: discoveredClues.length > 0, message: '', discoveredClues }
    }
    case 'keyhole_pedestal': {
      if (parent?.archetype === 'light_beam') {
        const isLit = it.state === 'active'
        return {
          handled: true,
          changed: false,
          message: isLit
            ? `${it.name} glows warmly with refracted crystal light.`
            : `${it.name} sits dark — align the prism mirrors so the crystal beam strikes its lens.`,
          discoveredClues,
        }
      }
      const reqName = it.value ? String(it.value).toLowerCase() : ''
      const keyItem = inventory.find(
        (item) =>
          item.quantity > 0 &&
          (reqName ? item.name.toLowerCase().includes(reqName) : /key|crest|sigil|tablet|relic/i.test(item.name))
      )
      if (it.state === 'active') {
        return { handled: true, changed: false, message: `${it.name} already holds its socketed key.`, discoveredClues }
      }
      if (!keyItem) {
        return {
          handled: true,
          changed: false,
          message: `${it.name} awaits ${it.value ? `the ${it.value}` : 'a matching key or crest'} to fit its carved recess.`,
          discoveredClues,
        }
      }
      it.state = 'active'
      const evaluation = evaluatePuzzles(scene, entities)
      return {
        handled: true,
        changed: true,
        message: `You fit ${keyItem.name} into ${it.name} — tumblers slam home!`,
        discoveredClues,
        consumedItemName: keyItem.name,
        evaluation,
      }
    }
    case 'cracked_wall': {
      if (it.state === 'open' || it.state === 'used') {
        return { handled: true, changed: false, message: `The breached ${it.name} now stands open to traverse.`, discoveredClues }
      }
      return {
        handled: true,
        changed: discoveredClues.length > 0,
        message: `${it.name} is scored with deep structural fissures. Strike it with Bludgeoning/Force damage, Shove, or ignite an explosive barrel beside it!`,
        discoveredClues,
      }
    }
    case 'drawbridge': {
      if (it.state === 'open' || it.state === 'active') {
        return { handled: true, changed: false, message: `${it.name} is lowered and safe to cross.`, discoveredClues }
      }
      return {
        handled: true,
        changed: discoveredClues.length > 0,
        message: `${it.name} is raised on heavy counterweights. Activate or shoot its winch lever or chime to lower the span!`,
        discoveredClues,
      }
    }
    case 'lever': {
      if (parent || it.puzzleId) {
        it.state = it.state === 'active' ? 'inactive' : 'active'
        const evaluation = evaluatePuzzles(scene, entities)
        return {
          handled: true,
          changed: true,
          message: `You throw ${it.name} (${it.state === 'active' ? 'engaged' : 'reset'}) — chains clank through the stonework!`,
          discoveredClues,
          evaluation,
        }
      }
      return { handled: false, changed: discoveredClues.length > 0, message: '', discoveredClues }
    }
    default: {
      if (discoveredClues.length > 0) {
        return {
          handled: true,
          changed: true,
          message: `Examining ${it.name} reveals a clue: "${discoveredClues[0].text}"`,
          discoveredClues,
        }
      }
      return { handled: false, changed: false, message: '', discoveredClues: [] }
    }
  }
}

export interface StepTriggerResult {
  triggered: boolean
  damageTaken: { targetId: string; amount: number; damageType: string }[]
  rolls: RollRecord[]
  messages: string[]
  evaluation?: PuzzleEvaluationResult
}

/** Resolves pressure plates and spike grates whenever an entity steps onto a tile. */
export function resolveStepTriggers(
  scene: SceneBlueprint,
  entities: Record<string, Entity> | Entity[],
  actor: Entity,
  point: GridPoint,
  rng: Rng = Math.random
): StepTriggerResult {
  const out: StepTriggerResult = { triggered: false, damageTaken: [], rolls: [], messages: [] }

  // 1. Check pressure plate depress / release
  const evaluation = evaluatePuzzles(scene, entities)
  if (evaluation.changed) {
    out.triggered = true
    out.evaluation = evaluation
    const plate = scene.interactables.find((i) => !i.hidden && i.type === 'pressure_plate' && i.x === point.x && i.z === point.z)
    if (plate) {
      out.messages.push(`${actor.name} steps onto ${plate.name} — heavy stonework shifts!`)
    }
    out.messages.push(...evaluation.messages)
  }

  // 2. Check spike_grate hazard tile
  const spike = scene.obstacles.find(
    (o) =>
      o.type === 'spike_grate' &&
      point.x >= o.x &&
      point.x < o.x + Math.max(1, o.w ?? 1) &&
      point.z >= o.z &&
      point.z < o.z + Math.max(1, o.d ?? 1)
  )
  if (spike) {
    out.triggered = true
    const dc = 12
    const agiMod = attrMod(actor.attributes.agility)
    const { dice, kept } = rollD20('none', rng)
    const total = kept + agiMod
    const success = total >= dc
    out.rolls.push({
      kind: 'save',
      label: 'Spike Grate Trap (Agility)',
      actorName: actor.name,
      dice,
      sides: 20,
      modifier: agiMod,
      total,
      dc,
      success,
    })
    if (success) {
      out.messages.push(`${actor.name} leaps deftly past snapping floor spikes (${total} vs DC ${dc})!`)
    } else {
      const dmg = rollDice('1d6', rng).total
      out.damageTaken.push({ targetId: actor.id, amount: dmg, damageType: 'piercing' })
      out.messages.push(`Iron spikes erupt beneath ${actor.name} (${total} vs DC ${dc}) for ${dmg} piercing damage!`)
    }
  }

  // 3. Armed traps (bear_trap, tripwire, arcane_mine)
  for (const it of scene.interactables) {
    if (it.x !== point.x || it.z !== point.z || it.state === 'used' || it.triggered) continue
    if (it.type !== 'bear_trap' && it.type !== 'tripwire' && it.type !== 'arcane_mine') continue

    out.triggered = true
    it.hidden = false
    it.spotted = true
    it.state = 'used'
    it.triggered = true

    if (it.type === 'bear_trap') {
      const dmg = rollDice('2d6', rng).total
      out.damageTaken.push({ targetId: actor.id, amount: dmg, damageType: 'piercing' })
      const rooted = { id: 'rooted' as const, name: 'Pinned', turns: 1 }
      if (!actor.conditions.some((c) => c.id === 'rooted')) {
        actor.conditions.push(rooted)
      }
      out.messages.push(`🪤 **SNAP!** ${actor.name} steps into ${it.name}, taking ${dmg} piercing damage and becoming Pinned!`)
    } else if (it.type === 'tripwire') {
      const dc = it.trapDC ?? 12
      const agiMod = attrMod(actor.attributes.agility)
      const { dice, kept } = rollD20('none', rng)
      const total = kept + agiMod
      const saved = total >= dc
      out.rolls.push({
        kind: 'save',
        label: `${it.name} (Agility)`,
        actorName: actor.name,
        dice,
        sides: 20,
        modifier: agiMod,
        total,
        dc,
        success: saved,
      })
      const baseDmg = rollDice('2d4', rng).total
      const dmg = saved ? Math.floor(baseDmg / 2) : baseDmg
      out.damageTaken.push({ targetId: actor.id, amount: dmg, damageType: 'piercing' })
      if (!saved && !actor.conditions.some((c) => c.id === 'prone')) {
        actor.conditions.push({ id: 'prone', name: 'Prone', turns: 1 })
      }
      out.messages.push(
        saved
          ? `⚡ ${actor.name} catches the ${it.name} dart volley mid-stride (${total} vs DC ${dc}) for ${dmg} piercing damage.`
          : `💥 **TRIPWIRE SPRUNG!** ${actor.name} is tripped Prone (${total} vs DC ${dc}) for ${dmg} piercing damage!`
      )
    } else if (it.type === 'arcane_mine') {
      const dmg = rollDice('2d6', rng).total
      const entList = Array.isArray(entities) ? entities : Object.values(entities)
      for (const ent of entList) {
        if (ent && ent.hp > 0 && Math.max(Math.abs(ent.x - point.x), Math.abs(ent.z - point.z)) <= 1) {
          out.damageTaken.push({ targetId: ent.id, amount: dmg, damageType: 'force' })
        }
      }
      out.messages.push(`🔮💥 **ARCANE MINE DETONATES!** ${it.name} erupts in a shockwave for ${dmg} force damage!`)
    }
  }

  return out
}

export interface AbilityEnvironmentResult {
  triggered: boolean
  messages: string[]
  spawnedSurfaces: { x: number; z: number; surface: SurfaceType; radius?: number }[]
  blastAreaDamage?: { x: number; z: number; radius: number; amount: number; damageType: string }
  directDamage?: { targetId: string; amount: number; damageType: string; condition?: Condition }[]
  lootGold?: number
  lootItems?: Item[]
  evaluation?: PuzzleEvaluationResult
}

/**
 * Zelda / BG3 environmental reactivity: casts/strikes against map tiles, obstacles,
 * and puzzle interactables (ignite braziers, freeze water, melt ice/pillars, blow barrels, shoot distant levers/bells).
 */
export function resolveAbilityOnEnvironment(
  scene: SceneBlueprint,
  entities: Record<string, Entity> | Entity[],
  actor: Entity,
  ability: Ability,
  targetPoint: GridPoint,
  rng: Rng = Math.random
): AbilityEnvironmentResult {
  const res: AbilityEnvironmentResult = {
    triggered: false,
    messages: [],
    spawnedSurfaces: [],
  }
  const dmgType = (ability.damageType || '').toLowerCase()
  const abId = ability.id.toLowerCase()
  const isFire =
    dmgType === 'fire' || abId.includes('fire') || abId.includes('ember') || abId.includes('scorch') || abId.includes('meteor') || abId.includes('dragon_breath')
  const isCold = dmgType === 'cold' || abId.includes('frost') || abId.includes('ice')
  const isLightning = dmgType === 'lightning' || abId.includes('lightning')
  const isRadiant = dmgType === 'radiant' || abId.includes('searing_light') || abId.includes('sunburst') || abId.includes('smite')
  const isSmash =
    dmgType === 'bludgeoning' || dmgType === 'force' || abId === 'earthshaker' || abId === 'eldritch_blast' || abId === 'shove'
  const isRangedHit = ability.range >= 3 && (ability.kind === 'attack' || ability.kind === 'save')
  const radius = Math.max(0, ability.radius ?? 0)

  const inRadius = (tx: number, tz: number, tw = 1, td = 1) => {
    for (let x = tx; x < tx + tw; x++) {
      for (let z = tz; z < tz + td; z++) {
        if (Math.max(Math.abs(x - targetPoint.x), Math.abs(z - targetPoint.z)) <= radius) return true
      }
    }
    return false
  }

  // 1. Obstacles reactivity
  const remainingObs: Obstacle[] = []
  for (const obs of scene.obstacles) {
    const ow = Math.max(1, obs.w ?? 1)
    const od = Math.max(1, obs.d ?? 1)
    if (!inRadius(obs.x, obs.z, ow, od)) {
      remainingObs.push(obs)
      continue
    }
    if (obs.type === 'explosive_barrel' && (isFire || isSmash || isLightning || isRangedHit)) {
      res.triggered = true
      const dmg = rollDice('3d6', rng).total
      res.blastAreaDamage = { x: obs.x, z: obs.z, radius: 2, amount: dmg, damageType: 'fire' }
      res.spawnedSurfaces.push({ x: obs.x, z: obs.z, surface: 'fire', radius: 1 })
      res.messages.push(`💥 Powder barrel at (${obs.x}, ${obs.z}) detonates in a fireball (${dmg} fire damage)!`)
      continue
    }
    if (obs.type === 'oil_barrel' && (isFire || isSmash || isLightning || isRangedHit)) {
      res.triggered = true
      const spilled = resolveSurfaceAlchemy(scene, obs.x, obs.z, isFire ? 'fire' : 'oil', 1, entities, rng)
      if (!isFire) {
        const ignited = spilled.changedTiles.some((t) => t.type === 'fire')
        res.messages.push(
          ignited
            ? `🛢️🔥 Oil barrel at (${obs.x}, ${obs.z}) ruptures into an instant inferno!`
            : `🛢️ Oil barrel at (${obs.x}, ${obs.z}) bursts, coating the floor in slick oil!`
        )
      } else {
        const dmg = rollDice('2d6', rng).total
        res.blastAreaDamage = { x: obs.x, z: obs.z, radius: 2, amount: dmg, damageType: 'fire' }
        res.spawnedSurfaces.push({ x: obs.x, z: obs.z, surface: 'fire', radius: 1 })
        res.messages.push(`🛢️🔥 Oil barrel at (${obs.x}, ${obs.z}) ruptures into a blazing inferno (${dmg} fire damage)!`)
      }
      if (spilled.chainDamage.length) {
        res.directDamage = [...(res.directDamage ?? []), ...spilled.chainDamage]
      }
      continue
    }
    if (obs.type === 'water_barrel' && (isFire || isSmash || isCold || isLightning || isRangedHit)) {
      res.triggered = true
      const surfKind: SurfaceType = isCold ? 'ice' : isLightning ? 'electrified_water' : 'water'
      const splash = resolveSurfaceAlchemy(scene, obs.x, obs.z, surfKind, 1, entities, rng)
      res.messages.push(
        isLightning
          ? `💧⚡ Water barrel at (${obs.x}, ${obs.z}) bursts into a crackling pool of electrified water!`
          : isCold
            ? `💧❄️ Water barrel at (${obs.x}, ${obs.z}) shatters and freezes into an ice sheet!`
            : `💧 Water barrel at (${obs.x}, ${obs.z}) bursts, soaking the surrounding ground!`
      )
      if (splash.chainDamage.length) {
        res.directDamage = [...(res.directDamage ?? []), ...splash.chainDamage]
      }
      continue
    }
    if ((obs.type === 'crate' || obs.type === 'barrel') && obs.x === targetPoint.x && obs.z === targetPoint.z && (isSmash || isFire || isRangedHit || dmgType === 'slashing')) {
      res.triggered = true
      const gp = Math.floor(2 + rng() * 5)
      res.lootGold = (res.lootGold ?? 0) + gp
      if (rng() < 0.3) {
        res.lootItems = [
          ...(res.lootItems ?? []),
          { name: rng() < 0.5 ? 'Oil Flask' : 'Water Jug', quantity: 1, kind: 'potion', description: 'Recovered tactical flask from smashed supplies.' },
        ]
      }
      res.messages.push(`🪵 ${ability.name} smashes the ${obs.type} at (${obs.x}, ${obs.z}) into splinters (+${gp} Gold)!`)
      continue
    }
    if (obs.type === 'frozen_pillar' && (isFire || isSmash)) {
      res.triggered = true
      res.spawnedSurfaces.push({ x: obs.x, z: obs.z, surface: isFire ? 'water' : 'ice', radius: 0 })
      res.messages.push(
        isFire
          ? `❄️🔥 The frozen pillar at (${obs.x}, ${obs.z}) melts into clear water, opening the path!`
          : `❄️ The frozen pillar at (${obs.x}, ${obs.z}) shatters into sparkling shards!`
      )
      continue
    }
    if (obs.type === 'bramble_wall' && (isFire || dmgType === 'slashing')) {
      res.triggered = true
      if (isFire) res.spawnedSurfaces.push({ x: obs.x, z: obs.z, surface: 'fire', radius: 0 })
      res.messages.push(`🌿🔥 ${ability.name} clears away the thorny bramble thicket at (${obs.x}, ${obs.z})!`)
      continue
    }
    remainingObs.push(obs)
  }
  scene.obstacles = remainingObs

  // 2. Surface transformations (Full BG3 Surface Alchemy Matrix)
  if (scene.surfaces?.length) {
    if (isFire) {
      const fireReact = resolveSurfaceAlchemy(scene, targetPoint.x, targetPoint.z, 'fire', radius, entities, rng)
      if (fireReact.changedTiles.length > 0 || fireReact.messages.length > 0) {
        res.triggered = true
        if (fireReact.chainDamage.length) res.directDamage = [...(res.directDamage ?? []), ...fireReact.chainDamage]
        res.messages.push(...fireReact.messages)
      }
    } else if (isCold) {
      let froze = false
      for (const s of scene.surfaces) {
        if (!inRadius(s.x, s.z)) continue
        if (s.type === 'water' || s.type === 'blood' || s.type === 'steam') {
          s.type = s.type === 'steam' ? 'water' : 'ice'
          froze = true
          res.triggered = true
        }
      }
      if (froze) res.messages.push(`❄️ ${ability.name} freezes the liquid into a solid ice sheet!`)
    } else if (isLightning) {
      const shock = applyLightningToSurfaces(scene, targetPoint.x, targetPoint.z, radius, entities, rng)
      if (shock.changedTiles.length > 0) {
        res.triggered = true
        if (shock.chainDamage.length) res.directDamage = [...(res.directDamage ?? []), ...shock.chainDamage]
        res.messages.push(...shock.messages)
      }
    }
  }

  // 3. Interactables reactivity
  for (const it of scene.interactables) {
    if (it.hidden) continue
    const iw = Math.max(1, it.span?.w ?? 1)
    const id = Math.max(1, it.span?.d ?? 1)
    if (!inRadius(it.x, it.z, iw, id)) continue

    if (it.type === 'brazier') {
      if (isFire && it.state !== 'lit') {
        it.state = 'lit'
        res.triggered = true
        res.messages.push(`🔥 ${ability.name} kindles ${it.name} into roaring flame!`)
      } else if (isCold && it.state === 'lit') {
        it.state = 'unlit'
        res.triggered = true
        res.messages.push(`❄️ ${ability.name} extinguishes ${it.name}.`)
      }
    } else if (it.type === 'cracked_wall' && it.state !== 'open' && it.state !== 'used') {
      if (isSmash || isFire || Boolean(res.blastAreaDamage)) {
        it.state = 'open'
        it.blocksMovement = false
        res.triggered = true
        res.messages.push(`🧱💥 ${ability.name} shatters ${it.name}, exposing the hidden passage beyond!`)
      }
    } else if (it.type === 'lever' && isRangedHit) {
      it.state = it.state === 'active' ? 'inactive' : 'active'
      res.triggered = true
      res.messages.push(`🎯 ${ability.name} strikes ${it.name} from afar, snapping the mechanism ${it.state}!`)
    } else if (it.type === 'chime_bell' && (isRangedHit || isSmash)) {
      const bellRes = interactPuzzleNode(scene, entities, actor, it.id, [])
      if (bellRes.handled) {
        res.triggered = true
        if (bellRes.message) res.messages.push(bellRes.message)
      }
    } else if (it.type === 'push_block' && (abId === 'shove' || dmgType === 'force' || abId === 'earthshaker')) {
      const pushRes = pushBlockAction(scene, entities, it.id, { x: actor.x, z: actor.z })
      if (pushRes.moved) {
        res.triggered = true
        res.messages.push(pushRes.message)
      }
    } else if ((it.type === 'crystal_beacon' || it.type === 'keyhole_pedestal') && isRadiant) {
      it.state = 'active'
      res.triggered = true
      res.messages.push(`✨ ${ability.name} bathes ${it.name} in radiant energy!`)
    } else if (it.type === 'hanging_chandelier' && it.state !== 'used' && !it.triggered && (isRangedHit || isFire || isSmash || isLightning)) {
      const wasLit = it.state !== 'unlit'
      it.state = 'used'
      it.triggered = true
      it.blocksMovement = false
      const dmg = rollDice('3d6', rng).total
      res.triggered = true
      res.blastAreaDamage = { x: it.x, z: it.z, radius: 2, amount: dmg, damageType: 'bludgeoning' }
      if (wasLit) {
        res.spawnedSurfaces.push({ x: it.x, z: it.z, surface: 'fire', radius: 1 })
      }
      res.messages.push(`🕯️💥 **CHANDELIER DROP!** ${ability.name} severs ${it.name} — it crashes down onto the floor (${dmg} bludgeoning damage${wasLit ? ' + blazing fire' : ''})!`)
    } else if ((it.type === 'bear_trap' || it.type === 'tripwire' || it.type === 'arcane_mine') && it.state !== 'used' && (isRangedHit || isFire || isSmash)) {
      it.state = 'used'
      it.triggered = true
      it.hidden = false
      res.triggered = true
      if (it.type === 'arcane_mine') {
        const dmg = rollDice('2d6', rng).total
        res.blastAreaDamage = { x: it.x, z: it.z, radius: 1, amount: dmg, damageType: 'force' }
        res.messages.push(`🔮💥 ${ability.name} detonates ${it.name} from afar (${dmg} force damage)!`)
      } else {
        res.messages.push(`🪤 ${ability.name} springs and destroys ${it.name} safely from a distance!`)
      }
    }
  }

  // Trigger secondary blast damage against nearby cracked walls
  if (res.blastAreaDamage) {
    const b = res.blastAreaDamage
    for (const it of scene.interactables) {
      if (it.hidden || it.type !== 'cracked_wall' || it.state === 'open') continue
      if (Math.max(Math.abs(it.x - b.x), Math.abs(it.z - b.z)) <= b.radius) {
        it.state = 'open'
        it.blocksMovement = false
        res.messages.push(`💥 The blast ruptures ${it.name}!`)
      }
    }
  }

  if (res.triggered) {
    const evaluation = evaluatePuzzles(scene, entities)
    res.evaluation = evaluation
    res.messages.push(...evaluation.messages)
  }

  return res
}

// ─────────────────────────────────────────── Built-in Deterministic Puzzle Generator

const THEME_ARCHETYPE_PREFS: Partial<Record<Theme, PuzzleArchetype[]>> = {
  temple: ['light_beam', 'symbol_sequence', 'elemental_braziers', 'chime_melody'],
  crypt: ['weight_plates', 'elemental_braziers', 'secret_breach', 'symbol_sequence'],
  ruins: ['weight_plates', 'light_beam', 'secret_breach', 'symbol_sequence'],
  astral: ['light_beam', 'symbol_sequence', 'chime_melody'],
  celestial: ['light_beam', 'chime_melody', 'symbol_sequence'],
  sky: ['ranged_drawbridge', 'chime_melody', 'light_beam'],
  sewer: ['water_sluice', 'weight_plates', 'secret_breach'],
  swamp: ['water_sluice', 'elemental_braziers', 'secret_breach'],
  ocean: ['water_sluice', 'ranged_drawbridge', 'chime_melody'],
  island: ['water_sluice', 'secret_breach', 'ranged_drawbridge'],
  cavern: ['secret_breach', 'elemental_braziers', 'water_sluice'],
  mountain: ['ranged_drawbridge', 'secret_breach', 'chime_melody'],
  volcano: ['elemental_braziers', 'ranged_drawbridge', 'weight_plates'],
  glacier: ['light_beam', 'elemental_braziers', 'weight_plates'],
  tavern: ['chime_melody', 'secret_breach', 'weight_plates'],
  castle: ['weight_plates', 'ranged_drawbridge', 'symbol_sequence'],
  forest: ['elemental_braziers', 'chime_melody', 'secret_breach'],
  abyssal: ['elemental_braziers', 'symbol_sequence', 'weight_plates'],
}

function choosePuzzleArchetype(scene: SceneBlueprint, spec: ScenePuzzleSpec | undefined, rng: Rng): PuzzleArchetype {
  if (spec?.archetype && spec.archetype !== 'auto') return spec.archetype
  const prefs = THEME_ARCHETYPE_PREFS[scene.theme] || [
    'weight_plates',
    'elemental_braziers',
    'symbol_sequence',
    'secret_breach',
    'light_beam',
    'chime_melody',
  ]
  const hasWater =
    (scene.surfaces || []).some((s) => s.type === 'water') || scene.obstacles.some((o) => o.type === 'water')
  if (hasWater && prefs.includes('water_sluice')) return 'water_sluice'
  const hasChasm = Boolean(scene.heights?.some((h) => h < 0))
  if (hasChasm && prefs.includes('ranged_drawbridge')) return 'ranged_drawbridge'
  return prefs[Math.floor(rng() * prefs.length) % prefs.length]
}

function makeOccupiedChecker(scene: SceneBlueprint) {
  const occupied = new Set<string>()
  const key = (x: number, z: number) => `${x},${z}`
  for (const s of scene.partySpawns) occupied.add(key(s.x, s.z))
  for (const ex of scene.exits) {
    occupied.add(key(ex.x, ex.z))
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      occupied.add(key(ex.x + dx, ex.z + dz))
    }
  }
  for (const e of scene.enemies) occupied.add(key(e.x, e.z))
  for (const n of scene.npcs) occupied.add(key(n.x, n.z))
  for (const it of scene.interactables) occupied.add(key(it.x, it.z))
  // Protect staircase landings (and plateau exits) so puzzle props never block stair elevation transitions
  for (const o of scene.obstacles) {
    if (o.type !== 'stairs') continue
    const ow = Math.max(1, o.w ?? 1)
    const od = Math.max(1, o.d ?? 1)
    for (let sx = o.x - 1; sx <= o.x + ow; sx++) {
      for (let sz = o.z - 1; sz <= o.z + od; sz++) {
        occupied.add(key(sx, sz))
      }
    }
  }
  return (x: number, z: number): boolean => {
    if (x < 1 || z < 1 || x >= scene.width - 1 || z >= scene.depth - 1) return false
    if (occupied.has(key(x, z))) return false
    const h = scene.heights?.[z * scene.width + x] ?? 0
    if (h < 0) return false
    const hasHardObs = scene.obstacles.some(
      (o) => x >= o.x && x < o.x + Math.max(1, o.w ?? 1) && z >= o.z && z < o.z + Math.max(1, o.d ?? 1)
    )
    if (hasHardObs) return false
    const hasWater = (scene.surfaces || []).some((s) => s.x === x && s.z === z && s.type === 'water')
    return !hasWater
  }
}

function collectWalkableZone(scene: SceneBlueprint, isFree: (x: number, z: number) => boolean): GridPoint[] {
  const pts: GridPoint[] = []
  const cx = Math.floor(scene.width / 2)
  const cz = Math.floor(scene.depth / 2)
  for (let z = 2; z < scene.depth - 2; z++) {
    for (let x = 2; x < scene.width - 2; x++) {
      if (isFree(x, z)) pts.push({ x, z })
    }
  }
  pts.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))
  return pts
}

/**
 * Generates and attaches a complete, solvable Zelda/BG3/D&D puzzle directly onto `scene`.
 * Ensures clues, physical nodes, optional exit seals, and rewards stay synchronized.
 */
export function generateScenePuzzle(
  scene: SceneBlueprint,
  spec?: ScenePuzzleSpec,
  seedInput?: number | string
): ScenePuzzle | null {
  if (spec?.enabled === false) return null
  if (scene.isCamp) return null

  const seed = typeof seedInput === 'number' ? seedInput : hashString(String(seedInput || scene.id || scene.name))
  const rng = mulberry32(seed ^ 0x9e3779b9)

  const isFree = makeOccupiedChecker(scene)
  const grid = buildGrid(scene)
  const spawn = scene.partySpawns[0]
  const freeWalkable = collectWalkableZone(scene, (x, z) => isFree(x, z) && isWalkable(grid, x, z))
  if (freeWalkable.length < 5) return null

  const taken = new Set<string>()
  const reserve = (pt: GridPoint | null | undefined): GridPoint | null => {
    if (!pt) return null
    const k = `${pt.x},${pt.z}`
    if (taken.has(k) || !isFree(pt.x, pt.z)) return null
    taken.add(k)
    return pt
  }

  const pickFreeNear = (anchor: GridPoint, minDist = 1, maxDist = 6): GridPoint | null => {
    const candidates = freeWalkable
      .filter((p) => {
        if (taken.has(`${p.x},${p.z}`)) return false
        const d = Math.max(Math.abs(p.x - anchor.x), Math.abs(p.z - anchor.z))
        return d >= minDist && d <= maxDist
      })
      .sort((a, b) => Math.hypot(a.x - anchor.x, a.z - anchor.z) - Math.hypot(b.x - anchor.x, b.z - anchor.z))
    return reserve(candidates[0])
  }

  let archetype = choosePuzzleArchetype(scene, spec, rng)
  const puzzleId = `puz_${(scene.puzzles?.length ?? 0) + 1}`
  const clueSpot =
    (spawn ? pickFreeNear(spawn, 2, 5) : null) ||
    reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`))) ||
    reserve(freeWalkable[0])
  if (!clueSpot) return null

  const isRetreatExit = (ex: { label: string; z: number }) =>
    ex.z >= scene.depth - 2 || /\b(back|came|retreat|previous|entrance|camp)\b/i.test(ex.label)
  const primaryExit =
    scene.exits.find((ex) => !isRetreatExit(ex) && !ex.locked) ||
    scene.exits.find((ex) => !ex.label.toLowerCase().includes('camp') && !ex.locked) ||
    scene.exits[0]
  const lockExit = Boolean(spec?.lockPrimaryExit && primaryExit && !primaryExit.label.toLowerCase().includes('camp'))
  const nodeIds: string[] = []
  const clues: PuzzleClue[] = []
  const rewards: PuzzleReward[] = [{ kind: 'award_xp', amount: 120 }]

  // Place reward vault chest unless primary exit is solely unlocked (we always include an intriguing reward chest too!)
  const chestSpot =
    reserve(freeWalkable[Math.min(freeWalkable.length - 1, Math.floor(freeWalkable.length * 0.65))]) ||
    reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`)))
  const rewardChestId = chestSpot ? `${puzzleId}_vault_chest` : undefined
  if (chestSpot && rewardChestId) {
    scene.interactables.push({
      id: rewardChestId,
      type: 'chest',
      x: chestSpot.x,
      z: chestSpot.z,
      name: 'Sealed Relic Coffer',
      description: 'An ancient rune-banded chest locked tight by the chamber’s mechanism.',
      state: 'locked',
      blocksMovement: true,
      puzzleId,
    })
    rewards.push({ kind: 'unlock_interactable', targetId: rewardChestId })
    rewards.push({ kind: 'give_gold', amount: 65 })
  }

  if (lockExit && primaryExit) {
    primaryExit.locked = true
    primaryExit.unlockedByPuzzleId = puzzleId
    primaryExit.lockReason = 'Barred by an ancient chamber seal until the mechanism is solved.'
    rewards.push({ kind: 'unlock_exit', targetId: primaryExit.id })
  }

  const clueId = `${puzzleId}_clue`
  let title = 'Chamber Mechanism'
  let summaryForDM = ''
  let solutionForDM = ''
  let hintLadder: [string, string, string] = ['', '', '']
  let clueText = ''
  let expectedOrder: string[] | undefined

  const addCluePedestal = (name: string, text: string, skill: Attribute = 'intellect', dc = 10) => {
    scene.interactables.push({
      id: clueId,
      type: 'bookstand',
      x: clueSpot.x,
      z: clueSpot.z,
      name,
      description: `An engraved tablet reading: "${text}"`,
      state: 'active',
      blocksMovement: true,
      puzzleId,
      inspectDC: dc,
      skillHint: skill,
    })
    clues.push({ id: `${clueId}_c1`, sourceInteractableId: clueId, text, revealed: false, skill, dc })
  }

  // Fallback helper if light_beam cannot find a clean L-corridor
  let built = false

  if (archetype === 'light_beam') {
    // Find a clean orthogonal L-path: beacon -> (dx1,dz1)*len -> prism -> (dx2,dz2)*len -> receiver
    for (const p of freeWalkable) {
      const dirs: [number, number][] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]
      for (const [dx1, dz1] of dirs) {
        for (const leg1 of [3, 4]) {
          const mx = p.x + dx1 * leg1
          const mz = p.z + dz1 * leg1
          const rot1 = (((dx1 === 0 ? (dz1 > 0 ? 180 : 0) : dx1 > 0 ? 90 : 270) % 360) as 0 | 90 | 180 | 270)
          // Perpendicular turns: choose correct mirror diagonal (`\`=0 or `/`=90)
          for (const targetMirrorRot of [0, 90] as const) {
            const { dx: dx2, dz: dz2 } = reflectMirrorDir(dx1, dz1, targetMirrorRot)
            for (const leg2 of [3, 4]) {
              const rx = mx + dx2 * leg2
              const rz = mz + dz2 * leg2
              if (!isFree(p.x, p.z) || !isFree(mx, mz) || !isFree(rx, rz)) continue
              if (taken.has(`${p.x},${p.z}`) || taken.has(`${mx},${mz}`) || taken.has(`${rx},${rz}`)) continue
              // Verify intermediate beam ray cells are unobstructed
              let rayClear = true
              for (let s = 1; s < leg1; s++) {
                const cx = p.x + dx1 * s
                const cz = p.z + dz1 * s
                const hasSightObs = scene.obstacles.some(
                  (o) =>
                    SIGHT_BLOCKER_SET.has(o.type) &&
                    cx >= o.x &&
                    cx < o.x + Math.max(1, o.w ?? 1) &&
                    cz >= o.z &&
                    cz < o.z + Math.max(1, o.d ?? 1)
                )
                if (hasSightObs || taken.has(`${cx},${cz}`) || !inBounds({ w: scene.width, d: scene.depth }, cx, cz)) {
                  rayClear = false
                  break
                }
              }
              for (let s = 1; s < leg2 && rayClear; s++) {
                const cx = mx + dx2 * s
                const cz = mz + dz2 * s
                const hasSightObs = scene.obstacles.some(
                  (o) =>
                    SIGHT_BLOCKER_SET.has(o.type) &&
                    cx >= o.x &&
                    cx < o.x + Math.max(1, o.w ?? 1) &&
                    cz >= o.z &&
                    cz < o.z + Math.max(1, o.d ?? 1)
                )
                if (hasSightObs || taken.has(`${cx},${cz}`) || !inBounds({ w: scene.width, d: scene.depth }, cx, cz)) {
                  rayClear = false
                  break
                }
              }
              if (!rayClear) continue

              // Valid L-path found! Reserve and place beacon, misaligned prism, receiver
              reserve(p)
              reserve({ x: mx, z: mz })
              reserve({ x: rx, z: rz })
              const beaconId = `${puzzleId}_beacon`
              const prismId = `${puzzleId}_prism`
              const recvId = `${puzzleId}_receiver`
              const wrongRot = (targetMirrorRot === 0 ? 90 : 0) as 0 | 90
              scene.interactables.push(
                {
                  id: beaconId,
                  type: 'crystal_beacon',
                  x: p.x,
                  z: p.z,
                  name: 'Solar Crystal Beacon',
                  description: 'A humming crystal spire projecting a focused beam of golden light.',
                  state: 'active',
                  rot: rot1,
                  element: 'radiant',
                  blocksMovement: true,
                  puzzleId,
                },
                {
                  id: prismId,
                  type: 'mirror_prism',
                  x: mx,
                  z: mz,
                  name: 'Silver Mirror Prism',
                  description: 'A rotatable crystal mirror mounted on a brass turntable.',
                  state: 'inactive',
                  rot: wrongRot,
                  targetValue: targetMirrorRot,
                  blocksMovement: true,
                  puzzleId,
                },
                {
                  id: recvId,
                  type: 'keyhole_pedestal',
                  x: rx,
                  z: rz,
                  name: 'Prismatic Receptor Pedestal',
                  description: 'A crystal-socketed plinth waiting to catch a focused beam of light.',
                  state: 'inactive',
                  blocksMovement: true,
                  puzzleId,
                }
              )
              nodeIds.push(beaconId, prismId, recvId)
              title = spec?.themeHook || 'Mirror of the Sun'
              clueText = `Guide the crystal beam from (${p.x},${p.z}) through the silver prism at (${mx},${mz}) into the dark receptor at (${rx},${rz}).`
              addCluePedestal('Prism Alignment Lectern', clueText, 'awareness', 9)
              summaryForDM = `A light-beam refraction puzzle: a Solar Crystal Beacon at (${p.x},${p.z}) fires ${rotToDir(rot1).label} into a rotatable Silver Mirror Prism at (${mx},${mz}).`
              solutionForDM = `Click/rotate the Silver Mirror Prism at (${mx},${mz}) to ${targetMirrorRot}° (${targetMirrorRot === 0 ? '\\' : '/'}) so the beam bounces into the Receptor Pedestal at (${rx},${rz}).`
              hintLadder = [
                'Follow where the glowing crystal beam strikes across the floor.',
                'The Silver Mirror Prism pivots 90 degrees when rotated by hand.',
                `Rotate the mirror prism at (${mx},${mz}) once so the beam deflects straight into the receptor crystal at (${rx},${rz}).`,
              ]
              built = true
              break
            }
            if (built) break
          }
          if (built) break
        }
        if (built) break
      }
      if (built) break
    }
    if (!built) archetype = 'symbol_sequence'
  }

  if (archetype === 'water_sluice' && !built) {
    // Ensure a small water feature exists if map didn't spawn water surfaces
    let hasWater = (scene.surfaces || []).some((s) => s.type === 'water')
    if (!hasWater) {
      const anchor = pickFreeNear(freeWalkable[Math.floor(freeWalkable.length / 2)], 1, 5)
      if (anchor) {
        scene.surfaces = scene.surfaces || []
        for (const [dx, dz] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const wx = anchor.x + dx
          const wz = anchor.z + dz
          if (isFree(wx, wz) && !taken.has(`${wx},${wz}`)) {
            scene.surfaces.push({ x: wx, z: wz, type: 'water' })
            if (scene.heights) scene.heights[wz * scene.width + wx] = -1
          }
        }
        hasWater = true
      }
    }
    const valve1Spot =
      pickFreeNear(clueSpot, 2, 7) || reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`)))
    if (valve1Spot) {
      const v1Id = `${puzzleId}_sluice_1`
      scene.interactables.push({
        id: v1Id,
        type: 'sluice_valve',
        x: valve1Spot.x,
        z: valve1Spot.z,
        name: 'Iron Sluice Wheel',
        description: 'A corroded brass-and-iron floodgate wheel linked to hidden drainage culverts.',
        state: 'closed',
        blocksMovement: true,
        puzzleId,
      })
      nodeIds.push(v1Id)
      if (chestSpot) rewards.push({ kind: 'drain_surface', surface: 'water' })
      else rewards.push({ kind: 'drain_surface', surface: 'water' })
      title = spec?.themeHook || 'Flooded Sluiceway'
      clueText = 'Crank open the Iron Sluice Wheel to drain the flooded basin and break the hydraulic lock.'
      addCluePedestal('Engineer’s Valve Notice', clueText, 'intellect', 10)
      summaryForDM = `A hydraulic sluice puzzle: opening the Iron Sluice Wheel at (${valve1Spot.x},${valve1Spot.z}) drains flooded water tiles and unlocks the seal.`
      solutionForDM = `Turn the Iron Sluice Wheel at (${valve1Spot.x},${valve1Spot.z}) to 'open' (clicking it handles the turn cleanly).`
      hintLadder = [
        'Rusting drainage pipes run beneath the standing water toward a wheel mechanism.',
        'Turning the sluice wheel will open the lower floodgates and reveal sunken stone.',
        `Walk up to the Iron Sluice Wheel at (${valve1Spot.x},${valve1Spot.z}) and click to open it.`,
      ]
      built = true
    } else {
      archetype = 'weight_plates'
    }
  }

  if (archetype === 'weight_plates' && !built) {
    const centerAnchor = freeWalkable[Math.floor(freeWalkable.length / 3)]
    const plate1 = reserve(centerAnchor) || reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`)))
    const plate2 = plate1 ? pickFreeNear(plate1, 2, 5) : null
    // Find a push block with adjacent empty push-side tile next to plate1
    let blockPt: GridPoint | null = null
    if (plate1) {
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const bx = plate1.x + dx
        const bz = plate1.z + dz
        const pushFromX = bx + dx
        const pushFromZ = bz + dz
        if (isFree(bx, bz) && !taken.has(`${bx},${bz}`) && isFree(pushFromX, pushFromZ)) {
          blockPt = reserve({ x: bx, z: bz })
          break
        }
      }
    }
    if (!blockPt && plate1) {
      blockPt = pickFreeNear(plate1, 1, 3)
    }
    if (plate1 && plate2 && blockPt) {
      const p1Id = `${puzzleId}_plate_1`
      const p2Id = `${puzzleId}_plate_2`
      const blkId = `${puzzleId}_block_1`
      scene.interactables.push(
        {
          id: p1Id,
          type: 'pressure_plate',
          x: plate1.x,
          z: plate1.z,
          name: 'West Counterweight Plate',
          description: 'A recessed stone slab calibrated for heavy stone or iron weight.',
          state: 'inactive',
          blocksMovement: false,
          puzzleId,
        },
        {
          id: p2Id,
          type: 'pressure_plate',
          x: plate2.x,
          z: plate2.z,
          name: 'East Counterweight Plate',
          description: 'A matching bronze-rimmed pressure slab waiting for a second weight.',
          state: 'inactive',
          blocksMovement: false,
          puzzleId,
        },
        {
          id: blkId,
          type: 'push_block',
          x: blockPt.x,
          z: blockPt.z,
          name: 'Carved Stone Monolith',
          description: 'A heavy square stone block resting on worn sliding tracks.',
          state: 'inactive',
          blocksMovement: true,
          puzzleId,
        }
      )
      nodeIds.push(p1Id, p2Id, blkId)
      title = spec?.themeHook || 'Twin Counterweights'
      clueText = `Both pressure plates must be held down together — slide the Carved Stone Monolith onto one plate at (${plate1.x},${plate1.z}) while standing on the second at (${plate2.x},${plate2.z}).`
      addCluePedestal('Warden’s Seal Tablet', clueText, 'awareness', 10)
      summaryForDM = `A Zelda-style counterweight puzzle with two floor plates at (${plate1.x},${plate1.z}) & (${plate2.x},${plate2.z}) and a pushable Stone Monolith at (${blockPt.x},${blockPt.z}).`
      solutionForDM = `Push the Stone Monolith onto (${plate1.x},${plate1.z}) and step an explorer onto (${plate2.x},${plate2.z}) simultaneously.`
      hintLadder = [
        'Two floor plates flank the chamber, yet a lone pair of boots can only hold one at a time.',
        'Check the scratched stone tracks beside the heavy Carved Stone Monolith.',
        `Click/push the Stone Monolith onto the plate at (${plate1.x},${plate1.z}), then step onto the second plate at (${plate2.x},${plate2.z}).`,
      ]
      built = true
    } else {
      archetype = 'elemental_braziers'
    }
  }

  if (archetype === 'symbol_sequence' && !built) {
    const p1 = pickFreeNear(clueSpot, 2, 5) || reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`)))
    const p2 = p1 ? pickFreeNear(p1, 2, 5) : null
    const p3 = spec?.difficulty === 'hard' && p2 ? pickFreeNear(p2, 2, 5) : null
    if (p1 && p2) {
      const specs: Array<{ pt: GridPoint; name: string; target: 'SOL' | 'LUNA' | 'TERRA' | 'VENTUS'; rot: 0 | 90 | 180 | 270 }> = [
        { pt: p1, name: 'First Rune Pillar', target: 'LUNA', rot: 90 },
        { pt: p2, name: 'Second Rune Pillar', target: 'VENTUS', rot: 270 },
      ]
      if (p3) specs.push({ pt: p3, name: 'Third Rune Pillar', target: 'TERRA', rot: 180 })
      specs.forEach((sp, i) => {
        const id = `${puzzleId}_rune_${i + 1}`
        scene.interactables.push({
          id,
          type: 'rune_pillar',
          x: sp.pt.x,
          z: sp.pt.z,
          name: sp.name,
          description: `A four-faced arcane obelisk currently turned to SOL.`,
          state: 'inactive',
          rot: 0,
          value: 'SOL',
          targetValue: sp.target,
          blocksMovement: true,
          puzzleId,
        })
        nodeIds.push(id)
      })
      title = spec?.themeHook || 'Pillars of the Firmament'
      const phrase = specs.map((s) => `${s.name} -> ${s.target}`).join(', ')
      clueText = `Align the star-pillars thus: ${phrase}.`
      addCluePedestal('Astrolabe Inscription', clueText, 'intellect', 11)
      summaryForDM = `A rotating rune-pillar puzzle: ${specs.length} pillars start facing SOL and must match the engraved alignment.`
      solutionForDM = `Rotate each Rune Pillar by clicking: ${specs.map((s) => `${s.name} at (${s.pt.x},${s.pt.z}) to ${s.target} (${s.rot}°)`).join('; ')}.`
      hintLadder = [
        'Each obelisk bears four astral runes: SOL (0°), LUNA (90°), TERRA (180°), VENTUS (270°).',
        'Consult the Astrolabe Inscription near the entry for the true celestial alignment.',
        `Turn ${phrase}.`,
      ]
      built = true
    } else {
      archetype = 'elemental_braziers'
    }
  }

  if (archetype === 'chime_melody' && !built) {
    const b1 = pickFreeNear(clueSpot, 2, 5) || reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`)))
    const b2 = b1 ? pickFreeNear(b1, 2, 4) : null
    const b3 = b2 ? pickFreeNear(b2, 2, 4) : null
    if (b1 && b2 && b3) {
      const id1 = `${puzzleId}_bell_1`
      const id2 = `${puzzleId}_bell_2`
      const id3 = `${puzzleId}_bell_3`
      const bells = [
        { id: id1, pt: b1, name: 'Bronze Bell of Dawn', tone: 'I' },
        { id: id2, pt: b2, name: 'Silver Bell of Noon', tone: 'II' },
        { id: id3, pt: b3, name: 'Obsidian Bell of Dusk', tone: 'III' },
      ]
      for (const b of bells) {
        scene.interactables.push({
          id: b.id,
          type: 'chime_bell',
          x: b.pt.x,
          z: b.pt.z,
          name: b.name,
          description: `A suspended ritual chime marked with numeral ${b.tone}.`,
          state: 'inactive',
          value: b.tone,
          blocksMovement: true,
          puzzleId,
        })
        nodeIds.push(b.id)
      }
      // Deterministic non-trivial 3-note melody
      expectedOrder = [id2, id3, id1]
      title = spec?.themeHook || 'Hymn of the Three Hours'
      clueText = 'Sound the bells in order of high sun, falling shadow, and breaking light: Silver Noon [II], Obsidian Dusk [III], Bronze Dawn [I].'
      addCluePedestal('Choir Hymn Score', clueText, 'awareness', 10)
      summaryForDM = `A three-bell melody puzzle requiring the player to ring Noon -> Dusk -> Dawn in order without sounding a wrong note.`
      solutionForDM = `Strike Silver Bell of Noon (${b2.x},${b2.z}), then Obsidian Bell of Dusk (${b3.x},${b3.z}), then Bronze Bell of Dawn (${b1.x},${b1.z}).`
      hintLadder = [
        'Three suspended bells mark the passing of the day: Dawn, Noon, and Dusk.',
        'Read the Choir Hymn Score to learn which hour begins the verse.',
        `Ring Silver Bell of Noon (${b2.x},${b2.z}) first, then Dusk (${b3.x},${b3.z}), then Dawn (${b1.x},${b1.z}).`,
      ]
      built = true
    } else {
      archetype = 'elemental_braziers'
    }
  }

  if (archetype === 'secret_breach' && !built) {
    const allowPowderBarrel = !['space', 'astral', 'celestial', 'glacier', 'dessert'].includes(scene.theme)
    const wallPt = pickFreeNear(clueSpot, 3, 7) || reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`)))
    const kegPt = allowPowderBarrel && wallPt ? pickFreeNear(wallPt, 1, 3) : null
    if (wallPt) {
      const cwId = `${puzzleId}_cracked_wall`
      scene.interactables.push({
        id: cwId,
        type: 'cracked_wall',
        x: wallPt.x,
        z: wallPt.z,
        name: 'Fissured Masonry Seal',
        description: 'Hairline cracks crisscross crumbling mortar — hollow echoes ring behind this masonry.',
        state: 'closed',
        element: 'bludgeoning',
        blocksMovement: true,
        puzzleId,
      })
      nodeIds.push(cwId)
      if (kegPt) {
        scene.obstacles.push({
          type: 'explosive_barrel',
          x: kegPt.x,
          z: kegPt.z,
          preserveType: true,
        })
      }
      rewards.push({ kind: 'clear_obstacle', targetId: cwId })
      title = spec?.themeHook || 'Hollow Masonry Seal'
      clueText = kegPt
        ? `Loose stonework fractures easily under Force, Bludgeoning impact, or the blackpowder barrel nearby at (${kegPt.x},${kegPt.z}).`
        : 'Strike the cracked masonry with Force, Bludgeoning damage, or explosive fire to shatter it.'
      addCluePedestal('Mason’s Warning Note', clueText, 'awareness', 9)
      summaryForDM = `A destructible wall puzzle: Fissured Masonry Seal at (${wallPt.x},${wallPt.z}) yields to Force/Bludgeoning spells or igniting an explosive barrel.`
      solutionForDM = `Cast Fire/Force/Bludgeoning (e.g. Ember Bolt at a powder barrel or Earthshaker/Eldritch Blast at (${wallPt.x},${wallPt.z})) to breach the wall.`
      hintLadder = [
        'Cold drafts whisper through the fractures in the Fissured Masonry Seal.',
        'Ordinary fingers cannot pry the stones loose — heavy impact or blackpowder can.',
        kegPt
          ? `Use Ember Bolt / Fire on the powder barrel at (${kegPt.x},${kegPt.z}) or cast Force/Bludgeoning at (${wallPt.x},${wallPt.z}).`
          : `Target (${wallPt.x},${wallPt.z}) with Eldritch Blast, Earthshaker, or Fireball to shatter it.`,
      ]
      built = true
    } else {
      archetype = 'elemental_braziers'
    }
  }

  if (archetype === 'ranged_drawbridge' && !built) {
    const brPt = pickFreeNear(clueSpot, 3, 6) || reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`)))
    const leverPt = brPt ? pickFreeNear(brPt, 3, 6) : null
    if (brPt && leverPt) {
      const brId = `${puzzleId}_drawbridge`
      const lvId = `${puzzleId}_winch_lever`
      scene.interactables.push(
        {
          id: brId,
          type: 'drawbridge',
          x: brPt.x,
          z: brPt.z,
          name: 'Chainbound Drawbridge',
          description: 'An ironbound timber drawbridge drawn upright on thick counterweight chains.',
          state: 'closed',
          blocksMovement: true,
          puzzleId,
        },
        {
          id: lvId,
          type: 'lever',
          x: leverPt.x,
          z: leverPt.z,
          name: 'Counterweight Release Lever',
          description: 'A taut iron release latch that can be thrown by hand or snapped with a well-aimed arrow or spell.',
          state: 'inactive',
          blocksMovement: true,
          puzzleId,
        }
      )
      nodeIds.push(brId, lvId)
      rewards.push({ kind: 'extend_bridge', targetId: brId })
      title = spec?.themeHook || 'Counterweight Span'
      clueText = `Pull or strike the Counterweight Release Lever at (${leverPt.x},${leverPt.z}) with a ranged attack or by hand to drop the Chainbound Drawbridge.`
      addCluePedestal('Gatekeeper’s Manual', clueText, 'awareness', 10)
      summaryForDM = `A ranged/winch mechanism puzzle: activating the Counterweight Release Lever at (${leverPt.x},${leverPt.z}) drops the drawbridge and unlocks the seal.`
      solutionForDM = `Either pull the lever at (${leverPt.x},${leverPt.z}) directly or shoot it with any ranged attack/spell (Shortbow, Javelin, Ember Bolt, Eldritch Blast).`
      hintLadder = [
        'Heavy chains run from the raised drawbridge across to an iron release latch.',
        'Ranged arrows or bolts can trip taut release levers without crossing first.',
        `Pull or shoot the Counterweight Release Lever at (${leverPt.x},${leverPt.z}).`,
      ]
      built = true
    } else {
      archetype = 'elemental_braziers'
    }
  }

  // Guaranteed universal fallback / primary elemental_braziers
  if (!built || archetype === 'elemental_braziers') {
    const b1 = pickFreeNear(clueSpot, 2, 5) || reserve(freeWalkable.find((p) => !taken.has(`${p.x},${p.z}`)))
    const b2 = b1 ? pickFreeNear(b1, 2, 5) : null
    const b3 = spec?.difficulty !== 'easy' && b2 ? pickFreeNear(b2, 2, 5) : null
    const pts = [b1, b2, b3].filter((p): p is GridPoint => Boolean(p))
    if (pts.length === 0) return null
    pts.forEach((pt, i) => {
      const bid = `${puzzleId}_brazier_${i + 1}`
      scene.interactables.push({
        id: bid,
        type: 'brazier',
        x: pt.x,
        z: pt.z,
        name: `Ashen Ritual Brazier ${i + 1}`,
        description: 'A dark iron firebowl dusted in cold ash, linked to hidden wall conduits.',
        state: 'unlit',
        element: 'fire',
        blocksMovement: true,
        puzzleId,
      })
      nodeIds.push(bid)
    })
    const coords = pts.map((p) => `(${p.x},${p.z})`).join(', ')
    title = spec?.themeHook || 'Braziers of Awakening'
    clueText = `Kindle all ${pts.length} cold ritual braziers at ${coords} — by flint in hand or with fiery magic from afar.`
    addCluePedestal('Sacred Ember Plaque', clueText, 'intellect', 9)
    summaryForDM = `An elemental brazier puzzle: lighting all ${pts.length} Ashen Ritual Braziers at ${coords} awakens the chamber lock.`
    solutionForDM = `Ignite all ${pts.length} braziers at ${coords} either by clicking them with tinder or casting Fire abilities (Ember Bolt / Scorch / Fireball).`
    hintLadder = [
      'Cold ash fills the chamber’s iron braziers, each wired to a stone seal.',
      'Fire magic can ignite distant braziers instantly, or an explorer can spark them up close.',
      `Light all ${pts.length} braziers at ${coords}.`,
    ]
    archetype = 'elemental_braziers'
  }

  const puzzle: ScenePuzzle = {
    id: puzzleId,
    title,
    archetype,
    status: 'unsolved',
    summaryForDM,
    solutionForDM,
    hintLadder,
    hintTierUsed: 0,
    nodeIds,
    expectedOrder,
    enteredOrder: expectedOrder ? [] : undefined,
    clues,
    rewards,
    gatedTargetIds: [...(rewardChestId ? [rewardChestId] : []), ...(lockExit && primaryExit ? [primaryExit.id] : [])],
    attempts: 0,
  }

  scene.puzzles = [...(scene.puzzles || []), puzzle]
  return puzzle
}

// ─────────────────────────────────────────── Passive Perception, Disarm Traps & Siege Ballista

export interface PassivePerceptionResult {
  spotted: Interactable[]
  messages: string[]
}

/**
 * Automatically checks hidden traps & secrets within 3 cells when a party member moves near.
 */
export function checkPassivePerception(
  scene: SceneBlueprint,
  mover: Entity,
  rng: Rng = Math.random
): PassivePerceptionResult {
  const out: PassivePerceptionResult = { spotted: [], messages: [] }
  if (!mover || mover.hp <= 0 || mover.faction !== 'party') return out

  const keenClass = mover.archetype === 'ranger' || mover.archetype === 'shadowblade' || mover.archetype === 'warden'
  const prof = keenClass ? Math.max(2, Math.floor((mover.level - 1) / 4) + 2) : 0
  const passiveScore = 10 + attrMod(mover.attributes?.awareness ?? 10) + prof

  for (const it of scene.interactables) {
    if (!it.hidden || it.spotted || it.state === 'used') continue
    const isTrapOrSecret = it.type === 'bear_trap' || it.type === 'tripwire' || it.type === 'arcane_mine' || Boolean(it.perceptionDC)
    if (!isTrapOrSecret) continue
    const dist = Math.max(Math.abs(it.x - mover.x), Math.abs(it.z - mover.z))
    if (dist > 3) continue

    const dc = it.perceptionDC ?? it.inspectDC ?? 12
    const activeRoll = rollD20('none', rng).kept + attrMod(mover.attributes?.awareness ?? 10) + prof
    if (passiveScore >= dc || activeRoll >= dc) {
      it.hidden = false
      it.spotted = true
      out.spotted.push(it)
      out.messages.push(`👁️ **Perception Succeeded:** ${mover.name} spots **${it.name}** at (${it.x}, ${it.z})!`)
    }
  }

  return out
}

export interface DisarmTrapResult {
  ok: boolean
  disarmed: boolean
  sprung: boolean
  xpEarned: number
  damageTaken: number
  roll?: RollRecord
  message: string
}

/** Disarm a spotted trap using Agility (Sleight of Hand). */
export function disarmTrap(
  scene: SceneBlueprint,
  actor: Entity,
  interactableId: string,
  rng: Rng = Math.random
): DisarmTrapResult {
  const it = scene.interactables.find((i) => i.id === interactableId)
  if (!it || (it.type !== 'bear_trap' && it.type !== 'tripwire' && it.type !== 'arcane_mine')) {
    return { ok: false, disarmed: false, sprung: false, xpEarned: 0, damageTaken: 0, message: 'No disarmable trap found.' }
  }
  if (it.state === 'used' || it.triggered) {
    return { ok: true, disarmed: false, sprung: false, xpEarned: 0, damageTaken: 0, message: `${it.name} is already sprung or disarmed.` }
  }

  const dc = it.trapDC ?? 12
  const agiMod = attrMod(actor.attributes?.agility ?? 10)
  const prof = actor.archetype === 'shadowblade' || actor.archetype === 'ranger' || actor.archetype === 'bard' ? 2 : 0
  const mod = agiMod + prof
  const d20 = rollD20('none', rng)
  const total = d20.kept + mod
  const success = d20.kept === 20 || (d20.kept !== 1 && total >= dc)
  const roll: RollRecord = {
    kind: 'check',
    label: `Disarm ${it.name} (Sleight of Hand)`,
    actorName: actor.name,
    dice: d20.dice,
    sides: 20,
    modifier: mod,
    total,
    dc,
    success,
    critical: d20.kept === 20,
  }

  if (success) {
    it.state = 'used'
    it.triggered = true
    it.hidden = false
    return {
      ok: true,
      disarmed: true,
      sprung: false,
      xpEarned: 25,
      damageTaken: 0,
      roll,
      message: `🖐️ **Disarmed!** ${actor.name} disables **${it.name}** (${total} vs DC ${dc})! (+25 XP)`,
    }
  }

  if (d20.kept === 1) {
    it.state = 'used'
    it.triggered = true
    it.hidden = false
    const dmg = rollDice('1d6', rng).total
    return {
      ok: true,
      disarmed: false,
      sprung: true,
      xpEarned: 0,
      damageTaken: dmg,
      roll,
      message: `💥 **Critical Slip!** ${actor.name} accidentally triggers **${it.name}** for ${dmg} damage!`,
    }
  }

  return {
    ok: true,
    disarmed: false,
    sprung: false,
    xpEarned: 0,
    damageTaken: 0,
    roll,
    message: `⚠️ ${actor.name} fails to disarm **${it.name}** (${total} vs DC ${dc}) — the mechanism stays tense.`,
  }
}

export interface BallistaFireResult {
  ok: boolean
  hit: boolean
  damage: number
  knockbackSteps: number
  roll?: RollRecord
  message: string
}

/** Fires an emplacement `siege_ballista` at a target within range 12. */
export function fireSiegeBallista(
  scene: SceneBlueprint,
  actor: Entity,
  ballistaId: string,
  target: Entity,
  rng: Rng = Math.random
): BallistaFireResult {
  const it = scene.interactables.find((i) => i.id === ballistaId && i.type === 'siege_ballista')
  if (!it) {
    return { ok: false, hit: false, damage: 0, knockbackSteps: 0, message: 'No siege ballista found.' }
  }
  const dist = Math.max(Math.abs(target.x - it.x), Math.abs(target.z - it.z))
  if (dist > 12) {
    return { ok: false, hit: false, damage: 0, knockbackSteps: 0, message: `${target.name} is outside the ballista's 60 ft firing arc.` }
  }

  const mod = attrMod(actor.attributes?.agility ?? 10) + 3
  const d20 = rollD20('none', rng)
  const total = d20.kept + mod
  const crit = d20.kept === 20
  const hit = crit || (d20.kept !== 1 && total >= target.defense)
  const roll: RollRecord = {
    kind: 'attack',
    label: `${it.name} vs ${target.name}`,
    actorName: actor.name,
    dice: d20.dice,
    sides: 20,
    modifier: mod,
    total,
    dc: target.defense,
    success: hit,
    critical: crit,
  }

  if (!hit) {
    return {
      ok: true,
      hit: false,
      damage: 0,
      knockbackSteps: 0,
      roll,
      message: `🏹 ${actor.name} fires **${it.name}**, but the heavy iron bolt grazes past ${target.name} (${total} vs DEF ${target.defense}).`,
    }
  }

  const dmg = rollDice('3d8', rng, crit).total
  return {
    ok: true,
    hit: true,
    damage: dmg,
    knockbackSteps: 1,
    roll,
    message: `🏹💥 **SIEGE STRIKE!** ${actor.name} fires **${it.name}**, skewering **${target.name}** for **${dmg} piercing damage** and hurling them back!`,
  }
}
