import * as THREE from 'three'
import type { SceneBlueprint, Theme } from '../../shared/types'
import { SHADOW_MAP_SIZES, type GraphicsConfig } from './GraphicsSettings'

export type BiomeMoodId =
  | 'dungeon_warm'
  | 'crypt_cold'
  | 'outdoor_twilight'
  | 'outdoor_day'
  | 'desert_heat'
  | 'volcano_ember'
  | 'arctic_ice'
  | 'cyber_neon'
  | 'cosmic_void'

export interface MoodPalette {
  id: BiomeMoodId
  envIntensity: number
  skyTint: string
  bounceWarm: string
  bounceCool: string
  rimColor: string
  rimIntensity: number
  gradeWarmth: number
  gradeContrast: number
  vignetteStrength: number
}

const MOOD_PALETTES: Record<BiomeMoodId, MoodPalette> = {
  dungeon_warm: {
    id: 'dungeon_warm',
    envIntensity: 0.72,
    skyTint: '#242938',
    bounceWarm: '#ffb067',
    bounceCool: '#44628c',
    rimColor: '#7698cf',
    rimIntensity: 0.62,
    gradeWarmth: 0.14,
    gradeContrast: 1.08,
    vignetteStrength: 0.28,
  },
  crypt_cold: {
    id: 'crypt_cold',
    envIntensity: 0.68,
    skyTint: '#17202b',
    bounceWarm: '#8b6e4e',
    bounceCool: '#4d8299',
    rimColor: '#69a6c7',
    rimIntensity: 0.72,
    gradeWarmth: -0.14,
    gradeContrast: 1.11,
    vignetteStrength: 0.34,
  },
  outdoor_twilight: {
    id: 'outdoor_twilight',
    envIntensity: 0.78,
    skyTint: '#364459',
    bounceWarm: '#b88858',
    bounceCool: '#4e6f94',
    rimColor: '#88aedb',
    rimIntensity: 0.66,
    gradeWarmth: -0.04,
    gradeContrast: 1.07,
    vignetteStrength: 0.24,
  },
  outdoor_day: {
    id: 'outdoor_day',
    envIntensity: 0.85,
    skyTint: '#6e84a3',
    bounceWarm: '#d6ae7b',
    bounceCool: '#5b7aa1',
    rimColor: '#9abde6',
    rimIntensity: 0.54,
    gradeWarmth: 0.06,
    gradeContrast: 1.05,
    vignetteStrength: 0.18,
  },
  desert_heat: {
    id: 'desert_heat',
    envIntensity: 0.88,
    skyTint: '#9c7d5e',
    bounceWarm: '#ffbe73',
    bounceCool: '#5c6c8a',
    rimColor: '#f5cfa0',
    rimIntensity: 0.58,
    gradeWarmth: 0.2,
    gradeContrast: 1.07,
    vignetteStrength: 0.22,
  },
  volcano_ember: {
    id: 'volcano_ember',
    envIntensity: 0.75,
    skyTint: '#2b1919',
    bounceWarm: '#ff6d2e',
    bounceCool: '#4a435c',
    rimColor: '#ff824d',
    rimIntensity: 0.78,
    gradeWarmth: 0.22,
    gradeContrast: 1.12,
    vignetteStrength: 0.32,
  },
  arctic_ice: {
    id: 'arctic_ice',
    envIntensity: 0.92,
    skyTint: '#6b94bd',
    bounceWarm: '#9cb3c9',
    bounceCool: '#65b4e8',
    rimColor: '#bce4ff',
    rimIntensity: 0.68,
    gradeWarmth: -0.2,
    gradeContrast: 1.06,
    vignetteStrength: 0.22,
  },
  cyber_neon: {
    id: 'cyber_neon',
    envIntensity: 0.82,
    skyTint: '#11162a',
    bounceWarm: '#e84393',
    bounceCool: '#00d2d3',
    rimColor: '#38bdf8',
    rimIntensity: 0.8,
    gradeWarmth: -0.06,
    gradeContrast: 1.12,
    vignetteStrength: 0.3,
  },
  cosmic_void: {
    id: 'cosmic_void',
    envIntensity: 0.82,
    skyTint: '#141129',
    bounceWarm: '#c084fc',
    bounceCool: '#38bdf8',
    rimColor: '#a78bfa',
    rimIntensity: 0.76,
    gradeWarmth: -0.08,
    gradeContrast: 1.1,
    vignetteStrength: 0.3,
  },
}

export function resolveBiomeMood(theme?: Theme): MoodPalette {
  switch (theme) {
    case 'tavern':
    case 'castle':
    case 'steampunk':
      return MOOD_PALETTES.dungeon_warm
    case 'crypt':
    case 'sewer':
    case 'sanguine':
    case 'cavern':
      return MOOD_PALETTES.crypt_cold
    case 'forest':
    case 'swamp':
    case 'ruins':
    case 'village':
    case 'city':
    case 'ocean':
      return MOOD_PALETTES.outdoor_twilight
    case 'plains':
    case 'island':
    case 'temple':
    case 'sky':
    case 'celestial':
      return MOOD_PALETTES.outdoor_day
    case 'desert':
    case 'dessert':
      return MOOD_PALETTES.desert_heat
    case 'volcano':
    case 'abyssal':
      return MOOD_PALETTES.volcano_ember
    case 'glacier':
    case 'mountain':
      return MOOD_PALETTES.arctic_ice
    case 'cyberpunk':
      return MOOD_PALETTES.cyber_neon
    case 'space':
    case 'astral':
      return MOOD_PALETTES.cosmic_void
    default:
      return MOOD_PALETTES.dungeon_warm
  }
}

/**
 * Gritty BG3 chiaroscuro lighting rig + cached PMREM environment maps per biome mood.
 */
export class LightingRig {
  public readonly hemiLight: THREE.HemisphereLight
  public readonly sunLight: THREE.DirectionalLight
  public readonly rimLight: THREE.DirectionalLight
  public pointLights: THREE.PointLight[] = []

  private scene: THREE.Scene
  private pmremGenerator: THREE.PMREMGenerator
  private envCache = new Map<BiomeMoodId, THREE.WebGLRenderTarget>()
  private activeMood: MoodPalette = MOOD_PALETTES.dungeon_warm
  private activeShadowMapSize = 2048
  private maxShadowPointLights = 2

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, config: GraphicsConfig) {
    this.scene = scene
    this.pmremGenerator = new THREE.PMREMGenerator(renderer)
    this.pmremGenerator.compileCubemapShader()

    this.hemiLight = new THREE.HemisphereLight(0x9fb8db, 0x1a1e29, 0.72)
    this.scene.add(this.hemiLight)

    this.activeShadowMapSize = SHADOW_MAP_SIZES[config.shadowQuality]
    this.maxShadowPointLights = config.maxShadowPointLights

    this.sunLight = new THREE.DirectionalLight(0xfff1dc, 1.55)
    this.sunLight.castShadow = true
    this.sunLight.shadow.mapSize.width = this.activeShadowMapSize
    this.sunLight.shadow.mapSize.height = this.activeShadowMapSize
    this.sunLight.shadow.bias = -0.00018
    this.sunLight.shadow.normalBias = 0.025
    this.sunLight.shadow.radius = 2.5
    this.sunLight.shadow.camera.near = 1
    this.sunLight.shadow.camera.far = 75
    this.sunLight.shadow.camera.left = -22
    this.sunLight.shadow.camera.right = 22
    this.sunLight.shadow.camera.top = 22
    this.sunLight.shadow.camera.bottom = -22
    this.scene.add(this.sunLight)
    this.scene.add(this.sunLight.target)

    // Chiaroscuro rim directional light to carve silhouettes from deep shadows
    this.rimLight = new THREE.DirectionalLight(0x7698cf, 0.62)
    this.rimLight.castShadow = false
    this.scene.add(this.rimLight)
    this.scene.add(this.rimLight.target)

    this.applyEnvironmentForMood(this.activeMood)
  }

  public getActiveMood(): MoodPalette {
    return this.activeMood
  }

  public applyGraphicsConfig(config: GraphicsConfig): void {
    const nextSize = SHADOW_MAP_SIZES[config.shadowQuality]
    this.maxShadowPointLights = config.maxShadowPointLights

    if (nextSize !== this.activeShadowMapSize) {
      this.activeShadowMapSize = nextSize
      this.sunLight.shadow.mapSize.width = nextSize
      this.sunLight.shadow.mapSize.height = nextSize
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose()
        this.sunLight.shadow.map = null
      }
    }

    // Rebalance existing point lights' castShadow allowance without rebuilding scene
    this.refreshPointLightShadows()
  }

  public applySceneMood(bp: SceneBlueprint): MoodPalette {
    const mood = resolveBiomeMood(bp.theme)
    this.activeMood = mood
    const w = typeof bp.width === 'number' && bp.width > 0 ? bp.width : 16
    const d = typeof bp.depth === 'number' && bp.depth > 0 ? bp.depth : 20

    const amb = bp.ambient
    const skyColor = amb?.skyColor || mood.skyTint
    const fogColor = amb?.fogColor || '#151923'
    const groundColor = amb?.groundColor || '#141720'
    const sunColor = amb?.sunColor || '#ffe8c7'
    const rawIntensity =
      typeof amb?.sunIntensity === 'number' && !Number.isNaN(amb.sunIntensity) && amb.sunIntensity > 0
        ? amb.sunIntensity
        : 1.45
    const sunIntensity = Math.max(0.85, Math.min(2.6, rawIntensity))

    const rawFogDensity =
      amb?.fogLevel === 'dense'
        ? 0.0155
        : amb?.fogLevel === 'clear'
        ? 0.0055
        : amb?.fogLevel === 'spectral'
        ? 0.012
        : amb?.fogDensity || 0.0095
    const fogDensity = Math.min(0.016, Math.max(0.004, rawFogDensity))

    this.scene.background = new THREE.Color(skyColor)
    this.scene.fog = new THREE.FogExp2(fogColor, fogDensity)

    // Gritty BG3 balance: slight ambient restraint + stronger chiaroscuro key & rim
    this.hemiLight.color.set(skyColor)
    this.hemiLight.groundColor.set(groundColor)
    this.hemiLight.intensity = mood.id === 'outdoor_day' ? 0.78 : 0.62

    this.sunLight.color.set(sunColor)
    this.sunLight.intensity = sunIntensity

    const shadowSpan = Math.max(18, Math.max(w, d) * 0.72)
    this.sunLight.position.set(w * 0.9, Math.max(20, Math.max(w, d) * 0.95), d * 0.78)
    this.sunLight.target.position.set(w / 2, 0, d / 2)
    this.sunLight.target.updateMatrixWorld()
    this.sunLight.shadow.camera.left = -shadowSpan
    this.sunLight.shadow.camera.right = shadowSpan
    this.sunLight.shadow.camera.top = shadowSpan
    this.sunLight.shadow.camera.bottom = -shadowSpan
    this.sunLight.shadow.camera.far = Math.max(85, Math.max(w, d) * 3.0)
    this.sunLight.shadow.camera.updateProjectionMatrix()

    // Rim light sits opposite azimuth from sun key to rim-light armor & silhouettes
    this.rimLight.color.set(mood.rimColor)
    this.rimLight.intensity = mood.rimIntensity
    this.rimLight.position.set(-w * 0.65, Math.max(10, Math.max(w, d) * 0.45), -d * 0.55)
    this.rimLight.target.position.set(w / 2, 0.5, d / 2)
    this.rimLight.target.updateMatrixWorld()

    this.applyEnvironmentForMood(mood)
    return mood
  }

  public updateSunFollowCamera(camTarget: THREE.Vector3, bp: SceneBlueprint | null): void {
    const w = bp && bp.width > 0 ? bp.width : 16
    const d = bp && bp.depth > 0 ? bp.depth : 20
    this.sunLight.position.set(camTarget.x + w * 0.55, Math.max(22, Math.max(w, d) * 0.95), camTarget.z + d * 0.6)
    this.sunLight.target.position.copy(camTarget)
    this.sunLight.target.updateMatrixWorld()

    this.rimLight.position.set(camTarget.x - w * 0.75, 11, camTarget.z - d * 0.65)
    this.rimLight.target.position.copy(camTarget)
    this.rimLight.target.updateMatrixWorld()
  }

  public clearPointLights(): void {
    for (const pl of this.pointLights) {
      if (pl.shadow?.map) {
        pl.shadow.map.dispose()
        pl.shadow.map = null
      }
      this.scene.remove(pl)
    }
    this.pointLights = []
  }

  public buildSceneLights(
    lights: SceneBlueprint['lights'] | undefined,
    getElevationAt: (x: number, z: number) => number
  ): void {
    this.clearPointLights()
    if (!lights || !Array.isArray(lights)) return

    const validLights = lights
      .filter((lt) => lt && typeof lt.x === 'number' && typeof lt.z === 'number')
      .map((lt) => {
        const intensity = typeof lt.intensity === 'number' && !Number.isNaN(lt.intensity) ? lt.intensity : 2.2
        return { lt, intensity }
      })
      .sort((a, b) => b.intensity - a.intensity)

    validLights.forEach(({ lt, intensity }, index) => {
      const color = lt.color || '#ff8a2a'
      const distance = lt.kind === 'magic' ? 11 : 13
      const pl = new THREE.PointLight(new THREE.Color(color), intensity, distance, 1.75)
      const elev = getElevationAt(lt.x, lt.z)
      pl.position.set(lt.x, (lt.y || 1.75) + elev, lt.z)

      pl.shadow.mapSize.width = 256
      pl.shadow.mapSize.height = 256
      pl.shadow.bias = -0.0025
      pl.shadow.normalBias = 0.03
      pl.shadow.camera.near = 0.25
      pl.shadow.camera.far = distance
      pl.castShadow = index < this.maxShadowPointLights

      pl.userData = {
        baseIntensity: intensity,
        origPos: pl.position.clone(),
        pulse: lt.pulse || lt.kind === 'magic',
        kind: lt.kind,
        priorityIndex: index,
      }
      this.scene.add(pl)
      this.pointLights.push(pl)
    })
  }

  private refreshPointLightShadows(): void {
    for (let i = 0; i < this.pointLights.length; i++) {
      const pl = this.pointLights[i]
      const shouldCast = i < this.maxShadowPointLights
      if (pl.castShadow && !shouldCast && pl.shadow.map) {
        pl.shadow.map.dispose()
        pl.shadow.map = null
      }
      pl.castShadow = shouldCast
    }
  }

  public update(elapsedSec: number): void {
    for (let i = 0; i < this.pointLights.length; i++) {
      const pl = this.pointLights[i]
      const base = Number(pl.userData?.baseIntensity) || 2.0
      const origPos = pl.userData?.origPos as THREE.Vector3 | undefined
      const isPulse = Boolean(pl.userData?.pulse)

      if (isPulse) {
        pl.intensity = base * (0.82 + Math.sin(elapsedSec * 2.2 + i * 1.5) * 0.34)
      } else {
        const flicker =
          Math.sin(elapsedSec * 7.3 + i * 2.1) * Math.cos(elapsedSec * 11.1 + i * 1.7) * 0.18 +
          Math.sin(elapsedSec * 23.7 + i) * 0.08
        pl.intensity = Math.max(0.25, base * (1.0 + flicker))
        // Keep light position anchored (no per-frame jitter) so point-light cube shadows stay stable.
        if (origPos && (pl.position.x !== origPos.x || pl.position.z !== origPos.z)) {
          pl.position.x = origPos.x
          pl.position.z = origPos.z
        }
      }
    }
  }

  private applyEnvironmentForMood(mood: MoodPalette): void {
    let rt = this.envCache.get(mood.id)
    if (!rt) {
      rt = this.buildMoodEnvironment(mood)
      this.envCache.set(mood.id, rt)
    }
    this.scene.environment = rt.texture
    // `environmentIntensity` supported in Three r163+
    ;(this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = mood.envIntensity
  }

  private buildMoodEnvironment(mood: MoodPalette): THREE.WebGLRenderTarget {
    const envScene = new THREE.Scene()
    envScene.background = new THREE.Color(mood.skyTint).multiplyScalar(0.32)

    const panelGeo = new THREE.PlaneGeometry(1, 1)

    const makeEmitter = (hex: string, intensity: number) =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(hex).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      })

    // Overhead cool sky strip for natural armor & helmet top speculars
    const skyPanel = new THREE.Mesh(panelGeo, makeEmitter(mood.skyTint, 1.35))
    skyPanel.position.set(0, 10, 0)
    skyPanel.rotation.x = Math.PI / 2
    skyPanel.scale.set(18, 18, 1)
    envScene.add(skyPanel)

    // Warm key bounce card on front-right (torchlight / hearth reflection)
    const warmPanel = new THREE.Mesh(panelGeo, makeEmitter(mood.bounceWarm, 1.9))
    warmPanel.position.set(9, 3.2, 8)
    warmPanel.lookAt(0, 0, 0)
    warmPanel.scale.set(10, 7, 1)
    envScene.add(warmPanel)

    // Cool opposite bounce card on back-left (moonlight / steel sheen)
    const coolPanel = new THREE.Mesh(panelGeo, makeEmitter(mood.bounceCool, 1.45))
    coolPanel.position.set(-9, 4.5, -8)
    coolPanel.lookAt(0, 0, 0)
    coolPanel.scale.set(12, 8, 1)
    envScene.add(coolPanel)

    // Subtle ground bounce plane so upward normals & underside armor aren't pitch zero
    const floorBounce = new THREE.Mesh(panelGeo, makeEmitter(mood.bounceWarm, 0.28))
    floorBounce.position.set(0, -6, 0)
    floorBounce.rotation.x = -Math.PI / 2
    floorBounce.scale.set(22, 22, 1)
    envScene.add(floorBounce)

    const rt = this.pmremGenerator.fromScene(envScene, 0.04)

    panelGeo.dispose()
    envScene.traverse((obj) => {
      const m = (obj as THREE.Mesh).material as THREE.Material | undefined
      m?.dispose()
    })

    return rt
  }

  public dispose(): void {
    this.clearPointLights()
    for (const rt of this.envCache.values()) {
      rt.dispose()
    }
    this.envCache.clear()
    this.pmremGenerator.dispose()
  }
}

