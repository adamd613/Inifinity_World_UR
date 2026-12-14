import * as THREE from 'three'
import type { LandmarkVista, SceneBlueprint, SkyPreset, Theme, WeatherType } from '../../shared/types'
import { resolveDefaultAtmosphere } from '../../shared/sceneBuilder'
import type { GraphicsConfig } from './GraphicsSettings'
import type { LightingRig } from './LightingRig'
import { disposeObject3D } from './disposeUtils'

export type CelestialMode = 0 | 1 | 2 | 3 | 4 | 5 | 6
// 0 = sun, 1 = silver moon, 2 = blood moon, 3 = eclipse, 4 = aurora, 5 = nebula+stars, 6 = vaulted/interior cavern

export interface SkyPalette {
  preset: Exclude<SkyPreset, 'auto'>
  zenith: string
  horizon: string
  ground: string
  sunColor: string
  cloudColor: string
  celestialMode: CelestialMode
  cloudDensity: number
  starIntensity: number
  isInterior: boolean
}

export interface WeatherProfile {
  weather: WeatherType
  mode: 'none' | 'rain' | 'snow' | 'embers' | 'fireflies' | 'spores' | 'sandstorm' | 'arcane' | 'spray' | 'petals'
  countScale: number
  hasLightning: boolean
  hasRainStreaks: boolean
  colorA: string
  colorB: string
  particleSize: number
}

const INTERIOR_SKY_THEMES = new Set<Theme>(['crypt', 'tavern', 'cavern', 'sewer'])

export function resolveSkyPalette(preset: SkyPreset | undefined, bp: Pick<SceneBlueprint, 'theme' | 'ambient' | 'name' | 'description'>): SkyPalette {
  const fallback = resolveDefaultAtmosphere(bp.theme, undefined, `${bp.name || ''} ${bp.description || ''}`)
  const resolvedPreset: Exclude<SkyPreset, 'auto'> =
    preset && preset !== 'auto' ? preset : bp.ambient?.skyPreset && bp.ambient.skyPreset !== 'auto' ? bp.ambient.skyPreset : fallback.skyPreset

  const isInterior = INTERIOR_SKY_THEMES.has(bp.theme) || resolvedPreset === 'abyssal_void'

  switch (resolvedPreset) {
    case 'golden_sunset':
      return {
        preset: resolvedPreset,
        zenith: '#1e355e',
        horizon: '#f59e62',
        ground: '#3a241b',
        sunColor: '#ffd28a',
        cloudColor: '#ffb578',
        celestialMode: 0,
        cloudDensity: 0.58,
        starIntensity: 0.15,
        isInterior: false,
      }
    case 'blood_moon':
      return {
        preset: resolvedPreset,
        zenith: '#0f0512',
        horizon: '#5c1122',
        ground: '#160409',
        sunColor: '#fb3748',
        cloudColor: '#7f1d2f',
        celestialMode: 2,
        cloudDensity: 0.5,
        starIntensity: 0.55,
        isInterior: false,
      }
    case 'storm_tempest':
      return {
        preset: resolvedPreset,
        zenith: '#182230',
        horizon: '#42556b',
        ground: '#1a222c',
        sunColor: '#a8c2db',
        cloudColor: '#5c7087',
        celestialMode: 1,
        cloudDensity: 0.88,
        starIntensity: 0.05,
        isInterior: false,
      }
    case 'aurora_borealis':
      return {
        preset: resolvedPreset,
        zenith: '#081426',
        horizon: '#1e425e',
        ground: '#112233',
        sunColor: '#6ee7b7',
        cloudColor: '#38bdf8',
        celestialMode: 4,
        cloudDensity: 0.3,
        starIntensity: 0.82,
        isInterior: false,
      }
    case 'crimson_eclipse':
      return {
        preset: resolvedPreset,
        zenith: '#12081c',
        horizon: '#78221e',
        ground: '#1c090a',
        sunColor: '#fb923c',
        cloudColor: '#4c1d24',
        celestialMode: 3,
        cloudDensity: 0.45,
        starIntensity: 0.65,
        isInterior: false,
      }
    case 'starry_nebula':
      return {
        preset: resolvedPreset,
        zenith: '#050414',
        horizon: '#23164a',
        ground: '#08061a',
        sunColor: '#c084fc',
        cloudColor: '#7c3aed',
        celestialMode: 5,
        cloudDensity: 0.35,
        starIntensity: 1.0,
        isInterior: false,
      }
    case 'sunlit_day':
      return {
        preset: resolvedPreset,
        zenith: '#2b6cb0',
        horizon: '#bae6fd',
        ground: '#4a6447',
        sunColor: '#fff6d1',
        cloudColor: '#ffffff',
        celestialMode: 0,
        cloudDensity: 0.52,
        starIntensity: 0.0,
        isInterior: false,
      }
    case 'moonlit_night':
      return {
        preset: resolvedPreset,
        zenith: '#081024',
        horizon: '#1d2d4a',
        ground: '#0c1220',
        sunColor: '#dbeafe',
        cloudColor: '#475f85',
        celestialMode: 1,
        cloudDensity: 0.42,
        starIntensity: 0.85,
        isInterior: false,
      }
    case 'ash_sky':
      return {
        preset: resolvedPreset,
        zenith: '#1a0b09',
        horizon: '#6b2214',
        ground: '#1c0a07',
        sunColor: '#ff7833',
        cloudColor: '#572017',
        celestialMode: 3,
        cloudDensity: 0.78,
        starIntensity: 0.08,
        isInterior: false,
      }
    case 'neon_smog':
      return {
        preset: resolvedPreset,
        zenith: '#090b1c',
        horizon: '#331c54',
        ground: '#090d1a',
        sunColor: '#22d3ee',
        cloudColor: '#ec4899',
        celestialMode: 1,
        cloudDensity: 0.68,
        starIntensity: 0.25,
        isInterior: false,
      }
    case 'cathedral_shafts':
      return {
        preset: resolvedPreset,
        zenith: '#2d3a5e',
        horizon: '#f7d894',
        ground: '#3a3225',
        sunColor: '#fef08a',
        cloudColor: '#fde68a',
        celestialMode: 0,
        cloudDensity: 0.38,
        starIntensity: 0.05,
        isInterior: bp.theme === 'temple',
      }
    case 'abyssal_void':
    default:
      return {
        preset: 'abyssal_void',
        zenith: isInterior ? '#0b0d14' : '#120714',
        horizon: bp.ambient?.fogColor || '#1e2230',
        ground: '#08090e',
        sunColor: bp.ambient?.sunColor || '#8fa4d4',
        cloudColor: '#252a38',
        celestialMode: 6,
        cloudDensity: 0.22,
        starIntensity: bp.theme === 'crypt' || bp.theme === 'cavern' || bp.theme === 'sewer' ? 0.0 : 0.35,
        isInterior,
      }
  }
}

export function resolveWeatherProfile(weather: WeatherType | undefined, theme: Theme): WeatherProfile {
  const resolved = weather ?? resolveDefaultAtmosphere(theme).weather
  switch (resolved) {
    case 'rain':
      return {
        weather: 'rain',
        mode: 'rain',
        countScale: 1.0,
        hasLightning: false,
        hasRainStreaks: true,
        colorA: theme === 'cyberpunk' ? '#38bdf8' : '#a5c9e8',
        colorB: theme === 'cyberpunk' ? '#e879f9' : '#6ea8d6',
        particleSize: 0.08,
      }
    case 'heavy_storm':
      return {
        weather: 'heavy_storm',
        mode: 'rain',
        countScale: 1.5,
        hasLightning: true,
        hasRainStreaks: true,
        colorA: '#b8d4f0',
        colorB: '#7ea8d4',
        particleSize: 0.09,
      }
    case 'snow':
      return {
        weather: 'snow',
        mode: 'snow',
        countScale: 1.15,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: '#f0f9ff',
        colorB: '#bae6fd',
        particleSize: 0.13,
      }
    case 'ash_embers':
      return {
        weather: 'ash_embers',
        mode: 'embers',
        countScale: 1.0,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: '#ff6a1a',
        colorB: '#fbbf24',
        particleSize: 0.11,
      }
    case 'fireflies':
      return {
        weather: 'fireflies',
        mode: 'fireflies',
        countScale: 0.75,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: '#bef264',
        colorB: '#fde047',
        particleSize: 0.16,
      }
    case 'spores':
      return {
        weather: 'spores',
        mode: 'spores',
        countScale: 0.8,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: theme === 'sewer' || theme === 'swamp' ? '#4ade80' : '#67e8f9',
        colorB: theme === 'sewer' || theme === 'swamp' ? '#a3e635' : '#c084fc',
        particleSize: 0.13,
      }
    case 'sandstorm':
      return {
        weather: 'sandstorm',
        mode: 'sandstorm',
        countScale: 1.25,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: '#f5c26b',
        colorB: '#d97706',
        particleSize: 0.11,
      }
    case 'arcane_motes':
      return {
        weather: 'arcane_motes',
        mode: 'arcane',
        countScale: 0.85,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: theme === 'celestial' || theme === 'temple' ? '#fde047' : '#a78bfa',
        colorB: theme === 'celestial' || theme === 'temple' ? '#fef9c3' : '#38bdf8',
        particleSize: 0.14,
      }
    case 'sea_spray':
      return {
        weather: 'sea_spray',
        mode: 'spray',
        countScale: 0.9,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: '#e0f2fe',
        colorB: '#7dd3fc',
        particleSize: 0.12,
      }
    case 'petals':
      return {
        weather: 'petals',
        mode: 'petals',
        countScale: 0.75,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: theme === 'dessert' ? '#f9a8d4' : '#fde68a',
        colorB: theme === 'dessert' ? '#fbcfe8' : '#fca5a5',
        particleSize: 0.14,
      }
    case 'none':
    default:
      return {
        weather: 'none',
        mode: 'none',
        countScale: 0,
        hasLightning: false,
        hasRainStreaks: false,
        colorA: '#ffffff',
        colorB: '#ffffff',
        particleSize: 0.08,
      }
  }
}

const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunColor;
uniform vec3 uCloudColor;
uniform vec3 uSunDir;
uniform float uCelestialMode;
uniform float uCloudDensity;
uniform float uStarIntensity;
uniform float uLightningFlash;
varying vec3 vWorldDir;

float skyHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float skyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), u.x),
    mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float skyFbm(vec2 p) {
  float v = 0.0;
  v += 0.55 * skyNoise(p);
  v += 0.30 * skyNoise(p * 2.1 + vec2(3.1, 1.7));
  v += 0.15 * skyNoise(p * 4.3 - vec2(2.4, 5.2));
  return v;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = dir.y;

  // Vertical gradient: ground -> horizon -> zenith
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.58));
  if (h < 0.0) {
    col = mix(uHorizon, uGround, clamp(-h * 3.2, 0.0, 1.0));
  }

  // Horizon atmospheric glow near sun azimuth
  float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
  float horizonBand = exp(-abs(h) * 7.5);
  col += uSunColor * horizonBand * (0.22 + 0.42 * pow(sunDot, 3.0));

  // Stars & nebula (visible above horizon)
  if (uStarIntensity > 0.01 && h > 0.0) {
    vec2 starUv = dir.xz / (dir.y + 0.35) * 28.0;
    float s = skyHash(floor(starUv));
    float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + s * 62.8);
    float starMask = step(0.986, s) * smoothstep(0.02, 0.25, h);
    col += vec3(0.92, 0.96, 1.0) * starMask * twinkle * uStarIntensity * 1.4;

    if (uCelestialMode > 4.5 && uCelestialMode < 5.5) {
      float neb = skyFbm(dir.xz * 2.4 + vec2(uTime * 0.012, -uTime * 0.008));
      vec3 nebCol = mix(vec3(0.28, 0.08, 0.55), vec3(0.10, 0.62, 0.85), neb);
      col += nebCol * smoothstep(0.38, 0.82, neb) * smoothstep(0.0, 0.35, h) * 0.65;
    }
  }

  // Aurora Borealis curtains (mode 4)
  if (uCelestialMode > 3.5 && uCelestialMode < 4.5 && h > 0.04) {
    float wave = sin(dir.x * 5.0 + uTime * 0.45 + skyFbm(dir.xz * 3.0 + uTime * 0.05) * 4.0);
    float curtain = smoothstep(0.2, 0.95, wave * 0.5 + 0.5) * exp(-abs(h - 0.32) * 5.2);
    vec3 aurCol = mix(vec3(0.12, 0.95, 0.62), vec3(0.45, 0.35, 0.98), clamp(h * 1.8, 0.0, 1.0));
    col += aurCol * curtain * 0.78;
  }

  // Celestial Disc: Sun (0), Silver Moon (1), Blood Moon (2), Crimson Eclipse (3)
  if (uCelestialMode < 3.5) {
    float ang = acos(clamp(dot(dir, normalize(uSunDir)), -1.0, 1.0));
    if (uCelestialMode < 0.5) {
      float disc = smoothstep(0.055, 0.036, ang);
      float halo = exp(-ang * 14.0) * 0.65;
      col += uSunColor * (disc * 1.8 + halo);
    } else if (uCelestialMode < 1.5) {
      float disc = smoothstep(0.048, 0.038, ang);
      float halo = exp(-ang * 18.0) * 0.42;
      col += vec3(0.90, 0.95, 1.0) * (disc * 1.45 + halo);
    } else if (uCelestialMode < 2.5) {
      float disc = smoothstep(0.064, 0.052, ang);
      float crater = skyNoise(dir.xy * 42.0);
      float halo = exp(-ang * 10.0) * 0.55;
      col = mix(col, vec3(0.88, 0.14, 0.18) * (0.75 + 0.35 * crater), disc);
      col += vec3(0.95, 0.18, 0.22) * halo;
    } else {
      // Crimson Eclipse: dark core + fiery corona ring
      float core = smoothstep(0.052, 0.044, ang);
      float ring = smoothstep(0.088, 0.056, ang) * (1.0 - core);
      float corona = exp(-ang * 11.0) * 0.6;
      col = mix(col, vec3(0.02, 0.01, 0.02), core);
      col += uSunColor * (ring * 2.2 + corona);
    }
  }

  // Animated Drifting Clouds (above horizon, skipped for vaulted ceilings)
  if (uCloudDensity > 0.05 && uCelestialMode < 5.5 && h > 0.01) {
    vec2 cloudUv = dir.xz / (h + 0.16) * 0.65 + vec2(uTime * 0.016, uTime * 0.008);
    float c = skyFbm(cloudUv);
    float cloudMask = smoothstep(1.0 - uCloudDensity, 1.02, c) * smoothstep(0.01, 0.18, h);
    vec3 litCloud = mix(uCloudColor * 0.55, uCloudColor * 1.15, 0.4 + 0.6 * pow(sunDot, 2.0));
    col = mix(col, litCloud, cloudMask * 0.68);
  }

  // Storm Lightning Burst
  col += vec3(0.72, 0.86, 1.0) * uLightningFlash;

  gl_FragColor = vec4(col, 1.0);
}
`

const GODRAY_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`

const GODRAY_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vec3 viewDir = normalize(vViewPos);
  float edge = pow(abs(dot(normalize(vNormalView), viewDir)), 1.6);
  float vertFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
  float shimmer = 0.78 + 0.22 * sin(uTime * 0.7 + vUv.x * 6.2831);
  float alpha = edge * vertFade * shimmer * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`

const WATERFALL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const WATERFALL_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
void main() {
  float flow = fract(vUv.y * 3.0 + uTime * 1.35);
  float streak = sin(vUv.x * 26.0 + sin(vUv.y * 12.0 + uTime * 2.0)) * 0.5 + 0.5;
  float foamTop = smoothstep(0.82, 1.0, vUv.y);
  float foamBot = smoothstep(0.24, 0.0, vUv.y);
  vec3 water = mix(vec3(0.18, 0.58, 0.85), vec3(0.75, 0.94, 1.0), streak * 0.65 + (1.0 - flow) * 0.2);
  vec3 col = mix(water, vec3(0.92, 0.98, 1.0), clamp(foamTop + foamBot * 0.85, 0.0, 1.0));
  gl_FragColor = vec4(col, 0.88);
}
`

function createSoftParticleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 32
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 16)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.85)')
  grad.addColorStop(0.75, 'rgba(255,255,255,0.22)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 32, 32)
  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

/**
 * Builds and updates procedural GLSL sky domes, northern hero horizon landmarks,
 * volumetric sun shafts, and dynamic multi-mode weather (including storm lightning).
 */
export class AtmosphereBuilder {
  private skyMesh?: THREE.Mesh
  private skyUniforms?: Record<string, { value: unknown }>
  private godRayGroup?: THREE.Group
  private godRayUniforms: Array<{ uTime: { value: number } }> = []
  private weatherPoints?: THREE.Points
  private weatherRainLines?: THREE.LineSegments
  private weatherVelocities?: Float32Array
  private weatherBounds = { w: 16, d: 20 }
  private weatherProfile: WeatherProfile | null = null
  private particleSpriteTex: THREE.CanvasTexture | null = null
  private animatedShaderMats: THREE.ShaderMaterial[] = []
  private floatingNodes: Array<{ obj: THREE.Object3D; baseY: number; amp: number; speed: number }> = []
  private rotatingNodes: Array<{ obj: THREE.Object3D; speed: number }> = []
  private rainSplashGroup?: THREE.Group
  private rainSplashes: Array<{ mesh: THREE.Mesh; life: number; maxLife: number }> = []
  private nextLightningAt = 0
  private lightningIntensity = 0
  private baseSunIntensity = 1.4
  private onThunderCallback?: () => void

  public getProtectedResources(): ReadonlySet<unknown> {
    const set = new Set<unknown>()
    if (this.particleSpriteTex) set.add(this.particleSpriteTex)
    return set
  }

  public build(
    bp: SceneBlueprint,
    scene: THREE.Scene,
    horizonGroup: THREE.Group,
    graphicsConfig: GraphicsConfig,
    onThunder?: () => void
  ): void {
    this.clear(scene)
    this.onThunderCallback = onThunder
    this.baseSunIntensity = bp.ambient?.sunIntensity ?? 1.4

    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    this.weatherBounds = { w, d }

    // 1. Procedural Sky Dome (excluded from GTAO/Bokeh G-buffer)
    this.buildSkyDome(bp, scene)

    // 2. Hero Horizon Vista Landmark (northern arc behind the playable map)
    this.buildHeroLandmark(bp, horizonGroup)

    // 3. Volumetric God-Rays (skip on performance tier)
    if (bp.ambient?.hasGodRays && graphicsConfig.tier !== 'performance') {
      this.buildGodRays(bp, scene)
    }

    // 4. Dynamic Weather Particles / Storm Rain + Lightning
    this.buildWeather(bp, scene, graphicsConfig)
  }

  public rebuildWeatherAndRays(
    bp: SceneBlueprint,
    scene: THREE.Scene,
    graphicsConfig: GraphicsConfig
  ): void {
    this.clearWeatherAndRays(scene)
    if (bp.ambient?.hasGodRays && graphicsConfig.tier !== 'performance') {
      this.buildGodRays(bp, scene)
    }
    this.buildWeather(bp, scene, graphicsConfig)
  }

  private buildSkyDome(bp: SceneBlueprint, scene: THREE.Scene): void {
    const pal = resolveSkyPalette(bp.ambient?.skyPreset, bp)
    const skyGeo = new THREE.SphereGeometry(125, 32, 20)
    const uniforms: Record<string, { value: unknown }> = {
      uTime: { value: 0 },
      uZenith: { value: new THREE.Color(pal.zenith) },
      uHorizon: { value: new THREE.Color(pal.horizon) },
      uGround: { value: new THREE.Color(pal.ground) },
      uSunColor: { value: new THREE.Color(pal.sunColor) },
      uCloudColor: { value: new THREE.Color(pal.cloudColor) },
      uSunDir: { value: new THREE.Vector3(0.42, 0.34, -0.84).normalize() },
      uCelestialMode: { value: pal.celestialMode },
      uCloudDensity: { value: pal.cloudDensity },
      uStarIntensity: { value: pal.starIntensity },
      uLightningFlash: { value: 0 },
    }
    const skyMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
    const mesh = new THREE.Mesh(skyGeo, skyMat)
    mesh.renderOrder = -100
    mesh.frustumCulled = false
    mesh.userData = { excludeFromPostGbuffer: true, skipPostGbufferSubtree: true }
    scene.add(mesh)
    this.skyMesh = mesh
    this.skyUniforms = uniforms
  }

  private buildHeroLandmark(bp: SceneBlueprint, horizonGroup: THREE.Group): void {
    const fallback = resolveDefaultAtmosphere(bp.theme, undefined, `${bp.name} ${bp.description}`)
    const vista: LandmarkVista =
      bp.ambient?.landmarkVista && bp.ambient.landmarkVista !== 'auto' ? bp.ambient.landmarkVista : fallback.landmarkVista
    if (vista === 'none') return

    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const cx = w / 2
    const dist = Math.max(w, d) * 0.72 + 24
    const root = new THREE.Group()
    // Anchor strictly along the northern (-Z) horizon so isometric camera never clips through it
    root.position.set(cx + w * 0.14, -1.6, d / 2 - dist)
    root.userData = { skipPostGbufferSubtree: true }

    const stoneDark = new THREE.MeshStandardMaterial({ color: 0x262b36, roughness: 0.88, metalness: 0.08 })
    const stoneLight = new THREE.MeshStandardMaterial({ color: 0x525a6b, roughness: 0.82, metalness: 0.06 })
    const warmWindow = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.9,
      roughness: 0.3,
    })

    if (vista === 'distant_citadel' || vista === 'cathedral_spires') {
      const isCath = vista === 'cathedral_spires'
      const keep = new THREE.Mesh(new THREE.BoxGeometry(10, isCath ? 14 : 11, 7), stoneDark)
      keep.position.y = isCath ? 7 : 5.5
      root.add(keep)

      const towerOffsets = isCath ? [-4.2, 4.2] : [-5.6, 0, 5.6]
      towerOffsets.forEach((tx, idx) => {
        const th = isCath ? 19 : idx === 1 ? 15.5 : 12.5
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, th, 8), stoneLight)
        tower.position.set(tx, th / 2, 0.5)
        const spire = new THREE.Mesh(new THREE.ConeGeometry(1.7, isCath ? 6.5 : 4.2, 8), stoneDark)
        spire.position.set(tx, th + (isCath ? 3.2 : 2.1), 0.5)
        root.add(tower, spire)
      })

      for (const wx of [-2.4, 0, 2.4]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.8, 0.3), warmWindow)
        win.position.set(wx, 8.2, 3.6)
        root.add(win)
      }
      if (isCath) {
        const rose = new THREE.Mesh(new THREE.CircleGeometry(1.5, 16), warmWindow)
        rose.position.set(0, 11.4, 3.65)
        root.add(rose)
      }
    } else if (vista === 'erupting_caldera') {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(16, 17, 9, 1, true), stoneDark)
      cone.position.y = 7.2
      const rim = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.85, 8, 16), new THREE.MeshStandardMaterial({
        color: 0xff5500,
        emissive: 0xff4500,
        emissiveIntensity: 2.3,
      }))
      rim.rotation.x = Math.PI / 2
      rim.position.y = 14.8
      const plume = new THREE.Mesh(
        new THREE.ConeGeometry(5.5, 13, 10),
        new THREE.MeshStandardMaterial({ color: 0x2b1d1c, emissive: 0x7c2d12, emissiveIntensity: 0.45, transparent: true, opacity: 0.65 })
      )
      plume.rotation.x = Math.PI
      plume.position.y = 21.5
      root.add(cone, rim, plume)
      this.floatingNodes.push({ obj: plume, baseY: 21.5, amp: 0.9, speed: 0.5 })
    } else if (vista === 'waterfall_cliff') {
      const cliffL = new THREE.Mesh(new THREE.BoxGeometry(11, 16, 7), stoneDark)
      cliffL.position.set(-5.2, 7.5, 0)
      const cliffR = new THREE.Mesh(new THREE.BoxGeometry(10, 14, 7), stoneLight)
      cliffR.position.set(5.6, 6.5, -0.5)
      const wfMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: WATERFALL_VERT,
        fragmentShader: WATERFALL_FRAG,
        transparent: true,
      })
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 14.5), wfMat)
      fall.position.set(0.2, 7.2, 3.45)
      const mist = new THREE.Mesh(
        new THREE.SphereGeometry(3.4, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.32, depthWrite: false })
      )
      mist.scale.set(1.8, 0.55, 1.1)
      mist.position.set(0.2, 0.8, 4.0)
      root.add(cliffL, cliffR, fall, mist)
      this.animatedShaderMats.push(wfMat)
    } else if (vista === 'colossal_statue') {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 6), stoneDark)
      plinth.position.y = 2.5
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.7, 9, 8), stoneLight)
      torso.position.y = 9.2
      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(1.7, 0), stoneLight)
      head.position.y = 15.0
      const sword = new THREE.Mesh(new THREE.BoxGeometry(0.7, 11, 0.35), stoneDark)
      sword.position.set(2.8, 9.8, 1.5)
      const crown = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.22, 6, 14), warmWindow)
      crown.rotation.x = Math.PI / 2
      crown.position.y = 16.5
      root.add(plinth, torso, head, sword, crown)
    } else if (vista === 'floating_monoliths') {
      const runeMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x8b5cf6,
        emissiveIntensity: 2.0,
      })
      const configs = [
        { x: -7, y: 8, s: 1.0, spd: 0.6 },
        { x: 0, y: 11, s: 1.45, spd: 0.45 },
        { x: 7.5, y: 7.5, s: 0.9, spd: 0.72 },
      ]
      for (const cfg of configs) {
        const mono = new THREE.Group()
        mono.position.set(cfg.x, cfg.y, 0)
        const shaft = new THREE.Mesh(new THREE.OctahedronGeometry(2.2 * cfg.s, 0), stoneDark)
        shaft.scale.set(0.65, 2.5, 0.65)
        const band = new THREE.Mesh(new THREE.TorusGeometry(1.7 * cfg.s, 0.14, 6, 16), runeMat)
        band.rotation.x = Math.PI / 2
        mono.add(shaft, band)
        root.add(mono)
        this.floatingNodes.push({ obj: mono, baseY: cfg.y, amp: 0.85, speed: cfg.spd })
      }
    } else if (vista === 'mountain_range') {
      const snowMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 })
      const peaks = [
        { x: -11, h: 15, r: 7 },
        { x: -2, h: 20, r: 8.5 },
        { x: 8, h: 16.5, r: 7.2 },
        { x: 16, h: 12, r: 6 },
      ]
      for (const pk of peaks) {
        const mtn = new THREE.Mesh(new THREE.ConeGeometry(pk.r, pk.h, 6), stoneDark)
        mtn.position.set(pk.x, pk.h / 2, 0)
        const cap = new THREE.Mesh(new THREE.ConeGeometry(pk.r * 0.42, pk.h * 0.42, 6), snowMat)
        cap.position.set(pk.x, pk.h * 0.8, 0)
        root.add(mtn, cap)
      }
    } else if (vista === 'megacity_skyline') {
      const isCyber = bp.theme === 'cyberpunk'
      const neonMat = new THREE.MeshStandardMaterial({
        color: isCyber ? 0x22d3ee : 0xfef08a,
        emissive: isCyber ? 0xec4899 : 0xf59e0b,
        emissiveIntensity: 2.1,
      })
      const towers = [
        { x: -11, w: 3.6, h: 15 },
        { x: -6, w: 4.2, h: 21 },
        { x: 0, w: 5.0, h: 25 },
        { x: 6.2, w: 4.0, h: 18 },
        { x: 11.5, w: 3.4, h: 14 },
      ]
      for (const tw of towers) {
        const bldg = new THREE.Mesh(new THREE.BoxGeometry(tw.w, tw.h, tw.w), stoneDark)
        bldg.position.set(tw.x, tw.h / 2, 0)
        const strip = new THREE.Mesh(new THREE.BoxGeometry(tw.w * 0.8, 0.35, tw.w + 0.15), neonMat)
        strip.position.set(tw.x, tw.h * 0.72, 0)
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), neonMat)
        beacon.position.set(tw.x, tw.h + 0.6, 0)
        root.add(bldg, strip, beacon)
      }
    } else if (vista === 'sunken_shipwreck_bay') {
      const rockL = new THREE.Mesh(new THREE.ConeGeometry(4.5, 11, 6), stoneDark)
      rockL.position.set(-7, 5, 0)
      const rockR = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.2, 13, 8), stoneLight)
      rockR.position.set(6.5, 6.5, 0)
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 10), warmWindow)
      lantern.position.set(6.5, 13.8, 0)
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(2.4, 18, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
      )
      beam.rotation.z = Math.PI / 2
      const beamPivot = new THREE.Group()
      beamPivot.position.set(6.5, 13.8, 0)
      beam.position.x = 9
      beamPivot.add(beam)
      this.rotatingNodes.push({ obj: beamPivot, speed: 0.45 })
      root.add(rockL, rockR, lantern, beamPivot)
    } else if (vista === 'world_tree') {
      const barkMat = new THREE.MeshStandardMaterial({ color: 0x3f2a1d, roughness: 0.92 })
      const leafMat = new THREE.MeshStandardMaterial({
        color: 0x2d5e24,
        emissive: 0x84cc16,
        emissiveIntensity: 0.25,
        roughness: 0.78,
      })
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 4.2, 16, 9), barkMat)
      trunk.position.y = 8
      root.add(trunk)
      const blobs = [
        [0, 18, 0, 7.5],
        [-5.2, 15.5, 1.5, 5.2],
        [5.4, 16.0, -1.2, 5.4],
        [0, 21.5, 0, 4.8],
      ]
      for (const [bx, by, bz, br] of blobs) {
        const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 1), leafMat)
        canopy.scale.set(1.2, 0.72, 1.1)
        canopy.position.set(bx, by, bz)
        root.add(canopy)
      }
    }

    horizonGroup.add(root)
  }

  private buildGodRays(bp: SceneBlueprint, scene: THREE.Scene): void {
    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const grp = new THREE.Group()
    grp.userData = { excludeFromPostGbuffer: true, skipPostGbufferSubtree: true }

    const rayColor = new THREE.Color(bp.ambient?.sunColor || '#ffe2a8')
    const shaftGeo = new THREE.CylinderGeometry(0.45, 2.35, 15, 14, 1, true)
    const count = 4
    for (let i = 0; i < count; i++) {
      const uniforms = {
        uTime: { value: i * 1.3 },
        uColor: { value: rayColor },
        uOpacity: { value: bp.theme === 'temple' || bp.theme === 'celestial' ? 0.13 : 0.085 },
      }
      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: GODRAY_VERT,
        fragmentShader: GODRAY_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
      const shaft = new THREE.Mesh(shaftGeo, mat)
      const fx = w * (0.22 + (i / Math.max(1, count - 1)) * 0.56)
      const fz = d * (0.18 + (i % 2) * 0.28)
      shaft.position.set(fx, 5.8, fz)
      shaft.rotation.set(0.24, 0, -0.34)
      shaft.renderOrder = 20
      shaft.userData = { excludeFromPostGbuffer: true }
      grp.add(shaft)
      this.godRayUniforms.push(uniforms)
    }

    scene.add(grp)
    this.godRayGroup = grp
  }

  private buildWeather(bp: SceneBlueprint, scene: THREE.Scene, graphicsConfig: GraphicsConfig): void {
    const profile = resolveWeatherProfile(bp.ambient?.weather, bp.theme)
    this.weatherProfile = profile
    if (profile.mode === 'none' || profile.countScale <= 0) return

    const w = Math.max(1, bp.width || 16)
    const d = Math.max(1, bp.depth || 20)
    const baseCount = Math.max(36, Math.round(260 * graphicsConfig.particleDensity * profile.countScale))

    if (profile.hasRainStreaks) {
      const positions = new Float32Array(baseCount * 6)
      const vels = new Float32Array(baseCount * 3)
      for (let i = 0; i < baseCount; i++) {
        const px = Math.random() * w
        const py = 0.4 + Math.random() * 6.5
        const pz = Math.random() * d
        const vx = profile.weather === 'heavy_storm' ? -1.4 : -0.6
        const vy = -(7.5 + Math.random() * 4.5)
        const vz = 0.25
        vels[i * 3] = vx
        vels[i * 3 + 1] = vy
        vels[i * 3 + 2] = vz
        const len = 0.055
        positions[i * 6] = px
        positions[i * 6 + 1] = py
        positions[i * 6 + 2] = pz
        positions[i * 6 + 3] = px - vx * len
        positions[i * 6 + 4] = py - vy * len
        positions[i * 6 + 5] = pz - vz * len
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      const mat = new THREE.LineBasicMaterial({
        color: profile.colorA,
        transparent: true,
        opacity: profile.weather === 'heavy_storm' ? 0.52 : 0.36,
        depthWrite: false,
      })
      const lines = new THREE.LineSegments(geo, mat)
      lines.userData = { excludeFromPostGbuffer: true }
      scene.add(lines)
      this.weatherRainLines = lines
      this.weatherVelocities = vels

      if (graphicsConfig.tier !== 'performance') {
        const splashGroup = new THREE.Group()
        splashGroup.userData = { excludeFromPostGbuffer: true }
        scene.add(splashGroup)
        this.rainSplashGroup = splashGroup
      }
      if (profile.hasLightning) {
        this.nextLightningAt = 2.5 + Math.random() * 4.0
      }
      return
    }

    // Soft radial sprite particles (never hard pixel squares)
    if (!this.particleSpriteTex) {
      this.particleSpriteTex = createSoftParticleTexture()
    }
    const positions = new Float32Array(baseCount * 3)
    const colors = new Float32Array(baseCount * 3)
    const vels = new Float32Array(baseCount * 3)
    const colA = new THREE.Color(profile.colorA)
    const colB = new THREE.Color(profile.colorB)

    for (let i = 0; i < baseCount; i++) {
      const idx = i * 3
      positions[idx] = Math.random() * w
      positions[idx + 1] = 0.2 + Math.random() * 4.4
      positions[idx + 2] = Math.random() * d

      const mixT = Math.random()
      const c = colA.clone().lerp(colB, mixT)
      colors[idx] = c.r
      colors[idx + 1] = c.g
      colors[idx + 2] = c.b

      if (profile.mode === 'snow') {
        vels[idx] = 0.25 + Math.random() * 0.45
        vels[idx + 1] = -(0.45 + Math.random() * 0.55)
        vels[idx + 2] = (Math.random() - 0.5) * 0.25
      } else if (profile.mode === 'embers') {
        vels[idx] = (Math.random() - 0.5) * 0.45
        vels[idx + 1] = 0.45 + Math.random() * 0.9
        vels[idx + 2] = (Math.random() - 0.5) * 0.45
      } else if (profile.mode === 'sandstorm') {
        vels[idx] = 1.6 + Math.random() * 1.4
        vels[idx + 1] = (Math.random() - 0.45) * 0.2
        vels[idx + 2] = 0.35 + Math.random() * 0.4
      } else if (profile.mode === 'petals') {
        vels[idx] = 0.35 + Math.random() * 0.35
        vels[idx + 1] = -(0.22 + Math.random() * 0.25)
        vels[idx + 2] = (Math.random() - 0.5) * 0.25
      } else {
        // fireflies, spores, arcane, spray
        vels[idx] = (Math.random() - 0.5) * 0.24
        vels[idx + 1] = (Math.random() - 0.35) * 0.22
        vels[idx + 2] = (Math.random() - 0.5) * 0.24
      }
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    this.weatherVelocities = vels

    const mat = new THREE.PointsMaterial({
      size: profile.particleSize,
      map: this.particleSpriteTex ?? undefined,
      vertexColors: true,
      transparent: true,
      opacity: profile.mode === 'fireflies' || profile.mode === 'embers' || profile.mode === 'arcane' ? 0.92 : 0.78,
      blending:
        profile.mode === 'fireflies' || profile.mode === 'embers' || profile.mode === 'arcane'
          ? THREE.AdditiveBlending
          : THREE.NormalBlending,
      depthWrite: false,
    })
    const points = new THREE.Points(geo, mat)
    points.userData = { excludeFromPostGbuffer: true }
    scene.add(points)
    this.weatherPoints = points
  }

  public update(delta: number, elapsedSec: number, cameraPos: THREE.Vector3, lightingRig: LightingRig): void {
    if (this.skyMesh && this.skyUniforms) {
      this.skyMesh.position.set(cameraPos.x, 0, cameraPos.z)
      this.skyUniforms.uTime.value = elapsedSec
      this.skyUniforms.uLightningFlash.value = this.lightningIntensity
    }

    for (const u of this.godRayUniforms) {
      u.uTime.value = elapsedSec
    }
    for (const mat of this.animatedShaderMats) {
      if (mat.uniforms?.uTime) mat.uniforms.uTime.value = elapsedSec
    }
    for (const f of this.floatingNodes) {
      f.obj.position.y = f.baseY + Math.sin(elapsedSec * f.speed) * f.amp
    }
    for (const r of this.rotatingNodes) {
      r.obj.rotation.y = elapsedSec * r.speed
    }

    // Lightning decay & storm trigger
    if (this.weatherProfile?.hasLightning) {
      if (elapsedSec >= this.nextLightningAt) {
        this.lightningIntensity = 1.0
        this.nextLightningAt = elapsedSec + 5.5 + Math.random() * 8.5
        this.onThunderCallback?.()
      }
      if (this.lightningIntensity > 0.005) {
        this.lightningIntensity = Math.max(0, this.lightningIntensity - delta * 3.6)
        lightingRig.sunLight.intensity = this.baseSunIntensity + this.lightningIntensity * 2.4
      } else if (lightingRig.sunLight.intensity !== this.baseSunIntensity && this.lightningIntensity === 0) {
        lightingRig.sunLight.intensity = this.baseSunIntensity
      }
    }

    const { w, d } = this.weatherBounds
    if (this.weatherRainLines && this.weatherVelocities) {
      const posAttr = this.weatherRainLines.geometry.attributes.position as THREE.BufferAttribute
      const arr = posAttr.array as Float32Array
      const vels = this.weatherVelocities
      const streakLen = 0.055
      const count = posAttr.count / 2
      for (let i = 0; i < count; i++) {
        const vi = i * 3
        const pi = i * 6
        let x = arr[pi] + vels[vi] * delta
        let y = arr[pi + 1] + vels[vi + 1] * delta
        let z = arr[pi + 2] + vels[vi + 2] * delta
        if (y < 0.05) {
          if (this.rainSplashGroup && this.rainSplashes.length < 18 && Math.random() < 0.14) {
            this.spawnRainSplash(x, z)
          }
          y = 5.5 + Math.random() * 1.8
          x = Math.random() * w
          z = Math.random() * d
        }
        if (x < 0) x += w
        else if (x > w) x -= w
        if (z < 0) z += d
        else if (z > d) z -= d

        arr[pi] = x
        arr[pi + 1] = y
        arr[pi + 2] = z
        arr[pi + 3] = x - vels[vi] * streakLen
        arr[pi + 4] = y - vels[vi + 1] * streakLen
        arr[pi + 5] = z - vels[vi + 2] * streakLen
      }
      posAttr.needsUpdate = true
    }

    if (this.rainSplashes.length > 0) {
      for (let i = this.rainSplashes.length - 1; i >= 0; i--) {
        const sp = this.rainSplashes[i]
        sp.life += delta
        const t = sp.life / sp.maxLife
        if (t >= 1) {
          this.rainSplashGroup?.remove(sp.mesh)
          sp.mesh.geometry.dispose()
          ;(sp.mesh.material as THREE.Material).dispose()
          this.rainSplashes.splice(i, 1)
        } else {
          const s = 0.25 + t * 1.4
          sp.mesh.scale.set(s, s, 1)
          ;(sp.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.45
        }
      }
    }

    if (this.weatherPoints && this.weatherVelocities) {
      const posAttr = this.weatherPoints.geometry.attributes.position as THREE.BufferAttribute
      const positions = posAttr.array as Float32Array
      const vels = this.weatherVelocities
      const isSwirl = this.weatherProfile?.mode === 'fireflies' || this.weatherProfile?.mode === 'petals'
      for (let i = 0; i < posAttr.count; i++) {
        const idx = i * 3
        const swirlX = isSwirl ? Math.sin(elapsedSec * 1.8 + i) * 0.25 : 0
        positions[idx] += (vels[idx] + swirlX) * delta
        positions[idx + 1] += vels[idx + 1] * delta
        positions[idx + 2] += vels[idx + 2] * delta

        if (positions[idx + 1] > 4.6) positions[idx + 1] = 0.2
        else if (positions[idx + 1] < 0.15) positions[idx + 1] = 4.4
        if (positions[idx] < 0) positions[idx] = w
        else if (positions[idx] > w) positions[idx] = 0
        if (positions[idx + 2] < 0) positions[idx + 2] = d
        else if (positions[idx + 2] > d) positions[idx + 2] = 0
      }
      posAttr.needsUpdate = true
    }
  }

  private spawnRainSplash(x: number, z: number): void {
    if (!this.rainSplashGroup) return
    const geo = new THREE.RingGeometry(0.08, 0.13, 10)
    const mat = new THREE.MeshBasicMaterial({
      color: 0xcbe7ff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(x, 0.04, z)
    mesh.userData = { excludeFromPostGbuffer: true }
    this.rainSplashGroup.add(mesh)
    this.rainSplashes.push({ mesh, life: 0, maxLife: 0.35 })
  }

  private clearWeatherAndRays(scene: THREE.Scene): void {
    const protectedSet = this.getProtectedResources()
    if (this.godRayGroup) {
      scene.remove(this.godRayGroup)
      disposeObject3D(this.godRayGroup, protectedSet)
      this.godRayGroup = undefined
    }
    this.godRayUniforms = []

    if (this.weatherPoints) {
      scene.remove(this.weatherPoints)
      disposeObject3D(this.weatherPoints, protectedSet)
      this.weatherPoints = undefined
    }
    if (this.weatherRainLines) {
      scene.remove(this.weatherRainLines)
      disposeObject3D(this.weatherRainLines, protectedSet)
      this.weatherRainLines = undefined
    }
    if (this.rainSplashGroup) {
      scene.remove(this.rainSplashGroup)
      disposeObject3D(this.rainSplashGroup, protectedSet)
      this.rainSplashGroup = undefined
    }
    this.rainSplashes = []
    this.weatherVelocities = undefined
    this.lightningIntensity = 0
  }

  public clear(scene: THREE.Scene): void {
    const protectedSet = this.getProtectedResources()
    if (this.skyMesh) {
      scene.remove(this.skyMesh)
      disposeObject3D(this.skyMesh, protectedSet)
      this.skyMesh = undefined
      this.skyUniforms = undefined
    }
    this.clearWeatherAndRays(scene)
    this.animatedShaderMats = []
    this.floatingNodes = []
    this.rotatingNodes = []
    this.onThunderCallback = undefined
  }

  public dispose(scene?: THREE.Scene): void {
    if (scene) this.clear(scene)
    if (this.particleSpriteTex) {
      this.particleSpriteTex.dispose()
      this.particleSpriteTex = null
    }
  }
}
