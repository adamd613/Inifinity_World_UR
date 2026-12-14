import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Appearance, ArmorTheme, BackStyle, Entity, GridPoint, Interactable, Obstacle, SceneBlueprint, Theme } from '../../shared/types'
import { OBSTACLE_HEIGHT } from '../../shared/types'
import { buildGrid, flood, idx, inBounds, isWalkable, pathTo } from '../../shared/grid'
import { computeLightBeams } from '../../shared/puzzles'
import { getRacePhysicalProfile, ENEMY_TEMPLATES, resolveArmorThemeForScene } from '../../shared/rules'
import {
  FpsGuardrail,
  getStoredGraphicsConfig,
  saveGraphicsConfig,
  subscribeGraphicsConfig,
  type GraphicsConfig,
} from './GraphicsSettings'
import { AssetLoader } from './AssetLoader'
import { CharacterAssembler } from './CharacterAssembler'
import { UnitAnimator } from './UnitAnimator'
import { LightingRig } from './LightingRig'
import { PostProcessingPipeline } from './PostProcessingPipeline'
import { MaterialLibrary } from './MaterialLibrary'
import { TerrainBuilder } from './TerrainBuilder'
import { SurfaceBuilder } from './SurfaceBuilder'
import { PropInstancer } from './PropInstancer'
import { InteractableAnimator } from './InteractableAnimator'
import { AtmosphereBuilder } from './AtmosphereBuilder'
import { StatusVfxManager } from './StatusVfxManager'
import { CameraTraumaState, HitStopState, type CameraShakeOffset } from './CombatJuice'
import { buildSceneStoryDecals, CombatDecalPool, type CombatDecalKind } from './DecalBuilder'
import {
  buildAnimatedRangeRing,
  buildAoEZoneOverlay,
  buildBallisticPreviewArc,
  buildEnemySightConesGroup,
  buildGroundMistOverlay,
  buildSelectionRingMesh,
  buildTacticalPathRibbon,
  renderFloatingCombatCanvas,
  type AoEZoneHandle,
  type GroundMistHandle,
  type PathRibbonHandle,
  type RangeRingHandle,
} from './TacticalOverlayBuilder'
import { clearGroupAndDispose, disposeObject3D } from './disposeUtils'

export type FootstepMaterial = 'stone' | 'wood' | 'grass' | 'water' | 'snow' | 'metal' | 'sand'

export interface RenderCallbacks {
  onTileClick?: (p: GridPoint) => void
  onEntityClick?: (entityId: string) => void
  onInteractableClick?: (interactableId: string) => void
  onHoverTile?: (p: GridPoint | null) => void
  onFootstep?: (material?: FootstepMaterial) => void
  onThunder?: () => void
  onFpsAdapt?: (notice: string, config: GraphicsConfig) => void
}

export interface ActivePathMovement {
  entityId: string
  path: GridPoint[]
  stepIndex: number
  t: number
  speed: number
  onComplete?: () => void
}

export interface ActiveLunge {
  attackerId: string
  origPos: THREE.Vector3
  targetPos: THREE.Vector3
  progress: number
  hitTriggered: boolean
  onHit?: () => void
}

export interface ActiveFlinch {
  entityId: string
  origPos: THREE.Vector3
  flinchVec: THREE.Vector3
  progress: number
}

export type ProjectileKind =
  | 'javelin'
  | 'arrow'
  | 'fire'
  | 'fireball'
  | 'frost'
  | 'radiant'
  | 'magic'
  | 'lightning'
  | 'eldritch'
  | 'psychic'
  | 'chronos'
  | 'dagger'
  | 'nature'

export interface ActiveProjectile {
  mesh: THREE.Object3D
  from: THREE.Vector3
  to: THREE.Vector3
  progress: number
  speed: number
  arcHeight: number
  kind: ProjectileKind
  delay?: number
  onHit?: () => void
}

export interface ActiveJump {
  entityId: string
  from: THREE.Vector3
  to: THREE.Vector3
  progress: number
  duration: number
  arcHeight: number
  onComplete?: () => void
}

interface ActiveTimedEffect {
  update: (delta: number) => boolean
  dispose: () => void
}

interface ActiveSlide {
  entityId: string
  from: THREE.Vector3
  to: THREE.Vector3
  progress: number
  duration: number
  arcHeight?: number
  chasmFall?: boolean
  onComplete?: () => void
}

interface ActiveHitFlash {
  entityId: string
  remaining: number
  entries: { mat: THREE.Material; origEmissive: THREE.Color; origIntensity: number }[]
}

const TRAIL_COLORS: Record<string, number> = {
  fireball: 0xff5500,
  fire: 0xff8800,
  frost: 0x38bdf8,
  lightning: 0xa855f7,
  eldritch: 0xc084fc,
  radiant: 0xfef08a,
  psychic: 0xf472b6,
  chronos: 0xfbbf24,
  dagger: 0x10b981,
  nature: 0x34d399,
  magic: 0xf59e0b,
}

function safeMergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null
  if (geos.length === 1) return geos[0]
  const normalized: THREE.BufferGeometry[] = []
  for (const g of geos) {
    normalized.push(g.index ? g.toNonIndexed() : g)
  }
  const merged = mergeGeometries(normalized, false)
  for (let i = 0; i < geos.length; i++) {
    if (normalized[i] !== geos[i]) normalized[i].dispose()
    geos[i].dispose()
  }
  return merged
}

export class WorldRenderer {
  public container: HTMLElement
  public scene: THREE.Scene
  public camera: THREE.PerspectiveCamera
  public renderer: THREE.WebGLRenderer

  private graphicsConfig: GraphicsConfig
  private fpsGuardrail: FpsGuardrail
  private unsubscribeGraphics?: () => void
  private assetLoader: AssetLoader
  private characterAssembler: CharacterAssembler
  private unitAnimator = new UnitAnimator()
  private lightingRig: LightingRig
  private materialLibrary: MaterialLibrary
  private postProcessing: PostProcessingPipeline
  private terrainBuilder = new TerrainBuilder()
  private surfaceBuilder = new SurfaceBuilder()
  private propInstancer = new PropInstancer()
  private interactableAnimator = new InteractableAnimator()
  private atmosphereBuilder = new AtmosphereBuilder()
  private statusVfxManager = new StatusVfxManager()
  private cameraTrauma = new CameraTraumaState()
  private hitStop = new HitStopState()
  private lastShakeOffset: CameraShakeOffset = { offsetX: 0, offsetY: 0, offsetZ: 0, shakeIntensity: 0 }
  private storyDecalsGroup?: THREE.Group
  private combatDecalPool = new CombatDecalPool(40)
  private activeSpeechBubbles = new Map<string, { sprite: THREE.Sprite; remaining: number; maxLife: number }>()

  private hemiLight: THREE.HemisphereLight
  private sunLight: THREE.DirectionalLight
  private pointLights: THREE.PointLight[] = []

  private gridHelper?: THREE.Object3D
  private floorMesh?: THREE.Mesh
  private skirtMesh?: THREE.Mesh
  private horizonGroup = new THREE.Group()
  private elevationGroup = new THREE.Group()
  private surfaceGroup = new THREE.Group()
  private obstacleGroup = new THREE.Group()
  private interactableGroup = new THREE.Group()
  private exitGroup = new THREE.Group()
  private beamGroup = new THREE.Group()
  private markerGroup = new THREE.Group()
  private unitGroup = new THREE.Group()
  private bakedModelGroup = new THREE.Group()

  private groundMistMesh?: THREE.Mesh
  private groundMistUniforms?: GroundMistHandle['uniforms']
  private gridVisible = true
  private spinningTurbines: THREE.Object3D[] = []
  private activeCameraSweep: {
    elapsed: number
    duration: number
    startTarget: THREE.Vector3
    endTarget: THREE.Vector3
    startDist: number
    endDist: number
    startAngle: number
    endAngle: number
    startPitch: number
    endPitch: number
  } | null = null

  private rangeRingMesh?: THREE.Mesh
  private rangeRingUniforms?: RangeRingHandle['uniforms']
  private rangeRingTargetId?: string
  private targetingRingMesh?: THREE.Mesh
  private targetingRingUniforms?: RangeRingHandle['uniforms']
  private aoePreviewGroup?: THREE.Group
  private aoeUniforms?: AoEZoneHandle['uniforms']
  private pathLineMesh?: THREE.Object3D
  private pathRibbonUniforms?: PathRibbonHandle['uniforms']
  private pathLineStartEntityId?: string
  private ballisticArcGroup?: THREE.Group
  private sightConesGroup?: THREE.Group
  private floaters: { sprite: THREE.Sprite; velocity: THREE.Vector3; life: number; maxLife: number; baseWidth: number; baseHeight: number; isCrit?: boolean }[] = []
  private effectsGroup = new THREE.Group()

  private entitiesMap: Record<string, Entity> = {}
  private activeMovements: Map<string, ActivePathMovement> = new Map()
  private activeLunges: Map<string, ActiveLunge> = new Map()
  private activeFlinches: Map<string, ActiveFlinch> = new Map()
  private activeJumps: Map<string, ActiveJump> = new Map()
  private activeSlides: Map<string, ActiveSlide> = new Map()
  private activeHitFlashes: Map<string, ActiveHitFlash> = new Map()
  private activeTimedEffects: ActiveTimedEffect[] = []
  private activeProjectiles: ActiveProjectile[] = []
  private lastFrameTime = performance.now()
  private elapsedSec = 0

  private lastGeometrySig = ''
  private currentBlueprint: SceneBlueprint | null = null
  private raycaster = new THREE.Raycaster()
  private mouse = new THREE.Vector2()
  private callbacks: RenderCallbacks = {}

  private isDragging = false
  private dragMode: 'orbit' | 'pan' | null = null
  private dragDistance = 0
  private prevMouseX = 0
  private prevMouseY = 0

  private activeArrowKeys = new Set<string>()
  private onKeyDownHandler?: (e: KeyboardEvent) => void
  private onKeyUpHandler?: (e: KeyboardEvent) => void
  private onWindowBlurHandler?: () => void

  // Camera isometric orbit params
  public camTarget = new THREE.Vector3(8, 0, 10)
  public targetCamTarget = new THREE.Vector3(8, 0, 10)
  public camDistance = 22
  public targetCamDistance = 22
  public camAngle = Math.PI / 4 // 45 deg azimuth
  public camPitch = Math.PI / 5 // ~36 deg elevation

  private animFrameId = 0
  private resizeObserver?: ResizeObserver

  // Performance caches & hoisted scratch allocations
  private cachedDomRect: DOMRect | null = null
  private hoverDirty = false
  private lastHoverTileKey = ''
  private elevationGrid: Float32Array | null = null
  private elevationGridWidth = 0
  private elevationGridDepth = 0
  private shadowsDirty = true
  private lastShadowRenderMs = 0
  private _tmpVecA = new THREE.Vector3()
  private _tmpVecB = new THREE.Vector3()
  private _moveForward = new THREE.Vector3()
  private _moveRight = new THREE.Vector3()
  private _moveDir = new THREE.Vector3()
  private _trailGeo?: THREE.SphereGeometry
  private _trailGeoLarge?: THREE.SphereGeometry
  private _vfxSphereGeo?: THREE.SphereGeometry
  private _vfxRingGeo?: THREE.RingGeometry
  private _vfxSparkGeo?: THREE.OctahedronGeometry
  private activeTrailDots: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number }[] = []
  private onWindowScrollHandler?: () => void

  constructor(container: HTMLElement, callbacks: RenderCallbacks = {}) {
    this.container = container
    this.callbacks = callbacks
    this.graphicsConfig = getStoredGraphicsConfig()
    this.fpsGuardrail = new FpsGuardrail({}, performance.now())

    // 1. Scene & BG3 dark-fantasy atmospheric baseline
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x10131a)
    this.scene.fog = new THREE.FogExp2(0x10131a, 0.015)

    // 2. Safe initial viewport dimensions (protect against 0 / NaN)
    const width = Math.max(container.clientWidth || 0, window.innerWidth || 1280)
    const height = Math.max(container.clientHeight || 0, window.innerHeight || 720)
    const aspect = height > 0 ? width / height : 16 / 9

    // 3. Camera with tightened depth range + horizon clearance
    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.8, 180)

    // 4. WebGL2 Renderer with ACES Filmic Tone Mapping & adaptive DPR
    this.renderer = new THREE.WebGLRenderer({
      antialias: this.graphicsConfig.antialias !== 'none',
      powerPreference: 'high-performance',
    })
    this.renderer.setSize(width, height)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.graphicsConfig.maxDpr))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.needsUpdate = true
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
    container.appendChild(this.renderer.domElement)

    // 5. Modular Render Subsystems (AssetLoader, Chiaroscuro Lighting + IBL, PBR Materials, HDR Composer)
    this.assetLoader = new AssetLoader()
    this.assetLoader.initWithRenderer(this.renderer)
    this.characterAssembler = new CharacterAssembler(this.assetLoader)

    this.lightingRig = new LightingRig(this.scene, this.renderer, this.graphicsConfig)
    this.hemiLight = this.lightingRig.hemiLight
    this.sunLight = this.lightingRig.sunLight

    this.materialLibrary = new MaterialLibrary(this.renderer, this.graphicsConfig)
    this.postProcessing = new PostProcessingPipeline(
      this.renderer,
      this.scene,
      this.camera,
      this.graphicsConfig,
      width,
      height
    )

    this.updateCamera()

    // 6. Scene groups (mark opaque world groups so post-processing G-buffer passes skip 1,000+ node traversals)
    this.horizonGroup.userData.skipPostGbufferSubtree = true
    this.elevationGroup.userData.skipPostGbufferSubtree = true
    this.bakedModelGroup.userData.skipPostGbufferSubtree = true
    this.scene.add(this.horizonGroup)
    this.scene.add(this.bakedModelGroup)
    this.scene.add(this.elevationGroup)
    this.scene.add(this.surfaceGroup)
    this.scene.add(this.obstacleGroup)
    this.scene.add(this.interactableGroup)
    this.scene.add(this.exitGroup)
    this.scene.add(this.beamGroup)
    this.scene.add(this.unitGroup)
    this.scene.add(this.markerGroup)
    this.scene.add(this.effectsGroup)

    this.unsubscribeGraphics = subscribeGraphicsConfig((nextCfg) => {
      this.applyGraphicsConfig(nextCfg)
    })

    this.setupInteraction()
    this.setupResizeObserver()
    this.startLoop()
  }

  public markShadowsDirty(): void {
    this.shadowsDirty = true
  }

  public hasVisiblePath(): boolean {
    return Boolean(this.pathLineMesh)
  }

  private getProtectedResources(): Set<unknown> {
    const merged = new Set<unknown>()
    for (const r of this.materialLibrary.getProtectedResources()) merged.add(r)
    for (const r of this.assetLoader.getProtectedResources()) merged.add(r)
    for (const r of this.atmosphereBuilder.getProtectedResources()) merged.add(r)
    if (this._trailGeo) merged.add(this._trailGeo)
    if (this._trailGeoLarge) merged.add(this._trailGeoLarge)
    if (this._vfxSphereGeo) merged.add(this._vfxSphereGeo)
    if (this._vfxRingGeo) merged.add(this._vfxRingGeo)
    if (this._vfxSparkGeo) merged.add(this._vfxSparkGeo)
    return merged
  }

  private getSharedVfxSphereGeo(): THREE.SphereGeometry {
    if (!this._vfxSphereGeo) this._vfxSphereGeo = new THREE.SphereGeometry(1, 6, 5)
    return this._vfxSphereGeo
  }

  private getSharedVfxRingGeo(): THREE.RingGeometry {
    if (!this._vfxRingGeo) {
      this._vfxRingGeo = new THREE.RingGeometry(0.48, 1.0, 20)
      this._vfxRingGeo.rotateX(-Math.PI / 2)
    }
    return this._vfxRingGeo
  }

  private getSharedVfxSparkGeo(): THREE.OctahedronGeometry {
    if (!this._vfxSparkGeo) this._vfxSparkGeo = new THREE.OctahedronGeometry(0.065, 0)
    return this._vfxSparkGeo
  }

  private getStealthMaterials(modelRoot: THREE.Object3D): THREE.Material[] {
    const cached = modelRoot.userData.stealthMaterials as THREE.Material[] | undefined
    const cachedChildCount = modelRoot.userData.stealthMaterialsChildCount as number | undefined
    if (cached && cachedChildCount === modelRoot.children.length) return cached

    const mats: THREE.Material[] = []
    modelRoot.traverse((child) => {
      if ((child as THREE.Mesh).isMesh && child.name !== 'hitBox' && child.name !== 'halo') {
        const m = (child as THREE.Mesh).material
        if (Array.isArray(m)) {
          for (const mat of m) if (mat) mats.push(mat)
        } else if (m) {
          mats.push(m)
        }
      }
    })
    modelRoot.userData.stealthMaterials = mats
    modelRoot.userData.stealthMaterialsChildCount = modelRoot.children.length
    return mats
  }

  public getGraphicsStats(): { fps: number; tier: GraphicsConfig['tier']; drawCalls: number; triangles: number } {
    return {
      fps: Math.round(this.fpsGuardrail.getCurrentFps()),
      tier: this.graphicsConfig.tier,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    }
  }

  public applyGraphicsConfig(nextConfig: GraphicsConfig): void {
    const prevTexSize = this.graphicsConfig.pbrTextureSize
    const prevDensity = this.graphicsConfig.particleDensity
    const prevTier = this.graphicsConfig.tier
    this.graphicsConfig = { ...nextConfig }

    const w = Math.max(2, this.container.clientWidth || window.innerWidth || 1280)
    const h = Math.max(2, this.container.clientHeight || window.innerHeight || 720)

    this.lightingRig.applyGraphicsConfig(this.graphicsConfig)
    this.materialLibrary.applyGraphicsConfig(this.renderer, this.graphicsConfig)
    this.postProcessing.applyConfig(this.graphicsConfig, w, h)

    if (this.currentBlueprint && prevTexSize !== this.graphicsConfig.pbrTextureSize && this.floorMesh) {
      const oldMat = this.floorMesh.material
      this.floorMesh.material = this.materialLibrary.createFloorMaterial(
        this.currentBlueprint.theme,
        this.currentBlueprint.width || 16,
        this.currentBlueprint.depth || 20,
        this.currentBlueprint.floorColor,
        this.currentBlueprint.name
      )
      if (Array.isArray(oldMat)) oldMat.forEach((m) => m.dispose())
      else oldMat.dispose()
    }

    if (
      this.currentBlueprint &&
      (Math.abs(prevDensity - this.graphicsConfig.particleDensity) > 0.05 || prevTier !== this.graphicsConfig.tier)
    ) {
      this.atmosphereBuilder.rebuildWeatherAndRays(this.currentBlueprint, this.scene, this.graphicsConfig)
    }
    this.markShadowsDirty()
  }

  private applyHdrEmissiveBoost(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) {
        if (!m || m.userData?.hdrBoosted) continue
        if (m instanceof THREE.MeshStandardMaterial && m.emissive) {
          const eSum = m.emissive.r + m.emissive.g + m.emissive.b
          if (eSum > 0.15 && m.emissiveIntensity >= 0.4) {
            m.emissiveIntensity = Math.min(2.4, m.emissiveIntensity * 2.15)
            m.userData.hdrBoosted = true
          }
        }
      }
    })
  }

  public addCameraTrauma(amount: number, dir?: { x: number; z: number }): void {
    this.cameraTrauma.addTrauma(amount, dir)
  }

  public triggerHitStop(durationSec = 0.055): void {
    this.hitStop.trigger(durationSec)
  }

  public stampCombatDecal(gridX: number, gridZ: number, kind: CombatDecalKind, scale = 1.0): void {
    if (!this.combatDecalPool.group.parent) {
      this.scene.add(this.combatDecalPool.group)
    }
    const worldY = this.getElevationAt(gridX, gridZ)
    this.combatDecalPool.stamp(gridX + 0.5, gridZ + 0.5, worldY, kind, scale)
  }

  public spawnSpeechBubble(entityId: string, speakerName: string, text: string, durationSec = 5.2): void {
    if (typeof document === 'undefined' || !text.trim()) return

    const existing = this.activeSpeechBubbles.get(entityId)
    if (existing) {
      this.scene.remove(existing.sprite)
      existing.sprite.material.map?.dispose()
      existing.sprite.material.dispose()
      this.activeSpeechBubbles.delete(entityId)
    }

    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 128
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // Rounded dark parchment bubble with gold border
    ctx.fillStyle = 'rgba(12, 16, 28, 0.92)'
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(8, 8, 384, 102, 14)
    ctx.fill()
    ctx.stroke()

    // Small tail triangle
    ctx.beginPath()
    ctx.moveTo(190, 110)
    ctx.lineTo(200, 124)
    ctx.lineTo(210, 110)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Speaker header
    ctx.font = 'bold 18px sans-serif'
    ctx.fillStyle = '#fbbf24'
    ctx.textAlign = 'left'
    ctx.fillText(speakerName.slice(0, 26), 22, 34)

    // Wrapped dialogue lines (up to 3 lines)
    ctx.font = '16px sans-serif'
    ctx.fillStyle = '#f8fafc'
    const words = text.trim().split(/\s+/)
    const lines: string[] = []
    let cur = ''
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w
      if (ctx.measureText(cand).width > 356) {
        if (cur) lines.push(cur)
        cur = w
        if (lines.length >= 2) break
      } else {
        cur = cand
      }
    }
    if (cur && lines.length < 3) lines.push(cur)
    lines.slice(0, 3).forEach((ln, idx) => {
      ctx.fillText(ln, 22, 58 + idx * 21)
    })

    const tex = new THREE.CanvasTexture(canvas)
    tex.needsUpdate = true
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      depthTest: false,
    })
    const sprite = new THREE.Sprite(mat)
    sprite.userData.excludeFromPostGbuffer = true
    sprite.renderOrder = 25
    sprite.scale.set(2.45, 0.78, 1)

    const unitObj = this.getUnitObject(entityId)
    if (unitObj) {
      sprite.position.set(unitObj.position.x, unitObj.position.y + 2.55, unitObj.position.z)
    } else {
      const ent = this.entitiesMap[entityId]
      const ey = ent ? this.getElevationAt(ent.x, ent.z) : 0
      sprite.position.set((ent?.x ?? 0) + 0.5, ey + 2.55, (ent?.z ?? 0) + 0.5)
    }
    this.scene.add(sprite)
    this.activeSpeechBubbles.set(entityId, {
      sprite,
      remaining: Math.max(2.0, durationSec),
      maxLife: Math.max(2.0, durationSec),
    })
  }

  public spawnShockwaveRing(gridX: number, gridZ: number, colorHex = 0xfbbf24, maxRadius = 2.4): void {
    const cx = gridX + 0.5
    const cz = gridZ + 0.5
    const cy = this.getElevationAt(gridX, gridZ) + 0.06
    const ringGeo = new THREE.RingGeometry(0.28, 0.44, 32)
    ringGeo.rotateX(-Math.PI / 2)
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.userData.excludeFromPostGbuffer = true
    ring.position.set(cx, cy, cz)
    this.effectsGroup.add(ring)

    let life = 1.0
    this.addTimedEffect(
      (delta) => {
        life -= delta * 2.8
        const t = 1 - Math.max(0, life)
        const s = 0.6 + t * (maxRadius / 0.44)
        ring.scale.set(s, 1, s)
        ringMat.opacity = Math.max(0, life) * 0.88
        return life > 0
      },
      () => {
        this.effectsGroup.remove(ring)
        ringGeo.dispose()
        ringMat.dispose()
      }
    )
  }

  private updateCamera() {
    const x = this.camTarget.x + this.camDistance * Math.cos(this.camPitch) * Math.sin(this.camAngle)
    const y = this.camTarget.y + this.camDistance * Math.sin(this.camPitch)
    const z = this.camTarget.z + this.camDistance * Math.cos(this.camPitch) * Math.cos(this.camAngle)

    const sx = this.lastShakeOffset.offsetX
    const sy = this.lastShakeOffset.offsetY
    const sz = this.lastShakeOffset.offsetZ

    this.camera.position.set(x + sx, y + sy, z + sz)
    this._tmpVecA.set(this.camTarget.x + sx * 0.65, this.camTarget.y + sy * 0.65, this.camTarget.z + sz * 0.65)
    this.camera.lookAt(this._tmpVecA)
    this.lightingRig?.updateSunFollowCamera(this.camTarget, this.currentBlueprint)
    this.markShadowsDirty()
  }

  private setupResizeObserver() {
    if (typeof ResizeObserver !== 'undefined' && this.container) {
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.floor(entry.contentRect.width)
          const h = Math.floor(entry.contentRect.height)
          if (w > 0 && h > 0) {
            this.resize(w, h)
          }
        }
      })
      this.resizeObserver.observe(this.container)
    }
  }

  private setupInteraction() {
    const dom = this.renderer.domElement

    dom.addEventListener('mousedown', (e) => {
      this.activeCameraSweep = null
      // Middle Mouse Button (button 1): Hold to rotate / orbit camera angle!
      // Right Mouse Button (button 2): Orbit camera (or pan if Shift held)
      // Left Mouse Button (button 0): Pan if Shift or Alt held, otherwise tile/entity click
      if (e.button === 1) {
        e.preventDefault()
        this.isDragging = true
        this.dragMode = 'orbit'
        this.dragDistance = 0
        this.prevMouseX = e.clientX
        this.prevMouseY = e.clientY
        dom.style.cursor = 'move'
      } else if (e.button === 2) {
        e.preventDefault()
        this.isDragging = true
        this.dragMode = e.shiftKey ? 'pan' : 'orbit'
        this.dragDistance = 0
        this.prevMouseX = e.clientX
        this.prevMouseY = e.clientY
        dom.style.cursor = e.shiftKey ? 'grabbing' : 'move'
      } else if (e.button === 0 && (e.shiftKey || e.altKey)) {
        this.isDragging = true
        this.dragMode = 'pan'
        this.dragDistance = 0
        this.prevMouseX = e.clientX
        this.prevMouseY = e.clientY
        dom.style.cursor = 'grabbing'
      }
    })

    dom.addEventListener('mouseenter', () => {
      this.cachedDomRect = dom.getBoundingClientRect()
    })

    this.onWindowScrollHandler = () => {
      this.cachedDomRect = null
    }
    window.addEventListener('scroll', this.onWindowScrollHandler, true)
    window.addEventListener('resize', this.onWindowScrollHandler)

    window.addEventListener('mousemove', (e) => {
      const rect = this.cachedDomRect || (this.cachedDomRect = dom.getBoundingClientRect())
      if (rect.width <= 0 || rect.height <= 0) return
      this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1

      if (this.isDragging) {
        const dx = e.clientX - this.prevMouseX
        const dy = e.clientY - this.prevMouseY
        this.prevMouseX = e.clientX
        this.prevMouseY = e.clientY
        this.dragDistance += Math.hypot(dx, dy)

        // Middle mouse (button 1) orbits camera angle. Right mouse without Shift orbits.
        // Left mouse with Shift/Alt, or Right mouse with Shift, pans camera.
        const isPan = this.dragMode === 'pan'

        if (isPan) {
          // Pan camera target across ground plane aligned with camera orbit angle and zoom distance
          const panSpeed = Math.max(0.015, Math.min(0.06, 0.0016 * this.camDistance))
          this._moveForward.set(-Math.sin(this.camAngle), 0, -Math.cos(this.camAngle))
          this._moveRight.set(Math.cos(this.camAngle), 0, -Math.sin(this.camAngle))
          this.camTarget.addScaledVector(this._moveRight, -dx * panSpeed)
          this.camTarget.addScaledVector(this._moveForward, dy * panSpeed)
          this.targetCamTarget.copy(this.camTarget)
        } else {
          // Orbit angle & pitch (Middle mouse or Right mouse drag)
          this.camAngle -= dx * 0.008
          this.camPitch = Math.max(0.2, Math.min(Math.PI / 2.3, this.camPitch + dy * 0.006))
        }
        this.updateCamera()
      } else {
        // Coalesce hover raycasts to once per animation frame
        this.hoverDirty = true
      }
    })

    window.addEventListener('mouseup', () => {
      this.isDragging = false
      this.dragMode = null
      dom.style.cursor = 'default'
      setTimeout(() => {
        this.dragDistance = 0
      }, 50)
    })

    // Prevent default middle mouse autoscroll circle
    dom.addEventListener('auxclick', (e) => {
      if (e.button === 1) e.preventDefault()
    })

    dom.addEventListener('wheel', (e) => {
      this.activeCameraSweep = null
      e.preventDefault()
      this.targetCamDistance = Math.max(8, Math.min(68, this.targetCamDistance + e.deltaY * 0.02))
    }, { passive: false })

    dom.addEventListener('click', (e) => {
      if (this.isDragging || this.dragDistance > 4 || e.button !== 0) return
      this.handleClick(e)
    })

    dom.addEventListener('contextmenu', (e) => e.preventDefault())

    // Arrow keys pan camera across the 3D tabletop
    this.onKeyDownHandler = (e: KeyboardEvent) => {
      const activeEl = document.activeElement
      const isTyping = activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        (activeEl as HTMLElement).isContentEditable
      )
      if (isTyping) return

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        this.activeCameraSweep = null
        e.preventDefault()
        this.activeArrowKeys.add(e.key)
      }
    }

    this.onKeyUpHandler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        this.activeArrowKeys.delete(e.key)
      }
    }

    this.onWindowBlurHandler = () => {
      this.activeArrowKeys.clear()
    }

    window.addEventListener('keydown', this.onKeyDownHandler)
    window.addEventListener('keyup', this.onKeyUpHandler)
    window.addEventListener('blur', this.onWindowBlurHandler)
  }

  public panByScreenOffset(screenX: number, screenZ: number) {
    this._moveForward.set(-Math.sin(this.camAngle), 0, -Math.cos(this.camAngle))
    this._moveRight.set(Math.cos(this.camAngle), 0, -Math.sin(this.camAngle))
    this.camTarget.addScaledVector(this._moveRight, screenX)
    this.camTarget.addScaledVector(this._moveForward, screenZ)
    this.targetCamTarget.copy(this.camTarget)
    this.updateCamera()
  }

  private buildElevationCache(bp: SceneBlueprint | null): void {
    if (!bp?.heights || bp.width <= 0 || bp.depth <= 0) {
      this.elevationGrid = null
      this.elevationGridWidth = 0
      this.elevationGridDepth = 0
      return
    }
    const w = bp.width
    const d = bp.depth
    const grid = new Float32Array(w * d)
    for (let z = 0; z < d; z++) {
      const rowOffset = z * w
      for (let x = 0; x < w; x++) {
        const tier = bp.heights[rowOffset + x] || 0
        grid[rowOffset + x] = tier * 0.45
      }
    }
    if (bp.obstacles) {
      for (const o of bp.obstacles) {
        if (o.type !== 'stairs') continue
        const ow = o.w || 1
        const od = o.d || 1
        const xEnd = Math.min(w, o.x + ow)
        const zEnd = Math.min(d, o.z + od)
        for (let gz = Math.max(0, o.z); gz < zEnd; gz++) {
          const rowOffset = gz * w
          for (let gx = Math.max(0, o.x); gx < xEnd; gx++) {
            const tier = bp.heights[rowOffset + gx] || 0
            grid[rowOffset + gx] = tier * 0.45 + 0.22
          }
        }
      }
    }
    this.elevationGrid = grid
    this.elevationGridWidth = w
    this.elevationGridDepth = d
  }

  public getElevationAt(x: number, z: number): number {
    if (!this.currentBlueprint?.heights) return 0
    const gx = Math.floor(x)
    const gz = Math.floor(z)
    if (this.elevationGrid && gx >= 0 && gx < this.elevationGridWidth && gz >= 0 && gz < this.elevationGridDepth) {
      return this.elevationGrid[gz * this.elevationGridWidth + gx]
    }
    if (gx < 0 || gx >= this.currentBlueprint.width || gz < 0 || gz >= this.currentBlueprint.depth) return 0
    const tier = this.currentBlueprint.heights[gz * this.currentBlueprint.width + gx] || 0
    const isStairs = this.currentBlueprint.obstacles?.some(
      (o) => o.type === 'stairs' && gx >= o.x && gx < o.x + (o.w || 1) && gz >= o.z && gz < o.z + (o.d || 1)
    )
    return isStairs ? tier * 0.45 + 0.22 : tier * 0.45
  }

  private checkHover() {
    if (!this.floorMesh || !this.currentBlueprint) return
    this.raycaster.setFromCamera(this.mouse, this.camera)
    const floorTargets = [this.floorMesh, ...this.elevationGroup.children]
    const hits = this.raycaster.intersectObjects(floorTargets)
    let nextX: number | null = null
    let nextZ: number | null = null
    if (hits.length > 0) {
      const hit = hits[0].point
      const gx = Math.floor(hit.x)
      const gz = Math.floor(hit.z)
      if (
        inBounds({ w: this.currentBlueprint.width, d: this.currentBlueprint.depth }, gx, gz) &&
        this.currentBlueprint.heights?.[gz * this.currentBlueprint.width + gx] !== -2
      ) {
        nextX = gx
        nextZ = gz
      }
    }
    const nextKey = nextX !== null && nextZ !== null ? `${nextX},${nextZ}` : 'none'
    if (nextKey === this.lastHoverTileKey) return
    this.lastHoverTileKey = nextKey
    if (nextX !== null && nextZ !== null) {
      this.terrainBuilder.setHoveredTile(nextX, nextZ)
      this.callbacks.onHoverTile?.({ x: nextX, z: nextZ })
    } else {
      this.terrainBuilder.setHoveredTile(null, null)
      this.callbacks.onHoverTile?.(null)
    }
  }

  public getUnitObject(entityId: string): THREE.Object3D | undefined {
    return this.unitGroup.children.find((c) => c.userData?.entityId === entityId)
  }

  public findEntityAt(x: number, z: number): Entity | undefined {
    return Object.values(this.entitiesMap).find((e) => e.hp > 0 && e.x === x && e.z === z)
  }

  public focusUnit(x: number, z: number) {
    this.targetCamTarget.set(x + 0.5, 0, z + 0.5)
  }

  private handleClick(e: MouseEvent) {
    if (e.button !== 0 || this.dragDistance > 4) return
    if (!this.currentBlueprint) return
    this.raycaster.setFromCamera(this.mouse, this.camera)

    // 1. Check unit click
    const unitHits = this.raycaster.intersectObjects(this.unitGroup.children, true)
    if (unitHits.length > 0) {
      let obj: THREE.Object3D | null = unitHits[0].object
      while (obj && !obj.userData?.entityId) obj = obj.parent
      if (obj?.userData?.entityId) {
        this.callbacks.onEntityClick?.(obj.userData.entityId)
        return
      }
    }

    // 2. Check interactable click
    const itHits = this.raycaster.intersectObjects(this.interactableGroup.children, true)
    if (itHits.length > 0) {
      let obj: THREE.Object3D | null = itHits[0].object
      while (obj && !obj.userData?.interactableId) obj = obj.parent
      if (obj?.userData?.interactableId) {
        this.callbacks.onInteractableClick?.(obj.userData.interactableId)
        return
      }
    }

    // 3. Tile click
    if (this.floorMesh) {
      const floorTargets = [this.floorMesh, ...this.elevationGroup.children]
      const hits = this.raycaster.intersectObjects(floorTargets)
      if (hits.length > 0) {
        const hit = hits[0].point
        const gx = Math.floor(hit.x)
        const gz = Math.floor(hit.z)
        if (inBounds({ w: this.currentBlueprint.width, d: this.currentBlueprint.depth }, gx, gz)) {
          if (this.currentBlueprint.heights?.[gz * this.currentBlueprint.width + gx] === -2) return
          // If the clicked tile contains an entity, trigger entity selection/target rather than moving into that tile!
          const occupant = this.findEntityAt(gx, gz)
          if (occupant) {
            this.callbacks.onEntityClick?.(occupant.id)
            return
          }
          this.callbacks.onTileClick?.({ x: gx, z: gz })
        }
      }
    }
  }

  private disposeFloorMeshes(protectedSet = this.getProtectedResources()) {
    if (this.floorMesh) {
      this.scene.remove(this.floorMesh)
      disposeObject3D(this.floorMesh, protectedSet)
      this.floorMesh = undefined
    }
    if (this.skirtMesh) {
      this.scene.remove(this.skirtMesh)
      disposeObject3D(this.skirtMesh, protectedSet)
      this.skirtMesh = undefined
    }
  }

  private computeGeometrySignature(bp: SceneBlueprint): string {
    const obsSig = (bp.obstacles || [])
      .map((o) => `${o.type}:${o.x},${o.z}:${o.w ?? 1}x${o.d ?? 1}:${o.rot ?? 0}`)
      .join('|')
    const hSig = bp.heights ? bp.heights.join(',') : ''
    const fSig = bp.floorOverrides ? bp.floorOverrides.length : 0
    return `${obsSig}#${hSig}#${fSig}`
  }

  public setSceneBlueprint(bp: SceneBlueprint, forceRebuild = false) {
    if (!bp) return
    const nextGeomSig = this.computeGeometrySignature(bp)
    if (!forceRebuild && this.currentBlueprint?.id === bp.id) {
      // Scene already built; preserve existing 3D geometry and camera, but sync updated interactables, beams, exits, surfaces & changed geometry
      const protectedSet = this.getProtectedResources()
      const geomChanged = nextGeomSig !== this.lastGeometrySig
      this.currentBlueprint = bp
      this.lastGeometrySig = nextGeomSig
      this.buildElevationCache(bp)
      this.syncInteractables(bp.interactables)
      this.buildLightBeams(bp)
      this.buildExits(bp)
      clearGroupAndDispose(this.surfaceGroup, protectedSet)
      this.buildSurfaces(bp)
      if (geomChanged && !bp.bakedModelUrl) {
        this.propInstancer.clearCurrentMeshes(this.obstacleGroup, protectedSet)
        clearGroupAndDispose(this.obstacleGroup, protectedSet)
        clearGroupAndDispose(this.elevationGroup, protectedSet)
        this.disposeFloorMeshes(protectedSet)
        this.buildProceduralScene(bp)
        this.applyHdrEmissiveBoost(this.obstacleGroup)
        this.buildElevation(bp)
      }
      this.markShadowsDirty()
      return
    }
    this.currentBlueprint = bp
    this.lastGeometrySig = nextGeomSig
    this.lastHoverTileKey = ''
    this.hoverDirty = false
    this.buildElevationCache(bp)
    this.clearDynamicScene()

    // Focus camera + optional establishing crane sweep for newly entered scenes
    const w = typeof bp.width === 'number' && bp.width > 0 ? bp.width : 16
    const d = typeof bp.depth === 'number' && bp.depth > 0 ? bp.depth : 20
    const defaultDist = Math.max(16, Math.max(w, d) * 1.25)
    const centerTarget = new THREE.Vector3(w / 2, 0, d / 2)
    if (!forceRebuild) {
      const fp = bp.focalPoint
      const startTarget = fp
        ? new THREE.Vector3(
          THREE.MathUtils.lerp(w / 2, fp.x + 0.5, 0.45),
          0.35,
          THREE.MathUtils.lerp(d / 2, fp.z + 0.5, 0.45)
        )
        : new THREE.Vector3(w / 2, 0.3, Math.max(2, d * 0.35))
      this.activeCameraSweep = {
        elapsed: 0,
        duration: 1.85,
        startTarget,
        endTarget: centerTarget.clone(),
        startDist: defaultDist * 1.15,
        endDist: defaultDist,
        startAngle: Math.PI / 4 + 0.34,
        endAngle: Math.PI / 4,
        startPitch: 0.36,
        endPitch: Math.PI / 5,
      }
      this.camTarget.copy(startTarget)
      this.targetCamTarget.copy(centerTarget)
      this.camDistance = defaultDist * 1.15
      this.targetCamDistance = defaultDist
      this.camAngle = Math.PI / 4 + 0.34
      this.camPitch = 0.36
    } else {
      this.activeCameraSweep = null
      this.camTarget.copy(centerTarget)
      this.targetCamTarget.copy(centerTarget)
      this.camDistance = defaultDist
      this.targetCamDistance = defaultDist
    }
    this.updateCamera()

    // BG3 chiaroscuro lighting, biome PMREM IBL, shadows, and post-processing mood grade
    try {
      const mood = this.lightingRig.applySceneMood(bp)
      this.postProcessing.setMood(mood)
    } catch (lightErr) {
      console.warn('[WorldRenderer] Failed setting atmospheric lighting:', lightErr)
    }

    // 1. Load baked GLB if available, otherwise build procedural Three.js fallbacks
    try {
      if (bp.bakedModelUrl) {
        this.loadBakedModel(bp.bakedModelUrl)
      } else {
        this.buildProceduralScene(bp)
        this.applyHdrEmissiveBoost(this.obstacleGroup)
      }
    } catch (procErr) {
      console.error('[WorldRenderer] Procedural scene build error:', procErr)
    }

    // 2. 2.5D Elevation Platforms (Altar dais, raised bastions, sunken chasms)
    try {
      this.buildElevation(bp)
    } catch (elevErr) {
      console.error('[WorldRenderer] Elevation build error:', elevErr)
    }

    // 3. Tactical Hazard & Fluid Surfaces (Lava, Poison, Ice, Water, Mud, Blessed, Abyss)
    try {
      this.buildSurfaces(bp)
    } catch (surfErr) {
      console.error('[WorldRenderer] Surfaces build error:', surfErr)
    }

    // 3b. Outer Diorama Horizon Vistas & Environmental Storytelling Decals
    try {
      clearGroupAndDispose(this.horizonGroup, this.getProtectedResources())
      this.terrainBuilder.buildHorizonVista(bp, this.horizonGroup)
      if (this.storyDecalsGroup) {
        this.scene.remove(this.storyDecalsGroup)
        disposeObject3D(this.storyDecalsGroup, this.getProtectedResources())
      }
      this.storyDecalsGroup = buildSceneStoryDecals(
        bp,
        (x, z) => this.getElevationAt(x, z),
        { maxCount: this.graphicsConfig.tier === 'performance' ? 18 : 36 }
      )
      this.scene.add(this.storyDecalsGroup)
      if (!this.combatDecalPool.group.parent) {
        this.scene.add(this.combatDecalPool.group)
      }
    } catch (horErr) {
      console.error('[WorldRenderer] Horizon vista / decal build error:', horErr)
    }

    // 4. Low-Lying Scrolling Ground Mist
    try {
      this.buildGroundMist(bp)
    } catch (mistErr) {
      console.error('[WorldRenderer] Ground mist error:', mistErr)
    }

    // 5. Procedural Sky Dome, Hero Horizon Landmarks, Volumetric God-Rays & Dynamic Weather
    try {
      this.atmosphereBuilder.build(bp, this.scene, this.horizonGroup, this.graphicsConfig, () => {
        this.callbacks.onThunder?.()
      })
    } catch (weathErr) {
      console.error('[WorldRenderer] Atmosphere builder error:', weathErr)
    }

    // 6. Build Interactable Objects, Puzzle Light Beams, and Exit Thresholds
    try {
      this.buildInteractables(bp.interactables)
      this.buildLightBeams(bp)
      this.buildExits(bp)
      this.applyHdrEmissiveBoost(this.interactableGroup)
    } catch (interactErr) {
      console.error('[WorldRenderer] Interactables error:', interactErr)
    }

    // 7. Dynamic Point Lights (Torches / Crystals)
    try {
      this.buildLights(bp.lights)
    } catch (lightErr) {
      console.error('[WorldRenderer] Lights error:', lightErr)
    }

    // 8. Sculpted tactical tile grid (masked around -2 voids and -1 sunken basins)
    try {
      if (this.gridHelper) {
        this.scene.remove(this.gridHelper)
        disposeObject3D(this.gridHelper, this.getProtectedResources())
      }
      this.gridHelper = this.terrainBuilder.buildTacticalGrid(bp)
      this.terrainBuilder.setGridVisible(this.gridVisible)
      this.scene.add(this.gridHelper)
    } catch (gridErr) {
      console.warn('[WorldRenderer] Grid helper error:', gridErr)
    }
    this.markShadowsDirty()
  }

  private clearDynamicScene() {
    const protectedSet = this.getProtectedResources()
    this.propInstancer.clearCurrentMeshes(this.obstacleGroup, protectedSet)
    this.interactableAnimator.clear(this.interactableGroup, protectedSet)
    clearGroupAndDispose(this.obstacleGroup, protectedSet)
    clearGroupAndDispose(this.interactableGroup, protectedSet)
    clearGroupAndDispose(this.exitGroup, protectedSet)
    clearGroupAndDispose(this.beamGroup, protectedSet)
    clearGroupAndDispose(this.bakedModelGroup, protectedSet)
    clearGroupAndDispose(this.elevationGroup, protectedSet)
    clearGroupAndDispose(this.surfaceGroup, protectedSet)
    clearGroupAndDispose(this.horizonGroup, protectedSet)
    this.terrainBuilder.dispose()
    this.surfaceBuilder.dispose()
    this.spinningTurbines = []

    this.lightingRig?.clearPointLights()
    for (const pl of this.pointLights) this.scene.remove(pl)
    this.pointLights = []

    this.flushActiveVisualEffects(protectedSet)
    this.hideBallisticArc()
    this.hideEnemySightCones()
    this.disposeFloorMeshes(protectedSet)
    if (this.storyDecalsGroup) {
      this.scene.remove(this.storyDecalsGroup)
      disposeObject3D(this.storyDecalsGroup, protectedSet)
      this.storyDecalsGroup = undefined
    }
    this.combatDecalPool.clear()
    for (const [, sb] of this.activeSpeechBubbles) {
      this.scene.remove(sb.sprite)
      sb.sprite.material.map?.dispose()
      sb.sprite.material.dispose()
    }
    this.activeSpeechBubbles.clear()
    this.statusVfxManager.clear()
    this.cameraTrauma.reset()
    this.hitStop.reset()
    this.lastShakeOffset = { offsetX: 0, offsetY: 0, offsetZ: 0, shakeIntensity: 0 }

    if (this.gridHelper) {
      this.scene.remove(this.gridHelper)
      disposeObject3D(this.gridHelper, protectedSet)
      this.gridHelper = undefined
    }
    if (this.groundMistMesh) {
      this.scene.remove(this.groundMistMesh)
      disposeObject3D(this.groundMistMesh, protectedSet)
      this.groundMistMesh = undefined
      this.groundMistUniforms = undefined
    }
    this.atmosphereBuilder.clear(this.scene)
  }

  private loadBakedModel(url: string) {
    this.assetLoader
      .instantiateGLB(url)
      .then(({ scene }) => {
        if (this.currentBlueprint?.bakedModelUrl !== url) {
          disposeObject3D(scene, this.getProtectedResources())
          return
        }
        scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            child.castShadow = true
            child.receiveShadow = true
          }
        })
        this.applyHdrEmissiveBoost(scene)
        this.bakedModelGroup.add(scene)
        this.markShadowsDirty()
        console.log(`[ThreeRenderer] Loaded baked environment GLB: ${url}`)
      })
      .catch((err) => {
        console.warn(`[ThreeRenderer] Baked model failed to load, falling back to procedural:`, err)
        if (this.currentBlueprint) {
          this.buildProceduralScene(this.currentBlueprint)
          this.applyHdrEmissiveBoost(this.obstacleGroup)
        }
      })
  }

  private buildElevation(bp: SceneBlueprint) {
    this.terrainBuilder.buildElevation(
      bp,
      this.materialLibrary,
      this.elevationGroup,
      (x, z) => this.getElevationAt(x, z)
    )
  }

  private buildSurfaces(bp: SceneBlueprint) {
    this.surfaceBuilder.build(
      bp,
      (x, z) => this.getElevationAt(x, z),
      this.surfaceGroup
    )
  }

  public setGridVisible(visible: boolean) {
    this.gridVisible = visible
    this.terrainBuilder.setGridVisible(visible)
  }

  private buildGroundMist(bp: SceneBlueprint) {
    const mist = buildGroundMistOverlay(bp)
    this.groundMistUniforms = mist.uniforms
    this.scene.add(mist.mesh)
    this.groundMistMesh = mist.mesh
  }

  private detectStepMaterial(gx: number, gz: number): FootstepMaterial {
    const bp = this.currentBlueprint
    if (!bp) return 'stone'
    const surf = bp.surfaces?.find((s) => s.x === gx && s.z === gz)
    if (surf) {
      if (surf.type === 'water' || surf.type === 'mud' || surf.type === 'poison') return 'water'
      if (surf.type === 'ice') return 'snow'
    }
    const ov = bp.floorOverrides?.find((f) => f.x === gx && f.z === gz)
    if (ov) {
      if (ov.kind === 'wood') return 'wood'
      if (ov.kind === 'metal') return 'metal'
      if (ov.kind === 'sandstone') return 'sand'
      return 'stone'
    }
    switch (bp.theme) {
      case 'tavern':
      case 'ocean':
      case 'sky':
        return 'wood'
      case 'forest':
      case 'plains':
      case 'swamp':
        return 'grass'
      case 'glacier':
      case 'mountain':
        return 'snow'
      case 'desert':
      case 'island':
        return 'sand'
      case 'space':
      case 'cyberpunk':
      case 'steampunk':
        return 'metal'
      default:
        return 'stone'
    }
  }

  private buildProceduralScene(bp: SceneBlueprint) {
    // 1. Multi-channel 1024px PBR sculpted floor (void-carved & sinking-basin-aware) + optional diorama plinth
    const floorMat = this.materialLibrary.createFloorMaterial(
      bp.theme,
      bp.width,
      bp.depth,
      bp.floorColor,
      bp.name
    )
    const { floorMesh, skirtMesh } = this.terrainBuilder.buildPlayableFloor(bp, floorMat)
    this.floorMesh = floorMesh
    this.scene.add(this.floorMesh)
    if (skirtMesh) {
      this.scene.add(skirtMesh)
      this.skirtMesh = skirtMesh
    }

    // 2. Obstacles with crafted 3D tabletop miniatures
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x686c75, roughness: 0.7 })
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5a3d28, roughness: 0.6 })
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x3e6836, roughness: 0.85 })
    const tavernWallMat = new THREE.MeshStandardMaterial({ color: 0x483222, roughness: 0.75 })
    const tavernTrimMat = new THREE.MeshStandardMaterial({ color: 0x2b1c12, roughness: 0.65 })

    // Phase 4: Sculpted Biome GLB Props via GPU InstancedMesh + wind sway
    const { handledObstacles } = this.propInstancer.buildProps(
      bp,
      this.obstacleGroup,
      this.assetLoader,
      (grp) => {
        this.applyHdrEmissiveBoost(grp)
        this.markShadowsDirty()
      }
    )

    // Batched static geometry collectors to eliminate hundreds of per-wall and per-streetlamp draw calls
    const streetLightBatch = {
      poleMat: new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8, roughness: 0.3 }),
      baseMat: new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.45 }),
      bulbMat: new THREE.MeshBasicMaterial({ color: 0xfef3c7 }),
      signMat: new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.4 }),
      poleGeos: [] as THREE.BufferGeometry[],
      baseGeos: [] as THREE.BufferGeometry[],
      bulbGeos: [] as THREE.BufferGeometry[],
      signGeos: [] as THREE.BufferGeometry[],
    }
    const wallMatCache = new Map<
      string,
      { wallMat: THREE.MeshStandardMaterial; capMat: THREE.MeshStandardMaterial; frameMat: THREE.MeshStandardMaterial }
    >()
    const wallGeoBatches = new Map<THREE.Material, THREE.BufferGeometry[]>()
    const batchParentMatrix = new THREE.Matrix4()
    const batchLocalMatrix = new THREE.Matrix4()
    const batchWorldMatrix = new THREE.Matrix4()
    const batchQuat = new THREE.Quaternion()
    const batchLocalQuat = new THREE.Quaternion()
    const batchPos = new THREE.Vector3()
    const batchLocalPos = new THREE.Vector3()
    const batchEuler = new THREE.Euler()
    const batchOneScale = new THREE.Vector3(1, 1, 1)
    const getElevationTierOffset = (px: number, pz: number): number => {
      if (!bp.heights || bp.heights.length === 0) return 0
      const gx = Math.floor(px)
      const gz = Math.floor(pz)
      if (gx >= 0 && gx < bp.width && gz >= 0 && gz < bp.depth) {
        const tier = bp.heights[gz * bp.width + gx] || 0
        if (tier > 0) return tier * 0.45
      }
      return 0
    }
    const pushWallGeo = (mat: THREE.Material, geo: THREE.BufferGeometry) => {
      let arr = wallGeoBatches.get(mat)
      if (!arr) {
        arr = []
        wallGeoBatches.set(mat, arr)
      }
      arr.push(geo)
    }

    for (const obs of bp.obstacles || []) {
      if (handledObstacles.has(obs)) continue
      const w = obs.w || 1
      const d = obs.d || 1
      const h = obs.h || OBSTACLE_HEIGHT[obs.type] || 1.5
      const cx = obs.x + w / 2
      const cz = obs.z + d / 2

      if (obs.type === 'tree') {
        const treeGroup = new THREE.Group()
        treeGroup.position.set(cx, 0, cz)

        const isSky = bp.theme === 'sky'
        const isCelestial = bp.theme === 'celestial'
        const isAbyss = bp.theme === 'abyssal'
        const isGlacier = bp.theme === 'glacier'
        const isVolcano = bp.theme === 'volcano'
        const isSwamp = bp.theme === 'swamp'

        // Thematic trunk materials
        const treeTrunkMat = isCelestial
          ? new THREE.MeshStandardMaterial({ color: 0xfffbeb, roughness: 0.3 })
          : isSky
            ? new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 })
            : isAbyss || isVolcano
              ? new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 })
              : isSwamp
                ? new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.85 })
                : woodMat

        // Thematic foliage materials
        const treeFoliageMat = isCelestial
          ? new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.35, metalness: 0.25 })
          : isSky
            ? new THREE.MeshStandardMaterial({ color: 0x7dd3fc, roughness: 0.35 })
            : isAbyss
              ? new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.75 })
              : isVolcano
                ? new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.9 })
                : isSwamp
                  ? new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.85 })
                  : foliageMat

        const trunkH = h * 0.44
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, trunkH, 8), treeTrunkMat)
        trunk.position.y = trunkH / 2 + 0.003
        trunk.castShadow = true

        // Flared root buttresses at base
        for (let r = 0; r < 4; r++) {
          const rAng = (r * Math.PI) / 2 + 0.35
          const root = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 5), treeTrunkMat)
          root.position.set(Math.cos(rAng) * 0.24, 0.14, Math.sin(rAng) * 0.24)
          root.rotation.z = -Math.cos(rAng) * 0.55
          root.rotation.x = Math.sin(rAng) * 0.55
          root.castShadow = true
          treeGroup.add(root)
        }

        // Exposed lateral boughs
        const branchL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.55, 6), treeTrunkMat)
        branchL.position.set(-0.22, trunkH * 0.78, 0.06)
        branchL.rotation.z = 0.65
        const branchR = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.48, 6), treeTrunkMat)
        branchR.position.set(0.20, trunkH * 0.84, -0.08)
        branchR.rotation.z = -0.6

        const canopy1 = new THREE.Mesh(new THREE.ConeGeometry(0.96, h * 0.38, 8), treeFoliageMat)
        canopy1.position.y = trunkH + (h * 0.38) / 2 - 0.05
        canopy1.castShadow = true

        const canopy2 = new THREE.Mesh(new THREE.ConeGeometry(0.74, h * 0.34, 8), treeFoliageMat)
        canopy2.position.y = trunkH + h * 0.26 + (h * 0.34) / 2
        canopy2.castShadow = true

        const canopy3 = new THREE.Mesh(new THREE.ConeGeometry(0.50, h * 0.26, 8), treeFoliageMat)
        canopy3.position.y = trunkH + h * 0.48 + (h * 0.26) / 2
        canopy3.castShadow = true

        // Side foliage puffs on the lateral branches for organic silhouette
        const puffL = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 1), treeFoliageMat)
        puffL.position.set(-0.38, trunkH + 0.08, 0.10)
        puffL.scale.set(1.1, 0.75, 1.0)
        puffL.castShadow = true
        const puffR = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 1), treeFoliageMat)
        puffR.position.set(0.35, trunkH + 0.16, -0.12)
        puffR.scale.set(1.0, 0.75, 1.1)
        puffR.castShadow = true

        treeGroup.add(trunk, branchL, branchR, canopy1, canopy2, canopy3, puffL, puffR)

        // Glacier snow-caps on each canopy tier
        if (isGlacier) {
          const snowMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2 })
          const snowCap1 = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.14, 8), snowMat)
          snowCap1.position.y = canopy1.position.y + (h * 0.38) / 2 + 0.02
          const snowCap2 = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.12, 8), snowMat)
          snowCap2.position.y = canopy2.position.y + (h * 0.34) / 2 + 0.02
          const snowCap3 = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.10, 8), snowMat)
          snowCap3.position.y = canopy3.position.y + (h * 0.26) / 2 + 0.02
          treeGroup.add(snowCap1, snowCap2, snowCap3)
        }

        // Sky & Celestial golden aether fruit / light motes
        if (isSky || isCelestial) {
          const goldAetherMat = new THREE.MeshBasicMaterial({ color: 0xfef08a })
          const mote1 = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), goldAetherMat)
          mote1.position.set(0.35, trunkH + 0.3, 0.25)
          const mote2 = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), goldAetherMat)
          mote2.position.set(-0.30, trunkH + 0.5, -0.20)
          treeGroup.add(mote1, mote2)
        }

        this.obstacleGroup.add(treeGroup)
        continue
      } else if (obs.type === 'pillar' && !obs.wallStyle) {
        const pillarGroup = new THREE.Group()
        pillarGroup.position.set(cx, 0, cz)

        const isSky = bp.theme === 'sky' || bp.theme === 'temple' || bp.theme === 'celestial'
        const isAbyss = bp.theme === 'abyssal' || bp.theme === 'volcano'
        const isSpace = bp.theme === 'space'

        const pilColor = isSky ? 0xf8fafc : isAbyss ? 0x18181b : isSpace ? 0x0f172a : 0x686c75
        const curStoneMat = new THREE.MeshStandardMaterial({
          color: pilColor,
          roughness: isSky ? 0.35 : 0.7,
          metalness: isSpace ? 0.6 : 0.1,
        })
        const accentColor = isSky ? 0xfbbf24 : isAbyss ? 0xef4444 : isSpace ? 0x38bdf8 : 0x94a3b8
        const accentMat = new THREE.MeshStandardMaterial({
          color: accentColor,
          metalness: isSky ? 0.8 : 0.3,
          roughness: 0.3,
          emissive: isAbyss ? 0x7f1d1d : isSpace ? 0x0284c7 : 0x000000,
          emissiveIntensity: 0.5,
        })

        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.3, 0.82), curStoneMat)
        plinth.position.y = 0.15
        plinth.castShadow = true
        plinth.receiveShadow = true

        const shaftH = Math.max(0.5, h - 0.6)
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, shaftH, 10), curStoneMat)
        shaft.position.y = 0.3 + shaftH / 2
        shaft.castShadow = true
        shaft.receiveShadow = true

        const capital = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.3, 0.8), curStoneMat)
        capital.position.y = h - 0.15
        capital.castShadow = true

        // Decorative ring trim band
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 10), accentMat)
        ring.position.y = 0.3 + shaftH / 2
        pillarGroup.add(plinth, shaft, capital, ring)

        // Sky & Celestial levitating sun-crest or space conduit core
        if (isSky) {
          const sunCrest = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfde047 }))
          sunCrest.position.y = h + 0.14
          pillarGroup.add(sunCrest)
        }

        this.obstacleGroup.add(pillarGroup)
        continue
      } else if (obs.type === 'obelisk') {
        // ANCIENT RUNIC MONOLITH / OBELISK
        const obeliskGroup = new THREE.Group()
        obeliskGroup.position.set(cx, 0, cz)

        const isSky = bp.theme === 'sky' || bp.theme === 'celestial'
        const isAbyss = bp.theme === 'abyssal' || bp.theme === 'volcano'
        const isSpace = bp.theme === 'space' || bp.theme === 'astral'
        const isCrypt = bp.theme === 'crypt'

        const obColor = isSky ? 0xf8fafc : isAbyss ? 0x18181b : isSpace ? 0x0f172a : isCrypt ? 0x27272a : 0x475569
        const obMat = new THREE.MeshStandardMaterial({ color: obColor, roughness: 0.5, metalness: isSpace ? 0.6 : 0.2 })

        const runeColor = isSky ? 0xfbbf24 : isAbyss ? 0xef4444 : isSpace ? 0x38bdf8 : isCrypt ? 0x34d399 : 0xa855f7
        const runeMat = new THREE.MeshBasicMaterial({ color: runeColor })

        // Plinth base
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.25, 0.85), obMat)
        plinth.position.y = 0.125
        plinth.castShadow = true
        plinth.receiveShadow = true

        // Tapering 4-sided stone shaft
        const shaftH = h - 0.6
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, shaftH, 4), obMat)
        shaft.position.y = 0.25 + shaftH / 2
        shaft.rotation.y = Math.PI / 4
        shaft.castShadow = true
        shaft.receiveShadow = true

        // Pyramidal apex cap
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.45, 4), runeMat)
        cap.position.y = 0.25 + shaftH + 0.22
        cap.rotation.y = Math.PI / 4
        cap.castShadow = true

        // Glowing runic vertical inlays on 4 faces
        for (let side = 0; side < 4; side++) {
          const ang = (side * Math.PI) / 2
          const runeStripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, shaftH * 0.7, 0.02), runeMat)
          const dist = 0.25
          runeStripe.position.set(Math.sin(ang) * dist, 0.25 + shaftH / 2, Math.cos(ang) * dist)
          runeStripe.rotation.y = ang
          obeliskGroup.add(runeStripe)
        }

        obeliskGroup.add(plinth, shaft, cap)
        if (obs.rot) obeliskGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(obeliskGroup)
        continue
      } else if (obs.type === 'stalagmite') {
        // NATURAL MINERAL / ICE / BASALT STALAGMITES
        const stalGroup = new THREE.Group()
        stalGroup.position.set(cx, 0, cz)

        const isIce = bp.theme === 'glacier'
        const isFire = bp.theme === 'volcano' || bp.theme === 'abyssal'
        const stalColor = isIce ? 0x93c5fd : isFire ? 0x262626 : 0x52525b
        const stalMat = new THREE.MeshStandardMaterial({
          color: stalColor,
          roughness: isIce ? 0.15 : 0.85,
          metalness: isIce ? 0.6 : 0.1,
          transparent: isIce,
          opacity: isIce ? 0.82 : 1.0,
        })

        // Central main spire
        const mainCone = new THREE.Mesh(new THREE.ConeGeometry(0.28, h, 6), stalMat)
        mainCone.position.set(0, h / 2, 0)
        mainCone.rotation.z = 0.06
        mainCone.castShadow = true

        // Secondary smaller side spires
        const side1 = new THREE.Mesh(new THREE.ConeGeometry(0.18, h * 0.62, 5), stalMat)
        side1.position.set(0.22, (h * 0.62) / 2, 0.12)
        side1.rotation.z = -0.18
        side1.castShadow = true

        const side2 = new THREE.Mesh(new THREE.ConeGeometry(0.14, h * 0.45, 5), stalMat)
        side2.position.set(-0.18, (h * 0.45) / 2, -0.14)
        side2.rotation.x = 0.22
        side2.castShadow = true

        stalGroup.add(mainCone, side1, side2)

        if (isFire) {
          const lavaGlow = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.42, 8), new THREE.MeshBasicMaterial({ color: 0xff4500, side: THREE.DoubleSide }))
          lavaGlow.rotation.x = -Math.PI / 2
          lavaGlow.position.y = 0.02
          stalGroup.add(lavaGlow)
        }

        this.obstacleGroup.add(stalGroup)
        continue
      } else if (obs.type === 'mushroom') {
        // GIANT BIOLUMINESCENT FANTASY MUSHROOM CLUSTER
        const shroomGroup = new THREE.Group()
        shroomGroup.position.set(cx, 0, cz)

        const capColor = bp.theme === 'swamp' ? 0x10b981 : bp.theme === 'cavern' ? 0x8b5cf6 : 0x06b6d4
        const stalkMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 })
        const capMat = new THREE.MeshStandardMaterial({ color: capColor, roughness: 0.4 })
        const gillMat = new THREE.MeshBasicMaterial({ color: capColor })

        const offsets = [
          { x: 0, z: 0, s: 1.0, tilt: 0.08 },
          { x: 0.22, z: 0.14, s: 0.68, tilt: -0.25 },
          { x: -0.18, z: -0.16, s: 0.48, tilt: 0.28 },
        ]

        for (const o of offsets) {
          const mH = h * o.s
          const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * o.s, 0.10 * o.s, mH * 0.75, 7), stalkMat)
          stalk.position.set(o.x, (mH * 0.75) / 2, o.z)
          stalk.rotation.z = o.tilt
          stalk.castShadow = true

          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.38 * o.s, 10, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), capMat)
          cap.position.set(o.x, mH * 0.75, o.z)
          cap.castShadow = true

          const gills = new THREE.Mesh(new THREE.CircleGeometry(0.36 * o.s, 10), gillMat)
          gills.position.set(o.x, mH * 0.74, o.z)
          gills.rotation.x = Math.PI / 2

          shroomGroup.add(stalk, cap, gills)
        }

        this.obstacleGroup.add(shroomGroup)
        continue
      } else if (obs.type === 'barricade') {
        // FORTIFIED TACTICAL BARRICADE (Defensive rampart with sharpened stakes)
        const barGroup = new THREE.Group()
        barGroup.position.set(cx, 0, cz)

        const timberMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.7 })
        const ironMat = new THREE.MeshStandardMaterial({ color: 0x27272a, metalness: 0.8, roughness: 0.3 })

        const logTop = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.18, 0.18), timberMat)
        logTop.position.set(0, h * 0.65, 0)
        logTop.castShadow = true
        const logBot = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.18, 0.18), timberMat)
        logBot.position.set(0, h * 0.25, 0)
        logBot.castShadow = true
        barGroup.add(logTop, logBot)

        const stakeCount = 4
        for (let s = 0; s < stakeCount; s++) {
          const sx = -((w * 0.94) / 2) + 0.15 + (s * (w * 0.94 - 0.3)) / (stakeCount - 1)
          const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.07, h * 1.1, 5), timberMat)
          stake.position.set(sx, h * 0.5, 0.08)
          stake.rotation.x = -0.45
          stake.castShadow = true

          const ironTip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.22, 5), ironMat)
          ironTip.position.set(sx, h * 0.95, 0.3)
          ironTip.rotation.x = -0.45
          barGroup.add(stake, ironTip)
        }

        const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, h, 6), timberMat)
        postL.position.set(-((w * 0.94) / 2) + 0.1, h / 2, -0.08)
        const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, h, 6), timberMat)
        postR.position.set((w * 0.94) / 2 - 0.1, h / 2, -0.08)
        barGroup.add(postL, postR)

        if (obs.rot) barGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(barGroup)
        continue
      } else if (obs.type === 'bone_pile') {
        // ANCIENT SKELETAL DRAGON / BEAST REMAINS
        const boneGroup = new THREE.Group()
        boneGroup.position.set(cx, 0, cz)

        const boneMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.65 })
        const darkBoneMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.8 })

        const skull = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.32), boneMat)
        skull.position.set(0.12, 0.12, 0.08)
        skull.rotation.set(0.2, 0.4, 0.1)
        skull.castShadow = true

        const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 4), darkBoneMat)
        hornL.position.set(0.02, 0.24, 0.18)
        hornL.rotation.set(-0.4, 0.2, -0.4)
        const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 4), darkBoneMat)
        hornR.position.set(0.24, 0.22, 0.02)
        hornR.rotation.set(-0.4, 0.2, 0.4)
        boneGroup.add(skull, hornL, hornR)

        for (let r = 0; r < 3; r++) {
          const rib = new THREE.Mesh(new THREE.TorusGeometry(0.28 + r * 0.04, 0.035, 5, 10, Math.PI * 0.75), boneMat)
          rib.position.set(-0.16 + r * 0.10, 0.10, -0.14 + r * 0.08)
          rib.rotation.set(Math.PI / 2, 0.3, r * 0.25)
          rib.castShadow = true
          boneGroup.add(rib)
        }

        const femur = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.48, 5), boneMat)
        femur.position.set(-0.08, 0.03, 0.18)
        femur.rotation.set(0, 0.8, Math.PI / 2)
        boneGroup.add(femur)

        this.obstacleGroup.add(boneGroup)
        continue
      } else if (obs.type === 'tent') {
        // CAMP / EXPLORER CANVAS PAVILION
        const tentGroup = new THREE.Group()
        tentGroup.position.set(cx, 0, cz)

        const canvasMat = new THREE.MeshStandardMaterial({ color: 0xd4c5a9, roughness: 0.9 })
        const leatherMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.7 })

        const tentW = Math.max(w * 0.85, 1.4)
        const tentD = Math.max(d * 0.85, 1.4)

        const roofLeft = new THREE.Mesh(new THREE.PlaneGeometry(tentD, h * 1.05), canvasMat)
        roofLeft.position.set(-tentW * 0.28, h * 0.48, 0)
        roofLeft.rotation.set(0, Math.PI / 2, 0.6)
        roofLeft.castShadow = true

        const roofRight = new THREE.Mesh(new THREE.PlaneGeometry(tentD, h * 1.05), canvasMat)
        roofRight.position.set(tentW * 0.28, h * 0.48, 0)
        roofRight.rotation.set(0, Math.PI / 2, -0.6)
        roofRight.castShadow = true

        const ridgePole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, tentD + 0.2, 5), leatherMat)
        ridgePole.position.set(0, h * 0.92, 0)
        ridgePole.rotation.x = Math.PI / 2

        const entrance = new THREE.Mesh(new THREE.ConeGeometry(tentW * 0.35, h * 0.8, 3), new THREE.MeshBasicMaterial({ color: 0x1c1917 }))
        entrance.position.set(0, (h * 0.8) / 2, tentD * 0.48)
        entrance.rotation.y = Math.PI

        tentGroup.add(roofLeft, roofRight, ridgePole, entrance)
        if (obs.rot) tentGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(tentGroup)
        continue
      } else if (obs.type === 'crystal') {
        const crystalGroup = new THREE.Group()
        crystalGroup.position.set(cx, 0, cz)

        const isSky = bp.theme === 'sky'
        const isCelestial = bp.theme === 'celestial'
        const isAbyss = bp.theme === 'abyssal'
        const isSpace = bp.theme === 'space'
        const isGlacier = bp.theme === 'glacier'
        const isVolcano = bp.theme === 'volcano'
        const isCavern = bp.theme === 'cavern'

        const crystalColor = isCelestial
          ? 0xfbbf24
          : isSky
            ? 0xfde047
            : isAbyss
              ? 0xef4444
              : isSpace
                ? 0x818cf8
                : isGlacier
                  ? 0xbae6fd
                  : isVolcano
                    ? 0xf97316
                    : isCavern
                      ? 0xc084fc
                      : 0x38bdf8

        const crystalEmissive = isCelestial
          ? 0xf59e0b
          : isSky
            ? 0xd97706
            : isAbyss
              ? 0xb91c1c
              : isSpace
                ? 0x4338ca
                : isGlacier
                  ? 0x0284c7
                  : isVolcano
                    ? 0xc2410c
                    : isCavern
                      ? 0x9333ea
                      : 0x0284c7

        const crystalMat = new THREE.MeshStandardMaterial({
          color: crystalColor,
          emissive: crystalEmissive,
          emissiveIntensity: 0.7,
          roughness: 0.15,
          metalness: 0.3,
        })

        const mainSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, h, 6), crystalMat)
        mainSpire.position.set(0, h / 2, 0)
        mainSpire.rotation.z = 0.08
        mainSpire.castShadow = true

        const sub1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.16, h * 0.55, 5), crystalMat)
        sub1.position.set(0.24, (h * 0.55) / 2, 0.12)
        sub1.rotation.z = 0.28
        sub1.castShadow = true

        const sub2 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.14, h * 0.42, 5), crystalMat)
        sub2.position.set(-0.2, (h * 0.42) / 2, -0.15)
        sub2.rotation.x = 0.25
        sub2.castShadow = true

        const baseRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.35), stoneMat)
        baseRock.position.set(0, 0.12, 0)

        crystalGroup.add(baseRock, mainSpire, sub1, sub2)
        this.obstacleGroup.add(crystalGroup)
        continue
      } else if (obs.type === 'water' || obs.type === 'lava' || obs.type === 'space_void') {
        // Rendered seamlessly with coastal shorelines and animated ripples/magma/voids by SurfaceBuilder
        continue
      } else if (obs.type === 'pit') {
        // Hollow carved stone pit bezel leaves the interior open for SurfaceBuilder's abyss_void vortex
        const pitGroup = new THREE.Group()
        pitGroup.position.set(cx, this.getElevationAt(obs.x, obs.z), cz)
        const rimMat = new THREE.MeshStandardMaterial({ color: 0x3a3c42, roughness: 0.85, metalness: 0.1 })
        const barThick = 0.085
        const barH = 0.055
        const topBottomGeo = new THREE.BoxGeometry(w * 0.98, barH, barThick)
        const sideGeo = new THREE.BoxGeometry(barThick, barH, Math.max(0.1, d * 0.98 - barThick * 2))
        const northBar = new THREE.Mesh(topBottomGeo, rimMat)
        northBar.position.set(0, barH / 2, -d * 0.49 + barThick / 2)
        const southBar = new THREE.Mesh(topBottomGeo, rimMat)
        southBar.position.set(0, barH / 2, d * 0.49 - barThick / 2)
        const westBar = new THREE.Mesh(sideGeo, rimMat)
        westBar.position.set(-w * 0.49 + barThick / 2, barH / 2, 0)
        const eastBar = new THREE.Mesh(sideGeo, rimMat)
        eastBar.position.set(w * 0.49 - barThick / 2, barH / 2, 0)
        for (const bar of [northBar, southBar, westBar, eastBar]) {
          bar.castShadow = true
          bar.receiveShadow = true
        }
        pitGroup.add(northBar, southBar, westBar, eastBar)
        this.obstacleGroup.add(pitGroup)
        continue
      } else if (obs.type === 'statue') {
        const statueGroup = new THREE.Group()
        statueGroup.position.set(cx, 0, cz)

        const isCelestial = bp.theme === 'celestial'
        const statueStoneMat = isCelestial ? new THREE.MeshStandardMaterial({ color: 0xfffbeb, roughness: 0.3 }) : stoneMat
        const ped1 = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.25, 0.85), statueStoneMat)
        ped1.position.y = 0.125
        const ped2 = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.25, 0.65), statueStoneMat)
        ped2.position.y = 0.375

        const effigyColor = isCelestial ? 0xfef3c7 : 0x75777e
        const effigyMat = new THREE.MeshStandardMaterial({
          color: effigyColor,
          roughness: isCelestial ? 0.3 : 0.6,
          metalness: isCelestial ? 0.4 : 0.2,
        })
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.65, 0.28), effigyMat)
        torso.position.y = 0.85
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), effigyMat)
        head.position.y = 1.3
        const shield = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.35), effigyMat)
        shield.position.set(-0.28, 0.85, 0.05)
        const sword = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 0.95, 0.14),
          new THREE.MeshStandardMaterial({
            color: isCelestial ? 0xfbbf24 : 0x9498a0,
            metalness: isCelestial ? 0.85 : 0.6,
            roughness: 0.25,
          })
        )
        sword.position.set(0.12, 0.75, 0.16)

        ped1.castShadow = true; ped2.castShadow = true; torso.castShadow = true; head.castShadow = true; shield.castShadow = true; sword.castShadow = true
        statueGroup.add(ped1, ped2, torso, head, shield, sword)

        if (isCelestial) {
          const wingMat = new THREE.MeshStandardMaterial({ color: 0xfde047, side: THREE.DoubleSide })
          const wL = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.45), wingMat)
          wL.position.set(-0.25, 1.05, -0.12)
          wL.rotation.y = Math.PI / 4
          const wR = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.45), wingMat)
          wR.position.set(0.25, 1.05, -0.12)
          wR.rotation.y = -Math.PI / 4
          statueGroup.add(wL, wR)
        }

        if (obs.rot) statueGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(statueGroup)
        continue
      } else if (obs.type === 'sarcophagus') {
        const sarcGroup = new THREE.Group()
        sarcGroup.position.set(cx, 0, cz)

        const tombW = Math.max(w * 0.88, 1.6)
        const tombD = Math.max(d * 0.88, 0.85)

        const baseBox = new THREE.Mesh(new THREE.BoxGeometry(tombW, 0.48, tombD), stoneMat)
        baseBox.position.y = 0.24
        baseBox.castShadow = true
        baseBox.receiveShadow = true

        const lid = new THREE.Mesh(new THREE.BoxGeometry(tombW + 0.06, 0.18, tombD + 0.06), stoneMat)
        lid.position.y = 0.57
        lid.castShadow = true

        const crest = new THREE.Mesh(new THREE.BoxGeometry(tombW * 0.5, 0.05, 0.2), new THREE.MeshStandardMaterial({ color: 0x484b52, roughness: 0.5 }))
        crest.position.y = 0.68
        const crestCross = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, tombD * 0.5), new THREE.MeshStandardMaterial({ color: 0x484b52, roughness: 0.5 }))
        crestCross.position.y = 0.68

        sarcGroup.add(baseBox, lid, crest, crestCross)
        if (obs.rot) sarcGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(sarcGroup)
        continue
      } else if (obs.type === 'archway' && !obs.wallStyle) {
        const archGroup = new THREE.Group()
        archGroup.position.set(cx, 0, cz)

        const isCelestial = bp.theme === 'celestial'
        const ws = obs.wallStyle
        const curArchMat =
          ws === 'timber'
            ? new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.72 })
            : ws === 'marble' || isCelestial
              ? new THREE.MeshStandardMaterial({ color: 0xfffbeb, roughness: 0.3 })
              : ws === 'sandstone'
                ? new THREE.MeshStandardMaterial({ color: 0xd4a359, roughness: 0.8 })
                : ws === 'brick'
                  ? new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.75 })
                  : ws === 'metal'
                    ? new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.75 })
                    : ws === 'obsidian'
                      ? new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.5, metalness: 0.35 })
                      : stoneMat
        const curKeystoneMat =
          ws === 'timber'
            ? new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.65 })
            : ws === 'marble' || isCelestial
              ? new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.8, roughness: 0.2 })
              : ws === 'metal'
                ? new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.5 })
                : stoneMat

        const spanW = Math.max(w, d, 2.0)
        const pillarW = 0.34
        const archH = Math.max(2.1, h)

        const leftPil = new THREE.Mesh(new THREE.BoxGeometry(pillarW, archH, 0.48), curArchMat)
        leftPil.position.set(-spanW / 2 + pillarW / 2, archH / 2, 0)
        leftPil.castShadow = true

        const rightPil = new THREE.Mesh(new THREE.BoxGeometry(pillarW, archH, 0.48), curArchMat)
        rightPil.position.set(spanW / 2 - pillarW / 2, archH / 2, 0)
        rightPil.castShadow = true

        const lintel = new THREE.Mesh(new THREE.BoxGeometry(spanW + 0.08, 0.38, 0.58), curArchMat)
        lintel.position.set(0, archH - 0.19, 0)
        lintel.castShadow = true

        const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 0.66), curKeystoneMat)
        keystone.position.set(0, archH - 0.16, 0)
        keystone.castShadow = true

        archGroup.add(leftPil, rightPil, lintel, keystone)
        if (obs.rot) archGroup.rotation.y = (obs.rot * Math.PI) / 180
        else if (d > w) archGroup.rotation.y = Math.PI / 2
        this.obstacleGroup.add(archGroup)
        continue
      } else if (obs.type === 'barrel' || obs.type === 'oil_barrel' || obs.type === 'water_barrel' || obs.type === 'explosive_barrel') {
        const barrelGroup = new THREE.Group()
        barrelGroup.position.set(cx, 0, cz)

        const isOil = obs.type === 'oil_barrel'
        const isWater = obs.type === 'water_barrel'
        const isExplosive = obs.type === 'explosive_barrel'
        const woodColor = isOil ? 0x1e1b22 : isExplosive ? 0x6b201c : 0x614327
        const hoopColor = isWater ? 0x38bdf8 : isOil ? 0xf59e0b : isExplosive ? 0xef4444 : 0x222328

        const barrelMat = new THREE.MeshStandardMaterial({ color: woodColor, roughness: isOil ? 0.35 : 0.6 })
        const hoopMat = new THREE.MeshStandardMaterial({
          color: hoopColor,
          roughness: 0.35,
          metalness: 0.72,
          ...(isExplosive ? { emissive: 0x7f1d1d, emissiveIntensity: 0.55 } : {}),
        })

        const cask = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.32, h, 10), barrelMat)
        cask.position.y = h / 2 + 0.003
        cask.castShadow = true
        cask.receiveShadow = true

        const hoop1 = new THREE.Mesh(new THREE.CylinderGeometry(0.355, 0.355, 0.06, 10), hoopMat)
        hoop1.position.y = h * 0.28
        const hoop2 = new THREE.Mesh(new THREE.CylinderGeometry(0.355, 0.355, 0.06, 10), hoopMat)
        hoop2.position.y = h * 0.72

        barrelGroup.add(cask, hoop1, hoop2)
        if (isWater || isOil) {
          const cap = new THREE.Mesh(
            new THREE.CircleGeometry(0.31, 10),
            new THREE.MeshStandardMaterial({
              color: isWater ? 0x0ea5e9 : 0x09090b,
              roughness: 0.12,
              metalness: isOil ? 0.5 : 0.1,
            })
          )
          cap.rotation.x = -Math.PI / 2
          cap.position.y = h + 0.006
          barrelGroup.add(cap)
        }
        this.obstacleGroup.add(barrelGroup)
        continue
      } else if (obs.type === 'bookshelf') {
        const shelfGroup = new THREE.Group()
        shelfGroup.position.set(cx, 0, cz)

        const frameMat = new THREE.MeshStandardMaterial({ color: 0x4e331e, roughness: 0.65 })
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.92, h, 0.38), frameMat)
        frame.position.y = h / 2 + 0.003
        frame.castShadow = true
        frame.receiveShadow = true
        shelfGroup.add(frame)

        const bookColors = [0x991b1b, 0x1e40af, 0x065f46, 0xb45309, 0x6b21a8, 0x374151]
        for (let tier = 0; tier < 3; tier++) {
          const shelfY = 0.4 + tier * 0.55
          for (let b = 0; b < 6; b++) {
            const bColor = bookColors[(tier * 6 + b) % bookColors.length]
            const bookMat = new THREE.MeshStandardMaterial({ color: bColor, roughness: 0.5 })
            const book = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.24), bookMat)
            book.position.set(-0.35 + b * 0.14, shelfY, 0.04)
            shelfGroup.add(book)
          }
        }

        if (obs.rot) shelfGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(shelfGroup)
        continue
      } else if (obs.type === 'rubble') {
        const rubbleGroup = new THREE.Group()
        rubbleGroup.position.set(cx, 0, cz)

        const chunks = [
          { size: 0.28, x: -0.18, z: -0.12, y: 0.14, rz: 0.3 },
          { size: 0.22, x: 0.2, z: -0.15, y: 0.11, rx: 0.4 },
          { size: 0.32, x: 0.05, z: 0.18, y: 0.16, ry: 0.5 },
          { size: 0.16, x: -0.22, z: 0.2, y: 0.08, rz: -0.2 },
        ]
        for (const c of chunks) {
          const geo = new THREE.DodecahedronGeometry(c.size)
          const chunk = new THREE.Mesh(geo, stoneMat)
          chunk.position.set(c.x, c.y, c.z)
          if (c.rx) chunk.rotation.x = c.rx
          if (c.ry) chunk.rotation.y = c.ry
          if (c.rz) chunk.rotation.z = c.rz
          chunk.castShadow = true
          chunk.receiveShadow = true
          rubbleGroup.add(chunk)
        }
        this.obstacleGroup.add(rubbleGroup)
        continue
      } else if (obs.type === 'bush') {
        const bushGroup = new THREE.Group()
        bushGroup.position.set(cx, 0, cz)

        const darkLeafMat = new THREE.MeshStandardMaterial({ color: 0x2d5427, roughness: 0.88 })
        const brightLeafMat = new THREE.MeshStandardMaterial({ color: 0x4d7c3f, roughness: 0.82 })
        const berryMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.4 })

        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.10, 0.22, 6), woodMat)
        stem.position.set(0, 0.11, 0)

        const b1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 1), foliageMat)
        b1.position.set(0, 0.32, 0)
        b1.scale.set(1.12, 0.82, 1.08)
        b1.castShadow = true

        const b2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 1), darkLeafMat)
        b2.position.set(0.20, 0.24, 0.14)
        b2.scale.set(1.05, 0.8, 1.0)
        b2.castShadow = true

        const b3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25, 1), brightLeafMat)
        b3.position.set(-0.18, 0.23, -0.12)
        b3.scale.set(1.0, 0.85, 1.08)
        b3.castShadow = true

        const b4 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 1), foliageMat)
        b4.position.set(-0.14, 0.20, 0.18)
        b4.castShadow = true

        // Wildberries / blossoms
        const berry1 = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), berryMat)
        berry1.position.set(0.14, 0.46, 0.18)
        const berry2 = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), berryMat)
        berry2.position.set(-0.16, 0.40, 0.08)
        const berry3 = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), berryMat)
        berry3.position.set(0.05, 0.52, -0.14)

        bushGroup.add(stem, b1, b2, b3, b4, berry1, berry2, berry3)
        this.obstacleGroup.add(bushGroup)
        continue
      } else if (obs.type === 'rock') {
        const rockGroup = new THREE.Group()
        rockGroup.position.set(cx, 0, cz)

        const isIce = bp.theme === 'glacier'
        const isFire = bp.theme === 'volcano' || bp.theme === 'abyssal'
        const isSky = bp.theme === 'sky' || bp.theme === 'celestial'
        const isSpace = bp.theme === 'space'

        const rockColor = isIce
          ? 0x93c5fd
          : isFire
            ? 0x1c1917
            : isSky
              ? 0xf1f5f9
              : isSpace
                ? 0x1e293b
                : 0x686c75

        const curRockMat = new THREE.MeshStandardMaterial({
          color: rockColor,
          roughness: isIce ? 0.2 : 0.85,
          metalness: isSpace ? 0.5 : isIce ? 0.4 : 0.1,
          transparent: isIce,
          opacity: isIce ? 0.85 : 1.0,
        })

        const mainRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42 * Math.min(1.4, h)), curRockMat)
        mainRock.position.set(-0.05, h * 0.36, -0.03)
        mainRock.scale.set(1.12, 0.85, 1.04)
        mainRock.rotation.set(0.2, 0.5, -0.15)
        mainRock.castShadow = true
        mainRock.receiveShadow = true

        const subRock1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26 * Math.min(1.4, h)), curRockMat)
        subRock1.position.set(0.22, h * 0.20, 0.16)
        subRock1.scale.set(1.1, 0.78, 0.95)
        subRock1.rotation.set(-0.3, 0.8, 0.2)
        subRock1.castShadow = true

        const subRock2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18 * Math.min(1.4, h)), curRockMat)
        subRock2.position.set(-0.24, h * 0.14, 0.18)
        subRock2.castShadow = true

        rockGroup.add(mainRock, subRock1, subRock2)

        // Thematic inclusions (lava cracks for fire, stardust crystal for space, gold veins for sky)
        if (isFire) {
          const crack = new THREE.Mesh(new THREE.TorusGeometry(0.32 * h, 0.03, 4, 8), new THREE.MeshBasicMaterial({ color: 0xff4500 }))
          crack.position.y = h * 0.4
          crack.rotation.x = Math.PI / 3
          rockGroup.add(crack)
        } else if (isSpace) {
          const cosmicGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12 * h), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }))
          cosmicGem.position.set(0.2 * h, h * 0.6, 0.15 * h)
          rockGroup.add(cosmicGem)
        } else if (isSky) {
          const goldVein = new THREE.Mesh(new THREE.RingGeometry(0.18 * h, 0.24 * h, 6), new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide }))
          goldVein.position.y = h * 0.5
          goldVein.rotation.x = Math.PI / 4
          rockGroup.add(goldVein)
        }

        this.obstacleGroup.add(rockGroup)
        continue
      } else if (obs.type === 'table') {
        const tableGroup = new THREE.Group()
        tableGroup.position.set(cx, 0, cz)

        const tableW = w * 0.92
        const tableD = d * 0.82
        const tableH = Math.max(0.82, h)
        const longIsX = w >= d
        const oakMat = new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.62 })
        const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x3b2313, roughness: 0.72 })

        const topMesh = new THREE.Mesh(new THREE.BoxGeometry(tableW, 0.09, tableD), oakMat)
        topMesh.position.y = tableH - 0.045
        topMesh.castShadow = true
        topMesh.receiveShadow = true
        tableGroup.add(topMesh)

        const apron = new THREE.Mesh(new THREE.BoxGeometry(tableW * 0.92, 0.08, tableD * 0.88), darkWoodMat)
        apron.position.y = tableH - 0.125
        apron.castShadow = true
        tableGroup.add(apron)

        const legH = tableH - 0.09
        const legX = tableW / 2 - 0.09
        const legZ = tableD / 2 - 0.08
        for (const [lx, lz] of [[-legX, -legZ], [legX, -legZ], [-legX, legZ], [legX, legZ]]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, legH, 6), darkWoodMat)
          leg.position.set(lx, legH / 2, lz)
          leg.castShadow = true
          tableGroup.add(leg)
        }
        const mainStretcher = new THREE.Mesh(
          longIsX ? new THREE.BoxGeometry(legX * 2, 0.05, 0.06) : new THREE.BoxGeometry(0.06, 0.05, legZ * 2),
          darkWoodMat
        )
        mainStretcher.position.set(0, legH * 0.28, 0)
        tableGroup.add(mainStretcher)
        for (const endSign of [-1, 1]) {
          const crossStretcher = new THREE.Mesh(
            longIsX ? new THREE.BoxGeometry(0.05, 0.05, legZ * 2) : new THREE.BoxGeometry(legX * 2, 0.05, 0.05),
            darkWoodMat
          )
          crossStretcher.position.set(longIsX ? endSign * legX : 0, legH * 0.28, longIsX ? 0 : endSign * legZ)
          tableGroup.add(crossStretcher)
        }

        // Integrated wooden tavern benches flanking both long edges
        const includeBenches =
          w >= 2 ||
          d >= 2 ||
          bp.theme === 'tavern' ||
          bp.theme === 'village' ||
          bp.theme === 'ocean' ||
          bp.theme === 'sky'
        if (includeBenches) {
          const longSpan = longIsX ? tableW : tableD
          const shortSpan = longIsX ? tableD : tableW
          const benchLen = longSpan * 0.86
          const benchW = 0.22
          const benchY = 0.44
          const benchOffset = shortSpan * 0.5 + 0.06
          for (const side of [-1, 1]) {
            const seat = new THREE.Mesh(
              longIsX ? new THREE.BoxGeometry(benchLen, 0.05, benchW) : new THREE.BoxGeometry(benchW, 0.05, benchLen),
              oakMat
            )
            seat.position.set(longIsX ? 0 : side * benchOffset, benchY, longIsX ? side * benchOffset : 0)
            seat.castShadow = true
            seat.receiveShadow = true
            tableGroup.add(seat)

            for (const end of [-1, 1]) {
              const bLeg = new THREE.Mesh(new THREE.BoxGeometry(0.06, benchY - 0.02, 0.16), darkWoodMat)
              const endOff = end * (benchLen * 0.36)
              bLeg.position.set(longIsX ? endOff : side * benchOffset, (benchY - 0.02) / 2, longIsX ? side * benchOffset : endOff)
              bLeg.castShadow = true
              tableGroup.add(bLeg)
            }
          }
        }

        // Woven crimson table runner, trencher platter, foaming tankards & lit brass candlestick
        const runnerMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.78 })
        const runner = new THREE.Mesh(
          longIsX ? new THREE.BoxGeometry(tableW * 0.94, 0.015, tableD * 0.34) : new THREE.BoxGeometry(tableW * 0.34, 0.015, tableD * 0.94),
          runnerMat
        )
        runner.position.y = tableH + 0.008
        tableGroup.add(runner)

        const pewterMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.32 })
        const foamMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.6 })
        const tankardCount = Math.max(2, Math.round(Math.max(w, d) * 1.5))
        const longLen = longIsX ? tableW : tableD
        for (let tIdx = 0; tIdx < tankardCount; tIdx++) {
          const frac = tankardCount === 1 ? 0 : tIdx / (tankardCount - 1) - 0.5
          const posAlong = frac * longLen * 0.68
          const sideSign = tIdx % 2 === 0 ? 1 : -1
          const posAcross = sideSign * (longIsX ? tableD * 0.24 : tableW * 0.24)
          const mx = longIsX ? posAlong : posAcross
          const mz = longIsX ? posAcross : posAlong

          const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.14, 8), pewterMat)
          mug.position.set(mx, tableH + 0.07, mz)
          mug.castShadow = true
          const foam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.03, 8), foamMat)
          foam.position.set(mx, tableH + 0.145, mz)
          tableGroup.add(mug, foam)
        }

        // Trencher platter & roast bread beside center
        const trencher = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.03, 10), darkWoodMat)
        trencher.position.set(longIsX ? -longLen * 0.22 : 0.1, tableH + 0.015, longIsX ? 0.1 : -longLen * 0.22)
        const loaf = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ color: 0xc27c38, roughness: 0.8 }))
        loaf.scale.set(1.25, 0.65, 0.9)
        loaf.position.set(trencher.position.x, tableH + 0.055, trencher.position.z)
        tableGroup.add(trencher, loaf)

        // Central brass candlestick with warm flame
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.85, roughness: 0.25 })
        const candleHolder = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.075, 0.08, 8), brassMat)
        candleHolder.position.set(0, tableH + 0.04, 0)
        const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.12, 8), foamMat)
        wax.position.set(0, tableH + 0.14, 0)
        const flame = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }))
        flame.scale.set(0.85, 1.4, 0.85)
        flame.position.set(0, tableH + 0.225, 0)
        tableGroup.add(candleHolder, wax, flame)

        if (obs.rot) tableGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(tableGroup)
        continue
      } else if (obs.type === 'crate') {
        const crateGroup = new THREE.Group()
        crateGroup.position.set(cx, 0, cz)

        const crateBox = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, h, d * 0.88), woodMat)
        crateBox.position.y = h / 2 + 0.003
        crateBox.castShadow = true
        crateBox.receiveShadow = true

        const trimMat = new THREE.MeshStandardMaterial({ color: 0x3d2716, roughness: 0.7 })
        const ironBracketMat = new THREE.MeshStandardMaterial({ color: 0x27272a, metalness: 0.7, roughness: 0.4 })
        const trimTop = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 0.06, d * 0.92), trimMat)
        trimTop.position.y = h - 0.02
        trimTop.castShadow = true
        const trimBot = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 0.06, d * 0.92), trimMat)
        trimBot.position.y = 0.03
        trimBot.castShadow = true

        // Diagonal wooden slats on front/back & iron corner brackets
        const diagF = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.06, 0.03), trimMat)
        diagF.position.set(0, h / 2, d * 0.45)
        diagF.rotation.z = 0.72
        const diagB = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.06, 0.03), trimMat)
        diagB.position.set(0, h / 2, -d * 0.45)
        diagB.rotation.z = -0.72
        const lockHasps = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, d * 0.93), ironBracketMat)
        lockHasps.position.set(0, h - 0.06, 0)

        crateGroup.add(crateBox, trimTop, trimBot, diagF, diagB, lockHasps)
        this.obstacleGroup.add(crateGroup)
        continue
      } else if (obs.type === 'stairs') {
        // Auto-oriented 5-step sculpted staircases are built inside TerrainBuilder.buildElevation
        continue
      } else if (obs.type === 'sci_fi_console') {
        // SCI-FI HOLOGRAPHIC STARSHIP TERMINAL / BRIDGE CONSOLE
        const conGroup = new THREE.Group()
        conGroup.position.set(cx, 0, cz)

        const metalMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.85 })
        const screenMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.88, side: THREE.DoubleSide })
        const subScreenMat = new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
        const lightMat = new THREE.MeshBasicMaterial({ color: 0x22c55e })

        // Pedestal console body
        const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, h * 0.75, d * 0.62), metalMat)
        body.position.y = (h * 0.75) / 2
        body.castShadow = true
        body.receiveShadow = true

        // Slanted keyboard / control console top
        const controlBed = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.08, d * 0.45), metalMat)
        controlBed.position.set(0, h * 0.75 + 0.02, 0.06)
        controlBed.rotation.x = -0.3
        controlBed.castShadow = true

        // Primary holographic HUD display
        const hud1 = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.45, h * 0.35), screenMat)
        hud1.position.set(-w * 0.18, h * 0.95, -0.05)
        hud1.rotation.x = -0.15

        // Secondary auxiliary display
        const hud2 = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.32, h * 0.28), subScreenMat)
        hud2.position.set(w * 0.22, h * 0.90, -0.05)
        hud2.rotation.set(-0.15, -0.2, 0)

        // Status indicator LEDs
        const led1 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), lightMat)
        led1.position.set(-w * 0.32, h * 0.80, 0.18)
        const led2 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), new THREE.MeshBasicMaterial({ color: 0xef4444 }))
        led2.position.set(-w * 0.26, h * 0.80, 0.18)

        conGroup.add(body, controlBed, hud1, hud2, led1, led2)
        if (obs.rot) conGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(conGroup)
        continue
      } else if (obs.type === 'warp_core') {
        // STARSHIP HYPERDRIVE WARP CORE / FUSION REACTOR
        const warpGroup = new THREE.Group()
        warpGroup.position.set(cx, 0, cz)

        const coreHullMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.8 })
        const plasmaMat = new THREE.MeshBasicMaterial({ color: bp.theme === 'astral' ? 0xc084fc : 0x38bdf8 })
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.35, roughness: 0.1 })
        const ringMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.9, roughness: 0.2 })

        // Lower reactor base plinth
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.35, 10), coreHullMat)
        base.position.y = 0.175
        base.castShadow = true

        // Upper containment cap
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.55, 0.35, 10), coreHullMat)
        cap.position.y = h - 0.175
        cap.castShadow = true

        // Transparent containment cylinder
        const cylH = Math.max(0.6, h - 0.7)
        const containment = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, cylH, 12), glassMat)
        containment.position.y = 0.35 + cylH / 2

        // Pulsing plasma beam core
        const plasma = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, cylH, 8), plasmaMat)
        plasma.position.y = 0.35 + cylH / 2

        // Magnetic containment rings
        for (let r = 0; r < 3; r++) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 6, 16), ringMat)
          ring.rotation.x = Math.PI / 2
          ring.position.y = 0.35 + (cylH * (r + 1)) / 4
          warpGroup.add(ring)
        }

        warpGroup.add(base, cap, containment, plasma)
        this.obstacleGroup.add(warpGroup)
        continue
      } else if (obs.type === 'cryo_pod') {
        // CRYO STASIS CAPSULE / HYBERSLEEP CHAMBER
        const cryoGroup = new THREE.Group()
        cryoGroup.position.set(cx, 0, cz)

        const podMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.7 })
        const frostGlass = new THREE.MeshStandardMaterial({ color: 0xa5f3fc, transparent: true, opacity: 0.55, roughness: 0.15 })
        const bioGlow = new THREE.MeshBasicMaterial({ color: 0x06b6d4 })

        // Rear chassis
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.65, h, 0.40), podMat)
        chassis.position.set(0, h / 2, -0.15)
        chassis.castShadow = true

        // Base stand
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.22, 0.78), podMat)
        base.position.y = 0.11

        // Frosted curved stasis glass
        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, h * 0.72, 10, 1, false, 0, Math.PI), frostGlass)
        glass.position.set(0, h * 0.52, 0.05)
        glass.rotation.y = -Math.PI / 2

        // Interior occupant silhouette
        const figure = new THREE.Mesh(new THREE.BoxGeometry(0.24, h * 0.58, 0.18), new THREE.MeshBasicMaterial({ color: 0x0f172a }))
        figure.position.set(0, h * 0.5, -0.05)

        // Status light strip
        const statusStrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, h * 0.65, 0.02), bioGlow)
        statusStrip.position.set(-0.30, h * 0.5, 0.16)

        cryoGroup.add(chassis, base, glass, figure, statusStrip)
        if (obs.rot) cryoGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(cryoGroup)
        continue
      } else if (obs.type === 'conduit_pipe') {
        // INDUSTRIAL POWER / PLASMA CONDUIT PIPING
        const condGroup = new THREE.Group()
        condGroup.position.set(cx, 0, cz)

        const pipeMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.8 })
        const energySeam = new THREE.MeshBasicMaterial({ color: bp.theme === 'space' ? 0x06b6d4 : 0x38bdf8 })

        // Primary pipe
        const pipe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, w * 0.94, 8), pipeMat)
        pipe1.rotation.z = Math.PI / 2
        pipe1.position.set(0, 0.12, -0.10)
        pipe1.castShadow = true

        // Secondary parallel pipe
        const pipe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, w * 0.94, 8), pipeMat)
        pipe2.rotation.z = Math.PI / 2
        pipe2.position.set(0, 0.09, 0.12)
        pipe2.castShadow = true

        // Glowing power line along pipe1
        const line = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.03, 0.02), energySeam)
        line.position.set(0, 0.24, -0.10)

        // Flange couplings
        for (const fx of [-w * 0.3, w * 0.3]) {
          const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 8), pipeMat)
          flange.rotation.z = Math.PI / 2
          flange.position.set(fx, 0.12, -0.10)
          condGroup.add(flange)
        }

        condGroup.add(pipe1, pipe2, line)
        if (obs.rot) condGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(condGroup)
        continue
      } else if (obs.type === 'airlock_door') {
        // HEAVY HYDRAULIC STARSHIP BULKHEAD AIRLOCK
        const airlockGroup = new THREE.Group()
        airlockGroup.position.set(cx, 0, cz)

        const frameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.85 })
        const doorMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.6 })
        const hazardMat = new THREE.MeshBasicMaterial({ color: 0xeab308 })
        const lightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 })

        // Outer portal arch frame
        const frame = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, h, 0.32), frameMat)
        frame.position.y = h / 2
        frame.castShadow = true

        // Inner heavy blast door
        const door = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, h * 0.92, 0.18), doorMat)
        door.position.set(0, h / 2, 0)
        door.castShadow = true

        // Hazard stripe band
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.14, 0.20), hazardMat)
        stripe.position.set(0, h * 0.45, 0)

        // Manual locking wheel
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 12), hazardMat)
        wheel.position.set(0, h * 0.5, 0.11)

        // Status warning beacon
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), lightMat)
        beacon.position.set(0, h * 0.92, 0.16)

        airlockGroup.add(frame, door, stripe, wheel, beacon)
        if (obs.rot) airlockGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(airlockGroup)
        continue
      } else if (obs.type === 'ship_mast') {
        // FULL-RIGGED TALL SHIP / SKYSHIP MAST WITH WIDE YARDARMS & BILLOWING 3D SAILS
        const isSkyVessel = bp.theme === 'sky' || bp.theme === 'steampunk' || bp.theme === 'astral'
        const mastGroup = new THREE.Group()
        mastGroup.position.set(cx, 0, cz)

        const mastH = Math.max(5.4, h) * (isSkyVessel ? 1.08 : 1.0)
        const timberMat = new THREE.MeshStandardMaterial({
          color: isSkyVessel ? 0x6b3a17 : 0x543217,
          roughness: isSkyVessel ? 0.62 : 0.74,
          metalness: isSkyVessel ? 0.12 : 0.04,
        })
        const hardwareMat = new THREE.MeshStandardMaterial({
          color: isSkyVessel ? 0xeab308 : 0x27272a,
          metalness: 0.84,
          roughness: isSkyVessel ? 0.28 : 0.42,
        })
        const sailMat = new THREE.MeshStandardMaterial({
          color: isSkyVessel ? 0xfef3c7 : 0xfbf7ee,
          roughness: 0.78,
          metalness: 0.03,
          side: THREE.DoubleSide,
        })
        const ropeMat = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.9 })
        const pennantMat = new THREE.MeshStandardMaterial({
          color: isSkyVessel ? 0xd97706 : 0xb91c1c,
          roughness: 0.65,
          side: THREE.DoubleSide,
        })

        const createBillowingSail = (sailW: number, sailH: number, bellyDepth: number, mat: THREE.Material) => {
          const geo = new THREE.PlaneGeometry(sailW, sailH, 10, 6)
          const posAttr = geo.attributes.position
          const uvAttr = geo.attributes.uv
          for (let vi = 0; vi < posAttr.count; vi++) {
            const u = uvAttr.getX(vi)
            const v = uvAttr.getY(vi)
            const camber = Math.sin(u * Math.PI) * (0.35 + 0.65 * Math.sin(v * Math.PI)) * bellyDepth
            posAttr.setZ(vi, posAttr.getZ(vi) - camber)
          }
          geo.computeVertexNormals()
          const sailMesh = new THREE.Mesh(geo, mat)
          sailMesh.castShadow = true
          sailMesh.receiveShadow = true
          return sailMesh
        }

        // Base mast coat, fife rail & coiled hemp rope (y = 0..0.52)
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.28, 10), hardwareMat)
        collar.position.y = 0.14
        collar.castShadow = true
        const fifeRail = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.08, 0.14), timberMat)
        fifeRail.position.set(0, 0.50, 0.30)
        fifeRail.castShadow = true
        mastGroup.add(collar, fifeRail)
        for (const px of [-0.42, 0.42]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.52, 6), timberMat)
          post.position.set(px, 0.26, 0.30)
          mastGroup.add(post)
        }
        for (const pinX of [-0.28, -0.1, 0.1, 0.28]) {
          const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.18, 5), timberMat)
          pin.position.set(pinX, 0.52, 0.30)
          mastGroup.add(pin)
        }
        const ropeCoil = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 6, 14), ropeMat)
        ropeCoil.rotation.x = Math.PI / 2
        ropeCoil.position.set(0, 0.055, 0)
        mastGroup.add(ropeCoil)

        // Main tapered mast spar + iron/brass hoops every ~0.9 units
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.30, mastH, 12), timberMat)
        mast.position.y = mastH / 2
        mast.castShadow = true
        mastGroup.add(mast)
        for (let hy = 0.9; hy < mastH - 0.3; hy += 0.9) {
          const frac = hy / mastH
          const hoopRad = 0.30 * (1 - frac) + 0.14 * frac + 0.015
          const hoop = new THREE.Mesh(new THREE.TorusGeometry(hoopRad, 0.022, 5, 12), hardwareMat)
          hoop.rotation.x = Math.PI / 2
          hoop.position.y = hy
          mastGroup.add(hoop)
        }

        // Crow's nest lookout basket high above miniatures
        const nestY = mastH * 0.66
        const nestBasket = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.52, 0.44, 10, 1, true), timberMat)
        nestBasket.position.y = nestY
        nestBasket.castShadow = true
        const nestFloor = new THREE.Mesh(new THREE.CircleGeometry(0.52, 10), timberMat)
        nestFloor.rotation.x = -Math.PI / 2
        nestFloor.position.y = nestY - 0.20
        const nestRim = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.04, 6, 14), hardwareMat)
        nestRim.rotation.x = Math.PI / 2
        nestRim.position.y = nestY + 0.22
        mastGroup.add(nestBasket, nestFloor, nestRim)

        // Three wide beam-spanning yardarms kept above y = 2.2 so miniatures remain unobstructed
        const yardSpecs = [
          { width: 4.6, y: mastH * 0.44, rad: 0.085 },
          { width: 3.6, y: mastH * 0.70, rad: 0.070 },
          { width: 2.5, y: mastH * 0.92, rad: 0.055 },
        ]
        for (const ys of yardSpecs) {
          const yardMat = isSkyVessel ? hardwareMat : timberMat
          const yard = new THREE.Mesh(new THREE.CylinderGeometry(ys.rad * 0.72, ys.rad, ys.width, 8), yardMat)
          yard.rotation.z = Math.PI / 2
          yard.position.set(0, ys.y, -0.08)
          yard.castShadow = true
          mastGroup.add(yard)
        }

        // Grand multi-tier wind-bellied 3D canvas sails (kept above y = 2.2)
        const mainCourseSail = createBillowingSail(4.3, mastH * 0.24, 0.52, sailMat)
        mainCourseSail.position.set(0, mastH * 0.55, -0.18)
        const topSail = createBillowingSail(3.35, mastH * 0.20, 0.42, sailMat)
        topSail.position.set(0, mastH * 0.81, -0.15)
        mastGroup.add(mainCourseSail, topSail)

        // Skyship signature aether gimbal lantern & lateral wind-vane wing sails
        if (isSkyVessel) {
          const beaconMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0ea5e9,
            emissiveIntensity: 1.5,
            roughness: 0.2,
          })
          const gimbalRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 6, 18), hardwareMat)
          gimbalRing.position.y = mastH * 0.40
          gimbalRing.rotation.x = 0.35
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), beaconMat)
          beacon.position.y = mastH * 0.40
          mastGroup.add(gimbalRing, beacon)

          for (const side of [-1, 1]) {
            const wingSail = createBillowingSail(1.45, mastH * 0.28, 0.28, sailMat)
            wingSail.position.set(side * 1.15, mastH * 0.58, 0.04)
            wingSail.rotation.y = side * 0.42
            wingSail.rotation.z = side * -0.18
            mastGroup.add(wingSail)
          }
        }

        // Standing rigging shrouds & horizontal ratline rungs
        for (const side of [-1, 1]) {
          const startPt = new THREE.Vector3(side * 0.85, 0.35, 0)
          const endPt = new THREE.Vector3(side * 0.24, nestY, 0)
          const shroudVec = new THREE.Vector3().subVectors(endPt, startPt)
          const shroudLen = shroudVec.length()
          const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, shroudLen, 5), ropeMat)
          shroud.position.copy(startPt).addScaledVector(shroudVec, 0.5)
          shroud.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), shroudVec.normalize())
          mastGroup.add(shroud)

          // Forestay & backstay bracing lines
          const stayZ = side * 1.1
          const stayVec = new THREE.Vector3(0, mastH * 0.88 - 0.55, -stayZ)
          const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, stayVec.length(), 4), ropeMat)
          stay.position.set(0, 0.55 + stayVec.y * 0.5, stayZ * 0.5)
          stay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), stayVec.normalize())
          mastGroup.add(stay)
        }
        // Horizontal ratlines across shrouds
        const ratCount = 5
        for (let r = 1; r <= ratCount; r++) {
          const t = r / (ratCount + 1)
          const ry = 0.35 + (nestY - 0.35) * t
          const spanX = (0.85 * (1 - t) + 0.24 * t) * 2
          const ratline = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, spanX, 4), ropeMat)
          ratline.rotation.z = Math.PI / 2
          ratline.position.set(0, ry, 0)
          mastGroup.add(ratline)
        }

        // Flowing masthead swallowtail pennant
        const pennant = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.3, 4), pennantMat)
        pennant.rotation.z = -Math.PI / 2
        pennant.position.set(0.65, mastH + 0.08, 0)
        mastGroup.add(pennant)

        if (obs.rot) mastGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(mastGroup)
        continue
      } else if (obs.type === 'ship_wheel') {
        // SHIP HELM & STEERING WHEEL
        const wheelGroup = new THREE.Group()
        wheelGroup.position.set(cx, 0, cz)

        const mahogMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.6 })
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.85, roughness: 0.25 })

        // Rudder binnacle pedestal
        const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.85, 0.36), mahogMat)
        pedestal.position.y = 0.85 / 2
        pedestal.castShadow = true

        // Brass compass binnacle atop pedestal
        const binnacle = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.16, 8), brassMat)
        binnacle.position.set(0, 0.85 + 0.08, -0.06)

        // Ship's wheel outer rim
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.038, 6, 16), mahogMat)
        rim.position.set(0, 0.95, 0.16)

        // Brass central hub
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 8), brassMat)
        hub.rotation.x = Math.PI / 2
        hub.position.set(0, 0.95, 0.16)

        // 8 spokes with handle pegs
        for (let sp = 0; sp < 4; sp++) {
          const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.98, 6), mahogMat)
          spoke.rotation.z = (sp * Math.PI) / 4
          spoke.position.set(0, 0.95, 0.16)
          wheelGroup.add(spoke)
        }

        wheelGroup.add(pedestal, binnacle, rim, hub)
        if (obs.rot) wheelGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(wheelGroup)
        continue
      } else if (obs.type === 'cannon') {
        const cannonGroup = new THREE.Group()
        cannonGroup.position.set(cx, 0, cz)

        if (bp.theme === 'space' || bp.theme === 'astral') {
          // STARSHIP BROADSIDE TWIN-BARREL PLASMA TURRET BATTERY
          const turretBaseMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.25 })
          const turretArmorMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 })
          const plasmaMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x06b6d4,
            emissiveIntensity: 1.4,
            roughness: 0.1,
          })

          // Armored swiveling deck mount ring
          const mountRing = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.18, 12), turretBaseMat)
          mountRing.position.y = 0.09
          mountRing.castShadow = true

          // Rotating turret housing
          const housing = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 0.62), turretArmorMat)
          housing.position.set(0, 0.34, -0.04)
          housing.castShadow = true

          // Glowing rear plasma capacitor core
          const core = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.42, 8), plasmaMat)
          core.rotation.z = Math.PI / 2
          core.position.set(0, 0.36, -0.26)

          // Dual twin-linked heavy plasma barrels
          const barrelGeo = new THREE.CylinderGeometry(0.065, 0.085, 1.15, 8)
          const barrelL = new THREE.Mesh(barrelGeo, turretBaseMat)
          barrelL.rotation.x = Math.PI / 2 - 0.08
          barrelL.position.set(-0.15, 0.38, 0.32)
          barrelL.castShadow = true

          const barrelR = new THREE.Mesh(barrelGeo, turretBaseMat)
          barrelR.rotation.x = Math.PI / 2 - 0.08
          barrelR.position.set(0.15, 0.38, 0.32)
          barrelR.castShadow = true

          // Glowing cyan plasma muzzle coils
          const coilGeo = new THREE.TorusGeometry(0.075, 0.02, 6, 12)
          const coilL = new THREE.Mesh(coilGeo, plasmaMat)
          coilL.position.set(-0.15, 0.42, 0.78)
          const coilR = new THREE.Mesh(coilGeo, plasmaMat)
          coilR.position.set(0.15, 0.42, 0.78)

          cannonGroup.add(mountRing, housing, core, barrelL, barrelR, coilL, coilR)
        } else {
          // NAVAL CANNON ON ROLLING WOODEN CARRIAGE / SKY CANNON
          const isSky = bp.theme === 'sky'
          const ironMat = new THREE.MeshStandardMaterial({
            color: isSky ? 0xd97706 : 0x18181b,
            metalness: 0.85,
            roughness: 0.3,
          })
          const woodCarriageMat = new THREE.MeshStandardMaterial({
            color: isSky ? 0x92400e : 0x78350f,
            roughness: isSky ? 0.5 : 0.7,
          })

          // Carriage bed
          const bed = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.75), woodCarriageMat)
          bed.position.y = 0.28
          bed.castShadow = true

          // 4 carriage wheels
          const wheelGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.08, 8)
          const wheelFL = new THREE.Mesh(wheelGeo, ironMat); wheelFL.rotation.z = Math.PI / 2; wheelFL.position.set(-0.30, 0.12, 0.22)
          const wheelFR = new THREE.Mesh(wheelGeo, ironMat); wheelFR.rotation.z = Math.PI / 2; wheelFR.position.set(0.30, 0.12, 0.22)
          const wheelBL = new THREE.Mesh(wheelGeo, ironMat); wheelBL.rotation.z = Math.PI / 2; wheelBL.position.set(-0.30, 0.12, -0.22)
          const wheelBR = new THREE.Mesh(wheelGeo, ironMat); wheelBR.rotation.z = Math.PI / 2; wheelBR.position.set(0.30, 0.12, -0.22)

          // Cannon barrel (tapered cylinder angled slightly upward)
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.18, 1.25, 10), ironMat)
          barrel.rotation.x = Math.PI / 2 - 0.12
          barrel.position.set(0, 0.48, 0.08)
          barrel.castShadow = true

          // Cascabel knob at breech
          const knob = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), ironMat)
          knob.position.set(0, 0.42, -0.56)

          cannonGroup.add(bed, wheelFL, wheelFR, wheelBL, wheelBR, barrel, knob)
        }
        if (obs.rot) cannonGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(cannonGroup)
        continue
      } else if (obs.type === 'cargo_net') {
        // CLUSTERED SEA CARGO, RUM CASKS & COILED ROPES UNDER CARGO NETTING
        const netGroup = new THREE.Group()
        netGroup.position.set(cx, 0, cz)

        const boxMat = new THREE.MeshStandardMaterial({ color: 0x5c3d24, roughness: 0.7 })
        const caskMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.65 })
        const ropeMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.9 })

        // Sea chest
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.48), boxMat)
        chest.position.set(-0.16, 0.21, -0.12)
        chest.castShadow = true

        // Small supply crate
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.32, 0.38), boxMat)
        crate.position.set(0.24, 0.16, -0.15)
        crate.castShadow = true

        // Rum barrel
        const cask = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.52, 8), caskMat)
        cask.position.set(0.18, 0.26, 0.18)
        cask.castShadow = true

        // Coiled hawser rope on deck
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.07, 6, 12), ropeMat)
        coil.rotation.x = Math.PI / 2
        coil.position.set(-0.20, 0.07, 0.22)

        // Braided cargo net overlay strands
        for (let s = 0; s < 4; s++) {
          const strand = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.95, 4), ropeMat)
          strand.rotation.z = 0.5
          strand.position.set(-0.2 + s * 0.14, 0.38, 0)
          netGroup.add(strand)
        }

        netGroup.add(chest, crate, cask, coil)
        this.obstacleGroup.add(netGroup)
        continue
      } else if (obs.type === 'ship_anchor') {
        // HEAVY WROUGHT-IRON ADMIRALTY ANCHOR & CHAINS
        const anchorGroup = new THREE.Group()
        anchorGroup.position.set(cx, 0, cz)

        const ironMat = new THREE.MeshStandardMaterial({ color: 0x1f242d, metalness: 0.8, roughness: 0.4 })
        const stockWood = new THREE.MeshStandardMaterial({ color: 0x3d2716, roughness: 0.7 })

        // Anchor shank tilted back
        const shank = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.15, 0.10), ironMat)
        shank.position.set(0, 0.55, 0)
        shank.rotation.x = 0.25
        shank.castShadow = true

        // Top crossbar stock
        const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.85, 6), stockWood)
        stock.rotation.z = Math.PI / 2
        stock.position.set(0, 0.98, -0.12)

        // Shackle ring atop shank
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 6, 12), ironMat)
        ring.position.set(0, 1.15, -0.16)

        // Curved bottom anchor flukes
        const flukes = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.06, 6, 12, Math.PI), ironMat)
        flukes.rotation.x = -Math.PI / 2 + 0.25
        flukes.position.set(0, 0.12, 0.14)

        // Fluke tips
        const tipL = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 4), ironMat)
        tipL.position.set(-0.40, 0.18, 0.14); tipL.rotation.z = -0.5
        const tipR = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 4), ironMat)
        tipR.position.set(0.40, 0.18, 0.14); tipR.rotation.z = 0.5

        anchorGroup.add(shank, stock, ring, flukes, tipL, tipR)
        if (obs.rot) anchorGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(anchorGroup)
        continue
      } else if (obs.type === 'ship_railing') {
        const railGroup = new THREE.Group()
        railGroup.position.set(cx, 0, cz)

        if (bp.theme === 'space' || bp.theme === 'astral') {
          // STARSHIP ARMORED HULL BULWARK & CYAN FORCEFIELD RAILING
          // -Z face: Solid armored starmetal hull bulkhead plate facing deep space vacuum
          // +Z face: Glowing cyan plasma containment barrier bars & posts facing inboard deck
          const hullMetalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.3 })
          const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.25 })
          const forcefieldMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x06b6d4,
            emissiveIntensity: 1.2,
            transparent: true,
            opacity: 0.85,
          })

          // Heavy lower hull curb
          const botCurb = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.16, 0.22), darkTrimMat)
          botCurb.position.set(0, 0.08, 0)
          botCurb.castShadow = true

          // Top armored cap rail
          const topCap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.08, 0.20), hullMetalMat)
          topCap.position.set(0, h * 0.92, 0)
          topCap.castShadow = true

          // Solid outer hull armor plate facing space vacuum (-Z)
          const outerArmor = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, h * 0.68, 0.05), darkTrimMat)
          outerArmor.position.set(0, h * 0.48, -0.06)
          outerArmor.castShadow = true

          // Outer hull cyan indicator seam strip
          const seamMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          const seam = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.02, 0.01), seamMat)
          seam.position.set(0, h * 0.48, -0.088)

          // Glowing cyan plasma containment barrier bars facing inboard (+Z)
          const barUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, w * 0.92, 8), forcefieldMat)
          barUpper.rotation.z = Math.PI / 2
          barUpper.position.set(0, h * 0.66, 0.02)

          const barLower = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, w * 0.92, 8), forcefieldMat)
          barLower.rotation.z = Math.PI / 2
          barLower.position.set(0, h * 0.38, 0.02)

          // Vertical titanium stanchion posts facing inboard (+Z)
          for (let b = 0; b < 3; b++) {
            const bx = -w * 0.38 + (b * (w * 0.76)) / 2
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.88, 0.14), hullMetalMat)
            post.position.set(bx, h * 0.48, 0.02)
            post.castShadow = true
            railGroup.add(post)
          }

          railGroup.add(botCurb, topCap, outerArmor, seam, barUpper, barLower)
        } else {
          // SHIP DECK BULWARK / GUNWALE RAILING (Oak & Brass Seafarer or Varnished Mahogany & Gilded Skyship Railing)
          const isSky = bp.theme === 'sky'
          const timberMat = new THREE.MeshStandardMaterial({
            color: isSky ? 0x78350f : 0x543217,
            roughness: isSky ? 0.45 : 0.65,
          })
          const brassMat = new THREE.MeshStandardMaterial({
            color: isSky ? 0xfbbf24 : 0xd97706,
            metalness: 0.85,
            roughness: 0.25,
          })

          // Top cap handrail
          const topRail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.09, 0.18), timberMat)
          topRail.position.set(0, h * 0.92, 0)
          topRail.castShadow = true

          // Bottom base rail
          const botRail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.08, 0.14), timberMat)
          botRail.position.set(0, 0.06, 0)
          botRail.castShadow = true

          // Vertical turned balusters
          for (let b = 0; b < 4; b++) {
            const bx = -w * 0.38 + (b * (w * 0.76)) / 3
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, h * 0.82, 6), timberMat)
            post.position.set(bx, h * 0.48, 0)
            post.castShadow = true
            railGroup.add(post)
          }

          // Belaying pins on rail
          const pin1 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6), brassMat)
          pin1.position.set(-w * 0.15, h * 0.95, 0.08)
          const pin2 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6), brassMat)
          pin2.position.set(w * 0.15, h * 0.95, 0.08)

          railGroup.add(topRail, botRail, pin1, pin2)
        }
        if (obs.rot) railGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(railGroup)
        continue
      } else if (obs.type === 'magma_vent') {
        // ACTIVE VOLCANIC BASALT FUMAROLE CONE & MOLTEN CORE
        const ventGroup = new THREE.Group()
        ventGroup.position.set(cx, 0, cz)

        const basaltMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.9 })
        const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff4500 })
        const glowHeat = new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.6 })

        // Craggy volcanic cone
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.62, h, 7), basaltMat)
        cone.position.y = h / 2
        cone.castShadow = true

        // Boiling magma caldera pool at top
        const magmaPool = new THREE.Mesh(new THREE.CircleGeometry(0.30, 8), lavaMat)
        magmaPool.rotation.x = -Math.PI / 2
        magmaPool.position.y = h + 0.01

        // Floating thermal convection ring
        const heatRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 6, 12), glowHeat)
        heatRing.rotation.x = Math.PI / 2
        heatRing.position.y = h + 0.12

        // Basalt crag skirt rocks
        for (let r = 0; r < 4; r++) {
          const ang = (r * Math.PI) / 2
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24), basaltMat)
          rock.position.set(Math.cos(ang) * 0.48, 0.10, Math.sin(ang) * 0.48)
          ventGroup.add(rock)
        }

        ventGroup.add(cone, magmaPool, heatRing)
        this.obstacleGroup.add(ventGroup)
        continue
      } else if (obs.type === 'obsidian_spire') {
        // JAGGED OBSIDIAN GLASS NEEDLE & CRACKED BASALT SPIRE
        const spireGroup = new THREE.Group()
        spireGroup.position.set(cx, 0, cz)

        const obsidMat = new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.15, metalness: 0.85 })
        const magmaVein = new THREE.MeshBasicMaterial({ color: 0xef4444 })

        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.32, h, 5), obsidMat)
        spire.position.set(0, h / 2, 0)
        spire.rotation.z = 0.08
        spire.castShadow = true

        const subSpire = new THREE.Mesh(new THREE.ConeGeometry(0.20, h * 0.6, 5), obsidMat)
        subSpire.position.set(0.24, (h * 0.6) / 2, 0.12)
        subSpire.rotation.z = -0.22

        const vein = new THREE.Mesh(new THREE.BoxGeometry(0.04, h * 0.7, 0.04), magmaVein)
        vein.position.set(0.08, h * 0.45, 0.14)

        spireGroup.add(spire, subSpire, vein)
        this.obstacleGroup.add(spireGroup)
        continue
      } else if (obs.type === 'ice_crevasse') {
        // DEEP FRACTURED GLACIAL TRENCH & ICICLES
        const crevGroup = new THREE.Group()
        crevGroup.position.set(cx, 0, cz)

        const iceVoid = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.25, d * 0.94), new THREE.MeshBasicMaterial({ color: 0x082f49 }))
        iceVoid.position.y = -0.10

        const rimMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.2, metalness: 0.4 })
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, 0.06, d * 0.98), rimMat)
        rim.position.y = 0.03
        rim.receiveShadow = true

        // Icicles hanging along the trench
        const icicleMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.1, transparent: true, opacity: 0.8 })
        for (let ic = 0; ic < 4; ic++) {
          const icicle = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 4), icicleMat)
          icicle.rotation.x = Math.PI
          icicle.position.set(-w * 0.3 + ic * (w * 0.2), -0.02, d * 0.35)
          crevGroup.add(icicle)
        }

        crevGroup.add(iceVoid, rim)
        this.obstacleGroup.add(crevGroup)
        continue
      } else if (obs.type === 'frozen_relic') {
        // PREHISTORIC RELIC / RUNE BLADE ENCASED IN GLACIAL ICE
        const relicGroup = new THREE.Group()
        relicGroup.position.set(cx, 0, cz)

        const iceBlockMat = new THREE.MeshStandardMaterial({ color: 0xa5f3fc, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.72 })
        const swordMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.9, roughness: 0.2 })

        // Translucent ice monolith
        const ice = new THREE.Mesh(new THREE.BoxGeometry(0.72, h, 0.72), iceBlockMat)
        ice.position.y = h / 2
        ice.castShadow = true

        // Ancient frost sword encased inside
        const relicSword = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.75, 0.20), swordMat)
        relicSword.position.set(0, h * 0.48, 0)

        const glowCore = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }))
        glowCore.position.set(0, h * 0.55, 0)

        relicGroup.add(ice, relicSword, glowCore)
        this.obstacleGroup.add(relicGroup)
        continue
      } else if (obs.type === 'iron_maiden') {
        // GOTHIC SPIKED IRON TORTURE SARCOPHAGUS
        const maidenGroup = new THREE.Group()
        maidenGroup.position.set(cx, 0, cz)

        const ironMat = new THREE.MeshStandardMaterial({ color: 0x27272a, metalness: 0.8, roughness: 0.4 })
        const spikeMat = new THREE.MeshStandardMaterial({ color: 0x71717a, metalness: 0.9, roughness: 0.2 })

        // Standing iron cabinet
        const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.68, h, 0.52), ironMat)
        cabinet.position.y = h / 2
        cabinet.castShadow = true

        // Relief faceplate on front
        const face = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), ironMat)
        face.position.set(0, h * 0.78, 0.28)
        face.rotation.x = Math.PI / 2

        // Door slightly ajar
        const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.38, h * 0.88, 0.08), ironMat)
        doorLeaf.position.set(0.24, h / 2, 0.30)
        doorLeaf.rotation.y = 0.35

        // Interior spikes visible
        for (let s = 0; s < 3; s++) {
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.16, 4), spikeMat)
          spike.rotation.x = Math.PI / 2
          spike.position.set(0.18, 0.6 + s * 0.35, 0.22)
          maidenGroup.add(spike)
        }

        maidenGroup.add(cabinet, face, doorLeaf)
        if (obs.rot) maidenGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(maidenGroup)
        continue
      } else if (obs.type === 'gargoyle') {
        // PERCHED WINGED STONE GARGOYLE STATUE
        const gargGroup = new THREE.Group()
        gargGroup.position.set(cx, 0, cz)

        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x52525b, roughness: 0.85 })

        // Weathered stone pedestal
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.75, 0.65), stoneMat)
        plinth.position.y = 0.75 / 2
        plinth.castShadow = true

        // Crouching gargoyle torso
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.34), stoneMat)
        body.position.set(0, 0.75 + 0.24, 0)
        body.rotation.x = 0.25
        body.castShadow = true

        // Horned grotesque head
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), stoneMat)
        head.position.set(0, 0.75 + 0.48, 0.12)
        const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 4), stoneMat)
        hornL.position.set(-0.08, 0.75 + 0.60, 0.08); hornL.rotation.z = -0.3
        const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 4), stoneMat)
        hornR.position.set(0.08, 0.75 + 0.60, 0.08); hornR.rotation.z = 0.3

        // Outstretched bat wings
        const wingMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, side: THREE.DoubleSide, roughness: 0.8 })
        const wingL = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.38), wingMat)
        wingL.position.set(-0.28, 0.75 + 0.42, -0.12); wingL.rotation.y = Math.PI / 4
        const wingR = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.38), wingMat)
        wingR.position.set(0.28, 0.75 + 0.42, -0.12); wingR.rotation.y = -Math.PI / 4

        gargGroup.add(plinth, body, head, hornL, hornR, wingL, wingR)
        if (obs.rot) gargGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(gargGroup)
        continue
      } else if (obs.type === 'holy_font') {
        // SACRED MARBLE BAPTISMAL FONT & CONSECRATED LIGHT
        const fontGroup = new THREE.Group()
        fontGroup.position.set(cx, 0, cz)

        const marbleMat = new THREE.MeshStandardMaterial({ color: 0xfffbeb, roughness: 0.25 })
        const holyWaterMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, transparent: true, opacity: 0.85 })

        // Stepped pedestal base
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.18, 8), marbleMat)
        base.position.y = 0.09
        base.castShadow = true

        // Shaft
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.65, 8), marbleMat)
        shaft.position.y = 0.18 + 0.65 / 2
        shaft.castShadow = true

        // Upper scalloped basin
        const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.38, 0.28, 12, 1, true), marbleMat)
        basin.position.y = 0.83 + 0.14
        basin.castShadow = true

        // Consecrated holy water
        const water = new THREE.Mesh(new THREE.CircleGeometry(0.50, 12), holyWaterMat)
        water.rotation.x = -Math.PI / 2
        water.position.y = 0.83 + 0.22

        // Levitating divine mote
        const mote = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfde047 }))
        mote.position.y = 0.83 + 0.45

        fontGroup.add(base, shaft, basin, water, mote)
        this.obstacleGroup.add(fontGroup)
        continue
      } else if (obs.type === 'brazier_pedestal') {
        // ORNATE BRONZE FIRE BRAZIER & PERPETUAL FLAME
        const brzGroup = new THREE.Group()
        brzGroup.position.set(cx, 0, cz)

        const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.85, roughness: 0.3 })
        const emberMat = new THREE.MeshBasicMaterial({ color: 0xff4500 })
        const flameMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 })

        // Bronze bowl
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.28, 0.24, 10), bronzeMat)
        bowl.position.y = h * 0.65
        bowl.castShadow = true

        // Tripod legs
        for (let l = 0; l < 3; l++) {
          const ang = (l * Math.PI * 2) / 3
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, h * 0.75, 5), bronzeMat)
          leg.position.set(Math.cos(ang) * 0.28, (h * 0.75) / 2, Math.sin(ang) * 0.28)
          leg.rotation.z = Math.cos(ang) * -0.2
          leg.rotation.x = Math.sin(ang) * 0.2
          brzGroup.add(leg)
        }

        // Embers
        const embers = new THREE.Mesh(new THREE.CircleGeometry(0.42, 8), emberMat)
        embers.rotation.x = -Math.PI / 2
        embers.position.y = h * 0.65 + 0.10

        // Perpetual golden flame
        const flame1 = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.48, 5), flameMat)
        flame1.position.y = h * 0.65 + 0.32
        const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.32, 4), new THREE.MeshBasicMaterial({ color: 0xffedd5 }))
        flame2.position.set(0.06, h * 0.65 + 0.38, 0.04)

        brzGroup.add(bowl, embers, flame1, flame2)
        this.obstacleGroup.add(brzGroup)
        continue
      } else if (obs.type === 'hollow_log') {
        // FALLEN MOSSY HOLLOW TREE TRUNK
        const logGroup = new THREE.Group()
        logGroup.position.set(cx, 0, cz)

        const barkMat = new THREE.MeshStandardMaterial({ color: 0x3d2716, roughness: 0.9 })
        const innerMat = new THREE.MeshBasicMaterial({ color: 0x140e08 })
        const shroomMat = new THREE.MeshStandardMaterial({ color: 0x84cc16, roughness: 0.5 })

        // Outer trunk
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, w * 0.95, 7, 1, true), barkMat)
        trunk.rotation.z = Math.PI / 2
        trunk.position.y = 0.38
        trunk.castShadow = true

        // Hollow cavity end caps
        const capL = new THREE.Mesh(new THREE.CircleGeometry(0.28, 6), innerMat)
        capL.rotation.y = -Math.PI / 2
        capL.position.set(-w * 0.47, 0.38, 0)
        const capR = new THREE.Mesh(new THREE.CircleGeometry(0.28, 6), innerMat)
        capR.rotation.y = Math.PI / 2
        capR.position.set(w * 0.47, 0.38, 0)

        // Wild shelf mushrooms on the bark
        const shroom1 = new THREE.Mesh(new THREE.CircleGeometry(0.12, 6), shroomMat)
        shroom1.rotation.x = -Math.PI / 2
        shroom1.position.set(-0.15, 0.55, 0.32)
        const shroom2 = new THREE.Mesh(new THREE.CircleGeometry(0.09, 6), shroomMat)
        shroom2.rotation.x = -Math.PI / 2
        shroom2.position.set(0.18, 0.58, 0.28)

        logGroup.add(trunk, capL, capR, shroom1, shroom2)
        if (obs.rot) logGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(logGroup)
        continue
      } else if (obs.type === 'ancient_menhir') {
        // PREHISTORIC DRUIDIC STANDING STONE / DOLMEN
        const menhirGroup = new THREE.Group()
        menhirGroup.position.set(cx, 0, cz)

        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 })
        const runeMat = new THREE.MeshBasicMaterial({ color: bp.theme === 'ruins' ? 0x38bdf8 : 0x10b981 })

        // Main weathered slab
        const slab = new THREE.Mesh(new THREE.BoxGeometry(0.55, h, 0.36), stoneMat)
        slab.position.y = h / 2
        slab.rotation.z = 0.04
        slab.castShadow = true
        slab.receiveShadow = true

        // Carved glowing spiral rune in center
        const rune = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 4, 12, Math.PI * 1.5), runeMat)
        rune.position.set(0, h * 0.62, 0.19)

        // Footing rocks at the base
        for (let r = 0; r < 3; r++) {
          const baseStone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18), stoneMat)
          baseStone.position.set(-0.25 + r * 0.25, 0.09, 0.20 - (r % 2) * 0.10)
          menhirGroup.add(baseStone)
        }

        menhirGroup.add(slab, rune)
        if (obs.rot) menhirGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(menhirGroup)
        continue
      } else if (obs.type === 'palm_tree') {
        const palmGroup = new THREE.Group()
        palmGroup.position.set(cx, 0, cz)
        const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.85 })
        const frondMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.6 })
        const coconutMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.8 })

        // Segmented curved trunk
        const segments = 5
        const segH = (h * 0.75) / segments
        let currY = 0
        let currX = 0
        let currZ = 0
        const leanAngle = 0.08
        for (let s = 0; s < segments; s++) {
          const rBottom = 0.18 - s * 0.015
          const rTop = 0.165 - s * 0.015
          const segGeo = new THREE.CylinderGeometry(rTop, rBottom, segH, 8)
          const segMesh = new THREE.Mesh(segGeo, trunkMat)
          segMesh.position.set(currX, currY + segH / 2, currZ)
          segMesh.rotation.z = s * leanAngle
          segMesh.castShadow = true
          segMesh.receiveShadow = true
          palmGroup.add(segMesh)

          currY += segH
          currX += Math.sin(s * leanAngle) * segH
        }

        // Coconuts cluster beneath fronds
        for (let c = 0; c < 3; c++) {
          const nut = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11), coconutMat)
          const cAngle = (c * Math.PI * 2) / 3
          nut.position.set(currX + Math.cos(cAngle) * 0.14, currY - 0.08, currZ + Math.sin(cAngle) * 0.14)
          nut.castShadow = true
          palmGroup.add(nut)
        }

        // Arched fan palm fronds radiating outwards
        const frondCount = 6
        for (let f = 0; f < frondCount; f++) {
          const fAngle = (f * Math.PI * 2) / frondCount
          const frondGeo = new THREE.ConeGeometry(0.32, 1.2, 5)
          const frondMesh = new THREE.Mesh(frondGeo, frondMat)
          frondMesh.position.set(currX + Math.cos(fAngle) * 0.45, currY + 0.12, currZ + Math.sin(fAngle) * 0.45)
          frondMesh.rotation.y = fAngle
          frondMesh.rotation.z = Math.PI / 2.6
          frondMesh.rotation.x = 0.15
          frondMesh.castShadow = true
          palmGroup.add(frondMesh)
        }

        if (obs.rot) palmGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(palmGroup)
        continue
      } else if (obs.type === 'shipwreck') {
        const wreckGroup = new THREE.Group()
        wreckGroup.position.set(cx, 0, cz)
        const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.9 })
        const keelMat = new THREE.MeshStandardMaterial({ color: 0x2e2017, roughness: 0.95 })
        const barnacleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 })

        // Central broken keel beam tilted in the sand/surf
        const keel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 1.3), keelMat)
        keel.position.set(0, 0.14, 0)
        keel.rotation.x = 0.15
        keel.rotation.z = -0.22
        keel.castShadow = true
        keel.receiveShadow = true
        wreckGroup.add(keel)

        // Splintered curved rib frames protruding at dynamic angles
        const ribs = [-0.4, -0.15, 0.15, 0.4]
        ribs.forEach((rz, idx) => {
          const ribH = 0.75 + (idx % 2) * 0.35
          const ribGeo = new THREE.BoxGeometry(0.12, ribH, 0.14)
          const ribLeft = new THREE.Mesh(ribGeo, woodMat)
          ribLeft.position.set(-0.28, ribH * 0.45, rz)
          ribLeft.rotation.z = 0.35 + (idx * 0.08)
          ribLeft.castShadow = true
          wreckGroup.add(ribLeft)

          const ribRight = new THREE.Mesh(ribGeo, woodMat)
          ribRight.position.set(0.28, ribH * 0.4, rz)
          ribRight.rotation.z = -0.42 - (idx * 0.06)
          ribRight.castShadow = true
          wreckGroup.add(ribRight)
        })

        // Barnacle cluster patches at base
        for (let b = 0; b < 4; b++) {
          const bar = new THREE.Mesh(new THREE.DodecahedronGeometry(0.08), barnacleMat)
          bar.position.set(b % 2 === 0 ? -0.22 : 0.22, 0.05, -0.3 + b * 0.2)
          wreckGroup.add(bar)
        }

        if (obs.rot) wreckGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(wreckGroup)
        continue
      } else if (obs.type === 'driftwood') {
        const driftGroup = new THREE.Group()
        driftGroup.position.set(cx, 0, cz)
        const logMat = new THREE.MeshStandardMaterial({ color: 0x857564, roughness: 0.9 })
        const mossMat = new THREE.MeshStandardMaterial({ color: 0x4d6639, roughness: 0.85 })

        // Weather-worn fallen coastal log
        const mainLog = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 1.15, 7), logMat)
        mainLog.position.set(0, 0.16, 0)
        mainLog.rotation.z = Math.PI / 2 + 0.1
        mainLog.rotation.y = 0.25
        mainLog.castShadow = true
        mainLog.receiveShadow = true
        driftGroup.add(mainLog)

        // Snagged branch stub
        const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.42, 5), logMat)
        branch.position.set(0.18, 0.28, -0.15)
        branch.rotation.x = -0.7
        branch.rotation.z = 0.3
        branch.castShadow = true
        driftGroup.add(branch)

        // Seaweed / coastal moss tuft clinging to log
        const seaweed = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12), mossMat)
        seaweed.position.set(-0.2, 0.12, 0.15)
        driftGroup.add(seaweed)

        if (obs.rot) driftGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(driftGroup)
        continue
      } else if (obs.type === 'coral_reef') {
        const reefGroup = new THREE.Group()
        reefGroup.position.set(cx, 0, cz)
        const coralPinkMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.6 })
        const coralAquaMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.55 })
        const coralGoldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.65 })
        const reefRockMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9 })

        // Calcified base rock
        const baseRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38), reefRockMat)
        baseRock.position.set(0, 0.22, 0)
        baseRock.scale.set(1.2, 0.65, 1.1)
        baseRock.castShadow = true
        reefGroup.add(baseRock)

        // Branching tube coral clusters (pink, aqua, amber)
        const tubes = [
          { mat: coralPinkMat, x: -0.16, z: -0.12, h: 0.65, r: 0.08, tilt: -0.18 },
          { mat: coralPinkMat, x: -0.05, z: 0.18, h: 0.82, r: 0.09, tilt: 0.14 },
          { mat: coralAquaMat, x: 0.18, z: -0.15, h: 0.72, r: 0.08, tilt: 0.22 },
          { mat: coralGoldMat, x: 0.14, z: 0.14, h: 0.58, r: 0.07, tilt: -0.15 },
        ]

        for (const t of tubes) {
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(t.r * 1.25, t.r, t.h, 7), t.mat)
          tube.position.set(t.x, 0.25 + t.h / 2, t.z)
          tube.rotation.z = t.tilt
          tube.castShadow = true
          reefGroup.add(tube)

          // Hollow tube opening at top
          const topCavity = new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.65, t.r * 0.7, 0.06, 6), reefRockMat)
          topCavity.position.set(t.x, 0.25 + t.h + 0.01, t.z)
          reefGroup.add(topCavity)
        }

        if (obs.rot) reefGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(reefGroup)
        continue
      } else if (obs.type === 'beach_shack') {
        const shackGroup = new THREE.Group()
        shackGroup.position.set(cx, 0, cz)
        const bambooMat = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.8 })
        const deckMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 })
        const thatchMat = new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.9 })

        // Bamboo stilts (4 corner posts)
        const stiltCoords = [
          [-0.38, -0.38],
          [0.38, -0.38],
          [-0.38, 0.38],
          [0.38, 0.38],
        ]
        stiltCoords.forEach(([sx, sz]) => {
          const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6), bambooMat)
          stilt.position.set(sx, 0.7, sz)
          stilt.castShadow = true
          shackGroup.add(stilt)
        })

        // Elevated bamboo floor platform
        const platform = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.1, 0.92), deckMat)
        platform.position.set(0, 0.75, 0)
        platform.castShadow = true
        platform.receiveShadow = true
        shackGroup.add(platform)

        // Palm-thatched angled roof
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.72, 0.65, 4), thatchMat)
        roof.position.set(0, 1.72, 0)
        roof.rotation.y = Math.PI / 4
        roof.castShadow = true
        shackGroup.add(roof)

        if (obs.rot) shackGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(shackGroup)
        continue
      } else if (obs.type === 'skyscraper') {
        // MODERN CITY GLASS-AND-STEEL HIGH-RISE OFFICE TOWER
        const towerGroup = new THREE.Group()
        towerGroup.position.set(cx, 0, cz)

        const concreteMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.25 })
        const glassFacadeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 })
        const steelFrameMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.35, metalness: 0.75 })
        const litWindowMat = new THREE.MeshBasicMaterial({ color: 0xfef08a })
        const coolWindowMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd })

        const bw = Math.max(0.92, w * 0.92)
        const bd = Math.max(0.92, d * 0.92)

        // Ground lobby podium
        const podium = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.02, 0.55, bd * 1.02), concreteMat)
        podium.position.y = 0.275
        podium.castShadow = true
        podium.receiveShadow = true
        towerGroup.add(podium)

        // Main curtain-wall glass shaft
        const shaftH = Math.max(2.2, h - 0.55)
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.94, shaftH, bd * 0.94), glassFacadeMat)
        shaft.position.y = 0.55 + shaftH / 2
        shaft.castShadow = true
        shaft.receiveShadow = true
        towerGroup.add(shaft)

        // Horizontal steel floor spandrel bands
        const floors = Math.max(4, Math.floor(shaftH / 0.55))
        for (let f = 1; f <= floors; f++) {
          const fy = 0.55 + (f * shaftH) / (floors + 0.5)
          const band = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.97, 0.05, bd * 0.97), steelFrameMat)
          band.position.y = fy
          towerGroup.add(band)

          // Lit office window strips on front & back faces
          if ((f + Math.floor(cx + cz)) % 2 === 0) {
            const winMat = (f + Math.floor(cx)) % 3 === 0 ? coolWindowMat : litWindowMat
            const winStrip = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.76, 0.18, bd * 0.96), winMat)
            winStrip.position.y = fy - 0.18
            towerGroup.add(winStrip)
          }
        }

        // Rooftop mechanical penthouse + HVAC unit + red aviation warning beacon
        const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.98, 0.12, bd * 0.98), concreteMat)
        roofDeck.position.y = 0.55 + shaftH + 0.06
        const hvac = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.45, 0.32, bd * 0.45), steelFrameMat)
        hvac.position.set(0.08, 0.55 + shaftH + 0.28, -0.06)
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.04, 0.75, 6), steelFrameMat)
        spire.position.set(-bw * 0.22, 0.55 + shaftH + 0.45, bd * 0.22)
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), new THREE.MeshBasicMaterial({ color: 0xef4444 }))
        beacon.position.set(-bw * 0.22, 0.55 + shaftH + 0.85, bd * 0.22)
        towerGroup.add(roofDeck, hvac, spire, beacon)

        if (obs.rot) towerGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(towerGroup)
        continue
      } else if (obs.type === 'street_light') {
        // MODERN CURVED STEEL COBRA-HEAD STREETLAMP & STREET SIGN (batched by material into 4 draw calls)
        const baseY = getElevationTierOffset(cx, cz)
        const yaw = obs.rot ? (obs.rot * Math.PI) / 180 : 0
        batchPos.set(cx, baseY, cz)
        batchEuler.set(0, yaw, 0)
        batchQuat.setFromEuler(batchEuler)
        batchParentMatrix.compose(batchPos, batchQuat, batchOneScale)

        const appendLampPart = (
          geo: THREE.BufferGeometry,
          lx: number,
          ly: number,
          lz: number,
          rz: number,
          target: THREE.BufferGeometry[]
        ) => {
          batchLocalPos.set(lx, ly, lz)
          batchEuler.set(0, 0, rz)
          batchLocalQuat.setFromEuler(batchEuler)
          batchLocalMatrix.compose(batchLocalPos, batchLocalQuat, batchOneScale)
          batchWorldMatrix.multiplyMatrices(batchParentMatrix, batchLocalMatrix)
          geo.applyMatrix4(batchWorldMatrix)
          target.push(geo)
        }

        appendLampPart(new THREE.CylinderGeometry(0.14, 0.18, 0.35, 8), 0, 0.175, 0, 0, streetLightBatch.baseGeos)
        appendLampPart(new THREE.CylinderGeometry(0.055, 0.075, h - 0.3, 8), 0, (h - 0.3) / 2 + 0.15, 0, 0, streetLightBatch.poleGeos)
        appendLampPart(new THREE.CylinderGeometry(0.035, 0.045, 0.65, 6), 0.24, h - 0.18, 0, -Math.PI / 2.6, streetLightBatch.poleGeos)
        appendLampPart(new THREE.BoxGeometry(0.28, 0.08, 0.16), 0.48, h - 0.08, 0, 0, streetLightBatch.baseGeos)
        appendLampPart(new THREE.BoxGeometry(0.22, 0.04, 0.12), 0.48, h - 0.12, 0, 0, streetLightBatch.bulbGeos)
        appendLampPart(new THREE.BoxGeometry(0.38, 0.1, 0.03), -0.16, h * 0.68, 0, 0, streetLightBatch.signGeos)
        continue
      } else if (obs.type === 'city_car') {
        // MODERN URBAN AUTOMOBILE (Sleek Sedan / NYC Taxi / Police Cruiser)
        const carGroup = new THREE.Group()
        carGroup.position.set(cx, 0, cz)

        const variant = Math.abs(Math.floor(cx * 7 + cz * 13)) % 3
        const bodyColor = variant === 0 ? 0xeab308 : variant === 1 ? 0x1e293b : 0xdc2626
        const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, metalness: 0.65, roughness: 0.25 })
        const cabinGlassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.1 })
        const tireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 })
        const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 })
        const taillightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 })

        // Lower body chassis
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 0.94), bodyMat)
        chassis.position.y = 0.32
        chassis.castShadow = true
        chassis.receiveShadow = true

        // Upper passenger greenhouse cabin
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.32, 0.54), cabinGlassMat)
        cabin.position.set(0, 0.62, -0.04)
        cabin.castShadow = true
        const roof = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.05, 0.50), bodyMat)
        roof.position.set(0, 0.78, -0.04)

        // Taxi sign or police lightbar
        if (variant === 0) {
          const taxiSign = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.10, 0.12), headlightMat)
          taxiSign.position.set(0, 0.85, -0.02)
          carGroup.add(taxiSign)
        } else if (variant === 1) {
          const lightBarL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.10), new THREE.MeshBasicMaterial({ color: 0x3b82f6 }))
          lightBarL.position.set(-0.1, 0.84, -0.02)
          const lightBarR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.10), taillightMat)
          lightBarR.position.set(0.1, 0.84, -0.02)
          carGroup.add(lightBarL, lightBarR)
        }

        // 4 Wheels
        const wheelPositions = [
          [-0.38, 0.16, 0.28],
          [0.38, 0.16, 0.28],
          [-0.38, 0.16, -0.28],
          [0.38, 0.16, -0.28],
        ]
        for (const [wx, wy, wz] of wheelPositions) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.10, 10), tireMat)
          wheel.rotation.z = Math.PI / 2
          wheel.position.set(wx, wy, wz)
          carGroup.add(wheel)
        }

        // Headlights & Taillights
        const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.04), headlightMat)
        hlL.position.set(-0.24, 0.34, 0.47)
        const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.04), headlightMat)
        hlR.position.set(0.24, 0.34, 0.47)
        const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.04), taillightMat)
        tlL.position.set(-0.24, 0.36, -0.47)
        const tlR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.04), taillightMat)
        tlR.position.set(0.24, 0.36, -0.47)

        carGroup.add(chassis, cabin, roof, hlL, hlR, tlL, tlR)
        if (obs.rot) carGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(carGroup)
        continue
      } else if (obs.type === 'traffic_light') {
        // URBAN INTERSECTION TRAFFIC SIGNAL POLE (Red / Amber / Green LEDs)
        const sigGroup = new THREE.Group()
        sigGroup.position.set(cx, 0, cz)

        const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.35 })
        const housingMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.4, roughness: 0.4 })

        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, h, 8), postMat)
        post.position.y = h / 2
        post.castShadow = true

        const box = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.64, 0.22), housingMat)
        box.position.set(0, h - 0.35, 0.08)
        box.castShadow = true

        const redLight = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0xef4444 }))
        redLight.position.set(0, h - 0.16, 0.18)
        const amberLight = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0xf59e0b }))
        amberLight.position.set(0, h - 0.35, 0.18)
        const greenLight = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0x22c55e }))
        greenLight.position.set(0, h - 0.54, 0.18)

        sigGroup.add(post, box, redLight, amberLight, greenLight)
        if (obs.rot) sigGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(sigGroup)
        continue
      } else if (obs.type === 'bus_stop') {
        // MODERN GLASS-AND-STEEL TRANSIT SHELTER WITH BACKLIT AD PANEL
        const busGroup = new THREE.Group()
        busGroup.position.set(cx, 0, cz)

        const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.25 })
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.5 })
        const adLightMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })

        // Rear glass panel & steel pillars
        const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, h, 6), frameMat)
        postL.position.set(-0.38, h / 2, -0.28)
        const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, h, 6), frameMat)
        postR.position.set(0.38, h / 2, -0.28)
        const backGlass = new THREE.Mesh(new THREE.BoxGeometry(0.76, h * 0.82, 0.04), glassMat)
        backGlass.position.set(0, h * 0.45, -0.28)

        // Side backlit city map / advertisement lightbox
        const adBox = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.78, 0.52), frameMat)
        adBox.position.set(0.38, h * 0.45, 0)
        const adScreen = new THREE.Mesh(new THREE.BoxGeometry(0.10, h * 0.65, 0.42), adLightMat)
        adScreen.position.set(0.38, h * 0.45, 0)

        // Arched polycarbonate roof canopy
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.72), frameMat)
        canopy.position.set(0, h, -0.02)
        canopy.castShadow = true

        // Commuter bench
        const bench = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.22), frameMat)
        bench.position.set(-0.04, 0.42, -0.14)

        busGroup.add(postL, postR, backGlass, adBox, adScreen, canopy, bench)
        if (obs.rot) busGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(busGroup)
        continue
      } else if (obs.type === 'dumpster') {
        // COMMERCIAL RIBBED-STEEL URBAN WASTE DUMPSTER
        const dumpGroup = new THREE.Group()
        dumpGroup.position.set(cx, 0, cz)

        const binMat = new THREE.MeshStandardMaterial({ color: 0x166534, metalness: 0.55, roughness: 0.55 })
        const lidMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.75 })
        const barMat = new THREE.MeshStandardMaterial({ color: 0x52525b, metalness: 0.8, roughness: 0.35 })

        const bin = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.78, 0.68), binMat)
        bin.position.y = 0.39
        bin.castShadow = true
        bin.receiveShadow = true

        const lidL = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.08, 0.72), lidMat)
        lidL.position.set(-0.21, 0.82, 0)
        lidL.rotation.x = 0.08
        const lidR = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.08, 0.72), lidMat)
        lidR.position.set(0.21, 0.82, 0)
        lidR.rotation.x = 0.08

        const sideSleeveL = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.10, 0.14), barMat)
        sideSleeveL.position.set(0, 0.52, 0)

        dumpGroup.add(bin, lidL, lidR, sideSleeveL)
        if (obs.rot) dumpGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(dumpGroup)
        continue
      } else if (obs.type === 'fire_hydrant') {
        // CAST-IRON MUNICIPAL FIRE HYDRANT & SIDEWALK BOLLARD
        const hydGroup = new THREE.Group()
        hydGroup.position.set(cx, 0, cz)

        const redIronMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.5, roughness: 0.4 })
        const silverNozzleMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.25 })
        const bollardMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.5, roughness: 0.4 })

        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.58, 8), redIronMat)
        body.position.set(-0.1, 0.29, 0)
        body.castShadow = true
        const bonnet = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), redIronMat)
        bonnet.position.set(-0.1, 0.58, 0)
        const nozzles = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.38, 6), silverNozzleMat)
        nozzles.rotation.z = Math.PI / 2
        nozzles.position.set(-0.1, 0.42, 0)

        const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.75, 8), bollardMat)
        bollard.position.set(0.22, 0.375, 0.12)
        bollard.castShadow = true

        hydGroup.add(body, bonnet, nozzles, bollard)
        if (obs.rot) hydGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(hydGroup)
        continue
      } else if (obs.type === 'concrete_barrier') {
        // PRECAST JERSEY CONCRETE ROADBLOCK BARRIER WITH HAZARD CHEVRONS
        const barGroup = new THREE.Group()
        barGroup.position.set(cx, 0, cz)

        const concreteMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 })
        const hazardMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 })
        const blackMat = new THREE.MeshBasicMaterial({ color: 0x18181b })

        const base = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.32, 0.48), concreteMat)
        base.position.y = 0.16
        base.castShadow = true
        const upper = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.58, 0.26), concreteMat)
        upper.position.y = 0.58
        upper.castShadow = true

        const stripeYellow = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.14, 0.28), hazardMat)
        stripeYellow.position.y = 0.72
        const stripeBlack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.29), blackMat)
        stripeBlack.position.y = 0.72

        barGroup.add(base, upper, stripeYellow, stripeBlack)
        if (obs.rot) barGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(barGroup)
        continue
      } else if (obs.type === 'neon_kiosk') {
        // MODERN METROPOLITAN DIGITAL INFO & TRANSIT KIOSK
        const kioskGroup = new THREE.Group()
        kioskGroup.position.set(cx, 0, cz)

        const casingMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.25 })
        const screenMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
        const headerMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b })

        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.56, h, 0.26), casingMat)
        pillar.position.y = h / 2
        pillar.castShadow = true

        const screen = new THREE.Mesh(new THREE.BoxGeometry(0.44, h * 0.58, 0.28), screenMat)
        screen.position.y = h * 0.52

        const header = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.29), headerMat)
        header.position.y = h * 0.88

        kioskGroup.add(pillar, screen, header)
        if (obs.rot) kioskGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(kioskGroup)
        continue
      } else if (obs.type === 'arcology_spire') {
        // FUTURISTIC CYBER-METROPOLIS ARCOLOGY MEGASTRUCTURE SPIRE
        const spireGroup = new THREE.Group()
        spireGroup.position.set(cx, 0, cz)

        const darkChromeMat = new THREE.MeshStandardMaterial({ color: 0x090d1e, metalness: 0.9, roughness: 0.15 })
        const titaniumFinMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 })
        const neonCyanMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 })
        const neonMagentaMat = new THREE.MeshBasicMaterial({ color: 0xec4899 })

        const bw = Math.max(0.94, w * 0.94)
        const bd = Math.max(0.94, d * 0.94)

        // Tapering hexagonal/octagonal megastructure core
        const core = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.88, h, bd * 0.88), darkChromeMat)
        core.position.y = h / 2
        core.castShadow = true
        core.receiveShadow = true
        spireGroup.add(core)

        // 4 Angled titanium buttress fins with glowing vertical neon edge strips
        const finCoords = [
          [-bw * 0.44, -bd * 0.44],
          [bw * 0.44, -bd * 0.44],
          [-bw * 0.44, bd * 0.44],
          [bw * 0.44, bd * 0.44],
        ]
        finCoords.forEach(([fx, fz], idx) => {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, h * 0.95, 0.18), titaniumFinMat)
          fin.position.set(fx, (h * 0.95) / 2, fz)
          fin.castShadow = true
          const neonStrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, h * 0.92, 0.20), idx % 2 === 0 ? neonCyanMat : neonMagentaMat)
          neonStrip.position.set(fx, (h * 0.92) / 2, fz)
          spireGroup.add(fin, neonStrip)
        })

        // Horizontal neon data-grid tiers
        for (let t = 1; t <= 5; t++) {
          const ty = (t * h) / 6
          const ringBand = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.94, 0.06, bd * 0.94), t % 2 === 0 ? neonCyanMat : neonMagentaMat)
          ringBand.position.y = ty
          spireGroup.add(ringBand)
        }

        // Floating rooftop holographic crown ring
        const holoCrown = new THREE.Mesh(new THREE.TorusGeometry(bw * 0.38, 0.04, 8, 20), neonCyanMat)
        holoCrown.rotation.x = Math.PI / 2
        holoCrown.position.y = h + 0.25
        spireGroup.add(holoCrown)

        if (obs.rot) spireGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(spireGroup)
        continue
      } else if (obs.type === 'hover_car') {
        // FUTURISTIC ANTI-GRAVITY SPINNER / CYBERPUNK AEROCAR
        const hoverGroup = new THREE.Group()
        hoverGroup.position.set(cx, 0, cz)

        const hullMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.18 })
        const canopyMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, metalness: 0.95, roughness: 0.08, transparent: true, opacity: 0.75 })
        const thrusterMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
        const neonTailMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e })

        // Hover elevation (floats 0.22 units above the street!)
        const hoverY = 0.38

        // Ground anti-gravity glow ring
        const groundGlow = new THREE.Mesh(
          new THREE.RingGeometry(0.18, 0.42, 16),
          new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
        )
        groundGlow.rotation.x = -Math.PI / 2
        groundGlow.position.y = 0.02
        hoverGroup.add(groundGlow)

        // Aerodynamic wedge chassis
        const hull = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.28, 0.96), hullMat)
        hull.position.y = hoverY
        hull.castShadow = true

        // Sleek bubble canopy
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.24, 0.56), canopyMat)
        canopy.position.set(0, hoverY + 0.22, -0.02)

        // 4 Angled vector thruster nacelles with glowing cyan plasma nozzles
        const pods = [
          [-0.40, hoverY - 0.04, 0.30],
          [0.40, hoverY - 0.04, 0.30],
          [-0.40, hoverY - 0.04, -0.30],
          [0.40, hoverY - 0.04, -0.30],
        ]
        for (const [px, py, pz] of pods) {
          const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.16, 8), hullMat)
          nacelle.position.set(px, py, pz)
          const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.05, 8), thrusterMat)
          nozzle.position.set(px, py - 0.08, pz)
          hoverGroup.add(nacelle, nozzle)
        }

        // Full-width cybernetic lightbars (cyan front, crimson/magenta rear)
        const frontBar = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.04), thrusterMat)
        frontBar.position.set(0, hoverY + 0.02, 0.48)
        const rearBar = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.07, 0.04), neonTailMat)
        rearBar.position.set(0, hoverY + 0.04, -0.48)

        hoverGroup.add(hull, canopy, frontBar, rearBar)
        if (obs.rot) hoverGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(hoverGroup)
        continue
      } else if (obs.type === 'holo_billboard') {
        // FUTURISTIC 3D HOLOGRAPHIC BILLBOARD PYLON
        const holoGroup = new THREE.Group()
        holoGroup.position.set(cx, 0, cz)

        const baseMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.25 })
        const holoPinkMat = new THREE.MeshBasicMaterial({ color: 0xec4899, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
        const holoCyanMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
        const frameNeonMat = new THREE.MeshBasicMaterial({ color: 0xfef08a })

        const emitterBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.45, 8), baseMat)
        emitterBase.position.y = 0.225
        emitterBase.castShadow = true

        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.18, h * 0.55, 0.18), baseMat)
        pylon.position.y = (h * 0.55) / 2

        // Floating translucent 3D holographic projection screens
        const mainScreen = new THREE.Mesh(new THREE.BoxGeometry(0.88, h * 0.52, 0.04), holoPinkMat)
        mainScreen.position.set(0, h * 0.68, 0)
        const subScreen = new THREE.Mesh(new THREE.BoxGeometry(0.72, h * 0.28, 0.08), holoCyanMat)
        subScreen.position.set(0, h * 0.68, 0)
        const topAccent = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.06), frameNeonMat)
        topAccent.position.set(0, h * 0.96, 0)

        holoGroup.add(emitterBase, pylon, mainScreen, subScreen, topAccent)
        if (obs.rot) holoGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(holoGroup)
        continue
      } else if (obs.type === 'cyber_street_light') {
        // FUTURISTIC ANGULAR NEON STREET PYLON WITH PLASMA BLADES
        const cLampGroup = new THREE.Group()
        cLampGroup.position.set(cx, 0, cz)

        const carbonMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.2 })
        const cyanBladeMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 })
        const magentaNodeMat = new THREE.MeshBasicMaterial({ color: 0xec4899 })

        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), carbonMat)
        pole.position.y = h / 2
        pole.castShadow = true

        const headArm = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.10, 0.14), carbonMat)
        headArm.position.set(0.20, h - 0.10, 0)

        const plasmaBlade = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.10), cyanBladeMat)
        plasmaBlade.position.set(0.24, h - 0.16, 0)

        const verticalStrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, h * 0.7, 0.14), magentaNodeMat)
        verticalStrip.position.set(0, h * 0.45, 0)

        cLampGroup.add(pole, headArm, plasmaBlade, verticalStrip)
        if (obs.rot) cLampGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(cLampGroup)
        continue
      } else if (obs.type === 'energy_barrier') {
        // HARD-LIGHT FORCEFIELD TACTICAL ROADBLOCK
        const eBarGroup = new THREE.Group()
        eBarGroup.position.set(cx, 0, cz)

        const pylonMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 })
        const shieldMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.52, side: THREE.DoubleSide })
        const laserRailMat = new THREE.MeshBasicMaterial({ color: 0xec4899 })

        const pylonL = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, h, 6), pylonMat)
        pylonL.position.set(-0.38, h / 2, 0)
        pylonL.castShadow = true
        const pylonR = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, h, 6), pylonMat)
        pylonR.position.set(0.38, h / 2, 0)
        pylonR.castShadow = true

        const forcefield = new THREE.Mesh(new THREE.BoxGeometry(0.68, h * 0.78, 0.04), shieldMat)
        forcefield.position.set(0, h * 0.48, 0)

        const topLaser = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.05, 0.06), laserRailMat)
        topLaser.position.set(0, h * 0.88, 0)

        eBarGroup.add(pylonL, pylonR, forcefield, topLaser)
        if (obs.rot) eBarGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(eBarGroup)
        continue
      } else if (obs.type === 'cyber_kiosk') {
        // FUTURISTIC NEON STREET NOODLE / CYBERWARE BOOTH
        const cKioskGroup = new THREE.Group()
        cKioskGroup.position.set(cx, 0, cz)

        const boothMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8, roughness: 0.25 })
        const neonRoofMat = new THREE.MeshBasicMaterial({ color: 0xec4899 })
        const holoMenuMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 })

        const counter = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.85, 0.68), boothMat)
        counter.position.y = 0.425
        counter.castShadow = true

        const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.84, h * 0.85, 0.16), boothMat)
        backWall.position.set(0, (h * 0.85) / 2, -0.26)

        const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.82), boothMat)
        canopy.position.set(0, h * 0.88, 0)
        canopy.castShadow = true

        const neonSign = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.18, 0.06), neonRoofMat)
        neonSign.position.set(0, h * 0.98, 0.38)

        const menuScreen = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.42, 0.04), holoMenuMat)
        menuScreen.position.set(0, 1.25, -0.16)

        cKioskGroup.add(counter, backWall, canopy, neonSign, menuScreen)
        if (obs.rot) cKioskGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(cKioskGroup)
        continue
      } else if (obs.type === 'drone_pad') {
        // AUTONOMOUS SECURITY DRONE DOCKING PAD & HOVERING QUAD-DRONE
        const padGroup = new THREE.Group()
        padGroup.position.set(cx, 0, cz)

        const padMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 })
        const ringMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 })
        const droneMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.2 })
        const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e })

        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.10, 6), padMat)
        pad.position.y = 0.05
        const beaconRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 6, 18), ringMat)
        beaconRing.rotation.x = Math.PI / 2
        beaconRing.position.y = 0.11

        // Hovering security drone above pad
        const droneCore = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), droneMat)
        droneCore.position.y = 0.62
        droneCore.castShadow = true
        const droneEye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), eyeMat)
        droneEye.position.set(0, 0.60, 0.14)

        const arm1 = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.03, 0.05), padMat)
        arm1.position.y = 0.64
        arm1.rotation.y = Math.PI / 4
        const arm2 = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.03, 0.05), padMat)
        arm2.position.y = 0.64
        arm2.rotation.y = -Math.PI / 4

        padGroup.add(pad, beaconRing, droneCore, droneEye, arm1, arm2)
        if (obs.rot) padGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(padGroup)
        continue
      } else if (obs.type === 'plasma_generator') {
        // HIGH-VOLTAGE URBAN FUSION / PLASMA TRANSFORMER SUB-STATION
        const genGroup = new THREE.Group()
        genGroup.position.set(cx, 0, cz)

        const armorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 })
        const plasmaMat = new THREE.MeshBasicMaterial({ color: 0xa855f7 })
        const cyanCoilMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 })

        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.32, 0.84), armorMat)
        plinth.position.y = 0.16
        plinth.castShadow = true

        const coreColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, h - 0.35, 10), plasmaMat)
        coreColumn.position.y = 0.32 + (h - 0.35) / 2

        for (let c = 0; c < 3; c++) {
          const coil = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.045, 8, 16), cyanCoilMat)
          coil.rotation.x = Math.PI / 2
          coil.position.y = 0.55 + c * 0.42
          genGroup.add(coil)
        }

        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.18, 8), armorMat)
        cap.position.y = h - 0.09

        genGroup.add(plinth, coreColumn, cap)
        if (obs.rot) genGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(genGroup)
        continue
      } else if (obs.type === 'steam_boiler') {
        // STEAMPUNK PRESSURIZED RIVETED COPPER & BRASS BOILER TANK WITH FIREBOX & TWIN SMOKESTACKS
        const boilerGroup = new THREE.Group()
        boilerGroup.position.set(cx, 0, cz)

        const ironBaseMat = new THREE.MeshStandardMaterial({ color: 0x27201c, roughness: 0.55, metalness: 0.75 })
        const copperMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.3, metalness: 0.85 })
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.9 })
        const fireGlowMat = new THREE.MeshBasicMaterial({ color: 0xf97316 })
        const gaugeFaceMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 })

        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.32, 0.86), ironBaseMat)
        plinth.position.y = 0.16
        plinth.castShadow = true
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, h * 0.68, 12), copperMat)
        tank.position.y = 0.32 + (h * 0.68) / 2
        tank.castShadow = true
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), brassMat)
        dome.position.y = 0.32 + h * 0.68

        // Brass compression bands
        for (const by of [0.65, 1.15, 1.65]) {
          const band = new THREE.Mesh(new THREE.CylinderGeometry(0.385, 0.385, 0.06, 12), brassMat)
          band.position.y = by
          boilerGroup.add(band)
        }

        // Glowing furnace firebox grate & pressure gauge dial
        const firebox = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.08), fireGlowMat)
        firebox.position.set(0, 0.48, 0.36)
        const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 10), gaugeFaceMat)
        gauge.rotation.x = Math.PI / 2
        gauge.position.set(0, 1.4, 0.38)

        // Twin smokestacks
        const stackL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.75, 8), ironBaseMat)
        stackL.position.set(-0.15, h - 0.25, -0.1)
        const stackR = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.75, 8), ironBaseMat)
        stackR.position.set(0.15, h - 0.25, -0.1)

        boilerGroup.add(plinth, tank, dome, firebox, gauge, stackL, stackR)
        if (obs.rot) boilerGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(boilerGroup)
        continue
      } else if (obs.type === 'clockwork_gear') {
        // STEAMPUNK INTERLOCKING BRASS & BRONZE COGWHEEL MONUMENT
        const gearGroup = new THREE.Group()
        gearGroup.position.set(cx, 0, cz)

        const ironTrussMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.5, metalness: 0.8 })
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.9 })
        const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.35, metalness: 0.85 })

        const base = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.22, 0.64), ironTrussMat)
        base.position.y = 0.11
        base.castShadow = true

        const stanchionL = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.5, 0.14), ironTrussMat)
        stanchionL.position.set(-0.28, 0.85, 0)
        const stanchionR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.5, 0.14), ironTrussMat)
        stanchionR.position.set(0.28, 0.85, 0)

        // Main primary brass cogwheel with teeth
        const wheel1 = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.10, 12), brassMat)
        wheel1.rotation.x = Math.PI / 2
        wheel1.position.set(-0.10, 1.15, 0.08)
        wheel1.castShadow = true
        for (let t = 0; t < 8; t++) {
          const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.96, 0.08), brassMat)
          tooth.position.set(-0.10, 1.15, 0.08)
          tooth.rotation.z = (t * Math.PI) / 8
          gearGroup.add(tooth)
        }

        // Secondary interlocking bronze cogwheel
        const wheel2 = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.10, 10), bronzeMat)
        wheel2.rotation.x = Math.PI / 2
        wheel2.position.set(0.22, 1.68, -0.04)
        wheel2.castShadow = true

        gearGroup.add(base, stanchionL, stanchionR, wheel1, wheel2)
        if (obs.rot) gearGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(gearGroup)
        continue
      } else if (obs.type === 'steam_pipe') {
        // STEAMPUNK COPPER PRESSURE PIPELINE WITH FLANGES & RED VALVE HANDWHEEL
        const pipeGroup = new THREE.Group()
        pipeGroup.position.set(cx, 0, cz)

        const copperMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.3, metalness: 0.85 })
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.9 })
        const valveMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.5 })

        const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.94, 10), copperMat)
        mainPipe.rotation.z = Math.PI / 2
        mainPipe.position.y = 0.34
        mainPipe.castShadow = true

        const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.55, 10), copperMat)
        riser.position.set(0, 0.58, 0)

        const flangeL = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 10), brassMat)
        flangeL.rotation.z = Math.PI / 2
        flangeL.position.set(-0.32, 0.34, 0)
        const flangeR = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 10), brassMat)
        flangeR.rotation.z = Math.PI / 2
        flangeR.position.set(0.32, 0.34, 0)

        const valveWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 6, 12), valveMat)
        valveWheel.position.set(0, 0.62, 0.18)

        pipeGroup.add(mainPipe, riser, flangeL, flangeR, valveWheel)
        if (obs.rot) pipeGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(pipeGroup)
        continue
      } else if (obs.type === 'gas_lamp') {
        // VICTORIAN STEAMPUNK WROUGHT-IRON & BRASS GASLIGHT STREETLAMP
        const gasGroup = new THREE.Group()
        gasGroup.position.set(cx, 0, cz)

        const ironMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.45, metalness: 0.8 })
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.9 })
        const flameMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
        const glassMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.55, roughness: 0.1 })

        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.20, 0.45, 8), ironMat)
        base.position.y = 0.225
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, h - 0.55, 8), ironMat)
        post.position.y = (h - 0.55) / 2 + 0.2
        post.castShadow = true
        const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 0.04), brassMat)
        crossBar.position.y = h - 0.52

        const lanternCage = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.11, 0.38, 6), glassMat)
        lanternCage.position.y = h - 0.26
        const mantleFlame = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), flameMat)
        mantleFlame.position.y = h - 0.26
        const brassCap = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.16, 6), brassMat)
        brassCap.position.y = h - 0.02

        gasGroup.add(base, post, crossBar, lanternCage, mantleFlame, brassCap)
        if (obs.rot) gasGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(gasGroup)
        continue
      } else if (obs.type === 'aether_coil') {
        // STEAMPUNK BRASS & COPPER TESLA / AETHER DYNAMO TOWER
        const coilGroup = new THREE.Group()
        coilGroup.position.set(cx, 0, cz)

        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.9 })
        const copperMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.3, metalness: 0.85 })
        const aetherMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })

        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.42, 8), brassMat)
        ped.position.y = 0.21
        ped.castShadow = true
        const core = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, h - 0.65, 10), copperMat)
        core.position.y = 0.42 + (h - 0.65) / 2
        core.castShadow = true

        for (let r = 0; r < 4; r++) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28 - r * 0.02, 0.03, 6, 16), r % 2 === 0 ? brassMat : aetherMat)
          ring.rotation.x = Math.PI / 2
          ring.position.y = 0.72 + r * 0.42
          coilGroup.add(ring)
        }

        const crownOrb = new THREE.Mesh(new THREE.SphereGeometry(0.20, 12, 12), aetherMat)
        crownOrb.position.y = h - 0.12

        coilGroup.add(ped, core, crownOrb)
        if (obs.rot) coilGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(coilGroup)
        continue
      } else if (obs.type === 'airship_dock') {
        // STEAMPUNK MOORING MAST WITH FLOATING BRASS-RIBBED DIRIGIBLE AIRSHIP OVERHEAD
        const dockGroup = new THREE.Group()
        dockGroup.position.set(cx, 0, cz)

        const ironMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.45, metalness: 0.8 })
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.9 })
        const canvasEnvelopeMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.65, metalness: 0.2 })

        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.24, 2.5, 6), ironMat)
        mast.position.y = 1.25
        mast.castShadow = true
        const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.12, 8), brassMat)
        platform.position.y = 2.45

        // Floating miniature steampunk dirigible tethered to top of mooring mast
        const balloon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), canvasEnvelopeMat)
        balloon.scale.set(1.65, 0.78, 0.82)
        balloon.position.set(0.35, 3.15, 0)
        balloon.castShadow = true

        const brassBand = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.025, 6, 14), brassMat)
        brassBand.rotation.y = Math.PI / 2
        brassBand.position.set(0.35, 3.15, 0)

        const gondola = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.22), brassMat)
        gondola.position.set(0.35, 2.72, 0)
        gondola.castShadow = true

        dockGroup.add(mast, platform, balloon, brassBand, gondola)
        if (obs.rot) dockGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(dockGroup)
        continue
      } else if (obs.type === 'coal_cart') {
        // RIVETED IRON FOUNDRY RAIL-CART BRIMMING WITH COAL & GLOWING EMBERS
        const cartGroup = new THREE.Group()
        cartGroup.position.set(cx, 0, cz)

        const ironMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.6, metalness: 0.75 })
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.3, metalness: 0.85 })
        const coalMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 })
        const emberMat = new THREE.MeshBasicMaterial({ color: 0xf97316 })

        const tub = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.56, 0.56), ironMat)
        tub.position.y = 0.44
        tub.castShadow = true
        const rim = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.06, 0.60), brassMat)
        rim.position.y = 0.72

        const coalHeap = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32), coalMat)
        coalHeap.scale.set(1.15, 0.55, 0.75)
        coalHeap.position.y = 0.76
        const ember = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14), emberMat)
        ember.position.set(0.1, 0.86, 0.05)

        for (const [wx, wz] of [[-0.26, -0.28], [0.26, -0.28], [-0.26, 0.28], [0.26, 0.28]]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 10), brassMat)
          wheel.rotation.x = Math.PI / 2
          wheel.position.set(wx, 0.14, wz)
          cartGroup.add(wheel)
        }

        cartGroup.add(tub, rim, coalHeap, ember)
        if (obs.rot) cartGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(cartGroup)
        continue
      } else if (obs.type === 'clockwork_kiosk') {
        // ORNATE BRASS-DOMED VICTORIAN TELEGRAPH & CLOCKWORK AUTOMATON BOOTH
        const ckGroup = new THREE.Group()
        ckGroup.position.set(cx, 0, cz)

        const woodMat2 = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.55 })
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.9 })
        const clockMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 })

        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 1.55, 8), woodMat2)
        body.position.y = 0.775
        body.castShadow = true
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), brassMat)
        dome.position.y = 1.55
        const finial = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 6), brassMat)
        finial.position.y = 2.05
        const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 12), clockMat)
        clockFace.rotation.x = Math.PI / 2
        clockFace.position.set(0, 1.25, 0.35)

        ckGroup.add(body, dome, finial, clockFace)
        if (obs.rot) ckGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(ckGroup)
        continue
      } else if (obs.type === 'stasis_obelisk') {
        // ASTRAL / SPACE ZERO-GRAVITY CONTAINMENT MONOLITH WITH FLOATING SHARDS
        const stasGroup = new THREE.Group()
        stasGroup.position.set(cx, 0, cz)
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.85 })
        const glowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })

        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.24, 6), darkMat)
        base.position.y = 0.12
        const core = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.9, 4), darkMat)
        core.position.y = 1.25
        core.castShadow = true
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.03, 6, 16), glowMat)
        ring.position.y = 1.25
        ring.rotation.x = Math.PI / 3

        stasGroup.add(base, core, ring)
        if (obs.rot) stasGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(stasGroup)
        continue
      } else if (obs.type === 'turret_emplacement' || obs.type === 'security_turret') {
        // AUTOMATED DUAL-BARREL PLASMA / LASER DEFENSE TURRET
        const turGroup = new THREE.Group()
        turGroup.position.set(cx, 0, cz)
        const isCyber = obs.type === 'security_turret'
        const armorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.85 })
        const barrelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.25, metalness: 0.9 })
        const laserMat = new THREE.MeshBasicMaterial({ color: isCyber ? 0xf43f5e : 0x38bdf8 })

        const tripod = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 0.55, 6), armorMat)
        tripod.position.y = 0.275
        tripod.castShadow = true
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.34, 0.48), armorMat)
        head.position.y = 0.72
        head.castShadow = true
        const bL = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.58, 8), barrelMat)
        bL.rotation.x = Math.PI / 2
        bL.position.set(-0.12, 0.72, 0.36)
        const bR = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.58, 8), barrelMat)
        bR.rotation.x = Math.PI / 2
        bR.position.set(0.12, 0.72, 0.36)
        const sensor = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), laserMat)
        sensor.position.set(0, 0.78, 0.25)

        turGroup.add(tripod, head, bL, bR, sensor)
        if (obs.rot) turGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(turGroup)
        continue
      } else if (obs.type === 'harpoon_ballista') {
        // NAUTICAL DECK-MOUNTED HEAVY HARPOON BALLISTA
        const balGroup = new THREE.Group()
        balGroup.position.set(cx, 0, cz)
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.3, metalness: 0.85 })
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.9 })

        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.65, 8), woodMat)
        ped.position.y = 0.325
        ped.castShadow = true
        const stock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.92), woodMat)
        stock.position.y = 0.72
        const bowProd = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.08, 0.10), brassMat)
        bowProd.position.set(0, 0.74, 0.28)
        const spear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.75, 6), steelMat)
        spear.rotation.x = Math.PI / 2
        spear.position.set(0, 0.78, 0.32)

        balGroup.add(ped, stock, bowProd, spear)
        if (obs.rot) balGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(balGroup)
        continue
      } else if (obs.type === 'lava_geyser' || obs.type === 'hellfire_pillar') {
        // VOLCANIC / ABYSSAL MOLTEN CHIMNEY OR CHAINED HELLFIRE OBELISK
        const geyGroup = new THREE.Group()
        geyGroup.position.set(cx, 0, cz)
        const obsMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 })
        const lavaMat2 = new THREE.MeshBasicMaterial({ color: obs.type === 'hellfire_pillar' ? 0xdc2626 : 0xf97316 })

        const cone = new THREE.Mesh(
          new THREE.CylinderGeometry(obs.type === 'hellfire_pillar' ? 0.24 : 0.22, 0.44, h, 7),
          obsMat
        )
        cone.position.y = h / 2
        cone.castShadow = true
        const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, h + 0.12, 8), lavaMat2)
        core.position.y = h / 2 + 0.04

        geyGroup.add(cone, core)
        if (obs.rot) geyGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(geyGroup)
        continue
      } else if (obs.type === 'mine_cart') {
        // SUBTERRANEAN IRON ORE CART FILLED WITH GLOWING CRYSTALS
        const mcGroup = new THREE.Group()
        mcGroup.position.set(cx, 0, cz)
        const ironMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.75 })
        const gemMat = new THREE.MeshBasicMaterial({ color: 0xa855f7 })

        const box = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.52, 0.54), ironMat)
        box.position.y = 0.42
        box.castShadow = true
        for (const [gx, gz] of [[-0.16, 0], [0.14, 0.06], [0, -0.08]]) {
          const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), gemMat)
          gem.position.set(gx, 0.74, gz)
          mcGroup.add(gem)
        }
        mcGroup.add(box)
        if (obs.rot) mcGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(mcGroup)
        continue
      } else if (obs.type === 'glowing_spore_pod') {
        // BIOLUMINESCENT UNDERGROUND SPORE POD CLUSTER
        const podGroup = new THREE.Group()
        podGroup.position.set(cx, 0, cz)
        const stalkMat = new THREE.MeshStandardMaterial({ color: 0x312e81, roughness: 0.7 })
        const sporeMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee })

        const pod1 = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), stalkMat)
        pod1.scale.set(1, 1.5, 1)
        pod1.position.y = 0.42
        pod1.castShadow = true
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), sporeMat)
        bulb.position.y = 0.82

        podGroup.add(pod1, bulb)
        this.obstacleGroup.add(podGroup)
        continue
      } else if (obs.type === 'ice_throne' || obs.type === 'mammoth_ribcage') {
        // GLACIAL FROST THRONE OR BLEACHED MAMMOTH RIBCAGE ARCH
        const glGroup = new THREE.Group()
        glGroup.position.set(cx, 0, cz)
        if (obs.type === 'ice_throne') {
          const iceMat = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, roughness: 0.15, metalness: 0.5, transparent: true, opacity: 0.85 })
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.55, 0.68), iceMat)
          seat.position.y = 0.275
          const spireBack = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.8, 5), iceMat)
          spireBack.position.set(0, 1.1, -0.18)
          spireBack.castShadow = true
          glGroup.add(seat, spireBack)
        } else {
          const boneMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 })
          for (const rz of [-0.28, 0, 0.28]) {
            const ribL = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.45, 6), boneMat)
            ribL.position.set(-0.26, 0.72, rz)
            ribL.rotation.z = -0.38
            ribL.castShadow = true
            const ribR = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.45, 6), boneMat)
            ribR.position.set(0.26, 0.72, rz)
            ribR.rotation.z = 0.38
            ribR.castShadow = true
            glGroup.add(ribL, ribR)
          }
        }
        if (obs.rot) glGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(glGroup)
        continue
      } else if (obs.type === 'chandelier_fallen' || obs.type === 'soul_cage' || obs.type === 'collapsed_column' || obs.type === 'runic_monolith') {
        // CRYPT & RUINS EXPANDED ASSETS
        const crGroup = new THREE.Group()
        crGroup.position.set(cx, 0, cz)
        const ironMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.5, metalness: 0.75 })
        const soulMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })

        if (obs.type === 'chandelier_fallen') {
          const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.045, 6, 12), ironMat)
          wheel.rotation.x = Math.PI / 2 + 0.22
          wheel.position.y = 0.18
          crGroup.add(wheel)
        } else if (obs.type === 'soul_cage') {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), ironMat)
          post.position.set(-0.28, h / 2, 0)
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.10, 0.12), ironMat)
          arm.position.set(0, h - 0.08, 0)
          const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.68, 6), ironMat)
          cage.position.set(0.12, h - 0.58, 0)
          const flame = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), soulMat)
          flame.position.set(0.12, h - 0.58, 0)
          crGroup.add(post, arm, cage, flame)
        } else if (obs.type === 'collapsed_column') {
          const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.96, 10), stoneMat)
          drum.rotation.z = Math.PI / 2 - 0.18
          drum.position.y = 0.32
          drum.castShadow = true
          crGroup.add(drum)
        } else {
          // runic_monolith
          const slab = new THREE.Mesh(new THREE.BoxGeometry(0.52, h, 0.24), new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.45 }))
          slab.position.y = h / 2
          slab.castShadow = true
          const runeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.12, h * 0.75, 0.26), soulMat)
          runeStrip.position.y = h * 0.52
          crGroup.add(slab, runeStrip)
        }
        if (obs.rot) crGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(crGroup)
        continue
      } else if (obs.type === 'celestial_orrery' || obs.type === 'incense_burner' || obs.type === 'winged_reliquary' || obs.type === 'wind_turbine_aeolian') {
        // TEMPLE, CELESTIAL & SKY EXPANDED SACRED ASSETS
        const sacGroup = new THREE.Group()
        sacGroup.position.set(cx, 0, cz)
        const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.2, metalness: 0.9 })
        const marbleMat = new THREE.MeshStandardMaterial({ color: 0xfffbeb, roughness: 0.3 })
        const sunMat = new THREE.MeshBasicMaterial({ color: 0xfef08a })

        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.75, 8), marbleMat)
        ped.position.y = 0.375
        ped.castShadow = true
        sacGroup.add(ped)

        if (obs.type === 'celestial_orrery') {
          const sun = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), sunMat)
          sun.position.y = 1.35
          const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.025, 6, 18), goldMat)
          r1.position.y = 1.35
          r1.rotation.x = 0.5
          const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.02, 6, 16), goldMat)
          r2.position.y = 1.35
          r2.rotation.y = 0.8
          sacGroup.add(sun, r1, r2)
        } else if (obs.type === 'incense_burner') {
          const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), goldMat)
          bowl.position.y = 1.05
          const spire = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 8), goldMat)
          spire.position.y = 1.45
          sacGroup.add(bowl, spire)
        } else if (obs.type === 'winged_reliquary') {
          const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.32), goldMat)
          chest.position.y = 0.96
          const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.65, 0.06), marbleMat)
          wingL.position.set(-0.28, 1.35, 0)
          wingL.rotation.z = 0.35
          const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.65, 0.06), marbleMat)
          wingR.position.set(0.28, 1.35, 0)
          wingR.rotation.z = -0.35
          sacGroup.add(chest, wingL, wingR)
        } else {
          // wind_turbine_aeolian — horizontal-axis brass & marble sky-rotor (not a crucifix pillar)
          const colH = Math.max(0.95, h - 0.55)
          const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x926220, roughness: 0.36, metalness: 0.78 })
          const vaneCanvasMat = new THREE.MeshStandardMaterial({ color: 0xfaf3e4, roughness: 0.76, metalness: 0.05 })

          const column = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, colH, 8), bronzeMat)
          column.position.y = colH / 2 + 0.45
          column.castShadow = true
          const hubY = colH + 0.42

          const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.62, 10), goldMat)
          nacelle.rotation.x = Math.PI / 2
          nacelle.position.set(0, hubY, 0)

          const tailVane = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.52), goldMat)
          tailVane.position.set(0, hubY + 0.12, -0.34)

          const shroudRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.032, 6, 20), bronzeMat)
          shroudRing.position.set(0, hubY, 0.28)

          const rotorHub = new THREE.Group()
          rotorHub.position.set(0, hubY, 0.28)
          const noseCone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 10), goldMat)
          noseCone.rotation.x = Math.PI / 2
          noseCone.position.z = 0.1
          rotorHub.add(noseCone)

          for (let b = 0; b < 6; b++) {
            const bladeArm = new THREE.Group()
            bladeArm.rotation.z = (b * Math.PI) / 3
            const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 6), goldMat)
            spar.position.y = 0.26
            const vane = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.42, 0.02), vaneCanvasMat)
            vane.position.set(0.05, 0.32, 0)
            vane.rotation.y = 0.38
            bladeArm.add(spar, vane)
            rotorHub.add(bladeArm)
          }

          this.spinningTurbines.push(rotorHub)
          sacGroup.add(column, nacelle, tailVane, shroudRing, rotorHub)
        }
        if (obs.rot) sacGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(sacGroup)
        continue
      } else if (obs.type === 'totem_pole' || obs.type === 'thorn_briar' || obs.type === 'witch_cauldron' || obs.type === 'ancient_root_arch') {
        // FOREST, SWAMP & WILDERNESS EXPANDED ASSETS
        const wildGroup = new THREE.Group()
        wildGroup.position.set(cx, 0, cz)

        if (obs.type === 'totem_pole') {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.24, h, 8), woodMat)
          pole.position.y = h / 2
          pole.castShadow = true
          const wings = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.22, 0.10), new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.7 }))
          wings.position.y = h * 0.76
          wildGroup.add(pole, wings)
        } else if (obs.type === 'thorn_briar') {
          const briarMat = new THREE.MeshStandardMaterial({ color: 0x3f2e21, roughness: 0.9 })
          for (let k = 0; k < 3; k++) {
            const coil = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 5, 8), briarMat)
            coil.position.set((k - 1) * 0.12, 0.28 + k * 0.1, 0)
            coil.rotation.x = k * 0.7
            wildGroup.add(coil)
          }
        } else if (obs.type === 'witch_cauldron') {
          const potMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.6, metalness: 0.7 })
          const brewMat = new THREE.MeshBasicMaterial({ color: 0x22c55e })
          const pot = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), potMat)
          pot.position.y = 0.42
          pot.castShadow = true
          const brew = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 10), brewMat)
          brew.position.y = 0.68
          wildGroup.add(pot, brew)
        } else {
          // ancient_root_arch
          const arch = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.12, 6, 12, Math.PI), woodMat)
          arch.position.y = 0.1
          arch.scale.set(1, 2.1, 1)
          arch.castShadow = true
          wildGroup.add(arch)
        }
        if (obs.rot) wildGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(wildGroup)
        continue
      } else if (obs.type === 'weapon_rack' || obs.type === 'hearth_oven' || obs.type === 'market_stall' || obs.type === 'hay_bale' || obs.type === 'street_lantern' || obs.type === 'water_trough') {
        // TAVERN & VILLAGE EXPANDED ASSETS
        const tvGroup = new THREE.Group()
        tvGroup.position.set(cx, 0, cz)
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.85 })

        if (obs.type === 'weapon_rack') {
          const frame = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.35, 0.28), woodMat)
          frame.position.y = 0.675
          frame.castShadow = true
          for (const sx of [-0.24, 0, 0.24]) {
            const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.15, 0.04), steelMat)
            blade.position.set(sx, 0.85, 0.12)
            tvGroup.add(blade)
          }
          tvGroup.add(frame)
        } else if (obs.type === 'hearth_oven') {
          const hearthW = Math.max(w * 0.94, 0.94)
          const hearthStoneMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.88 })
          const brickMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.85 })
          const timberMantleMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.65 })
          const fireboxDarkMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.95 })
          const emberMat = new THREE.MeshBasicMaterial({ color: 0xf97316 })
          const ironPotMat = new THREE.MeshStandardMaterial({ color: 0x27272a, metalness: 0.85, roughness: 0.35 })

          const body = new THREE.Mesh(new THREE.BoxGeometry(hearthW, 1.55, 0.84), hearthStoneMat)
          body.position.y = 0.775
          body.castShadow = true
          body.receiveShadow = true

          const trimBrick = new THREE.Mesh(new THREE.BoxGeometry(hearthW * 0.96, 0.85, 0.87), brickMat)
          trimBrick.position.y = 0.425

          const mantle = new THREE.Mesh(new THREE.BoxGeometry(hearthW * 1.08, 0.12, 0.94), timberMantleMat)
          mantle.position.y = 1.58
          mantle.castShadow = true

          const chimney = new THREE.Mesh(new THREE.BoxGeometry(hearthW * 0.56, 1.1, 0.54), hearthStoneMat)
          chimney.position.y = 2.15
          chimney.castShadow = true

          const firebox = new THREE.Mesh(new THREE.BoxGeometry(hearthW * 0.58, 0.56, 0.20), fireboxDarkMat)
          firebox.position.set(0, 0.36, 0.36)

          const embers = new THREE.Mesh(new THREE.BoxGeometry(hearthW * 0.48, 0.14, 0.14), emberMat)
          embers.position.set(0, 0.18, 0.40)

          const log1 = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, hearthW * 0.42, 6), timberMantleMat)
          log1.rotation.z = Math.PI / 2 - 0.18
          log1.position.set(0, 0.24, 0.41)
          const log2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, hearthW * 0.38, 6), timberMantleMat)
          log2.rotation.z = Math.PI / 2 + 0.22
          log2.position.set(0, 0.26, 0.41)

          // Hanging iron cauldron / hook inside hearth
          const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 5), ironPotMat)
          hook.position.set(0, 0.52, 0.40)
          const kettle = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), ironPotMat)
          kettle.position.set(0, 0.38, 0.40)

          tvGroup.add(body, trimBrick, mantle, chimney, firebox, embers, log1, log2, hook, kettle)
        } else if (obs.type === 'market_stall') {
          const counter = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.72, 0.64), woodMat)
          counter.position.y = 0.36
          counter.castShadow = true
          const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.14, 0.82), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.7 }))
          canopy.position.y = 1.85
          canopy.rotation.x = 0.18
          canopy.castShadow = true
          tvGroup.add(counter, canopy)
        } else if (obs.type === 'hay_bale') {
          const hayMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.9 })
          const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.46, 0.52), hayMat)
          b1.position.y = 0.23
          b1.castShadow = true
          const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.42, 0.46), hayMat)
          b2.position.set(0.05, 0.66, 0)
          b2.rotation.y = 0.25
          tvGroup.add(b1, b2)
        } else if (obs.type === 'street_lantern') {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), woodMat)
          post.position.y = h / 2
          post.castShadow = true
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.08), woodMat)
          arm.position.set(0.16, h - 0.12, 0)
          const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.18), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }))
          lantern.position.set(0.32, h - 0.32, 0)
          tvGroup.add(post, arm, lantern)
        } else {
          // water_trough
          const trough = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.48, 0.48), woodMat)
          trough.position.y = 0.24
          trough.castShadow = true
          const waterPlane = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.06, 0.38), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.15 }))
          waterPlane.position.y = 0.46
          tvGroup.add(trough, waterPlane)
        }
        if (obs.rot) tvGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(tvGroup)
        continue
      } else if (obs.type === 'tiki_torch' || obs.type === 'tide_pool_rock') {
        // ISLAND & COASTAL EXPANDED ASSETS
        const isGroup = new THREE.Group()
        isGroup.position.set(cx, 0, cz)
        if (obs.type === 'tiki_torch') {
          const bamboo = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, h - 0.25, 6), new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.8 }))
          bamboo.position.y = (h - 0.25) / 2
          bamboo.castShadow = true
          const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 6), new THREE.MeshBasicMaterial({ color: 0xf97316 }))
          flame.position.y = h - 0.12
          isGroup.add(bamboo, flame)
        } else {
          const poolRock = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.48, 0.32, 8), stoneMat)
          poolRock.position.y = 0.16
          const poolWater = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 8), new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.1 }))
          poolWater.position.y = 0.30
          isGroup.add(poolRock, poolWater)
        }
        this.obstacleGroup.add(isGroup)
        continue
      } else if (obs.type === 'metro_entrance' || obs.type === 'newsstand' || obs.type === 'phone_booth' || obs.type === 'vending_automat' || obs.type === 'med_pod') {
        // MODERN CITY & FUTURISTIC CITY EXPANDED URBAN ASSETS
        const urbGroup = new THREE.Group()
        urbGroup.position.set(cx, 0, cz)
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.75 })
        const cyanMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 })
        const greenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e })

        if (obs.type === 'metro_entrance') {
          const railL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.88), steelMat)
          railL.position.set(-0.38, 0.475, 0)
          const railR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.88), steelMat)
          railR.position.set(0.38, 0.475, 0)
          const arch = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.18, 0.14), steelMat)
          arch.position.set(0, 1.85, -0.36)
          const globe = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), greenMat)
          globe.position.set(0, 2.08, -0.36)
          urbGroup.add(railL, railR, arch, globe)
        } else if (obs.type === 'newsstand') {
          const base = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.9, 0.64), steelMat)
          base.position.y = 0.45
          base.castShadow = true
          const roof = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.74), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.5 }))
          roof.position.y = 1.85
          urbGroup.add(base, roof)
        } else if (obs.type === 'phone_booth') {
          const booth = new THREE.Mesh(new THREE.BoxGeometry(0.58, h, 0.58), steelMat)
          booth.position.y = h / 2
          booth.castShadow = true
          const glass = new THREE.Mesh(new THREE.BoxGeometry(0.60, h * 0.7, 0.52), cyanMat)
          glass.position.y = h * 0.52
          urbGroup.add(booth, glass)
        } else if (obs.type === 'vending_automat') {
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.78, h, 0.52), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.85 }))
          body.position.y = h / 2
          body.castShadow = true
          const screen = new THREE.Mesh(new THREE.BoxGeometry(0.62, h * 0.55, 0.05), new THREE.MeshBasicMaterial({ color: 0xec4899 }))
          screen.position.set(0, h * 0.58, 0.25)
          urbGroup.add(body, screen)
        } else {
          // med_pod
          const podBase = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.36, 10), steelMat)
          podBase.position.y = 0.18
          const glassTube = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, h - 0.5, 10), greenMat)
          glassTube.position.y = 0.36 + (h - 0.5) / 2
          const podCap = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.2, 10), steelMat)
          podCap.position.y = h - 0.1
          urbGroup.add(podBase, glassTube, podCap)
        }
        if (obs.rot) urbGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(urbGroup)
        continue
      } else if (
        obs.type === 'coffin' ||
        obs.type === 'blood_fountain' ||
        obs.type === 'vampire_throne' ||
        obs.type === 'gothic_candelabra' ||
        obs.type === 'iron_portcullis' ||
        obs.type === 'gothic_mirror' ||
        obs.type === 'blood_chalice_pedestal'
      ) {
        // SANGUINE & GOTHIC VAMPIRE THEME ASSETS
        const sanGroup = new THREE.Group()
        sanGroup.position.set(cx, 0, cz)
        const darkEbonyMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.6 })
        const velvetRedMat = new THREE.MeshStandardMaterial({ color: 0x881337, roughness: 0.85 })
        const goldAccentMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.85, roughness: 0.2 })
        const bloodGlowMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, emissive: 0x9f1239, emissiveIntensity: 0.65, roughness: 0.2 })
        const wroughtIronMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.45, metalness: 0.85 })

        if (obs.type === 'coffin') {
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.42, 1.35), darkEbonyMat)
          body.position.y = 0.21
          body.castShadow = true
          const lid = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 1.39), darkEbonyMat)
          lid.position.y = 0.46
          lid.castShadow = true
          const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.65), goldAccentMat)
          crossV.position.set(0, 0.51, 0)
          const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.1), goldAccentMat)
          crossH.position.set(0, 0.51, -0.15)
          sanGroup.add(body, lid, crossV, crossH)
        } else if (obs.type === 'blood_fountain') {
          const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, 0.65, 8), wroughtIronMat)
          pedestal.position.y = 0.325
          pedestal.castShadow = true
          const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.45, 0.35, 12), darkEbonyMat)
          basin.position.y = 0.8
          basin.castShadow = true
          const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.06, 12), bloodGlowMat)
          liquid.position.y = 0.95
          const centerSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 0.65, 8), darkEbonyMat)
          centerSpire.position.y = 1.25
          centerSpire.castShadow = true
          const upperBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.22, 0.22, 8), darkEbonyMat)
          upperBasin.position.y = 1.6
          const upperLiquid = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 8), bloodGlowMat)
          upperLiquid.position.y = 1.7
          sanGroup.add(pedestal, basin, liquid, centerSpire, upperBasin, upperLiquid)
        } else if (obs.type === 'vampire_throne') {
          const dais = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.16, 0.95), darkEbonyMat)
          dais.position.y = 0.08
          dais.castShadow = true
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.36, 0.65), darkEbonyMat)
          seat.position.set(0, 0.34, 0)
          seat.castShadow = true
          const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.08, 0.58), velvetRedMat)
          cushion.position.set(0, 0.54, 0)
          const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.85, 0.12), darkEbonyMat)
          backrest.position.set(0, 1.25, -0.26)
          backrest.castShadow = true
          const leftWing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.1, 0.06), velvetRedMat)
          leftWing.position.set(-0.44, 1.45, -0.24)
          leftWing.rotation.z = 0.25
          const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.1, 0.06), velvetRedMat)
          rightWing.position.set(0.44, 1.45, -0.24)
          rightWing.rotation.z = -0.25
          const crest = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.45, 4), goldAccentMat)
          crest.position.set(0, 2.3, -0.26)
          crest.rotation.y = Math.PI / 4
          sanGroup.add(dais, seat, cushion, backrest, leftWing, rightWing, crest)
        } else if (obs.type === 'gothic_candelabra') {
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.14, 8), wroughtIronMat)
          base.position.y = 0.07
          base.castShadow = true
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, h - 0.45, 6), wroughtIronMat)
          stem.position.y = (h - 0.45) / 2 + 0.14
          stem.castShadow = true
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.05, 0.05), wroughtIronMat)
          bar.position.set(0, h - 0.4, 0)
          const candleOffsets = [-0.32, -0.16, 0, 0.16, 0.32]
          candleOffsets.forEach((ox) => {
            const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.24, 6), new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.3 }))
            candle.position.set(ox, h - 0.26, 0)
            const flame = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.11, 6), new THREE.MeshBasicMaterial({ color: 0xf43f5e }))
            flame.position.set(ox, h - 0.08, 0)
            sanGroup.add(candle, flame)
          })
          sanGroup.add(base, stem, bar)
        } else if (obs.type === 'iron_portcullis') {
          const postL = new THREE.Mesh(new THREE.BoxGeometry(0.14, h, 0.14), wroughtIronMat)
          postL.position.set(-0.42, h / 2, 0)
          postL.castShadow = true
          const postR = new THREE.Mesh(new THREE.BoxGeometry(0.14, h, 0.14), wroughtIronMat)
          postR.position.set(0.42, h / 2, 0)
          postR.castShadow = true
          const arch = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.18, 0.16), wroughtIronMat)
          arch.position.set(0, h - 0.09, 0)
          for (let b = 0; b < 5; b++) {
            const bx = -0.3 + b * 0.15
            const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, h - 0.28, 0.04), wroughtIronMat)
            bar.position.set(bx, (h - 0.28) / 2 + 0.1, 0)
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 4), wroughtIronMat)
            spike.position.set(bx, 0.06, 0)
            spike.rotation.x = Math.PI
            sanGroup.add(bar, spike)
          }
          const cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.04, 0.06), wroughtIronMat)
          cross1.position.set(0, h * 0.35, 0)
          const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.04, 0.06), wroughtIronMat)
          cross2.position.set(0, h * 0.7, 0)
          sanGroup.add(postL, postR, arch, cross1, cross2)
        } else if (obs.type === 'gothic_mirror') {
          const frame = new THREE.Mesh(new THREE.BoxGeometry(0.76, h - 0.15, 0.12), darkEbonyMat)
          frame.position.y = (h - 0.15) / 2
          frame.castShadow = true
          const glass = new THREE.Mesh(new THREE.BoxGeometry(0.62, h - 0.35, 0.03), new THREE.MeshStandardMaterial({ color: 0xd8b4fe, metalness: 0.95, roughness: 0.05 }))
          glass.position.set(0, (h - 0.15) / 2, 0.05)
          const goldCrest = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.3, 4), goldAccentMat)
          goldCrest.position.set(0, h - 0.02, 0)
          sanGroup.add(frame, glass, goldCrest)
        } else {
          // blood_chalice_pedestal
          const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 0.92, 8), darkEbonyMat)
          plinth.position.y = 0.46
          plinth.castShadow = true
          const cupStem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.14, 6), goldAccentMat)
          cupStem.position.y = 0.99
          const cupBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.08, 0.24, 8), goldAccentMat)
          cupBowl.position.y = 1.14
          const bloodFluid = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 8), bloodGlowMat)
          bloodFluid.position.y = 1.22
          sanGroup.add(plinth, cupStem, cupBowl, bloodFluid)
        }
        if (obs.rot) sanGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(sanGroup)
        continue
      } else if (
        obs.type === 'castle_turret' ||
        obs.type === 'suit_of_armor' ||
        obs.type === 'royal_throne' ||
        obs.type === 'grand_chandelier' ||
        obs.type === 'drawbridge_winch' ||
        obs.type === 'heraldic_banner' ||
        obs.type === 'castle_portcullis'
      ) {
        // CASTLE & ROYAL FORTRESS THEME ASSETS
        const casGroup = new THREE.Group()
        casGroup.position.set(cx, 0, cz)
        const ashlarStoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75 })
        const polishedSteelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.88, roughness: 0.22 })
        const royalGoldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.85, roughness: 0.25 })
        const royalBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.7 })
        const castleOakMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.7 })

        if (obs.type === 'castle_turret') {
          const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.58, h - 0.4, 12), ashlarStoneMat)
          tower.position.y = (h - 0.4) / 2
          tower.castShadow = true
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.56, 0.18, 12), ashlarStoneMat)
          rim.position.y = h - 0.31
          rim.castShadow = true
          for (let m = 0; m < 4; m++) {
            const angle = (m * Math.PI) / 2
            const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, 0.2), ashlarStoneMat)
            merlon.position.set(Math.cos(angle) * 0.48, h - 0.14, Math.sin(angle) * 0.48)
            merlon.castShadow = true
            casGroup.add(merlon)
          }
          const arrowSlit = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.06), new THREE.MeshBasicMaterial({ color: 0x0f172a }))
          arrowSlit.position.set(0, h * 0.52, 0.55)
          casGroup.add(tower, rim, arrowSlit)
        } else if (obs.type === 'suit_of_armor') {
          const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.12, 8), castleOakMat)
          stand.position.y = 0.06
          stand.castShadow = true
          const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.62, 6), polishedSteelMat)
          leftLeg.position.set(-0.13, 0.37, 0)
          const rightLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.62, 6), polishedSteelMat)
          rightLeg.position.set(0.13, 0.37, 0)
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.28), polishedSteelMat)
          torso.position.set(0, 0.95, 0)
          torso.castShadow = true
          const helm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), polishedSteelMat)
          helm.position.set(0, 1.38, 0)
          const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.06), new THREE.MeshBasicMaterial({ color: 0x09090b }))
          visor.position.set(0, 1.38, 0.14)
          const halberdShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, h, 6), castleOakMat)
          halberdShaft.position.set(0.34, h / 2, 0.1)
          const axeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.35, 0.03), polishedSteelMat)
          axeBlade.position.set(0.34, h - 0.25, 0.1)
          casGroup.add(stand, leftLeg, rightLeg, torso, helm, visor, halberdShaft, axeBlade)
        } else if (obs.type === 'royal_throne') {
          const step1 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 0.95), ashlarStoneMat)
          step1.position.y = 0.06
          const step2 = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.12, 0.8), ashlarStoneMat)
          step2.position.y = 0.18
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.32, 0.62), royalGoldMat)
          seat.position.set(0, 0.38, 0)
          seat.castShadow = true
          const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.56), royalBlueMat)
          cushion.position.set(0, 0.56, 0)
          const back = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.75, 0.1), royalGoldMat)
          back.position.set(0, 1.3, -0.25)
          back.castShadow = true
          const crownSpire = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.4, 4), royalGoldMat)
          crownSpire.position.set(0, 2.3, -0.25)
          crownSpire.rotation.y = Math.PI / 4
          casGroup.add(step1, step2, seat, cushion, back, crownSpire)
        } else if (obs.type === 'grand_chandelier') {
          const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.035, 6, 16), polishedSteelMat)
          outerRing.rotation.x = Math.PI / 2
          outerRing.position.y = h - 0.4
          const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.03, 6, 12), polishedSteelMat)
          innerRing.rotation.x = Math.PI / 2
          innerRing.position.y = h - 0.4
          const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 6), polishedSteelMat)
          chain.position.y = h - 0.05
          for (let i = 0; i < 6; i++) {
            const angle = (i * Math.PI) / 3
            const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6), new THREE.MeshStandardMaterial({ color: 0xfef3c7 }))
            candle.position.set(Math.cos(angle) * 0.48, h - 0.28, Math.sin(angle) * 0.48)
            const flame = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 6), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }))
            flame.position.set(Math.cos(angle) * 0.48, h - 0.12, Math.sin(angle) * 0.48)
            casGroup.add(candle, flame)
          }
          casGroup.add(outerRing, innerRing, chain)
        } else if (obs.type === 'drawbridge_winch') {
          const post1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, h, 0.14), castleOakMat)
          post1.position.set(-0.38, h / 2, 0)
          post1.castShadow = true
          const post2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, h, 0.14), castleOakMat)
          post2.position.set(0.38, h / 2, 0)
          post2.castShadow = true
          const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.65, 10), polishedSteelMat)
          drum.rotation.z = Math.PI / 2
          drum.position.set(0, h * 0.55, 0)
          const wheelL = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 8), polishedSteelMat)
          wheelL.rotation.z = Math.PI / 2
          wheelL.position.set(-0.35, h * 0.55, 0)
          const wheelR = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 8), polishedSteelMat)
          wheelR.rotation.z = Math.PI / 2
          wheelR.position.set(0.35, h * 0.55, 0)
          casGroup.add(post1, post2, drum, wheelL, wheelR)
        } else if (obs.type === 'heraldic_banner') {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, h, 6), polishedSteelMat)
          pole.position.y = h / 2
          pole.castShadow = true
          const crossbeam = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.82, 6), polishedSteelMat)
          crossbeam.rotation.z = Math.PI / 2
          crossbeam.position.set(0, h - 0.15, 0)
          const banner = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.45, 0.02), royalBlueMat)
          banner.position.set(0, h - 0.9, 0)
          const emblem = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.45, 0.03), royalGoldMat)
          emblem.position.set(0, h - 0.8, 0.01)
          casGroup.add(pole, crossbeam, banner, emblem)
        } else {
          // castle_portcullis
          const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), castleOakMat)
          frameL.position.set(-0.44, h / 2, 0)
          frameL.castShadow = true
          const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), castleOakMat)
          frameR.position.set(0.44, h / 2, 0)
          frameR.castShadow = true
          for (let i = 0; i < 4; i++) {
            const bx = -0.3 + i * 0.2
            const woodBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, h - 0.2, 0.08), castleOakMat)
            woodBar.position.set(bx, (h - 0.2) / 2 + 0.1, 0)
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), polishedSteelMat)
            spike.position.set(bx, 0.07, 0)
            spike.rotation.x = Math.PI
            casGroup.add(woodBar, spike)
          }
          const beam1 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.1), castleOakMat)
          beam1.position.set(0, h * 0.35, 0)
          const beam2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.1), castleOakMat)
          beam2.position.set(0, h * 0.75, 0)
          casGroup.add(frameL, frameR, beam1, beam2)
        }
        if (obs.rot) casGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(casGroup)
        continue
      } else if (
        obs.type === 'sewer_pipe_junction' ||
        obs.type === 'sewer_grate' ||
        obs.type === 'sewer_valve' ||
        obs.type === 'sludge_barrel' ||
        obs.type === 'iron_ladder' ||
        obs.type === 'drainage_culvert'
      ) {
        // SEWER & UNDER-AQUEDUCT THEME ASSETS
        const sewGroup = new THREE.Group()
        sewGroup.position.set(cx, 0, cz)
        const darkPipeMat = new THREE.MeshStandardMaterial({ color: 0x222a21, roughness: 0.5, metalness: 0.7 })
        const sludgeGreenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, emissive: 0x15803d, emissiveIntensity: 0.55, roughness: 0.2 })
        const redValveMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.6 })
        const sewerIronMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.8 })

        if (obs.type === 'sewer_pipe_junction') {
          const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.1, 10), darkPipeMat)
          mainPipe.rotation.z = Math.PI / 2
          mainPipe.position.y = 0.55
          mainPipe.castShadow = true
          const riserPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.75, 10), darkPipeMat)
          riserPipe.position.set(0, 0.95, 0)
          riserPipe.castShadow = true
          const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 8), redValveMat)
          gauge.rotation.x = Math.PI / 2
          gauge.position.set(0, 1.35, 0.2)
          sewGroup.add(mainPipe, riserPipe, gauge)
        } else if (obs.type === 'sewer_grate') {
          const rim = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.92), sewerIronMat)
          rim.position.y = 0.03
          for (let s = 0; s < 5; s++) {
            const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.8), darkPipeMat)
            bar.position.set(-0.3 + s * 0.15, 0.035, 0)
            sewGroup.add(bar)
          }
          const pitUnder = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 0.8), new THREE.MeshBasicMaterial({ color: 0x050505 }))
          pitUnder.position.y = 0.01
          sewGroup.add(rim, pitUnder)
        } else if (obs.type === 'sewer_valve') {
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, h - 0.25, 8), darkPipeMat)
          pipe.position.y = (h - 0.25) / 2
          pipe.castShadow = true
          const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 6, 16), redValveMat)
          wheel.rotation.x = Math.PI / 2
          wheel.position.y = h - 0.16
          const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 8), new THREE.MeshBasicMaterial({ color: 0xfef08a }))
          dial.rotation.x = Math.PI / 2
          dial.position.set(0, h * 0.6, 0.12)
          sewGroup.add(pipe, wheel, dial)
        } else if (obs.type === 'sludge_barrel') {
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.34, 0.9, 10), darkPipeMat)
          barrel.position.y = 0.45
          barrel.castShadow = true
          const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 10), sludgeGreenMat)
          pool.position.y = 0.91
          const drip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.04), sludgeGreenMat)
          drip.position.set(0.36, 0.6, 0)
          const groundPuddle = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.02, 8), sludgeGreenMat)
          groundPuddle.position.y = 0.01
          sewGroup.add(barrel, pool, drip, groundPuddle)
        } else if (obs.type === 'iron_ladder') {
          const railL = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, h, 6), sewerIronMat)
          railL.position.set(-0.2, h / 2, 0)
          railL.castShadow = true
          const railR = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, h, 6), sewerIronMat)
          railR.position.set(0.2, h / 2, 0)
          railR.castShadow = true
          for (let r = 0; r < 6; r++) {
            const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), sewerIronMat)
            rung.rotation.z = Math.PI / 2
            rung.position.set(0, 0.25 + r * (h / 7), 0)
            sewGroup.add(rung)
          }
          sewGroup.add(railL, railR)
        } else {
          // drainage_culvert
          const culvertArch = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.6, 12, 1, false, 0, Math.PI), darkPipeMat)
          culvertArch.rotation.z = Math.PI / 2
          culvertArch.position.y = 0.55
          culvertArch.castShadow = true
          const darkMouth = new THREE.Mesh(new THREE.CircleGeometry(0.5, 12), new THREE.MeshBasicMaterial({ color: 0x050505 }))
          darkMouth.position.set(0, 0.55, 0.31)
          const runOff = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.03, 0.5), sludgeGreenMat)
          runOff.position.set(0, 0.02, 0.4)
          sewGroup.add(culvertArch, darkMouth, runOff)
        }
        if (obs.rot) sewGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(sewGroup)
        continue
      } else if (
        obs.type === 'mountain_peak_crag' ||
        obs.type === 'mountain_cairn' ||
        obs.type === 'rope_bridge' ||
        obs.type === 'alpine_pine' ||
        obs.type === 'snow_boulder' ||
        obs.type === 'mountain_shrine'
      ) {
        // MOUNTAIN & ALPINE CRAG THEME ASSETS
        const mtnGroup = new THREE.Group()
        mtnGroup.position.set(cx, 0, cz)
        const slateRockMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9 })
        const pureSnowMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
        const pineBarkMat = new THREE.MeshStandardMaterial({ color: 0x5c3d2e, roughness: 0.85 })
        const pineNeedleMat = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.75 })

        if (obs.type === 'mountain_peak_crag') {
          const spire = new THREE.Mesh(new THREE.ConeGeometry(0.58, h, 5), slateRockMat)
          spire.position.y = h / 2
          spire.castShadow = true
          const snowCap = new THREE.Mesh(new THREE.ConeGeometry(0.34, h * 0.45, 5), pureSnowMat)
          snowCap.position.y = h * 0.78
          const subSpire = new THREE.Mesh(new THREE.ConeGeometry(0.38, h * 0.65, 5), slateRockMat)
          subSpire.position.set(0.28, (h * 0.65) / 2, 0.15)
          subSpire.castShadow = true
          mtnGroup.add(spire, snowCap, subSpire)
        } else if (obs.type === 'mountain_cairn') {
          const radii = [0.42, 0.34, 0.27, 0.2, 0.14]
          let currY = 0
          radii.forEach((r, idx) => {
            const hBlock = 0.22 - idx * 0.02
            const stone = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r, hBlock, 7), slateRockMat)
            stone.position.set((idx % 2 === 0 ? 0.02 : -0.02), currY + hBlock / 2, 0)
            stone.castShadow = true
            currY += hBlock
            mtnGroup.add(stone)
          })
          const ribbon = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 4, 12), new THREE.MeshBasicMaterial({ color: 0xef4444 }))
          ribbon.position.y = 0.65
          ribbon.rotation.x = Math.PI / 2
          mtnGroup.add(ribbon)
        } else if (obs.type === 'rope_bridge') {
          for (let p = 0; p < 6; p++) {
            const plank = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.14), pineBarkMat)
            plank.position.set(0, 0.08, -0.4 + p * 0.16)
            plank.castShadow = true
            mtnGroup.add(plank)
          }
          const ropeL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.9 }))
          ropeL.rotation.x = Math.PI / 2
          ropeL.position.set(-0.36, 0.28, 0)
          const ropeR = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.9 }))
          ropeR.rotation.x = Math.PI / 2
          ropeR.position.set(0.36, 0.28, 0)
          mtnGroup.add(ropeL, ropeR)
        } else if (obs.type === 'alpine_pine') {
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.2, 6), pineBarkMat)
          trunk.position.y = 0.6
          trunk.castShadow = true
          const tier1 = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.1, 7), pineNeedleMat)
          tier1.position.y = 1.3
          tier1.castShadow = true
          const tier2 = new THREE.Mesh(new THREE.ConeGeometry(0.54, 1.0, 7), pineNeedleMat)
          tier2.position.y = 2.0
          tier2.castShadow = true
          const tier3 = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.85, 7), pineNeedleMat)
          tier3.position.y = 2.65
          tier3.castShadow = true
          const snowTop = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.45, 7), pureSnowMat)
          snowTop.position.y = 2.9
          mtnGroup.add(trunk, tier1, tier2, tier3, snowTop)
        } else if (obs.type === 'snow_boulder') {
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 1), slateRockMat)
          rock.position.y = 0.52
          rock.scale.set(1.1, 0.85, 1.0)
          rock.castShadow = true
          const snow = new THREE.Mesh(new THREE.SphereGeometry(0.48, 8, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), pureSnowMat)
          snow.position.set(0, 0.72, 0)
          mtnGroup.add(rock, snow)
        } else {
          // mountain_shrine
          const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.22, 0.75), slateRockMat)
          plinth.position.y = 0.11
          plinth.castShadow = true
          for (const px of [-0.28, 0.28]) {
            for (const pz of [-0.28, 0.28]) {
              const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 0.08), pineBarkMat)
              post.position.set(px, 0.8, pz)
              mtnGroup.add(post)
            }
          }
          const roof = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.48, 4), slateRockMat)
          roof.rotation.y = Math.PI / 4
          roof.position.y = 1.65
          roof.castShadow = true
          const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.8 }))
          bell.position.y = 1.2
          mtnGroup.add(plinth, roof, bell)
        }
        if (obs.rot) mtnGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(mtnGroup)
        continue
      } else if (
        obs.type === 'windmill' ||
        obs.type === 'haystack' ||
        obs.type === 'split_rail_fence' ||
        obs.type === 'scarecrow' ||
        obs.type === 'prairie_cart' ||
        obs.type === 'grain_silo'
      ) {
        // PLAINS & PRAIRIE FARMLAND THEME ASSETS
        const plGroup = new THREE.Group()
        plGroup.position.set(cx, 0, cz)
        const timberMat = new THREE.MeshStandardMaterial({ color: 0x785338, roughness: 0.85 })
        const goldenStrawMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.95 })
        const ironWheelMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.35 })

        if (obs.type === 'windmill') {
          const stoneBase = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.68, 0.65, 10), new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.85 }))
          stoneBase.position.y = 0.325
          stoneBase.castShadow = true
          const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.40, 0.56, 2.15, 10), timberMat)
          tower.position.y = 1.65
          tower.castShadow = true
          const cap = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.82, 10), goldenStrawMat)
          cap.position.y = 3.12
          cap.castShadow = true
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.30, 8), ironWheelMat)
          hub.rotation.x = Math.PI / 2
          hub.position.set(0, 2.48, 0.45)
          const sailCanvasMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.75, side: THREE.DoubleSide })
          for (let b = 0; b < 4; b++) {
            const angle = (b * Math.PI) / 2 + Math.PI / 4
            const sailGroup = new THREE.Group()
            sailGroup.position.set(0, 2.48, 0.54)
            sailGroup.rotation.z = angle
            const spar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.35, 0.04), timberMat)
            spar.position.set(0, 0.68, 0)
            const sailCloth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.05, 0.015), sailCanvasMat)
            sailCloth.position.set(0.11, 0.78, 0.01)
            sailGroup.add(spar, sailCloth)
            plGroup.add(sailGroup)
          }
          plGroup.add(stoneBase, tower, cap, hub)
        } else if (obs.type === 'haystack') {
          // Layered rustic golden straw stack + bound hay bale + 3-tine pitchfork (no sphere-on-cone snowman)
          const baleDarkMat = new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.95 })
          const twineMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 })
          const baseMound = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.64, h * 0.48, 10), goldenStrawMat)
          baseMound.position.y = (h * 0.48) / 2
          baseMound.castShadow = true
          const midMound = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.54, h * 0.34, 10), baleDarkMat)
          midMound.position.y = h * 0.42 + (h * 0.34) / 2
          midMound.castShadow = true
          const topCap = new THREE.Mesh(new THREE.ConeGeometry(0.38, h * 0.32, 10), goldenStrawMat)
          topCap.position.y = h * 0.72 + (h * 0.32) / 2
          topCap.castShadow = true

          // Companion rectangular bound hay bale beside the stack
          const sideBale = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.30, 0.32), baleDarkMat)
          sideBale.position.set(-0.34, 0.15, 0.28)
          sideBale.rotation.y = 0.35
          sideBale.castShadow = true
          const baleTwine = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.31, 0.33), twineMat)
          baleTwine.position.copy(sideBale.position)
          baleTwine.rotation.y = 0.35

          // Pitchfork with 3 iron tines leaning against the stack
          const forkGroup = new THREE.Group()
          forkGroup.position.set(0.42, 0.62, 0.24)
          forkGroup.rotation.z = -0.32
          const forkShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 1.25, 6), timberMat)
          const forkBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 0.025), ironWheelMat)
          forkBar.position.set(0, -0.62, 0)
          for (const tx of [-0.07, 0, 0.07]) {
            const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.22, 5), ironWheelMat)
            tine.position.set(tx, -0.73, 0)
            forkGroup.add(tine)
          }
          forkGroup.add(forkShaft, forkBar)
          plGroup.add(baseMound, midMound, topCap, sideBale, baleTwine, forkGroup)
        } else if (obs.type === 'split_rail_fence') {
          // Low horizontal rustic pasture split-rail fence (never tall vertical ladders)
          const fenceH = Math.min(0.82, Math.max(0.65, h * 0.65))
          const spanLen = Math.max(w, d, 1)
          const postCount = Math.max(2, Math.round(spanLen) + 1)
          for (let pIdx = 0; pIdx < postCount; pIdx++) {
            const fx = -spanLen / 2 + 0.1 + (pIdx * (spanLen - 0.2)) / Math.max(1, postCount - 1)
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, fenceH, 6), timberMat)
            post.position.set(fx, fenceH / 2, 0)
            post.castShadow = true
            plGroup.add(post)
          }
          for (const railY of [fenceH * 0.36, fenceH * 0.76]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(spanLen * 0.96, 0.075, 0.065), timberMat)
            rail.position.set(0, railY, 0)
            rail.castShadow = true
            plGroup.add(rail)
          }
          if (obs.rot === undefined && (d > w || obs.x === 0 || obs.x === bp.width - 1)) {
            plGroup.rotation.y = Math.PI / 2
          }
        } else if (obs.type === 'scarecrow') {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, h, 6), timberMat)
          pole.position.y = h / 2
          pole.castShadow = true
          const arms = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.98, 6), timberMat)
          arms.rotation.z = Math.PI / 2
          arms.position.set(0, h * 0.72, 0)
          const tunic = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.24), new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 }))
          tunic.position.set(0, h * 0.64, 0)
          tunic.castShadow = true
          const strawCuffL = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 5), goldenStrawMat)
          strawCuffL.rotation.z = Math.PI / 2
          strawCuffL.position.set(-0.48, h * 0.72, 0)
          const strawCuffR = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 5), goldenStrawMat)
          strawCuffR.rotation.z = -Math.PI / 2
          strawCuffR.position.set(0.48, h * 0.72, 0)
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.9 }))
          head.position.set(0, h * 0.90, 0)
          const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 10), timberMat)
          hatBrim.position.set(0, h * 0.98, 0)
          const hatCrown = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 8), timberMat)
          hatCrown.position.set(0, h * 1.09, 0)
          plGroup.add(pole, arms, tunic, strawCuffL, strawCuffR, head, hatBrim, hatCrown)
        } else if (obs.type === 'prairie_cart') {
          const bed = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.10, 1.15), timberMat)
          bed.position.y = 0.34
          bed.castShadow = true
          const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 1.15), timberMat)
          wallL.position.set(-0.39, 0.52, 0)
          const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 1.15), timberMat)
          wallR.position.set(0.39, 0.52, 0)
          const wallB = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.28, 0.06), timberMat)
          wallB.position.set(0, 0.52, -0.54)
          const hayLoad = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.22, 0.85), goldenStrawMat)
          hayLoad.position.set(0, 0.48, -0.05)
          for (const wx of [-0.48, 0.48]) {
            const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.04, 6, 14), ironWheelMat)
            wheel.rotation.y = Math.PI / 2
            wheel.position.set(wx, 0.36, 0)
            wheel.castShadow = true
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.10, 8), timberMat)
            hub.rotation.z = Math.PI / 2
            hub.position.set(wx, 0.36, 0)
            plGroup.add(wheel, hub)
          }
          const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.75), timberMat)
          tongue.position.set(0, 0.28, 0.82)
          plGroup.add(bed, wallL, wallR, wallB, hayLoad, tongue)
        } else {
          // grain_silo
          const siloStoneMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.72 })
          const siloBody = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.60, h - 0.7, 14), siloStoneMat)
          siloBody.position.y = (h - 0.7) / 2
          siloBody.castShadow = true
          for (const bandFrac of [0.22, 0.48, 0.74]) {
            const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.59, 0.59, 0.045, 14), ironWheelMat)
            hoop.position.y = (h - 0.7) * bandFrac
            plGroup.add(hoop)
          }
          const chute = new THREE.Mesh(new THREE.BoxGeometry(0.18, (h - 0.7) * 0.82, 0.16), ironWheelMat)
          chute.position.set(0, (h - 0.7) * 0.45, 0.58)
          const siloRoof = new THREE.Mesh(new THREE.ConeGeometry(0.66, 0.72, 14), ironWheelMat)
          siloRoof.position.y = h - 0.35
          siloRoof.castShadow = true
          const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.22, 10), ironWheelMat)
          cupola.position.y = h + 0.04
          plGroup.add(siloBody, chute, siloRoof, cupola)
        }
        if (obs.rot) plGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(plGroup)
        continue
      } else if (
        obs.type === 'candy_cane' ||
        obs.type === 'giant_cupcake' ||
        obs.type === 'gingerbread_wall' ||
        obs.type === 'lollipop_tree' ||
        obs.type === 'jellybean_cluster' ||
        obs.type === 'frosting_fountain'
      ) {
        // DESSERT & SWEET CONFECTION THEME ASSETS
        const desGroup = new THREE.Group()
        desGroup.position.set(cx, 0, cz)
        const pureSugarMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 })
        const candyRedMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.25 })
        const pinkFrostingMat = new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.3 })
        const cookieMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 })

        if (obs.type === 'candy_cane') {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, h - 0.45, 10), pureSugarMat)
          stem.position.y = (h - 0.45) / 2
          stem.castShadow = true
          for (let r = 0; r < 4; r++) {
            const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.14, 10), candyRedMat)
            stripe.position.y = 0.35 + r * 0.45
            desGroup.add(stripe)
          }
          const hook = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.08, 8, 16, Math.PI), candyRedMat)
          hook.position.set(0.22, h - 0.45, 0)
          desGroup.add(stem, hook)
        } else if (obs.type === 'giant_cupcake') {
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.36, 0.62, 12), new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.5 }))
          cup.position.y = 0.31
          cup.castShadow = true
          const swirl1 = new THREE.Mesh(new THREE.SphereGeometry(0.52, 10, 8), pinkFrostingMat)
          swirl1.position.y = 0.8
          swirl1.castShadow = true
          const swirl2 = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), pinkFrostingMat)
          swirl2.position.y = 1.2
          const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.1, metalness: 0.3 }))
          cherry.position.y = 1.55
          desGroup.add(cup, swirl1, swirl2, cherry)
        } else if (obs.type === 'gingerbread_wall') {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.95, h, 0.28), cookieMat)
          wall.position.y = h / 2
          wall.castShadow = true
          const icingTop = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.08, 0.3), pureSugarMat)
          icingTop.position.y = h + 0.04
          const colors = [0x22c55e, 0xef4444, 0xeab308, 0x3b82f6]
          for (let g = 0; g < 4; g++) {
            const gumdrop = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshStandardMaterial({ color: colors[g], roughness: 0.2 }))
            gumdrop.position.set(-0.3 + (g % 2) * 0.6, 0.6 + Math.floor(g / 2) * 0.8, 0.15)
            desGroup.add(gumdrop)
          }
          desGroup.add(wall, icingTop)
        } else if (obs.type === 'lollipop_tree') {
          const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, h - 0.7, 8), pureSugarMat)
          stick.position.y = (h - 0.7) / 2
          stick.castShadow = true
          const pop = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.14, 16), pinkFrostingMat)
          pop.rotation.x = Math.PI / 2
          pop.position.y = h - 0.35
          pop.castShadow = true
          const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.04, 6, 16), candyRedMat)
          swirl.position.y = h - 0.35
          desGroup.add(stick, pop, swirl)
        } else if (obs.type === 'jellybean_cluster') {
          const beanColors = [0xef4444, 0x10b981, 0x8b5cf6]
          const offsets = [[-0.2, 0.18, 0], [0.2, 0.16, -0.1], [0, 0.22, 0.18]]
          offsets.forEach((pos, idx) => {
            const bean = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), new THREE.MeshStandardMaterial({ color: beanColors[idx], roughness: 0.15, transparent: true, opacity: 0.9 }))
            bean.scale.set(1.1, 0.8, 1.4)
            bean.position.set(pos[0], pos[1], pos[2])
            bean.castShadow = true
            desGroup.add(bean)
          })
        } else {
          // frosting_fountain
          const baseBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.44, 0.38, 10), pureSugarMat)
          baseBasin.position.y = 0.19
          baseBasin.castShadow = true
          const glaze = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 10), pinkFrostingMat)
          glaze.position.y = 0.38
          const topBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.26, 0.28, 10), pureSugarMat)
          topBasin.position.y = 0.8
          const topGlaze = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 10), pinkFrostingMat)
          topGlaze.position.y = 0.94
          desGroup.add(baseBasin, glaze, topBasin, topGlaze)
        }
        if (obs.rot) desGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(desGroup)
        continue
      } else if (
        obs.type === 'saguaro_cactus' ||
        obs.type === 'sandstone_pillar' ||
        obs.type === 'sand_dune_crest' ||
        obs.type === 'desert_oasis_well' ||
        obs.type === 'desert_tent' ||
        obs.type === 'sun_bleached_skull'
      ) {
        // ARID DESERT & SUNBAKED OASIS THEME ASSETS
        const dstGroup = new THREE.Group()
        dstGroup.position.set(cx, 0, cz)
        const cactusGreenMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 })
        const sandstoneMat = new THREE.MeshStandardMaterial({ color: 0xd4a359, roughness: 0.85 })
        const duneOchreMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.95 })
        const tentClothMat = new THREE.MeshStandardMaterial({ color: 0xbe123c, roughness: 0.75 })

        if (obs.type === 'saguaro_cactus') {
          const mainTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, h, 10), cactusGreenMat)
          mainTrunk.position.y = h / 2
          mainTrunk.castShadow = true
          // Left arm
          const armH1 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.32, 8), cactusGreenMat)
          armH1.rotation.z = Math.PI / 2
          armH1.position.set(-0.25, h * 0.45, 0)
          const armV1 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.68, 8), cactusGreenMat)
          armV1.position.set(-0.4, h * 0.75, 0)
          armV1.castShadow = true
          // Right arm
          const armH2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.32, 8), cactusGreenMat)
          armH2.rotation.z = Math.PI / 2
          armH2.position.set(0.25, h * 0.55, 0)
          const armV2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.58, 8), cactusGreenMat)
          armV2.position.set(0.4, h * 0.8, 0)
          armV2.castShadow = true
          dstGroup.add(mainTrunk, armH1, armV1, armH2, armV2)
        } else if (obs.type === 'sandstone_pillar') {
          const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 0.72), sandstoneMat)
          basePlinth.position.y = 0.11
          basePlinth.castShadow = true
          const column = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, h - 0.55, 12), sandstoneMat)
          column.position.y = (h - 0.55) / 2 + 0.22
          column.castShadow = true
          const capital = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.24, 0.68), sandstoneMat)
          capital.position.y = h - 0.12
          capital.castShadow = true
          dstGroup.add(basePlinth, column, capital)
        } else if (obs.type === 'sand_dune_crest') {
          const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 0.45, 12), duneOchreMat)
          mound.scale.set(1.4, 1.0, 0.65)
          mound.position.y = 0.225
          mound.castShadow = true
          const crestLine = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.08, 0.35), sandstoneMat)
          crestLine.position.set(0, 0.45, 0)
          crestLine.rotation.z = 0.08
          dstGroup.add(mound, crestLine)
        } else if (obs.type === 'desert_oasis_well') {
          const wellRing = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.58, 0.65, 10), sandstoneMat)
          wellRing.position.y = 0.325
          wellRing.castShadow = true
          const waterSurface = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 10), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.15 }))
          waterSurface.position.y = 0.4
          for (const px of [-0.44, 0.44]) {
            const timberPost = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 0.08), new THREE.MeshStandardMaterial({ color: 0x785338 }))
            timberPost.position.set(px, 0.85, 0)
            dstGroup.add(timberPost)
          }
          const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.65, 0.42, 4), tentClothMat)
          canopy.rotation.y = Math.PI / 4
          canopy.position.y = 1.65
          dstGroup.add(wellRing, waterSurface, canopy)
        } else if (obs.type === 'desert_tent') {
          for (const cx of [-0.45, 0.45]) {
            for (const cz of [-0.45, 0.45]) {
              const stake = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.15, 0.06), new THREE.MeshStandardMaterial({ color: 0x785338 }))
              stake.position.set(cx, 0.575, cz)
              dstGroup.add(stake)
            }
          }
          const tentTop = new THREE.Mesh(new THREE.ConeGeometry(0.78, 0.95, 4), tentClothMat)
          tentTop.rotation.y = Math.PI / 4
          tentTop.position.y = 1.45
          tentTop.castShadow = true
          dstGroup.add(tentTop)
        } else {
          // sun_bleached_skull
          const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 0.18, 10), sandstoneMat)
          mound.position.y = 0.09
          mound.castShadow = true
          const skullBox = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.52), new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.75 }))
          skullBox.position.set(0, 0.34, 0)
          skullBox.castShadow = true
          const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.52, 6), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }))
          hornL.rotation.z = Math.PI / 3
          hornL.position.set(-0.35, 0.48, -0.1)
          const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.52, 6), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }))
          hornR.rotation.z = -Math.PI / 3
          hornR.position.set(0.35, 0.48, -0.1)
          dstGroup.add(mound, skullBox, hornL, hornR)
        }
        if (obs.rot) dstGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(dstGroup)
        continue
      } else if (
        obs.type === 'siege_catapult' ||
        obs.type === 'wooden_watchtower' ||
        obs.type === 'merchant_wagon' ||
        obs.type === 'blacksmith_anvil' ||
        obs.type === 'gibbet_cage' ||
        obs.type === 'arcane_circle' ||
        obs.type === 'ballista_turret' ||
        obs.type === 'collapse_trap' ||
        obs.type === 'alchemist_workbench' ||
        obs.type === 'camp_tent_pavilion' ||
        obs.type === 'crane_gantry' ||
        obs.type === 'statue_gargoyle_perch' ||
        obs.type === 'holo_command_table' ||
        obs.type === 'server_mainframe' ||
        obs.type === 'treasure_hoard' ||
        obs.type === 'banner_war_standard' ||
        obs.type === 'timber_post' ||
        obs.type === 'bar_counter' ||
        obs.type === 'bed' ||
        obs.type === 'wardrobe' ||
        obs.type === 'study_desk' ||
        obs.type === 'potion_rack' ||
        obs.type === 'wine_rack' ||
        obs.type === 'pew_bench' ||
        obs.type === 'planning_map_table' ||
        obs.type === 'altar_lectern' ||
        obs.type === 'training_dummy' ||
        obs.type === 'prison_bars'
      ) {
        const spGroup = new THREE.Group()
        spGroup.position.set(cx, 0, cz)
        const spTimberMat = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.85 })
        const spDarkIronMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.82 })
        const spSteelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.9 })
        const spStoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 })

        if (obs.type === 'siege_catapult') {
          for (const sx of [-0.36, 0.36]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 1.15), spTimberMat)
            rail.position.set(sx, 0.22, 0)
            rail.castShadow = true
            spGroup.add(rail)
            for (const wz of [-0.38, 0.38]) {
              const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 12), spTimberMat)
              wheel.rotation.z = Math.PI / 2
              wheel.position.set(sx + (sx > 0 ? 0.08 : -0.08), 0.22, wz)
              wheel.castShadow = true
              const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 12), spDarkIronMat)
              rim.rotation.y = Math.PI / 2
              rim.position.copy(wheel.position)
              spGroup.add(wheel, rim)
            }
            const upright = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.12), spTimberMat)
            upright.position.set(sx, 0.78, -0.08)
            upright.castShadow = true
            spGroup.add(upright)
          }
          const cross = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.12, 0.14), spTimberMat)
          cross.position.set(0, 1.28, -0.08)
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 1.38), spTimberMat)
          arm.position.set(0, 0.88, 0.14)
          arm.rotation.x = -0.42
          arm.castShadow = true
          const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), spStoneMat)
          boulder.position.set(0, 0.72, 0.62)
          boulder.castShadow = true
          const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.74, 10), spDarkIronMat)
          drum.rotation.z = Math.PI / 2
          drum.position.set(0, 0.34, 0.35)
          spGroup.add(cross, arm, boulder, drum)
        } else if (obs.type === 'wooden_watchtower') {
          for (const px of [-0.4, 0.4]) {
            for (const pz of [-0.4, 0.4]) {
              const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.5, 0.12), spTimberMat)
              post.position.set(px, 1.75, pz)
              post.castShadow = true
              spGroup.add(post)
            }
          }
          const deck = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.12, 1.06), spTimberMat)
          deck.position.set(0, 2.15, 0)
          deck.castShadow = true
          deck.receiveShadow = true
          spGroup.add(deck)
          for (const rz of [-0.48, 0.48]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.42, 0.08), spTimberMat)
            rail.position.set(0, 2.42, rz)
            rail.castShadow = true
            spGroup.add(rail)
          }
          for (const rx of [-0.48, 0.48]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.9), spTimberMat)
            rail.position.set(rx, 2.42, 0)
            rail.castShadow = true
            spGroup.add(rail)
          }
          const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.35, 0.06), spTimberMat)
          ladder.position.set(0, 1.15, 0.56)
          ladder.rotation.x = 0.18
          const torchGlow = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), new THREE.MeshBasicMaterial({ color: 0xf97316 }))
          torchGlow.position.set(0.42, 2.72, 0.42)
          spGroup.add(ladder, torchGlow)
        } else if (obs.type === 'merchant_wagon') {
          const bed = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.14, 1.24), spTimberMat)
          bed.position.set(0, 0.42, 0)
          bed.castShadow = true
          spGroup.add(bed)
          for (const wx of [-0.45, 0.45]) {
            for (const wz of [-0.4, 0.4]) {
              const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 12), spTimberMat)
              wheel.rotation.z = Math.PI / 2
              wheel.position.set(wx, 0.24, wz)
              wheel.castShadow = true
              spGroup.add(wheel)
            }
          }
          const canvasMat = new THREE.MeshStandardMaterial({ color: 0xe7dec8, roughness: 0.9 })
          const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.96, 10, 1, false, 0, Math.PI), canvasMat)
          canopy.rotation.z = Math.PI / 2
          canopy.rotation.y = Math.PI / 2
          canopy.position.set(0, 0.9, -0.08)
          canopy.castShadow = true
          const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.22), spTimberMat)
          driverSeat.position.set(0, 0.58, 0.52)
          const rearCrate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.34), spTimberMat)
          rearCrate.position.set(0, 0.66, -0.45)
          spGroup.add(canopy, driverSeat, rearCrate)
        } else if (obs.type === 'blacksmith_anvil') {
          const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.5, 10), spTimberMat)
          stump.position.y = 0.25
          stump.castShadow = true
          const waist = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.38), spDarkIronMat)
          waist.position.y = 0.63
          const topFace = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.58), spDarkIronMat)
          topFace.position.y = 0.82
          topFace.castShadow = true
          const horn = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 8), spDarkIronMat)
          horn.rotation.x = Math.PI / 2
          horn.position.set(0, 0.82, 0.4)
          const glowingBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.36), new THREE.MeshBasicMaterial({ color: 0xf97316 }))
          glowingBlade.position.set(0, 0.92, 0.04)
          const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.08), spSteelMat)
          hammerHead.position.set(0.06, 0.94, -0.18)
          spGroup.add(stump, waist, topFace, horn, glowingBlade, hammerHead)
        } else if (obs.type === 'gibbet_cage') {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.55, 0.12), spTimberMat)
          post.position.set(-0.28, 1.275, 0)
          post.castShadow = true
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.11, 0.11), spTimberMat)
          arm.position.set(0, 2.5, 0)
          arm.castShadow = true
          const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.45, 6), spDarkIronMat)
          chain.position.set(0.2, 2.24, 0)
          const cageTop = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 8), spDarkIronMat)
          cageTop.position.set(0.2, 1.98, 0)
          const cageBot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 8), spDarkIronMat)
          cageBot.position.set(0.2, 1.28, 0)
          spGroup.add(post, arm, chain, cageTop, cageBot)
          for (let bi = 0; bi < 6; bi++) {
            const ang = (bi / 6) * Math.PI * 2
            const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 6), spDarkIronMat)
            bar.position.set(0.2 + Math.cos(ang) * 0.21, 1.63, Math.sin(ang) * 0.21)
            spGroup.add(bar)
          }
          const skull = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 }))
          skull.position.set(0.2, 1.72, 0)
          spGroup.add(skull)
        } else if (obs.type === 'arcane_circle') {
          const runeMat = new THREE.MeshBasicMaterial({ color: 0xa855f7 })
          const innerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.03, 6, 24), runeMat)
          outerRing.rotation.x = Math.PI / 2
          outerRing.position.y = 0.035
          const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.022, 6, 20), innerMat)
          innerRing.rotation.x = Math.PI / 2
          innerRing.position.y = 0.04
          const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.02, 20), new THREE.MeshStandardMaterial({ color: 0x1e1b4b, emissive: 0x4c1d95, emissiveIntensity: 0.6 }))
          disc.position.y = 0.015
          spGroup.add(outerRing, innerRing, disc)
          for (const [cxOff, czOff] of [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]]) {
            const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.14, 6), new THREE.MeshStandardMaterial({ color: 0xfef3c7 }))
            candle.position.set(cxOff, 0.08, czOff)
            const flame = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfde047 }))
            flame.position.set(cxOff, 0.18, czOff)
            spGroup.add(candle, flame)
          }
        } else if (obs.type === 'ballista_turret') {
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.36, 0.65, 6), spDarkIronMat)
          base.position.y = 0.325
          base.castShadow = true
          const stock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.95), spTimberMat)
          stock.position.set(0, 0.78, 0)
          stock.castShadow = true
          const armL = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.08), spSteelMat)
          armL.position.set(-0.28, 0.8, 0.25)
          armL.rotation.y = -0.25
          const armR = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.08), spSteelMat)
          armR.position.set(0.28, 0.8, 0.25)
          armR.rotation.y = 0.25
          const boltShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6), spTimberMat)
          boltShaft.rotation.x = Math.PI / 2
          boltShaft.position.set(0, 0.88, 0.1)
          const boltTip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 4), spSteelMat)
          boltTip.rotation.x = Math.PI / 2
          boltTip.position.set(0, 0.88, 0.6)
          spGroup.add(base, stock, armL, armR, boltShaft, boltTip)
        } else if (obs.type === 'collapse_trap') {
          const voidFloor = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.03, 0.86), new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.95 }))
          voidFloor.position.y = 0.015
          spGroup.add(voidFloor)
          for (const sx of [-0.22, 0.22]) {
            const slab = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, 0.84), spStoneMat)
            slab.position.set(sx, 0.06, 0)
            slab.rotation.z = sx < 0 ? -0.18 : 0.18
            slab.castShadow = true
            spGroup.add(slab)
          }
          for (const [kx, kz] of [[-0.14, -0.18], [0.14, -0.18], [0, 0.05], [-0.14, 0.22], [0.14, 0.22]]) {
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.22, 5), spSteelMat)
            spike.position.set(kx, 0.13, kz)
            spGroup.add(spike)
          }
        } else if (obs.type === 'alchemist_workbench') {
          const benchTop = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.08, 0.56), spTimberMat)
          benchTop.position.y = 0.72
          benchTop.castShadow = true
          spGroup.add(benchTop)
          for (const [lx, lz] of [[-0.38, -0.22], [0.38, -0.22], [-0.38, 0.22], [0.38, 0.22]]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.08), spTimberMat)
            leg.position.set(lx, 0.36, lz)
            spGroup.add(leg)
          }
          const flaskA = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.55 }))
          flaskA.position.set(-0.22, 0.88, 0)
          const flaskB = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.24, 8), new THREE.MeshStandardMaterial({ color: 0xd946ef, emissive: 0xa21caf, emissiveIntensity: 0.5 }))
          flaskB.position.set(0.05, 0.9, -0.06)
          const tome = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.18), new THREE.MeshStandardMaterial({ color: 0x7c2d12 }))
          tome.position.set(0.26, 0.79, 0.08)
          spGroup.add(flaskA, flaskB, tome)
        } else if (obs.type === 'camp_tent_pavilion') {
          const crimsonMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.75 })
          const goldTrimMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.65 })
          for (const [px, pz] of [[-0.44, -0.44], [0.44, -0.44], [-0.44, 0.44], [0.44, 0.44]]) {
            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 1.55, 8), spTimberMat)
            pole.position.set(px, 0.775, pz)
            pole.castShadow = true
            spGroup.add(pole)
          }
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.6, 1.25, 4), crimsonMat)
          body.rotation.y = Math.PI / 4
          body.position.y = 0.625
          body.castShadow = true
          const roof = new THREE.Mesh(new THREE.ConeGeometry(0.76, 1.15, 4), crimsonMat)
          roof.rotation.y = Math.PI / 4
          roof.position.y = 1.82
          roof.castShadow = true
          const finial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), goldTrimMat)
          finial.position.y = 2.48
          spGroup.add(body, roof, finial)
        } else if (obs.type === 'crane_gantry') {
          const ironRedMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.5, metalness: 0.65 })
          const base = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.36, 0.74), spStoneMat)
          base.position.y = 0.18
          base.castShadow = true
          const mast = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.75, 0.24), ironRedMat)
          mast.position.y = 1.55
          mast.castShadow = true
          const boom = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.45), ironRedMat)
          boom.position.set(0, 2.95, 0.45)
          boom.rotation.x = -0.32
          boom.castShadow = true
          const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.15, 6), spDarkIronMat)
          cable.position.set(0, 2.45, 1.05)
          const slungCrate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), spTimberMat)
          slungCrate.position.set(0, 1.72, 1.05)
          slungCrate.castShadow = true
          spGroup.add(base, mast, boom, cable, slungCrate)
        } else if (obs.type === 'statue_gargoyle_perch') {
          const ped = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.38, 0.62), spStoneMat)
          ped.position.y = 0.69
          ped.castShadow = true
          const cornice = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.14, 0.74), spStoneMat)
          cornice.position.y = 1.45
          const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), spStoneMat)
          body.position.set(0, 1.78, 0.06)
          body.castShadow = true
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.26), spStoneMat)
          head.position.set(0, 2.08, 0.18)
          for (const wx of [-0.3, 0.3]) {
            const wing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.58, 0.07), spStoneMat)
            wing.position.set(wx, 1.98, -0.14)
            wing.rotation.z = wx < 0 ? 0.38 : -0.38
            wing.castShadow = true
            spGroup.add(wing)
          }
          spGroup.add(ped, cornice, body, head)
        } else if (obs.type === 'holo_command_table') {
          const cyanMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.75 })
          const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.65, 8), spDarkIronMat)
          pedestal.position.y = 0.325
          pedestal.castShadow = true
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.56, 0.14, 8), spDarkIronMat)
          rim.position.y = 0.72
          rim.castShadow = true
          const holoRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.025, 6, 16), cyanMat)
          holoRing.rotation.x = Math.PI / 2
          holoRing.position.y = 0.82
          const holoCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), cyanMat)
          holoCore.position.y = 1.12
          const holoSpire = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.1), cyanMat)
          holoSpire.position.set(0.22, 0.98, -0.1)
          spGroup.add(pedestal, rim, holoRing, holoCore, holoSpire)
        } else if (obs.type === 'server_mainframe') {
          const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.76, 2.32, 0.66), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.85 }))
          cabinet.position.y = 1.16
          cabinet.castShadow = true
          spGroup.add(cabinet)
          const ledColors = [0x22c55e, 0x38bdf8, 0xf59e0b, 0xec4899]
          for (let li = 0; li < 6; li++) {
            const ledStrip = new THREE.Mesh(
              new THREE.BoxGeometry(0.56, 0.04, 0.69),
              new THREE.MeshBasicMaterial({ color: ledColors[li % ledColors.length] })
            )
            ledStrip.position.y = 0.36 + li * 0.34
            spGroup.add(ledStrip)
          }
        } else if (obs.type === 'treasure_hoard') {
          const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.22, metalness: 0.88 })
          const chestWoodMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.7 })
          const mound = new THREE.Mesh(new THREE.SphereGeometry(0.52, 12, 8), goldMat)
          mound.scale.set(1.25, 0.42, 1.15)
          mound.position.y = 0.16
          mound.castShadow = true
          const chest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.3, 0.32), chestWoodMat)
          chest.position.set(0.05, 0.38, -0.06)
          chest.rotation.y = 0.3
          chest.castShadow = true
          const goblet = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.05, 0.2, 8), goldMat)
          goblet.position.set(-0.28, 0.36, 0.22)
          const ruby = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.4 }))
          ruby.position.set(0.26, 0.32, 0.25)
          spGroup.add(mound, chest, goblet, ruby)
        } else if (obs.type === 'banner_war_standard') {
          // banner_war_standard
          const crimsonClothMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.75 })
          const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.8 })
          const bannerH = Math.min(2.65, h || 2.65)
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, bannerH, 8), spTimberMat)
          pole.position.y = bannerH / 2
          pole.castShadow = true
          const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 8), spDarkIronMat)
          crossbar.rotation.z = Math.PI / 2
          crossbar.position.y = Math.max(1.1, bannerH - 0.27)
          const clothH = Math.min(1.35, Math.max(0.7, bannerH - 0.7))
          const banner = new THREE.Mesh(new THREE.BoxGeometry(0.62, clothH, 0.04), crimsonClothMat)
          banner.position.set(0, crossbar.position.y - clothH / 2 - 0.04, 0.04)
          banner.castShadow = true
          const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), goldMat)
          crest.position.y = bannerH + 0.03
          spGroup.add(pole, crossbar, banner, crest)
        } else if (obs.type === 'timber_post' || obs.type === 'bar_counter' || obs.type === 'bed' || obs.type === 'wardrobe' || obs.type === 'study_desk' || obs.type === 'potion_rack' || obs.type === 'wine_rack' || obs.type === 'pew_bench' || obs.type === 'planning_map_table' || obs.type === 'altar_lectern' || obs.type === 'training_dummy' || obs.type === 'prison_bars') {
          const furnH = Math.min(1.55, h || 1.0)
          const furnMat = obs.type === 'prison_bars' ? spDarkIronMat : new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.72 })
          const block = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, furnH, d * 0.82), furnMat)
          block.position.y = furnH / 2
          block.castShadow = true
          block.receiveShadow = true
          spGroup.add(block)
        }
        if (obs.rot) spGroup.rotation.y = (obs.rot * Math.PI) / 180
        this.obstacleGroup.add(spGroup)
        continue
      } else {
        // Wall or seamless structural doorway: batched by architectural material for flush walls, lintels, caps & trim
        const wallKey = obs.wallStyle ? `style:${obs.wallStyle}` : `theme:${bp.theme}`
        let cachedMats = wallMatCache.get(wallKey)
        if (!cachedMats) {
          type MatSpec = {
            wall: ConstructorParameters<typeof THREE.MeshStandardMaterial>[0]
            cap: ConstructorParameters<typeof THREE.MeshStandardMaterial>[0]
            frame?: ConstructorParameters<typeof THREE.MeshStandardMaterial>[0]
          }
          const WALL_STYLE_SPECS: Record<string, MatSpec> = {
            timber: {
              wall: { color: 0xd6c5a5, roughness: 0.82 },
              cap: { color: 0x5c3a21, roughness: 0.72 },
              frame: { color: 0x4a2c16, roughness: 0.72 },
            },
            stone: {
              wall: { color: 0x475569, roughness: 0.85 },
              cap: { color: 0x64748b, roughness: 0.65, metalness: 0.15 },
              frame: { color: 0x334155, roughness: 0.68, metalness: 0.18 },
            },
            brick: {
              wall: { color: 0x7c2d12, roughness: 0.8 },
              cap: { color: 0x451a03, roughness: 0.65 },
              frame: { color: 0x3f1d0b, roughness: 0.72 },
            },
            sandstone: {
              wall: { color: 0xd4a359, roughness: 0.82 },
              cap: { color: 0xb45309, roughness: 0.6, metalness: 0.15 },
              frame: { color: 0x78350f, roughness: 0.7 },
            },
            marble: {
              wall: { color: 0xf8fafc, roughness: 0.28 },
              cap: { color: 0xf59e0b, metalness: 0.82, roughness: 0.22 },
              frame: { color: 0xd97706, metalness: 0.65, roughness: 0.28 },
            },
            metal: {
              wall: { color: 0x1e293b, roughness: 0.35, metalness: 0.75 },
              cap: { color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.45 },
              frame: { color: 0x0f172a, roughness: 0.32, metalness: 0.85 },
            },
            obsidian: {
              wall: { color: 0x18181b, roughness: 0.45, metalness: 0.35 },
              cap: { color: 0x991b1b, roughness: 0.4, metalness: 0.45 },
              frame: { color: 0x27272a, roughness: 0.38, metalness: 0.55 },
            },
          }
          const WALL_THEME_SPECS: Record<string, MatSpec> = {
            celestial: { wall: { color: 0xfffbeb, roughness: 0.25 }, cap: { color: 0xf59e0b, metalness: 0.85, roughness: 0.2 } },
            sky: { wall: { color: 0xf8fafc, roughness: 0.35 }, cap: { color: 0xfbbf24, metalness: 0.8, roughness: 0.25 } },
            abyssal: { wall: { color: 0x18181b, roughness: 0.85 }, cap: { color: 0x991b1b, roughness: 0.5, metalness: 0.4 } },
            space: { wall: { color: 0x0f172a, roughness: 0.35, metalness: 0.6 }, cap: { color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.6 } },
            cyberpunk: { wall: { color: 0x0f172a, roughness: 0.25, metalness: 0.8 }, cap: { color: 0xec4899, emissive: 0xbe185d, emissiveIntensity: 0.75 } },
            steampunk: { wall: { color: 0x451a03, roughness: 0.45, metalness: 0.65 }, cap: { color: 0xd97706, roughness: 0.25, metalness: 0.9 } },
            city: { wall: { color: 0x334155, roughness: 0.45, metalness: 0.4 }, cap: { color: 0x94a3b8, roughness: 0.35, metalness: 0.6 } },
            glacier: { wall: { color: 0x94a3b8, roughness: 0.4 }, cap: { color: 0xe0f2fe, roughness: 0.2, metalness: 0.3 } },
            sanguine: { wall: { color: 0x270714, roughness: 0.65, metalness: 0.2 }, cap: { color: 0x9f1239, roughness: 0.35, metalness: 0.5 } },
            castle: { wall: { color: 0x475569, roughness: 0.75 }, cap: { color: 0x64748b, roughness: 0.55, metalness: 0.2 } },
            sewer: { wall: { color: 0x1e2920, roughness: 0.85 }, cap: { color: 0x334d38, roughness: 0.7, metalness: 0.3 } },
            mountain: { wall: { color: 0x334155, roughness: 0.9 }, cap: { color: 0xe2e8f0, roughness: 0.4, metalness: 0.1 } },
            plains: { wall: { color: 0x785338, roughness: 0.8 }, cap: { color: 0xca8a04, roughness: 0.6, metalness: 0.15 } },
            dessert: { wall: { color: 0xf472b6, roughness: 0.3 }, cap: { color: 0xffffff, roughness: 0.2, metalness: 0.1 } },
            desert: { wall: { color: 0xd4a359, roughness: 0.85 }, cap: { color: 0xb45309, roughness: 0.6, metalness: 0.2 } },
          }
          const spec = obs.wallStyle ? WALL_STYLE_SPECS[obs.wallStyle] : WALL_THEME_SPECS[bp.theme]
          if (spec) {
            const capMat = new THREE.MeshStandardMaterial(spec.cap)
            cachedMats = {
              wallMat: new THREE.MeshStandardMaterial(spec.wall),
              capMat,
              frameMat: spec.frame ? new THREE.MeshStandardMaterial(spec.frame) : capMat,
            }
          } else if (bp.theme === 'tavern') {
            cachedMats = { wallMat: tavernWallMat, capMat: tavernTrimMat, frameMat: tavernTrimMat }
          } else {
            cachedMats = { wallMat: stoneMat, capMat: stoneMat, frameMat: stoneMat }
          }
          wallMatCache.set(wallKey, cachedMats)
        }

        const baseY = getElevationTierOffset(cx, cz)
        if (obs.type === 'archway') {
          // Seamless structural doorway: continuous header/cap/plinth integrated flush into adjacent structure walls
          const wallH = obs.h ?? 1.55
          const alongZ = d > w || Math.abs(((obs.rot ?? 0) % 180)) === 90
          const span = Math.max(w, d)
          const thick = Math.min(w, d)
          const jambW = span >= 1.6 ? 0.24 : 0.14
          const innerSpan = Math.max(0.6, span - jambW * 2)
          const openH = Math.min(wallH - 0.24, Math.max(1.18, wallH * 0.77))
          const headerH = Math.max(0.22, wallH - openH)
          const sideOffset = span / 2 - jambW / 2
          const casingT = 0.055
          const casingD = thick + 0.05

          const pushAlignedBox = (
            mat: THREE.Material,
            sLen: number,
            yLen: number,
            tLen: number,
            sOffset: number,
            yCenter: number
          ) => {
            const box = new THREE.BoxGeometry(alongZ ? tLen : sLen, yLen, alongZ ? sLen : tLen)
            box.translate(
              cx + (alongZ ? 0 : sOffset),
              baseY + yCenter,
              cz + (alongZ ? sOffset : 0)
            )
            pushWallGeo(mat, box)
          }

          // Side wall return cheeks (flush with adjacent walls)
          pushAlignedBox(cachedMats.wallMat, jambW, wallH, thick, -sideOffset, wallH / 2 + 0.003)
          pushAlignedBox(cachedMats.wallMat, jambW, wallH, thick, sideOffset, wallH / 2 + 0.003)
          // Upper wall lintel bridging cleanly between both cheeks
          pushAlignedBox(cachedMats.wallMat, innerSpan, headerH, thick, 0, openH + headerH / 2 + 0.003)
          // Continuous wall cap trim meeting adjacent wall caps edge-to-edge without overlap
          pushAlignedBox(cachedMats.capMat, Math.max(0.2, span - 0.06), 0.14, thick + 0.06, 0, wallH + 0.07)

          // Matching base plinth returns + optional timber waist rails
          const plinthSpan = Math.max(0.05, jambW - 0.025)
          const plinthOffset = span / 2 - 0.025 - plinthSpan / 2
          pushAlignedBox(cachedMats.capMat, plinthSpan, 0.22, thick + 0.05, -plinthOffset, 0.11)
          pushAlignedBox(cachedMats.capMat, plinthSpan, 0.22, thick + 0.05, plinthOffset, 0.11)
          if (obs.wallStyle === 'timber') {
            pushAlignedBox(cachedMats.capMat, plinthSpan, 0.09, thick + 0.04, -plinthOffset, wallH * 0.55)
            pushAlignedBox(cachedMats.capMat, plinthSpan, 0.09, thick + 0.04, plinthOffset, wallH * 0.55)
          }

          // Flush architectural doorframe casing + threshold sill inside the cutout
          const casingOffset = innerSpan / 2 - casingT / 2
          pushAlignedBox(cachedMats.frameMat, casingT, openH, casingD, -casingOffset, openH / 2 + 0.003)
          pushAlignedBox(cachedMats.frameMat, casingT, openH, casingD, casingOffset, openH / 2 + 0.003)
          pushAlignedBox(
            cachedMats.frameMat,
            Math.max(0.1, innerSpan - casingT * 2),
            casingT * 1.15,
            casingD + 0.01,
            0,
            openH - (casingT * 1.15) / 2 + 0.003
          )
          pushAlignedBox(cachedMats.frameMat, innerSpan, 0.035, thick + 0.03, 0, 0.0175)
          continue
        }

        if (obs.type === 'pillar' && obs.wallStyle) {
          // Interior structural pier matched cleanly to structure wall material & height (flush with cutaway walls)
          const wallH = obs.h ?? 1.55
          const plinth = new THREE.BoxGeometry(0.58, 0.20, 0.58)
          plinth.translate(cx, baseY + 0.10, cz)
          pushWallGeo(cachedMats.capMat, plinth)

          const shaftH = Math.max(0.4, wallH - 0.34)
          const shaft = new THREE.BoxGeometry(0.40, shaftH, 0.40)
          shaft.translate(cx, baseY + 0.20 + shaftH / 2, cz)
          pushWallGeo(cachedMats.wallMat, shaft)

          const collar = new THREE.BoxGeometry(0.46, 0.08, 0.46)
          collar.translate(cx, baseY + wallH * 0.55, cz)
          pushWallGeo(cachedMats.frameMat, collar)

          const capital = new THREE.BoxGeometry(0.60, 0.14, 0.60)
          capital.translate(cx, baseY + wallH - 0.07, cz)
          pushWallGeo(cachedMats.capMat, capital)
          continue
        }

        const wallGeo = new THREE.BoxGeometry(w, h, d)
        wallGeo.translate(cx, baseY + h / 2 + 0.003, cz)
        pushWallGeo(cachedMats.wallMat, wallGeo)

        const capGeo = new THREE.BoxGeometry(w + 0.06, 0.14, d + 0.06)
        capGeo.translate(cx, baseY + h + 0.07, cz)
        pushWallGeo(cachedMats.capMat, capGeo)

        if (obs.wallStyle) {
          const plinthGeo = new THREE.BoxGeometry(w + 0.05, 0.22, d + 0.05)
          plinthGeo.translate(cx, baseY + 0.11, cz)
          pushWallGeo(cachedMats.capMat, plinthGeo)

          if (obs.wallStyle === 'timber') {
            const waistGeo = new THREE.BoxGeometry(w + 0.04, 0.09, d + 0.04)
            waistGeo.translate(cx, baseY + h * 0.55, cz)
            pushWallGeo(cachedMats.capMat, waistGeo)
          }
        }
        continue
      }
    }

    // Emit merged static streetlight & wall batches (skips per-tile elevation post-pass via isInstancedProp)
    const addMergedBatch = (
      geos: THREE.BufferGeometry[],
      mat: THREE.Material,
      castShadow: boolean,
      receiveShadow: boolean
    ) => {
      const merged = safeMergeGeometries(geos)
      if (!merged) return
      const mesh = new THREE.Mesh(merged, mat)
      mesh.castShadow = castShadow
      mesh.receiveShadow = receiveShadow
      mesh.userData.isInstancedProp = true
      this.obstacleGroup.add(mesh)
    }

    if (streetLightBatch.poleGeos.length > 0) {
      addMergedBatch(streetLightBatch.poleGeos, streetLightBatch.poleMat, true, true)
      addMergedBatch(streetLightBatch.baseGeos, streetLightBatch.baseMat, false, true)
      addMergedBatch(streetLightBatch.bulbGeos, streetLightBatch.bulbMat, false, false)
      addMergedBatch(streetLightBatch.signGeos, streetLightBatch.signMat, false, true)
    } else {
      streetLightBatch.poleMat.dispose()
      streetLightBatch.baseMat.dispose()
      streetLightBatch.bulbMat.dispose()
      streetLightBatch.signMat.dispose()
    }

    for (const [mat, geos] of wallGeoBatches) {
      addMergedBatch(geos, mat, true, true)
    }

    // Elevate all deck/terrace obstacles onto their respective 2.5D height tier
    if (bp.heights && bp.heights.length > 0) {
      for (const child of this.obstacleGroup.children) {
        if (child.userData?.isInstancedProp) continue
        const gx = Math.floor(child.position.x)
        const gz = Math.floor(child.position.z)
        if (gx >= 0 && gx < bp.width && gz >= 0 && gz < bp.depth) {
          const tier = bp.heights[gz * bp.width + gx] || 0
          if (tier > 0 && child.position.y === 0) {
            child.position.y = tier * 0.45
          }
        }
      }
    }
  }

  public syncInteractables(interactables?: Interactable[]) {
    this.buildInteractables(interactables)
    if (this.currentBlueprint) {
      this.buildLightBeams(this.currentBlueprint)
      this.buildExits(this.currentBlueprint)
    }
  }

  private buildInteractables(interactables?: Interactable[]) {
    this.interactableAnimator.sync(
      interactables,
      this.interactableGroup,
      (x, z) => this.getElevationAt(x, z),
      this.assetLoader,
      this.getProtectedResources(),
      (grp) => {
        this.applyHdrEmissiveBoost(grp)
        this.markShadowsDirty()
      }
    )
    this.markShadowsDirty()
  }

  private buildLightBeams(bp: SceneBlueprint) {
    clearGroupAndDispose(this.beamGroup, this.getProtectedResources())
    const beams = computeLightBeams(bp)
    if (beams.segments.length === 0) return

    const up = new THREE.Vector3(0, 1, 0)
    for (const seg of beams.segments) {
      const y0 = this.getElevationAt(seg.fromX, seg.fromZ) + 0.72
      const y1 = this.getElevationAt(seg.toX, seg.toZ) + 0.72
      const p0 = new THREE.Vector3(seg.fromX + 0.5, y0, seg.fromZ + 0.5)
      const p1 = new THREE.Vector3(seg.toX + 0.5, y1, seg.toZ + 0.5)
      const diff = new THREE.Vector3().subVectors(p1, p0)
      const len = diff.length()
      if (len < 0.05) continue

      const quat = new THREE.Quaternion().setFromUnitVectors(up, diff.clone().normalize())
      const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5)

      const outerMat = new THREE.MeshBasicMaterial({
        color: seg.color,
        transparent: true,
        opacity: 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, len, 8), outerMat)
      outer.position.copy(mid)
      outer.quaternion.copy(quat)
      outer.userData.isBeamGlow = true

      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, len, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 })
      )
      core.position.copy(mid)
      core.quaternion.copy(quat)

      const impactOrb = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 10, 10),
        new THREE.MeshBasicMaterial({
          color: seg.color,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
      impactOrb.position.copy(p1)
      impactOrb.userData.isBeamGlow = true

      this.beamGroup.add(outer, core, impactOrb)
    }
  }

  private buildExits(bp: SceneBlueprint) {
    clearGroupAndDispose(this.exitGroup, this.getProtectedResources())
    if (!bp.exits?.length) return

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.72, metalness: 0.18 })
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.3 })

    for (const ex of bp.exits) {
      const grp = new THREE.Group()
      const elev = this.getElevationAt(ex.x, ex.z)
      grp.position.set(ex.x + 0.5, elev, ex.z + 0.5)
      if (ex.x <= 1) grp.rotation.y = Math.PI / 2
      else if (ex.x >= bp.width - 2) grp.rotation.y = -Math.PI / 2
      else if (ex.z >= bp.depth - 2) grp.rotation.y = Math.PI

      grp.userData = { exitId: ex.id, exitLabel: ex.label, exitLocked: Boolean(ex.locked) }

      const colL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 0.16), stoneMat)
      colL.position.set(-0.42, 0.675, 0)
      colL.castShadow = true
      const colR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 0.16), stoneMat)
      colR.position.set(0.42, 0.675, 0)
      colR.castShadow = true
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.18, 0.22), trimMat)
      lintel.position.set(0, 1.40, 0)
      lintel.castShadow = true

      const isLocked = Boolean(ex.locked)
      const padColor = isLocked ? 0xf59e0b : 0x34d399
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.36, 0.44, 24),
        new THREE.MeshBasicMaterial({ color: padColor, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.y = 0.015

      const veil = new THREE.Mesh(
        new THREE.PlaneGeometry(0.70, 1.18),
        new THREE.MeshBasicMaterial({
          color: isLocked ? 0xef4444 : 0x38bdf8,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: isLocked ? 0.34 : 0.20,
          depthWrite: false,
        })
      )
      veil.position.set(0, 0.64, 0)

      grp.add(colL, colR, lintel, ring, veil)

      if (isLocked) {
        const barMat = new THREE.MeshStandardMaterial({
          color: 0xd97706,
          emissive: 0xb45309,
          emissiveIntensity: 0.75,
          roughness: 0.3,
          metalness: 0.75,
        })
        const bar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.18, 8), barMat)
        bar1.position.set(-0.18, 0.64, 0)
        const bar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.18, 8), barMat)
        bar2.position.set(0.18, 0.64, 0)
        const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.76, 8), barMat)
        cross.rotation.z = Math.PI / 2
        cross.position.set(0, 0.68, 0)
        const sigil = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.12),
          new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
        )
        sigil.position.set(0, 0.68, 0.04)
        sigil.userData.isLockSigil = true
        grp.add(bar1, bar2, cross, sigil)
      }

      this.exitGroup.add(grp)
    }
  }

  private buildLights(lights?: SceneBlueprint['lights']) {
    this.lightingRig.buildSceneLights(lights, (x, z) => this.getElevationAt(x, z))
  }

  // -------------------------------------------------------------
  // Unit & Miniature Management
  // -------------------------------------------------------------
  private getEntityVisualKey(e: Entity): string {
    return JSON.stringify({
      appearance: e.appearance ?? null,
      template: e.template ?? null,
      mainHandStyle: e.equipment?.mainHand?.weaponStyle ?? null,
      headgearType: e.equipment?.head?.headgearType ?? null,
    })
  }

  public syncEntities(entities: Record<string, Entity>, activeTurnId?: string, selectedEntityId?: string) {
    this.entitiesMap = entities
    const existing = new Map<string, THREE.Object3D>()
    for (const child of this.unitGroup.children) {
      if (child.userData?.entityId) existing.set(child.userData.entityId, child)
    }

    const activeIds = new Set<string>()

    for (const [id, e] of Object.entries(entities)) {
      // Keep party members even if HP <= 0 (downed state). Hostile enemies are removed when HP <= 0.
      if (e.hp <= 0 && e.faction !== 'party') continue
      activeIds.add(id)

      const appearanceKey = this.getEntityVisualKey(e)
      let obj = existing.get(id)
      if (obj && obj.userData?.appearanceKey !== undefined && obj.userData.appearanceKey !== appearanceKey) {
        this.unitAnimator.unregisterUnit(id)
        this.unitGroup.remove(obj)
        disposeObject3D(obj, this.getProtectedResources())
        existing.delete(id)
        obj = undefined
      }
      if (obj && (obj.userData?.faction !== e.faction || obj.userData?.disposition !== e.disposition)) {
        const isEntityNpc = !e.template && (e.isNpc === true || e.faction === 'npc' || obj.userData?.isNpc === true || e.faction !== 'party')
        if (isEntityNpc) {
          // When a friendly NPC becomes hostile, their 3D model should NOT change - only their alignment/ring updates
          obj.userData.faction = e.faction
          obj.userData.disposition = e.disposition
          obj.userData.isNpc = true
          const plinthRing = obj.getObjectByName('plinthRing') as THREE.Mesh
          if (plinthRing) {
            const isHostile = e.disposition === 'hostile' || e.faction === 'enemy'
            const ringColor = isHostile ? 0x991b1b : e.disposition === 'neutral' ? 0xf59e0b : 0x10b981
            plinthRing.material = new THREE.MeshStandardMaterial({ color: ringColor, metalness: 0.8, roughness: 0.3 })
          }
          // Force redraw of overhead HP gauge to reflect hostile red bar
          obj.userData.lastHp = -1
        } else {
          this.unitAnimator.unregisterUnit(id)
          this.unitGroup.remove(obj)
          disposeObject3D(obj, this.getProtectedResources())
          existing.delete(id)
          obj = undefined
        }
      }
      if (!obj) {
        obj = this.createUnitToken(e)
        this.unitGroup.add(obj)
      }

      // If unit is not in an active waypoint movement animation or lunge, update its target pos
      if (!this.activeMovements.has(id) && !this.activeLunges.has(id)) {
        const targetX = e.x + 0.5
        const targetZ = e.z + 0.5
        // If distant (e.g. initial spawn or sudden reposition), snap immediately
        if (Math.hypot(obj.position.x - targetX, obj.position.z - targetZ) > 2.5) {
          obj.position.x = targetX
          obj.position.z = targetZ
        }
      }

      const isParty = e.faction === 'party'
      const isDowned = isParty && e.hp <= 0
      const isProne = Boolean(e.conditions?.some((c) => c.id === 'prone'))

      // Update model orientation for downed/prone vs standing state (cache modelRootRef to skip per-frame DFS)
      const modelRoot = (obj.userData.modelRootRef as THREE.Object3D | undefined) || obj.getObjectByName('modelRoot')
      if (modelRoot) {
        obj.userData.modelRootRef = modelRoot
        if (modelRoot.userData?.hasSkeletalRig) {
          modelRoot.rotation.x = 0
          modelRoot.position.y = 0
          modelRoot.position.z = 0
          this.unitAnimator.setDowned(id, isDowned || isProne)
        } else if (isDowned || isProne) {
          modelRoot.rotation.x = -Math.PI / 2
          modelRoot.position.y = 0.05
          modelRoot.position.z = -0.3
        } else {
          modelRoot.rotation.x = 0
          modelRoot.position.y = 0
          modelRoot.position.z = 0
        }
        CharacterAssembler.updateUnitCondition(modelRoot, e.hp / Math.max(1, e.maxHp), isDowned || isProne)
      }

      // Update HP bar if changed or if death saves/conditions changed
      const lastDeathSavesStr = JSON.stringify(e.deathSaves || null)
      const lastConditionsStr = (e.conditions || []).map((c) => c.id).sort().join(',')
      const isHidden = (e.conditions || []).some((c) => c.id === 'hidden')
      const wasHidden = !!obj.userData.isHidden

      if (isHidden !== wasHidden) {
        obj.userData.isHidden = isHidden
        if (!isHidden && wasHidden) {
          // Transitioned from Hidden to Revealed!
          this.spawnRevealBurst(obj.position.x, obj.position.y + 0.6, obj.position.z)
          this.spawnFloatingText(e.x, e.z, '👁️ REVEALED!', '#f59e0b')
        }
      }

      // Sync stealth / cloaking opacity on miniature model (cached flat material list, zero per-sync bone traversal)
      if (modelRoot) {
        modelRoot.userData.skipPostGbufferSubtree = true
        modelRoot.userData.excludeFromPostGbuffer = isHidden
        const targetOpacity = isHidden ? (isParty ? 0.35 : 0.0) : 1.0
        modelRoot.visible = targetOpacity > 0
        const stealthKey = `${isHidden ? (isParty ? 'party' : 'enemy') : 'visible'}:${modelRoot.children.length}`
        if (obj.userData.lastStealthKey !== stealthKey) {
          obj.userData.lastStealthKey = stealthKey
          const stealthMats = this.getStealthMaterials(modelRoot)
          for (const mat of stealthMats) {
            mat.transparent = isHidden
            mat.depthWrite = !isHidden
            mat.opacity = targetOpacity
            if ('forceSinglePass' in mat) {
              (mat as THREE.Material & { forceSinglePass: boolean }).forceSinglePass = true
            }
          }
        }
      }

      // Stealth Aura Ring (cache ref on unit userData)
      let stealthAura = (obj.userData.stealthAuraRef as THREE.Mesh | null | undefined) || (obj.getObjectByName('stealthAura') as THREE.Mesh | undefined)
      if (isHidden && !stealthAura) {
        const auraGeo = new THREE.TorusGeometry(0.44, 0.024, 8, 24)
        auraGeo.rotateX(Math.PI / 2)
        const auraMat = new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.55 })
        stealthAura = new THREE.Mesh(auraGeo, auraMat)
        stealthAura.name = 'stealthAura'
        stealthAura.position.y = 0.12
        obj.add(stealthAura)
        obj.userData.stealthAuraRef = stealthAura
      } else if (!isHidden && stealthAura) {
        obj.remove(stealthAura)
        stealthAura.geometry.dispose()
          ; (stealthAura.material as THREE.Material).dispose()
        obj.userData.stealthAuraRef = null
      } else if (stealthAura) {
        obj.userData.stealthAuraRef = stealthAura
      }

      if (
        obj.userData.lastHp !== e.hp ||
        obj.userData.lastDeathSavesStr !== lastDeathSavesStr ||
        obj.userData.lastDowned !== isDowned ||
        obj.userData.lastConditionsStr !== lastConditionsStr
      ) {
        obj.userData.lastHp = e.hp
        obj.userData.lastDeathSavesStr = lastDeathSavesStr
        obj.userData.lastDowned = isDowned
        obj.userData.lastConditionsStr = lastConditionsStr
        const hpSprite = obj.getObjectByName('hpBar') as THREE.Sprite
        if (hpSprite) {
          const hpCanvas = document.createElement('canvas')
          hpCanvas.width = 160
          hpCanvas.height = 28
          const ctx = hpCanvas.getContext('2d')
          if (ctx) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.85)'
            ctx.fillRect(0, 0, 160, 28)

            if (isDowned) {
              const ds = e.deathSaves
              if (ds?.dead) {
                ctx.fillStyle = '#ef4444'
                ctx.font = 'bold 12px sans-serif'
                ctx.textAlign = 'center'
                ctx.fillText('💀 PERISHED', 80, 19)
              } else if (ds?.stabilized) {
                ctx.fillStyle = '#38bdf8'
                ctx.font = 'bold 12px sans-serif'
                ctx.textAlign = 'center'
                ctx.fillText('💤 STABILIZED', 80, 19)
              } else {
                ctx.fillStyle = '#f87171'
                ctx.font = 'bold 11px sans-serif'
                ctx.textAlign = 'center'
                const s = ds?.successes || 0
                const f = ds?.failures || 0
                ctx.fillText(`💀 DOWNED (${s}✓ ${f}✗)`, 80, 19)
              }
              ctx.strokeStyle = '#ef4444'
            } else {
              const pct = Math.max(0, Math.min(1, e.hp / e.maxHp))
              ctx.fillStyle = e.faction === 'enemy' ? '#dc2626' : pct > 0.4 ? '#10b981' : '#f59e0b'
              ctx.fillRect(2, 2, Math.floor(156 * pct), 24)
              ctx.strokeStyle = isHidden ? '#a855f7' : '#d4af37'
              if (isHidden) {
                ctx.fillStyle = '#ffffff'
                ctx.font = 'bold 10px sans-serif'
                ctx.textAlign = 'right'
                ctx.fillText('🌫️ HIDDEN', 152, 18)
              }
            }
            ctx.lineWidth = 2
            ctx.strokeRect(1, 1, 158, 26)
          }
          hpSprite.material.map?.dispose()
          hpSprite.material.map = this.createUiOverlayTexture(hpCanvas)
          hpSprite.material.needsUpdate = true
          const raceProfile = getRacePhysicalProfile(e.race)
          hpSprite.position.y = this.computeHpBarY(e, raceProfile.scale.height, isDowned)
        }
      }

      // Sync live animated 3D condition overlays (burning, frozen, stunned, warded, etc.)
      this.statusVfxManager.syncUnit(
        id,
        obj,
        e.hp <= 0 ? [] : (e.conditions || []).map((c) => c.id)
      )

      // Selection / Active turn halo (cache ref on unit userData)
      const halo = (obj.userData.haloRef as THREE.Mesh | undefined) || (obj.getObjectByName('halo') as THREE.Mesh)
      if (halo) {
        obj.userData.haloRef = halo
        halo.visible = id === activeTurnId || id === selectedEntityId
        if (id === activeTurnId) {
          ; (halo.material as THREE.MeshBasicMaterial).color.set(isDowned ? 0xff4444 : 0xffcc00)
        } else {
          ; (halo.material as THREE.MeshBasicMaterial).color.set(isDowned ? 0x991b1b : 0x00d4ff)
        }
      }
    }

    // Remove dead/unspawned and reclaim GPU geometries/materials
    const protectedSet = this.getProtectedResources()
    for (const [id, child] of existing) {
      if (!activeIds.has(id)) {
        this.statusVfxManager.removeUnit(id)
        this.unitAnimator.unregisterUnit(id)
        this.unitGroup.remove(child)
        disposeObject3D(child, protectedSet)
      }
    }
    this.markShadowsDirty()
  }

  private createUnitToken(e: Entity): THREE.Group {
    const isParty = e.faction === 'party'
    const isNpc = !e.template && (e.isNpc === true || e.faction === 'npc' || !isParty)
    const safeName = (e.name || '').toLowerCase()

    try {
      const group = new THREE.Group()
      const elev = this.getElevationAt(e.x, e.z)
      group.position.set(e.x + 0.5, elev, e.z + 0.5)
      group.userData = {
        entityId: e.id,
        faction: e.faction,
        disposition: e.disposition,
        isNpc,
        appearanceKey: this.getEntityVisualKey(e),
      }

      const raceProfile = getRacePhysicalProfile(e.race)
      const raceScale = raceProfile.scale

      // Full-cell Hit Collider (scaled to match physical race stature)
      const hitBoxHeight = 1.8 * raceScale.height
      const hitBox = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48 * raceScale.width, 0.48 * raceScale.width, hitBoxHeight, 12),
        new THREE.MeshBasicMaterial({ visible: false, transparent: true, opacity: 0 })
      )
      hitBox.position.y = hitBoxHeight / 2
      hitBox.name = 'hitBox'
      hitBox.userData = { entityId: e.id }
      group.add(hitBox)

      // Visual Model Root: Holds miniature meshes so it can be tilted flat on the ground when downed
      const modelRoot = new THREE.Group()
      modelRoot.name = 'modelRoot'
      modelRoot.userData.skipPostGbufferSubtree = true
      group.userData.modelRootRef = modelRoot
      group.add(modelRoot)

      // Apply miniature visual scale based on enemy template or boss status
      if (e.template && ENEMY_TEMPLATES[e.template]?.scale) {
        const s = ENEMY_TEMPLATES[e.template].scale
        modelRoot.scale.set(s, s, s)
      } else if (e.isBoss) {
        modelRoot.scale.set(1.45, 1.45, 1.45)
      }

      const app: Partial<Appearance> = e.appearance || {}
      let initialCloth = isParty ? '#2e86de' : isNpc ? (e.color || '#d4a373') : '#c0392b'
      if (isNpc && safeName.includes('barkeep')) initialCloth = '#78350f'
      if (isNpc && safeName.includes('ranger')) initialCloth = '#1e3a1e'
      if (isNpc && safeName.includes('merchant')) initialCloth = '#0284c7'
      const clothColor = new THREE.Color(app.cloth || initialCloth)
      const accentColor = new THREE.Color(app.accent || '#d4af37')
      const skinColor = new THREE.Color(app.skin || '#f5d7b5')
      const hairColor = new THREE.Color(app.hair || '#2c3e50')
      const steelColor = new THREE.Color(0x718096)
      const darkSteelColor = new THREE.Color(0x2d3748)
      const goldColor = new THREE.Color(0xd4af37)
      const woodColor = new THREE.Color(0x5a3d28)

      const clothMat = new THREE.MeshStandardMaterial({ color: clothColor, roughness: 0.65 })
      const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, metalness: 0.6, roughness: 0.35 })
      const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.7 })
      const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.8 })
      const steelMat = new THREE.MeshStandardMaterial({ color: steelColor, metalness: 0.75, roughness: 0.25 })
      const darkSteelMat = new THREE.MeshStandardMaterial({ color: darkSteelColor, metalness: 0.8, roughness: 0.3 })
      const goldMat = new THREE.MeshStandardMaterial({ color: goldColor, metalness: 0.85, roughness: 0.2 })
      const woodMat = new THREE.MeshStandardMaterial({ color: woodColor, roughness: 0.7 })

      // 1. Tabletop Miniature Plinth (Detailed Tiered Stone & Beveled Base)
      const plinthMat = new THREE.MeshStandardMaterial({ color: 0x181a20, metalness: 0.5, roughness: 0.4 })
      const stoneSlateMat = new THREE.MeshStandardMaterial({ color: 0x2a2e39, roughness: 0.85, metalness: 0.15 })
      const plinthBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.44, 0.08, 24),
        plinthMat
      )
      plinthBase.position.y = 0.042
      plinthBase.receiveShadow = true
      modelRoot.add(plinthBase)

      // Upper beveled inner plinth step
      const plinthStep = new THREE.Mesh(
        new THREE.CylinderGeometry(0.34, 0.37, 0.03, 20),
        stoneSlateMat
      )
      plinthStep.position.y = 0.092
      plinthStep.receiveShadow = true
      modelRoot.add(plinthStep)

      // Sculpted Cobblestone / Flagstone Relief Pads on Top of Plinth
      const flagstoneOffsets = [
        { x: -0.12, z: 0.10, w: 0.16, d: 0.14, rot: 0.2 },
        { x: 0.13, z: 0.09, w: 0.15, d: 0.13, rot: -0.3 },
        { x: -0.10, z: -0.12, w: 0.15, d: 0.15, rot: 0.4 },
        { x: 0.11, z: -0.11, w: 0.17, d: 0.14, rot: -0.15 },
      ]
      for (const fs of flagstoneOffsets) {
        const stonePad = new THREE.Mesh(
          new THREE.BoxGeometry(fs.w, 0.014, fs.d),
          stoneSlateMat
        )
        stonePad.position.set(fs.x, 0.105, fs.z)
        stonePad.rotation.y = fs.rot
        stonePad.receiveShadow = true
        modelRoot.add(stonePad)
      }

      // Plinth Metallic Rim / Ring Accent (Gold for Party, Green for Friendly NPCs, Amber for Neutral, Red for Enemies, Radiant Gold for Bosses)
      let ringMat: THREE.Material = goldMat
      if (e.isBoss) {
        ringMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.9, roughness: 0.2, emissive: 0xb45309, emissiveIntensity: 0.6 })
      } else if (isParty) {
        ringMat = goldMat
      } else if (isNpc) {
        if (e.disposition === 'friendly') {
          ringMat = new THREE.MeshStandardMaterial({ color: 0x10b981, metalness: 0.7, roughness: 0.3 })
        } else if (e.disposition === 'neutral') {
          ringMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.7, roughness: 0.3 })
        } else {
          ringMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, metalness: 0.8, roughness: 0.3 })
        }
      } else {
        ringMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, metalness: 0.8, roughness: 0.3 })
      }

      const plinthRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.41, 0.022, 8, 24),
        ringMat
      )
      plinthRing.rotation.x = Math.PI / 2
      plinthRing.position.y = 0.082
      plinthRing.name = 'plinthRing'
      modelRoot.add(plinthRing)

      // Cardinal Metallic Studs on Plinth Rim
      for (let c = 0; c < 4; c++) {
        const ang = (c * Math.PI) / 2 + Math.PI / 4
        const stud = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), ringMat)
        stud.position.set(Math.cos(ang) * 0.41, 0.088, Math.sin(ang) * 0.41)
        modelRoot.add(stud)
      }

      // Boss Legendary Ground Aura
      if (e.isBoss) {
        const bossAuraGeo = new THREE.RingGeometry(0.46, 0.58, 32)
        const bossAuraMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
        const bossAura = new THREE.Mesh(bossAuraGeo, bossAuraMat)
        bossAura.rotation.x = -Math.PI / 2
        bossAura.position.y = 0.02
        modelRoot.add(bossAura)
      }

      // Extract NPC Role profile if applicable
      const roleStr = `${e.role || ''} ${safeName} ${e.description || ''}`.toLowerCase()
      const isNpcMerchant = isNpc && (roleStr.includes('merchant') || roleStr.includes('trader') || roleStr.includes('appraiser') || roleStr.includes('peddler') || roleStr.includes('shopkeeper') || roleStr.includes('caravan'))
      const isNpcSmith = isNpc && (roleStr.includes('smith') || roleStr.includes('forge') || roleStr.includes('armorer') || roleStr.includes('ironmonger'))
      const isNpcPriest = isNpc && (roleStr.includes('priest') || roleStr.includes('cleric') || roleStr.includes('healer') || roleStr.includes('seer') || roleStr.includes('vigil') || roleStr.includes('acolyte') || roleStr.includes('abbot'))
      const isNpcMage = isNpc && (roleStr.includes('archivist') || roleStr.includes('scholar') || roleStr.includes('mage') || roleStr.includes('wizard') || roleStr.includes('arcane') || roleStr.includes('observer') || roleStr.includes('stargazer') || roleStr.includes('chronicler') || roleStr.includes('librarian'))
      const isNpcBard = isNpc && (roleStr.includes('minstrel') || roleStr.includes('bard') || roleStr.includes('balladeer') || roleStr.includes('skald') || roleStr.includes('troubadour') || roleStr.includes('poet'))
      const isNpcRanger = isNpc && (roleStr.includes('ranger') || roleStr.includes('scout') || roleStr.includes('tracker') || roleStr.includes('hunter') || roleStr.includes('hermit') || roleStr.includes('warden') || roleStr.includes('delver'))
      const isNpcKnight = isNpc && (roleStr.includes('captain') || roleStr.includes('guard') || roleStr.includes('watch') || roleStr.includes('knight') || roleStr.includes('sentinel') || roleStr.includes('soldier') || roleStr.includes('veteran') || roleStr.includes('commander'))
      const isNpcSailor = isNpc && (roleStr.includes('sailor') || roleStr.includes('pirate') || roleStr.includes('mariner') || roleStr.includes('navigator') || roleStr.includes('corsair') || roleStr.includes('dockmaster'))
      const isNpcDruid = isNpc && (roleStr.includes('witch') || roleStr.includes('druid') || roleStr.includes('shaman') || roleStr.includes('herbalist'))
      const isNpcBarkeep = isNpc && (roleStr.includes('barkeep') || roleStr.includes('tavern') || roleStr.includes('innkeeper'))

      // Determine Body Type & Silhouette
      let bodyType = app.bodyType
      if (!bodyType) {
        if (isNpcSmith || isNpcKnight) bodyType = 'bulky'
        else if (isNpcPriest || isNpcMage || isNpcDruid) bodyType = 'robed'
        else if (isNpcBard || isNpcRanger) bodyType = 'slender'
        else if (e.archetype === 'vanguard') bodyType = 'bulky'
        else if (e.archetype === 'arcanist') bodyType = 'robed'
        else if (e.archetype === 'shadowblade') bodyType = 'slender'
        else if (e.archetype === 'warden') bodyType = 'average'
        else bodyType = 'average'
      }

      // Determine Weapon Style
      let weaponStyle = app.weaponStyle
      if (!weaponStyle) {
        if (isNpc) {
          if (isNpcMerchant) weaponStyle = 'scales_ledger' as any
          else if (isNpcSmith) weaponStyle = 'hammer_tongs' as any
          else if (isNpcPriest) weaponStyle = 'chalice_staff' as any
          else if (isNpcMage) weaponStyle = 'grimoire_wand' as any
          else if (isNpcBard) weaponStyle = 'lute' as any
          else if (isNpcRanger) weaponStyle = 'bow'
          else if (isNpcKnight) weaponStyle = 'sword_shield'
          else if (isNpcSailor) weaponStyle = 'spyglass_cutlass' as any
          else if (isNpcDruid) weaponStyle = 'staff'
          else if (safeName.includes('guard')) weaponStyle = 'sword_shield'
          else weaponStyle = 'none' as any
        } else if (e.archetype === 'vanguard') weaponStyle = 'sword_shield'
        else if (e.archetype === 'arcanist') weaponStyle = 'staff'
        else if (e.archetype === 'shadowblade') weaponStyle = 'dual_daggers'
        else if (e.archetype === 'warden') weaponStyle = 'bow'
        else weaponStyle = 'sword_shield'
      }

      // Determine Armor Theme & Back Style (automatically matched to starting/current zone if unspecified)
      const armorTheme: ArmorTheme = app.armorTheme || resolveArmorThemeForScene(this.currentBlueprint?.theme)
      const backStyle: BackStyle = app.backStyle || 'auto'

      // Determine Headgear
      let headgear = app.headgear
      if (headgear === undefined || headgear === 0) {
        if (isNpc) {
          if (isNpcMerchant || isNpcBard) headgear = 'feather_beret'
          else if (isNpcSailor) headgear = 'tricorn'
          else if (isNpcPriest) headgear = 'halo'
          else if (isNpcMage) headgear = armorTheme === 'steampunk' ? 'brass_goggles' : 'wizard_hat'
          else if (isNpcRanger) headgear = 'hood'
          else if (isNpcKnight) headgear = armorTheme === 'scifi' ? 'scifi_visor' : 'helm'
          else if (isNpcDruid) headgear = 'antler_crown'
          else if (safeName.includes('ranger')) headgear = 'hood'
          else if (safeName.includes('guard')) headgear = armorTheme === 'scifi' ? 'scifi_visor' : 'helm'
          else headgear = 'none'
        } else if (e.archetype === 'vanguard') {
          headgear =
            armorTheme === 'scifi'
              ? 'scifi_visor'
              : armorTheme === 'celestial'
                ? 'winged_helm'
                : armorTheme === 'wilderness'
                  ? 'horned_helm'
                  : 'helm'
        } else if (e.archetype === 'arcanist') {
          headgear = armorTheme === 'steampunk' ? 'brass_goggles' : armorTheme === 'celestial' ? 'circlet' : 'wizard_hat'
        } else if (e.archetype === 'shadowblade') {
          headgear = armorTheme === 'scifi' ? 'scifi_visor' : armorTheme === 'steampunk' ? 'brass_goggles' : 'hood'
        } else if (e.archetype === 'warden') {
          headgear = 'antler_crown'
        } else {
          headgear = 'none'
        }
      }
      if (headgear === 1) headgear = 'hood'
      if (headgear === 2) headgear = 'helm'
      if (headgear === 3) headgear = 'wizard_hat'
      if (headgear === 4) headgear = 'antler_crown'
      if (headgear === 5) headgear = 'horns'
      // Upgrade generic 'helm' to 'scifi_visor' only when wearing the Cyber-Void Sci-Fi armor theme
      if (headgear === 'helm' && armorTheme === 'scifi') {
        headgear = 'scifi_visor'
      }

      // Tag tabletop plinth geometry so async rig upgrades preserve plinths while replacing all figure geometry
      for (const plinthChild of modelRoot.children) {
        plinthChild.userData.isPlinthPart = true
      }
      modelRoot.userData.hasExplicitPlinthFlags = true

      // ==========================================
      // ENEMY DIFFERENTIATION (Monsters only, not NPCs)
      // ==========================================
      if (e.faction === 'enemy' && !isNpc) {
        const figureGroup = new THREE.Group()
        figureGroup.name = 'figureGroup'
        figureGroup.userData.isFallbackFigure = true
        modelRoot.add(figureGroup)
        const template = (e.template || 'gnarlkin_raider').toLowerCase()
        const nameLower = safeName.toLowerCase()

        const isDragon =
          template.includes('dragon') ||
          template.includes('drake') ||
          template.includes('storm_sovereign') ||
          nameLower.includes('dragon') ||
          nameLower.includes('drake') ||
          nameLower.includes('wyrm')

        const isMindFlayer =
          template.includes('mind_flayer') ||
          template.includes('ulitharid') ||
          template.includes('illithid') ||
          nameLower.includes('mind flayer') ||
          nameLower.includes('ulitharid') ||
          nameLower.includes('illithid')

        const isBeholder =
          template.includes('beholder') ||
          template.includes('spectator') ||
          nameLower.includes('beholder') ||
          nameLower.includes('spectator') ||
          nameLower.includes('tyrant')

        const isSpider =
          template.includes('spider') ||
          template.includes('arachnid') ||
          nameLower.includes('spider') ||
          nameLower.includes('arachnid') ||
          nameLower.includes('weaver')

        const isOwlbear =
          template.includes('owlbear') ||
          nameLower.includes('owlbear')

        const isDisplacerBeast =
          template.includes('displacer') ||
          nameLower.includes('displacer')

        const isSkeleton =
          template.includes('skeleton') ||
          nameLower.includes('skeleton') ||
          nameLower.includes('skeletal')

        const isMimic =
          template.includes('mimic') ||
          nameLower.includes('mimic')

        const isIntellectDevourer =
          template.includes('intellect_devourer') ||
          nameLower.includes('intellect devourer') ||
          nameLower.includes('walking brain')

        const isGithyanki =
          template.includes('githyanki') ||
          nameLower.includes('githyanki') ||
          nameLower.includes('kith\'rak')

        const isHobgoblin =
          template.includes('hobgoblin') ||
          nameLower.includes('hobgoblin')

        const isGnoll =
          template.includes('gnoll') ||
          nameLower.includes('gnoll')

        const isBasilisk =
          template.includes('basilisk') ||
          nameLower.includes('basilisk')

        const isGelatinousCube =
          template.includes('gelatinous_cube') ||
          template.includes('ooze') ||
          nameLower.includes('gelatinous') ||
          nameLower.includes('cube')

        const isHarpy =
          template.includes('harpy') ||
          nameLower.includes('harpy') ||
          nameLower.includes('siren')

        const isVampire =
          template.includes('vampire') ||
          nameLower.includes('vampire')

        const isBeast =
          !isOwlbear &&
          !isDisplacerBeast &&
          (template.includes('bear') ||
            template.includes('wolf') ||
            template.includes('direwolf') ||
            template.includes('gryphon') ||
            template.includes('griffin') ||
            template.includes('griffon') ||
            template.includes('hound') ||
            nameLower.includes('bear') ||
            nameLower.includes('wolf') ||
            nameLower.includes('gryphon') ||
            nameLower.includes('griffin') ||
            nameLower.includes('griffon') ||
            nameLower.includes('beast'))

        const isDemon =
          template.includes('demon') ||
          template.includes('imp') ||
          template.includes('pit_lord') ||
          template.includes('balor') ||
          template.includes('fiend') ||
          nameLower.includes('demon') ||
          nameLower.includes('fiend') ||
          nameLower.includes('pit lord')

        const isSeraph =
          template.includes('seraph') ||
          nameLower.includes('seraph') ||
          nameLower.includes('solar seraph')

        const isElementalTitan =
          template.includes('pyrolord') ||
          template.includes('behemoth') ||
          template.includes('colossus') ||
          template.includes('gargant') ||
          template.includes('elemental') ||
          template.includes('treant') ||
          nameLower.includes('pyrolord') ||
          nameLower.includes('behemoth') ||
          nameLower.includes('colossus') ||
          nameLower.includes('gargant') ||
          nameLower.includes('titan')

        if (isDragon) {
          // DRAGON / DRAKE MODEL: Articulated winged reptilian quadruped with ventral scutes, jaw fangs, bone-ribbed wings & spiked tail
          const isAether = template.includes('storm_sovereign') || template.includes('cloud') || nameLower.includes('storm') || nameLower.includes('cloud')
          const isAbyssDragon = template.includes('abyssal') || nameLower.includes('abyssal') || nameLower.includes('infernal')
          const scaleColor = isAether ? 0x38bdf8 : isAbyssDragon ? 0x7f1d1d : e.color ? parseInt(e.color.replace('#', '0x'), 16) : 0xb91c1c
          const dragonSkin = new THREE.MeshStandardMaterial({ color: scaleColor, roughness: 0.42, metalness: 0.28 })
          const bellyMat = new THREE.MeshStandardMaterial({ color: isAether ? 0xe0f2fe : 0xd97706, roughness: 0.5, metalness: 0.2 })
          const wingMat = new THREE.MeshStandardMaterial({ color: isAether ? 0x7dd3fc : isAbyssDragon ? 0x450a0a : 0x991b1b, side: THREE.DoubleSide, roughness: 0.6 })
          const hornMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.3, metalness: 0.5 })
          const fangMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.25 })
          const eyeMat = new THREE.MeshBasicMaterial({ color: isAether ? 0xfef08a : 0xff4500 })

          // Reptilian muscular body + armored ventral chest scutes
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.62, 10), dragonSkin)
          body.rotation.x = Math.PI / 2
          body.position.set(0, 0.46, 0)
          body.castShadow = true
          figureGroup.add(body)

          for (let sc = 0; sc < 4; sc++) {
            const scute = new THREE.Mesh(new THREE.BoxGeometry(0.24 - sc * 0.02, 0.04, 0.12), bellyMat)
            scute.position.set(0, 0.30 + sc * 0.02, 0.20 - sc * 0.12)
            figureGroup.add(scute)
          }

          // Arching muscular neck with ventral throat plates
          const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.38, 8), dragonSkin)
          neck.position.set(0, 0.68, 0.22)
          neck.rotation.x = -0.55
          neck.castShadow = true
          const throatPlate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.06), bellyMat)
          throatPlate.position.set(0, 0.64, 0.30)
          throatPlate.rotation.x = -0.55
          figureGroup.add(neck, throatPlate)

          // Sculpted upper & lower draconic jaws with fangs and snout nostrils
          const upperJaw = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.12, 0.32), dragonSkin)
          upperJaw.position.set(0, 0.87, 0.38)
          upperJaw.rotation.x = 0.10
          upperJaw.castShadow = true
          const lowerJaw = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.28), dragonSkin)
          lowerJaw.position.set(0, 0.77, 0.37)
          lowerJaw.rotation.x = 0.32
          figureGroup.add(upperJaw, lowerJaw)

          // Flaring nostrils & interlocking fangs
          for (let side = -1; side <= 1; side += 2) {
            const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.018, 5, 5), hornMat)
            nostril.position.set(side * 0.055, 0.89, 0.52)
            const fangTop = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.055, 4), fangMat)
            fangTop.rotation.x = Math.PI
            fangTop.position.set(side * 0.065, 0.81, 0.48)
            const fangBtm = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.045, 4), fangMat)
            fangBtm.position.set(side * 0.05, 0.79, 0.45)
            figureGroup.add(nostril, fangTop, fangBtm)
          }

          // Glowing predatory slit eyes & armored brow ridges
          for (let side = -1; side <= 1; side += 2) {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 6), eyeMat)
            eye.position.set(side * 0.085, 0.90, 0.42)
            const brow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.12), hornMat)
            brow.position.set(side * 0.085, 0.93, 0.42)
            brow.rotation.z = side * -0.25
            figureGroup.add(eye, brow)
          }

          // Swept-back primary & secondary draconic horns
          for (let side = -1; side <= 1; side += 2) {
            const hornMain = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.28, 6), hornMat)
            hornMain.rotation.x = -Math.PI / 3
            hornMain.rotation.z = side * 0.22
            hornMain.position.set(side * 0.085, 0.98, 0.25)
            const hornSub = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.16, 5), hornMat)
            hornSub.rotation.x = -Math.PI / 2.6
            hornSub.rotation.z = side * 0.42
            hornSub.position.set(side * 0.11, 0.88, 0.24)
            figureGroup.add(hornMain, hornSub)
          }

          // Four muscular legs with haunches & 3 individual curved talons per foot
          const legCoords = [
            { x: -0.21, z: 0.18 },
            { x: 0.21, z: 0.18 },
            { x: -0.21, z: -0.18 },
            { x: 0.21, z: -0.18 },
          ]
          for (const lc of legCoords) {
            const thigh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 7), dragonSkin)
            thigh.position.set(lc.x, 0.34, lc.z)
            const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.28, 7), dragonSkin)
            shin.position.set(lc.x, 0.18, lc.z)
            const paw = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.15), dragonSkin)
            paw.position.set(lc.x, 0.06, lc.z + 0.03)
            figureGroup.add(thigh, shin, paw)
            for (let t = -1; t <= 1; t++) {
              const claw = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.07, 4), hornMat)
              claw.rotation.x = Math.PI / 2.2
              claw.position.set(lc.x + t * 0.04, 0.05, lc.z + 0.12)
              figureGroup.add(claw)
            }
          }

          // Dorsal spine ridges along neck, back, and tail
          for (let s = 0; s < 6; s++) {
            const spine = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.12, 4), hornMat)
            spine.position.set(0, 0.60 + Math.sin(s * 0.6) * 0.04, -0.26 + s * 0.10)
            spine.rotation.x = -0.25
            figureGroup.add(spine)
          }

          // Long muscular tail with spade tip and lateral barbs
          const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.13, 0.54, 8), dragonSkin)
          tail.position.set(0, 0.40, -0.48)
          tail.rotation.x = 1.1
          const tailSpade = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.20, 4), hornMat)
          tailSpade.position.set(0, 0.24, -0.74)
          tailSpade.rotation.x = -Math.PI / 2
          figureGroup.add(tail, tailSpade)

          // Articulated Bat-Wing Bone Struts, Wing-Thumb Talons & Ribbed Membranes
          for (let side = -1; side <= 1; side += 2) {
            const wingGroup = new THREE.Group()
            wingGroup.position.set(side * 0.18, 0.62, 0.06)

            // Upper wing bone strut
            const wingArm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.42, 6), dragonSkin)
            wingArm.position.set(side * 0.16, 0.16, -0.04)
            wingArm.rotation.z = side * -1.0
            wingArm.rotation.y = side * 0.25

            // Wing thumb claw at apex joint
            const wingClaw = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.09, 4), hornMat)
            wingClaw.position.set(side * 0.34, 0.28, 0.02)
            wingClaw.rotation.x = Math.PI / 3

            // Outer wing bone spar
            const wingSpar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 0.46, 6), dragonSkin)
            wingSpar.position.set(side * 0.52, 0.20, -0.10)
            wingSpar.rotation.z = side * -1.35

            // Stretched leathery wing membranes (inner and outer panels)
            const memInner = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.40), wingMat)
            memInner.position.set(side * 0.22, 0.06, -0.10)
            memInner.rotation.y = side * -0.35
            memInner.rotation.z = side * -0.25

            const memOuter = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.36), wingMat)
            memOuter.position.set(side * 0.52, 0.08, -0.16)
            memOuter.rotation.y = side * -0.55
            memOuter.rotation.z = side * -0.40

            // 3 skeletal wing finger ribs across membrane
            for (let r = 0; r < 3; r++) {
              const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.014, 0.38, 4), hornMat)
              rib.position.set(side * (0.34 + r * 0.10), 0.08 - r * 0.02, -0.12 - r * 0.03)
              rib.rotation.z = side * (-0.3 - r * 0.35)
              rib.rotation.x = 0.25
              wingGroup.add(rib)
            }

            wingGroup.add(wingArm, wingClaw, wingSpar, memInner, memOuter)
            figureGroup.add(wingGroup)
          }
        } else if (isMindFlayer) {
          // MIND FLAYER / ULITHARID MODEL: Alien cranium, 4 facial tentacles, ceremonial mantle, hovering psionic mind orb
          const illithidSkin = new THREE.MeshStandardMaterial({ color: 0x7e57c2, roughness: 0.55 })
          const robeMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 })
          const trimMat = new THREE.MeshStandardMaterial({ color: 0xa855f7, metalness: 0.6, roughness: 0.3 })
          const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e })

          // Flowing flared ceremonial robe
          const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 0.75, 12), robeMat)
          robe.position.y = 0.45
          robe.castShadow = true
          figureGroup.add(robe)

          // Slender torso
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.45, 0.20), robeMat)
          torso.position.y = 0.72
          torso.castShadow = true
          figureGroup.add(torso)

          // High ceremonial collar/mantle rising behind the neck
          const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.24, 8, 1, true, 0, Math.PI), trimMat)
          mantle.position.set(0, 0.92, -0.05)
          mantle.rotation.y = Math.PI / 2
          figureGroup.add(mantle)

          // Elongated bulbous alien cranium
          const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), illithidSkin)
          cranium.scale.set(0.9, 1.25, 1.45)
          cranium.position.set(0, 0.98, 0.04)
          cranium.castShadow = true
          figureGroup.add(cranium)

          // Glowing psionic eyes
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), eyeMat)
          eyeL.position.set(-0.06, 0.96, 0.17)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), eyeMat)
          eyeR.position.set(0.06, 0.96, 0.17)
          figureGroup.add(eyeL, eyeR)

          // Four writhing facial tentacles hanging over mouth & chest
          const tentacleGeo = new THREE.CylinderGeometry(0.02, 0.012, 0.26, 6)
          const tentOffsets = [-0.075, -0.025, 0.025, 0.075]
          tentOffsets.forEach((xOff, idx) => {
            const tent = new THREE.Mesh(tentacleGeo, illithidSkin)
            tent.position.set(xOff, 0.80 - Math.abs(xOff) * 0.3, 0.17 + (idx % 2) * 0.02)
            tent.rotation.x = 0.25 + (idx % 2) * 0.1
            tent.rotation.z = (idx - 1.5) * 0.15
            figureGroup.add(tent)
          })

          // Elder Psionic Staff
          const staffPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 6), darkSteelMat)
          staffPole.position.set(0.24, 0.55, 0.08)
          const staffHead = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), trimMat)
          staffHead.position.set(0.24, 1.12, 0.08)
          figureGroup.add(staffPole, staffHead)

          // Hovering Psionic Mind Orb (floats above left hand)
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.85 }))
          orb.position.set(-0.24, 0.82, 0.15)
          const orbRing = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.015, 6, 16), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }))
          orbRing.rotation.x = Math.PI / 3
          orbRing.position.copy(orb.position)
          figureGroup.add(orb, orbRing)
        } else if (isBeholder) {
          // BEHOLDER / SPECTATOR MODEL: Floating chitinous sphere, giant central eye, toothy maw, 8 articulated eyestalks with glowing lenses
          const beholderColor = template.includes('spectator') ? 0x059669 : 0x4c1d95
          const chitinMat = new THREE.MeshStandardMaterial({ color: beholderColor, roughness: 0.7, metalness: 0.2 })
          const scleraMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.3 })
          const irisMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 })
          const toothMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.3 })

          // Levitating central sphere (at y = 0.68)
          const body = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 14), chitinMat)
          body.position.set(0, 0.68, 0)
          body.castShadow = true
          figureGroup.add(body)

          // Giant central eye
          const centralEye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), scleraMat)
          centralEye.position.set(0, 0.74, 0.32)
          const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), irisMat)
          pupil.scale.set(0.6, 1.0, 0.5)
          pupil.position.set(0, 0.74, 0.44)
          figureGroup.add(centralEye, pupil)

          // Gaping toothy maw
          const mouthCavity = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 8, 1, false, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x111827 }))
          mouthCavity.position.set(0, 0.52, 0.32)
          mouthCavity.rotation.x = Math.PI / 2
          figureGroup.add(mouthCavity)

          // Sharp upper and lower fangs
          for (let f = 0; f < 6; f++) {
            const fang = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.06, 4), toothMat)
            const fx = -0.12 + f * 0.048
            fang.position.set(fx, f % 2 === 0 ? 0.56 : 0.48, 0.36)
            fang.rotation.x = f % 2 === 0 ? Math.PI : 0
            figureGroup.add(fang)
          }

          // 8 Articulated Eyestalks arching from top and flanks
          const stalkColors = [0xef4444, 0x8b5cf6, 0x06b6d4, 0x10b981, 0xf59e0b, 0xec4899, 0x3b82f6, 0xeab308]
          const stalkGeo = new THREE.CylinderGeometry(0.02, 0.025, 0.22, 5)
          for (let s = 0; s < 8; s++) {
            const stalkGroup = new THREE.Group()
            const stalk = new THREE.Mesh(stalkGeo, chitinMat)
            stalk.position.y = 0.11
            const eyeLens = new THREE.Mesh(new THREE.SphereGeometry(0.038, 6, 6), new THREE.MeshBasicMaterial({ color: stalkColors[s] }))
            eyeLens.position.y = 0.22
            stalkGroup.add(stalk, eyeLens)

            const ang = (s / 8) * Math.PI * 2
            stalkGroup.position.set(Math.cos(ang) * 0.26, 0.96, Math.sin(ang) * 0.26)
            stalkGroup.rotation.z = Math.cos(ang) * 0.45
            stalkGroup.rotation.x = Math.sin(ang) * 0.45
            figureGroup.add(stalkGroup)
          }
        } else if (isSpider) {
          // PHASE SPIDER / ARACHNID MODEL: Cephalothorax, bulbous abdomen with phase runes, fangs, 8 articulated jointed legs
          const chitinMat = new THREE.MeshStandardMaterial({ color: 0x1e1e24, roughness: 0.5 })
          const runeMat = new THREE.MeshBasicMaterial({ color: 0xa855f7 })
          const fangMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.2, metalness: 0.4 })

          // Cephalothorax (front)
          const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), chitinMat)
          thorax.scale.set(1.1, 0.75, 1.2)
          thorax.position.set(0, 0.28, 0.12)
          thorax.castShadow = true
          figureGroup.add(thorax)

          // Bulbous abdomen (back)
          const abdomen = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), chitinMat)
          abdomen.scale.set(1.0, 1.15, 1.35)
          abdomen.position.set(0, 0.40, -0.25)
          abdomen.castShadow = true
          figureGroup.add(abdomen)

          // Phase rune glow on abdomen
          const rune = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.12, 6), runeMat)
          rune.position.set(0, 0.55, -0.25)
          rune.rotation.x = -Math.PI / 2
          figureGroup.add(rune)

          // Venomous curved fangs / chelicerae
          const fangL = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 4), fangMat)
          fangL.position.set(-0.06, 0.16, 0.28)
          fangL.rotation.x = 2.4
          const fangR = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 4), fangMat)
          fangR.position.set(0.06, 0.16, 0.28)
          fangR.rotation.x = 2.4
          figureGroup.add(fangL, fangR)

          // Cluster of 6 glowing spider eyes
          for (let e = 0; e < 6; e++) {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 4, 4), runeMat)
            const ex = -0.06 + (e % 3) * 0.06
            const ey = 0.32 + Math.floor(e / 3) * 0.04
            eye.position.set(ex, ey, 0.24)
            figureGroup.add(eye)
          }

          // 8 Jointed legs (4 each side)
          for (let side = -1; side <= 1; side += 2) {
            for (let leg = 0; leg < 4; leg++) {
              const legGroup = new THREE.Group()
              const upperLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.28, 5), chitinMat)
              upperLeg.position.set(side * 0.12, 0.10, 0)
              upperLeg.rotation.z = side * 0.85
              const lowerLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.30, 5), chitinMat)
              lowerLeg.position.set(side * 0.24, -0.06, 0)
              lowerLeg.rotation.z = -side * 0.65
              legGroup.add(upperLeg, lowerLeg)

              legGroup.position.set(side * 0.12, 0.22, -0.10 + leg * 0.12)
              legGroup.rotation.y = side * (0.3 - leg * 0.2)
              figureGroup.add(legGroup)
            }
          }
        } else if (isBeast) {
          // BEAST / WOLF / BEAR / GRYPHON MODEL: Quadruped muscular body, 4 legs, snout/beak, predatory ears/crest, tail
          const isGryphon =
            template.includes('gryphon') ||
            template.includes('griffin') ||
            template.includes('griffon') ||
            nameLower.includes('gryphon') ||
            nameLower.includes('griffin') ||
            nameLower.includes('griffon')

          if (isGryphon) {
            // SKY GRYPHON MODEL: Golden lion hindquarters, snow-gold eagle chest & head, hooked golden raptor beak, talons, and sweeping feathered wings
            const lionFurMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.8 })
            const eaglePlumeMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.65 })
            const wingGoldMat = new THREE.MeshStandardMaterial({ color: 0xd97706, side: THREE.DoubleSide, roughness: 0.55 })
            const wingTipMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, side: THREE.DoubleSide, roughness: 0.5 })
            const beakMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.3 })
            const talonMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.3, metalness: 0.5 })
            const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 })

            // Muscular lion rear & torso
            const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.64), lionFurMat)
            torso.position.set(0, 0.44, -0.02)
            torso.castShadow = true
            figureGroup.add(torso)

            // Feathered eagle breast & arched neck
            const breast = new THREE.Mesh(new THREE.SphereGeometry(0.21, 8, 8), eaglePlumeMat)
            breast.scale.set(0.95, 1.15, 1.05)
            breast.position.set(0, 0.52, 0.24)
            breast.castShadow = true
            figureGroup.add(breast)

            // Noble Eagle Head
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), eaglePlumeMat)
            head.scale.set(0.95, 0.95, 1.15)
            head.position.set(0, 0.72, 0.34)
            head.castShadow = true
            figureGroup.add(head)

            // Hooked Golden Raptor Beak
            const upperBeak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 4), beakMat)
            upperBeak.position.set(0, 0.69, 0.50)
            upperBeak.rotation.x = 2.05
            const beakTip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 4), beakMat)
            beakTip.position.set(0, 0.63, 0.56)
            beakTip.rotation.x = 2.85
            figureGroup.add(upperBeak, beakTip)

            // Glowing golden raptor eyes
            const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.026, 4, 4), eyeMat)
            eyeL.position.set(-0.09, 0.75, 0.43)
            const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.026, 4, 4), eyeMat)
            eyeR.position.set(0.09, 0.75, 0.43)
            figureGroup.add(eyeL, eyeR)

            // Swept-back feathered ear tufts / crest plumes
            const tuftL = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 4), eaglePlumeMat)
            tuftL.position.set(-0.09, 0.84, 0.26)
            tuftL.rotation.x = -0.6
            tuftL.rotation.z = 0.25
            const tuftR = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 4), eaglePlumeMat)
            tuftR.position.set(0.09, 0.84, 0.26)
            tuftR.rotation.x = -0.6
            tuftR.rotation.z = -0.25
            figureGroup.add(tuftL, tuftR)

            // Front Eagle Legs with Talons & Rear Lion Legs
            const foreLegGeo = new THREE.CylinderGeometry(0.055, 0.07, 0.38, 6)
            const hindLegGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.38, 6)
            const legFL = new THREE.Mesh(foreLegGeo, beakMat)
            legFL.position.set(-0.16, 0.22, 0.22)
            const legFR = new THREE.Mesh(foreLegGeo, beakMat)
            legFR.position.set(0.16, 0.22, 0.22)
            const legBL = new THREE.Mesh(hindLegGeo, lionFurMat)
            legBL.position.set(-0.16, 0.22, -0.22)
            const legBR = new THREE.Mesh(hindLegGeo, lionFurMat)
            legBR.position.set(0.16, 0.22, -0.22)
            figureGroup.add(legFL, legFR, legBL, legBR)

            // Front raptor talons
            const talonGeo = new THREE.BoxGeometry(0.11, 0.04, 0.15)
            const talonFL = new THREE.Mesh(talonGeo, talonMat)
            talonFL.position.set(-0.16, 0.05, 0.26)
            const talonFR = new THREE.Mesh(talonGeo, talonMat)
            talonFR.position.set(0.16, 0.05, 0.26)
            figureGroup.add(talonFL, talonFR)

            // Long lion tail with feathered tuft tip
            const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.40, 6), lionFurMat)
            tail.position.set(0, 0.44, -0.44)
            tail.rotation.x = 1.05
            const tailTuft = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 5), eaglePlumeMat)
            tailTuft.position.set(0, 0.28, -0.62)
            tailTuft.rotation.x = -Math.PI / 2
            figureGroup.add(tail, tailTuft)

            // Majestic Layered Feathered Wings
            for (let side = -1; side <= 1; side += 2) {
              const wingGroup = new THREE.Group()
              const mainWing = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.03, 0.28), wingGoldMat)
              mainWing.position.set(side * 0.24, 0, 0)
              const outerPinions = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.20), wingTipMat)
              outerPinions.position.set(side * 0.44, 0.02, -0.04)
              outerPinions.rotation.z = side * 0.25
              wingGroup.add(mainWing, outerPinions)
              wingGroup.position.set(side * 0.14, 0.62, 0.04)
              wingGroup.rotation.z = side * 0.42
              wingGroup.rotation.y = -side * 0.35
              wingGroup.rotation.x = 0.25
              figureGroup.add(wingGroup)
            }
          } else {
            const furColor = template.includes('bear') ? 0x3d2516 : 0x475569
            const furMat = new THREE.MeshStandardMaterial({ color: furColor, roughness: 0.85 })
            const snoutMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 })
            const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b })

            // Muscular horizontal torso
            const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.62), furMat)
            torso.position.set(0, 0.44, 0)
            torso.castShadow = true
            figureGroup.add(torso)

            // Head with muzzle / snout
            const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.26), furMat)
            head.position.set(0, 0.62, 0.32)
            const snout = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.18), snoutMat)
            snout.position.set(0, 0.58, 0.48)
            figureGroup.add(head, snout)

            // Glowing predatory eyes
            const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), eyeMat)
            eyeL.position.set(-0.08, 0.66, 0.42)
            const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), eyeMat)
            eyeR.position.set(0.08, 0.66, 0.42)
            figureGroup.add(eyeL, eyeR)

            // Pointed predator ears
            const earL = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 4), furMat)
            earL.position.set(-0.09, 0.77, 0.28)
            const earR = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 4), furMat)
            earR.position.set(0.09, 0.77, 0.28)
            figureGroup.add(earL, earR)

            // Four sturdy legs
            const legGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.38, 6)
            const legFL = new THREE.Mesh(legGeo, furMat)
            legFL.position.set(-0.16, 0.22, 0.20)
            const legFR = new THREE.Mesh(legGeo, furMat)
            legFR.position.set(0.16, 0.22, 0.20)
            const legBL = new THREE.Mesh(legGeo, furMat)
            legBL.position.set(-0.16, 0.22, -0.20)
            const legBR = new THREE.Mesh(legGeo, furMat)
            legBR.position.set(0.16, 0.22, -0.20)
            figureGroup.add(legFL, legFR, legBL, legBR)

            // Bushy tail extending backward
            const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, 0.36, 6), furMat)
            tail.position.set(0, 0.42, -0.42)
            tail.rotation.x = 1.1
            figureGroup.add(tail)
          }
        } else if (isDemon) {
          // ABYSSAL DEMON / FIEND / PIT LORD: Muscular crimson body, skull-spiked pauldrons, articulated arms, ram horns, bone-ribbed wings, cloven hooves & hellfire greatsword
          const demonSkin = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.52 })
          const hornMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.28, metalness: 0.65 })
          const boneMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 })
          const flameMat = new THREE.MeshBasicMaterial({ color: 0xff4500 })
          const coreFlameMat = new THREE.MeshBasicMaterial({ color: 0xfde047 })

          // Muscular bulky torso + infernal obsidian chest harness & glowing magma core
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.56, 0.28), demonSkin)
          torso.position.y = 0.62
          torso.castShadow = true
          const harness = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.30), hornMat)
          harness.position.set(0, 0.70, 0)
          const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.065), coreFlameMat)
          coreGem.position.set(0, 0.70, 0.16)
          const belt = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 0.30), hornMat)
          belt.position.set(0, 0.38, 0)
          figureGroup.add(torso, harness, coreGem, belt)

          // Spiked Skull Pauldrons & Muscular Clawed Arms
          for (let side = -1; side <= 1; side += 2) {
            const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), hornMat)
            pauldron.position.set(side * 0.28, 0.84, 0)
            pauldron.rotation.z = side * -0.35
            const pSpike = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 5), boneMat)
            pSpike.position.set(side * 0.34, 0.95, 0)
            pSpike.rotation.z = side * -0.45

            const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.26, 7), demonSkin)
            upperArm.position.set(side * 0.29, 0.68, 0.04)
            upperArm.rotation.x = -0.3
            const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.18, 7), hornMat)
            bracer.position.set(side * 0.31, 0.52, 0.12)
            bracer.rotation.x = -0.5
            figureGroup.add(pauldron, pSpike, upperArm, bracer)
          }

          // Demonic head with fanged lower jaw
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.24), demonSkin)
          head.position.set(0, 1.00, 0.05)
          const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.08, 0.22), demonSkin)
          jaw.position.set(0, 0.89, 0.07)
          const fangL = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 4), boneMat)
          fangL.position.set(-0.07, 0.94, 0.17)
          const fangR = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 4), boneMat)
          fangR.position.set(0.07, 0.94, 0.17)
          figureGroup.add(head, jaw, fangL, fangR)

          // Burning eyes
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.03, 5, 5), coreFlameMat)
          eyeL.position.set(-0.07, 1.02, 0.18)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.03, 5, 5), coreFlameMat)
          eyeR.position.set(0.07, 1.02, 0.18)
          figureGroup.add(eyeL, eyeR)

          // Sweeping curved ram horns
          const hornL = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.038, 7, 14, Math.PI * 0.88), hornMat)
          hornL.position.set(-0.16, 1.08, -0.02)
          hornL.rotation.y = -Math.PI / 4
          const hornR = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.038, 7, 14, Math.PI * 0.88), hornMat)
          hornR.position.set(0.16, 1.08, -0.02)
          hornR.rotation.y = Math.PI + Math.PI / 4
          figureGroup.add(hornL, hornR)

          // Digitigrade legs with knee spikes & cloven hooves
          for (let side = -1; side <= 1; side += 2) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.45, 7), demonSkin)
            leg.position.set(side * 0.16, 0.25, 0)
            const kneeSpike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.10, 4), hornMat)
            kneeSpike.rotation.x = Math.PI / 2.5
            kneeSpike.position.set(side * 0.16, 0.28, 0.11)
            const hoof = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.15), hornMat)
            hoof.position.set(side * 0.16, 0.05, 0.02)
            figureGroup.add(leg, kneeSpike, hoof)
          }

          // Spiked devil tail
          const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.48, 6), demonSkin)
          tail.position.set(0, 0.42, -0.26)
          tail.rotation.x = 1.0
          const tailBarb = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.15, 4), hornMat)
          tailBarb.position.set(0, 0.24, -0.48)
          tailBarb.rotation.x = -Math.PI / 2
          figureGroup.add(tail, tailBarb)

          // Leathery bat wings with top bone struts & apex claws
          const wingMat = new THREE.MeshStandardMaterial({ color: 0x450a0a, side: THREE.DoubleSide, roughness: 0.65 })
          for (let side = -1; side <= 1; side += 2) {
            const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.40), wingMat)
            wing.position.set(side * 0.34, 0.78, -0.14)
            wing.rotation.y = side * (-Math.PI / 4)
            const wingBone = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.54, 6), hornMat)
            wingBone.position.set(side * 0.34, 0.96, -0.14)
            wingBone.rotation.z = Math.PI / 2
            wingBone.rotation.y = side * (-Math.PI / 4)
            figureGroup.add(wing, wingBone)
          }

          // Flaming Hellfire Greatsword with Jagged Crossguard & Molten Core
          const swordHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.24, 6), hornMat)
          swordHilt.position.set(0.34, 0.46, 0.16)
          const swordGuard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.08), hornMat)
          swordGuard.position.set(0.34, 0.58, 0.16)
          const swordBlade = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.80, 0.15), flameMat)
          swordBlade.position.set(0.34, 0.96, 0.22)
          swordBlade.rotation.x = -0.2
          const swordCore = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.66, 0.05), coreFlameMat)
          swordCore.position.set(0.34, 0.94, 0.22)
          swordCore.rotation.x = -0.2
          figureGroup.add(swordHilt, swordGuard, swordBlade, swordCore)
        } else if (isSeraph) {
          // SOLAR SERAPH SOVEREIGN: 6 golden wings, radiant white/gold armor, floating halo, sun-blade & orb of judgment
          const seraphGoldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.85 })
          const seraphRobeMat = new THREE.MeshStandardMaterial({ color: 0xfffbeb, roughness: 0.35 })
          const seraphWingMat = new THREE.MeshStandardMaterial({ color: 0xfde047, side: THREE.DoubleSide, roughness: 0.3, metalness: 0.35 })
          const seraphHaloMat = new THREE.MeshBasicMaterial({ color: 0xfef08a })
          const seraphBladeMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
          const seraphCoreMat = new THREE.MeshBasicMaterial({ color: 0xffedd5 })

          // Slender ornate gold breastplate torso
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.52, 0.26), seraphGoldMat)
          torso.position.y = 0.62
          torso.castShadow = true

          // Sunburst crest on chest
          const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 8), seraphHaloMat)
          crest.position.set(0, 0.65, 0.14)
          crest.rotation.x = Math.PI / 2

          // Flowing celestial lower robes
          const robes = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.46, 6, 1, true), seraphRobeMat)
          robes.position.y = 0.24
          robes.rotation.y = Math.PI / 6
          robes.castShadow = true

          // Gilded celestial helm/face
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.22), seraphGoldMat)
          head.position.set(0, 0.98, 0.02)
          head.castShadow = true

          // Glowing solar eyes
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 4, 4), seraphCoreMat)
          eyeL.position.set(-0.06, 1.0, 0.13)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.028, 4, 4), seraphCoreMat)
          eyeR.position.set(0.06, 1.0, 0.13)

          // Radiant floating solar halo behind head
          const halo = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 6, 16), seraphHaloMat)
          halo.position.set(0, 1.05, -0.08)

          // 6 Radiant Wings (Seraphim 3 pairs)
          // Upper wings (pointing high and sweeping up)
          const w1L = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.40), seraphWingMat)
          w1L.position.set(-0.28, 0.95, -0.12)
          w1L.rotation.set(0, Math.PI / 4, 0.45)
          const w1R = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.40), seraphWingMat)
          w1R.position.set(0.28, 0.95, -0.12)
          w1R.rotation.set(0, -Math.PI / 4, -0.45)

          // Middle wings (spread wide horizontally)
          const w2L = new THREE.Mesh(new THREE.PlaneGeometry(0.50, 0.35), seraphWingMat)
          w2L.position.set(-0.35, 0.65, -0.14)
          w2L.rotation.set(0, Math.PI / 3.5, 0.1)
          const w2R = new THREE.Mesh(new THREE.PlaneGeometry(0.50, 0.35), seraphWingMat)
          w2R.position.set(0.35, 0.65, -0.14)
          w2R.rotation.set(0, -Math.PI / 3.5, -0.1)

          // Lower wings (angled downward guarding the body)
          const w3L = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.38), seraphWingMat)
          w3L.position.set(-0.24, 0.38, -0.10)
          w3L.rotation.set(0, Math.PI / 6, -0.35)
          const w3R = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.38), seraphWingMat)
          w3R.position.set(0.24, 0.38, -0.10)
          w3R.rotation.set(0, -Math.PI / 6, 0.35)

          // Right Hand: Blazing Sun Greatblade
          const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6), seraphGoldMat)
          hilt.position.set(0.36, 0.50, 0.15)
          const crossguard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.06), seraphGoldMat)
          crossguard.position.set(0.36, 0.60, 0.15)
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.85, 0.16), seraphBladeMat)
          blade.position.set(0.36, 1.02, 0.15)
          blade.rotation.x = -0.15

          // Left Hand: Levitation Radiant Orb of Judgment
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), seraphCoreMat)
          orb.position.set(-0.32, 0.68, 0.16)
          const orbRing = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.015, 4, 12), seraphHaloMat)
          orbRing.position.set(-0.32, 0.68, 0.16)
          orbRing.rotation.x = Math.PI / 3

          figureGroup.add(
            torso, crest, robes, head, eyeL, eyeR, halo,
            w1L, w1R, w2L, w2R, w3L, w3R,
            hilt, crossguard, blade,
            orb, orbRing
          )
        } else if (template === 'ash_ghoul') {
          // Hunchbacked ash-grey monstrosity with exposed dorsal vertebrae, crouched legs, jaw fangs & multi-talon claws
          const ghoulSkin = new THREE.MeshStandardMaterial({ color: 0x5a5d64, roughness: 0.88 })
          const boneMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.5 })
          const ragMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.95 })
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.50, 0.26), ghoulSkin)
          torso.position.set(0, 0.52, 0.04)
          torso.rotation.x = 0.32
          torso.castShadow = true
          figureGroup.add(torso)

          // Protruding dorsal spine vertebrae along the hunched back
          for (let v = 0; v < 5; v++) {
            const vert = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.08, 4), boneMat)
            vert.position.set(0, 0.42 + v * 0.08, -0.10 + v * 0.025)
            vert.rotation.x = -0.7
            figureGroup.add(vert)
          }

          // Tattered burial loincloth & crouched legs
          const loincloth = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.24, 6), ragMat)
          loincloth.position.set(0, 0.28, -0.02)
          figureGroup.add(loincloth)
          for (let side = -1; side <= 1; side += 2) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.32, 6), ghoulSkin)
            leg.position.set(side * 0.12, 0.18, -0.02)
            leg.rotation.x = -0.2
            const foot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.14), ghoulSkin)
            foot.position.set(side * 0.12, 0.06, 0.04)
            figureGroup.add(leg, foot)
          }

          const ghoulHead = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), ghoulSkin)
          ghoulHead.position.set(0, 0.82, 0.20)
          const ghoulJaw = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.14), ghoulSkin)
          ghoulJaw.position.set(0, 0.72, 0.23)
          ghoulJaw.rotation.x = 0.35
          figureGroup.add(ghoulHead, ghoulJaw)

          // Glowing red eyes & jagged lower fangs
          const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff0033 })
          for (let side = -1; side <= 1; side += 2) {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 5, 5), eyeMat)
            eye.position.set(side * 0.06, 0.84, 0.33)
            const fang = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.05, 4), boneMat)
            fang.position.set(side * 0.04, 0.75, 0.29)
            figureGroup.add(eye, fang)
          }

          // Elongated gaunt arms with 3 razor talons per hand
          const clawMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.25, metalness: 0.4 })
          for (let side = -1; side <= 1; side += 2) {
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.46, 0.075), ghoulSkin)
            arm.position.set(side * 0.22, 0.44, 0.15)
            arm.rotation.x = 0.32
            figureGroup.add(arm)
            for (let c = -1; c <= 1; c++) {
              const claw = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.18, 4), clawMat)
              claw.rotation.x = Math.PI * 0.88
              claw.position.set(side * 0.22 + c * 0.026, 0.18, 0.24)
              figureGroup.add(claw)
            }
          }
        } else if (template === 'chrono_golem') {
          // Massive Brass & Obsidian Clockwork Chrono-Golem with Hydraulic Legs, Cogs & Chrono-Glass Chamber
          const brassMat = new THREE.MeshStandardMaterial({ color: 0xc8963e, metalness: 0.85, roughness: 0.22 })
          const copperMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.75, roughness: 0.3 })
          const chronoGlowMat = new THREE.MeshBasicMaterial({ color: 0x00ffff })

          // Heavy Hydraulic Pillar Legs & Feet
          for (let side = -1; side <= 1; side += 2) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.36, 8), darkSteelMat)
            leg.position.set(side * 0.16, 0.22, 0)
            const kneeRing = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 8), brassMat)
            kneeRing.position.set(side * 0.16, 0.28, 0)
            const foot = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.08, 0.24), brassMat)
            foot.position.set(side * 0.16, 0.06, 0.03)
            figureGroup.add(leg, kneeRing, foot)
          }

          // Armored Brass Chassis & Chrono-Core Chamber
          const golemBody = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.56, 0.38), brassMat)
          golemBody.position.y = 0.66
          golemBody.castShadow = true
          const coreRim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 8, 16), copperMat)
          coreRim.position.set(0, 0.68, 0.20)
          const coreLight = new THREE.Mesh(new THREE.OctahedronGeometry(0.11), chronoGlowMat)
          coreLight.position.set(0, 0.68, 0.20)
          const backGear = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 12), copperMat)
          backGear.rotation.x = Math.PI / 2
          backGear.position.set(0, 0.72, -0.21)
          figureGroup.add(golemBody, coreRim, coreLight, backGear)

          // Automaton Head with Glowing Cyan Visor Slit & Brass Crest
          const golemHead = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.26), darkSteelMat)
          golemHead.position.set(0, 1.08, 0)
          const visor = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.045, 0.03), chronoGlowMat)
          visor.position.set(0, 1.09, 0.13)
          const headCrest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.28), brassMat)
          headCrest.position.set(0, 1.22, 0)
          figureGroup.add(golemHead, visor, headCrest)

          // Massive Piston Arms, Shoulder Pauldrons & Mechanical Pincer Claws
          for (let side = -1; side <= 1; side += 2) {
            const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.24), copperMat)
            pauldron.position.set(side * 0.35, 0.88, 0)
            const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.48, 8), brassMat)
            arm.position.set(side * 0.36, 0.56, 0.04)
            arm.rotation.x = -0.25
            const pincerL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.08), darkSteelMat)
            pincerL.position.set(side * 0.32, 0.30, 0.12)
            const pincerR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.08), darkSteelMat)
            pincerR.position.set(side * 0.40, 0.30, 0.12)
            figureGroup.add(pauldron, arm, pincerL, pincerR)
          }
        } else if (isElementalTitan) {
          // MAGMA TITAN / ELEMENTAL PYROLORD / RIME COLOSSUS MODEL:
          // Colossal volcanic crag / elemental body, molten fissure vents, horned basalt crest, boulder arms & molten greatblade
          const isIceColossus =
            template.includes('rime') ||
            template.includes('frost') ||
            template.includes('ice') ||
            nameLower.includes('rime') ||
            nameLower.includes('frost') ||
            nameLower.includes('ice')

          const stoneMat = new THREE.MeshStandardMaterial({
            color: isIceColossus ? 0x334155 : 0x1c1917,
            roughness: 0.9,
            metalness: 0.1,
          })
          const magmaMat = new THREE.MeshBasicMaterial({
            color: isIceColossus ? 0x38bdf8 : 0xff4500,
          })
          const innerCoreMat = new THREE.MeshBasicMaterial({
            color: isIceColossus ? 0xe0f2fe : 0xffaa00,
          })
          const bladeEdgeMat = new THREE.MeshBasicMaterial({
            color: isIceColossus ? 0x7dd3fc : 0xf97316,
          })

          // Broad, towering basalt torso (upper chest)
          const chest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.36), stoneMat)
          chest.position.set(0, 0.70, 0)
          chest.castShadow = true
          figureGroup.add(chest)

          // Glowing Molten/Glacial Core embedded in the chest
          const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), innerCoreMat)
          core.position.set(0, 0.70, 0.18)
          figureGroup.add(core)

          // Magma fissure lines across the chest
          const fissureH = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.38), magmaMat)
          fissureH.position.set(0, 0.70, 0)
          const fissureV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.38), magmaMat)
          fissureV.position.set(0, 0.70, 0)
          figureGroup.add(fissureH, fissureV)

          // Craggy midsection / abdomen
          const abdomen = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.30, 0.30), stoneMat)
          abdomen.position.set(0, 0.38, 0)
          abdomen.castShadow = true
          figureGroup.add(abdomen)

          // Heavy basalt columnar legs
          const legGeo = new THREE.BoxGeometry(0.18, 0.36, 0.22)
          const legL = new THREE.Mesh(legGeo, stoneMat)
          legL.position.set(-0.16, 0.18, 0)
          const legR = new THREE.Mesh(legGeo, stoneMat)
          legR.position.set(0.16, 0.18, 0)
          figureGroup.add(legL, legR)

          // Spiked basalt shoulder boulders (Pauldrons)
          const pauldronL = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.28, 5), stoneMat)
          pauldronL.position.set(-0.36, 0.88, 0)
          pauldronL.rotation.z = 0.5
          const pauldronR = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.28, 5), stoneMat)
          pauldronR.position.set(0.36, 0.88, 0)
          pauldronR.rotation.z = -0.5
          figureGroup.add(pauldronL, pauldronR)

          // Massive stone arms
          const armGeo = new THREE.BoxGeometry(0.16, 0.52, 0.18)
          const armL = new THREE.Mesh(armGeo, stoneMat)
          armL.position.set(-0.36, 0.54, 0.06)
          armL.rotation.x = 0.2
          const armR = new THREE.Mesh(armGeo, stoneMat)
          armR.position.set(0.36, 0.54, 0.06)
          armR.rotation.x = -0.25
          figureGroup.add(armL, armR)

          // Imposing Basalt Crag Head
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.26), stoneMat)
          head.position.set(0, 1.05, 0.04)
          head.castShadow = true
          figureGroup.add(head)

          // Horned volcanic crest crown atop head
          const hornCrownL = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 5), stoneMat)
          hornCrownL.position.set(-0.10, 1.22, 0)
          hornCrownL.rotation.z = 0.3
          const hornCrownMid = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.26, 5), stoneMat)
          hornCrownMid.position.set(0, 1.24, 0.04)
          const hornCrownR = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 5), stoneMat)
          hornCrownR.position.set(0.10, 1.22, 0)
          hornCrownR.rotation.z = -0.3
          figureGroup.add(hornCrownL, hornCrownMid, hornCrownR)

          // Blazing molten elemental eyes
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.035, 4, 4), innerCoreMat)
          eyeL.position.set(-0.07, 1.06, 0.17)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.035, 4, 4), innerCoreMat)
          eyeR.position.set(0.07, 1.06, 0.17)
          figureGroup.add(eyeL, eyeR)

          // Colossal Molten Cleaver / Volcanic Blade in right hand
          const swordHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 6), darkSteelMat)
          swordHilt.position.set(0.38, 0.42, 0.20)
          const swordCross = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.08), stoneMat)
          swordCross.position.set(0.38, 0.54, 0.20)
          const bladeCore = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.18), stoneMat)
          bladeCore.position.set(0.38, 0.94, 0.20)
          bladeCore.rotation.x = -0.2
          const bladeEdge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.72, 0.04), bladeEdgeMat)
          bladeEdge.position.set(0.38, 0.94, 0.28)
          bladeEdge.rotation.x = -0.2
          figureGroup.add(swordHilt, swordCross, bladeCore, bladeEdge)
        } else if (isOwlbear) {
          // OWLBEAR MODEL: Massive hybrid beast with thick fur, owl facial disc, raptor beak, tufted horns, and bear claws
          const furMat = new THREE.MeshStandardMaterial({ color: 0x5c3d2e, roughness: 0.9 })
          const ruffMat = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.85 })
          const beakMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4, metalness: 0.2 })
          const clawMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.3, metalness: 0.6 })
          const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 })

          // Heavy hunched torso & muscular rump
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.54, 0.72), furMat)
          torso.position.set(0, 0.48, 0.06)
          torso.castShadow = true
          const rump = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), furMat)
          rump.position.set(0, 0.44, -0.30)
          figureGroup.add(torso, rump)

          // Feathered circular facial disc
          const faceDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 12), ruffMat)
          faceDisc.rotation.x = Math.PI / 2
          faceDisc.position.set(0, 0.68, 0.42)
          faceDisc.castShadow = true
          figureGroup.add(faceDisc)

          // Hooked raptor beak
          const beak = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.20, 4), beakMat)
          beak.position.set(0, 0.62, 0.52)
          beak.rotation.x = 2.2
          figureGroup.add(beak)

          // Glowing round owl eyes
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.038, 6, 6), eyeMat)
          eyeL.position.set(-0.08, 0.74, 0.46)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.038, 6, 6), eyeMat)
          eyeR.position.set(0.08, 0.74, 0.46)
          figureGroup.add(eyeL, eyeR)

          // Tufted feather horn plumes
          const plumeL = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 4), ruffMat)
          plumeL.position.set(-0.11, 0.86, 0.36)
          plumeL.rotation.z = 0.25
          const plumeR = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 4), ruffMat)
          plumeR.position.set(0.11, 0.86, 0.36)
          plumeR.rotation.z = -0.25
          figureGroup.add(plumeL, plumeR)

          // Four powerful bear legs with black talons
          const legGeo = new THREE.CylinderGeometry(0.10, 0.13, 0.38, 6)
          const legFL = new THREE.Mesh(legGeo, furMat)
          legFL.position.set(-0.20, 0.20, 0.22)
          const legFR = new THREE.Mesh(legGeo, furMat)
          legFR.position.set(0.20, 0.20, 0.22)
          const legBL = new THREE.Mesh(legGeo, furMat)
          legBL.position.set(-0.20, 0.20, -0.22)
          const legBR = new THREE.Mesh(legGeo, furMat)
          legBR.position.set(0.20, 0.20, -0.22)
          figureGroup.add(legFL, legFR, legBL, legBR)

          // Heavy sickled foreclaws
          for (let side = -1; side <= 1; side += 2) {
            const claw = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.16), clawMat)
            claw.position.set(side * 0.20, 0.04, 0.28)
            figureGroup.add(claw)
          }
        } else if (isDisplacerBeast) {
          // DISPLACER BEAST MODEL: Six-legged indigo feline predator with twin spined shoulder tentacles and displacement blur
          const pantherMat = new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.4 })
          const tentacleMat = new THREE.MeshStandardMaterial({ color: 0x312e81, roughness: 0.5 })
          const spineMat = new THREE.MeshStandardMaterial({ color: 0x6366f1, roughness: 0.2, metalness: 0.4 })
          const eyeMat = new THREE.MeshBasicMaterial({ color: 0x10b981 })

          // Sleek athletic feline torso
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.72), pantherMat)
          torso.position.set(0, 0.38, 0)
          torso.castShadow = true
          figureGroup.add(torso)

          // Feline predatory skull
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.20, 0.26), pantherMat)
          head.position.set(0, 0.54, 0.36)
          const earL = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.10, 4), pantherMat)
          earL.position.set(-0.08, 0.68, 0.32)
          const earR = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.10, 4), pantherMat)
          earR.position.set(0.08, 0.68, 0.32)
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), eyeMat)
          eyeL.position.set(-0.07, 0.56, 0.48)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), eyeMat)
          eyeR.position.set(0.07, 0.56, 0.48)
          figureGroup.add(head, earL, earR, eyeL, eyeR)

          // Six digitigrade feline legs (front, middle, rear)
          const legGeo = new THREE.CylinderGeometry(0.05, 0.065, 0.34, 6)
          const zOffsets = [0.24, 0.0, -0.24]
          zOffsets.forEach((zPos) => {
            const lLeg = new THREE.Mesh(legGeo, pantherMat)
            lLeg.position.set(-0.16, 0.18, zPos)
            const rLeg = new THREE.Mesh(legGeo, pantherMat)
            rLeg.position.set(0.16, 0.18, zPos)
            figureGroup.add(lLeg, rLeg)
          })

          // Twin arched shoulder tentacles with spined pads
          for (let side = -1; side <= 1; side += 2) {
            const tentGroup = new THREE.Group()
            const tentStem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.46, 6), tentacleMat)
            tentStem.position.set(0, 0.20, 0.06)
            tentStem.rotation.x = -0.4
            const tentPad = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), spineMat)
            tentPad.position.set(0, 0.44, 0.16)
            tentGroup.add(tentStem, tentPad)

            // Spikes on pad
            for (let sp = 0; sp < 4; sp++) {
              const spike = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.07, 4), spineMat)
              const ang = (sp / 4) * Math.PI * 2
              spike.position.set(Math.cos(ang) * 0.06, 0.44, 0.16 + Math.sin(ang) * 0.06)
              spike.rotation.z = Math.cos(ang) * 0.5
              tentGroup.add(spike)
            }

            tentGroup.position.set(side * 0.14, 0.48, 0.12)
            tentGroup.rotation.z = side * 0.3
            figureGroup.add(tentGroup)
          }

          // Long tail
          const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.42, 6), pantherMat)
          tail.position.set(0, 0.36, -0.44)
          tail.rotation.x = 1.0
          figureGroup.add(tail)

          // Displacement Illusion Ghost (semi-translucent silhouette shifted to the side)
          const ghostMat = new THREE.MeshBasicMaterial({ color: 0x818cf8, transparent: true, opacity: 0.28 })
          const ghostTorso = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.26, 0.68), ghostMat)
          ghostTorso.position.set(0.24, 0.38, 0)
          figureGroup.add(ghostTorso)
        } else if (isSkeleton) {
          // SKELETON WARRIOR / ARCHER MODEL: Exposed ivory bone ribcage, glowing soul-fire eye sockets, broadsword & shield or bone bow
          const boneMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 })
          const soulMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })

          // Spinal column & pelvic cradle
          const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.50, 6), boneMat)
          spine.position.set(0, 0.50, 0)
          const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.10, 0.16), boneMat)
          pelvis.position.set(0, 0.32, 0)
          figureGroup.add(spine, pelvis)

          // Exposed ribcage slats
          for (let r = 0; r < 4; r++) {
            const rib = new THREE.Mesh(new THREE.BoxGeometry(0.28 - r * 0.02, 0.035, 0.18), boneMat)
            rib.position.set(0, 0.46 + r * 0.07, 0.02)
            figureGroup.add(rib)
          }

          // Skeletal Skull
          const skull = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), boneMat)
          skull.position.set(0, 0.84, 0.02)
          skull.castShadow = true
          const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.12), boneMat)
          jaw.position.set(0, 0.74, 0.06)
          figureGroup.add(skull, jaw)

          // Hollow eye sockets glowing with cyan soul-fire
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.024, 4, 4), soulMat)
          eyeL.position.set(-0.05, 0.85, 0.13)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.024, 4, 4), soulMat)
          eyeR.position.set(0.05, 0.85, 0.13)
          figureGroup.add(eyeL, eyeR)

          // Slender leg bones
          const legGeo = new THREE.CylinderGeometry(0.03, 0.035, 0.34, 6)
          const legL = new THREE.Mesh(legGeo, boneMat)
          legL.position.set(-0.09, 0.17, 0)
          const legR = new THREE.Mesh(legGeo, boneMat)
          legR.position.set(0.09, 0.17, 0)
          figureGroup.add(legL, legR)

          // Weapon: Bone Bow (Archer) or Rusted Sword & Shield (Warrior)
          if (template.includes('archer') || nameLower.includes('archer') || nameLower.includes('deadeye')) {
            const bow = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.02, 6, 16, Math.PI * 0.9), boneMat)
            bow.rotation.y = Math.PI / 2
            bow.position.set(-0.18, 0.52, 0.10)
            const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.38, 6), darkSteelMat)
            quiver.rotation.z = -0.35
            quiver.position.set(0.08, 0.62, -0.12)
            figureGroup.add(bow, quiver)
          } else {
            // Rusted notched blade
            const sword = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.55, 0.08), steelMat)
            sword.position.set(0.20, 0.52, 0.16)
            sword.rotation.x = -0.4
            // Cracked round shield
            const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 8), darkSteelMat)
            shield.rotation.z = Math.PI / 2
            shield.position.set(-0.18, 0.52, 0.12)
            figureGroup.add(sword, shield)
          }
        } else if (isMimic) {
          // MIMIC MODEL: Open toothy treasure chest with flailing violet tongue, yellow eyes, and pseudopods
          const woodMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.7 })
          const ironMat = new THREE.MeshStandardMaterial({ color: 0x78716c, metalness: 0.8, roughness: 0.3 })
          const toothMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.3 })
          const tongueMat = new THREE.MeshStandardMaterial({ color: 0xa855f7, roughness: 0.25 })
          const eyeMat = new THREE.MeshBasicMaterial({ color: 0xeab308 })

          // Lower chest box
          const chestBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, 0.36), woodMat)
          chestBase.position.set(0, 0.18, 0)
          chestBase.castShadow = true
          const baseBand = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.38), ironMat)
          baseBand.position.set(0, 0.18, 0)
          figureGroup.add(chestBase, baseBand)

          // Upper chest lid hinged open violently at a 65-degree angle
          const chestLid = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.36), woodMat)
          chestLid.position.set(0, 0.44, -0.08)
          chestLid.rotation.x = -0.85
          chestLid.castShadow = true
          figureGroup.add(chestLid)

          // Top and bottom rows of sharp jagged fangs
          for (let f = 0; f < 6; f++) {
            const fangTop = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.09, 4), toothMat)
            fangTop.position.set(-0.16 + f * 0.064, 0.42, 0.08)
            fangTop.rotation.x = Math.PI * 0.8
            const fangBtm = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 4), toothMat)
            fangBtm.position.set(-0.16 + f * 0.064, 0.30, 0.14)
            figureGroup.add(fangTop, fangBtm)
          }

          // Undulating fleshy purple tongue spilling out
          const tongue = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.40, 8), tongueMat)
          tongue.position.set(0, 0.24, 0.26)
          tongue.rotation.x = 1.1
          figureGroup.add(tongue)

          // Cluster of glaring amber eyes along the chest rim
          for (let eIdx = 0; eIdx < 4; eIdx++) {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 4, 4), eyeMat)
            eye.position.set(-0.12 + eIdx * 0.08, 0.33, 0.18)
            figureGroup.add(eye)
          }
        } else if (isIntellectDevourer) {
          // INTELLECT DEVOURER MODEL: Convoluted cerebral brain with four clawed bestial legs and psionic aura
          const brainMat = new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.65 })
          const legMat = new THREE.MeshStandardMaterial({ color: 0x9d174d, roughness: 0.5 })
          const psionicMat = new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.65 })

          // Left and Right Cerebral Hemispheres
          const hemiL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), brainMat)
          hemiL.scale.set(0.9, 0.75, 1.25)
          hemiL.position.set(-0.09, 0.40, 0)
          const hemiR = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), brainMat)
          hemiR.scale.set(0.9, 0.75, 1.25)
          hemiR.position.set(0.09, 0.40, 0)
          figureGroup.add(hemiL, hemiR)

          // Four clawed bestial legs
          const legGeo = new THREE.CylinderGeometry(0.045, 0.065, 0.28, 6)
          const legFL = new THREE.Mesh(legGeo, legMat)
          legFL.position.set(-0.16, 0.16, 0.14)
          const legFR = new THREE.Mesh(legGeo, legMat)
          legFR.position.set(0.16, 0.16, 0.14)
          const legBL = new THREE.Mesh(legGeo, legMat)
          legBL.position.set(-0.16, 0.16, -0.14)
          const legBR = new THREE.Mesh(legGeo, legMat)
          legBR.position.set(0.16, 0.16, -0.14)
          figureGroup.add(legFL, legFR, legBL, legBR)

          // Orbiting psychokinetic energy rings
          const aura = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.015, 6, 16), psionicMat)
          aura.rotation.x = Math.PI / 3
          aura.position.set(0, 0.42, 0)
          figureGroup.add(aura)
        } else if (isGithyanki) {
          // GITHYANKI WARRIOR MODEL: Chartreuse skin, astral silver-bronze plate armor, pauldrons, arms, topknot & iconic Silver Greatsword
          const githSkin = new THREE.MeshStandardMaterial({ color: 0x84cc16, roughness: 0.55 })
          const astralPlate = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.25 })
          const crimsonCloth = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.6 })
          const silverBlade = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.95, roughness: 0.1, emissive: 0x38bdf8, emissiveIntensity: 0.25 })

          // Slender martial torso in astral plate cuirass + crimson sash & flowing cape
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.48, 0.22), astralPlate)
          torso.position.set(0, 0.62, 0)
          torso.castShadow = true
          const tabard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.46, 0.24), crimsonCloth)
          tabard.position.set(0, 0.52, 0)
          const cape = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.58, 0.03), crimsonCloth)
          cape.position.set(0, 0.54, -0.14)
          cape.rotation.x = -0.12
          figureGroup.add(torso, tabard, cape)

          // Astral Pauldrons & Articulated Arms
          for (let side = -1; side <= 1; side += 2) {
            const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.16), astralPlate)
            pauldron.position.set(side * 0.22, 0.82, 0)
            pauldron.rotation.z = side * -0.25
            const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.30, 7), githSkin)
            arm.position.set(side * 0.22, 0.64, 0.05)
            arm.rotation.x = -0.4
            const gauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.042, 0.14, 7), astralPlate)
            gauntlet.position.set(side * 0.22, 0.52, 0.11)
            gauntlet.rotation.x = -0.4
            figureGroup.add(pauldron, arm, gauntlet)
          }

          // Angular head with fierce eyes, pointed ears & topknot hair
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), githSkin)
          head.position.set(0, 0.98, 0.02)
          head.castShadow = true
          const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a })
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.02, 4, 4), eyeMat)
          eyeL.position.set(-0.05, 1.00, 0.15)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.02, 4, 4), eyeMat)
          eyeR.position.set(0.05, 1.00, 0.15)
          const earL = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.18, 4), githSkin)
          earL.rotation.z = Math.PI / 3.2
          earL.position.set(-0.16, 1.02, -0.04)
          const earR = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.18, 4), githSkin)
          earR.rotation.z = -Math.PI / 3.2
          earR.position.set(0.16, 1.02, -0.04)
          const topknot = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 6), darkSteelMat)
          topknot.position.set(0, 1.20, -0.05)
          topknot.rotation.x = -0.35
          figureGroup.add(head, eyeL, eyeR, earL, earR, topknot)

          // Legs in segmented greaves & armored sabatons
          for (let side = -1; side <= 1; side += 2) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.34, 0.13), astralPlate)
            leg.position.set(side * 0.10, 0.24, 0)
            const boot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.17), darkSteelMat)
            boot.position.set(side * 0.10, 0.08, 0.02)
            figureGroup.add(leg, boot)
          }

          // Iconic Two-Handed Githyanki Silver Greatsword with Astral Gem Pommel
          const swordHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 6), astralPlate)
          swordHilt.position.set(0.24, 0.56, 0.18)
          swordHilt.rotation.x = -0.5
          const swordCross = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.06), goldMat)
          swordCross.position.set(0.24, 0.68, 0.18)
          swordCross.rotation.x = -0.5
          const swordBlade = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.96, 0.15), silverBlade)
          swordBlade.position.set(0.24, 1.12, 0.18)
          swordBlade.rotation.x = -0.5
          figureGroup.add(swordHilt, swordCross, swordBlade)
        } else if (isHobgoblin) {
          // HOBGOBLIN WARLORD MODEL: Heavy martial commander with dusky red-orange skin, horned helm, articulated legs/arms, war-shield, spiked warhammer & back banner
          const hobSkin = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.6 })
          const ironPlate = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 })
          const bannerMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, side: THREE.DoubleSide })

          // Broad armored torso + crimson belt & faulds
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.50, 0.26), ironPlate)
          torso.position.set(0, 0.62, 0)
          torso.castShadow = true
          const belt = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.07, 0.28), bannerMat)
          belt.position.set(0, 0.40, 0)
          figureGroup.add(torso, belt)

          // Heavy Armored Legs, Boots, Spiked Pauldrons & Arms
          for (let side = -1; side <= 1; side += 2) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.30, 7), ironPlate)
            leg.position.set(side * 0.13, 0.24, 0)
            const boot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.10, 0.17), darkSteelMat)
            boot.position.set(side * 0.13, 0.09, 0.02)
            const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.18), ironPlate)
            pauldron.position.set(side * 0.27, 0.82, 0)
            pauldron.rotation.z = side * -0.2
            const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.32, 7), hobSkin)
            arm.position.set(side * 0.27, 0.62, 0.05)
            arm.rotation.x = -0.35
            figureGroup.add(leg, boot, pauldron, arm)
          }

          // Horned Commander War-Helm with Visor Faceplate
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), hobSkin)
          head.position.set(0, 0.98, 0.04)
          const helm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.28), ironPlate)
          helm.position.set(0, 1.03, 0.01)
          const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 5), darkSteelMat)
          hornL.rotation.z = Math.PI / 3.5
          hornL.position.set(-0.16, 1.12, 0)
          const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 5), darkSteelMat)
          hornR.rotation.z = -Math.PI / 3.5
          hornR.position.set(0.16, 1.12, 0)
          const plume = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.24), bannerMat)
          plume.position.set(0, 1.22, 0)
          figureGroup.add(head, helm, hornL, hornR, plume)

          // Back Military War Standard with Crossbar
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 6), woodMat)
          pole.position.set(-0.14, 0.85, -0.16)
          const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.44), bannerMat)
          flag.position.set(-0.14, 1.15, -0.30)
          flag.rotation.y = Math.PI / 2
          figureGroup.add(pole, flag)

          // Heavy Spiked Warhammer (Right Hand) + Bossed Legion Shield (Left Arm)
          const hammerShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6), woodMat)
          hammerShaft.position.set(0.32, 0.56, 0.16)
          const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.24), ironPlate)
          hammerHead.position.set(0.32, 0.88, 0.16)
          const hammerSpike = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 4), steelMat)
          hammerSpike.rotation.x = Math.PI / 2
          hammerSpike.position.set(0.32, 0.88, 0.32)
          const shield = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.30), bannerMat)
          shield.position.set(-0.32, 0.58, 0.14)
          shield.rotation.y = -0.3
          const shieldBoss = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), ironPlate)
          shieldBoss.position.set(-0.35, 0.58, 0.15)
          figureGroup.add(hammerShaft, hammerHead, hammerSpike, shield, shieldBoss)
        } else if (isGnoll) {
          // GNOLL PACK HUNTER MODEL: Savage hyena head with bared teeth, alert ears, bristling dorsal mane, spiked bone harness
          const gnollFur = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85 })
          const snoutMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.6 })

          // Hunched savage torso
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.50, 0.26), gnollFur)
          torso.position.set(0, 0.52, 0.05)
          torso.rotation.x = 0.2
          torso.castShadow = true
          figureGroup.add(torso)

          // Hyena Head with elongated snout
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.24), gnollFur)
          head.position.set(0, 0.84, 0.22)
          const snout = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.18), snoutMat)
          snout.position.set(0, 0.80, 0.36)
          const earL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8), gnollFur)
          earL.position.set(-0.09, 0.98, 0.20)
          const earR = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8), gnollFur)
          earR.position.set(0.09, 0.98, 0.20)
          figureGroup.add(head, snout, earL, earR)

          // Bristling dorsal mane along the spine
          for (let m = 0; m < 5; m++) {
            const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 4), darkSteelMat)
            tuft.position.set(0, 0.44 + m * 0.08, -0.10 + m * 0.04)
            tuft.rotation.x = -0.5
            figureGroup.add(tuft)
          }

          // Digitigrade legs
          const legGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.36, 6)
          const legL = new THREE.Mesh(legGeo, gnollFur)
          legL.position.set(-0.14, 0.18, 0.02)
          const legR = new THREE.Mesh(legGeo, gnollFur)
          legR.position.set(0.14, 0.18, 0.02)
          figureGroup.add(legL, legR)

          // Three-Headed Spiked Flail
          const flailPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.50, 6), woodMat)
          flailPole.position.set(0.24, 0.48, 0.16)
          const flailBall = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), darkSteelMat)
          flailBall.position.set(0.24, 0.82, 0.20)
          figureGroup.add(flailPole, flailBall)
        } else if (isBasilisk) {
          // BASILISK MODEL: Heavy 8-legged reptilian crawler with stony scales, dorsal spine, and glowing petrifying eyes
          const basiliskSkin = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.8 })
          const spineMat = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.5 })
          const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 })

          // Low-slung armored reptilian body
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.26, 0.76), basiliskSkin)
          body.position.set(0, 0.22, 0)
          body.castShadow = true
          figureGroup.add(body)

          // Heavy reptilian head
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.28), basiliskSkin)
          head.position.set(0, 0.26, 0.44)
          head.castShadow = true
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.03, 4, 4), eyeMat)
          eyeL.position.set(-0.11, 0.32, 0.50)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.03, 4, 4), eyeMat)
          eyeR.position.set(0.11, 0.32, 0.50)
          figureGroup.add(head, eyeL, eyeR)

          // Serrated dorsal spine crest
          for (let s = 0; s < 6; s++) {
            const crest = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 4), spineMat)
            crest.position.set(0, 0.40, -0.28 + s * 0.12)
            figureGroup.add(crest)
          }

          // 8 Splayed crawling legs (4 on each side)
          const legGeo = new THREE.CylinderGeometry(0.04, 0.05, 0.22, 6)
          for (let l = 0; l < 4; l++) {
            const zP = -0.24 + l * 0.16
            const legL = new THREE.Mesh(legGeo, basiliskSkin)
            legL.position.set(-0.24, 0.11, zP)
            legL.rotation.z = 0.5
            const legR = new THREE.Mesh(legGeo, basiliskSkin)
            legR.position.set(0.24, 0.11, zP)
            legR.rotation.z = -0.5
            figureGroup.add(legL, legR)
          }
        } else if (isGelatinousCube) {
          // GELATINOUS CUBE MODEL: Translucent quivering cubic slime with suspended bones and sword inside
          const cubeMat = new THREE.MeshStandardMaterial({
            color: 0x10b981,
            transparent: true,
            opacity: 0.62,
            roughness: 0.1,
            metalness: 0.15,
          })
          const boneMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 })

          // Outer quivering cube
          const cube = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.72, 0.72), cubeMat)
          cube.position.set(0, 0.42, 0)
          cube.castShadow = true
          figureGroup.add(cube)

          // Suspended digested adventurer relics inside the translucent cube
          const skull = new THREE.Mesh(new THREE.SphereGeometry(0.10, 6, 6), boneMat)
          skull.position.set(0.08, 0.52, 0.05)
          const ribs = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.10, 0.12), boneMat)
          ribs.position.set(0.08, 0.36, 0.05)
          const sword = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.48, 0.08), steelMat)
          sword.position.set(-0.12, 0.42, -0.06)
          sword.rotation.set(0.6, 0.4, 0.5)
          figureGroup.add(skull, ribs, sword)
        } else if (isHarpy) {
          // HARPY MODEL: Avian-humanoid with feathered wings, raptor talons, and open singing siren maw
          const featherMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.85 })
          const skinMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.6 })
          const talonMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.3 })

          // Slender humanoid torso
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.46, 0.20), skinMat)
          torso.position.set(0, 0.55, 0)
          torso.castShadow = true
          figureGroup.add(torso)

          // Wild plumage head with singing open mouth
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), skinMat)
          head.position.set(0, 0.90, 0.04)
          const hairPlume = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 6), featherMat)
          hairPlume.position.set(0, 1.08, -0.06)
          hairPlume.rotation.x = -0.3
          const mouth = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 6), talonMat)
          mouth.position.set(0, 0.86, 0.16)
          mouth.rotation.x = Math.PI / 2
          figureGroup.add(head, hairPlume, mouth)

          // Large sweeping feathered raptor wings
          const wingSpan = 0.58
          const wingL = new THREE.Mesh(new THREE.PlaneGeometry(wingSpan, 0.38), featherMat)
          wingL.position.set(-0.35, 0.72, -0.06)
          wingL.rotation.set(0, Math.PI / 4, 0.3)
          const wingR = new THREE.Mesh(new THREE.PlaneGeometry(wingSpan, 0.38), featherMat)
          wingR.position.set(0.35, 0.72, -0.06)
          wingR.rotation.set(0, -Math.PI / 4, -0.3)
          figureGroup.add(wingL, wingR)

          // Raptor talon legs gripping plinth
          const legGeo = new THREE.CylinderGeometry(0.04, 0.05, 0.34, 6)
          const legL = new THREE.Mesh(legGeo, talonMat)
          legL.position.set(-0.11, 0.18, 0)
          const legR = new THREE.Mesh(legGeo, talonMat)
          legR.position.set(0.11, 0.18, 0)
          figureGroup.add(legL, legR)
        } else if (isVampire) {
          // VAMPIRE SPAWN MODEL: Aristocratic crimson velvet doublet, high popped Gothic cape, pale skin, red eyes & silver rapier
          const vampSkin = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35 })
          const velvetMat = new THREE.MeshStandardMaterial({ color: 0x881337, roughness: 0.5 })
          const capeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
          const capeLiningMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, side: THREE.DoubleSide })
          const redEyeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 })

          // Aristocratic doublet torso
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.48, 0.20), velvetMat)
          torso.position.set(0, 0.60, 0)
          torso.castShadow = true
          figureGroup.add(torso)

          // High popped Gothic cape collar
          const capeCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.20, 0.28, 8, 1, true, 0, Math.PI), capeLiningMat)
          capeCollar.position.set(0, 0.90, -0.04)
          capeCollar.rotation.y = Math.PI / 2
          const capeBody = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.75), capeMat)
          capeBody.position.set(0, 0.50, -0.14)
          capeBody.rotation.x = -0.12
          figureGroup.add(capeCollar, capeBody)

          // Pale noble head & slicked hair
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), vampSkin)
          head.position.set(0, 0.96, 0.02)
          head.castShadow = true
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), redEyeMat)
          eyeL.position.set(-0.05, 0.98, 0.14)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), redEyeMat)
          eyeR.position.set(0.05, 0.98, 0.14)
          figureGroup.add(head, eyeL, eyeR)

          // Leg boots
          const legGeo = new THREE.BoxGeometry(0.10, 0.36, 0.14)
          const legL = new THREE.Mesh(legGeo, darkSteelMat)
          legL.position.set(-0.09, 0.18, 0)
          const legR = new THREE.Mesh(legGeo, darkSteelMat)
          legR.position.set(0.09, 0.18, 0)
          figureGroup.add(legL, legR)

          // Gleaming Silver Rapier with basket guard
          const rapierBlade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.75, 0.03), steelMat)
          rapierBlade.position.set(0.24, 0.65, 0.20)
          rapierBlade.rotation.x = -0.3
          const basket = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6, 0, Math.PI * 2, 0, Math.PI / 2), goldMat)
          basket.position.set(0.24, 0.36, 0.12)
          figureGroup.add(rapierBlade, basket)
        } else if (template.includes('cultist') || safeName.includes('cultist')) {
          // HOLLOW CULTIST: Deep cowled obsidian-crimson ritual robes, golden occult mask, glowing violet eyes, ritual kris dagger & dark grimoire
          const robeMat = new THREE.MeshStandardMaterial({ color: 0x3b0764, roughness: 0.78 })
          const trimMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.65 })
          const eyeGlow = new THREE.MeshBasicMaterial({ color: 0xc084fc })

          const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 0.72, 10), robeMat)
          robe.position.y = 0.44
          robe.castShadow = true
          const stole = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.64, 0.24), trimMat)
          stole.position.set(0, 0.48, 0.04)
          const shoulders = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.14, 8), trimMat)
          shoulders.position.y = 0.78

          const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), darkSteelMat)
          head.position.set(0, 0.96, 0.02)
          const cowl = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.36, 8), robeMat)
          cowl.position.set(0, 1.06, -0.04)
          cowl.rotation.x = -0.25
          const mask = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.16, 6, 1, false, -Math.PI / 3, (Math.PI * 2) / 3), goldMat)
          mask.position.set(0, 0.95, 0.06)
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.024, 5, 5), eyeGlow)
          eyeL.position.set(-0.045, 0.97, 0.16)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.024, 5, 5), eyeGlow)
          eyeR.position.set(0.045, 0.97, 0.16)

          const sleeveL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.34, 6), robeMat)
          sleeveL.position.set(-0.22, 0.62, 0.08)
          sleeveL.rotation.x = -0.45
          const sleeveR = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.34, 6), robeMat)
          sleeveR.position.set(0.22, 0.62, 0.08)
          sleeveR.rotation.x = -0.55

          // Sacrificial wavy dagger + levitating occult orb
          const krisBlade = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.36, 4), steelMat)
          krisBlade.position.set(0.24, 0.64, 0.26)
          krisBlade.rotation.x = Math.PI / 2 - 0.5
          const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.075), eyeGlow)
          orb.position.set(-0.24, 0.68, 0.24)

          figureGroup.add(robe, stole, shoulders, head, cowl, mask, eyeL, eyeR, sleeveL, sleeveR, krisBlade, orb)
        } else if (template.includes('wight') || safeName.includes('wight')) {
          // CRYPT WIGHT: Barrow-king undead in corroded bronze-iron plate, tattered burial cape, jagged iron crown, emerald soul-eyes & runed greatsword
          const boneMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.6 })
          const barrowArmorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.72 })
          const shroudMat = new THREE.MeshStandardMaterial({ color: 0x134e4a, roughness: 0.85, side: THREE.DoubleSide })
          const soulGlow = new THREE.MeshBasicMaterial({ color: 0x34d399 })

          const legL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.14), barrowArmorMat)
          legL.position.set(-0.10, 0.24, 0)
          const legR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.14), barrowArmorMat)
          legR.position.set(0.10, 0.24, 0)
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.48, 0.22), barrowArmorMat)
          torso.position.y = 0.64
          torso.castShadow = true
          const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.76), shroudMat)
          cape.position.set(0, 0.52, -0.14)
          cape.rotation.x = 0.14

          const pauldronL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), barrowArmorMat)
          pauldronL.position.set(-0.23, 0.82, 0)
          const pauldronR = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), barrowArmorMat)
          pauldronR.position.set(0.23, 0.82, 0)

          const skull = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), boneMat)
          skull.position.set(0, 1.00, 0.02)
          const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.10, 8, 1, true), goldMat)
          crown.position.set(0, 1.10, 0.02)
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.026, 5, 5), soulGlow)
          eyeL.position.set(-0.048, 1.01, 0.14)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.026, 5, 5), soulGlow)
          eyeR.position.set(0.048, 1.01, 0.14)

          const sword = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.82, 0.12), steelMat)
          sword.position.set(0.26, 0.72, 0.20)
          sword.rotation.x = -0.45
          const guard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.06), goldMat)
          guard.position.set(0.26, 0.42, 0.12)

          figureGroup.add(legL, legR, torso, cape, pauldronL, pauldronR, skull, crown, eyeL, eyeR, sword, guard)
        } else if (template.includes('knight') || template.includes('sentinel') || safeName.includes('sentinel')) {
          // RUNEBOUND KNIGHT / SUNSTONE SENTINEL: Heavy runic plate colossus with glowing visor, pauldrons, tower shield & runic halberd/blade
          const runeGlow = new THREE.MeshBasicMaterial({ color: template.includes('sunstone') ? 0xfbbf24 : 0x38bdf8 })
          const plateMat = template.includes('sunstone') ? goldMat : steelMat

          const greaveL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.38, 0.16), plateMat)
          greaveL.position.set(-0.12, 0.26, 0)
          const greaveR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.38, 0.16), plateMat)
          greaveR.position.set(0.12, 0.26, 0)
          const cuirass = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.50, 0.26), plateMat)
          cuirass.position.y = 0.68
          cuirass.castShadow = true
          const coreRune = new THREE.Mesh(new THREE.OctahedronGeometry(0.065), runeGlow)
          coreRune.position.set(0, 0.70, 0.14)

          const pL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.22), darkSteelMat)
          pL.position.set(-0.26, 0.86, 0)
          const pR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.22), darkSteelMat)
          pR.position.set(0.26, 0.86, 0)

          const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.28, 8), plateMat)
          helm.position.set(0, 1.06, 0)
          const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.06), runeGlow)
          visor.position.set(0, 1.06, 0.14)
          const crest = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.26), runeGlow)
          crest.position.set(0, 1.24, 0)

          const shield = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.58, 0.38), darkSteelMat)
          shield.position.set(-0.28, 0.62, 0.14)
          shield.rotation.y = -0.25
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.78, 0.13), plateMat)
          blade.position.set(0.28, 0.78, 0.20)
          blade.rotation.x = -0.4

          figureGroup.add(greaveL, greaveR, cuirass, coreRune, pL, pR, helm, visor, crest, shield, blade)
        } else if (template.includes('troll') || safeName.includes('troll')) {
          // CAVERN TROLL: Hulking mossy-hide brute with massive hunched shoulders, lower tusks, amber eyes & spiked tree-trunk club
          const trollHide = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.88 })
          const mossMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.92 })
          const tuskMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.4 })
          const amberEye = new THREE.MeshBasicMaterial({ color: 0xf59e0b })

          const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.36, 7), trollHide)
          legL.position.set(-0.15, 0.24, 0)
          const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.36, 7), trollHide)
          legR.position.set(0.15, 0.24, 0)
          const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 1), trollHide)
          torso.scale.set(1.15, 1.25, 0.95)
          torso.position.set(0, 0.66, 0.02)
          torso.castShadow = true
          const mossBack = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 1), mossMat)
          mossBack.position.set(0, 0.84, -0.08)

          const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.24), trollHide)
          head.position.set(0, 0.96, 0.14)
          const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.09, 0.20), trollHide)
          jaw.position.set(0, 0.88, 0.18)
          const tuskL = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.10, 4), tuskMat)
          tuskL.position.set(-0.07, 0.93, 0.27)
          const tuskR = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.10, 4), tuskMat)
          tuskR.position.set(0.07, 0.93, 0.27)
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.025, 5, 5), amberEye)
          eyeL.position.set(-0.06, 0.99, 0.26)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.025, 5, 5), amberEye)
          eyeR.position.set(0.06, 0.99, 0.26)

          const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.48, 7), trollHide)
          armL.position.set(-0.30, 0.62, 0.08)
          armL.rotation.z = 0.2
          const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.48, 7), trollHide)
          armR.position.set(0.30, 0.62, 0.08)
          armR.rotation.x = -0.5

          const club = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.05, 0.72, 7), woodMat)
          club.position.set(0.32, 0.74, 0.32)
          club.rotation.x = -0.6

          figureGroup.add(legL, legR, torso, mossBack, head, jaw, tuskL, tuskR, eyeL, eyeR, armL, armR, club)
        } else if (template.includes('hag') || template.includes('wretch') || safeName.includes('hag')) {
          // MIRE HAG / BOG WRETCH: Hunched swamp crone / mire creature with tattered moss shawl, gnarled staff & glowing bog-lantern
          const bogSkin = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.82 })
          const shawlMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.9 })
          const bogGlow = new THREE.MeshBasicMaterial({ color: 0x84cc16 })

          const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.62, 8), shawlMat)
          skirt.position.y = 0.38
          skirt.castShadow = true
          const hunchTorso = new THREE.Mesh(new THREE.SphereGeometry(0.21, 8, 8), shawlMat)
          hunchTorso.position.set(0, 0.68, -0.02)
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), bogSkin)
          head.position.set(0, 0.88, 0.10)
          const nose = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.10, 4), bogSkin)
          nose.rotation.x = Math.PI / 2 + 0.2
          nose.position.set(0, 0.87, 0.24)
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.022, 5, 5), bogGlow)
          eyeL.position.set(-0.045, 0.90, 0.21)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.022, 5, 5), bogGlow)
          eyeR.position.set(0.045, 0.90, 0.21)

          const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.05, 6), woodMat)
          staff.position.set(0.24, 0.58, 0.16)
          staff.rotation.x = -0.15
          const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.065), bogGlow)
          lantern.position.set(0.24, 1.02, 0.24)

          figureGroup.add(skirt, hunchTorso, head, nose, eyeL, eyeR, staff, lantern)
        } else if (template.includes('stalker') || template.includes('reaver') || safeName.includes('stalker')) {
          // VOID STALKER / ASTRAL REAVER: Sleek shadow-plated assassin with floating void-shards & twin phase-blades
          const voidArmor = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.7 })
          const voidGlow = new THREE.MeshBasicMaterial({ color: 0xa855f7 })

          const legL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.36, 0.12), voidArmor)
          legL.position.set(-0.09, 0.24, 0)
          const legR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.36, 0.12), voidArmor)
          legR.position.set(0.09, 0.24, 0)
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.46, 0.18), voidArmor)
          torso.position.y = 0.62
          torso.castShadow = true
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), voidArmor)
          head.position.set(0, 0.96, 0)
          const visor = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.035, 0.05), voidGlow)
          visor.position.set(0, 0.97, 0.12)

          const shardL = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), voidGlow)
          shardL.position.set(-0.26, 0.92, -0.04)
          const shardR = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), voidGlow)
          shardR.position.set(0.26, 0.92, -0.04)

          const bladeL = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.46, 0.07), voidGlow)
          bladeL.position.set(-0.22, 0.56, 0.22)
          bladeL.rotation.x = -0.7
          const bladeR = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.46, 0.07), voidGlow)
          bladeR.position.set(0.22, 0.56, 0.22)
          bladeR.rotation.x = -0.7

          figureGroup.add(legL, legR, torso, head, visor, shardL, shardR, bladeL, bladeR)
        } else {
          // GNARLKIN RAIDER / ARCHER (Full articulated goblinoid warrior with boots, legs, brigandine armor, arms, glowing eyes, ears & weapons)
          const goblinSkin = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.72 })
          const leatherArmor = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.8 })
          const eyeGlow = new THREE.MeshBasicMaterial({ color: 0xfacc15 })

          // Articulated legs & dark iron-shod boots
          const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.26, 0.14), darkSteelMat)
          bootL.position.set(-0.09, 0.20, 0.01)
          bootL.castShadow = true
          const bootR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.26, 0.14), darkSteelMat)
          bootR.position.set(0.09, 0.20, 0.01)
          bootR.castShadow = true

          // Brigandine leather torso + belt + shoulder guard
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.40, 0.20), leatherArmor)
          torso.position.y = 0.50
          torso.castShadow = true
          const belt = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.05, 0.22), darkSteelMat)
          belt.position.y = 0.34
          const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.03), goldMat)
          buckle.position.set(0, 0.34, 0.11)
          const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), darkSteelMat)
          pauldron.position.set(-0.18, 0.66, 0)
          figureGroup.add(bootL, bootR, torso, belt, buckle, pauldron)

          // Articulated goblin arms
          const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.30, 6), goblinSkin)
          armL.position.set(-0.19, 0.52, 0.06)
          armL.rotation.x = -0.35
          const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.30, 6), goblinSkin)
          armR.position.set(0.19, 0.52, 0.06)
          armR.rotation.x = -0.45
          figureGroup.add(armL, armR)

          // Goblin head, brow ridge, nose, glowing eyes & swept ears
          const goblinHead = new THREE.Mesh(new THREE.SphereGeometry(0.155, 10, 10), goblinSkin)
          goblinHead.position.set(0, 0.84, 0.02)
          goblinHead.castShadow = true
          const nose = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 4), goblinSkin)
          nose.rotation.x = Math.PI / 2
          nose.position.set(0, 0.83, 0.18)
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.024, 5, 5), eyeGlow)
          eyeL.position.set(-0.055, 0.86, 0.145)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.024, 5, 5), eyeGlow)
          eyeR.position.set(0.055, 0.86, 0.145)

          const earL = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.19, 4), goblinSkin)
          earL.rotation.z = Math.PI / 2.8
          earL.position.set(-0.20, 0.86, 0)
          const earR = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.19, 4), goblinSkin)
          earR.rotation.z = -Math.PI / 2.8
          earR.position.set(0.20, 0.86, 0)
          figureGroup.add(goblinHead, nose, eyeL, eyeR, earL, earR)

          // Weapon (Notched Scimitar + Spiked Buckler or Recurve Bow + Quiver)
          if (template.includes('archer')) {
            const bow = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.022, 6, 12, Math.PI * 0.92), woodMat)
            bow.rotation.y = Math.PI / 2
            bow.position.set(-0.22, 0.52, 0.14)
            const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.34, 6), leatherArmor)
            quiver.position.set(0.06, 0.58, -0.14)
            quiver.rotation.z = -0.35
            figureGroup.add(bow, quiver)
          } else {
            const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.12, 6), woodMat)
            hilt.position.set(0.22, 0.44, 0.16)
            hilt.rotation.x = -Math.PI / 4
            const blade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.44, 0.085), steelMat)
            blade.rotation.x = -Math.PI / 4
            blade.position.set(0.22, 0.60, 0.28)
            const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 10), woodMat)
            shield.rotation.z = Math.PI / 2
            shield.position.set(-0.23, 0.50, 0.10)
            const boss = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.09, 6), steelMat)
            boss.rotation.z = Math.PI / 2
            boss.position.set(-0.26, 0.50, 0.10)
            figureGroup.add(hilt, blade, shield, boss)
          }
        }
      } else {
        // ==========================================
        // HERO PARTY & MODULAR HUMANOID MINIATURES
        // ==========================================

        // Figure Group: Scaled and proportioned according to race physical traits
        const figureGroup = new THREE.Group()
        figureGroup.name = 'figureGroup'
        figureGroup.userData.isFallbackFigure = true
        figureGroup.scale.set(raceScale.width, raceScale.height, raceScale.depth)
        // Ground the soles precisely on top of the tabletop plinth (surface at y = 0.10)
        figureGroup.position.set(0, 0.10 * (1 - raceScale.height), 0)
        modelRoot.add(figureGroup)

        const isBulky = bodyType === 'bulky' || bodyType === 'muscular' || e.race === 'dwarf' || e.race === 'dragonborn' || e.race === 'orc'

        // 2. Legs / Skirt / Robe
        if (bodyType === 'robed') {
          // Flowing flared wizard robes with layered front tabard & boot tips
          const robeGeo = new THREE.CylinderGeometry(0.21, 0.36, 0.75, 14)
          const robe = new THREE.Mesh(robeGeo, clothMat)
          robe.position.y = 0.45
          robe.castShadow = true
          figureGroup.add(robe)

          // Embroidered front sash & golden hem trim
          const sash = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.66, 0.04), accentMat)
          sash.position.set(0, 0.44, 0.25)
          sash.rotation.x = -0.14
          const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.365, 0.37, 0.06, 14), accentMat)
          hem.position.y = 0.12
          const bootTipL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.12), darkSteelMat)
          bootTipL.position.set(-0.10, 0.11, 0.18)
          const bootTipR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.12), darkSteelMat)
          bootTipR.position.set(0.10, 0.11, 0.18)
          figureGroup.add(sash, hem, bootTipL, bootTipR)
        } else {
          // Articulated thighs, knee poleyns & armored greave boots
          const thighGeo = new THREE.CylinderGeometry(0.062, 0.055, 0.22, 8)
          const thighL = new THREE.Mesh(thighGeo, clothMat)
          thighL.position.set(-0.11, 0.38, 0.01)
          const thighR = new THREE.Mesh(thighGeo, clothMat)
          thighR.position.set(0.11, 0.38, 0.01)

          const kneeGeo = new THREE.SphereGeometry(0.058, 7, 7)
          const kneeL = new THREE.Mesh(kneeGeo, steelMat)
          kneeL.position.set(-0.11, 0.30, 0.05)
          const kneeR = new THREE.Mesh(kneeGeo, steelMat)
          kneeR.position.set(0.11, 0.30, 0.05)

          const bootGeo = new THREE.BoxGeometry(0.11, 0.22, 0.16)
          const bootL = new THREE.Mesh(bootGeo, darkSteelMat)
          bootL.position.set(-0.11, 0.18, 0.02)
          bootL.castShadow = true
          const bootR = new THREE.Mesh(bootGeo, darkSteelMat)
          bootR.position.set(0.11, 0.18, 0.02)
          bootR.castShadow = true

          // Boot sole treads, cuffs & armored shin greave plates
          const soleGeo = new THREE.BoxGeometry(0.12, 0.035, 0.18)
          const soleL = new THREE.Mesh(soleGeo, new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 }))
          soleL.position.set(-0.11, 0.08, 0.025)
          const soleR = new THREE.Mesh(soleGeo, new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 }))
          soleR.position.set(0.11, 0.08, 0.025)
          const greaveGeo = new THREE.BoxGeometry(0.075, 0.16, 0.04)
          const greaveL = new THREE.Mesh(greaveGeo, isBulky ? steelMat : goldMat)
          greaveL.position.set(-0.11, 0.20, 0.095)
          const greaveR = new THREE.Mesh(greaveGeo, isBulky ? steelMat : goldMat)
          greaveR.position.set(0.11, 0.20, 0.095)
          figureGroup.add(thighL, thighR, kneeL, kneeR, bootL, bootR, soleL, soleR, greaveL, greaveR)
        }

        // 3. Torso & Armor Plate
        const torsoW = isBulky ? 0.38 : bodyType === 'slender' ? 0.28 : 0.32
        const torsoD = isBulky ? 0.24 : 0.20
        const torsoH = 0.48

        const torsoGeo = new THREE.BoxGeometry(torsoW, torsoH, torsoD)
        const torso = new THREE.Mesh(torsoGeo, clothMat)
        torso.position.y = 0.65
        torso.castShadow = true
        figureGroup.add(torso)

        // Sculpted neck connecting torso & head
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 8), skinMat)
        neck.position.set(0, 0.90, 0)
        figureGroup.add(neck)

        // Armor Breastplate / Chest Harness (or Specialized NPC Apron / Vestments)
        if (!isNpc || isNpcKnight || safeName.includes('guard')) {
          const armorGeo = new THREE.BoxGeometry(torsoW * 0.94, torsoH * 0.75, torsoD * 0.8)
          let chestMat: THREE.Material = isBulky ? steelMat : accentMat
          if (armorTheme === 'scifi') {
            chestMat = darkSteelMat
          } else if (armorTheme === 'steampunk') {
            chestMat = new THREE.MeshStandardMaterial({ color: 0x92400e, metalness: 0.75, roughness: 0.3 })
          } else if (armorTheme === 'celestial') {
            chestMat = goldMat
          } else if (armorTheme === 'wilderness') {
            chestMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.85, metalness: 0.15 })
          }
          const armor = new THREE.Mesh(armorGeo, chestMat)
          armor.position.set(0, 0.68, 0.04)
          armor.castShadow = true
          figureGroup.add(armor)

          // Theme-specific 3D Chest Emblem / Core Detail
          if (armorTheme === 'scifi') {
            const coreMat = new THREE.MeshBasicMaterial({ color: 0x00d4ff })
            const coreRing = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 12), coreMat)
            coreRing.rotation.x = Math.PI / 2
            coreRing.position.set(0, 0.70, torsoD * 0.44 + 0.04)
            figureGroup.add(coreRing)
          } else if (armorTheme === 'steampunk') {
            const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.85, roughness: 0.25 })
            const gaugeRim = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.03, 10), brassMat)
            gaugeRim.rotation.x = Math.PI / 2
            gaugeRim.position.set(0, 0.70, torsoD * 0.44 + 0.04)
            const gaugeFace = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.034, 10), new THREE.MeshBasicMaterial({ color: 0xfef08a }))
            gaugeFace.rotation.x = Math.PI / 2
            gaugeFace.position.set(0, 0.70, torsoD * 0.44 + 0.042)
            figureGroup.add(gaugeRim, gaugeFace)
          } else if (armorTheme === 'celestial') {
            const starCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.055), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }))
            starCore.position.set(0, 0.70, torsoD * 0.44 + 0.04)
            figureGroup.add(starCore)
          } else if (armorTheme === 'wilderness') {
            const furCollar = new THREE.Mesh(
              new THREE.TorusGeometry(torsoW * 0.46, 0.048, 6, 12),
              new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.95 })
            )
            furCollar.rotation.x = Math.PI / 2
            furCollar.position.set(0, 0.86, 0.02)
            figureGroup.add(furCollar)
          } else {
            // Medieval Heraldic Center Ridge / Brass Cross Strip
            const vStrip = new THREE.Mesh(new THREE.BoxGeometry(0.035, torsoH * 0.70, 0.03), goldMat)
            vStrip.position.set(0, 0.68, torsoD * 0.44 + 0.03)
            figureGroup.add(vStrip)
          }
        } else if (isNpcSmith) {
          // Heavy Split Cowhide Leather Apron with iron rivets
          const smithApronMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.85 })
          const smithApron = new THREE.Mesh(new THREE.BoxGeometry(torsoW * 0.88, torsoH * 0.86, 0.05), smithApronMat)
          smithApron.position.set(0, 0.62, torsoD / 2 + 0.02)
          smithApron.castShadow = true
          const rivetL = new THREE.Mesh(new THREE.SphereGeometry(0.015, 4, 4), darkSteelMat)
          rivetL.position.set(-0.10, 0.76, torsoD / 2 + 0.05)
          const rivetR = new THREE.Mesh(new THREE.SphereGeometry(0.015, 4, 4), darkSteelMat)
          rivetR.position.set(0.10, 0.76, torsoD / 2 + 0.05)
          figureGroup.add(smithApron, rivetL, rivetR)
        } else if (isNpcBarkeep || (isNpc && safeName.includes('barkeep'))) {
          const apronMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.85 })
          const apron = new THREE.Mesh(new THREE.BoxGeometry(torsoW * 0.86, torsoH * 0.82, 0.04), apronMat)
          apron.position.set(0, 0.64, torsoD / 2 + 0.02)
          apron.castShadow = true
          figureGroup.add(apron)
        } else if (isNpcMerchant) {
          // Layered merchant pouch belt and coin sacks
          const pouchMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.7 })
          const pouchL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.08), pouchMat)
          pouchL.position.set(-torsoW / 2 + 0.02, 0.44, torsoD / 2 + 0.02)
          const pouchR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.08), pouchMat)
          pouchR.position.set(torsoW / 2 - 0.02, 0.44, torsoD / 2 + 0.02)
          const coinBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8), goldMat)
          coinBadge.position.set(0, 0.45, torsoD / 2 + 0.04)
          coinBadge.rotation.x = Math.PI / 2
          figureGroup.add(pouchL, pouchR, coinBadge)
        } else if (isNpcPriest) {
          // Ceremonial Holy Symbol Medallion
          const stolaMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.4, metalness: 0.7 })
          const medal = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), stolaMat)
          medal.position.set(0, 0.68, torsoD / 2 + 0.03)
          medal.rotation.x = Math.PI / 2
          figureGroup.add(medal)
        } else if (isNpcMage) {
          // Diagonal Scroll Canister Bandolier
          const strapMat = new THREE.MeshStandardMaterial({ color: 0x3f2512, roughness: 0.6 })
          const scrollMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.5 })
          const strap = new THREE.Mesh(new THREE.BoxGeometry(0.04, torsoH * 0.9, torsoD * 1.1), strapMat)
          strap.position.set(0, 0.65, 0)
          strap.rotation.z = 0.5
          const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 6), scrollMat)
          canister.position.set(-0.06, 0.66, torsoD / 2 + 0.04)
          canister.rotation.z = -0.5
          figureGroup.add(strap, canister)
        }

        // Gold Belt, Ornate Buckle, Hip Tassets & Adventurer Utility Gear (Pouch + Healing Potion Vial)
        const belt = new THREE.Mesh(new THREE.BoxGeometry(torsoW + 0.04, 0.06, torsoD + 0.04), darkSteelMat)
        belt.position.set(0, 0.45, 0)
        const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.04), goldMat)
        buckle.position.set(0, 0.45, torsoD / 2 + 0.02)
        const buckleGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.024), accentMat)
        buckleGem.position.set(0, 0.45, torsoD / 2 + 0.042)
        figureGroup.add(belt, buckle, buckleGem)

        // Hip Tasset Plates (Faulds) & Utility Belt Gear for non-robed figures
        if (bodyType !== 'robed') {
          const tassetMat = isBulky ? steelMat : darkSteelMat
          for (let side = -1; side <= 1; side += 2) {
            const tasset = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 0.18), tassetMat)
            tasset.position.set(side * (torsoW / 2 + 0.02), 0.37, 0.01)
            tasset.rotation.z = side * 0.18
            figureGroup.add(tasset)
          }
        }
        if (!isNpc) {
          // Adventurer Leather Belt Pouch on Right Hip + Glowing Crimson Healing Draught Vial on Left Hip
          const beltPouch = new THREE.Mesh(
            new THREE.BoxGeometry(0.065, 0.085, 0.06),
            new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.8 })
          )
          beltPouch.position.set(torsoW / 2 - 0.02, 0.42, torsoD / 2 + 0.02)
          const potionVial = new THREE.Mesh(
            new THREE.CylinderGeometry(0.02, 0.024, 0.065, 8),
            new THREE.MeshBasicMaterial({ color: 0xef4444 })
          )
          potionVial.position.set(-torsoW / 2 + 0.03, 0.42, torsoD / 2 + 0.025)
          const potionCork = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 6), woodMat)
          potionCork.position.set(-torsoW / 2 + 0.03, 0.46, torsoD / 2 + 0.025)
          figureGroup.add(beltPouch, potionVial, potionCork)
        }

        // 4. Pauldrons (Shoulder Guards) & Back / Cloak Wearables
        if (isBulky || e.archetype === 'vanguard' || armorTheme === 'scifi' || armorTheme === 'celestial') {
          const pauldronMat =
            armorTheme === 'celestial'
              ? goldMat
              : armorTheme === 'scifi'
                ? darkSteelMat
                : armorTheme === 'steampunk'
                  ? new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.8, roughness: 0.25 })
                  : armorTheme === 'wilderness'
                    ? new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.85 })
                    : steelMat
          const pGeo = new THREE.BoxGeometry(0.16, 0.12, 0.18)
          const pL = new THREE.Mesh(pGeo, pauldronMat)
          pL.position.set(-torsoW / 2 - 0.06, 0.84, 0)
          pL.rotation.z = -0.2
          const pR = new THREE.Mesh(pGeo, pauldronMat)
          pR.position.set(torsoW / 2 + 0.06, 0.84, 0)
          pR.rotation.z = 0.2
          figureGroup.add(pL, pR)

          if (armorTheme === 'wilderness') {
            // Primal Bone Spikes on Shoulders
            const boneMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.4 })
            const spL = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.14, 5), boneMat)
            spL.position.set(-torsoW / 2 - 0.08, 0.94, 0)
            spL.rotation.z = 0.35
            const spR = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.14, 5), boneMat)
            spR.position.set(torsoW / 2 + 0.08, 0.94, 0)
            spR.rotation.z = -0.35
            figureGroup.add(spL, spR)
          } else if (armorTheme === 'scifi') {
            // Neon Cyan Shoulder Trim Strips
            const trimMat = new THREE.MeshBasicMaterial({ color: 0x00d4ff })
            const trL = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.025, 0.19), trimMat)
            trL.position.set(-torsoW / 2 - 0.06, 0.88, 0)
            trL.rotation.z = -0.2
            const trR = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.025, 0.19), trimMat)
            trR.position.set(torsoW / 2 + 0.06, 0.88, 0)
            trR.rotation.z = 0.2
            figureGroup.add(trL, trR)
          }
        } else if (e.archetype === 'arcanist' || bodyType === 'robed') {
          // Mystic Arcane Mantle
          const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.12, 8), accentMat)
          mantle.position.set(0, 0.84, 0)
          figureGroup.add(mantle)
        }

        // Resolve Effective Back Wearable
        let effectiveBack = backStyle
        if (effectiveBack === 'auto') {
          if (armorTheme === 'scifi') effectiveBack = 'thruster'
          else if (armorTheme === 'steampunk') effectiveBack = 'backpack'
          else if (armorTheme === 'celestial' && (e.archetype === 'vanguard' || e.archetype === 'arcanist')) effectiveBack = 'wings'
          else if (e.archetype === 'warden') effectiveBack = 'backpack'
          else if (e.archetype === 'vanguard' || e.archetype === 'shadowblade' || e.archetype === 'arcanist') effectiveBack = 'cape'
          else effectiveBack = 'none'
        }

        if (effectiveBack === 'cape') {
          // Sweeping Heroic Cloak / Cape with High Collar, Gold Clasps, Chest Chain & Trim Hem
          const cloakGeo = new THREE.BoxGeometry(torsoW + 0.10, 0.68, 0.04)
          const cloak = new THREE.Mesh(cloakGeo, clothMat)
          cloak.position.set(0, 0.54, -torsoD / 2 - 0.04)
          cloak.rotation.x = -0.14
          cloak.castShadow = true
          const cloakHem = new THREE.Mesh(new THREE.BoxGeometry(torsoW + 0.11, 0.045, 0.045), goldMat)
          cloakHem.position.set(0, 0.21, -torsoD / 2 - 0.085)
          cloakHem.rotation.x = -0.14
          const cloakCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.08, 10, 1, true, Math.PI * 0.65, Math.PI * 1.3), clothMat)
          cloakCollar.position.set(0, 0.90, -0.02)
          const claspL = new THREE.Mesh(new THREE.SphereGeometry(0.034, 7, 7), goldMat)
          claspL.position.set(-torsoW * 0.36, 0.85, torsoD * 0.45)
          const claspR = new THREE.Mesh(new THREE.SphereGeometry(0.034, 7, 7), goldMat)
          claspR.position.set(torsoW * 0.36, 0.85, torsoD * 0.45)
          const claspChain = new THREE.Mesh(new THREE.BoxGeometry(torsoW * 0.72, 0.018, 0.02), goldMat)
          claspChain.position.set(0, 0.84, torsoD * 0.46)
          figureGroup.add(cloak, cloakHem, cloakCollar, claspL, claspR, claspChain)
        } else if (effectiveBack === 'backpack') {
          // Explorer Leather Pack, Rolled Bedroll, Buckle Straps & Hanging Brass Lantern (or Steam Pack in Steampunk)
          const packMat =
            armorTheme === 'steampunk'
              ? new THREE.MeshStandardMaterial({ color: 0x92400e, metalness: 0.7, roughness: 0.3 })
              : new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.8 })
          const pack = new THREE.Mesh(new THREE.BoxGeometry(torsoW * 0.82, 0.34, 0.16), packMat)
          pack.position.set(0, 0.66, -torsoD / 2 - 0.08)
          pack.castShadow = true
          const packFlap = new THREE.Mesh(new THREE.BoxGeometry(torsoW * 0.84, 0.12, 0.17), darkSteelMat)
          packFlap.position.set(0, 0.78, -torsoD / 2 - 0.08)
          const bedroll = new THREE.Mesh(
            new THREE.CylinderGeometry(0.055, 0.055, torsoW * 0.94, 10),
            armorTheme === 'steampunk' ? goldMat : accentMat
          )
          bedroll.rotation.z = Math.PI / 2
          bedroll.position.set(0, 0.87, -torsoD / 2 - 0.08)
          // Hanging Adventurer Lantern on Pack Side
          const lanternBody = new THREE.Mesh(
            new THREE.CylinderGeometry(0.028, 0.024, 0.07, 6),
            new THREE.MeshBasicMaterial({ color: 0xfef08a })
          )
          lanternBody.position.set(torsoW * 0.45, 0.56, -torsoD / 2 - 0.08)
          const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.03, 6), goldMat)
          lanternCap.position.set(torsoW * 0.45, 0.60, -torsoD / 2 - 0.08)
          figureGroup.add(pack, packFlap, bedroll, lanternBody, lanternCap)
        } else if (effectiveBack === 'wings') {
          // Multi-Tiered Sculpted Feathered Valkyrie / Celestial Wings (3 layered pinion tiers per side)
          const wingMat = new THREE.MeshStandardMaterial({
            color: armorTheme === 'celestial' ? 0xfef08a : 0xf8fafc,
            emissive: armorTheme === 'celestial' ? 0xca8a04 : 0x38bdf8,
            emissiveIntensity: 0.22,
            roughness: 0.32,
            side: THREE.DoubleSide,
          })
          for (let side = -1; side <= 1; side += 2) {
            const wGroup = new THREE.Group()
            wGroup.position.set(side * 0.12, 0.76, -torsoD / 2 - 0.03)
            // Golden shoulder wing-mount crest
            const mount = new THREE.Mesh(new THREE.SphereGeometry(0.048, 7, 7), goldMat)
            wGroup.add(mount)
            // 3 tiered feather pinion blades fanning outward
            const tiers = [
              { w: 0.38, h: 0.14, x: side * 0.18, y: 0.16, z: -0.02, rz: side * 0.42 },
              { w: 0.34, h: 0.13, x: side * 0.17, y: 0.04, z: -0.03, rz: side * 0.15 },
              { w: 0.28, h: 0.12, x: side * 0.14, y: -0.08, z: -0.04, rz: side * -0.15 },
            ]
            for (const tr of tiers) {
              const pinion = new THREE.Mesh(new THREE.BoxGeometry(tr.w, tr.h, 0.026), wingMat)
              pinion.position.set(tr.x, tr.y, tr.z)
              pinion.rotation.set(0.15, side * -0.32, tr.rz)
              wGroup.add(pinion)
            }
            figureGroup.add(wGroup)
          }
        } else if (effectiveBack === 'thruster') {
          // Sci-Fi Twin Jump-Pack Thruster Pods with Dorsal Core, Vector Fins & Glowing Cyan Exhaust Nozzles
          const spineCore = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.30, 0.10), steelMat)
          spineCore.position.set(0, 0.68, -torsoD / 2 - 0.05)
          const podGeo = new THREE.CylinderGeometry(0.055, 0.068, 0.34, 8)
          const podL = new THREE.Mesh(podGeo, darkSteelMat)
          podL.position.set(-0.11, 0.68, -torsoD / 2 - 0.07)
          podL.rotation.z = 0.12
          const podR = new THREE.Mesh(podGeo, darkSteelMat)
          podR.position.set(0.11, 0.68, -torsoD / 2 - 0.07)
          podR.rotation.z = -0.12
          const finGeo = new THREE.BoxGeometry(0.08, 0.18, 0.02)
          const finL = new THREE.Mesh(finGeo, steelMat)
          finL.position.set(-0.17, 0.72, -torsoD / 2 - 0.07)
          finL.rotation.z = 0.25
          const finR = new THREE.Mesh(finGeo, steelMat)
          finR.position.set(0.17, 0.72, -torsoD / 2 - 0.07)
          finR.rotation.z = -0.25
          const jetGlowMat = new THREE.MeshBasicMaterial({ color: 0x00d4ff })
          const jetL = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.11, 8), jetGlowMat)
          jetL.rotation.x = Math.PI
          jetL.position.set(-0.12, 0.48, -torsoD / 2 - 0.07)
          const jetR = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.11, 8), jetGlowMat)
          jetR.rotation.x = Math.PI
          jetR.position.set(0.12, 0.48, -torsoD / 2 - 0.07)
          figureGroup.add(spineCore, podL, podR, finL, finR, jetL, jetR)
        }

        // 5. Head, Facial Features, Hair, Headgear & Racial Features
        const headRatio = raceScale.headRatio || 1.0
        const headGeo = new THREE.SphereGeometry(0.16 * headRatio, 14, 14)
        const head = new THREE.Mesh(headGeo, skinMat)
        head.position.set(0, 1.02, 0)
        head.castShadow = true
        figureGroup.add(head)

        const isFullFaceHelm = headgear === 'helm' || headgear === 'scifi_visor'

        // Expressive Eyes, Pupils, Eyebrows, Lips & Nose (visible when not wearing full-face greathelm)
        if (!isFullFaceHelm) {
          const scleraMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc })
          const pupilColor = e.archetype === 'arcanist' ? 0x38bdf8 : e.race === 'tiefling' ? 0xef4444 : 0x1e293b
          const pupilMat = new THREE.MeshBasicMaterial({ color: pupilColor })
          const eyeZ = 0.145 * headRatio
          const eyeX = 0.052 * headRatio
          const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.022 * headRatio, 6, 6), scleraMat)
          eyeL.position.set(-eyeX, 1.03, eyeZ)
          const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.022 * headRatio, 6, 6), scleraMat)
          eyeR.position.set(eyeX, 1.03, eyeZ)
          const irisL = new THREE.Mesh(new THREE.SphereGeometry(0.013 * headRatio, 5, 5), pupilMat)
          irisL.position.set(-eyeX, 1.03, eyeZ + 0.012)
          const irisR = new THREE.Mesh(new THREE.SphereGeometry(0.013 * headRatio, 5, 5), pupilMat)
          irisR.position.set(eyeX, 1.03, eyeZ + 0.012)
          // Expressive Brow Ridges
          const browGeo = new THREE.BoxGeometry(0.044 * headRatio, 0.012 * headRatio, 0.018 * headRatio)
          const browL = new THREE.Mesh(browGeo, hairMat)
          browL.position.set(-eyeX, 1.06, eyeZ + 0.004)
          browL.rotation.z = -0.12
          const browR = new THREE.Mesh(browGeo, hairMat)
          browR.position.set(eyeX, 1.06, eyeZ + 0.004)
          browR.rotation.z = 0.12
          const noseBridge = new THREE.Mesh(new THREE.ConeGeometry(0.022 * headRatio, 0.055 * headRatio, 4), skinMat)
          noseBridge.rotation.x = Math.PI / 2
          noseBridge.position.set(0, 1.00, 0.16 * headRatio)
          figureGroup.add(eyeL, eyeR, irisL, irisR, browL, browR, noseBridge)

          // Sculpted Humanoid Ears for races without long fey/gnome ears
          if (e.race !== 'elf' && e.race !== 'gnome' && e.race !== 'dragonborn' && headgear !== 'hood') {
            const earGeo = new THREE.SphereGeometry(0.028 * headRatio, 6, 6)
            const earL = new THREE.Mesh(earGeo, skinMat)
            earL.scale.set(0.55, 1.15, 0.75)
            earL.position.set(-0.16 * headRatio, 1.02, -0.01)
            const earR = new THREE.Mesh(earGeo, skinMat)
            earR.scale.set(0.55, 1.15, 0.75)
            earR.position.set(0.16 * headRatio, 1.02, -0.01)
            figureGroup.add(earL, earR)
          }
        }

        // DISTINCT 3D RACIAL FEATURES
        if (e.race === 'gnome') {
          // Pointed Gnome Ears
          const gEarGeo = new THREE.ConeGeometry(0.045, 0.14, 5)
          const gEarL = new THREE.Mesh(gEarGeo, skinMat)
          gEarL.rotation.z = Math.PI / 3
          gEarL.rotation.y = -0.2
          gEarL.position.set(-0.17 * headRatio, 1.02, -0.02)
          const gEarR = new THREE.Mesh(gEarGeo, skinMat)
          gEarR.rotation.z = -Math.PI / 3
          gEarR.rotation.y = 0.2
          gEarR.position.set(0.17 * headRatio, 1.02, -0.02)
          figureGroup.add(gEarL, gEarR)

          // Brass Tinker Goggles on Forehead
          if (!isFullFaceHelm && headgear !== 'brass_goggles') {
            const goggleMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.8, roughness: 0.3 })
            const lensMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
            const gRimL = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 12), goggleMat)
            gRimL.position.set(-0.06, 1.12, 0.12 * headRatio)
            const gLensL = new THREE.Mesh(new THREE.CircleGeometry(0.038, 12), lensMat)
            gLensL.position.set(-0.06, 1.12, 0.122 * headRatio)
            const gRimR = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 12), goggleMat)
            gRimR.position.set(0.06, 1.12, 0.12 * headRatio)
            const gLensR = new THREE.Mesh(new THREE.CircleGeometry(0.038, 12), lensMat)
            gLensR.position.set(0.06, 1.12, 0.122 * headRatio)
            const gStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.165 * headRatio, 0.165 * headRatio, 0.02, 12, 1, true), darkSteelMat)
            gStrap.position.set(0, 1.12, 0)
            figureGroup.add(gRimL, gLensL, gRimR, gLensR, gStrap)
          }
        } else if (e.race === 'elf') {
          // Swept Long Fey Ears
          const elfEarGeo = new THREE.ConeGeometry(0.04, 0.22, 5)
          const elfEarL = new THREE.Mesh(elfEarGeo, skinMat)
          elfEarL.rotation.z = Math.PI / 3.5
          elfEarL.rotation.x = -0.3
          elfEarL.position.set(-0.17 * headRatio, 1.06, -0.04)
          const elfEarR = new THREE.Mesh(elfEarGeo, skinMat)
          elfEarR.rotation.z = -Math.PI / 3.5
          elfEarR.rotation.x = -0.3
          elfEarR.position.set(0.17 * headRatio, 1.06, -0.04)
          figureGroup.add(elfEarL, elfEarR)
        } else if (e.race === 'dwarf') {
          // Full Clan-Braided Beard & Gold Ring
          const beardMat = hairMat
          const beardMain = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.38, 8), beardMat)
          beardMain.rotation.x = 0.2
          beardMain.position.set(0, 0.82, 0.13)
          const beardRing = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.015, 6, 12), goldMat)
          beardRing.rotation.x = Math.PI / 2
          beardRing.position.set(0, 0.70, 0.16)
          figureGroup.add(beardMain, beardRing)
        } else if (e.race === 'dragonborn') {
          // Draconic Snout & Swept Horn Crest
          const snoutGeo = new THREE.BoxGeometry(0.14, 0.12, 0.18)
          const snout = new THREE.Mesh(snoutGeo, skinMat)
          snout.position.set(0, 0.98, 0.16)
          const crestGeo = new THREE.ConeGeometry(0.045, 0.26, 6)
          const crestL = new THREE.Mesh(crestGeo, darkSteelMat)
          crestL.rotation.x = -Math.PI / 2.8
          crestL.rotation.z = -0.15
          crestL.position.set(-0.08, 1.15, -0.08)
          const crestR = new THREE.Mesh(crestGeo, darkSteelMat)
          crestR.rotation.x = -Math.PI / 2.8
          crestR.rotation.z = 0.15
          crestR.position.set(0.08, 1.15, -0.08)
          figureGroup.add(snout, crestL, crestR)
        } else if (e.race === 'orc') {
          // Prominent Lower Jaw Tusks
          const tuskMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
          const tuskGeo = new THREE.ConeGeometry(0.02, 0.08, 4)
          const tuskL = new THREE.Mesh(tuskGeo, tuskMat)
          tuskL.position.set(-0.06, 0.96, 0.15)
          const tuskR = new THREE.Mesh(tuskGeo, tuskMat)
          tuskR.position.set(0.06, 0.96, 0.15)
          figureGroup.add(tuskL, tuskR)
        } else if (e.race === 'tiefling' && headgear !== 'horns') {
          // Swept Infernal Horns
          const hornGeo = new THREE.ConeGeometry(0.045, 0.30, 6)
          const hornL = new THREE.Mesh(hornGeo, darkSteelMat)
          hornL.rotation.z = Math.PI / 3.2
          hornL.rotation.x = -0.4
          hornL.position.set(-0.14, 1.18, -0.05)
          const hornR = new THREE.Mesh(hornGeo, darkSteelMat)
          hornR.rotation.z = -Math.PI / 3.2
          hornR.rotation.x = -0.4
          hornR.position.set(0.14, 1.18, -0.05)
          figureGroup.add(hornL, hornR)
        }

        // Hair & Distinct 3D Hairstyles (if visible)
        if (
          headgear === 'none' ||
          headgear === 'antler_crown' ||
          headgear === 'horns' ||
          headgear === 'circlet' ||
          headgear === 'halo' ||
          headgear === 'brass_goggles'
        ) {
          const hStyle = (app.hairStyle || 'short').toLowerCase()
          if (hStyle !== 'bald' && hStyle !== 'none') {
            const hairGeo = new THREE.SphereGeometry(0.172 * headRatio, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)
            const hair = new THREE.Mesh(hairGeo, hairMat)
            hair.position.set(0, 1.04, -0.01)
            figureGroup.add(hair)

            if (hStyle === 'topknot' || hStyle === 'bun') {
              const bun = new THREE.Mesh(new THREE.SphereGeometry(0.065 * headRatio, 8, 8), hairMat)
              bun.position.set(0, 1.22 * headRatio, -0.05)
              const hairBand = new THREE.Mesh(new THREE.TorusGeometry(0.045 * headRatio, 0.01, 5, 10), goldMat)
              hairBand.rotation.x = Math.PI / 2.2
              hairBand.position.set(0, 1.18 * headRatio, -0.04)
              figureGroup.add(bun, hairBand)
            } else if (hStyle === 'ponytail') {
              const tailTie = new THREE.Mesh(new THREE.TorusGeometry(0.036 * headRatio, 0.01, 5, 10), goldMat)
              tailTie.position.set(0, 1.05, -0.17 * headRatio)
              const ponytail = new THREE.Mesh(new THREE.ConeGeometry(0.065 * headRatio, 0.28 * headRatio, 8), hairMat)
              ponytail.position.set(0, 0.94, -0.24 * headRatio)
              ponytail.rotation.x = 0.55
              figureGroup.add(tailTie, ponytail)
            } else if (hStyle === 'mohawk' || hStyle === 'crest') {
              const mohawk = new THREE.Mesh(new THREE.BoxGeometry(0.048 * headRatio, 0.14 * headRatio, 0.28 * headRatio), hairMat)
              mohawk.position.set(0, 1.20 * headRatio, -0.02)
              mohawk.rotation.x = -0.15
              figureGroup.add(mohawk)
            } else if (hStyle === 'braids' || hStyle === 'long') {
              for (let side = -1; side <= 1; side += 2) {
                const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.035 * headRatio, 0.022 * headRatio, 0.28 * headRatio, 6), hairMat)
                lock.position.set(side * 0.13 * headRatio, 0.90, -0.06)
                lock.rotation.z = side * -0.15
                figureGroup.add(lock)
              }
            }
          }
        }

        // Distinct Class & Theme Headgear Subvariations
        if (headgear === 'helm') {
          // Medieval Crusader Greathelm (forged steel cylinder helm, brass face-cross, dark eye slits, horsehair plume)
          const helmGeo = new THREE.CylinderGeometry(0.175 * headRatio, 0.185 * headRatio, 0.33 * headRatio, 12)
          const helm = new THREE.Mesh(helmGeo, steelMat)
          helm.position.set(0, 1.05, 0)
          helm.castShadow = true

          // Brass / Gold Crusader Face Cross
          const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.036 * headRatio, 0.31 * headRatio, 0.03), goldMat)
          crossV.position.set(0, 1.05, 0.178 * headRatio)
          const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.24 * headRatio, 0.042 * headRatio, 0.03), goldMat)
          crossH.position.set(0, 1.06, 0.176 * headRatio)

          // Dark Shadowed Eye Slits (left & right of nasal bar — no sci-fi neon!)
          const slitMat = new THREE.MeshBasicMaterial({ color: 0x090d16 })
          const slitL = new THREE.Mesh(new THREE.BoxGeometry(0.08 * headRatio, 0.022, 0.035), slitMat)
          slitL.position.set(-0.065 * headRatio, 1.06, 0.18 * headRatio)
          const slitR = new THREE.Mesh(new THREE.BoxGeometry(0.08 * headRatio, 0.022, 0.035), slitMat)
          slitR.position.set(0.065 * headRatio, 1.06, 0.18 * headRatio)

          // Sweeping Horsehair Plume Crest on Top
          const plumeHolder = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.18 * headRatio), goldMat)
          plumeHolder.position.set(0, 1.23 * headRatio, -0.01)
          const plume = new THREE.Mesh(new THREE.ConeGeometry(0.075 * headRatio, 0.24 * headRatio, 8), accentMat)
          plume.position.set(0, 1.30 * headRatio, -0.06)
          plume.rotation.x = -0.55

          figureGroup.add(helm, crossV, crossH, slitL, slitR, plumeHolder, plume)
        } else if (headgear === 'scifi_visor') {
          // Cyber-Void Tactical Visor Helm (sleek dark titanium dome, glowing neon cyan HUD visor, comms antenna)
          const helmGeo = new THREE.BoxGeometry(0.30 * headRatio, 0.31 * headRatio, 0.30 * headRatio)
          const helm = new THREE.Mesh(helmGeo, darkSteelMat)
          helm.position.set(0, 1.05, 0)
          helm.castShadow = true

          // Glowing Neon Cyan Visor Slit
          const visor = new THREE.Mesh(
            new THREE.BoxGeometry(0.23 * headRatio, 0.055 * headRatio, 0.04),
            new THREE.MeshBasicMaterial({ color: 0x00d4ff })
          )
          visor.position.set(0, 1.05, 0.155 * headRatio)

          // Side Comms Antenna + Glowing Beacon Tip
          const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.22 * headRatio, 6), steelMat)
          antenna.position.set(0.16 * headRatio, 1.18 * headRatio, -0.02)
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), new THREE.MeshBasicMaterial({ color: 0x00d4ff }))
          tip.position.set(0.16 * headRatio, 1.29 * headRatio, -0.02)

          figureGroup.add(helm, visor, antenna, tip)
        } else if (headgear === 'winged_helm') {
          // Valkyrie / Paladin Open-Faced Winged Helm with Golden Feather Wings & Nasal Bar
          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(0.175 * headRatio, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
            steelMat
          )
          dome.position.set(0, 1.04, 0)
          const browBand = new THREE.Mesh(new THREE.CylinderGeometry(0.178 * headRatio, 0.178 * headRatio, 0.04, 12), goldMat)
          browBand.position.set(0, 1.08, 0)
          const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.10, 0.03), goldMat)
          nasal.position.set(0, 1.03, 0.175 * headRatio)

          // Swept Golden Temple Wings
          const wingGeo = new THREE.BoxGeometry(0.03, 0.22 * headRatio, 0.14 * headRatio)
          const wingL = new THREE.Mesh(wingGeo, goldMat)
          wingL.position.set(-0.19 * headRatio, 1.16, -0.02)
          wingL.rotation.set(-0.35, 0, 0.35)
          const wingR = new THREE.Mesh(wingGeo, goldMat)
          wingR.position.set(0.19 * headRatio, 1.16, -0.02)
          wingR.rotation.set(-0.35, 0, -0.35)

          figureGroup.add(dome, browBand, nasal, wingL, wingR)
        } else if (headgear === 'horned_helm') {
          // Barbarian / Viking Horned Spangenhelm with Curved Ivory Horns
          const dome = new THREE.Mesh(new THREE.ConeGeometry(0.185 * headRatio, 0.22 * headRatio, 10), darkSteelMat)
          dome.position.set(0, 1.14, 0)
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.185 * headRatio, 0.185 * headRatio, 0.04, 10), steelMat)
          rim.position.set(0, 1.06, 0)
          const ivoryMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.4 })
          const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.042 * headRatio, 0.28 * headRatio, 6), ivoryMat)
          hornL.position.set(-0.20 * headRatio, 1.18, 0)
          hornL.rotation.z = Math.PI / 3.2
          const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.042 * headRatio, 0.28 * headRatio, 6), ivoryMat)
          hornR.position.set(0.20 * headRatio, 1.18, 0)
          hornR.rotation.z = -Math.PI / 3.2
          figureGroup.add(dome, rim, hornL, hornR)
        } else if (headgear === 'brass_goggles') {
          // Artificer Brass Goggles with Leather Strap & Glowing Cyan Lenses
          const goggleMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.85, roughness: 0.25 })
          const lensMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 })
          const gRimL = new THREE.Mesh(new THREE.TorusGeometry(0.044 * headRatio, 0.013, 6, 12), goggleMat)
          gRimL.position.set(-0.062 * headRatio, 1.09, 0.135 * headRatio)
          const gLensL = new THREE.Mesh(new THREE.CircleGeometry(0.04 * headRatio, 12), lensMat)
          gLensL.position.set(-0.062 * headRatio, 1.09, 0.138 * headRatio)
          const gRimR = new THREE.Mesh(new THREE.TorusGeometry(0.044 * headRatio, 0.013, 6, 12), goggleMat)
          gRimR.position.set(0.062 * headRatio, 1.09, 0.135 * headRatio)
          const gLensR = new THREE.Mesh(new THREE.CircleGeometry(0.04 * headRatio, 12), lensMat)
          gLensR.position.set(0.062 * headRatio, 1.09, 0.138 * headRatio)
          const gStrap = new THREE.Mesh(
            new THREE.CylinderGeometry(0.168 * headRatio, 0.168 * headRatio, 0.025, 12),
            new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.8 })
          )
          gStrap.position.set(0, 1.09, 0)
          figureGroup.add(gRimL, gLensL, gRimR, gLensR, gStrap)
        } else if (headgear === 'circlet') {
          // Royal Circlet / Diadem with Central Cut Gemstone
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.162 * headRatio, 0.016, 6, 16), goldMat)
          band.rotation.x = Math.PI / 2
          band.position.set(0, 1.11, 0)
          const gem = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.036 * headRatio),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          )
          gem.position.set(0, 1.12, 0.165 * headRatio)
          figureGroup.add(band, gem)
        } else if (headgear === 'hood') {
          // Assassin Shadow Cowl
          const hoodGeo = new THREE.ConeGeometry(0.24 * headRatio, 0.38 * headRatio, 8)
          const hood = new THREE.Mesh(hoodGeo, clothMat)
          hood.rotation.x = -0.3
          hood.position.set(0, 1.08, -0.06)
          figureGroup.add(hood)
        } else if (headgear === 'wizard_hat') {
          // Pointed Archmage Hat
          const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.34 * headRatio, 0.34 * headRatio, 0.03, 16), clothMat)
          brim.position.set(0, 1.12, 0)
          const cone = new THREE.Mesh(new THREE.ConeGeometry(0.20 * headRatio, 0.44 * headRatio, 12), clothMat)
          cone.position.set(0, 1.34, -0.04)
          cone.rotation.x = -0.15
          const band = new THREE.Mesh(new THREE.CylinderGeometry(0.21 * headRatio, 0.21 * headRatio, 0.05, 12), goldMat)
          band.position.set(0, 1.15, 0)
          figureGroup.add(brim, cone, band)
        } else if (headgear === 'antler_crown') {
          // Druidic Antler Crown
          const antlerL = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.32, 5), woodMat)
          antlerL.rotation.z = Math.PI / 4
          antlerL.position.set(-0.16, 1.24, 0)
          const antlerR = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.32, 5), woodMat)
          antlerR.rotation.z = -Math.PI / 4
          antlerR.position.set(0.16, 1.24, 0)
          figureGroup.add(antlerL, antlerR)
        } else if (headgear === 'horns') {
          // War Horns
          const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 6), darkSteelMat)
          hornL.rotation.z = Math.PI / 3.5
          hornL.rotation.x = -0.3
          hornL.position.set(-0.16, 1.18, -0.04)
          const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 6), darkSteelMat)
          hornR.rotation.z = -Math.PI / 3.5
          hornR.rotation.x = -0.3
          hornR.position.set(0.16, 1.18, -0.04)
          figureGroup.add(hornL, hornR)
        } else if (headgear === 'feather_beret') {
          // Aristocratic / Bardic Feathered Beret
          const beretMat = new THREE.MeshStandardMaterial({ color: 0x7e22ce, roughness: 0.6 })
          const featherMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
          const beret = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * headRatio, 0.22 * headRatio, 0.08, 12), beretMat)
          beret.position.set(0.04, 1.15, 0)
          beret.rotation.z = -0.2
          const feather = new THREE.Mesh(new THREE.PlaneGeometry(0.24 * headRatio, 0.10 * headRatio), featherMat)
          feather.position.set(0.14, 1.25, 0.02)
          feather.rotation.z = 0.5
          figureGroup.add(beret, feather)
        } else if (headgear === 'tricorn') {
          // Nautical Captain Tricorn Hat
          const hatMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 })
          const brimTricorn = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * headRatio, 0.32 * headRatio, 0.04, 3), hatMat)
          brimTricorn.position.set(0, 1.14, 0)
          const crownTricorn = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * headRatio, 0.18 * headRatio, 0.10, 8), hatMat)
          crownTricorn.position.set(0, 1.20, 0)
          figureGroup.add(brimTricorn, crownTricorn)
        } else if (headgear === 'halo') {
          // Glowing Sacred Divine Halo
          const haloMat = new THREE.MeshBasicMaterial({ color: 0xfef08a })
          const halo = new THREE.Mesh(new THREE.TorusGeometry(0.18 * headRatio, 0.02, 6, 16), haloMat)
          halo.position.set(0, 1.24 * headRatio, -0.04)
          halo.rotation.x = Math.PI / 4
          figureGroup.add(halo)
        }

        // 6. Articulated Arms, Vambraces/Bracers, Hands & Class Weapons
        const armGeo = new THREE.CylinderGeometry(0.045, 0.04, 0.32, 8)
        const handGeo = new THREE.SphereGeometry(0.044, 7, 7)
        const bracerGeo = new THREE.CylinderGeometry(0.048, 0.044, 0.13, 8)

        // Right Arm (Main Hand)
        const armR = new THREE.Mesh(armGeo, clothMat)
        armR.position.set(torsoW / 2 + 0.06, 0.66, 0.04)
        armR.rotation.x = -0.35
        const bracerR = new THREE.Mesh(bracerGeo, isBulky ? steelMat : darkSteelMat)
        bracerR.position.set(torsoW / 2 + 0.06, 0.56, 0.08)
        bracerR.rotation.x = -0.35
        const handR = new THREE.Mesh(handGeo, isBulky ? steelMat : skinMat)
        handR.position.set(torsoW / 2 + 0.06, 0.49, 0.11)
        figureGroup.add(armR, bracerR, handR)

        // Left Arm (Off Hand)
        const armL = new THREE.Mesh(armGeo, clothMat)
        armL.position.set(-torsoW / 2 - 0.06, 0.66, 0.04)
        armL.rotation.x = -0.25
        const bracerL = new THREE.Mesh(bracerGeo, isBulky ? steelMat : darkSteelMat)
        bracerL.position.set(-torsoW / 2 - 0.06, 0.56, 0.07)
        bracerL.rotation.x = -0.25
        const handL = new THREE.Mesh(handGeo, isBulky ? steelMat : skinMat)
        handL.position.set(-torsoW / 2 - 0.06, 0.49, 0.10)
        figureGroup.add(armL, bracerL, handL)

        // WEAPON LOADOUTS
        if (weaponStyle === 'sword_shield') {
          // Steel Broadsword with Pommel, Grip, Quillon Crossguard, Fuller Groove & Tapered Tip in Right Hand
          const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.14, 8), woodMat)
          hilt.position.set(torsoW / 2 + 0.10, 0.43, 0.11)
          hilt.rotation.x = -0.4
          const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), goldMat)
          pommel.position.set(torsoW / 2 + 0.10, 0.37, 0.08)
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.56, 0.095), steelMat)
          blade.position.set(torsoW / 2 + 0.10, 0.72, 0.22)
          blade.rotation.x = -0.4
          const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.42, 0.028), goldMat)
          fuller.position.set(torsoW / 2 + 0.10, 0.68, 0.20)
          fuller.rotation.x = -0.4
          const crossguard = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.042, 0.065), goldMat)
          crossguard.position.set(torsoW / 2 + 0.10, 0.48, 0.14)
          crossguard.rotation.x = -0.4
          // Hip Scabbard hung on Left Belt
          const scabbard = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.46, 0.08), new THREE.MeshStandardMaterial({ color: 0x3f2512, roughness: 0.7 }))
          scabbard.position.set(-torsoW / 2 - 0.04, 0.32, -0.04)
          scabbard.rotation.x = 0.65
          figureGroup.add(hilt, pommel, blade, fuller, crossguard, scabbard)

          // Heavy Heater Shield with Central Boss, Heraldic Cross & Gold Trim positioned outside Left Arm/Hand
          const shieldX = -torsoW / 2 - 0.145
          const shield = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.33), steelMat)
          shield.position.set(shieldX, 0.58, 0.13)
          shield.rotation.y = 0.25
          const shieldTrimV = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.46, 0.042), goldMat)
          shieldTrimV.position.set(shieldX, 0.58, 0.13)
          shieldTrimV.rotation.y = 0.25
          const shieldTrimH = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.042, 0.34), goldMat)
          shieldTrimH.position.set(shieldX, 0.60, 0.13)
          shieldTrimH.rotation.y = 0.25
          const shieldBoss = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 8), goldMat)
          shieldBoss.position.set(shieldX - 0.032, 0.60, 0.14)
          figureGroup.add(shield, shieldTrimV, shieldTrimH, shieldBoss)
        } else if (weaponStyle === 'dual_daggers') {
          // Dual Curved Assassin Daggers with Hilts, Ring Pommels, Crossguards & Venom Fullers
          const daggerMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.15 })
          const venomMat = new THREE.MeshBasicMaterial({ color: 0x10b981 })
          for (let side = -1; side <= 1; side += 2) {
            const xPos = side * (torsoW / 2 + 0.09)
            const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.016, 0.11, 6), woodMat)
            grip.position.set(xPos, 0.44, 0.11)
            grip.rotation.x = -0.65
            const pommelRing = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 5, 10), goldMat)
            pommelRing.position.set(xPos, 0.39, 0.07)
            const guard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.026, 0.042), goldMat)
            guard.position.set(xPos, 0.48, 0.14)
            guard.rotation.x = -0.65
            const blade = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.35, 0.068), daggerMat)
            blade.position.set(xPos, 0.60, 0.23)
            blade.rotation.x = -0.65
            const venomEdge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.28, 0.018), venomMat)
            venomEdge.position.set(xPos, 0.60, 0.25)
            venomEdge.rotation.x = -0.65
            figureGroup.add(grip, pommelRing, guard, blade, venomEdge)
          }
        } else if (weaponStyle === 'staff') {
          // Tall Carved Magic Staff with Spiraling Gold Wrap, Dual Cradle Rings & Levitating Arcane Crystal
          const staffX = torsoW / 2 + 0.11
          const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 1.26, 8), woodMat)
          staff.position.set(staffX, 0.68, 0.16)
          staff.rotation.x = -0.15
          const buttCap = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.10, 6), goldMat)
          buttCap.rotation.x = Math.PI - 0.15
          buttCap.position.set(staffX, 0.08, 0.25)
          const cradle = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.02, 7, 16, Math.PI * 1.45), goldMat)
          cradle.position.set(staffX, 1.32, 0.07)
          cradle.rotation.z = -Math.PI * 0.22
          const innerRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.072, 0.008, 6, 14),
            new THREE.MeshBasicMaterial({ color: 0xfef08a })
          )
          innerRing.position.set(staffX, 1.34, 0.07)
          innerRing.rotation.x = Math.PI / 3

          const orb = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.09),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          )
          orb.position.set(staffX, 1.34, 0.07)

          const staffLight = new THREE.PointLight(0x38bdf8, 1.8, 4)
          staffLight.position.copy(orb.position)
          figureGroup.add(staff, buttCap, cradle, innerRing, orb, staffLight)
        } else if (weaponStyle === 'bow') {
          // Contoured Recurve Bow with Grip Riser, Bowstring, Nocked Broadhead Arrow & Fletched Quiver on Back
          const bowX = -torsoW / 2 - 0.10
          const bow = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 7, 18, Math.PI * 0.92), woodMat)
          bow.rotation.set(0, Math.PI / 2, Math.PI / 2)
          bow.position.set(bowX, 0.62, 0.12)
          const bowRiser = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 8), goldMat)
          bowRiser.position.set(bowX, 0.62, 0.44)
          const bowString = new THREE.Mesh(
            new THREE.CylinderGeometry(0.004, 0.004, 0.60, 4),
            new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })
          )
          bowString.position.set(bowX, 0.62, 0.08)

          // Ready Nocked Arrow resting across the bow
          const nockedShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.46, 6), woodMat)
          nockedShaft.rotation.x = Math.PI / 2
          nockedShaft.position.set(bowX, 0.63, 0.30)
          const nockedTip = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 4), steelMat)
          nockedTip.rotation.x = Math.PI / 2
          nockedTip.position.set(bowX, 0.63, 0.55)
          const nockedFletch = new THREE.Mesh(
            new THREE.BoxGeometry(0.035, 0.035, 0.06),
            new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 })
          )
          nockedFletch.position.set(bowX, 0.63, 0.10)
          figureGroup.add(bow, bowRiser, bowString, nockedShaft, nockedTip, nockedFletch)

          // Leather Quiver on Back with 3 Fletched Arrows
          const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.06, 0.44, 8), woodMat)
          quiver.rotation.z = -0.38
          quiver.position.set(0.06, 0.70, -torsoD / 2 - 0.08)
          const quiverRim = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.04, 8), goldMat)
          quiverRim.rotation.z = -0.38
          quiverRim.position.set(0.13, 0.88, -torsoD / 2 - 0.08)
          figureGroup.add(quiver, quiverRim)
          for (let a = -1; a <= 1; a++) {
            const arrowShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 4), goldMat)
            arrowShaft.position.set(0.12 + a * 0.022, 0.95, -torsoD / 2 - 0.08 + a * 0.012)
            arrowShaft.rotation.z = -0.38 + a * 0.08
            figureGroup.add(arrowShaft)
          }
        } else if (weaponStyle === 'greatsword') {
          // Massive Two-Handed Zweihander Claymore with Pommel, Grip, Winged Crossguard, Fuller & Ricasso Parrying Hooks
          const gGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.24, 8), woodMat)
          gGrip.position.set(0.12, 0.36, 0.08)
          gGrip.rotation.x = -0.5
          gGrip.rotation.z = -0.2
          const gPommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.038), goldMat)
          gPommel.position.set(0.14, 0.25, 0.02)
          const gBlade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.94, 0.16), steelMat)
          gBlade.position.set(0.12, 0.85, 0.22)
          gBlade.rotation.x = -0.5
          gBlade.rotation.z = -0.2
          const gFuller = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.68, 0.04), darkSteelMat)
          gFuller.position.set(0.12, 0.80, 0.20)
          gFuller.rotation.x = -0.5
          gFuller.rotation.z = -0.2
          const gGuard = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.085), goldMat)
          gGuard.position.set(0.12, 0.45, 0.14)
          gGuard.rotation.x = -0.5
          gGuard.rotation.z = -0.2
          // Zweihander Parrying Lugs above the ricasso
          const gLug = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.032, 0.07), goldMat)
          gLug.position.set(0.12, 0.60, 0.18)
          gLug.rotation.x = -0.5
          gLug.rotation.z = -0.2
          figureGroup.add(gGrip, gPommel, gBlade, gFuller, gGuard, gLug)
        } else if (weaponStyle === ('scales_ledger' as any)) {
          // Merchant: Brass Trade Balance Scale (Right Hand) + Ledger Book (Left Hand)
          const scalePole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.38, 6), goldMat)
          scalePole.position.set(torsoW / 2 + 0.12, 0.62, 0.18)
          const scaleBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), goldMat)
          scaleBeam.position.set(torsoW / 2 + 0.12, 0.78, 0.18)
          scaleBeam.rotation.z = Math.PI / 2
          const panL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.01, 0.02, 8), goldMat)
          panL.position.set(torsoW / 2 + 0.02, 0.68, 0.18)
          const panR = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.01, 0.02, 8), goldMat)
          panR.position.set(torsoW / 2 + 0.22, 0.68, 0.18)
          figureGroup.add(scalePole, scaleBeam, panL, panR)

          // Ledger Book in Left Hand
          const ledgerMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.6 })
          const ledger = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.04), ledgerMat)
          ledger.position.set(-torsoW / 2 - 0.10, 0.58, 0.16)
          ledger.rotation.x = -0.5
          const tongs = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.38, 6), darkSteelMat)
          tongs.position.set(-torsoW / 2 - 0.10, 0.56, 0.18)
          tongs.rotation.x = -0.4
          const hotIngot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.12), new THREE.MeshBasicMaterial({ color: 0xff5500 }))
          hotIngot.position.set(-torsoW / 2 - 0.10, 0.68, 0.24)
          figureGroup.add(tongs, hotIngot)
        } else if (weaponStyle === ('chalice_staff' as any)) {
          // Priest: Sacred Prayer Staff (Right Hand) + Golden Chalice (Left Hand)
          const pastoralStaff = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 1.15, 6), woodMat)
          pastoralStaff.position.set(torsoW / 2 + 0.12, 0.62, 0.15)
          const staffCrest = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 6, 12), goldMat)
          staffCrest.position.set(torsoW / 2 + 0.12, 1.20, 0.15)
          figureGroup.add(pastoralStaff, staffCrest)

          // Holy Golden Chalice in Left Hand
          const chaliceBase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.10, 8), goldMat)
          chaliceBase.position.set(-torsoW / 2 - 0.10, 0.62, 0.18)
          const holyLight = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfef08a }))
          holyLight.position.set(-torsoW / 2 - 0.10, 0.68, 0.18)
          figureGroup.add(chaliceBase, holyLight)
        } else if (weaponStyle === ('grimoire_wand' as any)) {
          // Mage / Scholar: Open Levitating Grimoire (Left Hand) + Crystal Wand (Right Hand)
          const grimoireMat = new THREE.MeshStandardMaterial({ color: 0x4c1d95, roughness: 0.5 })
          const pageMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          const grimoireCover = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.14), grimoireMat)
          grimoireCover.position.set(-torsoW / 2 - 0.12, 0.65, 0.18)
          grimoireCover.rotation.set(-0.3, 0.2, 0.1)
          const grimoirePages = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.12), pageMat)
          grimoirePages.position.set(-torsoW / 2 - 0.12, 0.67, 0.18)
          grimoirePages.rotation.copy(grimoireCover.rotation)
          figureGroup.add(grimoireCover, grimoirePages)

          // Wand in Right Hand
          const wand = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 0.38, 6), goldMat)
          wand.position.set(torsoW / 2 + 0.10, 0.60, 0.20)
          wand.rotation.x = -0.5
          const crystalTip = new THREE.Mesh(new THREE.DodecahedronGeometry(0.03), new THREE.MeshBasicMaterial({ color: 0xa855f7 }))
          crystalTip.position.set(torsoW / 2 + 0.10, 0.76, 0.28)
          figureGroup.add(wand, crystalTip)
        } else if (weaponStyle === ('lute' as any)) {
          // Bard: Detailed Wooden Acoustic Lute
          const luteBody = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), woodMat)
          luteBody.scale.set(0.9, 1.25, 0.55)
          luteBody.position.set(-0.02, 0.58, -torsoD / 2 - 0.10)
          luteBody.rotation.set(0.3, 0.2, 0.6)
          const luteNeck = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.03), darkSteelMat)
          luteNeck.position.set(-0.10, 0.78, -torsoD / 2 - 0.10)
          luteNeck.rotation.z = -0.6
          figureGroup.add(luteBody, luteNeck)
        } else if (weaponStyle === ('spyglass_cutlass' as any)) {
          // Sailor / Pirate: Polished Cutlass (Right Hand) + Brass Spyglass (Left Hand)
          const cutlassBlade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.08), steelMat)
          cutlassBlade.position.set(torsoW / 2 + 0.12, 0.66, 0.20)
          cutlassBlade.rotation.x = -0.4
          const basketGuard = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6, 0, Math.PI), goldMat)
          basketGuard.position.set(torsoW / 2 + 0.12, 0.44, 0.14)
          figureGroup.add(cutlassBlade, basketGuard)

          // Brass Spyglass in Left Hand
          const spyglass = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.28, 8), goldMat)
          spyglass.position.set(-torsoW / 2 - 0.10, 0.62, 0.20)
          spyglass.rotation.x = -0.5
          figureGroup.add(spyglass)
        }
      }

      const isPartyDowned = isParty && e.hp <= 0
      if (isPartyDowned) {
        modelRoot.rotation.x = -Math.PI / 2
        modelRoot.position.y = 0.05
        modelRoot.position.z = -0.3 * raceScale.height
      }

      // 7. Tactical Floating HP Gauge (BG3 overhead health indicator)
      const isBoss = !!e.isBoss
      const hpCanvas = document.createElement('canvas')
      hpCanvas.width = isBoss ? 200 : 160
      hpCanvas.height = isBoss ? 32 : 28
      const ctx = hpCanvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.88)'
        ctx.fillRect(0, 0, hpCanvas.width, hpCanvas.height)
        if (isPartyDowned) {
          ctx.fillStyle = '#f87171'
          ctx.font = 'bold 11px sans-serif'
          ctx.textAlign = 'center'
          const s = e.deathSaves?.successes || 0
          const f = e.deathSaves?.failures || 0
          ctx.fillText(`💀 DOWNED (${s}✓ ${f}✗)`, hpCanvas.width / 2, 19)
          ctx.strokeStyle = '#ef4444'
        } else {
          const pct = Math.max(0, Math.min(1, e.hp / e.maxHp))
          ctx.fillStyle = isBoss ? '#dc2626' : e.faction === 'enemy' ? '#dc2626' : pct > 0.4 ? '#10b981' : '#f59e0b'
          ctx.fillRect(2, 2, Math.floor((hpCanvas.width - 4) * pct), hpCanvas.height - 4)
          if (isBoss) {
            ctx.fillStyle = '#ffffff'
            ctx.font = 'bold 11px sans-serif'
            ctx.textAlign = 'center'
            ctx.fillText(`👑 BOSS (${e.hp}/${e.maxHp})`, hpCanvas.width / 2, 21)
          }
          ctx.strokeStyle = isBoss ? '#fbbf24' : '#d4af37'
        }
        ctx.lineWidth = isBoss ? 3 : 2
        ctx.strokeRect(1, 1, hpCanvas.width - 2, hpCanvas.height - 2)
      }
      const hpSprite = this.createUiOverlaySprite(hpCanvas, 20)
      hpSprite.name = 'hpBar'
      hpSprite.scale.set(isBoss ? 1.05 : 0.8, isBoss ? 0.18 : 0.15, 1)
      hpSprite.position.set(0, this.computeHpBarY(e, raceScale.height, isPartyDowned), 0)
      group.add(hpSprite)

      // 8. Active Selection Halo (compact plinth ring)
      const halo = buildSelectionRingMesh()
      group.userData.haloRef = halo
      group.add(halo)

      // Async upgrade from instant fallback miniature to rigged Blender Draco GLB
      void this.characterAssembler
        .upgradeModelRootAsync(e, modelRoot, this.unitAnimator, {
          sceneTheme: this.currentBlueprint?.theme,
          isStale: () => !group.parent || !this.entitiesMap[e.id],
        })
        .finally(() => {
          modelRoot.userData.skipPostGbufferSubtree = true
          modelRoot.userData.excludeFromPostGbuffer = Boolean(group.userData.isHidden)
          delete modelRoot.userData.stealthMaterials
          delete group.userData.lastStealthKey
          this.markShadowsDirty()
        })

      return group
    } catch (tokenErr) {
      console.warn('[WorldRenderer] Error constructing miniature token for entity', e.id, tokenErr)
      const fallbackGroup = new THREE.Group()
      const elev = this.getElevationAt(e.x, e.z)
      fallbackGroup.position.set(e.x + 0.5, elev, e.z + 0.5)
      fallbackGroup.userData = { entityId: e.id }
      const fallbackRoot = new THREE.Group()
      fallbackRoot.name = 'modelRoot'
      fallbackRoot.userData.skipPostGbufferSubtree = true
      fallbackGroup.userData.modelRootRef = fallbackRoot
      const fallbackPawn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.4, 1.4, 12),
        new THREE.MeshStandardMaterial({ color: isParty ? 0x2e86de : isNpc ? 0x10b981 : 0xdc2626 })
      )
      fallbackPawn.position.y = 0.7
      fallbackPawn.castShadow = true
      fallbackRoot.add(fallbackPawn)
      if (isParty && e.hp <= 0) {
        fallbackRoot.rotation.x = -Math.PI / 2
        fallbackRoot.position.y = 0.05
        fallbackRoot.position.z = -0.3
      }
      fallbackGroup.add(fallbackRoot)
      return fallbackGroup
    }
  }

  public setCallbacks(callbacks: RenderCallbacks) {
    this.callbacks = { ...this.callbacks, ...callbacks }
  }

  // -------------------------------------------------------------
  // Movement Radius & Tactical Path Projection
  // -------------------------------------------------------------
  public showMovementRange(center: GridPoint, maxCells: number, entityId?: string) {
    if (this.rangeRingMesh) {
      this.scene.remove(this.rangeRingMesh)
      this.rangeRingMesh.geometry.dispose()
        ; (this.rangeRingMesh.material as THREE.Material).dispose()
      this.rangeRingMesh = undefined
    }
    this.rangeRingTargetId = entityId
    const radius = Math.max(0.75, maxCells)
    const handle = buildAnimatedRangeRing(radius, 'move')
    this.rangeRingUniforms = handle.uniforms
    this.rangeRingMesh = handle.mesh
    const elev = this.getElevationAt(center.x, center.z)
    this.rangeRingMesh.position.set(center.x + 0.5, elev + 0.03, center.z + 0.5)
    this.scene.add(this.rangeRingMesh)
  }

  public hideMovementRange() {
    this.rangeRingTargetId = undefined
    this.rangeRingUniforms = undefined
    if (this.rangeRingMesh) {
      this.scene.remove(this.rangeRingMesh)
      this.rangeRingMesh.geometry.dispose()
        ; (this.rangeRingMesh.material as THREE.Material).dispose()
      this.rangeRingMesh = undefined
    }
    this.hidePath()
  }

  public showTargetingRange(center: GridPoint, maxCells: number, color: number | string = 0xef4444) {
    this.hideTargetingRange()
    const radius = Math.max(1.45, (maxCells || 1) + 0.45)
    const handle = buildAnimatedRangeRing(radius, 'target')
    handle.uniforms.uColor.value.set(color)
    this.targetingRingUniforms = handle.uniforms
    this.targetingRingMesh = handle.mesh
    const elev = this.getElevationAt(center.x, center.z)
    this.targetingRingMesh.position.set(center.x + 0.5, elev + 0.04, center.z + 0.5)
    this.scene.add(this.targetingRingMesh)
  }

  public hideTargetingRange() {
    this.targetingRingUniforms = undefined
    if (this.targetingRingMesh) {
      this.scene.remove(this.targetingRingMesh)
      this.targetingRingMesh.geometry.dispose()
        ; (this.targetingRingMesh.material as THREE.Material).dispose()
      this.targetingRingMesh = undefined
    }
    this.hideAoEPreview()
    this.hideBallisticArc()
  }

  public showBallisticArc(
    from: GridPoint,
    to: GridPoint,
    status: 'clear' | 'high_ground' | 'blocked' | 'heal' = 'clear'
  ) {
    this.hideBallisticArc()
    this.ballisticArcGroup = buildBallisticPreviewArc(
      from,
      to,
      (x, z) => this.getElevationAt(x, z),
      status
    )
    this.scene.add(this.ballisticArcGroup)
  }

  public hideBallisticArc() {
    if (this.ballisticArcGroup) {
      this.scene.remove(this.ballisticArcGroup)
      disposeObject3D(this.ballisticArcGroup, this.getProtectedResources())
      this.ballisticArcGroup = undefined
    }
  }

  public showEnemySightCones(enemies: Entity[], partyAnchors?: GridPoint[]) {
    this.hideEnemySightCones()
    if (!this.currentBlueprint) return
    this.sightConesGroup = buildEnemySightConesGroup(
      enemies,
      this.currentBlueprint,
      (x, z) => this.getElevationAt(x, z),
      partyAnchors
    )
    this.scene.add(this.sightConesGroup)
  }

  public hideEnemySightCones() {
    if (this.sightConesGroup) {
      this.scene.remove(this.sightConesGroup)
      disposeObject3D(this.sightConesGroup, this.getProtectedResources())
      this.sightConesGroup = undefined
    }
  }

  /** Projects a 3D world point onto viewport CSS coordinates for HUD badges and Alt-key world labels. */
  public projectWorldToScreen(worldX: number, worldY: number, worldZ: number): { x: number; y: number; visible: boolean } {
    const w = this.container.clientWidth || 1
    const h = this.container.clientHeight || 1
    const v = new THREE.Vector3(worldX, worldY, worldZ).project(this.camera)
    const visible = v.z >= -1 && v.z <= 1 && v.x >= -1.08 && v.x <= 1.08 && v.y >= -1.08 && v.y <= 1.08
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible,
    }
  }

  public showAoEPreview(center: GridPoint, radius: number, color: number | string = 0xf97316) {
    this.hideAoEPreview()
    const elev = this.getElevationAt(center.x, center.z)
    const worldRadius = Math.max(0.75, radius + 0.5)
    const handle = buildAoEZoneOverlay(worldRadius, color)
    this.aoeUniforms = handle.uniforms
    handle.group.position.set(center.x + 0.5, elev + 0.045, center.z + 0.5)
    this.aoePreviewGroup = handle.group
    this.scene.add(handle.group)
  }

  public hideAoEPreview() {
    this.aoeUniforms = undefined
    if (this.aoePreviewGroup) {
      this.scene.remove(this.aoePreviewGroup)
      this.aoePreviewGroup.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          ;(child as THREE.Mesh).geometry.dispose()
          ;((child as THREE.Mesh).material as THREE.Material).dispose()
        }
      })
      this.aoePreviewGroup = undefined
    }
  }

  public showPath(path: GridPoint[], startEntityId?: string) {
    this.hidePath()
    if (path.length < 2) return

    this.pathLineStartEntityId = startEntityId
    const ribbon = buildTacticalPathRibbon(path, (x, z) => this.getElevationAt(x, z), '#fbbf24')
    if (!ribbon) return
    this.pathRibbonUniforms = ribbon.uniforms
    this.pathLineMesh = ribbon.group
    this.scene.add(this.pathLineMesh)
  }

  public hidePath() {
    this.pathLineStartEntityId = undefined
    this.pathRibbonUniforms = undefined
    if (this.pathLineMesh) {
      this.scene.remove(this.pathLineMesh)
      disposeObject3D(this.pathLineMesh, this.getProtectedResources())
      this.pathLineMesh = undefined
    }
  }

  // -------------------------------------------------------------
  // Smooth Movement Animation (Waypoint-by-Waypoint)
  // -------------------------------------------------------------
  public isMoving(entityId: string): boolean {
    return this.activeMovements.has(entityId)
  }

  public getCurrentGridPosition(entityId: string): GridPoint | null {
    const unitObj = this.getUnitObject(entityId)
    if (!unitObj) return null
    const movement = this.activeMovements.get(entityId)
    if (movement && movement.path.length > 0) {
      const p0 = movement.path[movement.stepIndex]
      const p1 = movement.path[movement.stepIndex + 1]
      if (p0 && p1) {
        return movement.t >= 0.5 ? p1 : p0
      }
      return movement.path[movement.stepIndex] || {
        x: Math.round(unitObj.position.x - 0.5),
        z: Math.round(unitObj.position.z - 0.5),
      }
    }
    return {
      x: Math.round(unitObj.position.x - 0.5),
      z: Math.round(unitObj.position.z - 0.5),
    }
  }

  public teleportEntity(entityId: string, x: number, z: number) {
    this.activeMovements.delete(entityId)
    this.activeLunges.delete(entityId)
    this.activeFlinches.delete(entityId)
    this.activeJumps.delete(entityId)
    const unitObj = this.getUnitObject(entityId)
    if (unitObj) {
      unitObj.position.x = x + 0.5
      unitObj.position.z = z + 0.5
      unitObj.position.y = this.getElevationAt(x, z)
    }
    const ent = this.entitiesMap[entityId]
    if (ent) {
      ent.x = x
      ent.z = z
    }
  }

  public stopAndGetPosition(entityId: string): { position: GridPoint; stepsTraversed: number } | null {
    const unitObj = this.getUnitObject(entityId)
    if (!unitObj) return null

    const movement = this.activeMovements.get(entityId)
    if (!movement || movement.path.length <= 1) {
      return {
        position: {
          x: Math.round(unitObj.position.x - 0.5),
          z: Math.round(unitObj.position.z - 0.5),
        },
        stepsTraversed: 0,
      }
    }

    this.activeMovements.delete(entityId)

    const p0 = movement.path[movement.stepIndex]
    const p1 = movement.path[movement.stepIndex + 1]

    let currentTile: GridPoint
    let stepsTraversed: number

    if (p0 && p1) {
      if (movement.t >= 0.5) {
        currentTile = p1
        stepsTraversed = movement.stepIndex + 1
      } else {
        currentTile = p0
        stepsTraversed = movement.stepIndex
      }
    } else {
      currentTile = movement.path[movement.stepIndex] || {
        x: Math.round(unitObj.position.x - 0.5),
        z: Math.round(unitObj.position.z - 0.5),
      }
      stepsTraversed = movement.stepIndex
    }

    // Snap unit cleanly to this integer tile
    unitObj.position.x = currentTile.x + 0.5
    unitObj.position.z = currentTile.z + 0.5
    unitObj.position.y = this.getElevationAt(currentTile.x, currentTile.z)

    return { position: currentTile, stepsTraversed }
  }

  public animatePath(entityId: string, path: GridPoint[], onComplete?: () => void) {
    if (path.length <= 1) {
      onComplete?.()
      return
    }
    const unitObj = this.getUnitObject(entityId)
    if (!unitObj) {
      onComplete?.()
      return
    }

    // Align unit smoothly with the starting waypoint
    unitObj.position.x = path[0].x + 0.5
    unitObj.position.z = path[0].z + 0.5

    this.activeMovements.set(entityId, {
      entityId,
      path,
      stepIndex: 0,
      t: 0,
      speed: 4.6, // tiles per second
      onComplete,
    })
    this.unitAnimator.playState(entityId, 'walk', 0.12)
  }

  // -------------------------------------------------------------
  // Attack Animations: Melee Lunge, Casts, Knockbacks & Projectiles
  // -------------------------------------------------------------
  private addTimedEffect(update: (delta: number) => boolean, dispose: () => void) {
    this.activeTimedEffects.push({ update, dispose })
  }

  private flushActiveVisualEffects(protectedSet: Set<any>) {
    for (const fx of this.activeTimedEffects) {
      try {
        fx.dispose()
      } catch {
        // Ignore cleanup errors on already-removed nodes
      }
    }
    this.activeTimedEffects = []

    for (const p of this.activeProjectiles) {
      this.effectsGroup.remove(p.mesh)
      disposeObject3D(p.mesh, protectedSet)
    }
    this.activeProjectiles = []

    for (const td of this.activeTrailDots) {
      this.effectsGroup.remove(td.mesh)
      td.mat.dispose()
    }
    this.activeTrailDots = []

    for (const [, flash] of this.activeHitFlashes) {
      for (const entry of flash.entries) {
        const em = (entry.mat as THREE.MeshStandardMaterial).emissive
        if (em) {
          em.copy(entry.origEmissive)
          ;(entry.mat as THREE.MeshStandardMaterial).emissiveIntensity = entry.origIntensity
        }
      }
    }
    this.activeHitFlashes.clear()
    this.activeSlides.clear()
    this.activeLunges.clear()
    this.activeFlinches.clear()
    this.activeJumps.clear()
  }

  /** Plays a non-melee spellcast/buff animation clip and subtle upward lift on the caster. */
  public playCastPose(entityId: string, facePos?: GridPoint) {
    const unitObj = this.getUnitObject(entityId)
    if (unitObj && facePos) {
      unitObj.rotation.y = Math.atan2(facePos.x + 0.5 - unitObj.position.x, facePos.z + 0.5 - unitObj.position.z)
    }
    this.unitAnimator.playState(entityId, 'cast_spell', 0.08)
    if (!unitObj) return
    const modelRoot = unitObj.getObjectByName('modelRoot')
    if (modelRoot?.userData?.hasSkeletalRig) return
    // Subtle levitation pulse for procedural miniatures without skeletal clips
    const baseY = unitObj.position.y
    let elapsed = 0
    const duration = 0.34
    this.addTimedEffect(
      (delta) => {
        elapsed += delta
        const t = Math.min(1, elapsed / duration)
        unitObj.position.y = baseY + Math.sin(t * Math.PI) * 0.14
        return t < 1
      },
      () => {
        unitObj.position.y = baseY
      }
    )
  }

  /** Smoothly slides a pushed/pulled/repositioned unit across tiles on terrain elevation (with cliff fall / chasm plunge). */
  public animateKnockback(
    entityId: string,
    toX: number,
    toZ: number,
    onComplete?: () => void,
    opts?: { elevationDrop?: number; chasmFall?: boolean }
  ) {
    this.activeMovements.delete(entityId)
    this.activeLunges.delete(entityId)
    this.activeFlinches.delete(entityId)
    const unitObj = this.getUnitObject(entityId)
    if (!unitObj) {
      this.teleportEntity(entityId, toX, toZ)
      onComplete?.()
      return
    }
    const from = unitObj.position.clone()
    const baseToY = this.getElevationAt(toX, toZ)
    const to = new THREE.Vector3(toX + 0.5, opts?.chasmFall ? baseToY - 3.2 : baseToY, toZ + 0.5)
    const dist = Math.hypot(to.x - from.x, to.z - from.z)
    const duration = opts?.chasmFall ? 0.55 : Math.max(0.2, Math.min(0.45, 0.18 + dist * 0.06))
    const arcHeight = opts?.chasmFall ? 0.35 : opts?.elevationDrop ? 0.45 + opts.elevationDrop * 0.22 : 0.14
    this.activeSlides.set(entityId, {
      entityId,
      from,
      to,
      progress: 0,
      duration,
      arcHeight,
      chasmFall: opts?.chasmFall,
      onComplete,
    })
    const ent = this.entitiesMap[entityId]
    if (ent) {
      ent.x = toX
      ent.z = toZ
    }
  }

  public playMeleeLunge(attackerId: string, targetPos: GridPoint, onHit?: () => void) {
    const attackerObj = this.getUnitObject(attackerId)
    if (!attackerObj) {
      onHit?.()
      return
    }

    const origPos = attackerObj.position.clone()
    const tx = THREE.MathUtils.lerp(origPos.x, targetPos.x + 0.5, 0.42)
    const tz = THREE.MathUtils.lerp(origPos.z, targetPos.z + 0.5, 0.42)
    const lungeTarget = new THREE.Vector3(
      tx,
      this.getElevationAt(Math.floor(tx), Math.floor(tz)),
      tz
    )

    // Orient facing target
    attackerObj.rotation.y = Math.atan2(targetPos.x + 0.5 - origPos.x, targetPos.z + 0.5 - origPos.z)

    this.activeLunges.set(attackerId, {
      attackerId,
      origPos,
      targetPos: lungeTarget,
      progress: 0,
      hitTriggered: false,
      onHit,
    })
    this.unitAnimator.playState(attackerId, 'attack_melee', 0.08)
  }

  public playRangedProjectile(
    attackerId: string,
    fromPos: GridPoint,
    toPos: GridPoint,
    kind: ProjectileKind,
    onHit?: () => void
  ) {
    const fromY = this.getElevationAt(fromPos.x, fromPos.z) + 0.88
    const toY = this.getElevationAt(toPos.x, toPos.z) + 0.85
    const from = new THREE.Vector3(fromPos.x + 0.5, fromY, fromPos.z + 0.5)
    const to = new THREE.Vector3(toPos.x + 0.5, toY, toPos.z + 0.5)

    // Turn attacker toward target
    const attackerObj = this.getUnitObject(attackerId)
    if (attackerObj) {
      attackerObj.rotation.y = Math.atan2(to.x - from.x, to.z - from.z)
    }
    this.unitAnimator.playState(
      attackerId,
      kind === 'arrow' || kind === 'dagger' || kind === 'javelin' ? 'shoot_bow' : 'cast_spell',
      0.08,
    )

    let mesh: THREE.Object3D

    if (kind === 'javelin') {
      // High-detail 3D Miniature Javelin: Sleek wooden shaft + gleaming steel spearhead
      const group = new THREE.Group()

      // Wooden Shaft
      const shaftGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.92, 8)
      const shaftMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.7 })
      const shaft = new THREE.Mesh(shaftGeo, shaftMat)
      shaft.rotation.x = Math.PI / 2
      group.add(shaft)

      // Steel Spearhead
      const tipGeo = new THREE.ConeGeometry(0.052, 0.24, 8)
      const tipMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.85, roughness: 0.2 })
      const tip = new THREE.Mesh(tipGeo, tipMat)
      tip.rotation.x = -Math.PI / 2
      tip.position.z = 0.55
      group.add(tip)

      // Leather grip wrap
      const gripGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.22, 8)
      const gripMat = new THREE.MeshStandardMaterial({ color: 0x3d271d, roughness: 0.9 })
      const grip = new THREE.Mesh(gripGeo, gripMat)
      grip.rotation.x = Math.PI / 2
      grip.position.z = -0.05
      group.add(grip)

      mesh = group
    } else if (kind === 'arrow') {
      // 3D Arrow with fletching
      const group = new THREE.Group()
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.72, 6),
        new THREE.MeshStandardMaterial({ color: 0xb5895e })
      )
      shaft.rotation.x = Math.PI / 2
      group.add(shaft)

      const head = new THREE.Mesh(
        new THREE.ConeGeometry(0.04, 0.15, 6),
        new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.2 })
      )
      head.rotation.x = -Math.PI / 2
      head.position.z = 0.43
      group.add(head)

      const fletch = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.015, 0.14),
        new THREE.MeshBasicMaterial({ color: 0xf8fafc })
      )
      fletch.position.z = -0.3
      group.add(fletch)

      mesh = group
    } else if (kind === 'dagger') {
      // Whirling poison-coated throwing dagger
      const group = new THREE.Group()
      const blade = new THREE.Mesh(
        new THREE.ConeGeometry(0.055, 0.34, 4),
        new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x059669, emissiveIntensity: 0.4, metalness: 0.9, roughness: 0.15 })
      )
      blade.rotation.x = -Math.PI / 2
      blade.position.z = 0.12
      const hilt = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.03, 0.04),
        new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.7 })
      )
      hilt.position.z = -0.05
      group.add(blade, hilt)
      mesh = group
    } else if (kind === 'fireball') {
      // Colossal roaring Fireball: white-hot core + magma shell + spinning solar ring
      const group = new THREE.Group()
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xfff7ed })
      )
      const magma = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xff4500, transparent: true, opacity: 0.85 })
      )
      const corona = new THREE.Mesh(
        new THREE.TorusGeometry(0.48, 0.055, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 })
      )
      group.add(core, magma, corona)
      mesh = group
    } else if (kind === 'fire') {
      const group = new THREE.Group()
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xff5500 })
      )
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.68 })
      )
      group.add(core, glow)
      mesh = group
    } else if (kind === 'frost') {
      const group = new THREE.Group()
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.5, roughness: 0.1, metalness: 0.7, transparent: true, opacity: 0.9 })
      )
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.03, 6, 18),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.75 })
      )
      group.add(crystal, ring)
      mesh = group
    } else if (kind === 'lightning') {
      const group = new THREE.Group()
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.26, 1),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      )
      const shell = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.38, 0),
        new THREE.MeshBasicMaterial({ color: 0x8b5cf6, wireframe: true })
      )
      group.add(core, shell)
      mesh = group
    } else if (kind === 'eldritch') {
      // Warlock Eldritch / Necrotic Void Orb: obsidian core + crackling violet/magenta rings
      const group = new THREE.Group()
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0x0f0720 })
      )
      const aura = new THREE.Mesh(
        new THREE.SphereGeometry(0.33, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.72 })
      )
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.38, 0.04, 8, 20),
        new THREE.MeshBasicMaterial({ color: 0xe879f9 })
      )
      ring.rotation.x = Math.PI / 3
      group.add(core, aura, ring)
      mesh = group
    } else if (kind === 'radiant') {
      // Celestial Golden Sun-Spear
      const group = new THREE.Group()
      const spear = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.75, 8),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      )
      spear.rotation.x = -Math.PI / 2
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.28, 0.035, 8, 20),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b })
      )
      group.add(spear, halo)
      mesh = group
    } else if (kind === 'psychic') {
      // Bard / Mind-magic Sonic Resonance Rings
      const group = new THREE.Group()
      const r1 = new THREE.Mesh(
        new THREE.TorusGeometry(0.26, 0.035, 8, 20),
        new THREE.MeshBasicMaterial({ color: 0xf472b6 })
      )
      const r2 = new THREE.Mesh(
        new THREE.TorusGeometry(0.16, 0.03, 8, 20),
        new THREE.MeshBasicMaterial({ color: 0xc084fc })
      )
      r2.position.z = 0.14
      group.add(r1, r2)
      mesh = group
    } else if (kind === 'chronos') {
      // Chronoturge Golden Clockwork Gyroscope
      const group = new THREE.Group()
      const r1 = new THREE.Mesh(
        new THREE.TorusGeometry(0.30, 0.035, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
      )
      const r2 = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.03, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      )
      r2.rotation.y = Math.PI / 2
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      )
      group.add(r1, r2, core)
      mesh = group
    } else if (kind === 'nature') {
      // Emerald Thorn/Spirit Projectile
      const group = new THREE.Group()
      const core = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.65, 6),
        new THREE.MeshBasicMaterial({ color: 0x10b981 })
      )
      core.rotation.x = -Math.PI / 2
      const vine = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.03, 6, 16),
        new THREE.MeshBasicMaterial({ color: 0x34d399 })
      )
      group.add(core, vine)
      mesh = group
    } else {
      const meshGeo = new THREE.SphereGeometry(0.24, 10, 10)
      const mat = new THREE.MeshBasicMaterial({ color: 0xf59e0b })
      mesh = new THREE.Mesh(meshGeo, mat)
    }

    const delay = kind === 'arrow' || kind === 'dagger' || kind === 'javelin' ? 0.12 : 0.14
    mesh.visible = false
    mesh.position.copy(from)
    this.effectsGroup.add(mesh)

    const dist = Math.hypot(to.x - from.x, to.z - from.z)
    const arcHeight =
      kind === 'javelin'
        ? Math.min(2.2, 0.4 + dist * 0.18)
        : kind === 'fireball'
        ? Math.min(1.8, 0.35 + dist * 0.12)
        : kind === 'arrow' || kind === 'dagger'
        ? 0.42
        : 0.22
    const speed =
      kind === 'lightning'
        ? 18
        : kind === 'arrow' || kind === 'dagger'
        ? 14
        : kind === 'javelin' || kind === 'eldritch' || kind === 'radiant'
        ? 10.5
        : 8.5

    this.activeProjectiles.push({
      mesh,
      from,
      to,
      progress: 0,
      speed: speed / Math.max(1, dist),
      arcHeight,
      kind,
      delay,
      onHit,
    })
  }

  public playHitFlinch(targetId: string, fromPos: GridPoint) {
    const targetObj = this.getUnitObject(targetId)
    if (!targetObj) return

    const origPos = targetObj.position.clone()
    const dx = origPos.x - (fromPos.x + 0.5)
    const dz = origPos.z - (fromPos.z + 0.5)
    const dist = Math.hypot(dx, dz) || 1
    const flinchVec = new THREE.Vector3((dx / dist) * 0.18, 0, (dz / dist) * 0.18)

    this.activeFlinches.set(targetId, {
      entityId: targetId,
      origPos,
      flinchVec,
      progress: 0,
    })
    this.unitAnimator.playState(targetId, 'hit_flinch', 0.06)

    // Ref-counted emissive hit flash (never corrupts base material albedo color)
    const existing = this.activeHitFlashes.get(targetId)
    if (existing) {
      existing.remaining = 0.18
      return
    }
    const entries: ActiveHitFlash['entries'] = []
    targetObj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh && child.name !== 'hitBox' && child.name !== 'halo') {
        const mats = Array.isArray((child as THREE.Mesh).material)
          ? ((child as THREE.Mesh).material as THREE.Material[])
          : [(child as THREE.Mesh).material]
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial
          if (std && std.emissive) {
            entries.push({
              mat: std,
              origEmissive: std.emissive.clone(),
              origIntensity: std.emissiveIntensity ?? 1,
            })
            std.emissive.setHex(0xff2222)
            std.emissiveIntensity = 1.4
          }
        }
      }
    })
    if (entries.length > 0) {
      this.activeHitFlashes.set(targetId, { entityId: targetId, remaining: 0.18, entries })
    }
  }

  public spawnImpactBurst(pos: THREE.Vector3, kind: string) {
    const colorMap: Record<string, number> = {
      fire: 0xff4500,
      fireball: 0xff5500,
      frost: 0x38bdf8,
      lightning: 0xa855f7,
      eldritch: 0xc084fc,
      radiant: 0xfef08a,
      psychic: 0xf472b6,
      chronos: 0xfbbf24,
      dagger: 0x10b981,
      nature: 0x34d399,
      javelin: 0xd4af37,
      arrow: 0xd4af37,
    }
    const pColor = colorMap[kind] ?? 0xffffff
    const count = kind === 'fireball' ? 22 : 12
    const sparks: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial; vel: THREE.Vector3 }[] = []
    for (let i = 0; i < count; i++) {
      const geo = new THREE.SphereGeometry(kind === 'fireball' ? 0.075 : 0.05, 5, 5)
      const mat = new THREE.MeshBasicMaterial({ color: pColor, transparent: true, opacity: 0.95 })
      const spark = new THREE.Mesh(geo, mat)
      spark.position.copy(pos)
      this.effectsGroup.add(spark)
      const spread = kind === 'fireball' ? 8.5 : 4.8
      sparks.push({
        mesh: spark,
        geo,
        mat,
        vel: new THREE.Vector3((Math.random() - 0.5) * spread, 2.4 + Math.random() * 4.2, (Math.random() - 0.5) * spread),
      })
    }
    let life = 1.0
    this.addTimedEffect(
      (delta) => {
        life -= delta * 2.8
        for (const s of sparks) {
          s.mesh.position.addScaledVector(s.vel, delta)
          s.vel.y -= 9.5 * delta
          s.mat.opacity = Math.max(0, life)
        }
        return life > 0
      },
      () => {
        for (const s of sparks) {
          this.effectsGroup.remove(s.mesh)
          s.geo.dispose()
          s.mat.dispose()
        }
      }
    )
  }

  public spawnJumpDust(x: number, y: number, z: number) {
    const puffs: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial; vel: THREE.Vector3 }[] = []
    for (let i = 0; i < 8; i++) {
      const geo = new THREE.SphereGeometry(0.06, 4, 4)
      const mat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.7 })
      const p = new THREE.Mesh(geo, mat)
      p.position.set(x, y + 0.05, z)
      this.effectsGroup.add(p)
      const angle = (i / 8) * Math.PI * 2
      const speed = 1.8 + Math.random() * 1.4
      puffs.push({
        mesh: p,
        geo,
        mat,
        vel: new THREE.Vector3(Math.cos(angle) * speed, 1.3 + Math.random() * 1.1, Math.sin(angle) * speed),
      })
    }
    let life = 1.0
    this.addTimedEffect(
      (delta) => {
        life -= delta * 3.2
        for (const p of puffs) {
          p.mesh.position.addScaledVector(p.vel, delta)
          p.mat.opacity = Math.max(0, life * 0.6)
        }
        return life > 0
      },
      () => {
        for (const p of puffs) {
          this.effectsGroup.remove(p.mesh)
          p.geo.dispose()
          p.mat.dispose()
        }
      }
    )
  }

  /**
   * Spawns an ethereal vortex plume of shadowy smoke and a floor distortion ring
   * for Vanish, Hide, and Invisibility actions.
   */
  public spawnVanishSmoke(x: number, y: number, z: number) {
    const ringGeo = this.getSharedVfxRingGeo()
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.position.set(x, y + 0.04, z)
    ring.scale.set(0.42, 1, 0.42)
    this.effectsGroup.add(ring)

    let ringLife = 1.0
    this.addTimedEffect(
      (delta) => {
        ringLife -= delta * 2.4
        const s = 0.42 * (1.0 + (1 - Math.max(0, ringLife)) * 2.8)
        ring.scale.set(s, 1, s)
        ringMat.opacity = Math.max(0, ringLife * 0.85)
        return ringLife > 0
      },
      () => {
        this.effectsGroup.remove(ring)
        ringMat.dispose()
      }
    )

    // Share one SphereGeometry + 5 palette materials across 12 smoke puffs (0 VBO uploads)
    const sphereGeo = this.getSharedVfxSphereGeo()
    const smokeColors = [0x0f172a, 0x3b0764, 0x7e22ce, 0xa855f7, 0x1e1b4b]
    const paletteMats = smokeColors.map((color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }))
    const smokeParts: { mesh: THREE.Mesh; baseRadius: number; vel: THREE.Vector3 }[] = []
    const puffCount = 12
    for (let i = 0; i < puffCount; i++) {
      const baseRadius = 0.09 + Math.random() * 0.07
      const mat = paletteMats[i % paletteMats.length]
      const smokeP = new THREE.Mesh(sphereGeo, mat)
      smokeP.position.set(x + (Math.random() - 0.5) * 0.35, y + 0.1 + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.35)
      smokeP.scale.setScalar(baseRadius)
      this.effectsGroup.add(smokeP)
      const angle = (i / puffCount) * Math.PI * 2 + Math.random() * 0.4
      const outwardSpeed = 1.1 + Math.random() * 1.8
      const upwardSpeed = 1.6 + Math.random() * 2.2
      smokeParts.push({
        mesh: smokeP,
        baseRadius,
        vel: new THREE.Vector3(Math.cos(angle) * outwardSpeed - Math.sin(angle) * 1.3, upwardSpeed, Math.sin(angle) * outwardSpeed + Math.cos(angle) * 1.3),
      })
    }
    let smokeLife = 1.0
    this.addTimedEffect(
      (delta) => {
        smokeLife -= delta * 2.1
        const damp = Math.pow(0.25, delta)
        const scaleMult = 1.0 + (1 - Math.max(0, smokeLife)) * 1.8
        const nextOpacity = Math.max(0, smokeLife * 0.8)
        for (const mat of paletteMats) mat.opacity = nextOpacity
        for (const p of smokeParts) {
          p.mesh.position.addScaledVector(p.vel, delta)
          p.vel.multiplyScalar(damp)
          p.vel.y += 1.2 * delta
          p.mesh.scale.setScalar(p.baseRadius * scaleMult)
        }
        return smokeLife > 0
      },
      () => {
        for (const p of smokeParts) this.effectsGroup.remove(p.mesh)
        for (const mat of paletteMats) mat.dispose()
      }
    )
  }

  /**
   * Spawns shimmering shadow sparkles when a unit emerges from stealth / invisibility.
   */
  public spawnRevealBurst(x: number, y: number, z: number) {
    const sparkGeo = this.getSharedVfxSparkGeo()
    const revealColors = [0xc084fc, 0xf59e0b, 0xe2e8f0, 0x9333ea]
    const paletteMats = revealColors.map((color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }))
    const sparks: { mesh: THREE.Mesh; vel: THREE.Vector3 }[] = []
    for (let i = 0; i < 12; i++) {
      const mat = paletteMats[i % paletteMats.length]
      const spark = new THREE.Mesh(sparkGeo, mat)
      spark.position.set(x, y, z)
      this.effectsGroup.add(spark)
      const angle = (i / 12) * Math.PI * 2 + Math.random() * 0.4
      const spd = 1.6 + Math.random() * 2.0
      sparks.push({
        mesh: spark,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 1.4 + Math.random() * 2.0, Math.sin(angle) * spd),
      })
    }
    let life = 1.0
    this.addTimedEffect(
      (delta) => {
        life -= delta * 2.5
        const nextOpacity = Math.max(0, life * 0.9)
        for (const mat of paletteMats) mat.opacity = nextOpacity
        for (const s of sparks) {
          s.mesh.position.addScaledVector(s.vel, delta)
          s.vel.y -= 5.0 * delta
          s.mesh.rotation.x += delta * 5
          s.mesh.rotation.y += delta * 5
        }
        return life > 0
      },
      () => {
        for (const s of sparks) this.effectsGroup.remove(s.mesh)
        for (const mat of paletteMats) mat.dispose()
      }
    )
  }

  /**
   * Triggers a comprehensive Vanish / Invisibility action animation:
   * Plumes smoke, pulses ground shockwave, crouch-squashes unit, and fades to stealth opacity.
   */
  public playVanish(entityId: string, onComplete?: () => void) {
    const unitObj = this.getUnitObject(entityId)
    if (!unitObj) {
      onComplete?.()
      return
    }

    const pos = unitObj.position
    this.spawnVanishSmoke(pos.x, pos.y, pos.z)
    this.spawnFloatingText(pos.x - 0.5, pos.z - 0.5, '🌫️ VANISHED!', '#c084fc')

    const modelRoot = (unitObj.userData.modelRootRef as THREE.Object3D | undefined) || unitObj.getObjectByName('modelRoot')
    const stealthMats = modelRoot ? this.getStealthMaterials(modelRoot) : []
    const ent = this.entitiesMap[entityId]
    const targetOpacity = ent?.faction === 'party' ? 0.35 : 0.0
    if (modelRoot) {
      modelRoot.userData.skipPostGbufferSubtree = true
      modelRoot.userData.excludeFromPostGbuffer = true
      for (const mat of stealthMats) {
        mat.transparent = true
        mat.depthWrite = false
        if ('forceSinglePass' in mat) {
          (mat as THREE.Material & { forceSinglePass: boolean }).forceSinglePass = true
        }
      }
    }

    const origScale = unitObj.scale.clone()
    let vanishProgress = 0
    let finished = false
    this.addTimedEffect(
      (delta) => {
        vanishProgress += delta * 3.0
        if (vanishProgress < 0.5) {
          const t = vanishProgress / 0.5
          const sy = THREE.MathUtils.lerp(1.0, 0.78, t)
          const sx = THREE.MathUtils.lerp(1.0, 1.15, t)
          unitObj.scale.set(sx, sy, sx)
        } else if (vanishProgress < 1.0) {
          const t = (vanishProgress - 0.5) / 0.5
          const sy = THREE.MathUtils.lerp(0.78, 1.0, t)
          const sx = THREE.MathUtils.lerp(1.15, 1.0, t)
          unitObj.scale.set(sx, sy, sx)
        } else {
          unitObj.scale.copy(origScale)
        }

        if (stealthMats.length > 0) {
          const curOpacity = THREE.MathUtils.lerp(1.0, targetOpacity, Math.min(1, vanishProgress))
          for (const mat of stealthMats) {
            mat.opacity = curOpacity
          }
        }

        if (vanishProgress >= 1.0 && !finished) {
          finished = true
          if (modelRoot && targetOpacity === 0) modelRoot.visible = false
          onComplete?.()
          return false
        }
        return true
      },
      () => {
        unitObj.scale.copy(origScale)
      }
    )
  }

  public spawnLandingImpact(x: number, y: number, z: number) {
    const ringGeo = new THREE.RingGeometry(0.15, 0.28, 16)
    ringGeo.rotateX(-Math.PI / 2)
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.position.set(x, y + 0.04, z)
    this.effectsGroup.add(ring)

    const sparks: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial; vel: THREE.Vector3 }[] = []
    for (let i = 0; i < 10; i++) {
      const geo = new THREE.SphereGeometry(0.065, 4, 4)
      const mat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.75 })
      const spark = new THREE.Mesh(geo, mat)
      spark.position.set(x, y + 0.05, z)
      this.effectsGroup.add(spark)
      const angle = Math.random() * Math.PI * 2
      const spd = 2.0 + Math.random() * 2.2
      sparks.push({
        mesh: spark,
        geo,
        mat,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 2.0 + Math.random() * 2.0, Math.sin(angle) * spd),
      })
    }

    let life = 1.0
    this.addTimedEffect(
      (delta) => {
        life -= delta * 3.0
        const s = 1.0 + (1 - Math.max(0, life)) * 3.0
        ring.scale.set(s, s, s)
        ringMat.opacity = Math.max(0, life * 0.85)
        for (const sp of sparks) {
          sp.mesh.position.addScaledVector(sp.vel, delta)
          sp.vel.y -= 6.5 * delta
          sp.mat.opacity = Math.max(0, life * 0.75)
        }
        return life > 0
      },
      () => {
        this.effectsGroup.remove(ring)
        ringGeo.dispose()
        ringMat.dispose()
        for (const sp of sparks) {
          this.effectsGroup.remove(sp.mesh)
          sp.geo.dispose()
          sp.mat.dispose()
        }
      }
    )
  }

  public animateJump(entityId: string, toX: number, toZ: number, onComplete?: () => void) {
    this.activeMovements.delete(entityId)
    this.activeLunges.delete(entityId)
    this.activeFlinches.delete(entityId)

    const unitObj = this.getUnitObject(entityId)
    if (!unitObj) {
      this.teleportEntity(entityId, toX, toZ)
      onComplete?.()
      return
    }

    const from = unitObj.position.clone()
    const toY = this.getElevationAt(toX, toZ)
    const to = new THREE.Vector3(toX + 0.5, toY, toZ + 0.5)

    const dist = Math.hypot(to.x - from.x, to.z - from.z)
    const arcHeight = Math.max(1.6, Math.min(4.2, dist * 0.48))
    const duration = Math.max(0.42, Math.min(0.85, 0.35 + dist * 0.08))

    // Liftoff dust particles at launch position
    this.spawnJumpDust(from.x, from.y, from.z)

    this.activeJumps.set(entityId, {
      entityId,
      from,
      to,
      progress: 0,
      duration,
      arcHeight,
      onComplete,
    })
    this.unitAnimator.playState(entityId, 'jump_leap', 0.08)

    const ent = this.entitiesMap[entityId]
    if (ent) {
      ent.x = toX
      ent.z = toZ
    }
  }

  // -------------------------------------------------------------
  // Combat Floating Feedback & Visual FX
  // -------------------------------------------------------------

  /** Creates an sRGB-encoded CanvasTexture for post-process-free world UI sprites. */
  private createUiOverlayTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
  }

  /** Creates a billboarded UI sprite assigned to UI_OVERLAY_LAYER without fog or ACES washout. */
  private createUiOverlaySprite(canvas: HTMLCanvasElement, renderOrder: number): THREE.Sprite {
    const spriteMat = new THREE.SpriteMaterial({
      map: this.createUiOverlayTexture(canvas),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    })
    const sprite = new THREE.Sprite(spriteMat)
    sprite.layers.set(PostProcessingPipeline.UI_OVERLAY_LAYER)
    sprite.renderOrder = renderOrder
    return sprite
  }

  /** Computes the overhead world-Y offset for a unit health bar above its scaled head. */
  private computeHpBarY(
    e: { template?: keyof typeof ENEMY_TEMPLATES; isBoss?: boolean },
    raceHeightScale: number,
    isDowned: boolean
  ): number {
    if (isDowned) return 0.6
    const templateScale =
      e.template && ENEMY_TEMPLATES[e.template]?.scale
        ? ENEMY_TEMPLATES[e.template].scale
        : e.isBoss
          ? 1.45
          : 1.0
    return Math.max(1.05, (1.2 * raceHeightScale + 0.18) * templateScale)
  }

  public spawnFloatingText(gridX: number, gridZ: number, text: string, color = '#e74c3c') {
    const rendered = renderFloatingCombatCanvas(text, color)
    if (!rendered) return
    const { canvas, isCrit } = rendered

    const sprite = this.createUiOverlaySprite(canvas, 25)
    const baseHeight = isCrit ? 0.62 : 0.48
    const baseWidth = baseHeight * (canvas.width / canvas.height)
    sprite.scale.set(baseWidth * 0.7, baseHeight * 0.7, 1)
    const elev = this.getElevationAt(gridX, gridZ)
    sprite.position.set(gridX + 0.5, elev + 1.65 + Math.random() * 0.25, gridZ + 0.5)

    this.scene.add(sprite)
    this.floaters.push({
      sprite,
      velocity: new THREE.Vector3((Math.random() - 0.5) * 0.014, isCrit ? 0.042 : 0.032, (Math.random() - 0.5) * 0.014),
      life: 1.0,
      maxLife: 1.0,
      baseWidth,
      baseHeight,
      isCrit,
    })
  }

  public spawnSpellEffect(from: GridPoint, to: GridPoint, kind: 'fire' | 'frost' | 'slash') {
    this.playRangedProjectile('', from, to, kind === 'fire' ? 'fire' : kind === 'frost' ? 'frost' : 'magic')
  }

  /**
   * Spawns a dramatic 3D expanding shockwave ring and elemental particle burst for AoE abilities & surface alchemy.
   */
  public spawnAoEBurst(
    gridX: number,
    gridZ: number,
    radius = 1,
    kind: 'fire' | 'cold' | 'radiant' | 'arcane' | 'heal' | 'physical' = 'fire'
  ) {
    const cx = gridX + 0.5
    const cz = gridZ + 0.5
    const cy = this.getElevationAt(gridX, gridZ)
    const colorMap: Record<string, number> = {
      fire: 0xff4500,
      cold: 0x38bdf8,
      radiant: 0xfbbf24,
      arcane: 0xc084fc,
      heal: 0x10b981,
      physical: 0xe2e8f0,
    }
    const colorHex = colorMap[kind] ?? 0xff4500
    const maxScale = Math.max(1.5, (radius + 0.6) * 2.2)

    const ringGeo = new THREE.RingGeometry(0.2, 0.45, 28)
    ringGeo.rotateX(-Math.PI / 2)
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.position.set(cx, cy + 0.06, cz)
    this.effectsGroup.add(ring)

    let ringLife = 1.0
    this.addTimedEffect(
      (delta) => {
        ringLife -= delta * 2.4
        const s = 1.0 + (1.0 - Math.max(0, ringLife)) * maxScale
        ring.scale.set(s, s, s)
        ringMat.opacity = Math.max(0, ringLife * 0.9)
        return ringLife > 0
      },
      () => {
        this.effectsGroup.remove(ring)
        ringGeo.dispose()
        ringMat.dispose()
      }
    )

    const particleCount = Math.min(28, 12 + radius * 6)
    const sparks: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial; vel: THREE.Vector3 }[] = []
    for (let i = 0; i < particleCount; i++) {
      const geo = new THREE.SphereGeometry(0.08, 5, 5)
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 })
      const spark = new THREE.Mesh(geo, mat)
      const ang = Math.random() * Math.PI * 2
      const rDist = Math.random() * (radius + 0.4)
      spark.position.set(cx + Math.cos(ang) * rDist * 0.5, cy + 0.15, cz + Math.sin(ang) * rDist * 0.5)
      this.effectsGroup.add(spark)
      const spd = 1.8 + Math.random() * 3.2 * Math.max(1, radius)
      sparks.push({
        mesh: spark,
        geo,
        mat,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 2.5 + Math.random() * 3.0, Math.sin(ang) * spd),
      })
    }
    let sparkLife = 1.0
    this.addTimedEffect(
      (delta) => {
        sparkLife -= delta * 2.1
        for (const sp of sparks) {
          sp.mesh.position.addScaledVector(sp.vel, delta)
          sp.vel.y -= 5.8 * delta
          sp.mat.opacity = Math.max(0, sparkLife * 0.9)
        }
        return sparkLife > 0
      },
      () => {
        for (const sp of sparks) {
          this.effectsGroup.remove(sp.mesh)
          sp.geo.dispose()
          sp.mat.dispose()
        }
      }
    )
  }

  /**
   * Calls down a colossal flaming celestial meteor from high in the sky onto (gridX, gridZ).
   */
  public spawnMeteorStrike(gridX: number, gridZ: number, radius = 3, onImpact?: () => void) {
    const cx = gridX + 0.5
    const cz = gridZ + 0.5
    const cy = this.getElevationAt(gridX, gridZ)

    const warnGeo = new THREE.RingGeometry(0.3, radius + 0.4, 36)
    warnGeo.rotateX(-Math.PI / 2)
    const warnMat = new THREE.MeshBasicMaterial({
      color: 0xff4500,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const warnRing = new THREE.Mesh(warnGeo, warnMat)
    warnRing.position.set(cx, cy + 0.04, cz)
    this.effectsGroup.add(warnRing)

    const meteorGroup = new THREE.Group()
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.62, 1),
      new THREE.MeshStandardMaterial({ color: 0x3b1d14, emissive: 0xff3300, emissiveIntensity: 1.2, roughness: 0.8 })
    )
    const magmaShell = new THREE.Mesh(
      new THREE.SphereGeometry(0.78, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xff6600, transparent: true, opacity: 0.72 })
    )
    const tailCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.65, 2.6, 12),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.65 })
    )
    tailCone.position.set(0.55, 1.1, 0.55)
    tailCone.rotation.z = -0.42
    tailCone.rotation.x = 0.42
    meteorGroup.add(rock, magmaShell, tailCone)

    const startPos = new THREE.Vector3(cx + 4.5, cy + 13.5, cz + 4.5)
    const endPos = new THREE.Vector3(cx, cy + 0.35, cz)
    meteorGroup.position.copy(startPos)
    this.effectsGroup.add(meteorGroup)

    let t = 0
    let impacted = false
    this.addTimedEffect(
      (delta) => {
        t += delta * 2.2
        const clamped = Math.min(1, t)
        meteorGroup.position.lerpVectors(startPos, endPos, clamped)
        rock.rotation.x += delta * 8.5
        rock.rotation.y += delta * 11.5
        warnMat.opacity = 0.25 + clamped * 0.55

        if (Math.random() < 0.75) {
          const emberGeo = new THREE.SphereGeometry(0.11, 5, 5)
          const emberMat = new THREE.MeshBasicMaterial({
            color: Math.random() < 0.5 ? 0xff4500 : 0xfbbf24,
            transparent: true,
            opacity: 0.9,
          })
          const ember = new THREE.Mesh(emberGeo, emberMat)
          ember.position
            .copy(meteorGroup.position)
            .add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5))
          this.effectsGroup.add(ember)
          let eLife = 1.0
          this.addTimedEffect(
            (ed) => {
              eLife -= ed * 3.6
              ember.position.y += ed * 1.6
              emberMat.opacity = Math.max(0, eLife)
              return eLife > 0
            },
            () => {
              this.effectsGroup.remove(ember)
              emberGeo.dispose()
              emberMat.dispose()
            }
          )
        }

        if (t >= 1.0 && !impacted) {
          impacted = true
          this.spawnAoEBurst(gridX, gridZ, radius, 'fire')
          this.spawnSmitePillar(gridX, gridZ, 'hellfire')
          onImpact?.()
          return false
        }
        return true
      },
      () => {
        this.effectsGroup.remove(meteorGroup)
        this.effectsGroup.remove(warnRing)
        disposeObject3D(meteorGroup, this.getProtectedResources())
        warnGeo.dispose()
        warnMat.dispose()
      }
    )
  }

  /**
   * Draws jagged 3D violet-cyan lightning arcs chaining from the caster through each target.
   */
  public spawnChainLightningArcs(fromPos: GridPoint, targetPositions: GridPoint[]) {
    if (targetPositions.length === 0) return
    const chainPoints = [fromPos, ...targetPositions]

    for (let c = 0; c < chainPoints.length - 1; c++) {
      const pA = chainPoints[c]
      const pB = chainPoints[c + 1]
      const start = new THREE.Vector3(pA.x + 0.5, this.getElevationAt(pA.x, pA.z) + 0.9, pA.z + 0.5)
      const end = new THREE.Vector3(pB.x + 0.5, this.getElevationAt(pB.x, pB.z) + 0.9, pB.z + 0.5)

      for (let b = 0; b < 2; b++) {
        const segments = 9
        const pts: THREE.Vector3[] = []
        for (let s = 0; s <= segments; s++) {
          const frac = s / segments
          const pt = new THREE.Vector3().lerpVectors(start, end, frac)
          if (s > 0 && s < segments) {
            pt.x += (Math.random() - 0.5) * 0.55
            pt.y += (Math.random() - 0.5) * 0.45
            pt.z += (Math.random() - 0.5) * 0.55
          }
          pts.push(pt)
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts)
        const mat = new THREE.LineBasicMaterial({
          color: b === 0 ? 0xe0f2fe : 0xa855f7,
          transparent: true,
          opacity: 1.0,
        })
        const bolt = new THREE.Line(geo, mat)
        this.effectsGroup.add(bolt)

        let life = 1.0
        this.addTimedEffect(
          (delta) => {
            life -= delta * 2.8
            mat.opacity = Math.max(0, life)
            return life > 0
          },
          () => {
            this.effectsGroup.remove(bolt)
            geo.dispose()
            mat.dispose()
          }
        )
      }

      this.spawnImpactBurst(end, 'lightning')
    }
  }

  /**
   * Calls down a towering vertical pillar of celestial light, hellfire, void energy, or chronos stasis.
   */
  public spawnSmitePillar(
    gridX: number,
    gridZ: number,
    kind: 'radiant' | 'hellfire' | 'eldritch' | 'chronos' | 'nature' = 'radiant'
  ) {
    const cx = gridX + 0.5
    const cz = gridZ + 0.5
    const cy = this.getElevationAt(gridX, gridZ)

    const palette: Record<string, { core: number; outer: number }> = {
      radiant: { core: 0xfef9c3, outer: 0xf59e0b },
      hellfire: { core: 0xfde047, outer: 0xdc2626 },
      eldritch: { core: 0xf0abfc, outer: 0x7e22ce },
      chronos: { core: 0xe0f2fe, outer: 0xd97706 },
      nature: { core: 0xa7f3d0, outer: 0x059669 },
    }
    const cols = palette[kind] ?? palette.radiant

    const pillarGroup = new THREE.Group()
    const coreGeo = new THREE.CylinderGeometry(0.24, 0.34, 9.5, 16, 1, true)
    const coreMat = new THREE.MeshBasicMaterial({
      color: cols.core,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const coreMesh = new THREE.Mesh(coreGeo, coreMat)
    coreMesh.position.y = 4.75

    const outerGeo = new THREE.CylinderGeometry(0.52, 0.72, 9.5, 16, 1, true)
    const outerMat = new THREE.MeshBasicMaterial({
      color: cols.outer,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const outerMesh = new THREE.Mesh(outerGeo, outerMat)
    outerMesh.position.y = 4.75

    const baseRingGeo = new THREE.RingGeometry(0.25, 0.85, 28)
    baseRingGeo.rotateX(-Math.PI / 2)
    const baseRingMat = new THREE.MeshBasicMaterial({
      color: cols.core,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const baseRing = new THREE.Mesh(baseRingGeo, baseRingMat)
    baseRing.position.y = 0.05

    pillarGroup.add(coreMesh, outerMesh, baseRing)
    pillarGroup.position.set(cx, cy, cz)
    this.effectsGroup.add(pillarGroup)

    let life = 1.0
    this.addTimedEffect(
      (delta) => {
        life -= delta * 2.3
        const clamped = Math.max(0, life)
        const s = 1.0 + (1 - clamped) * 0.55
        coreMesh.scale.set(Math.max(0.1, clamped), 1, Math.max(0.1, clamped))
        outerMesh.scale.set(s, 1, s)
        baseRing.scale.set(1 + (1 - clamped) * 1.8, 1 + (1 - clamped) * 1.8, 1)
        coreMat.opacity = clamped * 0.92
        outerMat.opacity = clamped * 0.5
        baseRingMat.opacity = clamped * 0.9
        return life > 0
      },
      () => {
        this.effectsGroup.remove(pillarGroup)
        coreGeo.dispose()
        coreMat.dispose()
        outerGeo.dispose()
        outerMat.dispose()
        baseRingGeo.dispose()
        baseRingMat.dispose()
      }
    )
  }

  /**
   * Spawns a dual-layer volumetric crescent blade wave (+ directional impact sparks),
   * or 360-degree whirlwind cyclone, excluded from post G-buffers for crisp HDR bloom.
   */
  public spawnMeleeSlashArc(
  attackerId: string,
  targetPos: GridPoint,
  style: 'cleave' | 'whirlwind' | 'poison' | 'shadow' | 'radiant' | 'ki' | 'fire' | 'cold' | 'lightning' | 'necrotic' | 'blood' = 'cleave'
) {
  const attackerObj = this.getUnitObject(attackerId)
  const ax = attackerObj ? attackerObj.position.x : targetPos.x + 0.5
  const az = attackerObj ? attackerObj.position.z : targetPos.z + 0.5
  const ay = attackerObj ? attackerObj.position.y : this.getElevationAt(targetPos.x, targetPos.z)

  const colorMap: Record<string, number> = {
    cleave: 0xe2e8f0,
    whirlwind: 0x38bdf8,
    poison: 0x4ade80,
    shadow: 0xc084fc,
    radiant: 0xfbbf24,
    ki: 0x22d3ee,
    fire: 0xf97316,
    cold: 0x67e8f9,
    lightning: 0x818cf8,
    necrotic: 0xa855f7,
    blood: 0xef4444,
  }
  const slashColor = colorMap[style] ?? 0xe2e8f0

  if (style === 'whirlwind') {
    const ringGeo = new THREE.RingGeometry(0.65, 1.58, 32)
    ringGeo.rotateX(-Math.PI / 2)
    const ringMat = new THREE.MeshBasicMaterial({
      color: slashColor,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.userData.excludeFromPostGbuffer = true
    ring.position.set(ax, ay + 0.74, az)
    this.effectsGroup.add(ring)

    let life = 1.0
    const baseRot = attackerObj ? attackerObj.rotation.y : 0
    this.addTimedEffect(
      (delta) => {
        life -= delta * 2.5
        const clamped = Math.max(0, life)
        ring.rotation.y += delta * 22
        const s = 0.75 + (1 - clamped) * 0.68
        ring.scale.set(s, 1, s)
        ringMat.opacity = clamped * 0.9
        if (attackerObj) {
          attackerObj.rotation.y = baseRot + (1 - clamped) * Math.PI * 4
        }
        return life > 0
      },
      () => {
        this.effectsGroup.remove(ring)
        ringGeo.dispose()
        ringMat.dispose()
        if (attackerObj) attackerObj.rotation.y = baseRot
      }
    )
    return
  }

  const angle = Math.atan2(targetPos.x + 0.5 - ax, targetPos.z + 0.5 - az)
  const slashGroup = new THREE.Group()
  slashGroup.userData.skipPostGbufferSubtree = true
  slashGroup.userData.excludeFromPostGbuffer = true
  slashGroup.position.set(
    THREE.MathUtils.lerp(ax, targetPos.x + 0.5, 0.55),
    ay + 0.80,
    THREE.MathUtils.lerp(az, targetPos.z + 0.5, 0.55)
  )
  slashGroup.rotation.y = angle - Math.PI / 2
  slashGroup.rotation.z = (Math.random() - 0.5) * 0.42

  const outerGeo = new THREE.RingGeometry(0.42, 1.12, 24, 1, -Math.PI * 0.48, Math.PI * 0.96)
  outerGeo.rotateX(-Math.PI / 2)
  const outerMat = new THREE.MeshBasicMaterial({
    color: slashColor,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const outerMesh = new THREE.Mesh(outerGeo, outerMat)
  outerMesh.userData.excludeFromPostGbuffer = true
  slashGroup.add(outerMesh)

  const coreGeo = new THREE.RingGeometry(0.66, 0.96, 24, 1, -Math.PI * 0.40, Math.PI * 0.80)
  coreGeo.rotateX(-Math.PI / 2)
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const coreMesh = new THREE.Mesh(coreGeo, coreMat)
  coreMesh.userData.excludeFromPostGbuffer = true
  coreMesh.position.y = 0.012
  slashGroup.add(coreMesh)

  // Directional impact sparks flying along swing plane
  const sparkGeo = this.getSharedVfxSparkGeo()
  const sparkMat = new THREE.MeshBasicMaterial({
    color: slashColor,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const sparks: { mesh: THREE.Mesh; vx: number; vy: number; vz: number }[] = []
  for (let i = 0; i < 7; i++) {
    const sp = new THREE.Mesh(sparkGeo, sparkMat)
    sp.userData.excludeFromPostGbuffer = true
    const a = -0.7 + (i / 6) * 1.4
    sp.position.set(Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78)
    sp.scale.setScalar(0.65)
    slashGroup.add(sp)
    sparks.push({
      mesh: sp,
      vx: Math.cos(a) * 2.4,
      vy: (Math.random() - 0.35) * 1.4,
      vz: Math.sin(a) * 2.4,
    })
  }

  this.effectsGroup.add(slashGroup)

  let life = 1.0
  this.addTimedEffect(
    (delta) => {
      life -= delta * 3.5
      const clamped = Math.max(0, life)
      const s = 0.86 + (1 - clamped) * 0.58
      outerMesh.scale.set(s, s, s)
      coreMesh.scale.set(s * 0.98, s * 0.98, s * 0.98)
      outerMat.opacity = clamped * 0.9
      coreMat.opacity = clamped * 0.95
      sparkMat.opacity = clamped * 0.95
      for (const sp of sparks) {
        sp.mesh.position.x += sp.vx * delta
        sp.mesh.position.y += sp.vy * delta
        sp.mesh.position.z += sp.vz * delta
      }
      return life > 0
    },
    () => {
      this.effectsGroup.remove(slashGroup)
      outerGeo.dispose()
      outerMat.dispose()
      coreGeo.dispose()
      coreMat.dispose()
      sparkMat.dispose()
    }
  )
}

  /**
   * Spawns a rising spiral of glowing particles and an expanding floor halo for buffs, marks, and heals.
   */
  public spawnBuffAura(gridX: number, gridZ: number, colorHex = 0xfbbf24) {
    const cx = gridX + 0.5
    const cz = gridZ + 0.5
    const cy = this.getElevationAt(gridX, gridZ)

    const ringGeo = this.getSharedVfxRingGeo()
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.position.set(cx, cy + 0.05, cz)
    ring.scale.set(0.52, 1, 0.52)
    this.effectsGroup.add(ring)

    const sparkGeo = this.getSharedVfxSparkGeo()
    const moteMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9, depthWrite: false })
    const motes: { mesh: THREE.Mesh; ang: number }[] = []
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(sparkGeo, moteMat)
      const baseAngle = (i / 10) * Math.PI * 2
      p.position.set(cx + Math.cos(baseAngle) * 0.38, cy + 0.1 + (i % 4) * 0.15, cz + Math.sin(baseAngle) * 0.38)
      p.scale.setScalar(0.85)
      this.effectsGroup.add(p)
      motes.push({ mesh: p, ang: baseAngle })
    }

    let life = 1.0
    this.addTimedEffect(
      (delta) => {
        life -= delta * 2.2
        const clamped = Math.max(0, life)
        const s = 0.52 * (0.9 + (1 - clamped) * 1.4)
        ring.scale.set(s, 1, s)
        ringMat.opacity = clamped * 0.85
        moteMat.opacity = clamped * 0.9
        for (const m of motes) {
          m.ang += delta * 6.0
          m.mesh.position.x = cx + Math.cos(m.ang) * 0.38
          m.mesh.position.z = cz + Math.sin(m.ang) * 0.38
          m.mesh.position.y += delta * 1.75
        }
        return life > 0
      },
      () => {
        this.effectsGroup.remove(ring)
        ringMat.dispose()
        for (const m of motes) this.effectsGroup.remove(m.mesh)
        moteMat.dispose()
      }
    )
  }

  // -------------------------------------------------------------
  // Animation Loop & Resize (60FPS Physics & Waypoints)
  // -------------------------------------------------------------
  private startLoop() {
    const animate = () => {
      this.animFrameId = requestAnimationFrame(animate)

      try {
        const now = performance.now()
        const rawDelta = Math.min(0.08, (now - this.lastFrameTime) / 1000)
        this.lastFrameTime = now
        const { simDelta } = this.hitStop.consumeDelta(rawDelta)
        const delta = simDelta
        this.elapsedSec += delta
        this.unitAnimator.update(delta)
        this.statusVfxManager.update(delta, this.elapsedSec)

        // Camera trauma shake runs smoothly at display refresh rate even during hit-stop
        const prevShake = this.lastShakeOffset.shakeIntensity
        this.lastShakeOffset = this.cameraTrauma.step(rawDelta, now * 0.001)
        if (this.lastShakeOffset.shakeIntensity > 0 || prevShake > 0) {
          this.updateCamera()
        }

        // Arrow keys camera panning
        if (this.activeArrowKeys.size > 0) {
          const panSpeed = Math.max(14, Math.min(38, this.camDistance * 1.1)) * rawDelta
          this._moveForward.set(-Math.sin(this.camAngle), 0, -Math.cos(this.camAngle))
          this._moveRight.set(Math.cos(this.camAngle), 0, -Math.sin(this.camAngle))

          let moveX = 0
          let moveZ = 0
          if (this.activeArrowKeys.has('ArrowUp')) moveZ += 1
          if (this.activeArrowKeys.has('ArrowDown')) moveZ -= 1
          if (this.activeArrowKeys.has('ArrowRight')) moveX += 1
          if (this.activeArrowKeys.has('ArrowLeft')) moveX -= 1

          if (moveX !== 0 || moveZ !== 0) {
            this._moveDir.set(0, 0, 0)
            if (moveZ !== 0) this._moveDir.addScaledVector(this._moveForward, moveZ)
            if (moveX !== 0) this._moveDir.addScaledVector(this._moveRight, moveX)
            this._moveDir.normalize().multiplyScalar(panSpeed)

            this.camTarget.add(this._moveDir)
            this.targetCamTarget.copy(this.camTarget)
            this.updateCamera()
          }
        }

        // 00. Establishing camera crane sweep when entering a brand-new zone
        if (this.activeCameraSweep) {
          const sw = this.activeCameraSweep
          sw.elapsed += rawDelta
          const rawT = Math.min(1, sw.elapsed / sw.duration)
          const eased = 1 - Math.pow(1 - rawT, 3)
          this.camTarget.lerpVectors(sw.startTarget, sw.endTarget, eased)
          this.targetCamTarget.copy(this.camTarget)
          this.camDistance = THREE.MathUtils.lerp(sw.startDist, sw.endDist, eased)
          this.targetCamDistance = this.camDistance
          this.camAngle = THREE.MathUtils.lerp(sw.startAngle, sw.endAngle, eased)
          this.camPitch = THREE.MathUtils.lerp(sw.startPitch, sw.endPitch, eased)
          this.updateCamera()
          if (rawT >= 1) {
            this.targetCamTarget.copy(sw.endTarget)
            this.targetCamDistance = sw.endDist
            this.activeCameraSweep = null
          }
        }

        // 0a. Smooth camera pan interpolation
        if (!this.activeCameraSweep && this.camTarget.distanceTo(this.targetCamTarget) > 0.02) {
          this.camTarget.lerp(this.targetCamTarget, 0.12)
          this.updateCamera()
        }

        // 0b. Smooth camera zoom interpolation
        if (!this.activeCameraSweep && Math.abs(this.targetCamDistance - this.camDistance) > 0.01) {
          this.camDistance += (this.targetCamDistance - this.camDistance) * 0.18
          this.updateCamera()
        }

        // 0c. Coalesced hover check (at most once per frame)
        if (this.hoverDirty) {
          this.hoverDirty = false
          this.checkHover()
        }

        // 1. Advance Active Waypoint Movements
        for (const [entityId, movement] of this.activeMovements) {
          const unitObj = this.getUnitObject(entityId)
          if (!unitObj) {
            this.activeMovements.delete(entityId)
            continue
          }

          const p0 = movement.path[movement.stepIndex]
          const p1 = movement.path[movement.stepIndex + 1]

          movement.t += delta * movement.speed

          const startX = p0.x + 0.5
          const startZ = p0.z + 0.5
          const endX = p1.x + 0.5
          const endZ = p1.z + 0.5

          const tClamped = Math.min(1, movement.t)
          unitObj.position.x = THREE.MathUtils.lerp(startX, endX, tClamped)
          unitObj.position.z = THREE.MathUtils.lerp(startZ, endZ, tClamped)

          // Walking hop/bob with 2.5D elevation interpolation
          const elev0 = this.getElevationAt(p0.x, p0.z)
          const elev1 = this.getElevationAt(p1.x, p1.z)
          const baseElevation = THREE.MathUtils.lerp(elev0, elev1, tClamped)
          unitObj.position.y = baseElevation + Math.sin(tClamped * Math.PI) * 0.12

          // Rotate to face walking step
          const targetAngle = Math.atan2(endX - startX, endZ - startZ)
          unitObj.rotation.y = THREE.MathUtils.lerp(unitObj.rotation.y, targetAngle, 0.25)

          if (movement.t >= 1) {
            movement.t = 0
            movement.stepIndex++
            this.callbacks.onFootstep?.(this.detectStepMaterial(p1.x, p1.z))

            if (movement.stepIndex >= movement.path.length - 1) {
              unitObj.position.set(endX, this.getElevationAt(p1.x, p1.z), endZ)
              const onComp = movement.onComplete
              this.activeMovements.delete(entityId)
              this.unitAnimator.playState(entityId, 'idle', 0.15)
              onComp?.()
            }
          }
        }

        // Smoothly update movement range ring to follow actively moving character
        if (this.rangeRingMesh && this.rangeRingTargetId) {
          const unit = this.getUnitObject(this.rangeRingTargetId)
          if (unit) {
            this.rangeRingMesh.position.x = unit.position.x
            this.rangeRingMesh.position.z = unit.position.z
          }
        }

        // Smoothly update starting vertex of preview path line to follow unit if moving
        if (this.pathLineMesh && this.pathLineStartEntityId && (this.pathLineMesh as THREE.Line).isLine) {
          const unit = this.getUnitObject(this.pathLineStartEntityId)
          if (unit) {
            const posAttr = (this.pathLineMesh as THREE.Line).geometry.attributes.position as THREE.BufferAttribute
            if (posAttr && posAttr.count >= 2) {
              posAttr.setXYZ(0, unit.position.x, 0.08, unit.position.z)
              posAttr.needsUpdate = true
            }
          }
        }

        // 2. Advance Active Melee Lunges
        for (const [id, lunge] of this.activeLunges) {
          const obj = this.getUnitObject(id)
          if (!obj) {
            this.activeLunges.delete(id)
            continue
          }

          lunge.progress += delta * 2.35

          if (lunge.progress <= 0.5) {
            const forwardT = lunge.progress * 2
            obj.position.lerpVectors(lunge.origPos, lunge.targetPos, Math.sin(forwardT * Math.PI * 0.5))
            obj.rotation.x = -Math.sin(forwardT * Math.PI * 0.5) * 0.20
          } else {
            if (!lunge.hitTriggered) {
              lunge.hitTriggered = true
              lunge.onHit?.()
            }
            const backT = (lunge.progress - 0.5) * 2
            obj.position.lerpVectors(lunge.targetPos, lunge.origPos, backT)
            obj.rotation.x = -Math.cos(backT * Math.PI * 0.5) * 0.20
          }

          if (lunge.progress >= 1.0) {
            obj.position.copy(lunge.origPos)
            obj.rotation.x = 0
            this.activeLunges.delete(id)
          }
        }

        // 3. Advance Active Ranged Projectiles
        const protectedSetLoop = this.getProtectedResources()
        for (let i = this.activeProjectiles.length - 1; i >= 0; i--) {
          const p = this.activeProjectiles[i]
          if (p.delay && p.delay > 0) {
            p.delay -= delta
            p.mesh.visible = p.delay <= 0
            continue
          }
          p.mesh.visible = true
          p.progress += delta * p.speed

          const t = Math.min(1, p.progress)
          p.mesh.position.lerpVectors(p.from, p.to, t)
          p.mesh.position.y = THREE.MathUtils.lerp(p.from.y, p.to.y, t) + Math.sin(t * Math.PI) * p.arcHeight

          // Tangent direction (reusing scratch Vector3)
          const nextT = Math.min(1, t + 0.05)
          this._tmpVecA.lerpVectors(p.from, p.to, nextT)
          this._tmpVecA.y = THREE.MathUtils.lerp(p.from.y, p.to.y, nextT) + Math.sin(nextT * Math.PI) * p.arcHeight
          p.mesh.lookAt(this._tmpVecA)

          if (p.kind === 'javelin' || p.kind === 'dagger') {
            p.mesh.rotateZ(delta * 16)
          } else if (p.kind === 'fireball' || p.kind === 'eldritch' || p.kind === 'chronos' || p.kind === 'lightning') {
            p.mesh.rotateZ(delta * 10)
            p.mesh.rotateX(delta * 8)
          }

          // Spawn luminous trail particle using shared SphereGeometry (zero per-frame geometry allocation or nested rAF)
          if (p.kind !== 'arrow' && p.kind !== 'javelin' && Math.random() < 0.65) {
            const tGeo =
              p.kind === 'fireball'
                ? this._trailGeoLarge || (this._trailGeoLarge = new THREE.SphereGeometry(0.09, 4, 4))
                : this._trailGeo || (this._trailGeo = new THREE.SphereGeometry(0.05, 4, 4))
            const tMat = new THREE.MeshBasicMaterial({
              color: TRAIL_COLORS[p.kind] ?? 0xf59e0b,
              transparent: true,
              opacity: 0.75,
            })
            const tMesh = new THREE.Mesh(tGeo, tMat)
            tMesh.position.copy(p.mesh.position)
            this.effectsGroup.add(tMesh)
            this.activeTrailDots.push({ mesh: tMesh, mat: tMat, life: 1.0 })
          }

          if (p.progress >= 1) {
            this.effectsGroup.remove(p.mesh)
            disposeObject3D(p.mesh, protectedSetLoop)
            this.spawnImpactBurst(p.to, p.kind)
            p.onHit?.()
            this.activeProjectiles.splice(i, 1)
          }
        }

        // Advance active spell trail dots in the main loop
        for (let i = this.activeTrailDots.length - 1; i >= 0; i--) {
          const td = this.activeTrailDots[i]
          td.life -= delta * 6.0
          if (td.life > 0) {
            td.mat.opacity = Math.max(0, td.life * 0.75)
          } else {
            this.effectsGroup.remove(td.mesh)
            td.mat.dispose()
            this.activeTrailDots.splice(i, 1)
          }
        }

        // Advance unified delta-timed visual effects (impacts, AoEs, pillars, meteors, buffs)
        for (let i = this.activeTimedEffects.length - 1; i >= 0; i--) {
          const fx = this.activeTimedEffects[i]
          if (!fx.update(delta)) {
            fx.dispose()
            this.activeTimedEffects.splice(i, 1)
          }
        }

        // Advance Active Hit Flashes (emissive restore)
        for (const [id, flash] of this.activeHitFlashes) {
          flash.remaining -= delta
          if (flash.remaining <= 0) {
            for (const entry of flash.entries) {
              const std = entry.mat as THREE.MeshStandardMaterial
              if (std.emissive) {
                std.emissive.copy(entry.origEmissive)
                std.emissiveIntensity = entry.origIntensity
              }
            }
            this.activeHitFlashes.delete(id)
          }
        }

        // Advance Active Knockback / Pull Slides (with parabolic drop arc)
        for (const [id, slide] of this.activeSlides) {
          const unitObj = this.getUnitObject(id)
          if (!unitObj) {
            this.activeSlides.delete(id)
            continue
          }
          slide.progress += delta / slide.duration
          const t = Math.min(1, slide.progress)
          const eased = 1 - Math.pow(1 - t, 2)
          unitObj.position.lerpVectors(slide.from, slide.to, eased)
          if (slide.arcHeight && slide.arcHeight > 0) {
            unitObj.position.y += 4 * t * (1 - t) * slide.arcHeight
          }
          if (slide.chasmFall) {
            unitObj.rotation.x = t * 1.4
          }
          if (this.rangeRingMesh && this.rangeRingTargetId === id) {
            this.rangeRingMesh.position.x = unitObj.position.x
            this.rangeRingMesh.position.z = unitObj.position.z
          }
          if (slide.progress >= 1) {
            unitObj.position.copy(slide.to)
            unitObj.rotation.x = 0
            if (slide.arcHeight && slide.arcHeight > 0.3 && !slide.chasmFall) {
              this.spawnLandingImpact(slide.to.x, slide.to.y, slide.to.z)
            }
            const done = slide.onComplete
            this.activeSlides.delete(id)
            done?.()
          }
        }

        // 4. Advance Active Damage Flinches
        for (const [id, flinch] of this.activeFlinches) {
          const obj = this.getUnitObject(id)
          if (!obj) {
            this.activeFlinches.delete(id)
            continue
          }

          flinch.progress += delta * 6.5
          this._tmpVecB.copy(flinch.origPos).add(flinch.flinchVec)
          if (flinch.progress <= 0.4) {
            const recoilT = flinch.progress / 0.4
            obj.position.lerpVectors(flinch.origPos, this._tmpVecB, recoilT)
            obj.rotation.z = Math.sin(recoilT * Math.PI) * 0.12
          } else {
            const returnT = (flinch.progress - 0.4) / 0.6
            obj.position.lerpVectors(this._tmpVecB, flinch.origPos, returnT)
            obj.rotation.z = Math.sin((1 - returnT) * Math.PI) * 0.12
          }

          if (flinch.progress >= 1) {
            obj.position.copy(flinch.origPos)
            obj.rotation.z = 0
            this.activeFlinches.delete(id)
          }
        }

        // 4b. Advance Active Jumps (Parabolic Ballistic Leap)
        for (const [entityId, jump] of this.activeJumps) {
          const unitObj = this.getUnitObject(entityId)
          if (!unitObj) {
            this.activeJumps.delete(entityId)
            continue
          }

          jump.progress += delta / jump.duration
          const t = Math.min(1, jump.progress)

          // Parabolic trajectory interpolation
          const currentX = THREE.MathUtils.lerp(jump.from.x, jump.to.x, t)
          const currentZ = THREE.MathUtils.lerp(jump.from.z, jump.to.z, t)
          const baseElev = THREE.MathUtils.lerp(jump.from.y, jump.to.y, t)
          const currentY = baseElev + 4 * t * (1 - t) * jump.arcHeight

          unitObj.position.set(currentX, currentY, currentZ)

          // Rotate to face jump direction
          const dx = jump.to.x - jump.from.x
          const dz = jump.to.z - jump.from.z
          if (Math.hypot(dx, dz) > 0.01) {
            const jumpAngle = Math.atan2(dx, dz)
            unitObj.rotation.y = jumpAngle
          }

          // Mid-air pitch tilt: forward during ascent, leveling, leaning back for landing
          const pitchAngle = Math.sin((t - 0.5) * Math.PI) * 0.28
          unitObj.rotation.x = pitchAngle

          // Squash & stretch: stretch vertically during ascent, squash on landing
          const stretch = 1.0 + Math.sin(t * Math.PI) * 0.18
          const squashX = 1.0 / Math.sqrt(stretch)
          unitObj.scale.set(squashX, stretch, squashX)

          // Track movement range ring to follow jumping unit
          if (this.rangeRingMesh && this.rangeRingTargetId === entityId) {
            this.rangeRingMesh.position.x = currentX
            this.rangeRingMesh.position.z = currentZ
          }

          if (jump.progress >= 1.0) {
            unitObj.position.copy(jump.to)
            unitObj.rotation.x = 0
            unitObj.scale.set(1.18, 0.78, 1.18) // landing impact squash

            this.spawnLandingImpact(jump.to.x, jump.to.y, jump.to.z)

            let squashRemaining = 0.15
            this.addTimedEffect(
              (sd) => {
                squashRemaining -= sd
                if (squashRemaining <= 0) {
                  const u = this.getUnitObject(entityId)
                  if (u) u.scale.set(1, 1, 1)
                  return false
                }
                return true
              },
              () => {
                const u = this.getUnitObject(entityId)
                if (u) u.scale.set(1, 1, 1)
              }
            )

            const onDone = jump.onComplete
            this.activeJumps.delete(entityId)
            onDone?.()
          }
        }

        // 5. Idle breathing bob & smooth lerp on stationary miniatures
        const nowSec = now * 0.002
        for (let i = 0; i < this.unitGroup.children.length; i++) {
          const child = this.unitGroup.children[i]
          const entityId = child.userData?.entityId
          if (!entityId) continue

          const modelRoot =
            (child.userData.modelRootRef as THREE.Object3D | undefined) ||
            (child.userData.modelRootRef = child.getObjectByName('modelRoot'))
          const hasRig = Boolean(modelRoot?.userData?.hasSkeletalRig)

          const isBusy =
            this.activeMovements.has(entityId) ||
            this.activeLunges.has(entityId) ||
            this.activeFlinches.has(entityId) ||
            this.activeJumps.has(entityId) ||
            this.activeSlides.has(entityId)
          if (!isBusy) {
            // Smooth position track if game state moved
            const ent = this.entitiesMap[entityId]
            if (ent) {
              const tx = ent.x + 0.5
              const tz = ent.z + 0.5
              const ty = this.getElevationAt(ent.x, ent.z)
              child.position.x += (tx - child.position.x) * 0.15
              child.position.z += (tz - child.position.z) * 0.15
              // Subtle multi-frequency drift for legacy unrigged fallback tokens (rigged units stay grounded)
              const subtleDrift = Math.sin(nowSec * 0.95 + i * 1.7) * 0.004 + Math.sin(nowSec * 0.43 + i * 3.1) * 0.002
              child.position.y = hasRig ? ty : ty + subtleDrift
            } else {
              const subtleDrift = Math.sin(nowSec * 0.95 + i * 1.7) * 0.004 + Math.sin(nowSec * 0.43 + i * 3.1) * 0.002
              child.position.y = hasRig ? 0 : subtleDrift
            }
          }

          // Rotate and gently pulse compact selection halo
          const halo =
            (child.userData.haloRef as THREE.Object3D | undefined) ||
            (child.userData.haloRef = child.getObjectByName('halo'))
          if (halo && halo.visible) {
            halo.rotation.z += 0.018
            const pulse = 1 + Math.sin(nowSec * 3.0 + i) * 0.03
            halo.scale.set(pulse, pulse, 1)
          }

          // Animate pulsating stealth shadow aura (check cached ref before searching)
          const stealthAura = child.userData.stealthAuraRef as THREE.Mesh | null | undefined
          if (stealthAura) {
            stealthAura.rotation.z += 0.028
            const auraMat = stealthAura.material as THREE.MeshBasicMaterial
            if (auraMat) {
              auraMat.opacity = 0.35 + Math.sin(now * 0.005) * 0.2
            }
          }
        }

        // 6. Seamless ground mist drift shader time update
        if (this.groundMistUniforms) {
          this.groundMistUniforms.uTime.value = this.elapsedSec
        }

        // 7. Procedural Sky Dome, Volumetric God-Rays, Hero Horizon Landmarks & Dynamic Weather
        this.atmosphereBuilder.update(delta, this.elapsedSec, this.camera.position, this.lightingRig)

        // 8. Animated GLSL surfaces, foliage wind sway, interactables & tactical overlays
        this.surfaceBuilder.update(this.elapsedSec)
        this.terrainBuilder.update(this.elapsedSec)
        this.propInstancer.update(this.elapsedSec)
        this.interactableAnimator.update(delta, this.elapsedSec)
        for (const child of this.beamGroup.children) {
          if (child.userData.isBeamGlow && child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
            child.material.opacity = 0.38 + 0.16 * Math.sin(this.elapsedSec * 5.2)
          }
        }
        for (const grp of this.exitGroup.children) {
          for (const sub of grp.children) {
            if (sub.userData.isLockSigil) {
              sub.rotation.y = this.elapsedSec * 1.6
            }
          }
        }
        for (const rotor of this.spinningTurbines) {
          rotor.rotation.z = this.elapsedSec * 3.4
        }
        if (this.rangeRingUniforms) this.rangeRingUniforms.uTime.value = this.elapsedSec
        if (this.targetingRingUniforms) this.targetingRingUniforms.uTime.value = this.elapsedSec
        if (this.aoeUniforms) this.aoeUniforms.uTime.value = this.elapsedSec
        if (this.pathRibbonUniforms) this.pathRibbonUniforms.uTime.value = this.elapsedSec

        // 9. Living point lights: Multi-harmonic torchlight oscillator & crystal pulse
        this.lightingRig.update(this.elapsedSec)

        // 7. Update floating combat texts with impact spring-pop curve
        for (let i = this.floaters.length - 1; i >= 0; i--) {
          const f = this.floaters[i]
          f.sprite.position.add(f.velocity)
          f.life -= 0.018
          const age = 1.0 - f.life / f.maxLife
          const pop = age < 0.16 ? 0.72 + (age / 0.16) * (f.isCrit ? 0.62 : 0.42) : Math.max(1.0, (f.isCrit ? 1.34 : 1.14) - (age - 0.16) * 0.5)
          f.sprite.scale.set(f.baseWidth * pop, f.baseHeight * pop, 1)
          f.sprite.material.opacity = Math.max(0, Math.min(1, (f.life / f.maxLife) * 1.25))
          if (f.life <= 0) {
            this.scene.remove(f.sprite)
            f.sprite.material.map?.dispose()
            f.sprite.material.dispose()
            this.floaters.splice(i, 1)
          }
        }

        // 7b. Update 3D floating companion speech bubbles
        for (const [eid, sb] of this.activeSpeechBubbles.entries()) {
          sb.remaining -= rawDelta
          const uObj = this.getUnitObject(eid)
          if (uObj) {
            sb.sprite.position.set(uObj.position.x, uObj.position.y + 2.55, uObj.position.z)
          }
          sb.sprite.material.opacity = sb.remaining < 0.8 ? Math.max(0, sb.remaining / 0.8) : 1.0
          if (sb.remaining <= 0) {
            this.scene.remove(sb.sprite)
            sb.sprite.material.map?.dispose()
            sb.sprite.material.dispose()
            this.activeSpeechBubbles.delete(eid)
          }
        }

        const adapt = this.fpsGuardrail.recordFrame(delta, now, this.graphicsConfig)
        if (adapt) {
          const saved = saveGraphicsConfig(adapt.nextConfig)
          this.callbacks.onFpsAdapt?.(adapt.notice, saved)
        }

        // Refresh shadow maps immediately on active motion/edits, and at ~22Hz when idle for subtle animated breathing
        const hasActiveShadowMotion =
          this.activeMovements.size > 0 ||
          this.activeLunges.size > 0 ||
          this.activeFlinches.size > 0 ||
          this.activeJumps.size > 0 ||
          this.activeSlides.size > 0 ||
          this.activeProjectiles.length > 0 ||
          this.activeTimedEffects.length > 0 ||
          this.interactableAnimator.hasActiveTweens()
        if (this.shadowsDirty || hasActiveShadowMotion || now - this.lastShadowRenderMs >= 45) {
          this.renderer.shadowMap.needsUpdate = true
          this.shadowsDirty = false
          this.lastShadowRenderMs = now
        }

        this.postProcessing.render(this.camDistance)
      } catch (renderErr) {
        console.error('[WorldRenderer Animation Error]:', renderErr)
      }
    }
    animate()
  }

  public resize(width: number, height: number) {
    if (!width || !height || width <= 0 || height <= 0) return
    this.cachedDomRect = null
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
    this.postProcessing.setSize(width, height)
  }

  public destroy() {
    cancelAnimationFrame(this.animFrameId)
    this.resizeObserver?.disconnect()
    if (this.onKeyDownHandler) window.removeEventListener('keydown', this.onKeyDownHandler)
    if (this.onKeyUpHandler) window.removeEventListener('keyup', this.onKeyUpHandler)
    if (this.onWindowBlurHandler) window.removeEventListener('blur', this.onWindowBlurHandler)
    if (this.onWindowScrollHandler) {
      window.removeEventListener('scroll', this.onWindowScrollHandler, true)
      window.removeEventListener('resize', this.onWindowScrollHandler)
    }
    this.unsubscribeGraphics?.()
    this.activeTrailDots = []
    this.clearDynamicScene()
    this._trailGeo?.dispose()
    this._trailGeoLarge?.dispose()
    this._vfxSphereGeo?.dispose()
    this._vfxRingGeo?.dispose()
    this._vfxSparkGeo?.dispose()
    this._trailGeo = undefined
    this._trailGeoLarge = undefined
    this._vfxSphereGeo = undefined
    this._vfxRingGeo = undefined
    this._vfxSparkGeo = undefined
    const protectedSet = this.getProtectedResources()
    clearGroupAndDispose(this.unitGroup, protectedSet)
    clearGroupAndDispose(this.markerGroup, protectedSet)
    clearGroupAndDispose(this.effectsGroup, protectedSet)
    for (const f of this.floaters) {
      this.scene.remove(f.sprite)
      f.sprite.material.map?.dispose()
      f.sprite.material.dispose()
    }
    this.floaters = []
    this.postProcessing.dispose()
    this.atmosphereBuilder.dispose(this.scene)
    this.lightingRig.dispose()
    this.materialLibrary.dispose()
    this.propInstancer.dispose()
    this.interactableAnimator.dispose()
    this.unitAnimator.dispose()
    this.statusVfxManager.dispose()
    this.scene.remove(this.combatDecalPool.group)
    this.combatDecalPool.dispose()
    this.assetLoader.dispose()
    this.renderer.dispose()
    this.container.innerHTML = ''
  }
}

