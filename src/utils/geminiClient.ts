import type { DMRequest, DMResponse, GameState, Theme } from '../../shared/types'
import { DM_SYSTEM_PROMPT, buildStateContext } from '../../shared/aiPrompts'
import {
  getGeminiModelCandidates,
  GEMINI_TOOLS_CONFIG,
  processGeminiFunctionCalls,
  extractJsonAndSanitizeNarration,
  buildDMUserPrompt,
  buildFollowUpPrompt,
  buildNarrativeFallback,
  reconcileCombatEffects,
  normalizeLiveGeminiModels,
  type CuratedGeminiModel,
} from '../../shared/aiGeminiShared'
import { createStarterGameState, generateThematicTitle } from '../../shared/state'
import { generateScene, sanitizeSpec, detectThemeFromPrompt, isPeacefulTheme, resolveValidTheme, THEMES } from '../../shared/sceneBuilder'
import {
  ANTI_CLICHE_PROMPT_DIRECTIVES,
  getCreativeInspirationSpark,
  buildPremiseGenerationPrompt,
  getSillyOfflinePremise,
  extractProtagonistNameFromPremise,
  type PremiseGenerationStyle,
} from '../../shared/creativeSparks'

const GEMINI_API_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models'
const LIVE_MODELS_CACHE_KEY = 'infinity_world_live_gemini_models_v1'
const LIVE_MODELS_TTL_MS = 60 * 60 * 1000

export type LiveGeminiModel = CuratedGeminiModel

function hashKeyPrefix(key: string): string {
  return `${key.slice(0, 6)}_${key.slice(-4)}_${key.length}`
}

/**
 * Fetch live available Gemini models for the user's API key directly from Google AI's REST endpoint.
 */
export async function fetchLiveGeminiModels(
  apiKey: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<LiveGeminiModel[]> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) return []

  const keySig = hashKeyPrefix(cleanKey)
  if (!options?.forceRefresh) {
    try {
      const rawCache = localStorage.getItem(LIVE_MODELS_CACHE_KEY)
      if (rawCache) {
        const parsed = JSON.parse(rawCache)
        if (
          parsed?.keySig === keySig &&
          Array.isArray(parsed?.models) &&
          parsed.models.length > 0 &&
          typeof parsed.ts === 'number' &&
          Date.now() - parsed.ts < LIVE_MODELS_TTL_MS
        ) {
          return parsed.models as LiveGeminiModel[]
        }
      }
    } catch {}
  }

  const url = `${GEMINI_API_ENDPOINT}?pageSize=100&key=${encodeURIComponent(cleanKey)}`
  const timeoutSignal = AbortSignal.timeout(8000)
  const combinedSignal = options?.signal ? anyAbortSignal([options.signal, timeoutSignal]) : timeoutSignal

  const resp = await fetch(url, { method: 'GET', signal: combinedSignal })
  if (!resp.ok) {
    const errJson = await resp.json().catch(() => ({}))
    throw new Error(errJson?.error?.message || `HTTP ${resp.status} ${resp.statusText}`)
  }

  const data = await resp.json()
  const models = normalizeLiveGeminiModels(Array.isArray(data?.models) ? data.models : [])
  try {
    localStorage.setItem(
      LIVE_MODELS_CACHE_KEY,
      JSON.stringify({ keySig, ts: Date.now(), models })
    )
  } catch {}
  return models
}

export interface ClientGeminiOptions {
  model?: string
  maxTokens?: number
  temperature?: number
  signal?: AbortSignal
}

/**
 * Execute a Gemini AI DM interaction directly from the browser using the user's stored API key.
 * Completely eliminates Vercel serverless function cold starts, 10s execution timeouts, and hosting dependencies.
 */
export async function callClientGeminiDM(
  req: DMRequest,
  apiKey: string,
  options?: ClientGeminiOptions
): Promise<DMResponse> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error('Gemini API key is required')
  }

  const effectiveState = req.state || createStarterGameState()
  const resolvedReq: DMRequest = { ...req, state: effectiveState }

  const candidateModels = getGeminiModelCandidates(options?.model)
  const stateContext = buildStateContext(effectiveState, req.actorId)
  const systemInstruction = `${DM_SYSTEM_PROMPT}\n\n${stateContext}`
  const userPrompt = buildDMUserPrompt(resolvedReq)

  const restTools = [
    {
      functionDeclarations: GEMINI_TOOLS_CONFIG[0].functionDeclarations.map((fd) => ({
        name: fd.name,
        description: fd.description,
        parameters: fd.parametersJsonSchema,
      })),
    },
  ]

  let successfulModel = candidateModels[0]
  let candidateData: any = null
  let lastError: any = null

  for (const modelName of candidateModels) {
    try {
      const url = `${GEMINI_API_ENDPOINT}/${modelName}:generateContent?key=${encodeURIComponent(cleanKey)}`
      const payload = {
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        tools: restTools,
        generationConfig: {
          maxOutputTokens: Math.max(options?.maxTokens || 2048, 2048),
          temperature: options?.temperature !== undefined ? options.temperature : 0.7,
        },
      }

      // 15 second timeout per candidate model to support detailed Level Designer scenes
      const timeoutSignal = AbortSignal.timeout(15000)
      const combinedSignal = options?.signal
        ? anyAbortSignal([options.signal, timeoutSignal])
        : timeoutSignal

      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: combinedSignal,
      })

      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}))
        const msg = errJson?.error?.message || `HTTP ${resp.status} ${resp.statusText}`
        throw new Error(msg)
      }

      candidateData = await resp.json()
      if (candidateData?.candidates && candidateData.candidates.length > 0) {
        successfulModel = modelName
        break
      }
    } catch (mErr: any) {
      lastError = mErr
      console.warn(`[Client Gemini DM] Model ${modelName} failed (${mErr.message?.slice(0, 80)}), trying next candidate...`)
    }
  }

  if (!candidateData || !candidateData.candidates || candidateData.candidates.length === 0) {
    throw lastError || new Error('All Gemini candidate models failed to generate content')
  }

  const candidate = candidateData.candidates[0]
  const parts = candidate.content?.parts || []

  // Extract raw narration and function calls from response parts
  const rawFirstText = parts
    .filter((p: any) => typeof p.text === 'string')
    .map((p: any) => p.text)
    .join('')
  const sanitizedFirst = extractJsonAndSanitizeNarration(rawFirstText)
  let narration = sanitizedFirst.cleanText

  const functionCalls = [
    ...parts
      .filter((p: any) => Boolean(p.functionCall))
      .map((p: any) => ({
        name: p.functionCall.name,
        args: p.functionCall.args || {},
      })),
    ...sanitizedFirst.extractedCalls,
  ]

  const deferReconcile = !narration && functionCalls.length > 0
  const { effects, rolls, extraNarration, combatReason } = processGeminiFunctionCalls(functionCalls, resolvedReq, narration, {
    deferEmptyCombatReconcile: deferReconcile,
  })
  if (extraNarration) {
    narration += extraNarration
  }

  // Follow-up narrative call if Gemini emitted tool calls without descriptive text
  if (!narration && functionCalls.length > 0) {
    try {
      const followUpPrompt = buildFollowUpPrompt(systemInstruction, resolvedReq, functionCalls, rolls, effects)
      const followUpUrl = `${GEMINI_API_ENDPOINT}/${successfulModel}:generateContent?key=${encodeURIComponent(cleanKey)}`
      const followUpPayload = {
        contents: [
          {
            role: 'user',
            parts: [{ text: followUpPrompt }],
          },
        ],
        generationConfig: {
          maxOutputTokens: Math.max(options?.maxTokens || 900, 900),
          temperature: options?.temperature !== undefined ? options.temperature : 0.7,
        },
      }

      const fTimeout = AbortSignal.timeout(10000)
      const fCombined = options?.signal ? anyAbortSignal([options.signal, fTimeout]) : fTimeout
      const fResp = await fetch(followUpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(followUpPayload),
        signal: fCombined,
      })

      if (fResp.ok) {
        const fData = await fResp.json()
        const fParts = fData?.candidates?.[0]?.content?.parts || []
        const fText = fParts.filter((p: any) => typeof p.text === 'string').map((p: any) => p.text).join('')
        if (fText) {
          const sanitizedFollowUp = extractJsonAndSanitizeNarration(fText)
          narration = sanitizedFollowUp.cleanText
          const extra = processGeminiFunctionCalls(sanitizedFollowUp.extractedCalls, resolvedReq, narration, {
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
      }
    } catch (fErr: any) {
      console.warn('[Client Gemini DM] Follow-up narrative generation failed:', fErr.message)
    }
  }

  reconcileCombatEffects(effects, resolvedReq, narration, combatReason)

  if (!narration) {
    narration = buildNarrativeFallback(resolvedReq, effects, rolls)
  }

  return {
    narration,
    effects,
    rolls,
    provider: 'gemini',
  }
}

/**
 * Generate a campaign premise directly from the browser using the user's Gemini API key.
 */
export async function callClientGeminiPremise(
  params: { theme?: string; tone?: string; prompt?: string; style?: PremiseGenerationStyle },
  apiKey: string,
  options?: ClientGeminiOptions
): Promise<{ id: string; title: string; icon: string; tone: string; theme: string; text: string; protagonistName?: string }> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error('Gemini API key is required')
  }

  const theme = params.theme || 'premise_driven'
  const style: PremiseGenerationStyle = params.style === 'silly' ? 'silly' : 'standard'
  const tone = params.tone || (style === 'silly' ? 'Absurd Comedy & Satire' : 'Premise Driven')
  const prompt = params.prompt || ''
  const effectiveInspiration = style === 'silly' ? getSillyOfflinePremise().text : getCreativeInspirationSpark(theme, prompt)

  const userMsg = buildPremiseGenerationPrompt({
    theme,
    tone,
    prompt,
    style,
    themes: THEMES,
  })

  const candidateModels = getGeminiModelCandidates(options?.model)
  let lastError: any = null

  for (const modelName of candidateModels) {
    try {
      const url = `${GEMINI_API_ENDPOINT}/${modelName}:generateContent?key=${encodeURIComponent(cleanKey)}`
      const payload = {
        contents: [{ role: 'user', parts: [{ text: userMsg }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          maxOutputTokens: 600,
          temperature: style === 'silly' ? 1.15 : 0.85,
        },
      }
      const timeoutSignal = AbortSignal.timeout(10000)
      const combinedSignal = options?.signal ? anyAbortSignal([options.signal, timeoutSignal]) : timeoutSignal
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: combinedSignal,
      })

      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}))
        throw new Error(errJson?.error?.message || `HTTP ${resp.status}`)
      }

      const data = await resp.json()
      const rawText = data?.candidates?.[0]?.content?.parts
        ?.filter((p: any) => typeof p.text === 'string')
        .map((p: any) => p.text)
        .join('')

      if (rawText) {
        const parsed = JSON.parse(rawText)
        const generatedText = parsed.text || effectiveInspiration
        const validAiTheme = resolveValidTheme(parsed.theme)
        const fallbackTheme: Theme =
          theme === 'premise_driven'
            ? detectThemeFromPrompt(generatedText, parsed.title || '', 'forest')
            : (theme as Theme)
        const resolvedTheme: Theme = theme === 'premise_driven' ? validAiTheme || fallbackTheme : (theme as Theme)
        const protagonistName = extractProtagonistNameFromPremise(generatedText, parsed.protagonistName) || undefined
        return {
          id: `custom_${Date.now().toString(36)}`,
          title: parsed.title || generateThematicTitle(resolvedTheme),
          icon: parsed.icon || (style === 'silly' ? '🤪' : '⚔️'),
          tone: parsed.tone || (tone === 'Premise Driven' ? 'Adventurous' : tone),
          theme: resolvedTheme,
          text: generatedText,
          ...(protagonistName ? { protagonistName } : {}),
        }
      }
    } catch (err: any) {
      lastError = err
      console.warn(`[Client Gemini Premise] Model ${modelName} failed (${err.message?.slice(0, 80)}), trying next...`)
    }
  }

  throw lastError || new Error('All Gemini models failed to generate premise')
}

/**
 * Architect an opening 3D scene and game state directly from the browser using the user's Gemini API key.
 */
export async function callClientGeminiNewGame(
  params: { character?: any; premisePreset?: any },
  apiKey: string,
  options?: ClientGeminiOptions
): Promise<GameState> {
  const cleanKey = apiKey.trim()
  const { character, premisePreset } = params

  const manualTitle = premisePreset?.title?.trim() || ''
  const hook = premisePreset?.text || getCreativeInspirationSpark(premisePreset?.theme)

  const rawTheme = premisePreset?.theme
  const isPremiseDrivenTheme = !rawTheme || rawTheme === 'premise_driven' || rawTheme === 'auto'
  const theme: Theme = isPremiseDrivenTheme
    ? detectThemeFromPrompt(hook, manualTitle, 'ruins')
    : (rawTheme as Theme)

  const rawTone = premisePreset?.tone
  const isPremiseDrivenTone = !rawTone || rawTone === 'Premise Driven'
  const toneDesc = isPremiseDrivenTone
    ? 'Premise Driven (derive tone, mood, and atmosphere authentically from the narrative hook)'
    : rawTone

  const charName = character?.name || extractProtagonistNameFromPremise(hook, premisePreset?.protagonistName) || 'The Hero'
  const charClass = character?.archetype || 'vanguard'
  const charRace = character?.raceName || character?.race || 'Human'
  const charTraits = Array.isArray(character?.traits) ? character.traits.join(', ') : ''
  const charBio = character?.bio || ''

  const isPeaceful = isPeacefulTheme(theme) || (theme === 'forest' && !hook.toLowerCase().includes('ambush') && !hook.toLowerCase().includes('attack'))

  if (cleanKey) {
    const themeInstruction = isPremiseDrivenTheme
      ? `Premise Driven — YOU MUST select the single best-fitting starting zone theme from [${THEMES.join(', ')}] that makes the most sense for the Premise Hook (heuristic baseline suggestion: "${theme}"). Do not default to ruins unless the premise truly calls for ruins.`
      : `${theme}`

    const prompt = `You are the AI Game Master (Dungeon Master) for Infinity World.
Architect an authentic, context-appropriate 3D opening scene and introductory narration for this campaign adventure.
Campaign Title: ${manualTitle ? manualTitle : 'None provided (Please invent an evocative, epic 2-5 word adventure title for this campaign based on the hook)'}
Premise Hook: ${hook}
Narrative Tone: ${toneDesc}
Setting Theme: ${themeInstruction}
${isPremiseDrivenTheme ? 'Peaceful Exploration Hub: Determine from the Premise Hook whether the opening scene is a peaceful social/exploration hub or an active peril encounter.' : `Peaceful Exploration Hub: ${isPeaceful ? 'YES' : 'NO'}`}
Hero: ${charName} (Race: ${charRace}, Class: ${charClass}, Traits: ${charTraits || 'None'})
Hero Backstory: ${charBio}

${ANTI_CLICHE_PROMPT_DIRECTIVES}

Return JSON strictly matching this schema:
{
  "campaignTitle": "Evocative 2-5 word adventure title",
  "openingNarration": "1-2 concise, atmospheric paragraphs (2-3 sentences each) introducing the setting, immediate surroundings, and an intriguing hook.",
  "scene": {
    "name": "Location Name",
    "description": "Sensory atmosphere and description of this place",
    "theme": "${isPremiseDrivenTheme ? `Best fitting theme from: ${THEMES.join(', ')} (suggested baseline: ${theme})` : theme}",
    "layout": "${isPremiseDrivenTheme ? 'Choose best layout: boulevard | alleyway | crescent | bridge_crossing | compound | rotunda | l_shape | t_junction | island_bastion | winding_canyon | split_level | homestead | dungeon_outpost | village_square | oasis_sanctum | cathedral | chasm | courtyard | chamber_complex | cave | crossroads | open | hall | room' : (theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk') ? 'boulevard | alleyway | bridge_crossing | compound' : isPeaceful ? 'room' : 'courtyard'}",
    "mapShape": "standard | wide_boulevard | deep_corridor | l_bend | t_junction | crescent | hourglass | diagonal_pass",
    "size": "medium | large",
    "mood": "${isPremiseDrivenTheme ? 'warm | bright | dim | eerie | misty' : theme === 'tavern' ? 'warm' : 'dim'}",
    "intentionalProps": true,
    "terrainFeatures": [
      { "kind": "road | highway | alley | river | canal | bridge | plaza | elevated_terrace | sunken_pit | chasm_cut | hazard_zone | cliff_ledge | island_platform | ritual_dais | ambush_balcony | secret_alcove | sniper_nest | collapsed_breach | camp_perimeter", "orientation": "ns | ew | diagonal", "position": "center | north | south | east | west | flanks", "width": 2 }
    ],
    // Note: Do NOT combine natural outdoor themes (island, forest, desert, plains) with walled layouts (chamber_complex, room, hall). For buildings on beaches/wilderness (villas, backrooms, estates), use layout "homestead"|"oasis_sanctum"|"open" with a walkable "structures" entry ("temple_sanctum"|"tavern_inn"|"cottage") + exterior props.
    "structures": [
      { "kind": "cottage | tavern_inn | barn | stone_dungeon | ruined_keep | temple_sanctum | smithy_shop | guard_barracks | tech_bunker | wizard_tower | watchtower_post | market_bazaar", "name": "Walkable building or ruin name", "placement": "north | northwest | northeast | west | east" }
    ],
    "props": [
      { "type": "thematic asset (e.g. steampunk: steam_boiler, coal_cart, clockwork_kiosk, steam_pipe, clockwork_gear, aether_coil, airship_dock, gas_lamp, crane_gantry; city: skyscraper, city_car, market_stall, street_light, crane_gantry; cyberpunk: arcology_spire, hover_car, cyber_kiosk, holo_billboard, holo_command_table, server_mainframe; castle/plains: siege_catapult, ballista_turret, merchant_wagon, wooden_watchtower, camp_tent_pavilion, banner_war_standard; crypt/temple: arcane_circle, gibbet_cage, collapse_trap, statue_gargoyle_perch, treasure_hoard, alchemist_workbench)", "count": 3, "placement": "row_north | row_south | row_east | row_west | avenue_flank | line_ns | line_ew | curbside | convoy | sidewalk_row | market_row | colonnade | barricade_line | encampment_ring | ambush_corridor | ritual_circle | siege_line | flanking | high_ground | clustered" }
    ],
    "interactables": [
      { "type": "chest | lever | altar | brazier | bookstand | portal | door | well | sign", "name": "Interactive Story Object", "description": "Sensory clue or mechanism", "placement": "center | high_ground | north | edge | corner", "state": "closed | locked | unlit", "hidden": false },
      { "type": "chest | lever | portal", "name": "Concealed Secret Cache or Switch", "description": "Hidden clue or secret cache discoverable by investigation", "placement": "corner", "state": "locked", "hidden": true }
    ],
    "npcs": [
      { "name": "Story NPC Name", "role": "Occupation or Faction Role", "description": "Visual appearance", "disposition": "friendly | neutral", "dialogue": "Punchy in-character greeting tied to the hook", "lore": "Secret knowledge or rumor", "placement": "sidewalk_row | market_row | center | north" }
    ],
    "enemies": [
      { "template": "thematic creature ID", "name": "Faction Foe Name", "count": 1, "placement": "high_ground | chokepoint | flanking | barricade_line" }
    ],
    "exits": [
      { "label": "Story-Named Exit", "leadsTo": "Next narrative destination", "side": "north | east | west | south" }
    ]
  }
}`

    const candidateModels = getGeminiModelCandidates(options?.model)
    for (const modelName of candidateModels) {
      try {
        const url = `${GEMINI_API_ENDPOINT}/${modelName}:generateContent?key=${encodeURIComponent(cleanKey)}`
        const payload = {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            maxOutputTokens: 2500,
            temperature: 0.75,
          },
        }
        const timeoutSignal = AbortSignal.timeout(15000)
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: timeoutSignal,
        })

        if (resp.ok) {
          const data = await resp.json()
          const rawText = data?.candidates?.[0]?.content?.parts
            ?.filter((p: any) => typeof p.text === 'string')
            .map((p: any) => p.text)
            .join('')
          if (rawText) {
            const aiResult = JSON.parse(rawText)
            if (aiResult?.scene) {
              const aiTheme = resolveValidTheme(aiResult.scene.theme)
              const resolvedTheme: Theme = isPremiseDrivenTheme ? aiTheme || theme : theme
              const assignedTitle =
                manualTitle || aiResult.campaignTitle || aiResult.scene?.name || generateThematicTitle(resolvedTheme)
              const spec = sanitizeSpec(aiResult.scene, resolvedTheme)
              spec.theme = resolvedTheme
              const sceneId = `scene_${Date.now().toString(36)}`
              const generatedScene = generateScene(spec, sceneId)

              return createStarterGameState({
                character,
                premisePreset: {
                  ...premisePreset,
                  title: assignedTitle,
                  theme: resolvedTheme,
                },
                customScene: generatedScene,
                openingNarration: aiResult.openingNarration,
              })
            }
          }
        }
      } catch (err: any) {
        console.warn(`[Client Gemini NewGame] Model ${modelName} failed (${err.message?.slice(0, 80)}), trying next...`)
      }
    }
  }

  return createStarterGameState({ character, premisePreset })
}

/**
 * Utility to combine multiple abort signals
 */
function anyAbortSignal(signals: AbortSignal[]): AbortSignal {
  const controller = new AbortController()
  for (const s of signals) {
    if (s.aborted) {
      controller.abort()
      return controller.signal
    }
    s.addEventListener('abort', () => controller.abort(), { once: true })
  }
  return controller.signal
}

