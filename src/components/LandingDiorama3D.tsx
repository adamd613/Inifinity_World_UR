import React, { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { AssetLoader } from '../engine/AssetLoader'
import { InteractableAnimator } from '../engine/InteractableAnimator'
import { PropInstancer } from '../engine/PropInstancer'
import { getStoredGraphicsConfig } from '../engine/GraphicsSettings'
import { clearGroupAndDispose, disposeObject3D } from '../engine/disposeUtils'
import type { SceneBlueprint } from '../../shared/types'

/**
 * Lightweight optional 3D dark-fantasy diorama vignette rendered softly behind the Landing Page.
 * Reuses the Phase 4 Draco biome prop & interactable engines with conservative DPR caps and graceful no-WebGL fallback.
 */
export const LandingDiorama3D: React.FC = () => {
  const hostRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host || typeof window === 'undefined' || typeof document === 'undefined') return

    let renderer: THREE.WebGLRenderer | null = null
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      })
    } catch {
      return
    }

    const cfg = getStoredGraphicsConfig()
    const dprCap = Math.min(cfg.maxDpr, cfg.tier === 'performance' ? 1.0 : 1.5)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.opacity = '0.52'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.FogExp2('#090c16', 0.085)

    const camera = new THREE.PerspectiveCamera(
      38,
      (host.clientWidth || window.innerWidth) / Math.max(1, host.clientHeight || window.innerHeight),
      0.1,
      45
    )

    const hemi = new THREE.HemisphereLight('#7a8db8', '#140f19', 0.55)
    const rim = new THREE.DirectionalLight('#60a5fa', 1.15)
    rim.position.set(-4, 5, -3)
    const warm = new THREE.PointLight('#f59e0b', 1.8, 12, 1.8)
    warm.position.set(1.2, 1.4, 1.5)
    scene.add(hemi, rim, warm)

    const plinthMat = new THREE.MeshStandardMaterial({ color: '#1b1f2b', roughness: 0.85, metalness: 0.1 })
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.3, 0.45, 24), plinthMat)
    plinth.position.set(0, -0.22, 0)
    scene.add(plinth)

    const assetLoader = new AssetLoader()
    const propGroup = new THREE.Group()
    const interactableGroup = new THREE.Group()
    propGroup.position.set(-4, 0, -4)
    interactableGroup.position.set(-4, 0, -4)
    scene.add(propGroup, interactableGroup)

    const vignetteBp: SceneBlueprint = {
      id: 'landing_vignette',
      name: 'Ancient Threshold',
      description: 'Landing diorama backdrop',
      theme: 'crypt',
      width: 8,
      depth: 8,
      floorColor: '#1b1f2b',
      ambient: {
        skyColor: '#1a2033',
        groundColor: '#11141e',
        fogColor: '#090c16',
        fogDensity: 0.04,
        sunColor: '#93c5fd',
        sunIntensity: 0.8,
        timeOfDay: 'night',
      },
      obstacles: [
        { type: 'pillar', x: 1, z: 2, w: 1, d: 1 },
        { type: 'pillar', x: 6, z: 2, w: 1, d: 1 },
        { type: 'obelisk', x: 1, z: 5, w: 1, d: 1 },
        { type: 'tree', x: 6, z: 5, w: 1, d: 1 },
        { type: 'rock', x: 2, z: 6, w: 1, d: 1 },
      ],
      interactables: [
        { id: 'v_portal', type: 'portal', x: 3.5, z: 3.0, name: 'Portal', description: '', state: 'active' },
        { id: 'v_brazier_l', type: 'brazier', x: 2.3, z: 4.1, name: 'Brazier', description: '', state: 'lit' },
        { id: 'v_brazier_r', type: 'brazier', x: 4.7, z: 4.1, name: 'Brazier', description: '', state: 'lit' },
      ],
      lights: [],
      partySpawns: [],
      enemies: [],
      npcs: [],
      exits: [],
    }

    const propInstancer = new PropInstancer()
    const interactableAnimator = new InteractableAnimator()
    propInstancer.buildProps(vignetteBp, propGroup, assetLoader)
    interactableAnimator.sync(
      vignetteBp.interactables,
      interactableGroup,
      () => 0,
      assetLoader,
      assetLoader.getProtectedResources()
    )

    // Drifting golden 3D dust motes
    const moteCount = 60
    const motePos = new Float32Array(moteCount * 3)
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.sin(i * 19.3) * 0.5) * 7
      motePos[i * 3 + 1] = ((i * 0.17) % 3.2) + 0.15
      motePos[i * 3 + 2] = (Math.cos(i * 11.7) * 0.5) * 7
    }
    const moteGeo = new THREE.BufferGeometry()
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3))
    const moteMat = new THREE.PointsMaterial({
      color: '#fbbf24',
      size: 0.055,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const motes = new THREE.Points(moteGeo, moteMat)
    scene.add(motes)

    const onResize = () => {
      if (!host || !renderer) return
      const w = host.clientWidth || window.innerWidth
      const h = Math.max(1, host.clientHeight || window.innerHeight)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    const resizeObs = new ResizeObserver(onResize)
    resizeObs.observe(host)

    let animId = 0
    let lastTime = performance.now()
    let elapsed = 0
    const tick = () => {
      animId = requestAnimationFrame(tick)
      const now = performance.now()
      const dt = Math.min(0.08, (now - lastTime) / 1000)
      lastTime = now
      elapsed += dt

      const orbitAng = elapsed * 0.11 + 0.45
      camera.position.set(Math.sin(orbitAng) * 7.2, 3.15 + Math.sin(elapsed * 0.25) * 0.18, Math.cos(orbitAng) * 7.2)
      camera.lookAt(0, 0.75, -0.3)

      propInstancer.update(elapsed)
      interactableAnimator.update(dt, elapsed)

      const posAttr = moteGeo.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < moteCount; i++) {
        let py = posAttr.getY(i) + dt * (0.14 + (i % 3) * 0.05)
        if (py > 3.6) py = 0.15
        posAttr.setY(i, py)
      }
      posAttr.needsUpdate = true

      renderer?.render(scene, camera)
    }
    tick()

    return () => {
      cancelAnimationFrame(animId)
      resizeObs.disconnect()
      const protectedSet = assetLoader.getProtectedResources()
      propInstancer.clearCurrentMeshes(propGroup, protectedSet)
      interactableAnimator.clear(interactableGroup, protectedSet)
      clearGroupAndDispose(propGroup, protectedSet)
      clearGroupAndDispose(interactableGroup, protectedSet)
      disposeObject3D(plinth, protectedSet)
      disposeObject3D(motes, protectedSet)
      propInstancer.dispose()
      interactableAnimator.dispose()
      assetLoader.dispose()
      renderer?.dispose()
      if (renderer?.domElement.parentNode === host) {
        host.removeChild(renderer.domElement)
      }
    }
  }, [])

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        WebkitMaskImage: 'radial-gradient(ellipse at center, rgba(0,0,0,0.92) 35%, rgba(0,0,0,0.08) 85%)',
        maskImage: 'radial-gradient(ellipse at center, rgba(0,0,0,0.92) 35%, rgba(0,0,0,0.08) 85%)',
      }}
    />
  )
}

