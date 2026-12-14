/**
 * apiKeyWarningTest.ts
 * Verification suite for API key presence checks, warning status triggers, and reactivity.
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
  getStoredGeminiKey,
  setStoredGeminiKey,
  getStoredOpenAIKey,
  setStoredOpenAIKey,
  hasAnyApiKey,
  hasUserPersonalApiKey,
  subscribeApiKeys,
} from '../src/utils/apiKeys'

console.log('=== [Infinity World] Running API Key Warning & Detection Test ===')

// 1. Initial State: No keys set anywhere
;(globalThis as any).localStorage.clear()
console.log('[Initial Check] Stored Gemini Key:', `"${getStoredGeminiKey()}"`)
console.log('[Initial Check] Stored OpenAI Key:', `"${getStoredOpenAIKey()}"`)

const initialHasAny = hasAnyApiKey(null)
const initialHasPersonal = hasUserPersonalApiKey()
console.log('[Initial Check] hasAnyApiKey(null):', initialHasAny)
console.log('[Initial Check] hasUserPersonalApiKey():', initialHasPersonal)

if (initialHasAny !== false || initialHasPersonal !== false) {
  throw new Error('Expected hasAnyApiKey and hasUserPersonalApiKey to be false when no keys are set')
}

// 2. Server-side health provider detection
const serverWithGemini = hasAnyApiKey({ providers: { gemini: true, openai: false } })
const serverWithOpenAI = hasAnyApiKey({ providers: { gemini: false, openai: true } })
const serverWithoutKeys = hasAnyApiKey({ providers: { gemini: false, openai: false } })

console.log('[Server Check] With Gemini:', serverWithGemini)
console.log('[Server Check] With OpenAI:', serverWithOpenAI)
console.log('[Server Check] Without Keys:', serverWithoutKeys)

if (!serverWithGemini || !serverWithOpenAI || serverWithoutKeys) {
  throw new Error('Server health provider resolution failed')
}

// 3. User setting Gemini key & reactive subscription
const tracker = { notificationsReceived: 0 }
function getNotificationCount(): number {
  return tracker.notificationsReceived
}

const unsubscribe = subscribeApiKeys(() => {
  tracker.notificationsReceived++
})

setStoredGeminiKey('mock-test-gemini-key-12345')
console.log('[Gemini Key Set] Notifications received:', getNotificationCount())
console.log('[Gemini Key Set] Stored key:', getStoredGeminiKey())
console.log('[Gemini Key Set] hasAnyApiKey():', hasAnyApiKey(null))
console.log('[Gemini Key Set] hasUserPersonalApiKey():', hasUserPersonalApiKey())

if (getNotificationCount() !== 1 || !hasAnyApiKey(null) || !hasUserPersonalApiKey()) {
  throw new Error('Setting Gemini key did not update status or notify subscribers')
}

// 4. Clearing Gemini Key
setStoredGeminiKey('')
console.log('[Gemini Key Cleared] Notifications received:', getNotificationCount())
console.log('[Gemini Key Cleared] hasAnyApiKey():', hasAnyApiKey(null))

if (getNotificationCount() !== 2 || hasAnyApiKey(null) || hasUserPersonalApiKey()) {
  throw new Error('Clearing Gemini key failed to reset status')
}

// 5. User setting OpenAI key
setStoredOpenAIKey('mock-test-openai-key-12345')
console.log('[OpenAI Key Set] Notifications received:', getNotificationCount())
console.log('[OpenAI Key Set] hasAnyApiKey():', hasAnyApiKey(null))

if (getNotificationCount() !== 3 || !hasAnyApiKey(null) || !hasUserPersonalApiKey()) {
  throw new Error('Setting OpenAI key did not update status or notify subscribers')
}

// 6. Clearing OpenAI Key & unsubscribe
setStoredOpenAIKey('')
unsubscribe()
setStoredGeminiKey('mock-test-gemini-key-secondary')

console.log('[Unsubscribe Check] Notifications after unsub:', getNotificationCount())
if (getNotificationCount() !== 4) {
  throw new Error('Notifications after unsubscribe was called did not behave as expected')
}

// Clean up
setStoredGeminiKey('')
console.log('=== [Infinity World] API Key Warning & Detection Tests PASSED! ===')
