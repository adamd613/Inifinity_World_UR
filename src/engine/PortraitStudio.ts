import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Entity } from '../../shared/types'
import { defaultAppearanceFor } from '../../shared/rules'
import { AssetLoader } from './AssetLoader'
import { CharacterAssembler } from './CharacterAssembler'
import { disposeObject3D } from './disposeUtils'
import { UnitAnimator } from './UnitAnimator'

const PORTRAIT_PX = 192
const MAX_CACHE_ENTRIES = 64

class PortraitStudioSingleton {
  private renderer: THREE.WebGLRenderer | null = null
  private scene: THREE.Scene | null = null
  private camera: THREE.PerspectiveCamera | null = null
  private assetLoader: AssetLoader | null = null
  private assembler: CharacterAssembler | null = null
  private pmremGenerator: THREE.PMREMGenerator | null = null
  private envRT: THREE.WebGLRenderTarget | null = null
  private animator = new UnitAnimator()
  private cache = new Map<string, string>()
  private inflight = new Map<string, Promise<string | null>>()
  private renderQueue: Promise<unknown> = Promise.resolve()
  private webglDisabled = false

  private ensureContext(): boolean {
    if (this.webglDisabled) return false
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      this.webglDisabled = true
      return false
    }
    if (this.renderer && this.scene && this.camera && this.assembler && this.assetLoader) {
      return true
    }

    try {
      const canvas = document.createElement('canvas')
      canvas.width = PORTRAIT_PX
      canvas.height = PORTRAIT_PX
      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'default',
      })
      renderer.setSize(PORTRAIT_PX, PORTRAIT_PX, false)
      renderer.setPixelRatio(1)
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.22

      const scene = new THREE.Scene()
      scene.background = new THREE.Color(0x0b0e16)
      const pmremGenerator = new THREE.PMREMGenerator(renderer)
      const roomEnv = new RoomEnvironment()
      const envRT = pmremGenerator.fromScene(roomEnv, 0.04)
      roomEnv.dispose()
      scene.environment = envRT.texture
      if ('environmentIntensity' in scene) {
        (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.72
      }

      const camera = new THREE.PerspectiveCamera(28, 1, 0.08, 25)

      // BG3 Three-Point Dramatic Chiaroscuro Portrait Lighting
      const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x1e1b24, 1.05)
      scene.add(hemi)

      const keyLight = new THREE.DirectionalLight(0xffd7a8, 2.55)
      keyLight.position.set(1.6, 2.2, 2.4)
      scene.add(keyLight)

      const rimLight = new THREE.DirectionalLight(0x60a5fa, 1.85)
      rimLight.position.set(-1.9, 1.7, -1.8)
      scene.add(rimLight)

      const fillLight = new THREE.DirectionalLight(0xfde68a, 0.65)
      fillLight.position.set(-1.1, 0.9, 1.9)
      scene.add(fillLight)

      const assetLoader = new AssetLoader()
      assetLoader.initWithRenderer(renderer)

      this.renderer = renderer
      this.scene = scene
      this.camera = camera
      this.pmremGenerator = pmremGenerator
      this.envRT = envRT
      this.assetLoader = assetLoader
      this.assembler = new CharacterAssembler(assetLoader)
      return true
    } catch {
      this.webglDisabled = true
      return false
    }
  }

  public getCacheKey(entity: Partial<Entity>, isDead = false): string {
    const app = entity.appearance ?? defaultAppearanceFor(entity.archetype || 'vanguard')
    const keyObj = {
      faction: entity.faction || 'party',
      race: entity.race || 'human',
      arch: entity.archetype || 'vanguard',
      tmpl: entity.template || '',
      role: entity.role || '',
      color: entity.color || '',
      boss: Boolean(entity.isBoss),
      dead: Boolean(isDead || (entity.hp !== undefined && entity.hp <= 0)),
      mh: entity.equipment?.mainHand?.weaponStyle || '',
      hd: entity.equipment?.head?.headgearType || '',
      app: {
        skin: app.skin,
        hair: app.hair,
        cloth: app.cloth,
        accent: app.accent,
        hg: app.headgear,
        bt: app.bodyType,
        bf: app.bodyFrame || '',
        pr: entity.pronouns || '',
        hs: app.hairStyle,
        fh: app.facialHair || '',
        ec: app.eyeColor || '',
        fm: app.faceMark || '',
        ws: app.weaponStyle,
        at: app.armorTheme,
        bs: app.backStyle,
      },
    }
    return JSON.stringify(keyObj)
  }

  public getCached(key: string): string | null {
    return this.cache.get(key) ?? null
  }

  public requestBustPortrait(entity: Partial<Entity>, isDead = false): Promise<string | null> {
    const key = this.getCacheKey(entity, isDead)
    const cached = this.cache.get(key)
    if (cached) return Promise.resolve(cached)

    const existing = this.inflight.get(key)
    if (existing) return existing

    const job = (this.renderQueue = this.renderQueue
      .then(() => this.renderSingleBust(entity, isDead, key))
      .catch(() => null))

    const wrapped = job.finally(() => {
      this.inflight.delete(key)
    })
    this.inflight.set(key, wrapped)
    return wrapped
  }

  private async renderSingleBust(
    entity: Partial<Entity>,
    isDead: boolean,
    cacheKey: string,
  ): Promise<string | null> {
    if (this.cache.has(cacheKey)) return this.cache.get(cacheKey)!
    if (!this.ensureContext() || !this.renderer || !this.scene || !this.camera || !this.assembler || !this.assetLoader) {
      return null
    }

    const dead = Boolean(isDead || (entity.hp !== undefined && entity.hp <= 0))
    const synthEntity: Entity = {
      id: entity.id || 'portrait-preview',
      name: entity.name || 'Hero',
      faction: entity.faction || 'party',
      x: 0,
      z: 0,
      hp: dead ? 0 : (entity.hp ?? 20),
      maxHp: Math.max(1, entity.maxHp ?? 20),
      defense: entity.defense ?? 12,
      speed: entity.speed ?? 6,
      archetype: entity.archetype,
      race: entity.race,
      template: entity.template,
      role: entity.role,
      color: entity.color || '#2e86de',
      attributes: entity.attributes || { might: 10, agility: 10, resilience: 10, intellect: 10, awareness: 10, presence: 10 },
      abilities: entity.abilities || [],
      conditions: entity.conditions || [],
      level: entity.level ?? 1,
      xp: entity.xp ?? 0,
      isNpc: entity.isNpc,
      isBoss: entity.isBoss,
      equipment: entity.equipment,
      appearance: entity.appearance ?? defaultAppearanceFor(entity.archetype || 'vanguard'),
    }

    const assembled = await this.assembler.assembleUnit(synthEntity, { includePlinthOffset: false })
    if (!assembled) return null

    const unitRoot = assembled.root
    this.scene.add(unitRoot)

    try {
      // Sample idle pose frame slightly into breathing cycle for natural posture
      if (assembled.animations.length > 0) {
        this.animator.registerUnit('__portrait__', unitRoot, assembled.animations, 'idle')
        this.animator.update(0.08)
        this.animator.unregisterUnit('__portrait__')
      }

      unitRoot.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(unitRoot)
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())

      const isHumanoid = assembled.spec.kind === 'humanoid'
      const focusY = isHumanoid
        ? box.min.y + size.y * 0.72
        : center.y + size.y * 0.08
      const framingSpan = isHumanoid ? Math.max(0.42, size.y * 0.42) : Math.max(0.55, Math.max(size.x, size.y, size.z) * 0.92)
      const dist = Math.max(0.75, framingSpan * 2.15)

      this.scene.background = new THREE.Color(
        dead ? 0x160a0d : synthEntity.faction === 'enemy' ? 0x190b0f : 0x0d1320,
      )
      this.camera.position.set(dist * 0.28, focusY + framingSpan * 0.14, dist)
      this.camera.lookAt(0, focusY, 0)
      this.renderer.toneMappingExposure = dead ? 0.75 : 1.22
      this.renderer.render(this.scene, this.camera)

      const dataUrl = this.renderer.domElement.toDataURL('image/png')
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value
        if (oldestKey !== undefined) this.cache.delete(oldestKey)
      }
      this.cache.set(cacheKey, dataUrl)
      return dataUrl
    } catch {
      return null
    } finally {
      this.scene.remove(unitRoot)
      disposeObject3D(unitRoot, this.assetLoader.getProtectedResources())
    }
  }

  public dispose(): void {
    this.animator.dispose()
    this.cache.clear()
    this.inflight.clear()
    this.assetLoader?.dispose()
    this.envRT?.dispose()
    this.pmremGenerator?.dispose()
    this.renderer?.dispose()
    this.renderer = null
    this.scene = null
    this.camera = null
    this.pmremGenerator = null
    this.envRT = null
    this.assetLoader = null
    this.assembler = null
  }
}

export const portraitStudio = new PortraitStudioSingleton()

