import * as THREE from 'three'
import type { Entity, GridPoint, SceneBlueprint } from '../../shared/types'
import { buildGrid } from '../../shared/grid'
import { markSharedAsset } from './disposeUtils'

export interface TacticalGridHandle {
  mesh: THREE.Mesh
  uniforms: {
    uTime: { value: number }
    uHoverTile: { value: THREE.Vector2 }
    uGridColor: { value: THREE.Color }
    uHoverColor: { value: THREE.Color }
    uGridOpacity: { value: number }
  }
}

export interface GroundMistHandle {
  mesh: THREE.Mesh
  uniforms: {
    uTime: { value: number }
    uColor: { value: THREE.Color }
    uOpacity: { value: number }
  }
}

export interface RangeRingHandle {
  mesh: THREE.Mesh
  uniforms: {
    uTime: { value: number }
    uColor: { value: THREE.Color }
    uMode: { value: number }
  }
}

export interface AoEZoneHandle {
  group: THREE.Group
  uniforms: {
    uTime: { value: number }
    uColor: { value: THREE.Color }
  }
}

export interface PathRibbonHandle {
  group: THREE.Group
  points: THREE.Vector3[]
  uniforms: {
    uTime: { value: number }
    uColor: { value: THREE.Color }
  }
}

/**
 * Build a terrain-conforming projected GLSL tactical grid across non-void tiles,
 * featuring crisp anti-aliased bevel borders, vertex corner crosshairs, and pulsing tile hover highlight.
 */
export function buildProjectedTacticalGrid(bp: SceneBlueprint): TacticalGridHandle {
  const w = Math.max(1, bp.width)
  const d = Math.max(1, bp.depth)

  // Non-indexed quad per tile gives clean cliff transitions across elevation tiers without diagonal ramps slicing cliffs
  const positions: number[] = []
  const uvs: number[] = []
  const tiles: number[] = []

  const isVoid = (x: number, z: number): boolean => {
    if (!bp.obstacles) return false
    for (const o of bp.obstacles) {
      if (o.type === 'space_void') {
        const ow = o.w || 1
        const od = o.d || 1
        if (x >= o.x && x < o.x + ow && z >= o.z && z < o.z + od) return true
      }
    }
    return false
  }

  for (let z = 0; z < d; z++) {
    for (let x = 0; x < w; x++) {
      const tier = bp.heights ? (bp.heights[z * w + x] ?? 0) : 0
      if (tier < 0 || isVoid(x, z)) continue
      const y = tier * 0.45 + 0.018
      const x0 = x
      const x1 = x + 1
      const z0 = z
      const z1 = z + 1

      // Two CCW triangles facing +Y
      positions.push(
        x0, y, z0,
        x0, y, z1,
        x1, y, z1,
        x0, y, z0,
        x1, y, z1,
        x1, y, z0
      )
      uvs.push(
        0, 0,
        0, 1,
        1, 1,
        0, 0,
        1, 1,
        1, 0
      )
      for (let k = 0; k < 6; k++) {
        tiles.push(x, z)
      }
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('aTileCoord', new THREE.Float32BufferAttribute(tiles, 2))
  geo.computeVertexNormals()

  const themeTint =
    bp.theme === 'cyberpunk' || bp.theme === 'space'
      ? new THREE.Color('#38bdf8')
      : bp.theme === 'volcano' || bp.theme === 'abyssal' || bp.theme === 'sanguine'
        ? new THREE.Color('#f97316')
        : new THREE.Color('#d6c69c')

  const uniforms = {
    uTime: { value: 0 },
    uHoverTile: { value: new THREE.Vector2(-999, -999) },
    uGridColor: { value: themeTint },
    uHoverColor: { value: new THREE.Color('#fbbf24') },
    uGridOpacity: { value: 1.0 },
  }

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    vertexShader: `
      attribute vec2 aTileCoord;
      varying vec2 vTileUv;
      varying vec2 vTileCoord;
      varying float vEdgeFade;
      uniform vec2 uMapSize;
      void main() {
        vTileUv = uv;
        vTileCoord = aTileCoord;
        vec2 centered = (aTileCoord + uv) / max(vec2(1.0), uMapSize) * 2.0 - 1.0;
        vEdgeFade = 1.0 - smoothstep(0.76, 1.02, max(abs(centered.x), abs(centered.y)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec2 uHoverTile;
      uniform vec3 uGridColor;
      uniform vec3 uHoverColor;
      uniform float uGridOpacity;
      varying vec2 vTileUv;
      varying vec2 vTileCoord;
      varying float vEdgeFade;

      void main() {
        vec2 distEdge = min(vTileUv, 1.0 - vTileUv);
        float borderDist = min(distEdge.x, distEdge.y);
        float cornerDist = max(distEdge.x, distEdge.y);

        // Crisp diegetic grid hairline + stronger corner crosshair ticks
        float line = 1.0 - smoothstep(0.012, 0.032, borderDist);
        float tick = (1.0 - smoothstep(0.014, 0.035, borderDist)) * (1.0 - smoothstep(0.10, 0.16, cornerDist));

        float isHover = step(abs(vTileCoord.x - uHoverTile.x), 0.1) * step(abs(vTileCoord.y - uHoverTile.y), 0.1);
        float hoverBorder = isHover * (1.0 - smoothstep(0.035, 0.075, borderDist));
        float hoverPulse = isHover * (0.20 + 0.12 * sin(uTime * 5.0));

        float baseAlpha = (line * 0.24 + tick * 0.34) * (0.28 + 0.72 * vEdgeFade) * uGridOpacity;
        float finalAlpha = clamp(baseAlpha + hoverBorder * 0.65 + hoverPulse * 0.35, 0.0, 0.88);
        if (finalAlpha < 0.01) discard;

        vec3 col = mix(uGridColor, uHoverColor, clamp(isHover, 0.0, 1.0));
        gl_FragColor = vec4(col, finalAlpha);
      }
    `,
  })
  // Inject map size uniform cleanly for edge fade
  ;(mat.uniforms as Record<string, THREE.IUniform>).uMapSize = { value: new THREE.Vector2(w, d) }

  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'ProjectedTacticalGrid'
  mesh.renderOrder = 2
  return { mesh, uniforms }
}

/**
 * Builds a seamless world-space GLSL ground smoke / mist sheet using rotated domain-warped FBM
 * with soft perimeter feathering so mist drifts continuously with zero tiling seams.
 */
export function buildGroundMistOverlay(bp: SceneBlueprint): GroundMistHandle {
  const mistGeo = new THREE.PlaneGeometry(bp.width + 4, bp.depth + 4)
  const fogLevel = bp.ambient?.fogLevel || 'misty'
  const isSky = bp.theme === 'sky'
  const opacity = isSky
    ? 0.09
    : fogLevel === 'clear'
    ? 0.06
    : fogLevel === 'dense'
    ? 0.34
    : fogLevel === 'spectral'
    ? 0.28
    : 0.17
  const color = fogLevel === 'spectral'
    ? new THREE.Color('#34d399')
    : isSky
    ? new THREE.Color('#f8fafc')
    : new THREE.Color('#cbd5e1')

  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: color },
    uOpacity: { value: opacity },
  }

  const mistMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec2 vPlaneUv;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vPlaneUv = uv;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vWorldPos;
      varying vec2 vPlaneUv;

      float mistHash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float mistNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mistHash(i), mistHash(i + vec2(1.0, 0.0)), u.x),
          mix(mistHash(i + vec2(0.0, 1.0)), mistHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float mistFbm(vec2 p) {
        float value = 0.0;
        float amp = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          value += amp * mistNoise(p);
          p = rot * p * 2.03 + vec2(17.1, 31.7);
          amp *= 0.5;
        }
        return value;
      }

      void main() {
        vec2 p = vWorldPos.xz * 0.22;
        vec2 q = vec2(
          mistFbm(p + vec2(uTime * 0.045, uTime * 0.025)),
          mistFbm(p + vec2(5.2, 1.3) + vec2(-uTime * 0.035, uTime * 0.04))
        );
        vec2 r = vec2(
          mistFbm(p + 1.85 * q + vec2(1.7, 9.2) + vec2(uTime * 0.03, -uTime * 0.02)),
          mistFbm(p + 1.85 * q + vec2(8.3, 2.8) + vec2(-uTime * 0.025, -uTime * 0.03))
        );
        float wisp = mistFbm(p + 1.65 * r);
        float density = smoothstep(0.32, 0.78, wisp);

        vec2 edgeDist = min(vPlaneUv, 1.0 - vPlaneUv);
        float borderFade = smoothstep(0.0, 0.16, min(edgeDist.x, edgeDist.y));

        float alpha = density * borderFade * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  })

  const mesh = new THREE.Mesh(mistGeo, mistMat)
  mesh.name = 'SeamlessGroundMist'
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(bp.width / 2, isSky ? -0.35 : 0.14, bp.depth / 2)
  mesh.renderOrder = 3
  return { mesh, uniforms }
}

let sharedSelectionRingTex: THREE.DataTexture | null = null
let sharedSelectionRingGeo: THREE.PlaneGeometry | null = null

function getSharedSelectionRingTexture(): THREE.DataTexture {
  if (sharedSelectionRingTex) return sharedSelectionRingTex
  const size = 128
  const data = new Uint8Array(size * size * 4)
  const half = (size - 1) * 0.5
  const smooth = (edge0: number, edge1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)
  }

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const nx = (px - half) / half
      const ny = (py - half) / half
      const r = Math.hypot(nx, ny)
      const ang = Math.atan2(ny, nx)

      const innerRim = smooth(0.7, 0.735, r) * (1 - smooth(0.765, 0.8, r)) * 0.55
      const arcMask = smooth(0.2, 0.42, Math.cos(ang * 4.0))
      const outerArcs = smooth(0.83, 0.865, r) * (1 - smooth(0.925, 0.96, r)) * arcMask
      const alpha = Math.min(1, innerRim + outerArcs)

      const idx = (py * size + px) * 4
      data[idx] = 255
      data[idx + 1] = 255
      data[idx + 2] = 255
      data[idx + 3] = Math.round(alpha * 255)
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  sharedSelectionRingTex = markSharedAsset(tex)
  return sharedSelectionRingTex
}

/**
 * Create a compact, plinth-hugging orbital selection ring mesh for the active/selected unit.
 */
export function buildSelectionRingMesh(): THREE.Mesh {
  if (!sharedSelectionRingGeo) {
    sharedSelectionRingGeo = markSharedAsset(new THREE.PlaneGeometry(1.24, 1.24))
  }
  const haloMat = new THREE.MeshBasicMaterial({
    map: getSharedSelectionRingTexture(),
    color: 0x00d4ff,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1.0,
    polygonOffsetUnits: -4.0,
  })
  const halo = new THREE.Mesh(sharedSelectionRingGeo, haloMat)
  halo.name = 'halo'
  halo.rotation.x = -Math.PI / 2
  halo.position.y = 0.025
  halo.renderOrder = 3
  halo.visible = false
  return halo
}

/**
 * Create an animated GLSL crisp perimeter range ring (movement vs targeting radar).
 */
export function buildAnimatedRangeRing(radius: number, mode: 'move' | 'target'): RangeRingHandle {
  const safeRadius = Math.max(0.5, radius)
  const outer = safeRadius + 0.12
  const geo = new THREE.PlaneGeometry(outer * 2, outer * 2)
  geo.rotateX(-Math.PI / 2)

  const color = mode === 'move' ? new THREE.Color('#38bdf8') : new THREE.Color('#fb7185')
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: color },
    uMode: { value: mode === 'move' ? 0.0 : 1.0 },
  }

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    vertexShader: `
      varying vec2 vWorldOffset;
      void main() {
        vWorldOffset = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uMode;
      varying vec2 vWorldOffset;
      void main() {
        float dist = length(vWorldOffset);
        float delta = abs(dist - ${safeRadius.toFixed(4)});
        if (delta > 0.07) discard;
        float ang = atan(vWorldOffset.y, vWorldOffset.x);
        float speed = uMode > 0.5 ? -1.4 : 0.9;
        float dashes = smoothstep(-0.15, 0.25, sin(ang * 24.0 + uTime * speed));
        float hairline = 1.0 - smoothstep(0.02, 0.065, delta);
        float alpha = hairline * (0.35 + 0.55 * dashes) * 0.78;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  })

  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = 4
  return { mesh, uniforms }
}

/**
 * Create an animated GLSL pulsing spell AoE blast disc + glowing reticle ring.
 */
export function buildAoEZoneOverlay(worldRadius: number, color: number | string = '#f97316'): AoEZoneHandle {
  const safeR = Math.max(0.75, worldRadius)
  const col = new THREE.Color(color)
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: col },
  }

  const group = new THREE.Group()
  group.name = 'AoEZoneOverlay'

  const planeGeo = new THREE.PlaneGeometry(safeR * 2, safeR * 2)
  planeGeo.rotateX(-Math.PI / 2)
  const planeMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vLocal;
      void main() {
        vLocal = position.xz / ${safeR.toFixed(4)};
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vLocal;
      void main() {
        float r = length(vLocal);
        if (r > 1.0) discard;
        float ang = atan(vLocal.y, vLocal.x);
        float ticks = smoothstep(0.15, 0.45, sin(ang * 16.0 - uTime * 2.2));
        float outerRim = smoothstep(0.88, 0.94, r) * smoothstep(1.0, 0.96, r);
        float innerReticle = smoothstep(0.14, 0.17, r) * smoothstep(0.22, 0.19, r);
        float pulseWave = smoothstep(0.1, 0.0, abs(r - fract(uTime * 0.55))) * 0.35;
        float fill = (0.14 + 0.08 * sin(uTime * 3.5)) * smoothstep(1.0, 0.25, r);
        float alpha = clamp(fill + outerRim * (0.65 + 0.35 * ticks) + innerReticle * 0.8 + pulseWave, 0.0, 0.92);
        vec3 litCol = mix(uColor, vec3(1.0), innerReticle * 0.65);
        gl_FragColor = vec4(litCol * 1.3, alpha);
      }
    `,
  })

  const mesh = new THREE.Mesh(planeGeo, planeMat)
  mesh.renderOrder = 5
  group.add(mesh)
  return { group, uniforms }
}

/**
 * Create a terrain-conforming 3D glowing movement path spline + chevron target reticle.
 */
export function buildTacticalPathRibbon(
  path: GridPoint[],
  getElevationAt: (x: number, z: number) => number,
  colorHex = '#fbbf24'
): PathRibbonHandle | null {
  if (path.length < 2) return null

  const worldPoints: THREE.Vector3[] = []
  for (let i = 0; i < path.length; i++) {
    const p = path[i]
    const y = getElevationAt(p.x, p.z) + 0.09
    worldPoints.push(new THREE.Vector3(p.x + 0.5, y, p.z + 0.5))
  }

  const curve = new THREE.CatmullRomCurve3(worldPoints, false, 'catmullrom', 0.25)
  const segments = Math.max(12, path.length * 8)
  const tubeGeo = new THREE.TubeGeometry(curve, segments, 0.065, 6, false)

  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
  }

  const tubeMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float flow = fract(vUv.x * 6.0 - uTime * 2.4);
        float chev = smoothstep(0.05, 0.35, flow) * smoothstep(0.95, 0.45, flow);
        float edgeFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
        float alpha = (0.28 + 0.72 * chev) * (0.4 + 0.6 * edgeFade);
        gl_FragColor = vec4(uColor * (1.1 + 0.5 * chev), alpha);
      }
    `,
  })

  const group = new THREE.Group()
  group.name = 'TacticalPathRibbon'

  const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat)
  tubeMesh.renderOrder = 6
  group.add(tubeMesh)

  // Glowing waypoint beacon ring on destination tile
  const last = worldPoints[worldPoints.length - 1]
  const destGeo = new THREE.RingGeometry(0.18, 0.34, 24)
  destGeo.rotateX(-Math.PI / 2)
  const destMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const destRing = new THREE.Mesh(destGeo, destMat)
  destRing.position.set(last.x, last.y + 0.01, last.z)
  destRing.renderOrder = 6
  group.add(destRing)

  return { group, points: worldPoints, uniforms }
}

/**
 * Draw high-contrast floating combat text banner onto a Canvas2D context (gracefully no-ops in headless Node).
 */
export function renderFloatingCombatCanvas(
  text: string,
  color: string
): { canvas: HTMLCanvasElement; isCrit: boolean; isMiss: boolean } | null {
  if (typeof document === 'undefined') return null
  const upper = text.toUpperCase()
  const isCrit = upper.includes('CRIT') || upper.includes('!')
  const isMiss = upper.includes('MISS') || upper.includes('DODGE')

  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const fontSize = isCrit ? 40 : isMiss ? 28 : 34
    ctx.font = `900 ${fontSize}px "Cinzel", "Georgia", serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    ctx.shadowColor = isCrit ? '#fbbf24' : color
    ctx.shadowBlur = isCrit ? 18 : 10
    ctx.lineWidth = isCrit ? 7 : 5
    ctx.strokeStyle = 'rgba(8, 10, 16, 0.94)'
    ctx.strokeText(text, canvas.width / 2, canvas.height / 2)

    ctx.shadowBlur = 0
    ctx.fillStyle = isCrit ? '#fef08a' : color
    ctx.fillText(text, canvas.width / 2, canvas.height / 2)
  }

  return { canvas, isCrit, isMiss }
}

/**
 * Builds a translucent parabolic ballistic arc / line-of-sight preview between attacker and target.
 */
export function buildBallisticPreviewArc(
  from: GridPoint,
  to: GridPoint,
  getElevationAt: (x: number, z: number) => number,
  status: 'clear' | 'high_ground' | 'blocked' | 'heal' = 'clear'
): THREE.Group {
  const group = new THREE.Group()
  group.name = 'BallisticPreviewArc'
  group.userData.excludeFromPostGbuffer = true
  group.userData.skipPostGbufferSubtree = true

  const start = new THREE.Vector3(from.x + 0.5, getElevationAt(from.x, from.z) + 0.92, from.z + 0.5)
  const end = new THREE.Vector3(to.x + 0.5, getElevationAt(to.x, to.z) + 0.72, to.z + 0.5)
  const dist = start.distanceTo(end)
  const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5)
  mid.y = Math.max(start.y, end.y) + Math.min(2.6, Math.max(0.45, dist * 0.24))

  const curve = new THREE.QuadraticBezierCurve3(start, mid, end)
  const segs = Math.max(12, Math.min(36, Math.round(dist * 4)))
  const tubeGeo = new THREE.TubeGeometry(curve, segs, 0.045, 6, false)

  const colorHex =
    status === 'blocked'
      ? 0xef4444
      : status === 'high_ground'
        ? 0xfbbf24
        : status === 'heal'
          ? 0x38bdf8
          : 0x22c55e

  const tubeMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: status === 'blocked' ? 0.62 : 0.85,
    depthWrite: false,
  })
  const tube = new THREE.Mesh(tubeGeo, tubeMat)
  tube.renderOrder = 8
  tube.userData.excludeFromPostGbuffer = true
  group.add(tube)

  const ringGeo = new THREE.RingGeometry(0.18, 0.28, 20)
  ringGeo.rotateX(-Math.PI / 2)
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const ring = new THREE.Mesh(ringGeo, ringMat)
  ring.position.set(end.x, getElevationAt(to.x, to.z) + 0.05, end.z)
  ring.renderOrder = 8
  ring.userData.excludeFromPostGbuffer = true
  group.add(ring)

  return group
}

/**
 * Projects ray-clipped translucent crimson enemy vision cones onto the floor for stealth/ambush play.
 */
export function buildEnemySightConesGroup(
  enemies: Entity[],
  scene: SceneBlueprint,
  getElevationAt: (x: number, z: number) => number,
  partyAnchors?: GridPoint[]
): THREE.Group {
  const group = new THREE.Group()
  group.name = 'EnemySightCones'
  group.userData.excludeFromPostGbuffer = true
  group.userData.skipPostGbufferSubtree = true

  const grid = buildGrid(scene, { entities: enemies })
  const steamSet = new Set(
    (scene.surfaces || []).filter((s) => s.type === 'steam').map((s) => `${s.x},${s.z}`)
  )
  const anchors = partyAnchors && partyAnchors.length > 0 ? partyAnchors : scene.partySpawns || []
  const halfAngle = (47.5 * Math.PI) / 180 // 95 deg full cone
  const raySteps = 22

  const mat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  })

  for (const enemy of enemies) {
    if (!enemy || enemy.hp <= 0 || enemy.faction !== 'enemy') continue

    // Determine enemy facing direction (toward nearest party spawn/hero, defaulting South +Z)
    let dirX = 0
    let dirZ = 1
    if (anchors.length > 0) {
      let bestDist = Infinity
      for (const a of anchors) {
        const d = Math.hypot(a.x - enemy.x, a.z - enemy.z)
        if (d < bestDist && d > 0.01) {
          bestDist = d
          dirX = a.x - enemy.x
          dirZ = a.z - enemy.z
        }
      }
    }
    const baseAngle = Math.atan2(dirX, dirZ)
    const maxDist = Math.max(3, Math.min(9, enemy.aggroRadius ?? 6))
    const originX = enemy.x + 0.5
    const originZ = enemy.z + 0.5
    const baseY = getElevationAt(enemy.x, enemy.z) + 0.055

    const positions: number[] = [originX, baseY, originZ]
    for (let i = 0; i <= raySteps; i++) {
      const a = baseAngle - halfAngle + (2 * halfAngle * i) / raySteps
      const rx = Math.sin(a)
      const rz = Math.cos(a)
      let hitDist = maxDist
      for (let step = 0.45; step <= maxDist; step += 0.35) {
        const wx = originX + rx * step
        const wz = originZ + rz * step
        const gx = Math.floor(wx)
        const gz = Math.floor(wz)
        if (gx < 0 || gz < 0 || gx >= scene.width || gz >= scene.depth) {
          hitDist = step
          break
        }
        const gi = gz * grid.w + gx
        if ((gx !== enemy.x || gz !== enemy.z) && (grid.sight[gi] === 1 || steamSet.has(`${gx},${gz}`))) {
          hitDist = step
          break
        }
      }
      positions.push(originX + rx * hitDist, baseY, originZ + rz * hitDist)
    }

    const indices: number[] = []
    for (let i = 1; i <= raySteps; i++) {
      indices.push(0, i, i + 1)
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setIndex(indices)
    geo.computeVertexNormals()

    const coneMesh = new THREE.Mesh(geo, mat)
    coneMesh.renderOrder = 4
    coneMesh.userData.excludeFromPostGbuffer = true
    group.add(coneMesh)
  }

  return group
}
