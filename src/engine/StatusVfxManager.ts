import * as THREE from 'three'
import { disposeObject3D } from './disposeUtils'

export type StatusEffectVisualKey =
  | 'burning'
  | 'poisoned'
  | 'frozen'
  | 'rooted'
  | 'stunned'
  | 'blessed'
  | 'warded'
  | 'raged'
  | 'hasted'
  | 'dipped'
  | 'hexed'

interface ParticleItem {
  mesh: THREE.Mesh
  angle: number
  phase: number
  radius: number
  baseY: number
  speed: number
}

interface EffectEntry {
  key: StatusEffectVisualKey
  group: THREE.Group
  ring?: THREE.Mesh
  secondaryRing?: THREE.Mesh
  shell?: THREE.Mesh
  particles: ParticleItem[]
}

interface UnitVfxState {
  entityId: string
  unitRoot: THREE.Object3D
  container: THREE.Group
  effects: Map<StatusEffectVisualKey, EffectEntry>
  signature: string
}

const CONDITION_TO_VISUAL: Record<string, StatusEffectVisualKey> = {
  burning: 'burning',
  poisoned: 'poisoned',
  frozen: 'frozen',
  rooted: 'rooted',
  entangled: 'rooted',
  restrained: 'rooted',
  stunned: 'stunned',
  dazed: 'stunned',
  paralyzed: 'stunned',
  blessed: 'blessed',
  sanctified: 'blessed',
  warded: 'warded',
  iron_bulwark: 'warded',
  shadow_clone: 'warded',
  shielded: 'warded',
  raged: 'raged',
  enraged: 'raged',
  frenzied: 'raged',
  hasted: 'hasted',
  call_of_the_wild: 'hasted',
  dipped: 'dipped',
  empowered: 'dipped',
  hexed: 'hexed',
  marked: 'hexed',
  death_marked: 'hexed',
  cursed: 'hexed',
  holy_branded: 'blessed',
  viciously_mocked: 'hexed',
}

function markPostGbufferExcluded(obj: THREE.Object3D): void {
  if (obj instanceof THREE.Mesh) {
    obj.userData.excludeFromPostGbuffer = true
    obj.castShadow = false
    obj.receiveShadow = false
  }
}

/**
 * Manages live animated 3D status/condition overlays attached cleanly to each unit token.
 * Headless-safe (pure Three.js primitives, zero DOM requirements) and excluded from GTAO/Bokeh G-buffers.
 */
export class StatusVfxManager {
  private units = new Map<string, UnitVfxState>()

  // Shared lightweight geometries across all units & effects (disposed in dispose())
  private emberGeo = new THREE.OctahedronGeometry(0.045, 0)
  private sporeGeo = new THREE.SphereGeometry(0.042, 6, 5)
  private iceShardGeo = new THREE.ConeGeometry(0.075, 0.34, 5)
  private starGeo = new THREE.OctahedronGeometry(0.065, 0)
  private ringGeo = new THREE.TorusGeometry(0.46, 0.02, 6, 22)
  private windRingGeo = new THREE.TorusGeometry(0.44, 0.014, 6, 22)
  private wardShellGeo = new THREE.IcosahedronGeometry(0.56, 1)

  constructor() {
    this.ringGeo.rotateX(Math.PI / 2)
    this.windRingGeo.rotateX(Math.PI / 2)
  }

  public syncUnit(entityId: string, unitRoot: THREE.Object3D, conditions: readonly string[]): void {
    const desiredKeys = new Set<StatusEffectVisualKey>()
    for (const raw of conditions) {
      const norm = raw.toLowerCase().trim()
      const mapped = CONDITION_TO_VISUAL[norm]
      if (mapped) desiredKeys.add(mapped)
    }

    if (desiredKeys.size === 0) {
      this.removeUnit(entityId)
      return
    }

    const sortedKeys = Array.from(desiredKeys).sort()
    const nextSig = sortedKeys.join(',')
    let state = this.units.get(entityId)

    if (state && state.unitRoot !== unitRoot) {
      this.removeUnit(entityId)
      state = undefined
    }

    if (state && state.signature === nextSig) {
      return
    }

    if (!state) {
      const container = new THREE.Group()
      container.name = `statusVfx_${entityId}`
      container.userData.skipPostGbufferSubtree = true
      container.userData.excludeFromPostGbuffer = true
      unitRoot.add(container)
      state = {
        entityId,
        unitRoot,
        container,
        effects: new Map(),
        signature: '',
      }
      this.units.set(entityId, state)
    }

    // Remove stale effects no longer present
    for (const [k, entry] of state.effects.entries()) {
      if (!desiredKeys.has(k)) {
        state.container.remove(entry.group)
        this.disposeEffectEntry(entry)
        state.effects.delete(k)
      }
    }

    // Add newly active effects
    for (const k of sortedKeys) {
      if (!state.effects.has(k)) {
        const built = this.buildEffect(k)
        state.effects.set(k, built)
        state.container.add(built.group)
      }
    }

    state.signature = nextSig
  }

  public removeUnit(entityId: string): void {
    const state = this.units.get(entityId)
    if (!state) return
    state.unitRoot.remove(state.container)
    for (const entry of state.effects.values()) {
      this.disposeEffectEntry(entry)
    }
    state.effects.clear()
    this.units.delete(entityId)
  }

  public getActiveEffectKeys(entityId: string): StatusEffectVisualKey[] {
    const st = this.units.get(entityId)
    return st ? Array.from(st.effects.keys()) : []
  }

  public update(delta: number, elapsedSec: number): void {
    if (this.units.size === 0) return
    const dt = Math.min(0.08, Math.max(0, delta))

    for (const state of this.units.values()) {
      for (const entry of state.effects.values()) {
        this.animateEffect(entry, dt, elapsedSec)
      }
    }
  }

  public clear(): void {
    for (const id of Array.from(this.units.keys())) {
      this.removeUnit(id)
    }
  }

  public dispose(): void {
    this.clear()
    this.emberGeo.dispose()
    this.sporeGeo.dispose()
    this.iceShardGeo.dispose()
    this.starGeo.dispose()
    this.ringGeo.dispose()
    this.windRingGeo.dispose()
    this.wardShellGeo.dispose()
  }

  private disposeEffectEntry(entry: EffectEntry): void {
    const sharedGeos = new Set<unknown>([
      this.emberGeo,
      this.sporeGeo,
      this.iceShardGeo,
      this.starGeo,
      this.ringGeo,
      this.windRingGeo,
      this.wardShellGeo,
    ])
    disposeObject3D(entry.group, sharedGeos, true)
  }

  private buildEffect(key: StatusEffectVisualKey): EffectEntry {
    const group = new THREE.Group()
    group.name = `vfx_${key}`
    group.userData.skipPostGbufferSubtree = true
    group.userData.excludeFromPostGbuffer = true
    const particles: ParticleItem[] = []
    let ring: THREE.Mesh | undefined
    let secondaryRing: THREE.Mesh | undefined
    let shell: THREE.Mesh | undefined

    if (key === 'burning') {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      ring = new THREE.Mesh(this.ringGeo, ringMat)
      ring.position.y = 0.08
      markPostGbufferExcluded(ring)
      group.add(ring)

      for (let i = 0; i < 8; i++) {
        const isCore = i % 2 === 0
        const mat = new THREE.MeshBasicMaterial({
          color: isCore ? 0xfef08a : 0xff5500,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
        const m = new THREE.Mesh(this.emberGeo, mat)
        const ang = (i / 8) * Math.PI * 2
        const radius = 0.28 + (i % 3) * 0.07
        m.position.set(Math.cos(ang) * radius, 0.18 + (i % 4) * 0.22, Math.sin(ang) * radius)
        markPostGbufferExcluded(m)
        group.add(m)
        particles.push({ mesh: m, angle: ang, phase: i * 0.78, radius, baseY: 0.16, speed: 1.05 + (i % 3) * 0.25 })
      }
    } else if (key === 'poisoned') {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x84cc16,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
      ring = new THREE.Mesh(this.ringGeo, ringMat)
      ring.position.y = 0.08
      ring.scale.setScalar(0.92)
      markPostGbufferExcluded(ring)
      group.add(ring)

      for (let i = 0; i < 7; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xa3e635 : 0x4ade80,
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
        })
        const m = new THREE.Mesh(this.sporeGeo, mat)
        const ang = (i / 7) * Math.PI * 2
        const radius = 0.30 + (i % 2) * 0.08
        m.position.set(Math.cos(ang) * radius, 0.35 + (i % 4) * 0.2, Math.sin(ang) * radius)
        markPostGbufferExcluded(m)
        group.add(m)
        particles.push({ mesh: m, angle: ang, phase: i * 0.9, radius, baseY: 0.28, speed: 0.68 + (i % 3) * 0.14 })
      }
    } else if (key === 'frozen') {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      })
      ring = new THREE.Mesh(this.ringGeo, ringMat)
      ring.position.y = 0.06
      markPostGbufferExcluded(ring)
      group.add(ring)

      for (let i = 0; i < 6; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xa5f3fc : 0x38bdf8,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        })
        const shard = new THREE.Mesh(this.iceShardGeo, mat)
        const ang = (i / 6) * Math.PI * 2
        const radius = 0.36
        shard.position.set(Math.cos(ang) * radius, 0.22, Math.sin(ang) * radius)
        shard.rotation.set(Math.sin(ang) * 0.42, -ang, Math.cos(ang) * 0.42)
        markPostGbufferExcluded(shard)
        group.add(shard)
        particles.push({ mesh: shard, angle: ang, phase: i, radius, baseY: 0.22, speed: 0 })
      }
    } else if (key === 'rooted') {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x3f6212,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
      ring = new THREE.Mesh(this.ringGeo, ringMat)
      ring.position.y = 0.08
      markPostGbufferExcluded(ring)
      group.add(ring)

      for (let i = 0; i < 6; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0x5c3d24 : 0x4d7c0f,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        })
        const root = new THREE.Mesh(this.iceShardGeo, mat)
        const ang = (i / 6) * Math.PI * 2 + 0.3
        const radius = 0.34
        root.position.set(Math.cos(ang) * radius, 0.20, Math.sin(ang) * radius)
        root.rotation.set(-Math.sin(ang) * 0.48, -ang, -Math.cos(ang) * 0.48)
        markPostGbufferExcluded(root)
        group.add(root)
        particles.push({ mesh: root, angle: ang, phase: i, radius, baseY: 0.20, speed: 0 })
      }
    } else if (key === 'stunned') {
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xfde047,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
        const star = new THREE.Mesh(this.starGeo, mat)
        const ang = (i / 3) * Math.PI * 2
        star.position.set(Math.cos(ang) * 0.28, 2.02, Math.sin(ang) * 0.28)
        markPostGbufferExcluded(star)
        group.add(star)
        particles.push({ mesh: star, angle: ang, phase: i * 2.09, radius: 0.28, baseY: 2.02, speed: 3.4 })
      }
    } else if (key === 'blessed') {
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      ring = new THREE.Mesh(this.windRingGeo, haloMat)
      ring.position.y = 1.88
      ring.scale.setScalar(0.65)
      markPostGbufferExcluded(ring)
      group.add(ring)

      for (let i = 0; i < 6; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
        const mote = new THREE.Mesh(this.emberGeo, mat)
        const ang = (i / 6) * Math.PI * 2
        mote.scale.setScalar(0.75)
        markPostGbufferExcluded(mote)
        group.add(mote)
        particles.push({ mesh: mote, angle: ang, phase: i * 1.04, radius: 0.34, baseY: 0.25, speed: 0.85 })
      }
    } else if (key === 'warded') {
      const shellMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.22,
        wireframe: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      shell = new THREE.Mesh(this.wardShellGeo, shellMat)
      shell.position.y = 0.92
      shell.scale.set(0.92, 1.35, 0.92)
      markPostGbufferExcluded(shell)
      group.add(shell)
    } else if (key === 'raged') {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.74,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      ring = new THREE.Mesh(this.ringGeo, ringMat)
      ring.position.y = 0.08
      markPostGbufferExcluded(ring)
      group.add(ring)

      for (let i = 0; i < 6; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xf87171 : 0xdc2626,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
        const wisp = new THREE.Mesh(this.emberGeo, mat)
        const ang = (i / 6) * Math.PI * 2
        markPostGbufferExcluded(wisp)
        group.add(wisp)
        particles.push({ mesh: wisp, angle: ang, phase: i * 1.05, radius: 0.36, baseY: 0.2, speed: 1.3 })
      }
    } else if (key === 'hasted') {
      const mat1 = new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      ring = new THREE.Mesh(this.windRingGeo, mat1)
      ring.position.y = 0.62
      ring.rotation.x = 0.28
      markPostGbufferExcluded(ring)
      group.add(ring)

      const mat2 = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      secondaryRing = new THREE.Mesh(this.windRingGeo, mat2)
      secondaryRing.position.y = 1.06
      secondaryRing.rotation.z = -0.28
      markPostGbufferExcluded(secondaryRing)
      group.add(secondaryRing)
    } else if (key === 'dipped') {
      for (let i = 0; i < 5; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xf97316 : 0xfde047,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
        const spark = new THREE.Mesh(this.emberGeo, mat)
        spark.scale.setScalar(0.85)
        const ang = (i / 5) * Math.PI * 2
        markPostGbufferExcluded(spark)
        group.add(spark)
        particles.push({ mesh: spark, angle: ang, phase: i * 1.25, radius: 0.28, baseY: 0.86, speed: 2.8 })
      }
    } else if (key === 'hexed') {
      const sigilMat = new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const sigil = new THREE.Mesh(this.starGeo, sigilMat)
      sigil.position.set(0, 2.04, 0)
      sigil.scale.set(1.3, 1.8, 1.3)
      markPostGbufferExcluded(sigil)
      group.add(sigil)
      particles.push({ mesh: sigil, angle: 0, phase: 0, radius: 0, baseY: 2.04, speed: 2.4 })
    }

    return { key, group, ring, secondaryRing, shell, particles }
  }

  private animateEffect(entry: EffectEntry, dt: number, elapsedSec: number): void {
    const key = entry.key
    if (key === 'burning' || key === 'raged') {
      if (entry.ring) {
        const pulse = 0.92 + Math.sin(elapsedSec * 9.0) * 0.08
        entry.ring.scale.setScalar(pulse)
        const mat = entry.ring.material as THREE.MeshBasicMaterial
        mat.opacity = 0.45 + 0.24 * Math.sin(elapsedSec * 11.0)
      }
      for (const p of entry.particles) {
        p.angle += dt * (key === 'raged' ? 2.4 : 1.5)
        const cycle = (elapsedSec * p.speed + p.phase) % 1.0
        p.mesh.position.set(
          Math.cos(p.angle) * (p.radius * (1 - cycle * 0.25)),
          p.baseY + cycle * 1.35,
          Math.sin(p.angle) * (p.radius * (1 - cycle * 0.25))
        )
        p.mesh.rotation.y += dt * 4.0
        const s = 1.0 - cycle * 0.55
        p.mesh.scale.setScalar(Math.max(0.2, s))
      }
    } else if (key === 'poisoned') {
      if (entry.ring) {
        const mat = entry.ring.material as THREE.MeshBasicMaterial
        mat.opacity = 0.35 + 0.16 * Math.sin(elapsedSec * 4.5)
      }
      for (const p of entry.particles) {
        p.angle += dt * 1.1
        const cycle = (elapsedSec * p.speed + p.phase) % 1.0
        p.mesh.position.set(
          Math.cos(p.angle) * p.radius,
          p.baseY + cycle * 1.15,
          Math.sin(p.angle) * p.radius
        )
        const s = 0.7 + Math.sin(cycle * Math.PI) * 0.5
        p.mesh.scale.setScalar(s)
      }
    } else if (key === 'frozen' || key === 'rooted') {
      if (entry.ring) {
        const mat = entry.ring.material as THREE.MeshBasicMaterial
        mat.opacity = (key === 'frozen' ? 0.52 : 0.68) + 0.1 * Math.sin(elapsedSec * 3.0)
      }
    } else if (key === 'stunned') {
      for (const p of entry.particles) {
        p.angle += dt * p.speed
        p.mesh.position.set(
          Math.cos(p.angle) * p.radius,
          p.baseY + Math.sin(elapsedSec * 5.0 + p.phase) * 0.06,
          Math.sin(p.angle) * p.radius
        )
        p.mesh.rotation.y += dt * 5.0
      }
    } else if (key === 'blessed') {
      if (entry.ring) {
        entry.ring.position.y = 1.88 + Math.sin(elapsedSec * 2.8) * 0.05
      }
      for (const p of entry.particles) {
        p.angle += dt * 1.2
        const cycle = (elapsedSec * p.speed + p.phase) % 1.0
        p.mesh.position.set(
          Math.cos(p.angle) * p.radius,
          p.baseY + cycle * 1.45,
          Math.sin(p.angle) * p.radius
        )
      }
    } else if (key === 'warded' && entry.shell) {
      entry.shell.rotation.y += dt * 1.15
      const mat = entry.shell.material as THREE.MeshBasicMaterial
      mat.opacity = 0.16 + 0.09 * Math.sin(elapsedSec * 4.0)
    } else if (key === 'hasted') {
      if (entry.ring) entry.ring.rotation.z += dt * 4.2
      if (entry.secondaryRing) entry.secondaryRing.rotation.z -= dt * 3.8
    } else if (key === 'dipped') {
      for (const p of entry.particles) {
        p.angle += dt * p.speed
        p.mesh.position.set(
          Math.cos(p.angle) * p.radius,
          p.baseY + Math.sin(elapsedSec * 7.0 + p.phase) * 0.16,
          Math.sin(p.angle) * p.radius
        )
      }
    } else if (key === 'hexed') {
      for (const p of entry.particles) {
        p.mesh.position.y = p.baseY + Math.sin(elapsedSec * 3.2) * 0.08
        p.mesh.rotation.y += dt * p.speed
      }
    }
  }
}
