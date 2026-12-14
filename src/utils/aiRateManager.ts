import type { AIProviderId } from '../../shared/types'

export interface AIRequestLogEntry {
  id: string
  timestamp: number
  provider: AIProviderId
  model: string
  action: string
  latencyMs: number
  status: 'ok' | 'error' | 'throttled' | 'fallback'
  statusCode?: number
  tokensEst: number
  costEstUsd: number
  errorMsg?: string
}

export interface AIRateConfig {
  maxRpm: number
  requestCooldownSec: number
  dailyRequestCap: number // 0 = unlimited
  geminiModel: string
  openaiModel: string
  maxOutputTokens: number
  temperature: number
  autoCrossProviderFailover: boolean
  showInGameAiStats: boolean // Setting to show AI API stats & activity HUD in-game
}

const STORAGE_KEYS = {
  CONFIG: 'infinity_ai_rate_config',
  LOGS: 'infinity_ai_request_logs',
  DAILY: 'infinity_ai_daily_stats',
  ALL_TIME: 'infinity_ai_all_time_stats',
}

const DEFAULT_CONFIG: AIRateConfig = {
  maxRpm: 15, // Gemini Free Tier is 15 RPM
  requestCooldownSec: 2, // 2s pacing between requests
  dailyRequestCap: 0, // 0 = unlimited
  geminiModel: 'gemini-flash-lite-latest',
  openaiModel: 'gpt-4o-mini',
  maxOutputTokens: 2048,
  temperature: 0.7,
  autoCrossProviderFailover: true,
  showInGameAiStats: true,
}

// In-memory rolling timestamps of requests in the last 60 seconds
let requestTimestamps: number[] = []

// In-memory flag for real-time active AI DM generation
let isAiGenerating = false

export function setAiGenerating(active: boolean): void {
  isAiGenerating = active
  notifyListeners()
}

export function getIsAiGenerating(): boolean {
  return isAiGenerating
}

// Listeners for real-time reactivity
type Listener = () => void
const listeners = new Set<Listener>()

function notifyListeners() {
  listeners.forEach((fn) => {
    try {
      fn()
    } catch {}
  })
}

export function subscribeRateManager(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

const DEPRECATED_MODELS = ['gemini-1.0-pro', 'gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.0-flash', 'gemini-2.0-flash-lite']

/**
 * Load user rate configuration from localStorage
 */
export function getAIRateConfig(): AIRateConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CONFIG)
    if (raw) {
      const cfg = { ...DEFAULT_CONFIG, ...JSON.parse(raw) }
      if (DEPRECATED_MODELS.includes(cfg.geminiModel)) {
        cfg.geminiModel = 'gemini-flash-lite-latest'
      }
      // Prevent legacy 350-token configs from truncating change_scene tool calls mid-stream
      if (!cfg.maxOutputTokens || cfg.maxOutputTokens <= 400) {
        cfg.maxOutputTokens = DEFAULT_CONFIG.maxOutputTokens
      }
      return cfg
    }
  } catch {}
  return { ...DEFAULT_CONFIG }
}

/**
 * Save user rate configuration to localStorage
 */
export function setAIRateConfig(config: Partial<AIRateConfig>): void {
  try {
    const cur = getAIRateConfig()
    const next = { ...cur, ...config }
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(next))
    notifyListeners()
  } catch (err) {
    console.warn('Failed to save AI rate config:', err)
  }
}

/**
 * Get today's date key (YYYY-MM-DD)
 */
function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * Get daily stats
 */
export function getDailyStats(): { date: string; requests: number; tokens: number; costUsd: number; rateLimitHits: number } {
  const today = getTodayKey()
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DAILY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed.date === today) {
        return parsed
      }
    }
  } catch {}
  return { date: today, requests: 0, tokens: 0, costUsd: 0, rateLimitHits: 0 }
}

/**
 * Get all-time stats
 */
export function getAllTimeStats(): { requests: number; tokens: number; costUsd: number; rateLimitHits: number } {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ALL_TIME)
    if (raw) return JSON.parse(raw)
  } catch {}
  return { requests: 0, tokens: 0, costUsd: 0, rateLimitHits: 0 }
}

/**
 * Calculate current rolling RPM (requests in the last 60 seconds)
 */
export function getCurrentRpm(): number {
  const now = Date.now()
  requestTimestamps = requestTimestamps.filter((t) => now - t <= 60000)
  return requestTimestamps.length
}

/**
 * Check if a request can proceed under the user's rate limits & pacing
 */
export function checkRateLimit(): {
  allowed: boolean
  reason?: string
  waitMs?: number
  isAtDailyCap?: boolean
  isAtRpmLimit?: boolean
  isCoolingDown?: boolean
} {
  const config = getAIRateConfig()
  const now = Date.now()
  const rpm = getCurrentRpm()

  // 1. Daily Cap Check
  if (config.dailyRequestCap > 0) {
    const daily = getDailyStats()
    if (daily.requests >= config.dailyRequestCap) {
      return {
        allowed: false,
        isAtDailyCap: true,
        reason: `Daily cap of ${config.dailyRequestCap} requests reached. Resets at midnight.`,
      }
    }
  }

  // 2. Rolling RPM Check
  if (config.maxRpm > 0 && rpm >= config.maxRpm) {
    const oldestTimestamp = requestTimestamps[0] || now - 60000
    const waitMs = Math.max(500, 60000 - (now - oldestTimestamp))
    return {
      allowed: false,
      isAtRpmLimit: true,
      waitMs,
      reason: `Current rate of ${rpm}/${config.maxRpm} RPM limit reached. Please wait ${Math.ceil(waitMs / 1000)}s.`,
    }
  }

  // 3. Cooldown Pacing Check
  if (config.requestCooldownSec > 0 && requestTimestamps.length > 0) {
    const lastTimestamp = requestTimestamps[requestTimestamps.length - 1]
    const elapsed = now - lastTimestamp
    const cooldownMs = config.requestCooldownSec * 1000
    if (elapsed < cooldownMs) {
      const waitMs = cooldownMs - elapsed
      return {
        allowed: false,
        isCoolingDown: true,
        waitMs,
        reason: `Pacing cooldown: waiting ${Math.ceil(waitMs / 1000)}s between requests.`,
      }
    }
  }

  return { allowed: true }
}

/**
 * Estimate cost in USD
 */
export function estimateCost(provider: AIProviderId, model: string, tokens: number): number {
  if (provider === 'gemini') {
    // Gemini Free Tier is $0.00
    // Paid tiers are approx $0.10 / 1M input, $0.40 / 1M output ~ avg $0.00000025 per token
    return 0.0
  }
  if (provider === 'openai') {
    if (model.includes('4o-mini')) {
      // $0.15 / 1M input, $0.60 / 1M output ~ $0.00000035 / token
      return (tokens * 0.00000035)
    }
    // GPT-4o ~ $2.50 / 1M input, $10.00 / 1M output ~ $0.000006 / token
    return (tokens * 0.000006)
  }
  return 0
}

/**
 * Record an AI request execution for metrics and logs
 */
export function recordAIRequest(entry: {
  provider: AIProviderId
  model: string
  action: string
  latencyMs: number
  status: 'ok' | 'error' | 'throttled' | 'fallback'
  statusCode?: number
  promptLengthChars?: number
  responseLengthChars?: number
  errorMsg?: string
}): void {
  const now = Date.now()
  requestTimestamps.push(now)

  // Token estimate: ~4 chars per token
  const tokensEst = Math.round(((entry.promptLengthChars || 400) + (entry.responseLengthChars || 600)) / 4)
  const costEstUsd = estimateCost(entry.provider, entry.model, tokensEst)
  const isRateLimitHit = entry.statusCode === 429 || entry.status === 'throttled'

  // Update Daily Stats
  try {
    const today = getTodayKey()
    const daily = getDailyStats()
    daily.date = today
    daily.requests += 1
    daily.tokens += tokensEst
    daily.costUsd += costEstUsd
    if (isRateLimitHit) daily.rateLimitHits += 1
    localStorage.setItem(STORAGE_KEYS.DAILY, JSON.stringify(daily))
  } catch {}

  // Update All-Time Stats
  try {
    const all = getAllTimeStats()
    all.requests += 1
    all.tokens += tokensEst
    all.costUsd += costEstUsd
    if (isRateLimitHit) all.rateLimitHits += 1
    localStorage.setItem(STORAGE_KEYS.ALL_TIME, JSON.stringify(all))
  } catch {}

  // Append to Recent Logs (keep last 30)
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LOGS)
    const logs: AIRequestLogEntry[] = raw ? JSON.parse(raw) : []
    const logItem: AIRequestLogEntry = {
      id: `req_${now}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      provider: entry.provider,
      model: entry.model,
      action: entry.action,
      latencyMs: entry.latencyMs,
      status: entry.status,
      statusCode: entry.statusCode,
      tokensEst,
      costEstUsd,
      errorMsg: entry.errorMsg,
    }
    const updated = [logItem, ...logs].slice(0, 30)
    localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(updated))
  } catch {}

  notifyListeners()
}

/**
 * Get recent request logs
 */
export function getRecentAILogs(): AIRequestLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LOGS)
    if (raw) return JSON.parse(raw)
  } catch {}
  return []
}

/**
 * Get the most recent AI request log entry
 */
export function getLastAIRequest(): AIRequestLogEntry | null {
  const logs = getRecentAILogs()
  return logs.length > 0 ? logs[0] : null
}

/**
 * Reset usage metrics and logs
 */
export function resetUsageMetrics(): void {
  try {
    requestTimestamps = []
    localStorage.removeItem(STORAGE_KEYS.LOGS)
    localStorage.removeItem(STORAGE_KEYS.DAILY)
    localStorage.removeItem(STORAGE_KEYS.ALL_TIME)
    notifyListeners()
  } catch (err) {
    console.warn('Failed to reset usage metrics:', err)
  }
}

