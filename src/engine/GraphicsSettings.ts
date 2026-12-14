/**
 * Adaptive Graphics Engine & Hardware Capability Probe
 *
 * Automatically classifies the client's WebGL2 / GPU hardware on startup to select
 * an optimal visual tier (PS5 Ultra -> High -> Balanced -> Performance) and provides
 * a rolling frame-time guardrail that steps down expensive post-processing passes if
 * real-world FPS stays below target.
 */

export type GraphicsTierId = 'ps5_ultra' | 'high' | 'balanced' | 'performance'
export type ShadowQuality = 'ultra' | 'high' | 'medium' | 'low'
export type GtaoMode = 'full' | 'half' | 'off'
export type AntialiasMode = 'smaa' | 'msaa' | 'none'

export type GpuClass =
  | 'discrete_high'
  | 'apple_or_mid_igpu'
  | 'integrated_low'
  | 'mobile'
  | 'software'
  | 'unknown'

export interface GraphicsConfig {
  tier: GraphicsTierId
  autoDetect: boolean
  autoAdaptOnLag: boolean
  maxDpr: number
  shadowQuality: ShadowQuality
  maxShadowPointLights: number
  useComposer: boolean
  gtao: GtaoMode
  bloom: boolean
  bokehDof: boolean
  antialias: AntialiasMode
  colorGrading: boolean
  pbrTextureSize: 1024 | 512 | 256
  anisotropy: number
  particleDensity: number
}

export interface HardwareProbeInput {
  gpuRenderer: string
  gpuVendor?: string
  maxTextureSize?: number
  maxSamples?: number
  hardwareConcurrency?: number
  deviceMemoryGb?: number | null
  devicePixelRatio?: number
  isMobile?: boolean
  supportsWebGL2?: boolean
}

export interface HardwareProbeResult {
  gpuRenderer: string
  gpuVendor: string
  gpuClass: GpuClass
  maxTextureSize: number
  maxSamples: number
  hardwareConcurrency: number
  deviceMemoryGb: number | null
  devicePixelRatio: number
  isMobile: boolean
  supportsWebGL2: boolean
  recommendedTier: GraphicsTierId
  reason: string
}

export const SHADOW_MAP_SIZES: Record<ShadowQuality, number> = {
  ultra: 4096,
  high: 2048,
  medium: 1024,
  low: 512,
}

export const GRAPHICS_TIER_LABELS: Record<GraphicsTierId, { name: string; subtitle: string }> = {
  ps5_ultra: {
    name: 'PS5 / Ultra',
    subtitle: 'Full GTAO, 4K shadows, tilt-shift DoF, HDR bloom, 1024px PBR, 100% VFX',
  },
  high: {
    name: 'High',
    subtitle: 'Half-res GTAO, 2K shadows, HDR bloom, SMAA, 1024px PBR, 70% VFX',
  },
  balanced: {
    name: 'Balanced',
    subtitle: 'HDR bloom + IBL + PBR normals, 1K shadows, 512px maps, 40% VFX',
  },
  performance: {
    name: 'Performance',
    subtitle: 'Direct Three.js path (bypasses Composer) for max battery & older GPUs',
  },
}

const STORAGE_KEY = 'infinity_world_graphics_v1'

export function getPresetConfig(
  tier: GraphicsTierId,
  overrides: Partial<Pick<GraphicsConfig, 'autoDetect' | 'autoAdaptOnLag'>> = {}
): GraphicsConfig {
  const autoDetect = overrides.autoDetect ?? true
  const autoAdaptOnLag = overrides.autoAdaptOnLag ?? true

  switch (tier) {
    case 'ps5_ultra':
      return {
        tier: 'ps5_ultra',
        autoDetect,
        autoAdaptOnLag,
        maxDpr: 2.0,
        shadowQuality: 'ultra',
        maxShadowPointLights: 1,
        useComposer: true,
        gtao: 'full',
        bloom: true,
        bokehDof: true,
        antialias: 'smaa',
        colorGrading: true,
        pbrTextureSize: 1024,
        anisotropy: 16,
        particleDensity: 1.0,
      }
    case 'high':
      return {
        tier: 'high',
        autoDetect,
        autoAdaptOnLag,
        maxDpr: 1.5,
        shadowQuality: 'high',
        maxShadowPointLights: 1,
        useComposer: true,
        gtao: 'half',
        bloom: true,
        bokehDof: false,
        antialias: 'smaa',
        colorGrading: true,
        pbrTextureSize: 1024,
        anisotropy: 8,
        particleDensity: 0.7,
      }
    case 'balanced':
      return {
        tier: 'balanced',
        autoDetect,
        autoAdaptOnLag,
        maxDpr: 1.25,
        shadowQuality: 'medium',
        maxShadowPointLights: 1,
        useComposer: true,
        gtao: 'off',
        bloom: true,
        bokehDof: false,
        antialias: 'msaa',
        colorGrading: true,
        pbrTextureSize: 512,
        anisotropy: 4,
        particleDensity: 0.4,
      }
    case 'performance':
    default:
      return {
        tier: 'performance',
        autoDetect,
        autoAdaptOnLag,
        maxDpr: 1.0,
        shadowQuality: 'low',
        maxShadowPointLights: 0,
        useComposer: false,
        gtao: 'off',
        bloom: false,
        bokehDof: false,
        antialias: 'none',
        colorGrading: false,
        pbrTextureSize: 512,
        anisotropy: 1,
        particleDensity: 0.2,
      }
  }
}

/**
 * Pure GPU / system heuristic used both at runtime and in automated tests.
 */
export function classifyGpuRenderer(input: HardwareProbeInput): {
  gpuClass: GpuClass
  recommendedTier: GraphicsTierId
  reason: string
} {
  const raw = (input.gpuRenderer || '').trim()
  const lower = raw.toLowerCase()
  const maxTex = input.maxTextureSize ?? 8192
  const cores = input.hardwareConcurrency ?? 4
  const mem = input.deviceMemoryGb ?? null
  const isMobile = Boolean(input.isMobile)
  const webgl2 = input.supportsWebGL2 !== false

  // 1. No WebGL2 or software rasterizer -> safe Performance fallback
  if (!webgl2) {
    return {
      gpuClass: 'software',
      recommendedTier: 'performance',
      reason: 'WebGL2 unavailable; using direct rendering path.',
    }
  }

  if (
    /swiftshader|llvmpipe|software|microsoft basic render|gdi generic|mesa offscreen|subzero/i.test(lower)
  ) {
    return {
      gpuClass: 'software',
      recommendedTier: 'performance',
      reason: `Software WebGL renderer detected (${raw || 'generic'}).`,
    }
  }

  // Strictly constrain tiny memory budgets regardless of GPU string
  if (mem !== null && mem <= 2) {
    return {
      gpuClass: isMobile ? 'mobile' : 'integrated_low',
      recommendedTier: 'performance',
      reason: `Low reported system memory (${mem} GB).`,
    }
  }

  // 2. Explicit Mobile GPUs & Handheld UAs
  if (isMobile) {
    if (/adreno\s*\(tm\)\s*(7[4-9]0|8[0-9]0)/i.test(lower) || /apple\s*(a1[7-9]|m[1-9])/i.test(lower)) {
      return {
        gpuClass: 'mobile',
        recommendedTier: 'balanced',
        reason: `Flagship mobile GPU detected (${raw}).`,
      }
    }
    return {
      gpuClass: 'mobile',
      recommendedTier: 'performance',
      reason: `Mobile device detected (${raw || 'mobile GPU'}).`,
    }
  }

  // 3. Dedicated High-End Desktop / Workstation / Apple Pro-Max-Ultra GPUs
  if (/apple\s+m[1-9]\s*(pro|max|ultra)/i.test(lower)) {
    return {
      gpuClass: 'discrete_high',
      recommendedTier: 'ps5_ultra',
      reason: `High-bandwidth Apple Silicon GPU (${raw}).`,
    }
  }

  if (
    /\brtx\s*(20[6-9]0|30[6-9]0|40[5-9]0|50[5-9]0|a[2-6]000)/i.test(lower) ||
    /\bgtx\s*(10[78]0|16[56]0)/i.test(lower) ||
    /\btitan\b/i.test(lower) ||
    /\bradeon\s+rx\s*(5[6-9]00|6[6-9]00|7[6-9]00|8[6-9]00|9[0-9]00)/i.test(lower) ||
    /\bintel.*arc\s*a[57]/i.test(lower)
  ) {
    return {
      gpuClass: 'discrete_high',
      recommendedTier: 'ps5_ultra',
      reason: `Dedicated high-performance GPU detected (${raw}).`,
    }
  }

  // Entry-tier discrete & modern capable iGPUs -> High
  if (
    /\brtx\s*(2050|3050)/i.test(lower) ||
    /\bgtx\s*(9[78]0|1050|1060)/i.test(lower) ||
    /\bradeon\s+rx\s*(5[789]0|6[45]00)/i.test(lower) ||
    /\bradeon\s*(780m|880m|890m|680m)/i.test(lower) ||
    /\bapple\s+m[1-9]\b/i.test(lower) ||
    /\bintel.*arc/i.test(lower) ||
    /\bradeon\s+pro/i.test(lower)
  ) {
    return {
      gpuClass: 'apple_or_mid_igpu',
      recommendedTier: 'high',
      reason: `Mid-tier discrete or Apple Silicon GPU detected (${raw}).`,
    }
  }

  // Safari / WebKit privacy-masked desktop Apple GPU
  if (/^apple gpu$/i.test(lower)) {
    return {
      gpuClass: 'apple_or_mid_igpu',
      recommendedTier: maxTex >= 16384 && cores >= 8 ? 'high' : 'balanced',
      reason: 'Desktop Apple Metal WebGL GPU detected.',
    }
  }

  // Older/ultrabook integrated graphics & MX entry chips -> Balanced
  if (
    /\bintel.*(iris|uhd|hd graphics)/i.test(lower) ||
    /\bgeforce\s+(mx|gt\s*[0-9]{3})/i.test(lower) ||
    /\bradeon(\(tm\))?\s*(vega|graphics)/i.test(lower) ||
    /\badreno|\bmali/i.test(lower)
  ) {
    return {
      gpuClass: 'integrated_low',
      recommendedTier: cores >= 6 && maxTex >= 8192 ? 'balanced' : 'performance',
      reason: `Integrated or power-constrained GPU detected (${raw}).`,
    }
  }

  // Generic NVIDIA/AMD string without model number
  if (/nvidia|geforce|quadro|radeon/i.test(lower)) {
    return {
      gpuClass: 'apple_or_mid_igpu',
      recommendedTier: 'high',
      reason: `Discrete GPU family detected (${raw}).`,
    }
  }

  // Masked / Unknown desktop fallback (e.g. privacy browsers)
  if (maxTex >= 16384 && cores >= 8 && (mem === null || mem >= 8)) {
    return {
      gpuClass: 'unknown',
      recommendedTier: 'high',
      reason: `Capable desktop browser hardware (${cores} threads, ${maxTex}px max texture).`,
    }
  }

  return {
    gpuClass: 'unknown',
    recommendedTier: maxTex >= 8192 && cores >= 4 ? 'balanced' : 'performance',
    reason: 'Standard browser fallback profile selected for stability.',
  }
}

let cachedProbeResult: HardwareProbeResult | null = null

/**
 * Inspects live browser WebGL2 capabilities once and caches the result.
 * Safe in headless/SSR Node contexts.
 */
export function probeHardwareCapabilities(existingGl?: WebGLRenderingContext | WebGL2RenderingContext | null): HardwareProbeResult {
  if (cachedProbeResult && !existingGl) return cachedProbeResult

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      gpuRenderer: 'Headless',
      gpuVendor: 'Unknown',
      gpuClass: 'unknown',
      maxTextureSize: 4096,
      maxSamples: 0,
      hardwareConcurrency: 4,
      deviceMemoryGb: null,
      devicePixelRatio: 1,
      isMobile: false,
      supportsWebGL2: false,
      recommendedTier: 'balanced',
      reason: 'Non-browser environment.',
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)
  const hardwareConcurrency = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4
  const deviceMemoryGb =
    typeof navigator !== 'undefined' && typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === 'number'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null
      : null
  const devicePixelRatio = window.devicePixelRatio || 1

  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = existingGl ?? null
  let createdCanvas: HTMLCanvasElement | null = null
  let supportsWebGL2 = false

  try {
    if (!gl) {
      createdCanvas = document.createElement('canvas')
      gl = (createdCanvas.getContext('webgl2', { powerPreference: 'high-performance' }) as WebGL2RenderingContext | null)
      if (gl) {
        supportsWebGL2 = true
      } else {
        gl = createdCanvas.getContext('webgl') as WebGLRenderingContext | null
      }
    } else {
      supportsWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext
    }

    let gpuRenderer = ''
    let gpuVendor = ''
    let maxTextureSize = 4096
    let maxSamples = 0

    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info')
      if (dbg) {
        gpuRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
        gpuVendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '')
      }
      if (!gpuRenderer) {
        gpuRenderer = String(gl.getParameter(gl.RENDERER) || '')
      }
      if (!gpuVendor) {
        gpuVendor = String(gl.getParameter(gl.VENDOR) || '')
      }
      maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096)
      if (supportsWebGL2) {
        const gl2 = gl as WebGL2RenderingContext
        maxSamples = Number(gl2.getParameter(gl2.MAX_SAMPLES) || 0)
      }
    }

    const classified = classifyGpuRenderer({
      gpuRenderer,
      gpuVendor,
      maxTextureSize,
      maxSamples,
      hardwareConcurrency,
      deviceMemoryGb,
      devicePixelRatio,
      isMobile,
      supportsWebGL2,
    })

    const result: HardwareProbeResult = {
      gpuRenderer: gpuRenderer || 'Masked WebGL GPU',
      gpuVendor: gpuVendor || 'Unknown',
      gpuClass: classified.gpuClass,
      maxTextureSize,
      maxSamples,
      hardwareConcurrency,
      deviceMemoryGb,
      devicePixelRatio,
      isMobile,
      supportsWebGL2,
      recommendedTier: classified.recommendedTier,
      reason: classified.reason,
    }
    if (!existingGl) cachedProbeResult = result
    return result
  } finally {
    if (createdCanvas) {
      const loseCtx = gl?.getExtension('WEBGL_lose_context')
      loseCtx?.loseContext()
    }
  }
}

type GraphicsListener = (config: GraphicsConfig) => void
const listeners = new Set<GraphicsListener>()

function sanitizeConfig(raw: Partial<GraphicsConfig>, fallbackTier: GraphicsTierId): GraphicsConfig {
  const tier: GraphicsTierId =
    raw.tier === 'ps5_ultra' || raw.tier === 'high' || raw.tier === 'balanced' || raw.tier === 'performance'
      ? raw.tier
      : fallbackTier
  const base = getPresetConfig(tier, {
    autoDetect: typeof raw.autoDetect === 'boolean' ? raw.autoDetect : false,
    autoAdaptOnLag: typeof raw.autoAdaptOnLag === 'boolean' ? raw.autoAdaptOnLag : true,
  })
  return {
    ...base,
    maxDpr: typeof raw.maxDpr === 'number' ? Math.min(2.0, Math.max(0.75, raw.maxDpr)) : base.maxDpr,
    shadowQuality:
      raw.shadowQuality === 'ultra' ||
      raw.shadowQuality === 'high' ||
      raw.shadowQuality === 'medium' ||
      raw.shadowQuality === 'low'
        ? raw.shadowQuality
        : base.shadowQuality,
    maxShadowPointLights:
      typeof raw.maxShadowPointLights === 'number'
        ? Math.min(4, Math.max(0, Math.round(raw.maxShadowPointLights)))
        : base.maxShadowPointLights,
    useComposer: typeof raw.useComposer === 'boolean' ? raw.useComposer : base.useComposer,
    gtao: raw.gtao === 'full' || raw.gtao === 'half' || raw.gtao === 'off' ? raw.gtao : base.gtao,
    bloom: typeof raw.bloom === 'boolean' ? raw.bloom : base.bloom,
    bokehDof: typeof raw.bokehDof === 'boolean' ? raw.bokehDof : base.bokehDof,
    antialias:
      raw.antialias === 'smaa' || raw.antialias === 'msaa' || raw.antialias === 'none' ? raw.antialias : base.antialias,
    colorGrading: typeof raw.colorGrading === 'boolean' ? raw.colorGrading : base.colorGrading,
    pbrTextureSize:
      raw.pbrTextureSize === 1024 || raw.pbrTextureSize === 512 || raw.pbrTextureSize === 256
        ? raw.pbrTextureSize
        : base.pbrTextureSize,
    anisotropy: typeof raw.anisotropy === 'number' ? Math.min(16, Math.max(1, raw.anisotropy)) : base.anisotropy,
    particleDensity:
      typeof raw.particleDensity === 'number' ? Math.min(1.0, Math.max(0.1, raw.particleDensity)) : base.particleDensity,
  }
}

export function getStoredGraphicsConfig(): GraphicsConfig {
  const probe = probeHardwareCapabilities()
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return getPresetConfig(probe.recommendedTier)
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      const initial = getPresetConfig(probe.recommendedTier, { autoDetect: true, autoAdaptOnLag: true })
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initial))
      return initial
    }
    const parsed = JSON.parse(raw) as Partial<GraphicsConfig>
    return sanitizeConfig(parsed, probe.recommendedTier)
  } catch {
    return getPresetConfig(probe.recommendedTier)
  }
}

export function saveGraphicsConfig(config: GraphicsConfig): GraphicsConfig {
  const probe = probeHardwareCapabilities()
  const clean = sanitizeConfig(config, probe.recommendedTier)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean))
    } catch {
      // Ignore quota / privacy mode write errors
    }
  }
  for (const listener of listeners) {
    try {
      listener(clean)
    } catch (err) {
      console.warn('[GraphicsSettings] Listener error:', err)
    }
  }
  return clean
}

export function resetGraphicsToAuto(): GraphicsConfig {
  const probe = probeHardwareCapabilities()
  return saveGraphicsConfig(getPresetConfig(probe.recommendedTier, { autoDetect: true, autoAdaptOnLag: true }))
}

export function subscribeGraphicsConfig(listener: GraphicsListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export interface FpsGuardrailOptions {
  lowFpsThreshold?: number
  sustainedLowMs?: number
  warmupMs?: number
  cooldownMs?: number
}

export interface GuardrailAdaptation {
  nextConfig: GraphicsConfig
  notice: string
  measuredFps: number
}

/**
 * Rolling frame-time guardrail that safely steps down expensive post-processing passes
 * when sustained frame drops occur on under-powered GPUs or thermal throttling laptops.
 */
export class FpsGuardrail {
  private readonly lowFpsThreshold: number
  private readonly sustainedLowMs: number
  private readonly warmupMs: number
  private readonly cooldownMs: number

  private emaFrameMs = 16.67
  private startTimeMs: number
  private lastAdaptTimeMs = -Infinity
  private lowAccumMs = 0

  constructor(options: FpsGuardrailOptions = {}, nowMs = 0) {
    this.lowFpsThreshold = options.lowFpsThreshold ?? 27
    this.sustainedLowMs = options.sustainedLowMs ?? 3000
    this.warmupMs = options.warmupMs ?? 4500
    this.cooldownMs = options.cooldownMs ?? 8000
    this.startTimeMs = nowMs
  }

  public reset(nowMs: number) {
    this.emaFrameMs = 16.67
    this.startTimeMs = nowMs
    this.lowAccumMs = 0
  }

  public getCurrentFps(): number {
    return this.emaFrameMs > 0 ? Math.min(240, 1000 / this.emaFrameMs) : 60
  }

  public recordFrame(
    deltaSec: number,
    nowMs: number,
    config: GraphicsConfig
  ): GuardrailAdaptation | null {
    // Ignore tab-resume jumps or paused frame spikes (> 250ms)
    if (!Number.isFinite(deltaSec) || deltaSec <= 0 || deltaSec > 0.25) {
      return null
    }

    const frameMs = deltaSec * 1000
    this.emaFrameMs = this.emaFrameMs * 0.9 + frameMs * 0.1
    const fps = this.getCurrentFps()

    if (!config.autoAdaptOnLag) {
      this.lowAccumMs = 0
      return null
    }

    if (nowMs - this.startTimeMs < this.warmupMs) return null
    if (nowMs - this.lastAdaptTimeMs < this.cooldownMs) return null

    if (fps < this.lowFpsThreshold) {
      this.lowAccumMs += frameMs
    } else if (fps > this.lowFpsThreshold + 5) {
      this.lowAccumMs = Math.max(0, this.lowAccumMs - frameMs * 1.5)
    }

    if (this.lowAccumMs < this.sustainedLowMs) {
      return null
    }

    const step = this.computeNextStepDown(config)
    if (!step) {
      this.lastAdaptTimeMs = nowMs
      this.lowAccumMs = 0
      return null
    }

    this.lastAdaptTimeMs = nowMs
    this.lowAccumMs = 0
    this.emaFrameMs = 16.67
    return {
      nextConfig: step.nextConfig,
      notice: `${step.notice} (~${Math.round(fps)} FPS)`,
      measuredFps: Math.round(fps),
    }
  }

  private computeNextStepDown(
    config: GraphicsConfig
  ): { nextConfig: GraphicsConfig; notice: string } | null {
    if (config.bokehDof) {
      return {
        nextConfig: { ...config, bokehDof: false },
        notice: 'Auto-tuned Graphics: Disabled Tilt-Shift Depth of Field',
      }
    }
    if (config.gtao === 'full') {
      return {
        nextConfig: { ...config, gtao: 'half' },
        notice: 'Auto-tuned Graphics: Lowered GTAO Contact Shadows to Half-Res',
      }
    }
    if (config.maxDpr > 1.25) {
      return {
        nextConfig: { ...config, maxDpr: 1.25 },
        notice: 'Auto-tuned Graphics: Capped render resolution scale to 1.25x',
      }
    }
    if (config.gtao === 'half') {
      return {
        nextConfig: { ...config, gtao: 'off' },
        notice: 'Auto-tuned Graphics: Disabled GTAO Contact Shadows',
      }
    }
    if (config.shadowQuality === 'ultra') {
      return {
        nextConfig: { ...config, shadowQuality: 'high', maxShadowPointLights: Math.min(config.maxShadowPointLights, 2) },
        notice: 'Auto-tuned Graphics: Lowered Shadow Quality to High (2K)',
      }
    }
    if (config.shadowQuality === 'high') {
      return {
        nextConfig: {
          ...config,
          tier: config.tier === 'ps5_ultra' ? 'high' : 'balanced',
          shadowQuality: 'medium',
          maxShadowPointLights: Math.min(config.maxShadowPointLights, 1),
          particleDensity: Math.min(config.particleDensity, 0.5),
        },
        notice: 'Auto-tuned Graphics: Lowered Shadows & Particle Density',
      }
    }
    if (config.useComposer) {
      return {
        nextConfig: getPresetConfig('performance', {
          autoDetect: config.autoDetect,
          autoAdaptOnLag: config.autoAdaptOnLag,
        }),
        notice: 'Auto-tuned Graphics: Switched to Performance Direct Renderer',
      }
    }
    if (config.shadowQuality !== 'low' || config.maxDpr > 1.0) {
      return {
        nextConfig: {
          ...config,
          tier: 'performance',
          shadowQuality: 'low',
          maxShadowPointLights: 0,
          maxDpr: 1.0,
          particleDensity: 0.2,
        },
        notice: 'Auto-tuned Graphics: Minimum shadow & DPR profile active',
      }
    }
    return null
  }
}

