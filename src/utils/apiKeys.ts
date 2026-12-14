import type { AIProviderId } from '../../shared/types'
import { getAIRateConfig } from './aiRateManager'

const GEMINI_KEY_STORAGE = 'infinity_world_gemini_key'
const OPENAI_KEY_STORAGE = 'infinity_world_openai_key'
const AI_PROVIDER_STORAGE = 'infinity_world_ai_provider'

const apiKeyListeners = new Set<() => void>()

/**
 * Subscribe to API key updates in the browser localStorage.
 */
export function subscribeApiKeys(fn: () => void): () => void {
  apiKeyListeners.add(fn)
  return () => {
    apiKeyListeners.delete(fn)
  }
}

function notifyApiKeyChange(): void {
  apiKeyListeners.forEach((fn) => {
    try {
      fn()
    } catch (e) {
      console.warn('API key subscriber error:', e)
    }
  })
}

/**
 * Checks whether any API key is configured (either personally stored in the user's
 * browser or available from the server's environment configuration).
 */
export function hasAnyApiKey(health?: { providers?: { gemini?: boolean; openai?: boolean } } | null): boolean {
  const gemini = Boolean(getStoredGeminiKey() || health?.providers?.gemini)
  const openai = Boolean(getStoredOpenAIKey() || health?.providers?.openai)
  return gemini || openai
}

/**
 * Checks whether the user has stored a personal API key in their browser localStorage.
 */
export function hasUserPersonalApiKey(): boolean {
  return Boolean(getStoredGeminiKey() || getStoredOpenAIKey())
}

/**
 * Retrieve the Gemini API key stored privately in the user's browser localStorage.
 */
export function getStoredGeminiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE) || ''
  } catch {
    return ''
  }
}

/**
 * Store or clear the Gemini API key in the user's browser localStorage.
 */
export function setStoredGeminiKey(key: string): void {
  try {
    const trimmed = key.trim()
    if (trimmed) {
      localStorage.setItem(GEMINI_KEY_STORAGE, trimmed)
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE)
    }
    notifyApiKeyChange()
  } catch (err) {
    console.warn('Failed to access localStorage for Gemini key:', err)
  }
}

/**
 * Retrieve the OpenAI API key stored privately in the user's browser localStorage.
 */
export function getStoredOpenAIKey(): string {
  try {
    return localStorage.getItem(OPENAI_KEY_STORAGE) || ''
  } catch {
    return ''
  }
}

/**
 * Store or clear the OpenAI API key in the user's browser localStorage.
 */
export function setStoredOpenAIKey(key: string): void {
  try {
    const trimmed = key.trim()
    if (trimmed) {
      localStorage.setItem(OPENAI_KEY_STORAGE, trimmed)
    } else {
      localStorage.removeItem(OPENAI_KEY_STORAGE)
    }
    notifyApiKeyChange()
  } catch (err) {
    console.warn('Failed to access localStorage for OpenAI key:', err)
  }
}

/**
 * Get preferred AI provider stored in browser localStorage.
 */
export function getStoredProvider(): AIProviderId {
  try {
    const p = localStorage.getItem(AI_PROVIDER_STORAGE) as AIProviderId
    if (p === 'gemini' || p === 'openai') return p
  } catch {}
  return 'gemini'
}

/**
 * Save preferred AI provider in browser localStorage.
 */
export function setStoredProvider(provider: AIProviderId): void {
  try {
    localStorage.setItem(AI_PROVIDER_STORAGE, provider)
  } catch {}
}

/**
 * Construct HTTP headers with user's private browser keys for serverless calls.
 */
export function getAIHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  const gemini = getStoredGeminiKey()
  const openai = getStoredOpenAIKey()
  const provider = getStoredProvider()
  const config = getAIRateConfig()

  if (gemini) headers['x-gemini-api-key'] = gemini
  if (openai) headers['x-openai-api-key'] = openai
  if (provider) headers['x-ai-provider'] = provider

  if (config.geminiModel) headers['x-gemini-model'] = config.geminiModel
  if (config.openaiModel) headers['x-openai-model'] = config.openaiModel
  if (config.maxOutputTokens) headers['x-max-tokens'] = String(config.maxOutputTokens)
  if (config.temperature !== undefined) headers['x-temperature'] = String(config.temperature)

  return headers
}

