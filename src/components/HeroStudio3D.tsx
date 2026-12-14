import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Appearance, ArchetypeId, Entity, RaceId } from '../../shared/types'
import { AssetLoader } from '../engine/AssetLoader'
import { CharacterAssembler } from '../engine/CharacterAssembler'
import { disposeObject3D } from '../engine/disposeUtils'
import { UnitAnimator, type UnitAnimState } from '../engine/UnitAnimator'

interface HeroStudio3DProps {
  appearance: Appearance
  raceId: RaceId
  archetypeId: ArchetypeId
  name?: string
  pronouns?: string
  raceName: string
  archetypeName: string
  height?: number
}

export const HeroStudio3D: React.FC<HeroStudio3DProps> = ({
  appearance,
  raceId,
  archetypeId,
  name,
  pronouns,
  raceName,
  archetypeName,
  height = 225,
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const [webglReady, setWebglReady] = useState(true)
  const [assetLoaded, setAssetLoaded] = useState(false)

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    turntable: THREE.Group
    assetLoader: AssetLoader
    assembler: CharacterAssembler
    animator: UnitAnimator
    activeRoot: THREE.Object3D | null
    azimuth: number
    dragging: boolean
    lastX: number
    rafId: number
  } | null>(null)

  useEffect(() => {
    const host = containerRef.current
    if (!host) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    } catch {
      setWebglReady(false)
      return
    }

    const w = Math.max(180, host.clientWidth || 260)
    const h = Math.max(160, host.clientHeight || height)
    renderer.setSize(w, h)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.18
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const pmremGenerator = new THREE.PMREMGenerator(renderer)
    const roomEnv = new RoomEnvironment()
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04)
    roomEnv.dispose()
    scene.environment = envRT.texture
    if ('environmentIntensity' in scene) {
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.72
    }

    const camera = new THREE.PerspectiveCamera(32, w / h, 0.1, 30)
    camera.position.set(0, 1.02, 2.75)
    camera.lookAt(0, 0.72, 0)

    // BG3 Studio Pedestal Lighting (warm key + cool rim + subtle fill)
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e1b2e, 0.9)
    scene.add(hemi)

    const keyLight = new THREE.DirectionalLight(0xffd7a3, 2.5)
    keyLight.position.set(2.2, 3.4, 2.6)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(512, 512)
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 1.8)
    rimLight.position.set(-2.4, 2.4, -2.2)
    scene.add(rimLight)

    const fillLight = new THREE.DirectionalLight(0xfde68a, 0.55)
    fillLight.position.set(-1.5, 1.0, 2.2)
    scene.add(fillLight)

    const turntable = new THREE.Group()
    scene.add(turntable)

    // Basalt plinth + brushed gold trim under hero boots
    const plinthBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.52, 0.08, 32),
      new THREE.MeshStandardMaterial({ color: 0x141722, metalness: 0.45, roughness: 0.55 }),
    )
    plinthBase.position.y = -0.04
    plinthBase.receiveShadow = true
    turntable.add(plinthBase)

    const plinthTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.45, 0.024, 32),
      new THREE.MeshStandardMaterial({ color: 0x262b3a, metalness: 0.25, roughness: 0.78 }),
    )
    plinthTop.position.y = 0.008
    plinthTop.receiveShadow = true
    turntable.add(plinthTop)

    const plinthRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.47, 0.016, 10, 36),
      new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.85, roughness: 0.25 }),
    )
    plinthRing.rotation.x = Math.PI / 2
    plinthRing.position.y = 0.002
    turntable.add(plinthRing)

    const assetLoader = new AssetLoader()
    assetLoader.initWithRenderer(renderer)
    const assembler = new CharacterAssembler(assetLoader)
    const animator = new UnitAnimator()

    const state = {
      renderer,
      scene,
      camera,
      turntable,
      assetLoader,
      assembler,
      animator,
      activeRoot: null as THREE.Object3D | null,
      azimuth: 0.28,
      dragging: false,
      lastX: 0,
      rafId: 0,
    }
    engineRef.current = state

    const ro = new ResizeObserver(() => {
      if (!host) return
      const nw = Math.max(180, host.clientWidth)
      const nh = Math.max(160, host.clientHeight)
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.setSize(nw, nh)
    })
    ro.observe(host)

    let prev = performance.now()
    const loop = () => {
      state.rafId = requestAnimationFrame(loop)
      const now = performance.now()
      const dt = Math.min(0.08, (now - prev) / 1000)
      prev = now

      if (!state.dragging) {
        state.azimuth += dt * 0.16
      }
      state.turntable.rotation.y = state.azimuth
      state.animator.update(dt)
      renderer.render(scene, camera)
    }
    state.rafId = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(state.rafId)
      ro.disconnect()
      animator.dispose()
      if (state.activeRoot) {
        turntable.remove(state.activeRoot)
        disposeObject3D(state.activeRoot, assetLoader.getProtectedResources())
      }
      turntable.traverse((child) => {
        const mesh = child as THREE.Mesh
        if (mesh.isMesh) {
          mesh.geometry?.dispose()
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose())
          else mesh.material?.dispose()
        }
      })
      assetLoader.dispose()
      envRT.dispose()
      pmremGenerator.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement)
      }
      engineRef.current = null
    }
  }, [height])

  // Rebuild modular 3D miniature cleanly whenever race, class, or appearance changes
  const appearanceSig = JSON.stringify({ appearance, raceId, archetypeId, name, pronouns })
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    let cancelled = false

    const previewEntity: Entity = {
      id: 'hero-creator-preview',
      name: name || 'Hero',
      pronouns,
      faction: 'party',
      x: 0,
      z: 0,
      hp: 20,
      maxHp: 20,
      defense: 12,
      speed: 6,
      attributes: { might: 12, agility: 12, resilience: 12, intellect: 10, awareness: 10, presence: 10 },
      abilities: [],
      conditions: [],
      level: 1,
      xp: 0,
      color: appearance.cloth || '#2e86de',
      race: raceId,
      archetype: archetypeId,
      appearance,
    }

    void engine.assembler
      .assembleUnit(previewEntity, {
        sceneTheme: undefined,
        includePlinthOffset: false,
        isCancelled: () => cancelled,
      })
      .then((handle) => {
        if (cancelled || !handle) return
        engine.animator.unregisterUnit('hero-preview')
        if (engine.activeRoot) {
          engine.turntable.remove(engine.activeRoot)
          disposeObject3D(engine.activeRoot, engine.assetLoader.getProtectedResources())
          engine.activeRoot = null
        }

        handle.root.position.y = 0.018
        engine.turntable.add(handle.root)
        engine.activeRoot = handle.root
        engine.animator.registerUnit('hero-preview', handle.root, handle.animations, 'idle')
        setAssetLoaded(true)
      })

    return () => {
      cancelled = true
    }
  }, [appearanceSig])

  const triggerPreviewAction = () => {
    const engine = engineRef.current
    if (!engine) return
    const ws = appearance.weaponStyle
    let state: UnitAnimState = 'attack_melee'
    if (ws === 'bow') state = 'shoot_bow'
    else if (ws === 'staff' || ws === 'wand_orb' || ws === 'grimoire_wand' || ws === 'chalice_staff') state = 'cast_spell'
    engine.animator.playState('hero-preview', state, 0.1)
  }

  return (
    <div
      style={{
        height: `${height}px`,
        background: 'radial-gradient(circle at 50% 60%, rgba(212,175,55,0.22) 0%, rgba(11,15,24,0.95) 75%)',
        border: '1px solid var(--border-gold)',
        borderRadius: '8px',
        position: 'relative',
        overflow: 'hidden',
        userSelect: 'none',
        cursor: webglReady ? 'grab' : 'default',
      }}
      onPointerDown={(e) => {
        if (!engineRef.current) return
        engineRef.current.dragging = true
        engineRef.current.lastX = e.clientX
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (!engineRef.current?.dragging) return
        const dx = e.clientX - engineRef.current.lastX
        engineRef.current.lastX = e.clientX
        engineRef.current.azimuth += dx * 0.012
      }}
      onPointerUp={(e) => {
        if (!engineRef.current) return
        engineRef.current.dragging = false
        try {
          ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
        } catch {
          // ignore if pointer already released
        }
      }}
    >
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

      {!webglReady && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '12px',
            color: 'var(--text-muted)',
          }}
        >
          3D Preview Unavailable
        </div>
      )}

      {webglReady && !assetLoaded && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '11px',
            color: 'rgba(212,175,55,0.8)',
            pointerEvents: 'none',
          }}
        >
          Forging 3D miniature...
        </div>
      )}

      {/* Top hints + interactive combat pose trigger */}
      <div
        style={{
          position: 'absolute',
          top: '6px',
          left: '8px',
          right: '8px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          pointerEvents: 'none',
        }}
      >
        <span style={{ fontSize: '9.5px', color: 'rgba(226,232,240,0.65)', letterSpacing: '0.04em' }}>
          ⟳ Drag to rotate
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            triggerPreviewAction()
          }}
          style={{
            pointerEvents: 'auto',
            background: 'rgba(20, 24, 34, 0.85)',
            border: '1px solid rgba(212,175,55,0.45)',
            borderRadius: '4px',
            color: '#fbbf24',
            fontSize: '10px',
            padding: '2px 7px',
            cursor: 'pointer',
          }}
        >
          ⚔️ Pose
        </button>
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: '6px',
          left: 0,
          right: 0,
          textAlign: 'center',
          fontSize: '10.5px',
          color: 'var(--text-gold)',
          fontWeight: 'bold',
          textShadow: '0 1px 4px rgba(0,0,0,0.95)',
          pointerEvents: 'none',
        }}
      >
        {raceName} • {archetypeName}
      </div>
    </div>
  )
}

