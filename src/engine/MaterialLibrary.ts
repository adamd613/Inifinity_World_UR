import * as THREE from 'three'
import type { Theme } from '../../shared/types'
import type { GraphicsConfig } from './GraphicsSettings'
import { markSharedAsset } from './disposeUtils'

export interface PbrFloorProfile {
  roughMin: number
  roughMax: number
  metalness: number
  normalStrength: number
  puddleAmount: number
  mossAmount: number
  grainAmplitude: number
  invertCrevices?: boolean
}

export interface PbrTextureSet {
  map: THREE.CanvasTexture
  normalMap: THREE.DataTexture
  roughnessMap: THREE.DataTexture
  aoMap: THREE.DataTexture
}

function getFloorProfile(theme: Theme, isShipDeck: boolean): PbrFloorProfile {
  if (isShipDeck) {
    return {
      roughMin: 0.4,
      roughMax: 0.86,
      metalness: 0.12,
      normalStrength: 2.5,
      puddleAmount: 0.16,
      mossAmount: 0.04,
      grainAmplitude: 0.14,
    }
  }
  switch (theme) {
    case 'temple':
    case 'sky':
    case 'celestial':
      return {
        roughMin: 0.18,
        roughMax: 0.56,
        metalness: 0.2,
        normalStrength: 1.6,
        puddleAmount: 0.0,
        mossAmount: 0.0,
        grainAmplitude: 0.06,
      }
    case 'ocean':
      return {
        roughMin: 0.12,
        roughMax: 0.36,
        metalness: 0.28,
        normalStrength: 1.4,
        puddleAmount: 0.5,
        mossAmount: 0.0,
        grainAmplitude: 0.05,
      }
    case 'glacier':
      return {
        roughMin: 0.12,
        roughMax: 0.54,
        metalness: 0.08,
        normalStrength: 2.0,
        puddleAmount: 0.25,
        mossAmount: 0.0,
        grainAmplitude: 0.1,
      }
    case 'cyberpunk':
      return {
        roughMin: 0.14,
        roughMax: 0.84,
        metalness: 0.38,
        normalStrength: 2.2,
        puddleAmount: 0.48,
        mossAmount: 0.0,
        grainAmplitude: 0.1,
      }
    case 'city':
      return {
        roughMin: 0.22,
        roughMax: 0.88,
        metalness: 0.1,
        normalStrength: 2.2,
        puddleAmount: 0.32,
        mossAmount: 0.04,
        grainAmplitude: 0.16,
      }
    case 'space':
    case 'astral':
      return {
        roughMin: 0.24,
        roughMax: 0.65,
        metalness: 0.45,
        normalStrength: 1.5,
        puddleAmount: 0.0,
        mossAmount: 0.0,
        grainAmplitude: 0.07,
      }
    case 'steampunk':
      return {
        roughMin: 0.24,
        roughMax: 0.86,
        metalness: 0.25,
        normalStrength: 2.6,
        puddleAmount: 0.18,
        mossAmount: 0.02,
        grainAmplitude: 0.14,
      }
    case 'tavern':
      return {
        roughMin: 0.42,
        roughMax: 0.85,
        metalness: 0.06,
        normalStrength: 2.4,
        puddleAmount: 0.12,
        mossAmount: 0.0,
        grainAmplitude: 0.14,
      }
    case 'sewer':
    case 'swamp':
      return {
        roughMin: 0.18,
        roughMax: 0.92,
        metalness: 0.08,
        normalStrength: 2.8,
        puddleAmount: 0.5,
        mossAmount: 0.35,
        grainAmplitude: 0.18,
      }
    case 'crypt':
    case 'ruins':
    case 'sanguine':
    case 'castle':
    case 'cavern':
      return {
        roughMin: 0.34,
        roughMax: 0.92,
        metalness: 0.08,
        normalStrength: 2.8,
        puddleAmount: theme === 'castle' ? 0.1 : 0.3,
        mossAmount: theme === 'ruins' ? 0.32 : theme === 'crypt' || theme === 'cavern' ? 0.12 : 0.0,
        grainAmplitude: 0.17,
      }
    case 'volcano':
    case 'abyssal':
      return {
        roughMin: 0.32,
        roughMax: 0.94,
        metalness: 0.12,
        normalStrength: 3.1,
        puddleAmount: 0.06,
        mossAmount: 0.0,
        grainAmplitude: 0.22,
      }
    case 'forest':
    case 'plains':
    case 'mountain':
      return {
        roughMin: 0.62,
        roughMax: 0.95,
        metalness: 0.03,
        normalStrength: 2.5,
        puddleAmount: theme === 'forest' ? 0.16 : 0.08,
        mossAmount: theme === 'forest' ? 0.32 : 0.12,
        grainAmplitude: 0.2,
      }
    case 'desert':
    case 'island':
    case 'dessert':
    default:
      return {
        roughMin: 0.56,
        roughMax: 0.94,
        metalness: 0.04,
        normalStrength: 2.2,
        puddleAmount: 0.0,
        mossAmount: 0.0,
        grainAmplitude: 0.18,
      }
  }
}

function fastPixelHash(x: number, y: number): number {
  let n = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

/**
 * Generates multi-channel PBR maps (map, normalMap, roughnessMap, aoMap) from any drawn albedo canvas
 * and injects BG3 world-space macro weathering (damp puddles, moss, soot) without breaking tile seams.
 */
export class MaterialLibrary {
  private floorSetCache = new Map<string, PbrTextureSet>()
  private overrideMatCache = new Map<string, THREE.MeshStandardMaterial>()
  private terrainMatCache = new Map<string, THREE.MeshStandardMaterial>()
  private protectedResources = new Set<unknown>()
  private maxAnisotropy: number
  private texSize: 1024 | 512 | 256

  constructor(renderer: THREE.WebGLRenderer, config: GraphicsConfig) {
    const capAniso = renderer.capabilities?.getMaxAnisotropy?.() ?? 4
    this.maxAnisotropy = Math.min(capAniso, config.anisotropy)
    this.texSize = config.pbrTextureSize
  }

  public getProtectedResources(): ReadonlySet<unknown> {
    return this.protectedResources
  }

  private applyMaterialAnisotropy(mat: THREE.MeshStandardMaterial, aniso: number): void {
    if (mat.map) mat.map.anisotropy = aniso
    if (mat.normalMap) mat.normalMap.anisotropy = aniso
    if (mat.roughnessMap) mat.roughnessMap.anisotropy = aniso
    if (mat.aoMap) mat.aoMap.anisotropy = aniso
  }

  public applyGraphicsConfig(renderer: THREE.WebGLRenderer, config: GraphicsConfig): void {
    const capAniso = renderer.capabilities?.getMaxAnisotropy?.() ?? 4
    const nextAniso = Math.min(capAniso, config.anisotropy)
    this.maxAnisotropy = nextAniso
    this.texSize = config.pbrTextureSize

    for (const set of this.floorSetCache.values()) {
      set.map.anisotropy = nextAniso
      set.normalMap.anisotropy = nextAniso
      set.roughnessMap.anisotropy = nextAniso
      set.aoMap.anisotropy = nextAniso
    }
    for (const mat of this.overrideMatCache.values()) {
      this.applyMaterialAnisotropy(mat, nextAniso)
    }
    for (const mat of this.terrainMatCache.values()) {
      this.applyMaterialAnisotropy(mat, nextAniso)
    }
  }

  public createFloorMaterial(
    theme: Theme,
    width: number,
    depth: number,
    floorColor?: string,
    sceneName?: string
  ): THREE.MeshStandardMaterial {
    const isShipDeck =
      theme !== 'ocean' &&
      theme !== 'space' &&
      Boolean(
        sceneName &&
          /\b(ship|galleon|deck|vessel|flagship|frigate|caravel|sloop|corsair|brigantine)\b/i.test(sceneName)
      )

    const cacheKey = `${theme}|${floorColor || ''}|${isShipDeck ? 'ship' : 'std'}|${this.texSize}`
    let texSet = this.floorSetCache.get(cacheKey)
    const profile = getFloorProfile(theme, isShipDeck)

    if (!texSet) {
      texSet = this.buildFloorTextureSet(theme, floorColor, isShipDeck, this.texSize, profile)
      this.floorSetCache.set(cacheKey, texSet)
    }

    const tileCells = theme === 'city' ? 8 : 2
    const repX = Math.max(1, Math.round(width / tileCells))
    const repY = Math.max(1, Math.round(depth / tileCells))
    for (const tex of [texSet.map, texSet.normalMap, texSet.roughnessMap, texSet.aoMap]) {
      tex.repeat.set(repX, repY)
      tex.anisotropy = this.maxAnisotropy
      tex.needsUpdate = true
    }

    const normalScaleVal = theme === 'temple' || theme === 'space' ? 0.55 : 0.85
    const mat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(normalScaleVal, normalScaleVal),
      roughnessMap: texSet.roughnessMap,
      roughness: 1.0, // roughnessMap encodes full calibrated [roughMin..roughMax] range
      metalness: profile.metalness,
      aoMap: texSet.aoMap,
      aoMapIntensity: 0.72,
    })

    this.attachWorldWeatheringShader(mat, profile)
    return mat
  }

  public getOverrideMaterial(kind: string): THREE.MeshStandardMaterial {
    const cleanKind = kind || 'stone'
    const size = Math.min(512, this.texSize)
    const key = `${cleanKind}|${size}`
    const cached = this.overrideMatCache.get(key)
    if (cached) return cached

    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')

    let profile: PbrFloorProfile = {
      roughMin: 0.42,
      roughMax: 0.88,
      metalness: 0.1,
      normalStrength: 2.3,
      puddleAmount: 0.15,
      mossAmount: 0.08,
      grainAmplitude: 0.14,
    }

    if (ctx) {
      ctx.save()
      const scale = size / 128
      ctx.scale(scale, scale)

      if (cleanKind === 'wood') {
        ctx.fillStyle = '#5c381f'
        ctx.fillRect(0, 0, 128, 128)
        for (let py = 0; py < 128; py += 32) {
          ctx.fillStyle = (py / 32) % 2 === 0 ? '#6e4527' : '#57351c'
          ctx.fillRect(0, py + 1, 128, 30)
          ctx.strokeStyle = 'rgba(25, 13, 6, 0.35)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(0, py + 10)
          ctx.bezierCurveTo(42, py + 6, 84, py + 15, 128, py + 10)
          ctx.stroke()
          ctx.strokeStyle = '#241309'
          ctx.lineWidth = 2
          ctx.strokeRect(0, py, 128, 32)
        }
        profile = { ...profile, roughMin: 0.45, roughMax: 0.84, metalness: 0.05 }
      } else if (cleanKind === 'carpet') {
        ctx.fillStyle = '#6f181c'
        ctx.fillRect(0, 0, 128, 128)
        ctx.strokeStyle = '#b45309'
        ctx.lineWidth = 5
        ctx.strokeRect(8, 8, 112, 112)
        ctx.strokeStyle = '#d97706'
        ctx.lineWidth = 1.5
        ctx.strokeRect(18, 18, 92, 92)
        profile = { ...profile, roughMin: 0.76, roughMax: 0.96, metalness: 0.02, puddleAmount: 0, normalStrength: 1.4 }
      } else if (cleanKind === 'cobble') {
        ctx.fillStyle = '#334155'
        ctx.fillRect(0, 0, 128, 128)
        const stones = [
          [6, 6, 54, 54, '#526070'],
          [66, 6, 56, 54, '#44464e'],
          [6, 66, 56, 56, '#4b4944'],
          [68, 66, 54, 56, '#566272'],
        ] as const
        for (const [sx, sy, sw, sh, col] of stones) {
          ctx.fillStyle = col
          ctx.fillRect(sx, sy, sw, sh)
          ctx.strokeStyle = '#18202c'
          ctx.lineWidth = 3
          ctx.strokeRect(sx, sy, sw, sh)
        }
        profile = { ...profile, roughMin: 0.32, roughMax: 0.9, puddleAmount: 0.25 }
      } else if (cleanKind === 'checker') {
        ctx.fillStyle = '#293444'
        ctx.fillRect(0, 0, 128, 128)
        ctx.fillStyle = '#475569'
        ctx.fillRect(0, 0, 64, 64)
        ctx.fillRect(64, 64, 64, 64)
        ctx.strokeStyle = '#141c28'
        ctx.lineWidth = 3
        ctx.strokeRect(2, 2, 124, 124)
        profile = { ...profile, roughMin: 0.24, roughMax: 0.68, metalness: 0.16, puddleAmount: 0.05 }
      } else if (cleanKind === 'marble') {
        ctx.fillStyle = '#d6d4ce'
        ctx.fillRect(0, 0, 128, 128)
        ctx.strokeStyle = '#a8a29e'
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.moveTo(12, 20)
        ctx.lineTo(110, 96)
        ctx.stroke()
        ctx.strokeStyle = '#b4812e'
        ctx.lineWidth = 3
        ctx.strokeRect(3, 3, 122, 122)
        profile = { ...profile, roughMin: 0.18, roughMax: 0.52, metalness: 0.2, puddleAmount: 0 }
      } else if (cleanKind === 'sandstone') {
        ctx.fillStyle = '#a66b24'
        ctx.fillRect(0, 0, 128, 128)
        ctx.fillStyle = '#c48935'
        ctx.fillRect(6, 6, 116, 116)
        ctx.strokeStyle = '#6e4212'
        ctx.lineWidth = 4
        ctx.strokeRect(4, 4, 120, 120)
        profile = { ...profile, roughMin: 0.58, roughMax: 0.92, metalness: 0.03, puddleAmount: 0 }
      } else if (cleanKind === 'metal') {
        ctx.fillStyle = '#192231'
        ctx.fillRect(0, 0, 128, 128)
        ctx.strokeStyle = '#0284c7'
        ctx.lineWidth = 2
        ctx.strokeRect(4, 4, 120, 120)
        ctx.fillStyle = '#2d3b4e'
        ctx.fillRect(12, 12, 104, 104)
        profile = { ...profile, roughMin: 0.22, roughMax: 0.54, metalness: 0.72, puddleAmount: 0.12 }
      } else {
        ctx.fillStyle = '#2b3644'
        ctx.fillRect(0, 0, 128, 128)
        ctx.fillStyle = '#394657'
        ctx.fillRect(6, 6, 116, 116)
        ctx.strokeStyle = '#0e141f'
        ctx.lineWidth = 4
        ctx.strokeRect(3, 3, 122, 122)
        profile = { ...profile, roughMin: 0.35, roughMax: 0.9, metalness: 0.12, puddleAmount: 0.2 }
      }
      ctx.restore()
    }

    const texSet = this.synthesizePbrFromCanvas(canvas, size, profile)
    const mat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: texSet.roughnessMap,
      roughness: 1.0,
      metalness: profile.metalness,
      aoMap: texSet.aoMap,
      aoMapIntensity: 0.65,
    })

    markSharedAsset(mat)
    this.protectedResources.add(mat)
    this.overrideMatCache.set(key, mat)
    return mat
  }

  /**
   * Generates cached multi-channel PBR rock/masonry cliff material supporting per-vertex crevices & moss tinting.
   */
  public getCliffMaterial(theme: Theme, baseHex: string): THREE.MeshStandardMaterial {
    const size = Math.min(512, this.texSize)
    const key = `cliff|${theme}|${baseHex}|${size}`
    const cached = this.terrainMatCache.get(key)
    if (cached) return cached

    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    const baseCol = new THREE.Color(baseHex)
    const darkCol = baseCol.clone().multiplyScalar(0.55)
    const lightCol = baseCol.clone().lerp(new THREE.Color(0xffffff), 0.14)

    if (ctx) {
      ctx.save()
      const s = size / 256
      ctx.scale(s, s)
      ctx.fillStyle = `#${baseCol.getHexString()}`
      ctx.fillRect(0, 0, 256, 256)

      // Stratified sedimentary bands & dressed stone courses
      const bandHeights = [28, 36, 24, 40, 32, 34, 28, 34]
      let y = 0
      bandHeights.forEach((bh, row) => {
        const ro = (row % 2) * 32
        ctx.fillStyle = row % 2 === 0 ? `#${lightCol.getHexString()}` : `#${baseCol.getHexString()}`
        ctx.fillRect(0, y, 256, bh - 2)
        ctx.fillStyle = `#${darkCol.getHexString()}`
        ctx.fillRect(0, y + bh - 3, 256, 3)

        for (let vx = -ro; vx < 256; vx += 64) {
          ctx.fillStyle = `rgba(10, 12, 18, 0.35)`
          ctx.fillRect(vx + 62, y, 2, bh)
          const crackY = y + bh * 0.45
          ctx.strokeStyle = 'rgba(12, 14, 20, 0.25)'
          ctx.lineWidth = 1.2
          ctx.beginPath()
          ctx.moveTo(vx + 6, crackY)
          ctx.lineTo(vx + 36, crackY + (row % 2 === 0 ? 5 : -4))
          ctx.stroke()
        }
        y += bh
      })
      ctx.restore()
    }

    const isMetallic = theme === 'cyberpunk' || theme === 'steampunk' || theme === 'space'
    const profile: PbrFloorProfile = {
      roughMin: isMetallic ? 0.28 : 0.48,
      roughMax: isMetallic ? 0.62 : 0.94,
      metalness: isMetallic ? 0.58 : 0.08,
      normalStrength: 2.8,
      puddleAmount: 0.08,
      mossAmount: theme === 'forest' || theme === 'swamp' || theme === 'ruins' ? 0.25 : 0.04,
      grainAmplitude: 0.16,
    }

    const texSet = this.synthesizePbrFromCanvas(canvas, size, profile)
    const mat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: texSet.roughnessMap,
      roughness: 1.0,
      metalness: profile.metalness,
      aoMap: texSet.aoMap,
      aoMapIntensity: 0.72,
      vertexColors: true,
    })

    markSharedAsset(mat)
    this.protectedResources.add(mat)
    this.terrainMatCache.set(key, mat)
    return mat
  }

  /**
   * Generates cached multi-channel PBR top deck / raised stone plateau material with world-tiled UVs.
   */
  public getPlateauTopMaterial(theme: Theme, baseHex: string): THREE.MeshStandardMaterial {
    const size = Math.min(512, this.texSize)
    const key = `plateau|${theme}|${baseHex}|${size}`
    const cached = this.terrainMatCache.get(key)
    if (cached) return cached

    const isShipDeck = theme === 'ocean' || theme === 'sky'
    const drawTheme: Theme = theme === 'ocean' ? 'tavern' : theme
    const deckHex =
      theme === 'ocean'
        ? '#6d4729'
        : theme === 'sky'
        ? '#9e5013'
        : theme === 'space'
        ? '#162033'
        : baseHex
    const profile = getFloorProfile(drawTheme, isShipDeck)
    const texSet = this.buildFloorTextureSet(
      drawTheme,
      deckHex,
      isShipDeck,
      size as 1024 | 512 | 256,
      profile
    )
    for (const tex of [texSet.map, texSet.normalMap, texSet.roughnessMap, texSet.aoMap]) {
      tex.repeat.set(1, 1)
      tex.anisotropy = this.maxAnisotropy
      tex.needsUpdate = true
    }

    const mat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(theme === 'space' ? 0.65 : 0.85, theme === 'space' ? 0.65 : 0.85),
      roughnessMap: texSet.roughnessMap,
      roughness: 1.0,
      metalness: theme === 'space' ? 0.62 : isShipDeck ? 0.14 : profile.metalness,
      aoMap: texSet.aoMap,
      aoMapIntensity: 0.72,
      vertexColors: true,
    })
    this.attachWorldWeatheringShader(mat, profile)

    markSharedAsset(mat)
    this.protectedResources.add(mat)
    this.terrainMatCache.set(key, mat)
    return mat
  }

  /**
   * Adds subtle world-space puddle dampness and grime patches so 2x2 repeated tiles never read like a grid wallpaper.
   */
  public attachWorldWeatheringShader(mat: THREE.MeshStandardMaterial, profile: PbrFloorProfile): void {
    mat.customProgramCacheKey = () =>
      `bg3-weather-${profile.puddleAmount.toFixed(2)}-${profile.mossAmount.toFixed(2)}`
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPuddleAmt = { value: profile.puddleAmount }
      shader.uniforms.uMossAmt = { value: profile.mossAmount }

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vIwWorldPos;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
#ifdef USE_INSTANCING
  vIwWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vIwWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`
        )

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vIwWorldPos;
uniform float uPuddleAmt;
uniform float uMossAmt;

float iwHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float iwNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(iwHash21(i), iwHash21(i + vec2(1.0, 0.0)), u.x),
    mix(iwHash21(i + vec2(0.0, 1.0)), iwHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float iwFbm(vec2 p) {
  return iwNoise2(p) * 0.62 + iwNoise2(p * 2.13 + vec2(5.2, 1.3)) * 0.38;
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
float iwMacro = iwFbm(vIwWorldPos.xz * 0.24);
float iwMicro = iwFbm(vIwWorldPos.xz * 1.15);
// Grime / wear patch breaks up repeating tile albedo
diffuseColor.rgb *= mix(0.84, 1.06, iwMacro * 0.7 + iwMicro * 0.3);
if (uMossAmt > 0.01) {
  float mossMask = smoothstep(0.56 - uMossAmt * 0.25, 0.78, iwMacro * 0.85 + iwMicro * 0.25);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.14, 0.07), mossMask * uMossAmt * 0.85);
  roughnessFactor = mix(roughnessFactor, 0.94, mossMask * uMossAmt * 0.6);
}
if (uPuddleAmt > 0.01) {
  float wetness = smoothstep(0.60 - uPuddleAmt * 0.28, 0.77, iwMacro);
  diffuseColor.rgb *= mix(1.0, 0.74, wetness * uPuddleAmt);
  roughnessFactor = mix(roughnessFactor, 0.12, wetness * uPuddleAmt);
}`
        )
    }
  }

  private buildFloorTextureSet(
    theme: Theme,
    floorColor: string | undefined,
    isShipDeck: boolean,
    size: 1024 | 512 | 256,
    profile: PbrFloorProfile
  ): PbrTextureSet {
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')

    if (ctx) {
      ctx.save()
      const s = size / 512
      ctx.scale(s, s)
      this.drawThemeAlbedo512(ctx, theme, floorColor, isShipDeck)
      ctx.restore()
    }

    return this.synthesizePbrFromCanvas(canvas, size, profile)
  }

  private synthesizePbrFromCanvas(
    canvas: HTMLCanvasElement,
    size: number,
    profile: PbrFloorProfile
  ): PbrTextureSet {
    const ctx = canvas.getContext('2d')
    const pixelCount = size * size
    const heightField = new Float32Array(pixelCount)
    const normalData = new Uint8Array(pixelCount * 4)
    const roughData = new Uint8Array(pixelCount * 4)
    const aoData = new Uint8Array(pixelCount * 4)

    if (ctx) {
      const img = ctx.getImageData(0, 0, size, size)
      const data = img.data

      // Step 1: Bake fine-scale procedural micro-grain into albedo + scalar heightfield
      for (let y = 0; y < size; y++) {
        const rowOff = y * size
        for (let x = 0; x < size; x++) {
          const i = rowOff + x
          const p = i * 4
          const r = data[p]
          const g = data[p + 1]
          const b = data[p + 2]
          const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255

          const hMicro = (fastPixelHash(x & 511, y & 511) - 0.5) * profile.grainAmplitude
          const hMid = (fastPixelHash((x >> 2) & 255, (y >> 2) & 255) - 0.5) * profile.grainAmplitude * 1.15
          const grainDelta = (hMicro + hMid) * 42

          data[p] = Math.max(0, Math.min(255, r + grainDelta))
          data[p + 1] = Math.max(0, Math.min(255, g + grainDelta))
          data[p + 2] = Math.max(0, Math.min(255, b + grainDelta))

          heightField[i] = Math.max(0, Math.min(1, luma + hMicro * 0.55 + hMid * 0.45))
        }
      }
      ctx.putImageData(img, 0, 0)

      // Step 2: Seamless wrapping Sobel 3x3 normals + crevice AO + roughness derivation
      const strength = profile.normalStrength
      const roughSpan = profile.roughMax - profile.roughMin
      const mask = size - 1
      const isPow2 = (size & mask) === 0

      const sampleH = (sx: number, sy: number) => {
        const wx = isPow2 ? sx & mask : ((sx % size) + size) % size
        const wy = isPow2 ? sy & mask : ((sy % size) + size) % size
        return heightField[wy * size + wx]
      }

      for (let y = 0; y < size; y++) {
        const rowOff = y * size
        for (let x = 0; x < size; x++) {
          const i = rowOff + x
          const p = i * 4
          const hC = heightField[i]

          const tl = sampleH(x - 1, y - 1)
          const t = sampleH(x, y - 1)
          const tr = sampleH(x + 1, y - 1)
          const l = sampleH(x - 1, y)
          const r = sampleH(x + 1, y)
          const bl = sampleH(x - 1, y + 1)
          const b = sampleH(x, y + 1)
          const br = sampleH(x + 1, y + 1)

          const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength
          const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength
          let nx = -dx
          let ny = -dy
          let nz = 1.0
          const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz)
          nx *= invLen
          ny *= invLen
          nz *= invLen

          normalData[p] = Math.round((nx * 0.5 + 0.5) * 255)
          normalData[p + 1] = Math.round((ny * 0.5 + 0.5) * 255)
          normalData[p + 2] = Math.round((nz * 0.5 + 0.5) * 255)
          normalData[p + 3] = 255

          const avgNeighbor = (tl + t + tr + l + r + bl + b + br) * 0.125
          const cavity = Math.max(0, avgNeighbor - hC)
          const aoVal = Math.max(0.32, Math.min(1.0, 0.52 + hC * 0.48 - cavity * 2.4))
          const aoByte = Math.round(aoVal * 255)
          aoData[p] = aoByte
          aoData[p + 1] = aoByte
          aoData[p + 2] = aoByte
          aoData[p + 3] = 255

          // Crevices & rough pores trend matte unless glossy puddles override in world shader;
          // smoother stone faces / polished highlights reflect sharper highlights
          const roughNorm = Math.max(
            0,
            Math.min(1, 0.85 - hC * 0.65 + cavity * 1.6 + (fastPixelHash(x, y) - 0.5) * 0.12)
          )
          const roughByte = Math.round((profile.roughMin + roughNorm * roughSpan) * 255)
          roughData[p] = roughByte
          roughData[p + 1] = roughByte
          roughData[p + 2] = roughByte
          roughData[p + 3] = 255
        }
      }
    }

    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.wrapS = THREE.RepeatWrapping
    map.wrapT = THREE.RepeatWrapping
    map.anisotropy = this.maxAnisotropy

    const makeDataTex = (buf: Uint8Array<ArrayBuffer>) => {
      const tex = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat)
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = THREE.RepeatWrapping
      tex.minFilter = THREE.LinearMipmapLinearFilter
      tex.magFilter = THREE.LinearFilter
      tex.generateMipmaps = true
      tex.anisotropy = this.maxAnisotropy
      tex.needsUpdate = true
      return tex
    }

    const normalMap = makeDataTex(normalData)
    const roughnessMap = makeDataTex(roughData)
    const aoMap = makeDataTex(aoData)
    aoMap.channel = 0

    for (const r of [map, normalMap, roughnessMap, aoMap]) {
      markSharedAsset(r)
      this.protectedResources.add(r)
    }

    return { map, normalMap, roughnessMap, aoMap }
  }

  /**
   * 512x512 virtual-coord canvas generator covering all 27 Infinity World biome themes.
   */
  private drawThemeAlbedo512(
    ctx: CanvasRenderingContext2D,
    theme: Theme,
    floorColor: string | undefined,
    isShipDeck: boolean
  ): void {
    const w = 512
    const h = 512

    if (isShipDeck) {
      ctx.fillStyle = floorColor || '#5c3d24'
      ctx.fillRect(0, 0, w, h)
      const plankCount = 12
      const plankH = h / plankCount
      for (let p = 0; p < plankCount; p++) {
        const py = p * plankH
        const pHash = Math.sin(p * 73) * 1000
        const pRand = pHash - Math.floor(pHash)
        const r = Math.floor(92 + pRand * 24)
        const g = Math.floor(62 + pRand * 16)
        const b = Math.floor(36 + pRand * 12)
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
        ctx.fillRect(0, py + 2, w, plankH - 4)
        ctx.strokeStyle = `rgba(${r - 25}, ${g - 20}, ${b - 15}, 0.5)`
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(0, py + plankH * 0.35)
        ctx.bezierCurveTo(w * 0.3, py + plankH * 0.25, w * 0.7, py + plankH * 0.45, w, py + plankH * 0.35)
        ctx.stroke()
        ctx.strokeStyle = '#160f09'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(0, py + plankH)
        ctx.lineTo(w, py + plankH)
        ctx.stroke()
        for (let nail = 32; nail < w; nail += 64) {
          ctx.fillStyle = '#b45309'
          ctx.beginPath()
          ctx.arc(nail, py + plankH / 2, 2.5, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.fillStyle = '#24150a'
      ctx.fillRect(w * 0.32, h * 0.32, w * 0.36, h * 0.36)
      ctx.strokeStyle = '#b46914'
      ctx.lineWidth = 3
      ctx.strokeRect(w * 0.32, h * 0.32, w * 0.36, h * 0.36)
      for (let g = w * 0.36; g < w * 0.65; g += 14) {
        ctx.beginPath()
        ctx.moveTo(g, h * 0.32)
        ctx.lineTo(g, h * 0.68)
        ctx.stroke()
      }
    } else if (theme === 'crypt' || theme === 'ruins') {
      ctx.fillStyle = floorColor || (theme === 'crypt' ? '#1f232b' : '#353732')
      ctx.fillRect(0, 0, w, h)
      const rows = 8
      const cols = 8
      const cellW = w / cols
      const cellH = h / rows
      for (let r = 0; r < rows; r++) {
        const rowOffset = (r % 2) * (cellW * 0.45)
        for (let c = -1; c <= cols; c++) {
          const x = c * cellW + rowOffset + 2
          const y = r * cellH + 2
          const stoneW = cellW - 4
          const stoneH = cellH - 4
          const hash = Math.sin((r * 13 + c * 37) * 91) * 10000
          const rand = hash - Math.floor(hash)
          const stoneVal = Math.floor(rand * 26 - 13)
          ctx.fillStyle =
            theme === 'crypt'
              ? `rgb(${36 + stoneVal}, ${40 + stoneVal}, ${48 + stoneVal})`
              : `rgb(${54 + stoneVal}, ${56 + stoneVal}, ${50 + stoneVal})`
          ctx.fillRect(x, y, stoneW, stoneH)
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.moveTo(x, y + stoneH)
          ctx.lineTo(x, y)
          ctx.lineTo(x + stoneW, y)
          ctx.stroke()
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.48)'
          ctx.beginPath()
          ctx.moveTo(x + stoneW, y)
          ctx.lineTo(x + stoneW, y + stoneH)
          ctx.lineTo(x, y + stoneH)
          ctx.stroke()
          if (rand > 0.58) {
            ctx.strokeStyle = 'rgba(12, 12, 18, 0.7)'
            ctx.lineWidth = 1.2
            ctx.beginPath()
            ctx.moveTo(x + stoneW * 0.2, y + stoneH * 0.1)
            ctx.lineTo(x + stoneW * 0.5, y + stoneH * 0.5)
            ctx.lineTo(x + stoneW * 0.8, y + stoneH * 0.85)
            ctx.stroke()
          }
        }
      }
      ctx.fillStyle = theme === 'ruins' ? 'rgba(42, 65, 28, 0.3)' : 'rgba(18, 28, 24, 0.24)'
      for (let i = 0; i < 40; i++) {
        const mx = (Math.sin(i * 47) * 0.5 + 0.5) * w
        const my = (Math.cos(i * 83) * 0.5 + 0.5) * h
        ctx.beginPath()
        ctx.arc(mx, my, 4 + (i % 6), 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'temple') {
      ctx.fillStyle = floorColor || '#ddd8cd'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = 'rgba(155, 145, 135, 0.42)'
      ctx.lineWidth = 2
      for (let v = 0; v < 6; v++) {
        ctx.beginPath()
        let vx = (v * 90) % w
        let vy = 0
        ctx.moveTo(vx, vy)
        for (let s = 0; s < 8; s++) {
          vx += Math.sin(v + s * 1.5) * 40
          vy += h / 8
          ctx.lineTo(vx, vy)
        }
        ctx.stroke()
      }
      const tiles = 4
      const ts = w / tiles
      for (let r = 0; r < tiles; r++) {
        for (let c = 0; c < tiles; c++) {
          const x = c * ts
          const y = r * ts
          ctx.strokeStyle = 'rgba(184, 138, 42, 0.82)'
          ctx.lineWidth = 2.5
          ctx.strokeRect(x + 6, y + 6, ts - 12, ts - 12)
          ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(205, 195, 185, 0.42)' : 'rgba(225, 215, 205, 0.32)'
          ctx.beginPath()
          ctx.moveTo(x + ts / 2, y + 12)
          ctx.lineTo(x + ts - 12, y + ts / 2)
          ctx.lineTo(x + ts / 2, y + ts - 12)
          ctx.lineTo(x + 12, y + ts / 2)
          ctx.closePath()
          ctx.fill()
          ctx.strokeStyle = 'rgba(170, 125, 40, 0.55)'
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      }
    } else if (theme === 'tavern') {
      ctx.fillStyle = floorColor || '#4d3019'
      ctx.fillRect(0, 0, w, h)
      const plankCount = 12
      const plankH = h / plankCount
      for (let p = 0; p < plankCount; p++) {
        const y = p * plankH
        const pHash = Math.sin(p * 79) * 1000
        const pRand = pHash - Math.floor(pHash)
        const r = Math.floor(78 + pRand * 20)
        const g = Math.floor(49 + pRand * 14)
        const b = Math.floor(27 + pRand * 10)
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
        ctx.fillRect(0, y + 1, w, plankH - 2)
        ctx.strokeStyle = 'rgba(30, 16, 8, 0.32)'
        ctx.lineWidth = 1
        for (let gl = 0; gl < 3; gl++) {
          const gy = y + 4 + gl * (plankH / 3.5)
          ctx.beginPath()
          ctx.moveTo(0, gy)
          ctx.bezierCurveTo(w * 0.3, gy + (pRand - 0.5) * 4, w * 0.7, gy - (pRand - 0.5) * 4, w, gy)
          ctx.stroke()
        }
        ctx.strokeStyle = 'rgba(18, 9, 4, 0.85)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
        const seamX = ((p * 173) % (w - 60)) + 30
        ctx.beginPath()
        ctx.moveTo(seamX, y)
        ctx.lineTo(seamX, y + plankH)
        ctx.stroke()
        ctx.fillStyle = '#1b110a'
        ctx.beginPath()
        ctx.arc(seamX - 6, y + plankH / 2, 2, 0, Math.PI * 2)
        ctx.arc(seamX + 6, y + plankH / 2, 2, 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'forest' || theme === 'swamp') {
      ctx.fillStyle = floorColor || (theme === 'forest' ? '#292117' : '#1e2217')
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = theme === 'forest' ? 'rgba(40, 68, 26, 0.58)' : 'rgba(34, 50, 22, 0.68)'
      for (let c = 0; c < 35; c++) {
        const cx = (Math.sin(c * 67) * 0.5 + 0.5) * w
        const cy = (Math.cos(c * 97) * 0.5 + 0.5) * h
        ctx.beginPath()
        ctx.arc(cx, cy, 14 + (c % 18), 0, Math.PI * 2)
        ctx.fill()
      }
      for (let l = 0; l < 40; l++) {
        const lx = (Math.sin(l * 131) * 0.5 + 0.5) * w
        const ly = (Math.cos(l * 157) * 0.5 + 0.5) * h
        ctx.fillStyle = l % 3 === 0 ? '#853814' : l % 3 === 1 ? '#99581d' : '#4a5a2b'
        ctx.beginPath()
        ctx.ellipse(lx, ly, 3, 6, (l * 45 * Math.PI) / 180, 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'cavern') {
      ctx.fillStyle = floorColor || '#191a22'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 50; i++) {
        const sx = (Math.sin(i * 41) * 0.5 + 0.5) * w
        const sy = (Math.cos(i * 71) * 0.5 + 0.5) * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(38, 40, 52, 0.45)' : 'rgba(10, 10, 14, 0.45)'
        ctx.beginPath()
        ctx.arc(sx, sy, 12 + (i % 16), 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.6)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(w * 0.1, h * 0.2)
      ctx.lineTo(w * 0.35, h * 0.45)
      ctx.lineTo(w * 0.6, h * 0.4)
      ctx.lineTo(w * 0.9, h * 0.75)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(w * 0.4, h * 0.8)
      ctx.lineTo(w * 0.55, h * 0.6)
      ctx.lineTo(w * 0.8, h * 0.55)
      ctx.stroke()
    } else if (theme === 'volcano') {
      ctx.fillStyle = floorColor || '#140c0a'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 40; i++) {
        const sx = (Math.sin(i * 31) * 0.5 + 0.5) * w
        const sy = (Math.cos(i * 67) * 0.5 + 0.5) * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(35, 18, 14, 0.6)' : 'rgba(10, 5, 4, 0.7)'
        ctx.beginPath()
        ctx.arc(sx, sy, 14 + (i % 18), 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.strokeStyle = 'rgba(255, 69, 0, 0.8)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(0, h * 0.3)
      ctx.lineTo(w * 0.4, h * 0.45)
      ctx.lineTo(w * 0.7, h * 0.35)
      ctx.lineTo(w, h * 0.6)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255, 180, 0, 0.9)'
      ctx.lineWidth = 1.5
      ctx.stroke()
    } else if (theme === 'glacier') {
      ctx.fillStyle = floorColor || '#83bfd9'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 30; i++) {
        const sx = (Math.sin(i * 43) * 0.5 + 0.5) * w
        const sy = (Math.cos(i * 89) * 0.5 + 0.5) * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(224, 242, 254, 0.52)' : 'rgba(115, 175, 205, 0.42)'
        ctx.beginPath()
        ctx.arc(sx, sy, 16 + (i % 20), 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(w * 0.1, 0)
      ctx.lineTo(w * 0.45, h * 0.55)
      ctx.lineTo(w * 0.85, h)
      ctx.stroke()
    } else if (theme === 'sky') {
      ctx.fillStyle = floorColor || '#d7ebf8'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 25; i++) {
        const cx = (Math.sin(i * 37) * 0.5 + 0.5) * w
        const cy = (Math.cos(i * 59) * 0.5 + 0.5) * h
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 32 + (i % 20))
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)')
        grad.addColorStop(1, 'rgba(224, 242, 254, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, 32 + (i % 20), 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.strokeStyle = 'rgba(218, 164, 14, 0.78)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, w * 0.35, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, w * 0.18, 0, Math.PI * 2)
      ctx.stroke()
      for (let r = 0; r < 8; r++) {
        const ang = (r * Math.PI) / 4
        ctx.beginPath()
        ctx.moveTo(w / 2 + Math.cos(ang) * (w * 0.12), h / 2 + Math.sin(ang) * (w * 0.12))
        ctx.lineTo(w / 2 + Math.cos(ang) * (w * 0.42), h / 2 + Math.sin(ang) * (w * 0.42))
        ctx.stroke()
      }
    } else if (theme === 'abyssal') {
      ctx.fillStyle = floorColor || '#0c0505'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 45; i++) {
        const sx = (Math.sin(i * 47) * 0.5 + 0.5) * w
        const sy = (Math.cos(i * 73) * 0.5 + 0.5) * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(30, 8, 8, 0.7)' : 'rgba(15, 4, 4, 0.8)'
        ctx.beginPath()
        ctx.arc(sx, sy, 14 + (i % 20), 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)'
      ctx.lineWidth = 3.5
      ctx.beginPath()
      ctx.moveTo(w * 0.05, 0)
      ctx.lineTo(w * 0.35, h * 0.4)
      ctx.lineTo(w * 0.65, h * 0.35)
      ctx.lineTo(w * 0.95, h)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.9)'
      ctx.lineWidth = 1.5
      ctx.stroke()
    } else if (theme === 'space') {
      ctx.fillStyle = '#030612'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 45; i++) {
        const nx = (Math.sin(i * 47) * 0.5 + 0.5) * w
        const ny = (Math.cos(i * 73) * 0.5 + 0.5) * h
        const rad = 24 + (i % 36)
        const grad = ctx.createRadialGradient(nx, ny, 2, nx, ny, rad)
        const col =
          i % 3 === 0
            ? 'rgba(6, 182, 212, 0.22)'
            : i % 3 === 1
            ? 'rgba(99, 102, 241, 0.20)'
            : 'rgba(168, 85, 247, 0.16)'
        grad.addColorStop(0, col)
        grad.addColorStop(1, 'rgba(3, 6, 18, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(nx, ny, rad, 0, Math.PI * 2)
        ctx.fill()
      }
      for (let s = 0; s < 110; s++) {
        const stx = (Math.sin(s * 127) * 0.5 + 0.5) * w
        const sty = (Math.cos(s * 163) * 0.5 + 0.5) * h
        ctx.fillStyle = s % 5 === 0 ? '#38bdf8' : s % 7 === 0 ? '#c084fc' : '#ffffff'
        ctx.beginPath()
        ctx.arc(stx, sty, s % 6 === 0 ? 2.0 : 1.1, 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'astral') {
      ctx.fillStyle = floorColor || '#0f0a1c'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 50; i++) {
        const sx = (Math.sin(i * 53) * 0.5 + 0.5) * w
        const sy = (Math.cos(i * 79) * 0.5 + 0.5) * h
        ctx.fillStyle =
          i % 3 === 0 ? 'rgba(168, 85, 247, 0.35)' : i % 3 === 1 ? 'rgba(56, 189, 248, 0.25)' : 'rgba(236, 72, 153, 0.2)'
        ctx.beginPath()
        ctx.arc(sx, sy, 18 + (i % 24), 0, Math.PI * 2)
        ctx.fill()
      }
      for (let s = 0; s < 70; s++) {
        const stx = (Math.sin(s * 113) * 0.5 + 0.5) * w
        const sty = (Math.cos(s * 137) * 0.5 + 0.5) * h
        ctx.fillStyle = s % 2 === 0 ? '#ffffff' : '#fde047'
        ctx.beginPath()
        ctx.arc(stx, sty, s % 4 === 0 ? 1.8 : 1, 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'celestial') {
      ctx.fillStyle = floorColor || '#f9f4df'
      ctx.fillRect(0, 0, w, h)
      const tiles = 4
      const ts = w / tiles
      for (let r = 0; r < tiles; r++) {
        for (let c = 0; c < tiles; c++) {
          const x = c * ts
          const y = r * ts
          ctx.strokeStyle = 'rgba(217, 159, 8, 0.85)'
          ctx.lineWidth = 2.5
          ctx.strokeRect(x + 5, y + 5, ts - 10, ts - 10)
          ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(244, 224, 128, 0.35)' : 'rgba(243, 208, 61, 0.22)'
          ctx.beginPath()
          ctx.moveTo(x + ts / 2, y + 10)
          ctx.lineTo(x + ts - 10, y + ts / 2)
          ctx.lineTo(x + ts / 2, y + ts - 10)
          ctx.lineTo(x + 10, y + ts / 2)
          ctx.closePath()
          ctx.fill()
          ctx.strokeStyle = 'rgba(225, 148, 11, 0.65)'
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      }
      const grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.35)
      grad.addColorStop(0, 'rgba(251, 191, 36, 0.45)')
      grad.addColorStop(1, 'rgba(254, 243, 199, 0)')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, w * 0.35, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.65)'
      ctx.lineWidth = 2
      for (let i = 0; i < 12; i++) {
        const ang = (i * Math.PI) / 6
        ctx.beginPath()
        ctx.moveTo(w / 2 + Math.cos(ang) * (w * 0.08), h / 2 + Math.sin(ang) * (w * 0.08))
        ctx.lineTo(w / 2 + Math.cos(ang) * (w * 0.38), h / 2 + Math.sin(ang) * (w * 0.38))
        ctx.stroke()
      }
    } else if (theme === 'ocean') {
      ctx.fillStyle = floorColor || '#072552'
      ctx.fillRect(0, 0, w, h)
      for (let wave = 0; wave < 16; wave++) {
        const wy = (wave * 34) % h
        ctx.strokeStyle = wave % 2 === 0 ? 'rgba(30, 64, 175, 0.45)' : 'rgba(14, 165, 233, 0.35)'
        ctx.lineWidth = 3 + (wave % 3)
        ctx.beginPath()
        ctx.moveTo(0, wy)
        for (let seg = 0; seg <= 8; seg++) {
          const sx = (seg * w) / 8
          const waveHeight = Math.sin(seg * 1.2 + wave * 0.8) * 14
          ctx.lineTo(sx, wy + waveHeight)
        }
        ctx.stroke()
      }
      ctx.fillStyle = 'rgba(186, 230, 253, 0.35)'
      for (let s = 0; s < 45; s++) {
        const fx = (Math.sin(s * 67) * 0.5 + 0.5) * w
        const fy = (Math.cos(s * 89) * 0.5 + 0.5) * h
        ctx.beginPath()
        ctx.arc(fx, fy, 2 + (s % 5), 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'island') {
      ctx.fillStyle = floorColor || '#d4be88'
      ctx.fillRect(0, 0, w, h)
      for (let r = 0; r < 20; r++) {
        const ry = (r * 28) % h
        ctx.strokeStyle = 'rgba(162, 108, 14, 0.25)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(0, ry)
        ctx.bezierCurveTo(w * 0.25, ry - 6, w * 0.75, ry + 6, w, ry)
        ctx.stroke()
      }
      const tideGrad = ctx.createLinearGradient(0, 0, w, h)
      tideGrad.addColorStop(0, 'rgba(6, 182, 212, 0.24)')
      tideGrad.addColorStop(0.35, 'rgba(14, 165, 233, 0.14)')
      tideGrad.addColorStop(0.65, 'rgba(212, 190, 136, 0)')
      ctx.fillStyle = tideGrad
      ctx.fillRect(0, 0, w, h)
      for (let sh = 0; sh < 50; sh++) {
        const sx = (Math.sin(sh * 43) * 0.5 + 0.5) * w
        const sy = (Math.cos(sh * 71) * 0.5 + 0.5) * h
        ctx.fillStyle = sh % 3 === 0 ? 'rgba(255, 255, 255, 0.6)' : sh % 3 === 1 ? 'rgba(244, 63, 94, 0.45)' : 'rgba(245, 158, 11, 0.45)'
        ctx.beginPath()
        ctx.arc(sx, sy, 1.5 + (sh % 3), 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'city') {
      ctx.fillStyle = floorColor || '#202530'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 90; i++) {
        const ax = (Math.sin(i * 53) * 0.5 + 0.5) * w
        const ay = (Math.cos(i * 97) * 0.5 + 0.5) * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(51, 65, 85, 0.35)' : 'rgba(15, 23, 42, 0.42)'
        ctx.fillRect(ax, ay, 4 + (i % 5), 4 + (i % 5))
      }
      const sidewalkW = 76
      ctx.fillStyle = '#5c6a7d'
      ctx.fillRect(0, 0, sidewalkW, h)
      ctx.fillRect(w - sidewalkW, 0, sidewalkW, h)
      ctx.strokeStyle = '#334155'
      ctx.lineWidth = 2
      for (let sy = 0; sy < h; sy += 64) {
        ctx.strokeRect(2, sy + 2, sidewalkW - 4, 60)
        ctx.strokeRect(w - sidewalkW + 2, sy + 2, sidewalkW - 4, 60)
      }
      ctx.fillStyle = '#d4a017'
      ctx.fillRect(sidewalkW - 6, 0, 6, h)
      ctx.fillRect(w - sidewalkW, 0, 6, h)
      ctx.strokeStyle = '#eab308'
      ctx.lineWidth = 4
      ctx.setLineDash([28, 18])
      ctx.beginPath()
      ctx.moveTo(w * 0.5 - 5, 0)
      ctx.lineTo(w * 0.5 - 5, h)
      ctx.moveTo(w * 0.5 + 5, 0)
      ctx.lineTo(w * 0.5 + 5, h)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = 'rgba(235, 238, 244, 0.78)'
      for (let cx = sidewalkW + 18; cx < w - sidewalkW - 24; cx += 34) {
        ctx.fillRect(cx, 18, 18, 56)
      }
      ctx.fillStyle = '#334155'
      ctx.beginPath()
      ctx.arc(w * 0.5, h * 0.62, 24, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#94a3b8'
      ctx.lineWidth = 2
      ctx.stroke()
    } else if (theme === 'cyberpunk') {
      ctx.fillStyle = floorColor || '#0c1021'
      ctx.fillRect(0, 0, w, h)
      const gridCount = 8
      const cellS = w / gridCount
      for (let r = 0; r < gridCount; r++) {
        for (let c = 0; c < gridCount; c++) {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)'
          ctx.lineWidth = 1.5
          ctx.strokeRect(c * cellS + 2, r * cellS + 2, cellS - 4, cellS - 4)
        }
      }
      ctx.strokeStyle = '#06b6d4'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(w * 0.28, 0)
      ctx.lineTo(w * 0.28, h)
      ctx.moveTo(w * 0.72, 0)
      ctx.lineTo(w * 0.72, h)
      ctx.stroke()
      ctx.strokeStyle = '#ec4899'
      ctx.lineWidth = 3
      ctx.setLineDash([24, 16])
      ctx.beginPath()
      ctx.moveTo(w * 0.5, 0)
      ctx.lineTo(w * 0.5, h)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = 'rgba(6, 182, 212, 0.45)'
      for (let hx = w * 0.32; hx < w * 0.68; hx += 28) {
        ctx.fillRect(hx, h * 0.12, 16, 42)
      }
      ctx.strokeStyle = 'rgba(236, 72, 153, 0.75)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(w * 0.5, h * 0.5, 36, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.85)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(w * 0.5, h * 0.5, 22, 0, Math.PI * 2)
      ctx.stroke()
    } else if (theme === 'steampunk') {
      ctx.fillStyle = floorColor || '#382c21'
      ctx.fillRect(0, 0, w, h)
      const cobRows = 12
      const cobCols = 12
      const cw = w / cobCols
      const ch = h / cobRows
      for (let r = 0; r < cobRows; r++) {
        const rowOffset = (r % 2) * (cw * 0.5)
        for (let c = -1; c <= cobCols; c++) {
          const v = Math.sin((r * 19 + c * 37) * 53) * 14
          ctx.fillStyle = `rgb(${58 + v}, ${46 + v}, ${36 + v})`
          ctx.fillRect(c * cw + rowOffset + 2, r * ch + 2, cw - 4, ch - 4)
        }
      }
      const plateW = 80
      ctx.fillStyle = '#251d16'
      ctx.fillRect(0, 0, plateW, h)
      ctx.fillRect(w - plateW, 0, plateW, h)
      ctx.strokeStyle = '#b45309'
      ctx.lineWidth = 2.5
      for (let py = 0; py < h; py += 64) {
        ctx.strokeRect(4, py + 4, plateW - 8, 56)
        ctx.strokeRect(w - plateW + 4, py + 4, plateW - 8, 56)
        ctx.fillStyle = '#f59e0b'
        for (const rx of [10, plateW - 14, w - plateW + 10, w - 14]) {
          ctx.beginPath()
          ctx.arc(rx, py + 10, 2.5, 0, Math.PI * 2)
          ctx.arc(rx, py + 54, 2.5, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.strokeStyle = '#78350f'
      ctx.lineWidth = 5
      for (let ty = 16; ty < h; ty += 32) {
        ctx.beginPath()
        ctx.moveTo(w * 0.36, ty)
        ctx.lineTo(w * 0.64, ty)
        ctx.stroke()
      }
      ctx.strokeStyle = '#d97706'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(w * 0.4, 0)
      ctx.lineTo(w * 0.4, h)
      ctx.moveTo(w * 0.6, 0)
      ctx.lineTo(w * 0.6, h)
      ctx.stroke()
      const gx = w * 0.5
      const gy = h * 0.5
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.78)'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.arc(gx, gy, 34, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(gx, gy, 18, 0, Math.PI * 2)
      ctx.stroke()
      for (let t = 0; t < 8; t++) {
        const ang = (t * Math.PI) / 4
        ctx.beginPath()
        ctx.moveTo(gx + Math.cos(ang) * 18, gy + Math.sin(ang) * 18)
        ctx.lineTo(gx + Math.cos(ang) * 38, gy + Math.sin(ang) * 38)
        ctx.stroke()
      }
    } else if (theme === 'sanguine') {
      ctx.fillStyle = floorColor || '#190810'
      ctx.fillRect(0, 0, w, h)
      const rows = 8
      const cols = 8
      const cw = w / cols
      const ch = h / rows
      for (let r = 0; r < rows; r++) {
        const ro = (r % 2) * (cw * 0.5)
        for (let c = -1; c <= cols; c++) {
          const px = c * cw + ro + 2
          const py = r * ch + 2
          const v = Math.sin((r * 17 + c * 29) * 41) * 10
          ctx.fillStyle = `rgb(${24 + v}, ${8 + v * 0.4}, ${14 + v * 0.6})`
          ctx.fillRect(px, py, cw - 4, ch - 4)
          ctx.strokeStyle = 'rgba(225, 29, 72, 0.16)'
          ctx.lineWidth = 1
          ctx.strokeRect(px, py, cw - 4, ch - 4)
        }
      }
      const rw = w * 0.38
      const rx = (w - rw) / 2
      ctx.fillStyle = '#75102f'
      ctx.fillRect(rx, 0, rw, h)
      ctx.fillStyle = '#8b1033'
      ctx.fillRect(rx + 6, 0, rw - 12, h)
      ctx.strokeStyle = '#d97706'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(rx + 4, 0)
      ctx.lineTo(rx + 4, h)
      ctx.moveTo(rx + rw - 4, 0)
      ctx.lineTo(rx + rw - 4, h)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(w * 0.5, h * 0.5, 28, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = 'rgba(225, 29, 72, 0.5)'
      ctx.beginPath()
      ctx.arc(w * 0.5, h * 0.5, 14, 0, Math.PI * 2)
      ctx.fill()
    } else if (theme === 'castle') {
      ctx.fillStyle = floorColor || '#333640'
      ctx.fillRect(0, 0, w, h)
      const rows = 8
      const cols = 8
      const cw = w / cols
      const ch = h / rows
      for (let r = 0; r < rows; r++) {
        const ro = (r % 2) * (cw * 0.5)
        for (let c = -1; c <= cols; c++) {
          const px = c * cw + ro + 2
          const py = r * ch + 2
          const v = Math.sin((r * 31 + c * 43) * 67) * 12
          ctx.fillStyle = `rgb(${52 + v}, ${55 + v}, ${64 + v})`
          ctx.fillRect(px, py, cw - 4, ch - 4)
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.36)'
          ctx.lineWidth = 1.5
          ctx.strokeRect(px, py, cw - 4, ch - 4)
        }
      }
      const rw = w * 0.34
      const rx = (w - rw) / 2
      ctx.fillStyle = '#441a87'
      ctx.fillRect(rx, 0, rw, h)
      ctx.fillStyle = '#531ea3'
      ctx.fillRect(rx + 6, 0, rw - 12, h)
      ctx.strokeStyle = '#d97706'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(rx + 4, 0)
      ctx.lineTo(rx + 4, h)
      ctx.moveTo(rx + rw - 4, 0)
      ctx.lineTo(rx + rw - 4, h)
      ctx.stroke()
      for (let dy = 64; dy < h; dy += 128) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.78)'
        ctx.beginPath()
        ctx.moveTo(w * 0.5, dy - 16)
        ctx.lineTo(w * 0.5 + 14, dy)
        ctx.lineTo(w * 0.5, dy + 16)
        ctx.lineTo(w * 0.5 - 14, dy)
        ctx.closePath()
        ctx.fill()
      }
    } else if (theme === 'sewer') {
      ctx.fillStyle = floorColor || '#192016'
      ctx.fillRect(0, 0, w, h)
      const rows = 12
      const cols = 12
      const cw = w / cols
      const ch = h / rows
      for (let r = 0; r < rows; r++) {
        const ro = (r % 2) * (cw * 0.5)
        for (let c = -1; c <= cols; c++) {
          const v = Math.sin((r * 19 + c * 23) * 37) * 8
          ctx.fillStyle = `rgb(${26 + v}, ${32 + v * 1.2}, ${22 + v})`
          ctx.fillRect(c * cw + ro + 1, r * ch + 1, cw - 2, ch - 2)
        }
      }
      const canalW = w * 0.36
      const canalX = (w - canalW) / 2
      ctx.fillStyle = '#144d2a'
      ctx.fillRect(canalX, 0, canalW, h)
      ctx.fillStyle = '#155e30'
      ctx.fillRect(canalX + 6, 0, canalW - 12, h)
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.45)'
      ctx.lineWidth = 2
      for (let y = 16; y < h; y += 40) {
        ctx.beginPath()
        ctx.moveTo(canalX + 12, y)
        ctx.bezierCurveTo(canalX + canalW * 0.3, y - 6, canalX + canalW * 0.7, y + 6, canalX + canalW - 12, y)
        ctx.stroke()
      }
      ctx.fillStyle = '#1c242e'
      ctx.fillRect(canalX, 0, 4, h)
      ctx.fillRect(canalX + canalW - 4, 0, 4, h)
    } else if (theme === 'mountain') {
      ctx.fillStyle = floorColor || '#414f62'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#293545'
      ctx.lineWidth = 2.5
      for (let i = 0; i < 8; i++) {
        ctx.beginPath()
        let sx = (i * 71) % w
        let sy = 0
        ctx.moveTo(sx, sy)
        for (let s = 0; s < 6; s++) {
          sx += Math.sin(i * 13 + s * 2) * 45
          sy += h / 6
          ctx.lineTo(sx, sy)
        }
        ctx.stroke()
      }
      ctx.fillStyle = 'rgba(232, 240, 248, 0.85)'
      for (let s = 0; s < 12; s++) {
        ctx.beginPath()
        ctx.ellipse((s * 97) % w, (s * 131) % h, 38 + (s % 4) * 8, 22 + (s % 3) * 6, (s * Math.PI) / 6, 0, Math.PI * 2)
        ctx.fill()
      }
      for (let i = 0; i < 45; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#1e293b' : '#64748b'
        ctx.beginPath()
        ctx.arc((Math.sin(i * 47) * 0.5 + 0.5) * w, (Math.cos(i * 89) * 0.5 + 0.5) * h, 2 + (i % 3), 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'plains') {
      ctx.fillStyle = floorColor || '#746830'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 80; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#8c7e3b' : '#635824'
        ctx.fillRect((Math.sin(i * 59) * 0.5 + 0.5) * w, (Math.cos(i * 79) * 0.5 + 0.5) * h, 14, 28)
      }
      ctx.strokeStyle = '#523f1a'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(w * 0.32, 0)
      ctx.bezierCurveTo(w * 0.34, h * 0.35, w * 0.3, h * 0.7, w * 0.33, h)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(w * 0.68, 0)
      ctx.bezierCurveTo(w * 0.7, h * 0.35, w * 0.66, h * 0.7, w * 0.69, h)
      ctx.stroke()
      for (let i = 0; i < 50; i++) {
        ctx.fillStyle = i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? '#ffffff' : '#c084fc'
        ctx.beginPath()
        ctx.arc((Math.sin(i * 83) * 0.5 + 0.5) * w, (Math.cos(i * 97) * 0.5 + 0.5) * h, 2, 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (theme === 'dessert') {
      ctx.fillStyle = floorColor || '#e268a5'
      ctx.fillRect(0, 0, w, h)
      const gridSize = 48
      ctx.strokeStyle = '#fbcfe8'
      ctx.lineWidth = 3
      for (let x = 0; x <= w; x += gridSize) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, h)
        ctx.stroke()
      }
      for (let y = 0; y <= h; y += gridSize) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
      ctx.lineWidth = 5
      for (let i = 0; i < 4; i++) {
        const fy = 64 + i * 110
        ctx.beginPath()
        ctx.moveTo(0, fy)
        ctx.bezierCurveTo(w * 0.25, fy - 24, w * 0.75, fy + 24, w, fy)
        ctx.stroke()
      }
      const sprinkleColors = ['#ef4444', '#3b82f6', '#10b981', '#eab308', '#a855f7', '#ffffff']
      for (let i = 0; i < 75; i++) {
        ctx.fillStyle = sprinkleColors[i % sprinkleColors.length]
        ctx.save()
        ctx.translate((Math.sin(i * 61) * 0.5 + 0.5) * w, (Math.cos(i * 73) * 0.5 + 0.5) * h)
        ctx.rotate((i * Math.PI) / 6)
        ctx.fillRect(-4, -1.5, 8, 3)
        ctx.restore()
      }
    } else if (theme === 'desert') {
      ctx.fillStyle = floorColor || '#be8e48'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#a0722d'
      ctx.lineWidth = 2.5
      for (let y = 20; y < h; y += 32) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.bezierCurveTo(w * 0.3, y - 8, w * 0.7, y + 8, w, y)
        ctx.stroke()
      }
      ctx.fillStyle = '#9e7032'
      for (let i = 0; i < 6; i++) {
        const px = ((i * 109) % (w - 70)) + 20
        const py = ((i * 137) % (h - 70)) + 20
        ctx.fillRect(px, py, 42, 32)
        ctx.strokeStyle = '#754e1c'
        ctx.lineWidth = 2
        ctx.strokeRect(px, py, 42, 32)
      }
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#7c340b' : '#fde68a'
        ctx.beginPath()
        ctx.arc((Math.sin(i * 37) * 0.5 + 0.5) * w, (Math.cos(i * 53) * 0.5 + 0.5) * h, 1.5, 0, Math.PI * 2)
        ctx.fill()
      }
    } else {
      ctx.fillStyle = floorColor || '#3c3e42'
      ctx.fillRect(0, 0, w, h)
      const cobRows = 10
      const cobCols = 10
      const cw = w / cobCols
      const ch = h / cobRows
      for (let r = 0; r < cobRows; r++) {
        const rowOffset = (r % 2) * (cw * 0.5)
        for (let c = -1; c <= cobCols; c++) {
          const stoneVal = Math.sin((r * 23 + c * 31) * 73) * 16
          ctx.fillStyle = `rgb(${64 + stoneVal}, ${66 + stoneVal}, ${69 + stoneVal})`
          ctx.fillRect(c * cw + rowOffset + 2, r * ch + 2, cw - 4, ch - 4)
        }
      }
    }
  }

  public dispose(): void {
    for (const set of this.floorSetCache.values()) {
      set.map.dispose()
      set.normalMap.dispose()
      set.roughnessMap.dispose()
      set.aoMap.dispose()
    }
    this.floorSetCache.clear()

    for (const cache of [this.overrideMatCache, this.terrainMatCache]) {
      for (const mat of cache.values()) {
        mat.map?.dispose()
        mat.normalMap?.dispose()
        mat.roughnessMap?.dispose()
        mat.aoMap?.dispose()
        mat.dispose()
      }
      cache.clear()
    }
    this.protectedResources.clear()
  }
}

export type UnitDetailKind = 'skin' | 'cloth' | 'leather' | 'metal' | 'filigree' | 'fur' | 'scales'

const unitDetailCache = new Map<UnitDetailKind, { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture }>()

/**
 * Generates cached, headless-safe procedural 256x256 micro-detail bump and roughness maps
 * so 3D character forged steel, embossed filigree trim, layered fur, stitched leather,
 * linen twill, skin pores, and scales read sharply up close in Hero Studio, Portraits, and Tabletop Zoom.
 */
export function getUnitDetailMaps(
  kind: UnitDetailKind
): { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } | null {
  if (typeof document === 'undefined') return null
  const existing = unitDetailCache.get(kind)
  if (existing) return existing

  const size = 256
  const bumpCanvas = document.createElement('canvas')
  bumpCanvas.width = size
  bumpCanvas.height = size
  const bCtx = bumpCanvas.getContext('2d')

  const roughCanvas = document.createElement('canvas')
  roughCanvas.width = size
  roughCanvas.height = size
  const rCtx = roughCanvas.getContext('2d')

  if (!bCtx || !rCtx) return null

  bCtx.fillStyle = '#808080'
  bCtx.fillRect(0, 0, size, size)
  rCtx.fillStyle = '#a0a0a0'
  rCtx.fillRect(0, 0, size, size)

  if (kind === 'cloth') {
    for (let y = 0; y < size; y += 4) {
      bCtx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.22)'
      bCtx.fillRect(0, y, size, 2)
      rCtx.fillStyle = y % 8 === 0 ? '#dcdcdc' : '#9c9c9c'
      rCtx.fillRect(0, y, size, 2)
    }
    for (let x = 0; x < size; x += 4) {
      bCtx.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)'
      bCtx.fillRect(x, 0, 2, size)
    }
  } else if (kind === 'metal') {
    // Hammered dark-fantasy steel dimples + battle-worn cross-scratches + uneven patina roughness
    rCtx.fillStyle = '#b0b0b0'
    rCtx.fillRect(0, 0, size, size)
    for (let i = 0; i < 240; i++) {
      const hx = (Math.sin(i * 12.9898) * 0.5 + 0.5) * size
      const hy = (Math.cos(i * 78.233) * 0.5 + 0.5) * size
      const hr = 4 + (i % 7) * 1.4
      const grad = bCtx.createRadialGradient(hx, hy, 1, hx, hy, hr)
      grad.addColorStop(0, 'rgba(30,30,30,0.24)')
      grad.addColorStop(0.75, 'rgba(205,205,205,0.14)')
      grad.addColorStop(1, 'rgba(128,128,128,0)')
      bCtx.fillStyle = grad
      bCtx.beginPath()
      bCtx.arc(hx, hy, hr, 0, Math.PI * 2)
      bCtx.fill()

      rCtx.fillStyle = i % 3 === 0 ? 'rgba(65,65,65,0.26)' : 'rgba(235,235,235,0.18)'
      rCtx.beginPath()
      rCtx.arc(hx, hy, hr * 0.85, 0, Math.PI * 2)
      rCtx.fill()
    }
    for (let i = 0; i < 90; i++) {
      const sx = (i * 59) % size
      const sy = (i * 41) % size
      const dx = 12 + (i % 19)
      const dy = ((i % 5) - 2) * 4
      bCtx.strokeStyle = i % 2 === 0 ? 'rgba(245,245,245,0.30)' : 'rgba(15,15,15,0.34)'
      bCtx.lineWidth = 1.0
      bCtx.beginPath()
      bCtx.moveTo(sx, sy)
      bCtx.lineTo(sx + dx, sy + dy)
      bCtx.stroke()
    }
  } else if (kind === 'filigree') {
    // Ornate embossed gold/bronze scroll border bands + diamond studs
    rCtx.fillStyle = '#909090'
    rCtx.fillRect(0, 0, size, size)
    for (let y = 16; y < size; y += 32) {
      bCtx.strokeStyle = 'rgba(245,245,245,0.42)'
      bCtx.lineWidth = 2.2
      bCtx.beginPath()
      for (let x = 0; x <= size; x += 8) {
        const wy = y + Math.sin((x / size) * Math.PI * 8) * 6
        if (x === 0) bCtx.moveTo(x, wy)
        else bCtx.lineTo(x, wy)
      }
      bCtx.stroke()
      bCtx.strokeStyle = 'rgba(20,20,20,0.45)'
      bCtx.lineWidth = 1.2
      bCtx.beginPath()
      for (let x = 0; x <= size; x += 8) {
        const wy = y + 3 + Math.sin((x / size) * Math.PI * 8) * 6
        if (x === 0) bCtx.moveTo(x, wy)
        else bCtx.lineTo(x, wy)
      }
      bCtx.stroke()
    }
  } else if (kind === 'fur') {
    rCtx.fillStyle = '#ebebeb'
    rCtx.fillRect(0, 0, size, size)
    for (let i = 0; i < 420; i++) {
      const fx = (Math.sin(i * 19.3) * 0.5 + 0.5) * size
      const fy = (Math.cos(i * 43.7) * 0.5 + 0.5) * size
      bCtx.strokeStyle = i % 2 === 0 ? 'rgba(240,240,240,0.36)' : 'rgba(22,22,22,0.42)'
      bCtx.lineWidth = 1.6
      bCtx.beginPath()
      bCtx.moveTo(fx, fy)
      bCtx.lineTo(fx + ((i % 3) - 1) * 3, fy + 14)
      bCtx.stroke()
    }
  } else if (kind === 'scales') {
    const step = 20
    for (let row = 0; row < size / step + 1; row++) {
      for (let col = 0; col < size / step + 1; col++) {
        const cx = col * step + (row % 2 === 0 ? 0 : step * 0.5)
        const cy = row * step
        bCtx.beginPath()
        bCtx.arc(cx, cy, step * 0.48, 0, Math.PI * 2)
        bCtx.fillStyle = 'rgba(235,235,235,0.36)'
        bCtx.fill()
        bCtx.strokeStyle = 'rgba(20,20,20,0.60)'
        bCtx.lineWidth = 1.8
        bCtx.stroke()
      }
    }
  } else {
    // skin & leather pebbled pore / strap grain
    const count = kind === 'leather' ? 520 : 280
    for (let i = 0; i < count; i++) {
      const px = (Math.sin(i * 19.7) * 0.5 + 0.5) * size
      const py = (Math.cos(i * 31.3) * 0.5 + 0.5) * size
      const r = kind === 'leather' ? 2.4 : 1.4
      bCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.18)'
      bCtx.beginPath()
      bCtx.arc(px, py, r, 0, Math.PI * 2)
      bCtx.fill()
    }
  }

  const repeat = kind === 'cloth' || kind === 'scales' ? 4 : kind === 'fur' ? 3 : 2.5
  const bumpMap = new THREE.CanvasTexture(bumpCanvas)
  bumpMap.wrapS = THREE.RepeatWrapping
  bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.repeat.set(repeat, repeat)

  const roughnessMap = new THREE.CanvasTexture(roughCanvas)
  roughnessMap.wrapS = THREE.RepeatWrapping
  roughnessMap.wrapT = THREE.RepeatWrapping
  roughnessMap.repeat.set(repeat, repeat)

  const entry = { bumpMap, roughnessMap }
  unitDetailCache.set(kind, entry)
  return entry
}
