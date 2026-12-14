import * as THREE from 'three'

export type UnitAnimState =
  | 'idle'
  | 'walk'
  | 'attack_melee'
  | 'cast_spell'
  | 'shoot_bow'
  | 'hit_flinch'
  | 'jump_leap'
  | 'downed'

export type CanonicalSocketName =
  | 'Socket_Hand_R'
  | 'Socket_Hand_L'
  | 'Socket_Head'
  | 'Socket_Back'

const SOCKET_ALIASES: Record<CanonicalSocketName, readonly string[]> = {
  Socket_Hand_R: [
    'Socket_Hand_R',
    'Hand_R',
    'mixamorigRightHand',
    'RightHand',
    'hand.R',
    'hand_r',
    'R_Hand',
    'Bip01_R_Hand',
  ],
  Socket_Hand_L: [
    'Socket_Hand_L',
    'Hand_L',
    'mixamorigLeftHand',
    'LeftHand',
    'hand.L',
    'hand_l',
    'L_Hand',
    'Bip01_L_Hand',
  ],
  Socket_Head: [
    'Socket_Head',
    'Head',
    'mixamorigHead',
    'head',
    'Bip01_Head',
  ],
  Socket_Back: [
    'Socket_Back',
    'Spine_Upper',
    'mixamorigSpine2',
    'mixamorigSpine1',
    'Spine2',
    'Chest',
    'chest',
    'Torso',
  ],
}

const CLIP_ALIASES: Record<UnitAnimState, readonly string[]> = {
  idle: ['idle', 'stand', 'breath', 'combat_idle', 'unarmed_idle'],
  walk: ['walk', 'run', 'move', 'stride', 'locomotion', 'slither', 'fly'],
  attack_melee: ['attack_melee', 'melee', 'slash', 'attack', 'Strike', 'bite', 'claw', 'punch'],
  cast_spell: ['cast_spell', 'cast', 'spell', 'magic', 'channel', 'breath_fire'],
  shoot_bow: ['shoot_bow', 'bow', 'shoot', 'archery', 'aim', 'ranged'],
  hit_flinch: ['hit_flinch', 'hit', 'flinch', 'damage', 'hurt', 'impact', 'stagger'],
  jump_leap: ['jump_leap', 'jump', 'leap', 'hop', 'vault'],
  downed: ['downed', 'death', 'die', 'dying', 'ko', 'knockout', 'fall'],
}

const CLIP_FALLBACKS: Record<UnitAnimState, readonly UnitAnimState[]> = {
  idle: [],
  walk: ['idle'],
  attack_melee: ['idle'],
  cast_spell: ['attack_melee', 'idle'],
  shoot_bow: ['cast_spell', 'attack_melee', 'idle'],
  hit_flinch: ['idle'],
  jump_leap: ['walk', 'idle'],
  downed: ['hit_flinch', 'idle'],
}

const FIDGET_CLIP_NAMES = ['idle_glance', 'idle_shift'] as const

const LOOPING_STATES = new Set<UnitAnimState>(['idle', 'walk'])

function nextRand01(entry: { rngState: number }): number {
  let x = entry.rngState | 0
  x = (x + 0x6d2b79f5) | 0
  let t = Math.imul(x ^ (x >>> 15), 1 | x)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  entry.rngState = x
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function easeSmoothPulse(u: number): number {
  if (u <= 0 || u >= 1) return 0
  // Smooth bell curve: holds gently across 0.25..0.65 then eases smoothly back to 0
  if (u < 0.25) {
    const t = u / 0.25
    return t * t * (3 - 2 * t)
  }
  if (u < 0.65) {
    return 1
  }
  const t = (1 - u) / 0.35
  return t * t * (3 - 2 * t)
}

/**
 * Resolves a canonical attachment socket on either an Infinity World Blender rig
 * (`Socket_*` empties) or an external Mixamo/CC0 drop-in rig via bone name aliases.
 */
export function resolveSocketNode(
  root: THREE.Object3D,
  socket: CanonicalSocketName,
): { node: THREE.Object3D; isFallbackBone: boolean } | null {
  const candidates = SOCKET_ALIASES[socket]
  for (let i = 0; i < candidates.length; i++) {
    const exact = root.getObjectByName(candidates[i])
    if (exact) {
      return { node: exact, isFallbackBone: i > 0 }
    }
  }
  const lowerSet = candidates.map((c) => c.toLowerCase())
  let found: THREE.Object3D | null = null
  let foundIdx = 999
  root.traverse((obj) => {
    if (!obj.name) return
    const n = obj.name.toLowerCase()
    for (let i = 0; i < lowerSet.length; i++) {
      if (i < foundIdx && (n === lowerSet[i] || n.endsWith('/' + lowerSet[i]) || n.endsWith(':' + lowerSet[i]))) {
        found = obj
        foundIdx = i
      }
    }
  })
  return found ? { node: found, isFallbackBone: foundIdx > 0 } : null
}

/**
 * Finds the best matching `AnimationClip` for a logical unit state using exact
 * names first, then substring aliases, and finally logical fallback states.
 */
export function resolveClipForState(
  clips: readonly THREE.AnimationClip[],
  state: UnitAnimState,
): THREE.AnimationClip | null {
  if (!clips.length) return null
  const tryOrder: UnitAnimState[] = [state, ...CLIP_FALLBACKS[state]]

  for (const candidateState of tryOrder) {
    const aliases = CLIP_ALIASES[candidateState]
    // 1. Exact lowercase match
    for (const alias of aliases) {
      const aLower = alias.toLowerCase()
      const exact = clips.find((c) => c.name.toLowerCase() === aLower)
      if (exact) return exact
    }
    // 2. Partial match
    for (const alias of aliases) {
      const aLower = alias.toLowerCase()
      const partial = clips.find((c) => c.name.toLowerCase().includes(aLower))
      if (partial) return partial
    }
  }
  return clips[0] || null
}

interface UnitAnimEntry {
  id: string
  root: THREE.Object3D
  mixer: THREE.AnimationMixer
  actions: Partial<Record<UnitAnimState, THREE.AnimationAction>>
  fidgetActions: THREE.AnimationAction[]
  activeFidgetAction: THREE.AnimationAction | null
  currentState: UnitAnimState
  currentAction: THREE.AnimationAction | null
  isDowned: boolean
  phaseOffset: number
  rngState: number
  baseIdleRate: number
  idleElapsed: number
  nextFidgetIn: number
  procFidget: { elapsed: number; duration: number; yawDir: number; pitchDir: number } | null
  headBone: THREE.Object3D | null
  upperSpineBone: THREE.Object3D | null
  appliedProcHeadYaw: number
  appliedProcHeadPitch: number
  appliedProcSpineYaw: number
  isStaticProcedural?: boolean
  stateElapsed?: number
  basePosY?: number
  onFinished: (ev: { action: THREE.AnimationAction }) => void
}

/**
 * Manages per-unit `THREE.AnimationMixer` instances with smooth 0.15s crossfading,
 * automatic one-shot return-to-idle transitions, downed pose clamping, and clean
 * resource disposal.
 */
export class UnitAnimator {
  private entries = new Map<string, UnitAnimEntry>()

  public registerUnit(
    id: string,
    root: THREE.Object3D,
    clips: readonly THREE.AnimationClip[],
    initialState: UnitAnimState = 'idle',
  ): void {
    this.unregisterUnit(id)

    const mixer = new THREE.AnimationMixer(root)
    const actions: Partial<Record<UnitAnimState, THREE.AnimationAction>> = {}
    const isStaticProcedural = clips.length === 0

    const allStates: UnitAnimState[] = [
      'idle',
      'walk',
      'attack_melee',
      'cast_spell',
      'shoot_bow',
      'hit_flinch',
      'jump_leap',
      'downed',
    ]

    for (const state of allStates) {
      const clip = resolveClipForState(clips, state)
      if (!clip) continue
      const action = mixer.clipAction(clip)
      if (LOOPING_STATES.has(state)) {
        action.setLoop(THREE.LoopRepeat, Infinity)
        action.clampWhenFinished = false
      } else {
        action.setLoop(THREE.LoopOnce, 1)
        action.clampWhenFinished = state === 'downed'
      }
      actions[state] = action
    }

    // Discover optional organic idle fidget clips (e.g. idle_glance, idle_shift)
    const fidgetActions: THREE.AnimationAction[] = []
    for (const fName of FIDGET_CLIP_NAMES) {
      const fClip = clips.find((c) => c.name.toLowerCase() === fName)
      if (!fClip) continue
      const fAction = mixer.clipAction(fClip)
      fAction.setLoop(THREE.LoopOnce, 1)
      fAction.clampWhenFinished = false
      fidgetActions.push(fAction)
    }

    // Deterministic phase & PRNG seed per unit ID so party/horde idle animations never march in lockstep
    let hash = 0x811c9dc5
    for (let i = 0; i < id.length; i++) {
      hash ^= id.charCodeAt(i)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
    const phaseOffset = ((hash % 1000) / 1000) * 6.5
    const baseIdleRate = 0.78 + ((hash % 31) / 30) * 0.30 // 0.78x .. 1.08x breathing tempo variance

    const entry: UnitAnimEntry = {
      id,
      root,
      mixer,
      actions,
      fidgetActions,
      activeFidgetAction: null,
      currentState: initialState,
      currentAction: null,
      isDowned: initialState === 'downed',
      phaseOffset,
      rngState: hash || 1337,
      baseIdleRate,
      idleElapsed: phaseOffset,
      nextFidgetIn: 2.8 + ((hash % 97) / 97) * 7.5,
      procFidget: null,
      headBone: resolveSocketNode(root, 'Socket_Head')?.node ?? root.getObjectByName('Head') ?? null,
      upperSpineBone: resolveSocketNode(root, 'Socket_Back')?.node ?? root.getObjectByName('Spine_Upper') ?? null,
      appliedProcHeadYaw: 0,
      appliedProcHeadPitch: 0,
      appliedProcSpineYaw: 0,
      isStaticProcedural,
      stateElapsed: 0,
      basePosY: root.position.y,
      onFinished: ({ action }) => {
        const current = this.entries.get(id)
        if (!current) return
        if (current.activeFidgetAction === action) {
          current.activeFidgetAction = null
          const idleAct = current.actions.idle
          if (idleAct && current.currentState === 'idle' && !current.isDowned) {
            idleAct.enabled = true
            idleAct.setEffectiveWeight(1)
            idleAct.reset()
            idleAct.play()
            action.crossFadeTo(idleAct, 0.55, true)
            current.currentAction = idleAct
          }
          return
        }
        if (current.currentAction !== action) return
        if (current.currentState === 'downed' || current.isDowned) return
        if (!LOOPING_STATES.has(current.currentState)) {
          this.playState(id, 'idle', 0.16)
        }
      },
    }

    mixer.addEventListener('finished', entry.onFinished)
    this.entries.set(id, entry)

    const startAction = actions[initialState] ?? actions.idle ?? Object.values(actions)[0] ?? null
    if (startAction) {
      startAction.reset()
      startAction.time = LOOPING_STATES.has(initialState) ? phaseOffset % Math.max(0.1, startAction.getClip().duration) : 0
      startAction.play()
      entry.currentAction = startAction
      entry.currentState = actions[initialState] ? initialState : 'idle'
    }
    mixer.update(0)
  }

  public hasUnit(id: string): boolean {
    return this.entries.has(id)
  }

  public getCurrentState(id: string): UnitAnimState | null {
    return this.entries.get(id)?.currentState ?? null
  }

  public playState(id: string, state: UnitAnimState, fadeSec = 0.15): boolean {
    const entry = this.entries.get(id)
    if (!entry) return false

    if (entry.isStaticProcedural) {
      entry.isDowned = state === 'downed'
      entry.currentState = state
      entry.stateElapsed = 0
      return true
    }

    const nextAction = entry.actions[state] ?? entry.actions.idle
    if (!nextAction) return false

    entry.isDowned = state === 'downed'
    const isOneShot = !LOOPING_STATES.has(state)

    if (entry.currentState === state && entry.currentAction === nextAction) {
      if (!isOneShot) return true
      // Re-trigger same one-shot action cleanly from frame 0
      nextAction.reset()
      nextAction.play()
      return true
    }

    const prevAction = entry.activeFidgetAction || entry.currentAction
    entry.activeFidgetAction = null
    entry.procFidget = null
    this.clearProceduralFidget(entry)
    nextAction.enabled = true
    nextAction.setEffectiveWeight(1)
    nextAction.setEffectiveTimeScale(state === 'walk' ? 1.15 : state === 'idle' ? entry.baseIdleRate : 1.0)

    if (prevAction && prevAction !== nextAction) {
      nextAction.reset()
      nextAction.play()
      prevAction.crossFadeTo(nextAction, Math.max(0.02, fadeSec), true)
    } else {
      nextAction.reset()
      nextAction.fadeIn(Math.max(0.02, fadeSec))
      nextAction.play()
    }

    entry.currentAction = nextAction
    entry.currentState = state
    return true
  }

  public setDowned(id: string, downed: boolean): void {
    const entry = this.entries.get(id)
    if (!entry) return
    if (downed && !entry.isDowned) {
      this.playState(id, 'downed', 0.18)
    } else if (!downed && entry.isDowned) {
      entry.isDowned = false
      this.playState(id, 'idle', 0.2)
    }
  }

  private clearProceduralFidget(entry: UnitAnimEntry): void {
    if (entry.headBone && (entry.appliedProcHeadYaw !== 0 || entry.appliedProcHeadPitch !== 0)) {
      entry.headBone.rotation.y -= entry.appliedProcHeadYaw
      entry.headBone.rotation.x -= entry.appliedProcHeadPitch
    }
    if (entry.upperSpineBone && entry.appliedProcSpineYaw !== 0) {
      entry.upperSpineBone.rotation.y -= entry.appliedProcSpineYaw
    }
    entry.appliedProcHeadYaw = 0
    entry.appliedProcHeadPitch = 0
    entry.appliedProcSpineYaw = 0
  }

  public update(deltaSec: number): void {
    const dt = Math.min(0.1, Math.max(0, deltaSec))
    if (dt <= 0) return
    for (const entry of this.entries.values()) {
      if (entry.isStaticProcedural) {
        entry.idleElapsed += dt
        entry.stateElapsed = (entry.stateElapsed ?? 0) + dt
        const baseY = entry.basePosY ?? 0
        if (entry.isDowned || entry.currentState === 'downed') {
          entry.root.rotation.x = THREE.MathUtils.lerp(entry.root.rotation.x, -Math.PI * 0.45, Math.min(1, dt * 8))
          entry.root.position.y = baseY + 0.08
        } else {
          entry.root.rotation.x = THREE.MathUtils.lerp(entry.root.rotation.x, 0, Math.min(1, dt * 10))
          if (entry.currentState === 'walk') {
            entry.root.position.y = baseY + Math.abs(Math.sin(entry.idleElapsed * 9.0)) * 0.045
            entry.root.rotation.z = Math.sin(entry.idleElapsed * 9.0) * 0.04
          } else if (entry.currentState === 'attack_melee' || entry.currentState === 'cast_spell' || entry.currentState === 'shoot_bow') {
            const t = entry.stateElapsed
            if (t >= 0.48) {
              entry.currentState = 'idle'
              entry.stateElapsed = 0
              entry.root.position.z = 0
            } else {
              const lunge = Math.sin((t / 0.48) * Math.PI)
              entry.root.position.z = lunge * 0.18
              entry.root.rotation.x = lunge * 0.16
            }
          } else if (entry.currentState === 'hit_flinch') {
            const t = entry.stateElapsed
            if (t >= 0.35) {
              entry.currentState = 'idle'
              entry.stateElapsed = 0
            } else {
              entry.root.rotation.z = Math.sin(t * 42) * 0.09
            }
          } else {
            // Subtle breathing scale pulse + gentle idle sway
            const breath = 1 + Math.sin(entry.idleElapsed * 2.1 + entry.phaseOffset) * 0.012
            entry.root.scale.set(1, breath, 1)
            entry.root.position.y = baseY
            entry.root.rotation.z = Math.sin(entry.idleElapsed * 1.1 + entry.phaseOffset) * 0.015
          }
        }
        continue
      }

      // Remove previous frame's additive micro-fidget before mixer updates pose
      this.clearProceduralFidget(entry)

      const inCalmIdle = entry.currentState === 'idle' && !entry.isDowned
      if (inCalmIdle && !entry.activeFidgetAction) {
        entry.idleElapsed += dt
        // Aperiodic dual-sine breathing speed modulation so idle never looks like a rigid metronome
        const tempoDrift =
          1.0 +
          Math.sin(entry.idleElapsed * 0.13 + entry.phaseOffset) * 0.08 +
          Math.cos(entry.idleElapsed * 0.23 + entry.phaseOffset * 1.7) * 0.05
        entry.actions.idle?.setEffectiveTimeScale(entry.baseIdleRate * tempoDrift)

        entry.nextFidgetIn -= dt
        if (entry.nextFidgetIn <= 0) {
          // Next fidget triggers anywhere between 5.5s and 15.5s
          entry.nextFidgetIn = 5.5 + nextRand01(entry) * 10.0
          if (entry.fidgetActions.length > 0 && nextRand01(entry) < 0.72) {
            const pickIdx = Math.floor(nextRand01(entry) * entry.fidgetActions.length)
            const fAct = entry.fidgetActions[pickIdx]
            const baseAct = entry.currentAction ?? entry.actions.idle
            if (fAct && baseAct && fAct !== baseAct) {
              fAct.enabled = true
              fAct.setEffectiveWeight(1)
              fAct.setEffectiveTimeScale(0.86 + nextRand01(entry) * 0.24)
              fAct.reset()
              fAct.play()
              baseAct.crossFadeTo(fAct, 0.50, true)
              entry.activeFidgetAction = fAct
              entry.currentAction = fAct
            }
          } else {
            entry.procFidget = {
              elapsed: 0,
              duration: 2.6 + nextRand01(entry) * 1.8,
              yawDir: nextRand01(entry) < 0.5 ? -1 : 1,
              pitchDir: (nextRand01(entry) - 0.5) * 0.6,
            }
          }
        }
      }

      entry.mixer.update(dt)

      // Apply smooth subtle additive watchful micro-glance if active during idle
      if (inCalmIdle && entry.procFidget && !entry.activeFidgetAction) {
        entry.procFidget.elapsed += dt
        const u = entry.procFidget.elapsed / entry.procFidget.duration
        if (u >= 1) {
          entry.procFidget = null
        } else {
          const w = easeSmoothPulse(u)
          const headYaw = w * entry.procFidget.yawDir * 0.11
          const headPitch = w * entry.procFidget.pitchDir * 0.04
          const spineYaw = w * entry.procFidget.yawDir * 0.03
          if (entry.headBone) {
            entry.headBone.rotation.y += headYaw
            entry.headBone.rotation.x += headPitch
            entry.appliedProcHeadYaw = headYaw
            entry.appliedProcHeadPitch = headPitch
          }
          if (entry.upperSpineBone) {
            entry.upperSpineBone.rotation.y += spineYaw
            entry.appliedProcSpineYaw = spineYaw
          }
        }
      }
    }
  }

  public unregisterUnit(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    entry.mixer.removeEventListener('finished', entry.onFinished)
    entry.mixer.stopAllAction()
    entry.mixer.uncacheRoot(entry.root)
    this.entries.delete(id)
  }

  public dispose(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.unregisterUnit(id)
    }
  }
}

