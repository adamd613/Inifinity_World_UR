import * as THREE from 'three'
import type { SceneBlueprint, SurfaceType, Theme } from '../../shared/types'

export type ShaderSurfaceKind = SurfaceType | 'lava' | 'abyss_void'

interface SurfaceEntry {
  x: number
  z: number
  y: number
  tier: number
  kind: ShaderSurfaceKind
}

interface MergedRect {
  x0: number
  z0: number
  x1: number
  z1: number
  shore: [number, number, number, number] // (x0,z0), (x0,z1), (x1,z1), (x1,z0)
}

const SURFACE_VERT = /* glsl */ `
attribute float aShore;
varying vec3 vWorldPos;
varying vec2 vTileUv;
varying float vShore;
#include <fog_pars_vertex>

void main() {
  vShore = aShore;
  vTileUv = position.xz;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const NOISE_GLSL = /* glsl */ `
float surfHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float surfNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(surfHash(i), surfHash(i + vec2(1.0, 0.0)), u.x),
    mix(surfHash(i + vec2(0.0, 1.0)), surfHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float surfFbm(vec2 p) {
  float v = 0.0;
  v += 0.56 * surfNoise(p);
  v += 0.30 * surfNoise(p * 2.07 + vec2(4.1, 2.7));
  v += 0.14 * surfNoise(p * 4.31 - vec2(1.9, 6.3));
  return v;
}

float surfVoronoi(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float m = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      float h = surfHash(n + g);
      vec2 o = 0.5 + 0.42 * sin(vec2(h * 6.2831, h * 11.4159 + 1.57));
      vec2 r = g + o - f;
      float d = dot(r, r);
      m = min(m, d);
    }
  }
  return sqrt(m);
}
`

function buildFragmentShader(kind: ShaderSurfaceKind): string {
  const header = /* glsl */ `
uniform float uTime;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uAccentColor;
varying vec3 vWorldPos;
varying vec2 vTileUv;
varying float vShore;
#include <fog_pars_fragment>
${NOISE_GLSL}
void main() {
`

  const footer = /* glsl */ `
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

  if (kind === 'water') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float w1 = surfFbm(p * 1.35 + vec2(uTime * 0.28, -uTime * 0.22));
  float w2 = surfFbm(p * 2.65 - vec2(uTime * 0.36, uTime * 0.19));
  float ripple = w1 * 0.6 + w2 * 0.4;

  vec3 col = mix(uDeepColor, uShallowColor, clamp(vShore * 0.55 + ripple * 0.5, 0.0, 1.0));
  float specMask = pow(clamp(ripple, 0.0, 1.0), 4.2) * 0.72;
  col += uAccentColor * specMask;

  // Frothy shoreline curl lapping stone, soil & ship hulls
  float shoreWave = sin(uTime * 2.6 - vShore * 9.0 + w1 * 4.5) * 0.5 + 0.5;
  float foamNoise = smoothstep(0.36, 0.68, w2 * 0.7 + shoreWave * 0.45);
  float foamMask = smoothstep(0.35, 0.96, vShore) * foamNoise;
  col = mix(col, uAccentColor * 1.18, foamMask * 0.85);

  float alpha = mix(0.76, 0.9, clamp(vShore * 0.45 + foamMask * 0.35, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
` +
      footer
    )
  }

  if (kind === 'lava') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  vec2 flow = vec2(uTime * 0.12, uTime * 0.08);
  float cell = surfVoronoi(p * 1.55 + flow);
  float swell = surfFbm(p * 2.2 - flow * 1.4);
  float veinMask = smoothstep(0.18, 0.62, cell + (swell - 0.5) * 0.35);
  float shoreCool = smoothstep(0.55, 1.0, vShore);

  // Dark basalt crust with glowing HDR magma fissures (> 1.0 drives HDR bloom)
  vec3 crust = mix(vec3(0.06, 0.04, 0.04), vec3(0.15, 0.07, 0.05), swell);
  float heat = clamp(1.0 - veinMask * 1.15 - shoreCool * 0.55, 0.0, 1.0);
  float pulse = 0.85 + 0.25 * sin(uTime * 2.1 + swell * 6.0);
  vec3 magma = mix(uDeepColor * 1.6, uShallowColor * 3.6, pow(heat, 1.6)) * pulse;
  vec3 col = mix(crust, magma, smoothstep(0.12, 0.78, heat));
  gl_FragColor = vec4(col, 1.0);
` +
      footer
    )
  }

  if (kind === 'fire') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float f1 = surfFbm(p * 2.4 + vec2(0.0, -uTime * 1.65));
  float f2 = surfFbm(p * 4.5 + vec2(uTime * 0.55, -uTime * 2.4));
  float flame = clamp(f1 * 0.62 + f2 * 0.48, 0.0, 1.0);
  float edgeFade = 1.0 - smoothstep(0.45, 0.98, vShore * 0.9);
  float intensity = flame * (0.65 + 0.35 * edgeFade);

  vec3 ember = uDeepColor * 1.4;
  vec3 blaze = uShallowColor * 3.4;
  vec3 col = mix(ember, blaze, smoothstep(0.32, 0.86, intensity));
  float alpha = clamp(intensity * 0.92 * edgeFade + 0.14 * edgeFade, 0.0, 0.92);
  gl_FragColor = vec4(col, alpha);
` +
      footer
    )
  }

  if (kind === 'ice') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float vor = surfVoronoi(p * 1.9);
  float crack = 1.0 - smoothstep(0.0, 0.08, abs(vor - 0.52));
  float frost = surfFbm(p * 2.8);
  vec3 col = mix(uDeepColor, uShallowColor, clamp(frost * 0.7 + vShore * 0.35, 0.0, 1.0));
  col += uAccentColor * (crack * 0.58 + pow(frost, 3.0) * 0.38);
  float alpha = mix(0.68, 0.88, clamp(crack * 0.5 + vShore * 0.4, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
` +
      footer
    )
  }

  if (kind === 'poison') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float slime = surfFbm(p * 1.7 + vec2(uTime * 0.14, -uTime * 0.11));
  float bubbleVor = surfVoronoi(p * 2.4 + vec2(0.0, uTime * 0.25));
  float bubbleRing = smoothstep(0.24, 0.16, abs(bubbleVor - (0.28 + 0.1 * sin(uTime * 2.8 + p.x * 3.0))));
  vec3 col = mix(uDeepColor, uShallowColor, slime);
  col += uAccentColor * (bubbleRing * 1.45 + smoothstep(0.65, 1.0, vShore) * 0.35);
  float alpha = mix(0.76, 0.92, clamp(slime * 0.35 + bubbleRing * 0.4 + vShore * 0.3, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
` +
      footer
    )
  }

  if (kind === 'blessed') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  vec2 cellUv = fract(vTileUv) - 0.5;
  float rad = length(cellUv);
  float ang = atan(cellUv.y, cellUv.x);
  float ring = 1.0 - smoothstep(0.015, 0.055, abs(rad - 0.34));
  float innerRing = 1.0 - smoothstep(0.012, 0.045, abs(rad - 0.20));
  float runes = smoothstep(0.45, 0.85, sin(ang * 8.0 + uTime * 1.4) * 0.5 + 0.5) * ring;
  float glow = surfFbm(p * 2.0 + uTime * 0.25) * 0.45;
  float pulse = 0.8 + 0.28 * sin(uTime * 2.2 + p.x + p.z);

  vec3 col = mix(uDeepColor, uShallowColor * 2.35, clamp((ring + innerRing + runes) * 0.6 + glow, 0.0, 1.0)) * pulse;
  float mask = clamp(ring * 0.78 + innerRing * 0.62 + runes * 0.45 + (1.0 - smoothstep(0.2, 0.49, rad)) * 0.3, 0.0, 0.9);
  gl_FragColor = vec4(col, mask * (1.0 - vShore * 0.2));
` +
      footer
    )
  }

  if (kind === 'mud') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float grain = surfFbm(p * 3.2);
  float sheen = smoothstep(0.42, 0.78, surfFbm(p * 1.45)) * (1.0 - vShore * 0.5);
  vec3 col = mix(uDeepColor, uShallowColor, grain);
  col += uAccentColor * (sheen * 0.35);
  gl_FragColor = vec4(col, mix(0.86, 0.72, vShore));
` +
      footer
    )
  }

  if (kind === 'oil') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float flow = surfFbm(p * 1.85 + vec2(uTime * 0.06, -uTime * 0.04));
  float phase = flow * 6.2831 + uTime * 0.35;
  vec3 rainbow = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + phase);
  float irid = smoothstep(0.42, 0.76, flow) * 0.42;
  vec3 col = mix(uDeepColor, uShallowColor, flow * 0.65) + rainbow * uAccentColor * irid;
  float alpha = mix(0.88, 0.56, smoothstep(0.45, 0.98, vShore));
  gl_FragColor = vec4(col, alpha);
` +
      footer
    )
  }

  if (kind === 'electrified_water') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float w1 = surfFbm(p * 1.6 + vec2(uTime * 0.32, -uTime * 0.24));
  float vor = surfVoronoi(p * 2.8 + vec2(sin(uTime * 3.1) * 0.18, cos(uTime * 2.7) * 0.18));
  float arc = 1.0 - smoothstep(0.0, 0.065, abs(vor - 0.36));
  float pulse = 0.55 + 0.45 * sin(uTime * 14.0 + p.x * 5.0 + p.z * 3.0);
  float bolt = clamp(arc * (0.65 + 0.85 * pulse), 0.0, 1.4);
  vec3 col = mix(uDeepColor, uShallowColor, clamp(w1 * 0.6 + vShore * 0.4, 0.0, 1.0));
  col += uAccentColor * (bolt * 2.1);
  float alpha = mix(0.8, 0.94, clamp(vShore * 0.35 + bolt * 0.5, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
` +
      footer
    )
  }

  if (kind === 'steam') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float c1 = surfFbm(p * 1.4 + vec2(uTime * 0.22, -uTime * 0.14));
  float c2 = surfFbm(p * 2.6 + vec2(-uTime * 0.18, uTime * 0.19));
  float cloud = smoothstep(0.30, 0.82, c1 * 0.6 + c2 * 0.45);
  float edge = 1.0 - smoothstep(0.45, 0.98, vShore);
  vec3 col = mix(uDeepColor, uShallowColor, cloud);
  float alpha = clamp(cloud * edge * 0.56 + 0.08 * edge, 0.0, 0.62);
  gl_FragColor = vec4(col, alpha);
` +
      footer
    )
  }

  if (kind === 'blood') {
    return (
      header +
      /* glsl */ `
  vec2 p = vWorldPos.xz;
  float pool = surfFbm(p * 2.1 + vec2(uTime * 0.04, 0.0));
  float spec = pow(clamp(pool, 0.0, 1.0), 4.5) * 0.45;
  vec3 col = mix(uDeepColor, uShallowColor, clamp(pool * 0.72, 0.0, 1.0)) + uAccentColor * spec;
  float rim = smoothstep(0.55, 0.98, vShore);
  float alpha = mix(0.86, 0.6, rim);
  gl_FragColor = vec4(col, alpha);
` +
      footer
    )
  }

  // abyss_void (planar rift / chasm pit portal swirl)
  return (
    header +
    /* glsl */ `
  vec2 cellUv = fract(vTileUv) - 0.5;
  float r = length(cellUv);
  float a = atan(cellUv.y, cellUv.x) + uTime * 0.55 - r * 3.4;
  float swirl = surfFbm(vec2(cos(a), sin(a)) * 2.2 + r * 4.0);
  float rim = smoothstep(0.55, 0.98, vShore);
  vec3 col = mix(uDeepColor, uShallowColor * 1.9, swirl * (0.35 + 0.65 * r));
  col = mix(col, uAccentColor * 2.1, rim * smoothstep(0.35, 0.75, swirl));
  gl_FragColor = vec4(col, mix(0.95, 0.85, rim));
` +
    footer
  )
}

function getSurfaceColors(
  kind: ShaderSurfaceKind,
  theme: Theme
): { deep: THREE.Color; shallow: THREE.Color; accent: THREE.Color } {
  switch (kind) {
    case 'water':
      if (theme === 'swamp' || theme === 'sewer') {
        return { deep: new THREE.Color('#142416'), shallow: new THREE.Color('#284d2a'), accent: new THREE.Color('#86b078') }
      }
      if (theme === 'celestial') {
        return { deep: new THREE.Color('#9a6b14'), shallow: new THREE.Color('#eab308'), accent: new THREE.Color('#fef08a') }
      }
      if (theme === 'sky') {
        return { deep: new THREE.Color('#1d4ed8'), shallow: new THREE.Color('#38bdf8'), accent: new THREE.Color('#e0f2fe') }
      }
      if (theme === 'space' || theme === 'astral') {
        return { deep: new THREE.Color('#3b0764'), shallow: new THREE.Color('#9333ea'), accent: new THREE.Color('#e879f9') }
      }
      if (theme === 'glacier') {
        return { deep: new THREE.Color('#0f2c42'), shallow: new THREE.Color('#3885ad'), accent: new THREE.Color('#e0f2fe') }
      }
      return { deep: new THREE.Color('#0a2234'), shallow: new THREE.Color('#185e82'), accent: new THREE.Color('#bfe3f7') }
    case 'lava':
      return { deep: new THREE.Color('#b91c1c'), shallow: new THREE.Color('#fb923c'), accent: new THREE.Color('#fde047') }
    case 'fire':
      return { deep: new THREE.Color('#dc2626'), shallow: new THREE.Color('#f97316'), accent: new THREE.Color('#fde047') }
    case 'ice':
      return { deep: new THREE.Color('#25638f'), shallow: new THREE.Color('#7dd3fc'), accent: new THREE.Color('#f0f9ff') }
    case 'poison':
      return { deep: new THREE.Color('#11381b'), shallow: new THREE.Color('#228b3b'), accent: new THREE.Color('#a3e635') }
    case 'blessed':
      return { deep: new THREE.Color('#92400e'), shallow: new THREE.Color('#f59e0b'), accent: new THREE.Color('#fef3c7') }
    case 'mud':
      return { deep: new THREE.Color('#23160d'), shallow: new THREE.Color('#422918'), accent: new THREE.Color('#6b4f3a') }
    case 'oil':
      return { deep: new THREE.Color('#09090d'), shallow: new THREE.Color('#1c1b22'), accent: new THREE.Color('#9ca3af') }
    case 'electrified_water':
      return { deep: new THREE.Color('#082f49'), shallow: new THREE.Color('#0284c7'), accent: new THREE.Color('#93c5fd') }
    case 'steam':
      return { deep: new THREE.Color('#cbd5e1'), shallow: new THREE.Color('#f8fafc'), accent: new THREE.Color('#ffffff') }
    case 'blood':
      return { deep: new THREE.Color('#3b0712'), shallow: new THREE.Color('#881337'), accent: new THREE.Color('#fb7185') }
    case 'abyss_void':
      return theme === 'space' || theme === 'astral'
        ? { deep: new THREE.Color('#03030c'), shallow: new THREE.Color('#4c1d95'), accent: new THREE.Color('#38bdf8') }
        : { deep: new THREE.Color('#05050a'), shallow: new THREE.Color('#1e1b4b'), accent: new THREE.Color('#6366f1') }
  }
}

function greedyMergeSurfaceEntries(entries: SurfaceEntry[], tierLookup: Map<string, boolean>): MergedRect[] {
  if (entries.length === 0) return []
  const minX = Math.min(...entries.map((e) => e.x))
  const maxX = Math.max(...entries.map((e) => e.x))
  const minZ = Math.min(...entries.map((e) => e.z))
  const maxZ = Math.max(...entries.map((e) => e.z))

  const rects: MergedRect[] = []
  const visited = new Set<string>()

  const isSameLiquid = (x: number, z: number) => tierLookup.has(`${x},${z}`)
  const cornerShore = (vx: number, vz: number): number => {
    const touchesMissing =
      !isSameLiquid(vx - 1, vz - 1) ||
      !isSameLiquid(vx, vz - 1) ||
      !isSameLiquid(vx - 1, vz) ||
      !isSameLiquid(vx, vz)
    return touchesMissing ? 1.0 : 0.0
  }

  for (let z = minZ; z <= maxZ; z++) {
    for (let x = minX; x <= maxX; x++) {
      const k = `${x},${z}`
      if (!tierLookup.has(k) || visited.has(k)) continue

      const c00 = cornerShore(x, z)
      const c01 = cornerShore(x, z + 1)
      const c11 = cornerShore(x + 1, z + 1)
      const c10 = cornerShore(x + 1, z)
      const isPureInterior = c00 === 0 && c01 === 0 && c11 === 0 && c10 === 0

      if (!isPureInterior) {
        visited.add(k)
        rects.push({ x0: x, z0: z, x1: x + 1, z1: z + 1, shore: [c00, c01, c11, c10] })
        continue
      }

      const isPureTile = (tx: number, tz: number) => {
        const tk = `${tx},${tz}`
        if (!tierLookup.has(tk) || visited.has(tk)) return false
        return (
          cornerShore(tx, tz) === 0 &&
          cornerShore(tx, tz + 1) === 0 &&
          cornerShore(tx + 1, tz + 1) === 0 &&
          cornerShore(tx + 1, tz) === 0
        )
      }

      let width = 1
      while (x + width <= maxX && isPureTile(x + width, z)) width++

      let height = 1
      outer: while (z + height <= maxZ) {
        for (let dx = 0; dx < width; dx++) {
          if (!isPureTile(x + dx, z + height)) break outer
        }
        height++
      }

      for (let dz = 0; dz < height; dz++) {
        for (let dx = 0; dx < width; dx++) {
          visited.add(`${x + dx},${z + dz}`)
        }
      }
      rects.push({ x0: x, z0: z, x1: x + width, z1: z + height, shore: [0, 0, 0, 0] })
    }
  }

  return rects
}

/**
 * Builds greedy-merged, shoreline-aware GLSL surface hazards (water, lava, fire, ice, poison, mud, blessed)
 * and drives shared animated shader time uniforms cleanly inside WorldRenderer's frame loop.
 */
export class SurfaceBuilder {
  private animatedMaterials: THREE.ShaderMaterial[] = []

  public build(
    bp: SceneBlueprint,
    getElevationAt: (x: number, z: number) => number,
    surfaceGroup: THREE.Group
  ): void {
    this.disposeMaterialsOnly()

    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const isHeatBiome = bp.theme === 'volcano' || bp.theme === 'abyssal'

    const explicitCells = new Set<string>()
    const entriesByKind = new Map<ShaderSurfaceKind, SurfaceEntry[]>()

    const pushEntry = (entry: SurfaceEntry) => {
      const list = entriesByKind.get(entry.kind) ?? []
      list.push(entry)
      entriesByKind.set(entry.kind, list)
    }

    // 1. Explicit tactical hazard tiles
    for (const s of bp.surfaces || []) {
      if (s.x < 0 || s.x >= w || s.z < 0 || s.z >= d) continue
      const tier = bp.heights?.[s.z * w + s.x] ?? 0
      const elev = getElevationAt(s.x, s.z)
      explicitCells.add(`${s.x},${s.z}`)
      pushEntry({
        x: s.x,
        z: s.z,
        y: elev + (s.type === 'steam' ? 0.12 : 0.024),
        tier,
        kind: s.type,
      })
    }

    // 2. Static obstacle liquid / magma / void cells not already overridden by bp.surfaces
    for (const obs of bp.obstacles || []) {
      if (obs.type !== 'water' && obs.type !== 'lava' && obs.type !== 'space_void' && obs.type !== 'pit') {
        continue
      }
      if (obs.type === 'space_void' && (bp.theme === 'space' || bp.theme === 'sky')) continue

      const ow = Math.max(1, obs.w || 1)
      const od = Math.max(1, obs.d || 1)
      for (let dz = 0; dz < od; dz++) {
        for (let dx = 0; dx < ow; dx++) {
          const tx = obs.x + dx
          const tz = obs.z + dz
          if (tx < 0 || tx >= w || tz < 0 || tz >= d) continue
          if (explicitCells.has(`${tx},${tz}`)) continue

          const tier = bp.heights?.[tz * w + tx] ?? 0
          const elev = getElevationAt(tx, tz)
          if (obs.type === 'water') {
            if (bp.theme === 'ocean') continue
            pushEntry({
              x: tx,
              z: tz,
              y: elev + 0.018,
              tier,
              kind: isHeatBiome ? 'lava' : 'water',
            })
          } else if (obs.type === 'lava') {
            pushEntry({ x: tx, z: tz, y: elev + 0.018, tier, kind: 'lava' })
          } else {
            pushEntry({ x: tx, z: tz, y: elev + 0.012, tier, kind: 'abyss_void' })
          }
        }
      }
    }

    // 3. Emit 1 merged indexed BufferGeometry + 1 GLSL ShaderMaterial per active surface kind
    for (const [kind, kindEntries] of entriesByKind) {
      if (kindEntries.length === 0) continue

      const positions: number[] = []
      const normals: number[] = []
      const shores: number[] = []
      const indices: number[] = []

      // Group entries by height tier so shoreline checks match flat connected elevation planes
      const byTier = new Map<number, { entries: SurfaceEntry[]; lookup: Map<string, boolean>; y: number }>()
      for (const e of kindEntries) {
        let bucket = byTier.get(e.tier)
        if (!bucket) {
          bucket = { entries: [], lookup: new Map(), y: e.y }
          byTier.set(e.tier, bucket)
        }
        bucket.entries.push(e)
        bucket.lookup.set(`${e.x},${e.z}`, true)
      }

      let vtxOffset = 0
      for (const bucket of byTier.values()) {
        const rects = greedyMergeSurfaceEntries(bucket.entries, bucket.lookup)
        const y = bucket.y
        for (const r of rects) {
          positions.push(
            r.x0, y, r.z0,
            r.x0, y, r.z1,
            r.x1, y, r.z1,
            r.x1, y, r.z0
          )
          for (let k = 0; k < 4; k++) normals.push(0, 1, 0)
          shores.push(r.shore[0], r.shore[1], r.shore[2], r.shore[3])
          indices.push(vtxOffset, vtxOffset + 1, vtxOffset + 2, vtxOffset, vtxOffset + 2, vtxOffset + 3)
          vtxOffset += 4
        }
      }

      if (positions.length === 0) continue

      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
      geo.setAttribute('aShore', new THREE.Float32BufferAttribute(shores, 1))
      geo.setIndex(indices)
      geo.computeBoundingSphere()

      const palette = getSurfaceColors(kind, bp.theme)
      const isOpaque = kind === 'lava' || kind === 'abyss_void'
      const mat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uTime: { value: 0 },
            uDeepColor: { value: palette.deep },
            uShallowColor: { value: palette.shallow },
            uAccentColor: { value: palette.accent },
          },
        ]),
        vertexShader: SURFACE_VERT,
        fragmentShader: buildFragmentShader(kind),
        transparent: !isOpaque,
        depthWrite: isOpaque,
        fog: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })

      const mesh = new THREE.Mesh(geo, mat)
      mesh.userData = {
        surfaceType: kind,
        ...(kind === 'steam' ? { excludeFromPostGbuffer: true } : {}),
      }
      surfaceGroup.add(mesh)
      this.animatedMaterials.push(mat)
    }
  }

  public update(elapsedSec: number): void {
    for (const mat of this.animatedMaterials) {
      if (mat.uniforms?.uTime) {
        mat.uniforms.uTime.value = elapsedSec
      }
    }
  }

  private disposeMaterialsOnly(): void {
    this.animatedMaterials = []
  }

  public dispose(): void {
    this.disposeMaterialsOnly()
  }
}

