import * as THREE from 'three'
import type { Interactable, InteractableState } from '../../shared/types'
import type { AssetLoader } from './AssetLoader'
import { disposeObject3D } from './disposeUtils'

export interface InteractableTargetMetrics {
  isOpenOrUsed: boolean
  isLit: boolean
  isLocked: boolean
  chestLidAngle: number
  doorAngle: number
  leverAngle: number
  vortexActivity: number
  flameIntensity: number
  yawRad: number
  plateOffsetY: number
  drawbridgeAngle: number
  valveAngle: number
  crackedScaleY: number
}

interface ManagedInteractable {
  id: string
  type: Interactable['type']
  state?: InteractableState
  rot?: number
  tileKey: string
  group: THREE.Group
  visualRoot: THREE.Group
  targetPos: THREE.Vector3
  currentYaw: number
  usingGlb: boolean
  metrics: InteractableTargetMetrics
  // Live animated parts
  lidPivot?: THREE.Group
  doorPivot?: THREE.Group
  leverPivot?: THREE.Group
  platePad?: THREE.Object3D
  drawbridgePivot?: THREE.Group
  valvePivot?: THREE.Group
  crackedRoot?: THREE.Object3D
  bellPivot?: THREE.Group
  bellSwingPhase: number
  bellSwingAmp: number
  glowMesh?: THREE.Mesh
  currentLidAngle: number
  currentDoorAngle: number
  currentLeverAngle: number
  currentActivity: number
  currentFlame: number
  currentPlateY: number
  currentDrawbridgeAngle: number
  currentValveAngle: number
  currentCrackedScaleY: number
  chestGlowMat?: THREE.MeshBasicMaterial
  chestMotes?: THREE.Points
  relicMesh?: THREE.Object3D
  orbiterGroup?: THREE.Group
  vortexUniforms?: { uTime: { value: number }; uActivity: { value: number } }
  flameUniforms?: { uTime: { value: number }; uLit: { value: number } }
  flameMesh?: THREE.Mesh
  flickerLight?: THREE.PointLight
}

export function computeInteractableTargetMetrics(
  type: Interactable['type'],
  state?: InteractableState,
  rot?: number
): InteractableTargetMetrics {
  const s = state ?? (type === 'campfire' || type === 'brazier' || type === 'portal' || type === 'altar' ? 'active' : 'closed')
  const isLocked = s === 'locked'
  const isOpenOrUsed = s === 'open' || s === 'used'
  const isActive = s === 'active' || isOpenOrUsed || s === 'lit'
  const isLit = s !== 'unlit' && s !== 'inactive' && s !== 'used' && !isLocked

  return {
    isOpenOrUsed,
    isLit,
    isLocked,
    chestLidAngle: isOpenOrUsed ? -1.58 : 0.0,
    doorAngle: s === 'open' ? -1.42 : 0.0,
    leverAngle: isOpenOrUsed || s === 'active' ? 0.56 : -0.56,
    vortexActivity: isLit ? 1.0 : 0.16,
    flameIntensity: s === 'unlit' || s === 'inactive' || s === 'used' ? 0.0 : 1.0,
    yawRad: -(((rot ?? 0) * Math.PI) / 180),
    plateOffsetY: isActive ? -0.042 : 0.0,
    drawbridgeAngle: isActive ? -Math.PI / 2 : 0.0,
    valveAngle: isActive ? Math.PI * 1.5 : 0.0,
    crackedScaleY: isOpenOrUsed ? 0.14 : 1.0,
  }
}

function createVortexShaderMaterial(): {
  material: THREE.ShaderMaterial
  uniforms: { uTime: { value: number }; uActivity: { value: number } }
} {
  const uniforms = {
    uTime: { value: 0 },
    uActivity: { value: 1.0 },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uActivity;
      varying vec2 vUv;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float a = atan(vUv.y, vUv.x);
        float swirl = sin(a * 4.0 + r * 12.0 - uTime * 3.6);
        float ripple = 0.5 + 0.5 * cos(r * 16.0 - uTime * 4.2 + swirl * 1.4);
        float rim = smoothstep(1.0, 0.72, r) * smoothstep(0.08, 0.45, r);
        vec3 coreCol = mix(vec3(0.22, 0.08, 0.55), vec3(0.28, 0.78, 0.98), ripple);
        coreCol += vec3(0.75, 0.42, 0.98) * smoothstep(0.65, 0.95, r) * 0.6;
        float alpha = clamp((0.35 + 0.65 * ripple) * rim * (0.2 + 0.8 * uActivity), 0.0, 0.92);
        gl_FragColor = vec4(coreCol * (0.6 + 1.15 * uActivity), alpha);
      }
    `,
  })
  return { material, uniforms }
}

function createFlameShaderMaterial(): {
  material: THREE.ShaderMaterial
  uniforms: { uTime: { value: number }; uLit: { value: number } }
} {
  const uniforms = {
    uTime: { value: 0 },
    uLit: { value: 1.0 },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float bend = sin(uTime * 7.2 + uv.y * 5.0) * 0.055 * uv.y;
        pos.x += bend;
        pos.z += cos(uTime * 5.8 + uv.y * 4.5) * 0.04 * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uLit;
      varying vec2 vUv;
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float y = vUv.y;
        float sway = sin(uTime * 9.0 + y * 8.0) * 0.16 * y;
        float width = mix(0.88, 0.08, pow(y, 0.85));
        float dist = abs(x - sway) / max(0.01, width);
        float mask = smoothstep(1.0, 0.25, dist) * smoothstep(0.0, 0.14, y) * smoothstep(1.0, 0.62, y);
        float flick = 0.78 + 0.22 * sin(uTime * 15.0 + y * 9.0);
        vec3 col = mix(vec3(1.0, 0.32, 0.04), vec3(1.0, 0.84, 0.34), smoothstep(0.55, 0.05, y));
        float alpha = mask * flick * uLit;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col * 1.65, alpha);
      }
    `,
  })
  return { material, uniforms }
}

function createCrossedFlameMesh(uniformScale: number): {
  mesh: THREE.Mesh
  uniforms: { uTime: { value: number }; uLit: { value: number } }
} {
  const { material, uniforms } = createFlameShaderMaterial()
  const p1 = new THREE.PlaneGeometry(0.42 * uniformScale, 0.62 * uniformScale)
  p1.translate(0, 0.31 * uniformScale, 0)
  const p2 = p1.clone()
  p2.rotateY(Math.PI * 0.5)

  const g1 = p1.index ? p1.toNonIndexed() : p1
  const g2 = p2.index ? p2.toNonIndexed() : p2
  p1.dispose()
  p2.dispose()

  const pos1 = g1.attributes.position.array as Float32Array
  const pos2 = g2.attributes.position.array as Float32Array
  const uv1 = g1.attributes.uv.array as Float32Array
  const uv2 = g2.attributes.uv.array as Float32Array
  const merged = new THREE.BufferGeometry()
  const mergedPos = new Float32Array(pos1.length + pos2.length)
  mergedPos.set(pos1, 0)
  mergedPos.set(pos2, pos1.length)
  const mergedUv = new Float32Array(uv1.length + uv2.length)
  mergedUv.set(uv1, 0)
  mergedUv.set(uv2, uv1.length)
  merged.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3))
  merged.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2))
  merged.computeVertexNormals()
  g1.dispose()
  g2.dispose()

  const mesh = new THREE.Mesh(merged, material)
  return { mesh, uniforms }
}

function cloneNodeWithFreshMaterials(root: THREE.Object3D, nodeName: string): THREE.Object3D | null {
  const found = root.getObjectByName(nodeName)
  if (!found) return null
  const cloned = found.clone(true)
  cloned.position.set(0, 0, 0)
  cloned.rotation.set(0, 0, 0)
  cloned.scale.set(1, 1, 1)
  cloned.traverse((obj) => {
    const m = obj as THREE.Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mat) => mat.clone())
      } else if (m.material) {
        m.material = m.material.clone()
      }
    }
  })
  return cloned
}

function buildFallbackBaseForType(type: Interactable['type']): {
  staticBase: THREE.Object3D
  hingeMoving?: THREE.Object3D
} {
  const grp = new THREE.Group()
  if (type === 'chest') {
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.60, 0.34, 0.40),
      new THREE.MeshStandardMaterial({ color: 0x4b2f1c, roughness: 0.78 })
    )
    base.position.y = 0.17
    base.castShadow = true
    grp.add(base)

    const lid = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.12, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x623d22, roughness: 0.74 })
    )
    lid.position.set(0, 0.06, 0.20)
    lid.castShadow = true
    return { staticBase: grp, hingeMoving: lid }
  }

  if (type === 'door') {
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x454952, roughness: 0.85 })
    const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.44, 0.24), frameMat)
    leftPost.position.set(-0.44, 0.72, 0)
    const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.44, 0.24), frameMat)
    rightPost.position.set(0.44, 0.72, 0)
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.16, 0.28), frameMat)
    lintel.position.set(0, 1.50, 0)
    grp.add(leftPost, rightPost, lintel)

    const leaf = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 1.40, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.76 })
    )
    leaf.position.set(0.38, 0.71, 0)
    leaf.castShadow = true
    return { staticBase: grp, hingeMoving: leaf }
  }

  if (type === 'lever') {
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.24, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x383c44, roughness: 0.85 })
    )
    base.position.y = 0.12
    grp.add(base)

    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.03, 0.52, 8),
      new THREE.MeshStandardMaterial({ color: 0xb8862e, roughness: 0.36, metalness: 0.8 })
    )
    arm.position.set(0, 0.26, 0)
    return { staticBase: grp, hingeMoving: arm }
  }

  if (type === 'corpse') {
    const cloak = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.14, 0.78),
      new THREE.MeshStandardMaterial({ color: 0x2d2428, roughness: 0.9 })
    )
    cloak.position.set(0, 0.07, 0)
    cloak.rotation.y = 0.25
    const skull = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xc2b9a5, roughness: 0.7 })
    )
    skull.position.set(0.06, 0.15, -0.32)
    grp.add(cloak, skull)
    return { staticBase: grp }
  }

  if (type === 'pressure_plate') {
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.06, 0.86),
      new THREE.MeshStandardMaterial({ color: 0x383c44, roughness: 0.85 })
    )
    base.position.y = 0.03
    grp.add(base)
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.64, 0.07, 0.64),
      new THREE.MeshStandardMaterial({ color: 0x9c8256, roughness: 0.65 })
    )
    pad.position.y = 0.07
    return { staticBase: grp, hingeMoving: pad }
  }

  if (type === 'push_block') {
    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 0.86, 0.82),
      new THREE.MeshStandardMaterial({ color: 0x565a62, roughness: 0.78 })
    )
    cube.position.y = 0.44
    cube.castShadow = true
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.18, 0.20),
      new THREE.MeshStandardMaterial({ color: 0xb8862e, roughness: 0.4, metalness: 0.75 })
    )
    band.position.y = 0.44
    grp.add(cube, band)
    return { staticBase: grp }
  }

  if (type === 'rune_pillar') {
    const pil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 1.35, 4),
      new THREE.MeshStandardMaterial({ color: 0x525660, roughness: 0.75 })
    )
    pil.position.y = 0.68
    pil.castShadow = true
    const frontFace = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.44, 0.06),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 1.3 })
    )
    frontFace.position.set(0, 0.88, -0.20)
    grp.add(pil, frontFace)
    return { staticBase: grp }
  }

  if (type === 'crystal_beacon') {
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.34, 0.72, 10),
      new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.8 })
    )
    ped.position.y = 0.36
    ped.castShadow = true
    const nozzle = new THREE.Mesh(
      new THREE.BoxGeometry(0.20, 0.18, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xb8862e, roughness: 0.35, metalness: 0.8 })
    )
    nozzle.position.set(0, 0.74, -0.14)
    grp.add(ped, nozzle)
    return { staticBase: grp }
  }

  if (type === 'mirror_prism') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.34, 0.26, 12),
      new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.8 })
    )
    base.position.y = 0.13
    grp.add(base)
    const mirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.74, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x93c5fd, metalness: 0.85, roughness: 0.12 })
    )
    mirror.position.y = 0.68
    mirror.rotation.y = -Math.PI / 4
    mirror.castShadow = true
    return { staticBase: grp, hingeMoving: mirror }
  }

  if (type === 'cracked_wall') {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.94, 1.36, 0.54),
      new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.88 })
    )
    wall.position.y = 0.68
    wall.castShadow = true
    const fissure = new THREE.Mesh(
      new THREE.BoxGeometry(0.10, 1.05, 0.58),
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 1.4 })
    )
    fissure.position.set(-0.08, 0.72, 0)
    fissure.rotation.z = 0.22
    grp.add(wall, fissure)
    return { staticBase: grp }
  }

  if (type === 'drawbridge') {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3f434c, roughness: 0.82 })
    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.10, 0.16), postMat)
    pL.position.set(-0.44, 0.55, 0.40)
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.10, 0.16), postMat)
    pR.position.set(0.44, 0.55, 0.40)
    grp.add(pL, pR)
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(0.78, 0.96, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.78 })
    )
    deck.position.set(0, 0.48, 0)
    deck.castShadow = true
    return { staticBase: grp, hingeMoving: deck }
  }

  if (type === 'chime_bell') {
    const wMat = new THREE.MeshStandardMaterial({ color: 0x452c1a, roughness: 0.82 })
    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.24, 0.10), wMat)
    pL.position.set(-0.34, 0.62, 0)
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.24, 0.10), wMat)
    pR.position.set(0.34, 0.62, 0)
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.12, 0.14), wMat)
    top.position.set(0, 1.22, 0)
    grp.add(pL, pR, top)
    const bell = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.44, 12),
      new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.85, roughness: 0.25 })
    )
    bell.position.set(0, -0.22, 0)
    bell.castShadow = true
    return { staticBase: grp, hingeMoving: bell }
  }

  if (type === 'sluice_valve') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.22, 0.72, 10),
      new THREE.MeshStandardMaterial({ color: 0x3b424c, metalness: 0.75, roughness: 0.45 })
    )
    base.position.y = 0.36
    grp.add(base)
    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.035, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.85, roughness: 0.3 })
    )
    wheel.rotation.x = Math.PI / 2
    return { staticBase: grp, hingeMoving: wheel }
  }

  if (type === 'keyhole_pedestal') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.26, 0.88, 10),
      new THREE.MeshStandardMaterial({ color: 0x5c5346, roughness: 0.8 })
    )
    base.position.y = 0.44
    base.castShadow = true
    grp.add(base)
    return { staticBase: grp }
  }

  if (type === 'hanging_chandelier') {
    const chain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 1.15, 6),
      new THREE.MeshStandardMaterial({ color: 0x3f434a, metalness: 0.85, roughness: 0.4 })
    )
    chain.position.y = 3.05
    grp.add(chain)
    const ringPivot = new THREE.Group()
    ringPivot.position.set(0, 2.45, 0)
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x2f333a, metalness: 0.85, roughness: 0.35 })
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 18), ironMat)
    ring.rotation.x = Math.PI / 2
    ring.castShadow = true
    ringPivot.add(ring)
    const candleMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xf97316, emissiveIntensity: 2.1 })
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2
      const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.14, 6), candleMat)
      candle.position.set(Math.cos(ang) * 0.44, 0.08, Math.sin(ang) * 0.44)
      ringPivot.add(candle)
    }
    return { staticBase: grp, hingeMoving: ringPivot }
  }

  if (type === 'siege_ballista') {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.78 })
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.85, roughness: 0.3 })
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 0.65, 8), woodMat)
    stand.position.y = 0.325
    stand.castShadow = true
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 1.05), woodMat)
    rail.position.set(0, 0.72, 0)
    rail.castShadow = true
    const prod = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.08, 0.1), metalMat)
    prod.position.set(0, 0.74, -0.38)
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.75, 6), metalMat)
    bolt.rotation.x = Math.PI / 2
    bolt.position.set(0, 0.81, -0.1)
    grp.add(stand, rail, prod, bolt)
    return { staticBase: grp }
  }

  if (type === 'bear_trap') {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.35 })
    const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.04, 12), steelMat)
    pan.position.y = 0.02
    const jaw1 = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 6, 12, Math.PI), steelMat)
    jaw1.position.set(0, 0.05, 0)
    jaw1.rotation.z = Math.PI / 2
    const jaw2 = jaw1.clone()
    jaw2.rotation.y = Math.PI
    grp.add(pan, jaw1, jaw2)
    return { staticBase: grp }
  }

  if (type === 'tripwire') {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.82 })
    const s1 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.32, 6), woodMat)
    s1.position.set(-0.42, 0.16, 0)
    const s2 = s1.clone()
    s2.position.x = 0.42
    const wire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.86, 6),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 1.5 })
    )
    wire.rotation.z = Math.PI / 2
    wire.position.y = 0.18
    grp.add(s1, s2, wire)
    return { staticBase: grp }
  }

  if (type === 'arcane_mine') {
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.36, 0.05, 14),
      new THREE.MeshStandardMaterial({ color: 0x1e1b2e, roughness: 0.4, metalness: 0.7 })
    )
    plate.position.y = 0.025
    const rune = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.24, 16),
      new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0xa855f7, emissiveIntensity: 2.0, side: THREE.DoubleSide })
    )
    rune.rotation.x = -Math.PI / 2
    rune.position.y = 0.055
    grp.add(plate, rune)
    return { staticBase: grp }
  }

  const h = type === 'portal' ? 1.55 : type === 'altar' || type === 'bookstand' ? 0.85 : 0.45
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.34, h, 8),
    new THREE.MeshStandardMaterial({
      color: type === 'campfire' ? 0x3b2a20 : type === 'portal' ? 0x1a1c28 : 0x5a5856,
      roughness: 0.82,
    })
  )
  mesh.position.y = h / 2
  mesh.castShadow = true
  grp.add(mesh)
  return { staticBase: grp }
}

/**
 * Stateful interactable sculptor & animator: diffs interactables by `id` across blueprints
 * so lids/doors/levers smoothly tween when toggled and fires/portals/altars stay alive.
 */
export class InteractableAnimator {
  private entries = new Map<string, ManagedInteractable>()
  private kitScene: THREE.Object3D | null = null
  private tacticalScene: THREE.Object3D | null = null
  private pendingKitPromise: Promise<THREE.Object3D | null> | null = null
  private activeTweens = false

  public sync(
    interactables: Interactable[] | undefined,
    targetGroup: THREE.Group,
    getElevationAt: (x: number, z: number) => number,
    assetLoader?: AssetLoader | null,
    protectedSet?: ReadonlySet<unknown>,
    onAsyncUpgrade?: (group: THREE.Group) => void
  ): void {
    const incoming = (interactables || []).filter((i) => !i.hidden)
    const incomingIds = new Set(incoming.map((i) => i.id))

    // Remove departed interactables cleanly with disposal
    for (const [id, entry] of this.entries.entries()) {
      if (!incomingIds.has(id)) {
        targetGroup.remove(entry.group)
        disposeObject3D(entry.group, protectedSet)
        this.entries.delete(id)
      }
    }

    for (const it of incoming) {
      const elev = getElevationAt(it.x, it.z)
      const tileKey = `${it.type}`
      const existing = this.entries.get(it.id)

      if (existing && existing.tileKey === tileKey) {
        const prevState = existing.state
        existing.state = it.state
        existing.rot = it.rot
        existing.targetPos.set(it.x + 0.5, elev, it.z + 0.5)
        existing.metrics = computeInteractableTargetMetrics(it.type, it.state, it.rot)
        if (it.type === 'chime_bell' && prevState !== it.state && it.state === 'active') {
          existing.bellSwingAmp = 0.58
          existing.bellSwingPhase = 0
        }
        continue
      }

      if (existing) {
        targetGroup.remove(existing.group)
        disposeObject3D(existing.group, protectedSet)
        this.entries.delete(it.id)
      }

      const created = this.createEntry(it, elev, tileKey)
      this.entries.set(it.id, created)
      targetGroup.add(created.group)
    }

    if (!this.kitScene && assetLoader && typeof document !== 'undefined' && incoming.length > 0) {
      void this.loadKitAndUpgrade(targetGroup, assetLoader, protectedSet, onAsyncUpgrade)
    }
  }

  private createEntry(it: Interactable, elev: number, tileKey: string): ManagedInteractable {
    const group = new THREE.Group()
    group.position.set(it.x + 0.5, elev, it.z + 0.5)
    group.userData = { interactableId: it.id }

    const visualRoot = new THREE.Group()
    group.add(visualRoot)

    const metrics = computeInteractableTargetMetrics(it.type, it.state, it.rot)
    visualRoot.rotation.y = metrics.yawRad
    const entry: ManagedInteractable = {
      id: it.id,
      type: it.type,
      state: it.state,
      rot: it.rot,
      tileKey,
      group,
      visualRoot,
      targetPos: new THREE.Vector3(it.x + 0.5, elev, it.z + 0.5),
      currentYaw: metrics.yawRad,
      usingGlb: Boolean(this.kitScene),
      metrics,
      currentLidAngle: metrics.chestLidAngle,
      currentDoorAngle: metrics.doorAngle,
      currentLeverAngle: metrics.leverAngle,
      currentActivity: metrics.vortexActivity,
      currentFlame: metrics.flameIntensity,
      currentPlateY: metrics.plateOffsetY,
      currentDrawbridgeAngle: metrics.drawbridgeAngle,
      currentValveAngle: metrics.valveAngle,
      currentCrackedScaleY: metrics.crackedScaleY,
      bellSwingPhase: 0,
      bellSwingAmp: 0,
    }

    this.populateVisuals(entry)

    // Generous invisible raycast collider matching existing WorldRenderer interaction ergonomics
    const hitCol = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 1.15, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    )
    hitCol.position.y = 0.575
    group.add(hitCol)

    return entry
  }

  private populateVisuals(entry: ManagedInteractable, protectedSet?: ReadonlySet<unknown>): void {
    while (entry.visualRoot.children.length > 0) {
      const ch = entry.visualRoot.children[0]
      entry.visualRoot.remove(ch)
      disposeObject3D(ch, protectedSet)
    }

    const kit = this.kitScene
    const tacticalKit = this.tacticalScene
    entry.usingGlb = Boolean(kit)

    const resolveKitNode = (nodeName: string): THREE.Object3D | null =>
      (kit ? cloneNodeWithFreshMaterials(kit, nodeName) : null) ??
      (tacticalKit ? cloneNodeWithFreshMaterials(tacticalKit, nodeName) : null)

    const mountStaticNode = (nodeName: string, fallbackType: Interactable['type']): THREE.Object3D => {
      const glbObj = resolveKitNode(nodeName)
      if (glbObj) return glbObj
      return buildFallbackBaseForType(fallbackType).staticBase
    }

    if (entry.type === 'chest') {
      entry.visualRoot.add(mountStaticNode('it_chest_base', 'chest'))

      const lidPivot = new THREE.Group()
      lidPivot.position.set(0, 0.34, -0.20)
      const lidObj = (kit ? cloneNodeWithFreshMaterials(kit, 'it_chest_lid') : null) ??
        buildFallbackBaseForType('chest').hingeMoving!
      lidPivot.add(lidObj)
      lidPivot.rotation.x = entry.currentLidAngle
      entry.lidPivot = lidPivot
      entry.visualRoot.add(lidPivot)

      // Interior treasure shimmer plane
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffc845,
        transparent: true,
        opacity: entry.metrics.isOpenOrUsed ? 0.78 : 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.50, 0.30), glowMat)
      glowPlane.rotation.x = -Math.PI * 0.5
      glowPlane.position.set(0, 0.35, 0)
      entry.chestGlowMat = glowMat
      entry.visualRoot.add(glowPlane)

      // Rising golden dust motes when opened
      const motePositions = new Float32Array(12 * 3)
      for (let i = 0; i < 12; i++) {
        motePositions[i * 3] = ((i % 4) - 1.5) * 0.14
        motePositions[i * 3 + 1] = 0.36 + (i / 12) * 0.52
        motePositions[i * 3 + 2] = (Math.floor(i / 4) - 1) * 0.12
      }
      const moteGeo = new THREE.BufferGeometry()
      moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3))
      const moteMat = new THREE.PointsMaterial({
        color: 0xffdf70,
        size: 0.055,
        transparent: true,
        opacity: entry.metrics.isOpenOrUsed ? 0.85 : 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const motes = new THREE.Points(moteGeo, moteMat)
      entry.chestMotes = motes
      entry.visualRoot.add(motes)
      return
    }

    if (entry.type === 'door') {
      entry.visualRoot.add(mountStaticNode('it_door_frame', 'door'))
      const doorPivot = new THREE.Group()
      doorPivot.position.set(-0.38, 0, 0)
      const leafObj = (kit ? cloneNodeWithFreshMaterials(kit, 'it_door_leaf') : null) ??
        buildFallbackBaseForType('door').hingeMoving!
      doorPivot.add(leafObj)
      doorPivot.rotation.y = entry.currentDoorAngle
      entry.doorPivot = doorPivot
      entry.visualRoot.add(doorPivot)
      return
    }

    if (entry.type === 'lever') {
      entry.visualRoot.add(mountStaticNode('it_lever_base', 'lever'))
      const leverPivot = new THREE.Group()
      leverPivot.position.set(0, 0.24, 0)
      const armObj = (kit ? cloneNodeWithFreshMaterials(kit, 'it_lever_arm') : null) ??
        buildFallbackBaseForType('lever').hingeMoving!
      leverPivot.add(armObj)
      leverPivot.rotation.x = entry.currentLeverAngle
      entry.leverPivot = leverPivot
      entry.visualRoot.add(leverPivot)
      return
    }

    if (entry.type === 'portal') {
      entry.visualRoot.add(mountStaticNode('it_portal_arch', 'portal'))
      const { material, uniforms } = createVortexShaderMaterial()
      uniforms.uActivity.value = entry.currentActivity
      const vortex = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), material)
      vortex.position.set(0, 0.86, 0)
      entry.vortexUniforms = uniforms
      entry.visualRoot.add(vortex)

      const orbiter = new THREE.Group()
      orbiter.position.set(0, 0.86, 0)
      const shardGeo = new THREE.OctahedronGeometry(0.055, 0)
      const shardMat = new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: new THREE.Color(0x8b5cf6),
        emissiveIntensity: 1.8,
        roughness: 0.2,
      })
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2
        const s = new THREE.Mesh(shardGeo, shardMat)
        s.position.set(Math.cos(ang) * 0.44, Math.sin(ang) * 0.44, 0.04)
        orbiter.add(s)
      }
      entry.orbiterGroup = orbiter
      entry.visualRoot.add(orbiter)
      return
    }

    if (entry.type === 'campfire' || entry.type === 'brazier') {
      const nodeName = entry.type === 'brazier' ? 'it_brazier' : 'it_campfire'
      entry.visualRoot.add(mountStaticNode(nodeName, entry.type))
      const flameY = entry.type === 'brazier' ? 0.56 : 0.12
      const { mesh: flameMesh, uniforms } = createCrossedFlameMesh(entry.type === 'brazier' ? 0.85 : 1.0)
      flameMesh.position.y = flameY
      uniforms.uLit.value = entry.currentFlame
      entry.flameMesh = flameMesh
      entry.flameUniforms = uniforms
      entry.visualRoot.add(flameMesh)

      const fireLight = new THREE.PointLight(0xff8c3b, entry.currentFlame * 1.35, 4.2, 2.0)
      fireLight.position.set(0, flameY + 0.35, 0)
      entry.flickerLight = fireLight
      entry.visualRoot.add(fireLight)
      return
    }

    if (entry.type === 'altar' || entry.type === 'bookstand') {
      const nodeName = entry.type === 'altar' ? 'it_altar' : 'it_bookstand'
      entry.visualRoot.add(mountStaticNode(nodeName, entry.type))

      const relic = new THREE.Mesh(
        entry.type === 'altar' ? new THREE.OctahedronGeometry(0.14, 0) : new THREE.BoxGeometry(0.24, 0.05, 0.18),
        new THREE.MeshStandardMaterial({
          color: entry.type === 'altar' ? 0x38bdf8 : 0xfde68a,
          emissive: new THREE.Color(entry.type === 'altar' ? 0x0ea5e9 : 0xf59e0b),
          emissiveIntensity: 1.75,
          roughness: 0.22,
        })
      )
      relic.position.y = entry.type === 'altar' ? 1.08 : 1.15
      entry.relicMesh = relic
      entry.visualRoot.add(relic)
      return
    }

    if (entry.type === 'well' || entry.type === 'sign') {
      entry.visualRoot.add(mountStaticNode(entry.type === 'well' ? 'it_well' : 'it_sign', entry.type))
      return
    }

    if (entry.type === 'pressure_plate') {
      entry.visualRoot.add(mountStaticNode('it_pressure_plate_base', 'pressure_plate'))
      const pad = (kit ? cloneNodeWithFreshMaterials(kit, 'it_pressure_plate_pad') : null) ??
        buildFallbackBaseForType('pressure_plate').hingeMoving!
      pad.position.y = entry.currentPlateY
      entry.platePad = pad
      entry.visualRoot.add(pad)
      return
    }

    if (entry.type === 'push_block' || entry.type === 'rune_pillar') {
      const node = entry.type === 'push_block' ? 'it_push_block' : 'it_rune_pillar'
      entry.visualRoot.add(mountStaticNode(node, entry.type))
      return
    }

    if (entry.type === 'crystal_beacon') {
      entry.visualRoot.add(mountStaticNode('it_crystal_beacon', 'crystal_beacon'))
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: new THREE.Color(0x0ea5e9),
          emissiveIntensity: entry.metrics.isLit ? 2.0 : 0.2,
          roughness: 0.15,
        })
      )
      orb.position.set(0, 0.88, -0.14)
      entry.glowMesh = orb
      entry.visualRoot.add(orb)
      return
    }

    if (entry.type === 'mirror_prism') {
      entry.visualRoot.add(mountStaticNode('it_mirror_prism_base', 'mirror_prism'))
      const mirror = (kit ? cloneNodeWithFreshMaterials(kit, 'it_mirror_prism_mirror') : null) ??
        buildFallbackBaseForType('mirror_prism').hingeMoving!
      entry.visualRoot.add(mirror)
      return
    }

    if (entry.type === 'cracked_wall') {
      const wallObj = mountStaticNode('it_cracked_wall', 'cracked_wall')
      wallObj.scale.y = entry.currentCrackedScaleY
      entry.crackedRoot = wallObj
      entry.visualRoot.add(wallObj)
      return
    }

    if (entry.type === 'drawbridge') {
      entry.visualRoot.add(mountStaticNode('it_drawbridge_frame', 'drawbridge'))
      const pivot = new THREE.Group()
      pivot.position.set(0, 0.04, 0.40)
      const leaf = (kit ? cloneNodeWithFreshMaterials(kit, 'it_drawbridge_leaf') : null) ??
        buildFallbackBaseForType('drawbridge').hingeMoving!
      pivot.add(leaf)
      pivot.rotation.x = entry.currentDrawbridgeAngle
      entry.drawbridgePivot = pivot
      entry.visualRoot.add(pivot)
      return
    }

    if (entry.type === 'chime_bell') {
      entry.visualRoot.add(mountStaticNode('it_chime_bell_frame', 'chime_bell'))
      const pivot = new THREE.Group()
      pivot.position.set(0, 1.16, 0)
      const bell = (kit ? cloneNodeWithFreshMaterials(kit, 'it_chime_bell_swing') : null) ??
        buildFallbackBaseForType('chime_bell').hingeMoving!
      pivot.add(bell)
      entry.bellPivot = pivot
      entry.visualRoot.add(pivot)
      return
    }

    if (entry.type === 'sluice_valve') {
      entry.visualRoot.add(mountStaticNode('it_sluice_valve_base', 'sluice_valve'))
      const pivot = new THREE.Group()
      pivot.position.set(0, 0.74, 0)
      const wheel = (kit ? cloneNodeWithFreshMaterials(kit, 'it_sluice_valve_wheel') : null) ??
        buildFallbackBaseForType('sluice_valve').hingeMoving!
      pivot.add(wheel)
      pivot.rotation.y = entry.currentValveAngle
      entry.valvePivot = pivot
      entry.visualRoot.add(pivot)
      return
    }

    if (entry.type === 'keyhole_pedestal') {
      entry.visualRoot.add(mountStaticNode('it_keyhole_pedestal', 'keyhole_pedestal'))
      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshStandardMaterial({
          color: entry.state === 'active' ? 0xfde047 : 0x38bdf8,
          emissive: new THREE.Color(entry.state === 'active' ? 0xf59e0b : 0x0284c7),
          emissiveIntensity: entry.state === 'active' ? 2.2 : 0.7,
          roughness: 0.15,
        })
      )
      gem.position.set(0, 1.06, 0)
      entry.glowMesh = gem
      entry.relicMesh = gem
      entry.visualRoot.add(gem)
      return
    }

    if (entry.type === 'hanging_chandelier') {
      const built = buildFallbackBaseForType('hanging_chandelier')
      entry.visualRoot.add(built.staticBase)
      const glbChand = resolveKitNode('it_hanging_chandelier')
      const ringPivot = glbChand ?? built.hingeMoving!
      const isFallen = entry.metrics.isOpenOrUsed
      ringPivot.position.y = isFallen ? 0.14 : 2.45
      ringPivot.rotation.z = isFallen ? 0.28 : 0
      entry.crackedRoot = ringPivot
      entry.visualRoot.add(ringPivot)
      if (!isFallen) {
        const chLight = new THREE.PointLight(0xff9933, 1.15, 7, 1.8)
        chLight.position.set(0, 2.25, 0)
        entry.flickerLight = chLight
        entry.visualRoot.add(chLight)
      }
      return
    }

    if (
      entry.type === 'siege_ballista' ||
      entry.type === 'bear_trap' ||
      entry.type === 'tripwire' ||
      entry.type === 'arcane_mine'
    ) {
      const nodeName = `it_${entry.type}`
      entry.visualRoot.add(mountStaticNode(nodeName, entry.type))
      return
    }

    // Fallback for corpse or custom interactable types
    entry.visualRoot.add(buildFallbackBaseForType(entry.type).staticBase)
  }

  private async loadKitAndUpgrade(
    targetGroup: THREE.Group,
    assetLoader: AssetLoader,
    protectedSet?: ReadonlySet<unknown>,
    onAsyncUpgrade?: (group: THREE.Group) => void
  ): Promise<void> {
    if (!this.pendingKitPromise) {
      this.pendingKitPromise = (async () => {
        const [kitUrl, tacUrl] = await Promise.all([
          assetLoader.resolveAssetUrl('props', 'interactables_kit'),
          assetLoader.resolveAssetUrl('props', 'biome_tactical'),
        ])
        const [kitGltf, tacGltf] = await Promise.all([
          kitUrl ? assetLoader.loadGLB(kitUrl).catch(() => null) : Promise.resolve(null),
          tacUrl ? assetLoader.loadGLB(tacUrl).catch(() => null) : Promise.resolve(null),
        ])
        this.kitScene = kitGltf?.scene ?? null
        this.tacticalScene = tacGltf?.scene ?? null
        return this.kitScene ?? this.tacticalScene
      })().catch(() => null)
    }

    const kit = await this.pendingKitPromise
    if (!kit) return

    let upgraded = false
    for (const entry of this.entries.values()) {
      if (entry.usingGlb && !(
        this.tacticalScene &&
        (entry.type === 'hanging_chandelier' || entry.type === 'siege_ballista' || entry.type === 'bear_trap' || entry.type === 'tripwire' || entry.type === 'arcane_mine')
      )) continue
      this.populateVisuals(entry, protectedSet)
      upgraded = true
    }

    if (upgraded && onAsyncUpgrade) {
      onAsyncUpgrade(targetGroup)
    }
  }

  /**
   * Advance smooth exponential hinge tweens, flame shader uniforms, vortex shaders,
   * rising treasure dust motes, and levitating shrine relics.
   */
  public update(deltaSec: number, elapsedSec: number): void {
    const dt = Math.min(0.1, Math.max(0.001, deltaSec))
    const lerpAlpha = 1 - Math.exp(-8.5 * dt)
    let anyTween = false

    for (const entry of this.entries.values()) {
      const m = entry.metrics

      if (entry.group.position.distanceToSquared(entry.targetPos) > 0.0001) {
        entry.group.position.lerp(entry.targetPos, lerpAlpha)
        anyTween = true
      }

      const yawDiff = Math.atan2(Math.sin(m.yawRad - entry.currentYaw), Math.cos(m.yawRad - entry.currentYaw))
      if (Math.abs(yawDiff) > 0.004) {
        entry.currentYaw += yawDiff * lerpAlpha
        entry.visualRoot.rotation.y = entry.currentYaw
        anyTween = true
      }

      if (entry.platePad) {
        if (Math.abs(m.plateOffsetY - entry.currentPlateY) > 0.002) anyTween = true
        entry.currentPlateY += (m.plateOffsetY - entry.currentPlateY) * lerpAlpha
        entry.platePad.position.y = entry.currentPlateY
      }
      if (entry.drawbridgePivot) {
        if (Math.abs(m.drawbridgeAngle - entry.currentDrawbridgeAngle) > 0.004) anyTween = true
        entry.currentDrawbridgeAngle += (m.drawbridgeAngle - entry.currentDrawbridgeAngle) * lerpAlpha
        entry.drawbridgePivot.rotation.x = entry.currentDrawbridgeAngle
      }
      if (entry.valvePivot) {
        if (Math.abs(m.valveAngle - entry.currentValveAngle) > 0.004) anyTween = true
        entry.currentValveAngle += (m.valveAngle - entry.currentValveAngle) * lerpAlpha
        entry.valvePivot.rotation.y = entry.currentValveAngle
      }
      if (entry.crackedRoot) {
        if (entry.type === 'hanging_chandelier') {
          const targetY = m.isOpenOrUsed ? 0.14 : 2.45
          const targetTilt = m.isOpenOrUsed ? 0.28 : 0.0
          if (Math.abs(targetY - entry.crackedRoot.position.y) > 0.005) anyTween = true
          entry.crackedRoot.position.y += (targetY - entry.crackedRoot.position.y) * lerpAlpha
          entry.crackedRoot.rotation.z += (targetTilt - entry.crackedRoot.rotation.z) * lerpAlpha
          if (!m.isOpenOrUsed) {
            entry.crackedRoot.rotation.x = Math.sin(elapsedSec * 1.6) * 0.04
          }
        } else {
          if (Math.abs(m.crackedScaleY - entry.currentCrackedScaleY) > 0.004) anyTween = true
          entry.currentCrackedScaleY += (m.crackedScaleY - entry.currentCrackedScaleY) * lerpAlpha
          entry.crackedRoot.scale.y = entry.currentCrackedScaleY
        }
      }
      if (entry.bellPivot && entry.bellSwingAmp > 0.005) {
        anyTween = true
        entry.bellSwingPhase += dt * 14.0
        entry.bellSwingAmp *= Math.exp(-2.6 * dt)
        entry.bellPivot.rotation.z = Math.sin(entry.bellSwingPhase) * entry.bellSwingAmp
      } else if (entry.bellPivot && Math.abs(entry.bellPivot.rotation.z) > 0.002) {
        entry.bellPivot.rotation.z *= 1 - lerpAlpha
      }
      if (entry.glowMesh && entry.glowMesh.material instanceof THREE.MeshStandardMaterial) {
        const activeColor = entry.state === 'active' || entry.state === 'lit'
        entry.glowMesh.material.emissiveIntensity = activeColor ? 2.1 + 0.4 * Math.sin(elapsedSec * 4.0) : 0.45
      }

      if (entry.lidPivot) {
        if (Math.abs(m.chestLidAngle - entry.currentLidAngle) > 0.004) anyTween = true
        entry.currentLidAngle += (m.chestLidAngle - entry.currentLidAngle) * lerpAlpha
        entry.lidPivot.rotation.x = entry.currentLidAngle
      }
      if (entry.doorPivot) {
        if (Math.abs(m.doorAngle - entry.currentDoorAngle) > 0.004) anyTween = true
        entry.currentDoorAngle += (m.doorAngle - entry.currentDoorAngle) * lerpAlpha
        entry.doorPivot.rotation.y = entry.currentDoorAngle
      }
      if (entry.leverPivot) {
        if (Math.abs(m.leverAngle - entry.currentLeverAngle) > 0.004) anyTween = true
        entry.currentLeverAngle += (m.leverAngle - entry.currentLeverAngle) * lerpAlpha
        entry.leverPivot.rotation.x = entry.currentLeverAngle
      }
      if (entry.chestGlowMat) {
        const targetOp = m.isOpenOrUsed ? 0.72 + 0.16 * Math.sin(elapsedSec * 3.0) : 0.0
        entry.chestGlowMat.opacity += (targetOp - entry.chestGlowMat.opacity) * lerpAlpha
      }
      if (entry.chestMotes) {
        const mat = entry.chestMotes.material as THREE.PointsMaterial
        const targetOp = m.isOpenOrUsed ? 0.85 : 0.0
        mat.opacity += (targetOp - mat.opacity) * lerpAlpha
        if (mat.opacity > 0.02) {
          const pos = entry.chestMotes.geometry.attributes.position as THREE.BufferAttribute
          for (let i = 0; i < pos.count; i++) {
            let y = pos.getY(i) + dt * (0.28 + (i % 3) * 0.08)
            if (y > 0.98) y = 0.36
            pos.setY(i, y)
          }
          pos.needsUpdate = true
        }
      }
      if (entry.vortexUniforms) {
        entry.currentActivity += (m.vortexActivity - entry.currentActivity) * lerpAlpha
        entry.vortexUniforms.uTime.value = elapsedSec
        entry.vortexUniforms.uActivity.value = entry.currentActivity
      }
      if (entry.orbiterGroup) {
        entry.orbiterGroup.rotation.z = elapsedSec * (0.65 + 1.4 * entry.currentActivity)
      }
      if (entry.flameUniforms) {
        entry.currentFlame += (m.flameIntensity - entry.currentFlame) * lerpAlpha
        entry.flameUniforms.uTime.value = elapsedSec
        entry.flameUniforms.uLit.value = entry.currentFlame
        if (entry.flameMesh) {
          entry.flameMesh.visible = entry.currentFlame > 0.02
        }
      }
      if (entry.flickerLight) {
        const flick = 0.86 + 0.14 * Math.sin(elapsedSec * 14.0 + entry.group.position.x * 3.1)
        entry.flickerLight.intensity = entry.currentFlame * 1.35 * flick
      }
      if (entry.relicMesh) {
        const baseRelicY = entry.type === 'altar' ? 1.08 : entry.type === 'keyhole_pedestal' ? 1.06 : 1.15
        entry.relicMesh.position.y = baseRelicY + Math.sin(elapsedSec * 2.4 + entry.group.position.z) * 0.06
        entry.relicMesh.rotation.y = elapsedSec * 1.15
      }
    }
    this.activeTweens = anyTween
  }

  public hasActiveTweens(): boolean {
    return this.activeTweens
  }

  public getEntryCount(): number {
    return this.entries.size
  }

  public getEntrySnapshot(id: string): {
    currentLidAngle: number
    currentDoorAngle: number
    currentLeverAngle: number
    currentActivity: number
    currentFlame: number
  } | null {
    const e = this.entries.get(id)
    if (!e) return null
    return {
      currentLidAngle: e.currentLidAngle,
      currentDoorAngle: e.currentDoorAngle,
      currentLeverAngle: e.currentLeverAngle,
      currentActivity: e.currentActivity,
      currentFlame: e.currentFlame,
    }
  }

  public clear(targetGroup: THREE.Group, protectedSet?: ReadonlySet<unknown>): void {
    for (const entry of this.entries.values()) {
      targetGroup.remove(entry.group)
      disposeObject3D(entry.group, protectedSet)
    }
    this.entries.clear()
  }

  public dispose(): void {
    this.entries.clear()
    this.kitScene = null
    this.tacticalScene = null
    this.pendingKitPromise = null
  }
}
