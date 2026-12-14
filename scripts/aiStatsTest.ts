/**
 * aiStatsTest.ts
 * Verification suite for in-game AI API stats, activity tracking, limits and settings toggle.
 */

// Mock browser localStorage for Node/tsx testing
const storage: Record<string, string> = {}
;(globalThis as any).localStorage = {
  getItem: (k: string) => storage[k] || null,
  setItem: (k: string, v: string) => {
    storage[k] = v
  },
  removeItem: (k: string) => {
    delete storage[k]
  },
  clear: () => {
    for (const k of Object.keys(storage)) delete storage[k]
  },
}

import {
  getAIRateConfig,
  setAIRateConfig,
  setAiGenerating,
  getIsAiGenerating,
  getCurrentRpm,
  recordAIRequest,
  getDailyStats,
  getLastAIRequest,
  resetUsageMetrics,
  checkRateLimit,
} from '../src/utils/aiRateManager'

console.log('=== [Infinity World] Running In-Game AI API Stats & Activity Test ===')

// 1. Verify default setting
const defaultConfig = getAIRateConfig()
console.log('[Default Config] showInGameAiStats:', defaultConfig.showInGameAiStats)
if (defaultConfig.showInGameAiStats !== true) {
  throw new Error('Expected showInGameAiStats default to be true')
}

// 2. Test toggling showInGameAiStats setting
setAIRateConfig({ showInGameAiStats: false })
const toggledConfig = getAIRateConfig()
console.log('[Toggled Config] showInGameAiStats:', toggledConfig.showInGameAiStats)
if (toggledConfig.showInGameAiStats !== false) {
  throw new Error('Failed to update showInGameAiStats to false')
}

// Re-enable
setAIRateConfig({ showInGameAiStats: true })
if (getAIRateConfig().showInGameAiStats !== true) {
  throw new Error('Failed to restore showInGameAiStats to true')
}

// 3. Test AI Generating (Thinking) Status
console.log('[AI DM Initial Active]:', getIsAiGenerating())
if (getIsAiGenerating() !== false) {
  throw new Error('Expected initial AI generating state to be false')
}

setAiGenerating(true)
console.log('[AI DM Thinking]:', getIsAiGenerating())
if (getIsAiGenerating() !== true) {
  throw new Error('Expected AI generating state to be true when set')
}

setAiGenerating(false)
console.log('[AI DM Idle]:', getIsAiGenerating())
if (getIsAiGenerating() !== false) {
  throw new Error('Expected AI generating state to be false after completion')
}

// 4. Test Recording AI Request & Stats Updates
console.log('[Initial RPM]:', getCurrentRpm())

recordAIRequest({
  provider: 'gemini',
  model: 'gemini-2.0-flash',
  action: 'narrate_combat',
  latencyMs: 420,
  status: 'ok',
  statusCode: 200,
  promptLengthChars: 300,
  responseLengthChars: 500,
})

const rpmAfter1 = getCurrentRpm()
console.log('[RPM after 1 request]:', rpmAfter1)
if (rpmAfter1 < 1) {
  throw new Error('Expected RPM to be at least 1 after recording request')
}

const daily = getDailyStats()
console.log('[Daily Stats]:', daily)
if (daily.requests < 1) {
  throw new Error('Expected daily requests to be >= 1')
}

const last = getLastAIRequest()
console.log('[Last Request Log]:', {
  provider: last?.provider,
  model: last?.model,
  latencyMs: last?.latencyMs,
  status: last?.status,
})
if (!last || last.provider !== 'gemini' || last.latencyMs !== 420) {
  throw new Error('getLastAIRequest returned incorrect entry')
}

// 5. Test Rate Limiter and Cooldown Pacing
const immediateCheck = checkRateLimit()
console.log('[Immediate Rate Check (Cooldown Pacing)]:', immediateCheck)
if (immediateCheck.allowed !== false || !immediateCheck.isCoolingDown) {
  throw new Error('Expected pacing cooldown to be triggered immediately after request')
}

// 6. Test Reset & Allowed State
resetUsageMetrics()
console.log('[After Reset Daily Requests]:', getDailyStats().requests)
if (getDailyStats().requests !== 0) {
  throw new Error('Expected daily requests to reset to 0')
}

const checkAfterReset = checkRateLimit()
console.log('[Rate Check After Reset]:', checkAfterReset)
if (checkAfterReset.allowed !== true) {
  throw new Error('Expected rate check to be allowed after resetting metrics')
}

console.log('=== [Infinity World] In-Game AI API Stats & Activity Test PASSED! ===')
