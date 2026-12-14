import OpenAI from 'openai'
import type { DMRequest, DMResponse, Effect, RollRecord, GameState, Entity } from '../../shared/types.js'
import { DM_SYSTEM_PROMPT, buildStateContext } from './prompts.js'
import {
  GEMINI_TOOLS_CONFIG,
  processGeminiFunctionCalls,
  extractJsonAndSanitizeNarration,
  buildDMUserPrompt,
  buildNarrativeFallback,
  reconcileCombatEffects,
} from '../../shared/aiGeminiShared.js'
import { createStarterGameState } from '../../shared/state.js'

function getOpenAIClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is not set')
  }
  return new OpenAI({ apiKey })
}

export function isOpenAIAvailable(): boolean {
  return !!process.env.OPENAI_API_KEY
}

const OPENAI_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = (
  GEMINI_TOOLS_CONFIG[0]?.functionDeclarations || []
).map((fd: any) => ({
  type: 'function' as const,
  function: {
    name: fd.name,
    description: fd.description,
    parameters: fd.parametersJsonSchema,
  },
}))

export async function askOpenAIDM(
  req: DMRequest,
  overrideApiKey?: string,
  options?: { model?: string; maxTokens?: number; temperature?: number }
): Promise<DMResponse> {
  const apiKey = overrideApiKey || process.env.OPENAI_API_KEY
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is not set')
  }
  const client = new OpenAI({ apiKey })
  const model = options?.model || process.env.OPENAI_MODEL || 'gpt-4o-mini'
  if (!req.state) {
    req.state = createStarterGameState()
  }
  const stateContext = buildStateContext(req.state, req.actorId)

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: `${DM_SYSTEM_PROMPT}\n\n${stateContext}` },
    { role: 'user', content: buildDMUserPrompt(req) },
  ]

  const isReasoningOrNewer = model.startsWith('o1') || model.startsWith('o3') || model.startsWith('gpt-5')
  const primaryMaxTokens = Math.max(options?.maxTokens || 1200, 1200)
  const followUpMaxTokens = Math.max(options?.maxTokens || 700, 700)
  const completionParams: any = {
    model,
    messages,
    tools: OPENAI_TOOLS,
  }
  if (isReasoningOrNewer) {
    completionParams.max_completion_tokens = primaryMaxTokens
  } else {
    completionParams.max_tokens = primaryMaxTokens
    completionParams.temperature = options?.temperature !== undefined ? options.temperature : 0.8
  }

  let completion: any
  try {
    completion = await client.chat.completions.create(completionParams)
  } catch (err: any) {
    // If failed because model rejects max_tokens or temperature, retry with max_completion_tokens
    if (err?.message?.includes('max_tokens') || err?.message?.includes('temperature')) {
      delete completionParams.max_tokens
      delete completionParams.temperature
      completionParams.max_completion_tokens = primaryMaxTokens
      completion = await client.chat.completions.create(completionParams)
    } else {
      throw err
    }
  }

  const choice = completion.choices[0]
  const rawFirstText = choice?.message?.content || ''
  const sanitizedFirst = extractJsonAndSanitizeNarration(rawFirstText)
  let narration = sanitizedFirst.cleanText
  const effects: Effect[] = []
  const rolls: RollRecord[] = []

  const normalizedCalls = [
    ...(choice?.message?.tool_calls || []).map((tc: any) => ({
      name: tc.function?.name,
      args: JSON.parse(tc.function?.arguments || '{}'),
    })),
    ...sanitizedFirst.extractedCalls,
  ]
  const hasToolCalls = Boolean(choice?.message?.tool_calls && choice.message.tool_calls.length > 0)
  const deferReconcile = !narration && hasToolCalls
  const processed = processGeminiFunctionCalls(normalizedCalls, req, narration, {
    deferEmptyCombatReconcile: deferReconcile,
  })
  effects.push(...processed.effects)
  rolls.push(...processed.rolls)
  if (processed.extraNarration) {
    narration += processed.extraNarration
  }

  // Multi-turn tool execution follow-up for OpenAI:
  if (!narration && hasToolCalls) {
    try {
      const followUpMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
        ...messages,
        choice.message,
        ...choice.message.tool_calls.map((tc: any) => ({
          role: 'tool' as const,
          tool_call_id: tc.id,
          content: JSON.stringify({ result: 'Action completed successfully.' }),
        })),
      ]
      const secondParams: any = {
        model,
        messages: followUpMessages,
      }
      if (isReasoningOrNewer) {
        secondParams.max_completion_tokens = followUpMaxTokens
      } else {
        secondParams.max_tokens = followUpMaxTokens
        secondParams.temperature = options?.temperature !== undefined ? options.temperature : 0.8
      }
      let secondCompletion: any
      try {
        secondCompletion = await client.chat.completions.create(secondParams)
      } catch {
        delete secondParams.max_tokens
        delete secondParams.temperature
        secondParams.max_completion_tokens = followUpMaxTokens
        secondCompletion = await client.chat.completions.create(secondParams)
      }
      const rawSecondText = secondCompletion.choices[0]?.message?.content || ''
      const sanitizedSecond = extractJsonAndSanitizeNarration(rawSecondText)
      narration = sanitizedSecond.cleanText
      const extra = processGeminiFunctionCalls(sanitizedSecond.extractedCalls, req, narration, {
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
    } catch (fErr: any) {
      console.warn('[OpenAI DM] Follow-up tool response narration generation failed:', fErr.message)
    }
  }

  reconcileCombatEffects(effects, req, narration, processed.combatReason)

  if (!narration) {
    const actor = req.state?.entities?.[req.actorId] || (req.state?.entities && Object.values(req.state.entities)[0])
    const actorName = actor ? actor.name : 'The party'
    const sceneEffect = effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any } | undefined

    if (sceneEffect?.scene) {
      narration = buildNarrativeFallback(req, effects, rolls)
    } else if (rolls.length > 0) {
      const r = rolls[0]
      if (r.success) {
        narration = `🎲 **${r.label} [Success: ${r.total} vs DC ${r.dc}]**\n\n**${actorName}** succeeds on the check! Your deliberate focus and skill reveal valuable insight into your surroundings.`
      } else {
        narration = `🎲 **${r.label} [Failure: ${r.total} vs DC ${r.dc}]**\n\n**${actorName}** attempts the check, but falls short of the DC. The mystery remains veiled for now.`
      }
    } else {
      const interactEffect = effects.find((e) => e.type === 'interactable_state') as any
      const itemEffect = effects.find((e) => e.type === 'give_item') as any
      const xpEffect = effects.find((e) => e.type === 'award_xp') as any

      if (interactEffect) {
        const objName = String(interactEffect.interactableId).replace(/_/g, ' ')
        narration = `✨ **${actorName}** interacts with the **${objName}**, manipulating its ancient mechanisms with steady hands. The chamber hums in response as ancient energy stirs!\n\n`
      } else if (itemEffect) {
        narration = `🎒 **${actorName}** acquires **${itemEffect.item.name}** and secures it safely into the party inventory.\n\n`
      } else {
        const sceneTitle = req.state.scene?.name || 'the chamber'
        narration = `**${actorName}** acts upon their intent within **${sceneTitle}**: *"${req.message || 'proceed'}"*.\n\nYou steady your footing and assess your tactical surroundings as the echoes settle.\n\n`
      }

      if (xpEffect) {
        narration += `[XP Awarded: +${xpEffect.amount} XP]\n\n`
      }

      narration += `***\n\n### What do you do?\n* **[Awareness / Perception DC 12]** *Scan the area for further reactions or hidden threats.*\n* **[Intellect / Investigation DC 13]** *Examine the immediate outcome and magical resonance.*\n* **[Freeform Action]** *Declare your next move or speak with your companions.*`
    }
  }

  return {
    narration,
    effects,
    rolls,
    provider: 'openai',
  }
}

