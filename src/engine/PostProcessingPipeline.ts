import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import type { GraphicsConfig } from './GraphicsSettings'
import type { MoodPalette } from './LightingRig'

const BG3FilmicGradeShader = {
  name: 'BG3FilmicGradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uWarmth: { value: 0.08 },
    uContrast: { value: 1.07 },
    uVignette: { value: 0.25 },
    uSaturation: { value: 0.94 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uWarmth;
    uniform float uContrast;
    uniform float uVignette;
    uniform float uSaturation;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // 1. Filmic toe-preserving contrast S-curve in tone-mapped sRGB space
      vec3 centered = col - 0.5;
      col = clamp(0.5 + centered * uContrast, 0.0, 1.0);

      // 2. Gritty dark-fantasy saturation restraint (never neon toy-like)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      // 3. Subtle Chiaroscuro split-toning: cool steel shadows vs warm torch highlights
      float shadowMask = pow(1.0 - clamp(luma, 0.0, 1.0), 1.6);
      float highlightMask = pow(clamp(luma, 0.0, 1.0), 1.3);
      vec3 coolShadow = vec3(-0.025, -0.005, 0.035);
      vec3 warmHigh = vec3(0.038, 0.014, -0.024) * (1.0 + uWarmth);
      col = clamp(col + coolShadow * shadowMask + warmHigh * highlightMask, 0.0, 1.0);

      // 4. Soft optical tabletop vignette
      vec2 d = vUv - 0.5;
      float vig = smoothstep(0.32, 0.92, dot(d, d) * 1.45);
      col *= 1.0 - vig * uVignette;

      gl_FragColor = vec4(col, tex.a);
    }
  `,
}

/**
 * Modular HDR Post-Processing Composer for Gritty Dark-Fantasy Realism.
 * Scales passes cleanly across quality tiers and lazily allocates heavy targets
 * (GTAO, Bokeh DoF, SMAA) only when enabled by the active tier.
 */
export class PostProcessingPipeline {
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private config: GraphicsConfig

  private composer: EffectComposer
  private renderTarget: THREE.WebGLRenderTarget
  private renderPass: RenderPass
  private gtaoPass: GTAOPass | null = null
  private bokehPass: BokehPass | null = null
  private bloomPass: UnrealBloomPass
  private outputPass: OutputPass
  private smaaPass: SMAAPass | null = null
  private gradePass: ShaderPass

  private width = 1280
  private height = 720
  private failedComposerFallback = false

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    config: GraphicsConfig,
    width: number,
    height: number
  ) {
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.config = { ...config }
    this.width = Math.max(2, width)
    this.height = Math.max(2, height)

    const dpr = Math.min(window.devicePixelRatio || 1, config.maxDpr)
    const rtW = Math.max(2, Math.floor(this.width * dpr))
    const rtH = Math.max(2, Math.floor(this.height * dpr))

    this.renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })
    this.composer = new EffectComposer(this.renderer, this.renderTarget)
    this.composer.setPixelRatio(dpr)
    this.composer.setSize(this.width, this.height)

    this.renderPass = new RenderPass(this.scene, this.camera)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.42, // subtle HDR strength
      0.36, // soft radius
      1.02  // threshold > 1.0: only true emissives/fire/magic glow
    )
    this.outputPass = new OutputPass()
    this.gradePass = new ShaderPass(BG3FilmicGradeShader)

    this.applyConfig(config, this.width, this.height)
  }

  public setMood(mood: MoodPalette): void {
    const u = this.gradePass.uniforms as {
      uWarmth: { value: number }
      uContrast: { value: number }
      uVignette: { value: number }
    }
    u.uWarmth.value = mood.gradeWarmth
    u.uContrast.value = mood.gradeContrast
    u.uVignette.value = mood.vignetteStrength
  }

  public applyConfig(nextConfig: GraphicsConfig, width = this.width, height = this.height): void {
    this.config = { ...nextConfig }
    this.width = Math.max(2, width)
    this.height = Math.max(2, height)

    const dpr = Math.min(window.devicePixelRatio || 1, this.config.maxDpr)
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(this.width, this.height)

    if (!this.config.useComposer || this.failedComposerFallback) {
      return
    }

    const pixelW = Math.max(2, Math.floor(this.width * dpr))
    const pixelH = Math.max(2, Math.floor(this.height * dpr))

    // Lazily initialize heavy optional passes only when needed
    if (this.config.gtao !== 'off' && !this.gtaoPass) {
      try {
        const isFullInit = this.config.gtao === 'full'
        const effectiveDpr = pixelW / Math.max(1, this.width)
        const initScale = isFullInit ? (effectiveDpr > 1.25 ? 0.68 : 0.8) : 0.5
        const initW = Math.max(2, Math.floor(pixelW * initScale))
        const initH = Math.max(2, Math.floor(pixelH * initScale))
        this.gtaoPass = new GTAOPass(this.scene, this.camera, initW, initH)
        this.gtaoPass.output = GTAOPass.OUTPUT.Default
        PostProcessingPipeline.wrapPassExcludingOverlays(this.gtaoPass, this.scene)
      } catch (err) {
        console.warn('[PostProcessingPipeline] GTAOPass unavailable, disabling:', err)
        this.gtaoPass = null
      }
    }

    if (this.gtaoPass) {
      this.gtaoPass.enabled = this.config.gtao !== 'off'
      if (this.gtaoPass.enabled) {
        const isFull = this.config.gtao === 'full'
        this.gtaoPass.blendIntensity = 0.85
        this.gtaoPass.updateGtaoMaterial({
          radius: 0.48,
          distanceExponent: 1.5,
          thickness: 1.15,
          distanceFallOff: 1.0,
          scale: 1.0,
          samples: isFull ? 10 : 8,
          screenSpaceRadius: false,
        })
        this.gtaoPass.updatePdMaterial({
          lumaPhi: 10,
          depthPhi: 2,
          normalPhi: 3,
          radius: isFull ? 5 : 4,
          rings: 1,
          samples: 8,
        })
      }
    }

    if (this.config.bokehDof && !this.bokehPass) {
      try {
        this.bokehPass = new BokehPass(this.scene, this.camera, {
          focus: 22,
          aperture: 0.00028,
          maxblur: 0.0032,
        })
        // Early-out on in-focus pixels avoids 40 redundant texture fetches across ~65% of the screen.
        const bokehMat = this.bokehPass.materialBokeh
        const blurDecl = 'vec2 dofblur = vec2 ( clamp( factor * aperture, -maxblur, maxblur ) );'
        if (bokehMat && typeof bokehMat.fragmentShader === 'string' && bokehMat.fragmentShader.includes(blurDecl)) {
          bokehMat.fragmentShader = bokehMat.fragmentShader.replace(
            blurDecl,
            `${blurDecl}\n\t\t\tif ( abs( dofblur.x ) < 0.00018 ) { gl_FragColor = vec4( texture2D( tColor, vUv.xy ).rgb, 1.0 ); return; }`
          )
          bokehMat.needsUpdate = true
        }
        PostProcessingPipeline.wrapPassExcludingOverlays(this.bokehPass, this.scene)
      } catch (err) {
        console.warn('[PostProcessingPipeline] BokehPass unavailable, disabling:', err)
        this.bokehPass = null
      }
    }
    if (this.bokehPass) {
      this.bokehPass.enabled = this.config.bokehDof
    }

    this.bloomPass.enabled = this.config.bloom
    this.bloomPass.strength = this.config.tier === 'ps5_ultra' ? 0.45 : 0.38

    if (this.config.antialias === 'smaa' && !this.smaaPass) {
      try {
        this.smaaPass = new SMAAPass(pixelW, pixelH)
      } catch (err) {
        console.warn('[PostProcessingPipeline] SMAAPass unavailable, disabling:', err)
        this.smaaPass = null
      }
    }
    if (this.smaaPass) {
      this.smaaPass.enabled = this.config.antialias === 'smaa'
    }

    this.gradePass.enabled = this.config.colorGrading

    this.rebuildComposerChain()
    this.setSize(this.width, this.height)
  }

  private rebuildComposerChain(): void {
    this.composer.passes.length = 0
    this.composer.addPass(this.renderPass)
    if (this.gtaoPass) this.composer.addPass(this.gtaoPass)
    if (this.bokehPass) this.composer.addPass(this.bokehPass)
    this.composer.addPass(this.bloomPass)
    this.composer.addPass(this.outputPass)
    if (this.smaaPass) this.composer.addPass(this.smaaPass)
    this.composer.addPass(this.gradePass)
  }

  public setSize(width: number, height: number): void {
    this.width = Math.max(2, width)
    this.height = Math.max(2, height)
    const dpr = Math.min(window.devicePixelRatio || 1, this.config.maxDpr)
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(this.width, this.height)

    if (!this.config.useComposer || this.failedComposerFallback) return

    this.composer.setPixelRatio(dpr)
    this.composer.setSize(this.width, this.height)

    const pixelW = Math.max(2, Math.floor(this.width * dpr))
    const pixelH = Math.max(2, Math.floor(this.height * dpr))

    if (this.gtaoPass && this.gtaoPass.enabled) {
      const gtaoScale = this.config.gtao === 'full' ? (dpr > 1.25 ? 0.68 : 0.8) : 0.5
      this.gtaoPass.setSize(
        Math.max(2, Math.floor(pixelW * gtaoScale)),
        Math.max(2, Math.floor(pixelH * gtaoScale))
      )
    }

    if (this.bokehPass && this.bokehPass.enabled) {
      // Half-res depth pass cuts Bokeh depth prepass fragments by 4x with no visible softness loss.
      this.bokehPass.renderTargetDepth.setSize(
        Math.max(2, Math.floor(pixelW * 0.5)),
        Math.max(2, Math.floor(pixelH * 0.5))
      )
    }

    if (this.bloomPass) {
      // Cap bloom internal mip chain to 1x CSS pixels (~4x lower fillrate at 2x DPR; soft glow stays identical).
      const bloomW = Math.max(2, Math.min(pixelW, Math.round(this.width)))
      const bloomH = Math.max(2, Math.min(pixelH, Math.round(this.height)))
      this.bloomPass.resolution.set(bloomW, bloomH)
      this.bloomPass.setSize(bloomW, bloomH)
    }
  }

  /** Scene layer reserved for crisp screen-space UI overlays rendered after post-processing. */
  public static readonly UI_OVERLAY_LAYER = 1

  /**
   * Returns true for sprites, line/point primitives, explicit opt-outs, and
   * non-depth-writing transparent overlays so overrideMaterial depth/normal
   * passes (GTAO, Bokeh) never rasterize fake solid geometry for them.
   */
  public static shouldExcludeFromPostGbuffer(obj: THREE.Object3D): boolean {
    if (obj.userData?.excludeFromPostGbuffer === true) return true
    if (obj.userData?.excludeFromPostGbuffer) return true
    if ((obj as THREE.Sprite).isSprite) return true
    if ((obj as THREE.Points).isPoints || (obj as THREE.Line).isLine) return true
    if ((obj as THREE.Mesh).isMesh) {
      const mat = (obj as THREE.Mesh).material
      const isTransparentNoDepthWrite = (m: THREE.Material | undefined | null): boolean =>
        Boolean(m && m.transparent === true && m.depthWrite === false)
      if (Array.isArray(mat)) {
        return mat.length > 0 && mat.every(isTransparentNoDepthWrite)
      }
      return isTransparentNoDepthWrite(mat)
    }
    return false
  }

  /**
   * Wraps a post-processing pass whose internal scene render uses overrideMaterial
   * (e.g. GTAOPass, BokehPass) so excluded overlays are temporarily hidden during
   * G-buffer generation and guaranteed to restore their prior visibility afterward.
   */
  public static wrapPassExcludingOverlays<Args extends unknown[]>(
    pass: { render: (...args: Args) => void },
    scene: THREE.Scene
  ): void {
    const originalRender = pass.render.bind(pass)
    pass.render = (...args: Args) => {
      const hidden: THREE.Object3D[] = []
      // Iterative subtree-pruned walk: skips invisible subtrees and static opaque groups marked skipPostGbufferSubtree.
      const stack: THREE.Object3D[] = [scene]
      while (stack.length > 0) {
        const obj = stack.pop()!
        if (!obj.visible || obj.userData?.skipPostGbufferSubtree) continue
        if (PostProcessingPipeline.shouldExcludeFromPostGbuffer(obj)) {
          obj.visible = false
          hidden.push(obj)
          continue
        }
        const children = obj.children
        if (children && children.length > 0) {
          for (let i = children.length - 1; i >= 0; i--) {
            stack.push(children[i])
          }
        }
      }
      try {
        originalRender(...args)
      } finally {
        for (const obj of hidden) {
          obj.visible = true
        }
      }
    }
  }

  /**
   * Composites UI_OVERLAY_LAYER sprites directly onto the final backbuffer after
   * all post-processing passes without triggering WebGLBackground forceClear.
   */
  private renderOverlayLayer(): void {
    const prevLayerMask = this.camera.layers.mask
    const prevBackground = this.scene.background
    const prevAutoClear = this.renderer.autoClear
    const prevShadowAutoUpdate = this.renderer.shadowMap.autoUpdate
    const prevToneMapping = this.renderer.toneMapping
    const prevRenderTarget = this.renderer.getRenderTarget()

    try {
      this.scene.background = null
      this.renderer.autoClear = false
      this.renderer.shadowMap.autoUpdate = false
      this.renderer.toneMapping = THREE.NoToneMapping
      this.renderer.setRenderTarget(null)
      this.camera.layers.set(PostProcessingPipeline.UI_OVERLAY_LAYER)
      this.renderer.render(this.scene, this.camera)
    } finally {
      this.camera.layers.mask = prevLayerMask
      this.scene.background = prevBackground
      this.renderer.autoClear = prevAutoClear
      this.renderer.shadowMap.autoUpdate = prevShadowAutoUpdate
      this.renderer.toneMapping = prevToneMapping
      this.renderer.setRenderTarget(prevRenderTarget)
    }
  }

  public render(camDistance: number): void {
    if (!this.config.useComposer || this.failedComposerFallback) {
      this.renderer.render(this.scene, this.camera)
      this.renderOverlayLayer()
      return
    }

    if (this.bokehPass && this.bokehPass.enabled) {
      const uniforms = this.bokehPass.uniforms as Record<string, { value: number }>
      if (uniforms.focus) {
        uniforms.focus.value = Math.max(4, camDistance * 0.98)
      }
    }

    try {
      this.composer.render()
    } catch (err) {
      console.warn('[PostProcessingPipeline] Falling back to direct renderer:', err)
      this.failedComposerFallback = true
      this.renderer.render(this.scene, this.camera)
    }
    this.renderOverlayLayer()
  }

  public dispose(): void {
    this.gtaoPass?.dispose()
    this.bokehPass?.dispose()
    this.bloomPass.dispose()
    this.outputPass.dispose()
    this.smaaPass?.dispose()
    this.gradePass.dispose()
    this.composer.dispose()
    this.renderTarget.dispose()
  }
}

