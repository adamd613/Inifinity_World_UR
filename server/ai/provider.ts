import type { AIProviderId, DMRequest, DMResponse } from '../../shared/types.js'
import { askGeminiDM, isGeminiAvailable } from './gemini.js'
import { askOpenAIDM, isOpenAIAvailable } from './openai.js'

export function getAvailableProviders(): Record<AIProviderId, boolean> {
  return {
    gemini: isGeminiAvailable(),
    openai: isOpenAIAvailable(),
  }
}

export function getDefaultProvider(): AIProviderId {
  const preferred = (process.env.DEFAULT_PROVIDER || 'gemini').toLowerCase() as AIProviderId
  const available = getAvailableProviders()
  if (available[preferred]) return preferred
  if (available.gemini) return 'gemini'
  if (available.openai) return 'openai'
  return 'gemini'
}

export async function askDM(
  req: DMRequest,
  userKeys?: {
    geminiKey?: string
    openaiKey?: string
    provider?: AIProviderId
    geminiModel?: string
    openaiModel?: string
    maxTokens?: number
    temperature?: number
  }
): Promise<DMResponse> {
  const geminiKey = userKeys?.geminiKey || process.env.GEMINI_API_KEY
  const openaiKey = userKeys?.openaiKey || process.env.OPENAI_API_KEY

  const geminiAvailable = !!geminiKey
  const openaiAvailable = !!openaiKey

  if (!geminiAvailable && !openaiAvailable) {
    return {
      narration: `⚠️ **AI Dungeon Master Key Required**\n\nInfinity World requires an active AI Dungeon Master to narrate the adventure, speak as characters, and adjudicate actions.\n\nPlease open **Settings (⚙️)** in the top right to enter your free Google Gemini API key (or OpenAI API key).`,
      effects: [],
      rolls: [],
      provider: 'gemini',
      error: 'AI_KEY_REQUIRED',
    }
  }

  let provider: AIProviderId = userKeys?.provider || req.provider || (geminiAvailable ? 'gemini' : 'openai')

  if (provider === 'gemini' && !geminiAvailable) {
    provider = 'openai'
  } else if (provider === 'openai' && !openaiAvailable) {
    provider = 'gemini'
  }

  console.log(`[AI Dispatcher] Querying provider: ${provider} (kind: ${req.kind}, UserKeyProvided: ${!!userKeys?.geminiKey || !!userKeys?.openaiKey})`)

  if (provider === 'gemini' && geminiAvailable) {
    try {
      return await askGeminiDM(req, geminiKey, {
        model: userKeys?.geminiModel,
        maxTokens: userKeys?.maxTokens,
        temperature: userKeys?.temperature,
      })
    } catch (err: any) {
      console.warn('[Gemini Fail] Checking OpenAI fallback:', err.message)
      if (openaiAvailable) {
        try {
          return await askOpenAIDM(req, openaiKey, {
            model: userKeys?.openaiModel,
            maxTokens: userKeys?.maxTokens,
            temperature: userKeys?.temperature,
          })
        } catch (oErr: any) {
          console.warn('[OpenAI Fallback Fail]:', oErr.message)
        }
      }
      return {
        narration: `⚠️ **AI Dungeon Master Service Notice**\n\nThe AI DM encountered an issue: ${err.message}\n\nPlease check your Gemini API key in Settings (⚙️) or try again in a moment.`,
        effects: [],
        rolls: [],
        provider: 'gemini',
        error: err.message,
      }
    }
  }

  if (provider === 'openai' && openaiAvailable) {
    try {
      return await askOpenAIDM(req, openaiKey, {
        model: userKeys?.openaiModel,
        maxTokens: userKeys?.maxTokens,
        temperature: userKeys?.temperature,
      })
    } catch (err: any) {
      console.warn('[OpenAI Fail] Checking Gemini fallback:', err.message)
      if (geminiAvailable) {
        try {
          return await askGeminiDM(req, geminiKey, {
            model: userKeys?.geminiModel,
            maxTokens: userKeys?.maxTokens,
            temperature: userKeys?.temperature,
          })
        } catch (gErr: any) {
          console.warn('[Gemini Fallback Fail]:', gErr.message)
        }
      }
      return {
        narration: `⚠️ **AI Dungeon Master Service Notice**\n\nThe AI DM encountered an issue: ${err.message}\n\nPlease check your OpenAI API key in Settings (⚙️) or try again in a moment.`,
        effects: [],
        rolls: [],
        provider: 'openai',
        error: err.message,
      }
    }
  }

  return {
    narration: `⚠️ **AI Dungeon Master Key Required**\n\nPlease enter your Gemini or OpenAI API key in Settings (⚙️).`,
    effects: [],
    rolls: [],
    provider: 'gemini',
    error: 'AI_KEY_REQUIRED',
  }
}
