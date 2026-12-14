import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  FpsGuardrail,
  SHADOW_MAP_SIZES,
  classifyGpuRenderer,
  getPresetConfig,
  probeHardwareCapabilities,
  type GraphicsConfig,
} from '../src/engine/GraphicsSettings'
import { clearGroupAndDispose, disposeObject3D, markSharedAsset } from '../src/engine/disposeUtils'
import { PostProcessingPipeline } from '../src/engine/PostProcessingPipeline'

console.log('Running Adaptive Graphics & GPU Disposal Tests...')

// 1. Hardware GPU Classification
{
  const rtx = classifyGpuRenderer({
    gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    maxTextureSize: 16384,
    hardwareConcurrency: 16,
    deviceMemoryGb: 32,
  })
  assert.equal(rtx.gpuClass, 'discrete_high')
  assert.equal(rtx.recommendedTier, 'ps5_ultra')

  const radeon = classifyGpuRenderer({
    gpuRenderer: 'ANGLE (AMD, AMD Radeon RX 7800 XT, OpenGL 4.6)',
    maxTextureSize: 16384,
    hardwareConcurrency: 12,
  })
  assert.equal(radeon.gpuClass, 'discrete_high')
  assert.equal(radeon.recommendedTier, 'ps5_ultra')

  const m3Max = classifyGpuRenderer({
    gpuRenderer: 'Apple M3 Max',
    maxTextureSize: 16384,
    hardwareConcurrency: 14,
  })
  assert.equal(m3Max.gpuClass, 'discrete_high')
  assert.equal(m3Max.recommendedTier, 'ps5_ultra')

  const m2Base = classifyGpuRenderer({
    gpuRenderer: 'Apple M2',
    maxTextureSize: 16384,
    hardwareConcurrency: 8,
  })
  assert.equal(m2Base.gpuClass, 'apple_or_mid_igpu')
  assert.equal(m2Base.recommendedTier, 'high')

  const safariMaskedApple = classifyGpuRenderer({
    gpuRenderer: 'Apple GPU',
    maxTextureSize: 16384,
    hardwareConcurrency: 8,
    isMobile: false,
  })
  assert.equal(safariMaskedApple.gpuClass, 'apple_or_mid_igpu')
  assert.equal(safariMaskedApple.recommendedTier, 'high')

  const rtx3050 = classifyGpuRenderer({
    gpuRenderer: 'NVIDIA GeForce RTX 3050 Laptop GPU',
    maxTextureSize: 16384,
    hardwareConcurrency: 8,
  })
  assert.equal(rtx3050.recommendedTier, 'high')

  const intelUhd = classifyGpuRenderer({
    gpuRenderer: 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11)',
    maxTextureSize: 8192,
    hardwareConcurrency: 8,
  })
  assert.equal(intelUhd.gpuClass, 'integrated_low')
  assert.equal(intelUhd.recommendedTier, 'balanced')

  const weakIgpu = classifyGpuRenderer({
    gpuRenderer: 'Intel(R) HD Graphics 4000',
    maxTextureSize: 4096,
    hardwareConcurrency: 2,
  })
  assert.equal(weakIgpu.recommendedTier, 'performance')

  const flagshipMobile = classifyGpuRenderer({
    gpuRenderer: 'Adreno (TM) 750',
    isMobile: true,
    hardwareConcurrency: 8,
  })
  assert.equal(flagshipMobile.gpuClass, 'mobile')
  assert.equal(flagshipMobile.recommendedTier, 'balanced')

  const budgetMobile = classifyGpuRenderer({
    gpuRenderer: 'Mali-G68 MC4',
    isMobile: true,
  })
  assert.equal(budgetMobile.gpuClass, 'mobile')
  assert.equal(budgetMobile.recommendedTier, 'performance')

  const swiftshader = classifyGpuRenderer({
    gpuRenderer: 'Google SwiftShader (Vulkan)',
  })
  assert.equal(swiftshader.gpuClass, 'software')
  assert.equal(swiftshader.recommendedTier, 'performance')

  const noWebgl2 = classifyGpuRenderer({
    gpuRenderer: 'NVIDIA GeForce RTX 4090',
    supportsWebGL2: false,
  })
  assert.equal(noWebgl2.recommendedTier, 'performance')

  const lowRam = classifyGpuRenderer({
    gpuRenderer: 'NVIDIA GeForce RTX 4070',
    deviceMemoryGb: 2,
  })
  assert.equal(lowRam.recommendedTier, 'performance')

  const maskedStrongDesktop = classifyGpuRenderer({
    gpuRenderer: 'Masked WebGL GPU',
    maxTextureSize: 16384,
    hardwareConcurrency: 12,
    deviceMemoryGb: 16,
  })
  assert.equal(maskedStrongDesktop.recommendedTier, 'high')
}

// 2. Preset Integrity & Shadow Resolution Mapping
{
  const ultra = getPresetConfig('ps5_ultra')
  assert.equal(ultra.useComposer, true)
  assert.equal(ultra.gtao, 'full')
  assert.equal(ultra.bokehDof, true)
  assert.equal(ultra.bloom, true)
  assert.equal(ultra.shadowQuality, 'ultra')
  assert.equal(ultra.pbrTextureSize, 1024)
  assert.equal(ultra.maxDpr, 2.0)

  const perf = getPresetConfig('performance')
  assert.equal(perf.useComposer, false)
  assert.equal(perf.gtao, 'off')
  assert.equal(perf.bloom, false)
  assert.equal(perf.bokehDof, false)
  assert.equal(perf.shadowQuality, 'low')
  assert.equal(perf.maxDpr, 1.0)

  assert.equal(SHADOW_MAP_SIZES.ultra, 4096)
  assert.equal(SHADOW_MAP_SIZES.high, 2048)
  assert.equal(SHADOW_MAP_SIZES.medium, 1024)
  assert.equal(SHADOW_MAP_SIZES.low, 512)
}

// 3. Headless Node Hardware Probe Safety
{
  const headlessProbe = probeHardwareCapabilities()
  assert.equal(headlessProbe.supportsWebGL2, false)
  assert.equal(headlessProbe.recommendedTier, 'balanced')
}

// 4. FpsGuardrail Warmup, Tab Spike Rejection, Hysteresis, & Cooldown Ladder
{
  const guardrail = new FpsGuardrail(
    { lowFpsThreshold: 27, sustainedLowMs: 1000, warmupMs: 2000, cooldownMs: 3000 },
    0
  )
  let cfg: GraphicsConfig = getPresetConfig('ps5_ultra')

  // Warmup period (< 2000ms): even severe 20 FPS does NOT trigger adaptation
  let now = 0
  for (let i = 0; i < 35; i++) {
    now += 50
    const res = guardrail.recordFrame(0.05, now, cfg)
    assert.equal(res, null, 'Expected null during warmup period')
  }

  // Tab resume spike (> 250ms) should be ignored
  assert.equal(guardrail.recordFrame(0.6, now + 600, cfg), null)

  // With autoAdaptOnLag disabled, sustained 20 FPS never adapts
  const disabledCfg: GraphicsConfig = { ...cfg, autoAdaptOnLag: false }
  assert.equal(guardrail.recordFrame(0.05, now + 50, disabledCfg), null)

  // Brief healthy 60 FPS frames keep EMA above threshold
  for (let i = 0; i < 60; i++) {
    now += 16
    assert.equal(guardrail.recordFrame(0.016, now, cfg), null)
  }

  // Sustained 18 FPS (~55ms/frame) after warmup should trigger ordered step-downs with cooldown enforcement
  const observedSteps: GraphicsConfig[] = []
  for (let i = 0; i < 650; i++) {
    now += 55
    const adapt = guardrail.recordFrame(0.055, now, cfg)
    if (adapt) {
      observedSteps.push(adapt.nextConfig)
      cfg = adapt.nextConfig
    }
  }

  assert.ok(observedSteps.length >= 4, `Expected multi-step adaptation ladder, got ${observedSteps.length}`)
  assert.equal(observedSteps[0].bokehDof, false, 'Step 1 should disable expensive Bokeh DoF first')
  assert.equal(observedSteps[1].gtao, 'half', 'Step 2 should lower GTAO to half resolution')
  assert.equal(cfg.useComposer, false, 'Final guardrail step should fall back cleanly to Performance mode')
  assert.equal(cfg.tier, 'performance')
}

// 5. GPU Disposal & Shared Cache Protection
{
  const group = new THREE.Group()
  let ownedGeoDisposed = 0
  let ownedMatDisposed = 0
  let ownedTexDisposed = 0
  let sharedMatDisposed = 0
  let protectedTexDisposed = 0

  const ownedGeo = new THREE.BoxGeometry(1, 1, 1)
  ownedGeo.addEventListener('dispose', () => {
    ownedGeoDisposed += 1
  })
  const ownedTex = new THREE.DataTexture(new Uint8Array(16), 2, 2)
  ownedTex.addEventListener('dispose', () => {
    ownedTexDisposed += 1
  })
  const ownedMat = new THREE.MeshStandardMaterial({ map: ownedTex })
  ownedMat.addEventListener('dispose', () => {
    ownedMatDisposed += 1
  })
  const ownedMesh = new THREE.Mesh(ownedGeo, ownedMat)

  const protectedTex = new THREE.DataTexture(new Uint8Array(16), 2, 2)
  protectedTex.addEventListener('dispose', () => {
    protectedTexDisposed += 1
  })
  const sharedMat = markSharedAsset(new THREE.MeshStandardMaterial({ map: protectedTex }))
  sharedMat.addEventListener('dispose', () => {
    sharedMatDisposed += 1
  })
  const sharedGeo = markSharedAsset(new THREE.BoxGeometry(1, 1, 1))
  let sharedGeoDisposed = 0
  sharedGeo.addEventListener('dispose', () => {
    sharedGeoDisposed += 1
  })

  const sharedMesh = new THREE.Mesh(sharedGeo, sharedMat)
  group.add(ownedMesh, sharedMesh)

  const protectedSet = new Set<unknown>([protectedTex])
  clearGroupAndDispose(group, protectedSet)

  assert.equal(group.children.length, 0)
  assert.equal(ownedGeoDisposed, 1)
  assert.equal(ownedMatDisposed, 1)
  assert.equal(ownedTexDisposed, 1)
  assert.equal(sharedGeoDisposed, 0)
  assert.equal(sharedMatDisposed, 0)
  assert.equal(protectedTexDisposed, 0)

  // Standalone disposeObject3D test with parent detach
  const parent = new THREE.Group()
  const leafGeo = new THREE.PlaneGeometry(1, 1)
  let leafDisposed = 0
  leafGeo.addEventListener('dispose', () => {
    leafDisposed += 1
  })
  const leaf = new THREE.Mesh(leafGeo, new THREE.MeshBasicMaterial())
  parent.add(leaf)
  disposeObject3D(leaf, undefined, true)
  assert.equal(parent.children.length, 0)
  assert.equal(leafDisposed, 1)
}

// 7. Post-Processing G-Buffer Overlay Exclusion & UI Layer Composition
{
  assert.equal(PostProcessingPipeline.UI_OVERLAY_LAYER, 1)

  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false }))
  const hiddenSprite = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false }))
  hiddenSprite.visible = false
  const overlayMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
  )
  const opaqueMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ transparent: false, depthWrite: true })
  )
  const cutoutLeafMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial({ transparent: false, alphaTest: 0.5, depthWrite: true })
  )
  const multiOverlayMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
  ])
  const explicitOptOut = new THREE.Group()
  explicitOptOut.userData.excludeFromPostGbuffer = true

  assert.equal(PostProcessingPipeline.shouldExcludeFromPostGbuffer(sprite), true)
  assert.equal(PostProcessingPipeline.shouldExcludeFromPostGbuffer(overlayMesh), true)
  assert.equal(PostProcessingPipeline.shouldExcludeFromPostGbuffer(multiOverlayMesh), true)
  assert.equal(PostProcessingPipeline.shouldExcludeFromPostGbuffer(explicitOptOut), true)
  assert.equal(PostProcessingPipeline.shouldExcludeFromPostGbuffer(opaqueMesh), false)
  assert.equal(PostProcessingPipeline.shouldExcludeFromPostGbuffer(cutoutLeafMesh), false)

  const testScene = new THREE.Scene()
  const bgColor = new THREE.Color(0x10131a)
  testScene.background = bgColor
  testScene.add(sprite, hiddenSprite, overlayMesh, opaqueMesh, cutoutLeafMesh)

  let duringPassVisibility: Record<string, boolean> | null = null
  const mockPass = {
    render() {
      duringPassVisibility = {
        sprite: sprite.visible,
        hiddenSprite: hiddenSprite.visible,
        overlayMesh: overlayMesh.visible,
        opaqueMesh: opaqueMesh.visible,
        cutoutLeafMesh: cutoutLeafMesh.visible,
      }
    },
  }
  PostProcessingPipeline.wrapPassExcludingOverlays(mockPass, testScene)
  mockPass.render()

  assert.deepEqual(duringPassVisibility, {
    sprite: false,
    hiddenSprite: false,
    overlayMesh: false,
    opaqueMesh: true,
    cutoutLeafMesh: true,
  })
  assert.equal(sprite.visible, true)
  assert.equal(hiddenSprite.visible, false)
  assert.equal(overlayMesh.visible, true)

  const throwingPass = {
    render() {
      assert.equal(sprite.visible, false)
      throw new Error('simulated pass error')
    },
  }
  PostProcessingPipeline.wrapPassExcludingOverlays(throwingPass, testScene)
  assert.throws(() => throwingPass.render(), /simulated pass error/)
  assert.equal(sprite.visible, true)
  assert.equal(hiddenSprite.visible, false)

  // Verify UI_OVERLAY_LAYER direct/fallback compositing clears scene.background before Layer 1 and restores all state
  const renderCalls: Array<{
    layerMask: number
    background: THREE.Scene['background']
    autoClear: boolean
    shadowAutoUpdate: boolean
    toneMapping: THREE.ToneMapping
    renderTarget: unknown
  }> = []
  let activeRenderTarget: unknown = { mockTarget: true }
  const mockRenderer = {
    domElement: { width: 800, height: 600 },
    autoClear: true,
    toneMapping: THREE.ACESFilmicToneMapping,
    shadowMap: { autoUpdate: true },
    capabilities: { isWebGL2: true, maxSamples: 4 },
    getSize: (v: THREE.Vector2) => v.set(800, 600),
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(800, 600),
    getPixelRatio: () => 1,
    setPixelRatio: () => {},
    setSize: () => {},
    getRenderTarget: () => activeRenderTarget,
    setRenderTarget: (rt: unknown) => {
      activeRenderTarget = rt
    },
    render: (_scene: THREE.Scene, cam: THREE.Camera) => {
      renderCalls.push({
        layerMask: cam.layers.mask,
        background: testScene.background,
        autoClear: mockRenderer.autoClear,
        shadowAutoUpdate: mockRenderer.shadowMap.autoUpdate,
        toneMapping: mockRenderer.toneMapping,
        renderTarget: activeRenderTarget,
      })
    },
  } as unknown as THREE.WebGLRenderer

  const testCam = new THREE.PerspectiveCamera(45, 800 / 600, 0.1, 100)
  const hadWindow = 'window' in globalThis
  const prevWindow = (globalThis as Record<string, unknown>).window
  if (!hadWindow) {
    ;(globalThis as Record<string, unknown>).window = { devicePixelRatio: 1 }
  }
  try {
    const pipeline = new PostProcessingPipeline(
      mockRenderer,
      testScene,
      testCam,
      getPresetConfig('performance'),
      800,
      600
    )
    pipeline.render(18)
  } finally {
    if (!hadWindow) {
      delete (globalThis as Record<string, unknown>).window
    } else {
      ;(globalThis as Record<string, unknown>).window = prevWindow
    }
  }

  assert.equal(renderCalls.length, 2)
  assert.equal(renderCalls[0].layerMask, 1)
  assert.equal(renderCalls[0].background, bgColor)
  assert.equal(renderCalls[0].autoClear, true)
  assert.equal(renderCalls[0].toneMapping, THREE.ACESFilmicToneMapping)

  assert.equal(renderCalls[1].layerMask, 1 << PostProcessingPipeline.UI_OVERLAY_LAYER)
  assert.equal(renderCalls[1].background, null)
  assert.equal(renderCalls[1].autoClear, false)
  assert.equal(renderCalls[1].shadowAutoUpdate, false)
  assert.equal(renderCalls[1].toneMapping, THREE.NoToneMapping)
  assert.equal(renderCalls[1].renderTarget, null)

  // All mutated renderer/scene/camera state restored cleanly
  assert.equal(testCam.layers.mask, 1)
  assert.equal(testScene.background, bgColor)
  assert.equal(mockRenderer.autoClear, true)
  assert.equal(mockRenderer.shadowMap.autoUpdate, true)
  assert.equal(mockRenderer.toneMapping, THREE.ACESFilmicToneMapping)
  assert.deepEqual(activeRenderTarget, { mockTarget: true })
}

console.log('ALL ADAPTIVE GRAPHICS & GPU DISPOSAL TESTS PASSED')

