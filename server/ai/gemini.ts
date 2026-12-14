import { GoogleGenAI } from '@google/genai'
import type { DMRequest, DMResponse } from '../../shared/types.js'
import { DM_SYSTEM_PROMPT, buildStateContext } from '../../shared/aiPrompts.js'
import {
  GEMINI_CANDIDATE_MODELS,
  getGeminiModelCandidates,
  GEMINI_TOOLS_CONFIG,
  processGeminiFunctionCalls,
  extractJsonAndSanitizeNarration,
  buildDMUserPrompt,
  buildFollowUpPrompt,
  buildNarrativeFallback,
  reconcileCombatEffects,
} from '../../shared/aiGeminiShared.js'
import { createStarterGameState } from '../../shared/state.js'

export { getGeminiModelCandidates }

export function isGeminiAvailable(): boolean {
  return !!process.env.GEMINI_API_KEY
}

export async function askGeminiDM(
  req: DMRequest,
  overrideApiKey?: string,
  options?: { model?: string; maxTokens?: number; temperature?: number }
): Promise<DMResponse> {
  const apiKey = overrideApiKey || process.env.GEMINI_API_KEY
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set')
  }
  const ai = new GoogleGenAI({ apiKey })
  if (!req.state) {
    req.state = createStarterGameState()
  }

  const candidateModels = getGeminiModelCandidates(options?.model)
  const stateContext = buildStateContext(req.state, req.actorId)
  const systemInstruction = `${DM_SYSTEM_PROMPT}\n\n${stateContext}`
  const userPrompt = buildDMUserPrompt(req)

  let response: any = null
  let lastError: any = null
  let successfulModel = candidateModels[0]

  for (const modelName of candidateModels) {
    try {
      response = await ai.models.generateContent({
        model: modelName,
        contents: userPrompt,
        config: {
          systemInstruction,
          tools: GEMINI_TOOLS_CONFIG,
          maxOutputTokens: Math.max(options?.maxTokens || 2048, 2048),
          temperature: options?.temperature !== undefined ? options.temperature : 0.7,
          abortSignal: AbortSignal.timeout(15000),
        },
      })
      if (response) {
        successfulModel = modelName
        break
      }
    } catch (mErr: any) {
      lastError = mErr
      console.warn(`[Gemini DM] Model ${modelName} failed (${mErr.message?.slice(0, 80)}), trying next candidate...`)
    }
  }

  if (!response) {
    throw lastError || new Error('All Gemini candidate models failed to generate content')
  }

  const rawFirstText = response.text || ''
  const sanitizedFirst = extractJsonAndSanitizeNarration(rawFirstText)
  let narration = sanitizedFirst.cleanText
  const functionCalls = [...(response.functionCalls || []), ...sanitizedFirst.extractedCalls]
  const deferReconcile = !narration && functionCalls.length > 0
  const { effects, rolls, extraNarration, combatReason } = processGeminiFunctionCalls(functionCalls, req, narration, {
    deferEmptyCombatReconcile: deferReconcile,
  })
  if (extraNarration) {
    narration += extraNarration
  }

  // Multi-turn tool execution follow-up:
  // When Gemini calls function tools, it emits functionCalls without narrative text.
  // We feed the executed tool results & rolls to Gemini to generate the full narrative & NPC dialogue.
  if (!narration && functionCalls.length > 0) {
    try {
      const followUpPrompt = buildFollowUpPrompt(systemInstruction, req, functionCalls, rolls, effects)
      const followUp = await ai.models.generateContent({
        model: successfulModel,
        contents: followUpPrompt,
        config: {
          maxOutputTokens: Math.max(options?.maxTokens || 900, 900),
          temperature: options?.temperature !== undefined ? options.temperature : 0.7,
          abortSignal: AbortSignal.timeout(10000),
        },
      })
      if (followUp?.text) {
        const sanitizedFollowUp = extractJsonAndSanitizeNarration(followUp.text)
        narration = sanitizedFollowUp.cleanText
        const extra = processGeminiFunctionCalls(sanitizedFollowUp.extractedCalls, req, narration, {
          disableTravelFallback: true,
        })
        for (const fx of extra.effects) {
          if (fx.type === 'award_xp' && effects.some((e) => e.type === 'award_xp')) continue
          if (fx.type === 'new_scene' && effects.some((e) => e.type === 'new_scene')) continue
          if (fx.type === 'recruit_npc' && effects.some((e) => e.type === 'recruit_npc')) continue
          if (fx.type === 'start_combat' && effects.some((e) => e.type === 'start_combat')) continue
          if (fx.type === 'dismiss_companion' && effects.some((e) => e.type === 'dismiss_companion' && e.targetId === fx.targetId)) continue
          effects.push(fx)
        }
        rolls.push(...extra.rolls)
        if (extra.extraNarration) narration += extra.extraNarration
      }
    } catch (fErr: any) {
      console.warn('[Gemini DM] Follow-up tool response narration generation failed:', fErr.message)
    }
  }

  reconcileCombatEffects(effects, req, narration, combatReason)

  // Fallback narrative if both attempts generated no text
  if (!narration) {
    narration = buildNarrativeFallback(req, effects, rolls)
  }

  return {
    narration,
    effects,
    rolls,
    provider: 'gemini',
  }
}
