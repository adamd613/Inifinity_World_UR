import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { disposeObject3D } from './disposeUtils'

export interface AssetManifest {
  version: number
  overrides?: Record<string, string>
  packs?: {
    characters?: Record<string, string>
    creatures?: Record<string, string>
    weapons?: Record<string, string>
    props?: Record<string, string>
  }
}

export interface LoadedGlbInstance {
  scene: THREE.Object3D
  animations: THREE.AnimationClip[]
}

/**
 * Shared GLTF/GLB asset loader pre-configured with self-hosted Draco and KTX2/Basis
 * WASM decoders served cleanly from `public/draco/` and `public/basis/` on Vercel.
 */
export class AssetLoader {
  private gltfLoader = new GLTFLoader()
  private dracoLoader = new DRACOLoader()
  private ktx2Loader = new KTX2Loader()
  private initializedRenderer = false
  private gltfCache = new Map<string, Promise<GLTF>>()
  private loadedScenes: THREE.Object3D[] = []
  private manifestPromise: Promise<AssetManifest | null> | null = null
  private protectedResources = new Set<unknown>()

  constructor() {
    this.dracoLoader.setDecoderPath('/draco/')
    this.dracoLoader.setDecoderConfig({ type: 'wasm' })
    this.gltfLoader.setDRACOLoader(this.dracoLoader)

    this.ktx2Loader.setTranscoderPath('/basis/')
  }

  public initWithRenderer(renderer: THREE.WebGLRenderer): void {
    if (this.initializedRenderer) return
    this.initializedRenderer = true
    try {
      this.ktx2Loader.detectSupport(renderer)
      this.gltfLoader.setKTX2Loader(this.ktx2Loader)
    } catch (err) {
      console.warn('[AssetLoader] KTX2 support detection skipped:', err)
    }
  }

  public getProtectedResources(): ReadonlySet<unknown> {
    return this.protectedResources
  }

  public async loadManifest(): Promise<AssetManifest | null> {
    if (!this.manifestPromise) {
      this.manifestPromise = fetch('/assets/manifest.json')
        .then(async (res) => (res.ok ? ((await res.json()) as AssetManifest) : null))
        .catch(() => null)
    }
    return this.manifestPromise
  }

  /**
   * Resolves any custom drop-in override in `public/assets/overrides/` before checking standard packs.
   */
  public async resolveAssetUrl(category: 'characters' | 'creatures' | 'weapons' | 'props', key: string): Promise<string | null> {
    const manifest = await this.loadManifest()
    if (!manifest) return null
    const overrideUrl = manifest.overrides?.[`${category}:${key}`] || manifest.overrides?.[key]
    if (overrideUrl) return overrideUrl
    return manifest.packs?.[category]?.[key] ?? null
  }

  /**
   * Resolves the first matching override URL from an ordered list of keys in `manifest.overrides`.
   */
  public async resolveOverrideUrl(keys: string[]): Promise<string | null> {
    const manifest = await this.loadManifest()
    if (!manifest?.overrides) return null
    for (const k of keys) {
      const hit = manifest.overrides[k]
      if (hit) return hit
    }
    return null
  }

  public loadGLB(url: string): Promise<GLTF> {
    const existing = this.gltfCache.get(url)
    if (existing) return existing

    const promise = new Promise<GLTF>((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          gltf.scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh
            if (mesh.isMesh) {
              mesh.castShadow = true
              mesh.receiveShadow = true
              this.protectedResources.add(mesh.geometry)
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
              for (const m of mats) {
                if (!m) continue
                this.protectedResources.add(m)
              }
            }
          })
          this.loadedScenes.push(gltf.scene)
          resolve(gltf)
        },
        undefined,
        (err) => {
          this.gltfCache.delete(url)
          reject(err)
        }
      )
    })

    this.gltfCache.set(url, promise)
    return promise
  }

  public async instantiateGLB(url: string): Promise<LoadedGlbInstance> {
    const gltf = await this.loadGLB(url)
    const cloned = SkeletonUtils.clone(gltf.scene)
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (mesh.isMesh) {
        mesh.castShadow = true
        mesh.receiveShadow = true
      }
    })
    return {
      scene: cloned,
      animations: gltf.animations || [],
    }
  }

  public dispose(): void {
    this.dracoLoader.dispose()
    this.ktx2Loader.dispose()
    this.gltfCache.clear()
    this.protectedResources.clear()
    for (const s of this.loadedScenes) {
      disposeObject3D(s)
    }
    this.loadedScenes = []
    this.manifestPromise = null
  }
}
