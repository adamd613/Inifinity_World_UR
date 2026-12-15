import express from 'express'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import type { GameState, DMRequest, Theme } from '../shared/types.js'
import { askDM, getAvailableProviders, getDefaultProvider } from './ai/provider.js'
import { getGeminiModelCandidates } from './ai/gemini.js'
import { normalizeLiveGeminiModels } from '../shared/aiGeminiShared.js'
import { bakeSceneGlb, isBlenderAvailable } from './baker.js'
import { synthesizeFreeNarration, getTtsEngineInfo } from './tts.js'
import { createPartyMember } from '../shared/rules.js'
import { generateScene, defaultSpec, sanitizeSpec, detectThemeFromPrompt, isPeacefulTheme, resolveValidTheme, THEMES } from '../shared/sceneBuilder.js'
import { enterScene, createStarterGameState, generateThematicTitle } from '../shared/state.js'
import { applyDMResponseToState, executeUEAction, runUeTacticalQuery } from './ueEngine.js'
import {
  ANTI_CLICHE_PROMPT_DIRECTIVES,
  getCreativeInspirationSpark,
  buildPremiseGenerationPrompt,
  getSillyOfflinePremise,
  extractProtagonistNameFromPremise,
  type PremiseGenerationStyle,
} from '../shared/creativeSparks.js'

dotenv.config()

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()
const PORT = process.env.IW_SERVER_PORT || 8787

// Vercel serverless URL & body normalization middleware (MUST run before express.json)
app.use((req, _res, next) => {
  // 1. Check query parameter from vercel.json rewrite: /api?endpoint=chat -> /api/chat
  if (req.query?.endpoint) {
    const ep = Array.isArray(req.query.endpoint) ? req.query.endpoint.join('/') : req.query.endpoint
    req.url = `/api/${ep}`
  } else if (req.query?.path) {
    const p = Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path
    req.url = `/api/${p}`
  } else {
    try {
      const parsed = new URL(req.url, 'http://localhost')
      const ep = parsed.searchParams.get('endpoint') || parsed.searchParams.get('path')
      if (ep) {
        req.url = `/api/${ep}`
      }
    } catch {}
  }

  // 2. Check proxy headers
  const matchedPath =
    (req.headers && (req.headers['x-matched-path'] || req.headers['x-vercel-matched-path'] || req.headers['x-invoke-path'] || req.headers['x-forwarded-uri'])) ||
    req.originalUrl

  if (typeof matchedPath === 'string' && matchedPath.startsWith('/api/')) {
    req.url = matchedPath.split('?')[0]
  }

  // 3. Parse JSON body if passed as string by serverless runtime
  if (typeof req.body === 'string') {
    try {
      req.body = JSON.parse(req.body)
      ;(req as any)._body = true
    } catch {}
  } else if (req.body !== undefined && req.body !== null && typeof req.body === 'object') {
    ;(req as any)._body = true
  }

  // 4. Intelligent fallback routing if req.url is bare /api or /
  if (req.url === '/api' || req.url === '/api/' || req.url === '/' || req.url === '') {
    if (req.method === 'POST') {
      const body = req.body || {}
      if (body.kind || body.actorId || body.message !== undefined || (body.state && body.state.scene)) {
        req.url = '/api/chat'
      } else if (body.character || body.premisePreset) {
        req.url = '/api/new-game'
      } else if (body.geminiApiKey !== undefined || body.openaiApiKey !== undefined || body.defaultProvider !== undefined) {
        req.url = '/api/settings'
      } else if (body.blueprint || body.id) {
        req.url = '/api/bake'
      } else if (body.theme || body.tone || body.prompt) {
        req.url = '/api/generate-premise'
      }
    } else if (req.method === 'GET') {
      req.url = '/api/health'
    }
  }

  next()
})

app.use(express.json({ limit: '10mb' }))

// Serve baked GLB files
const GENERATED_DIR = path.resolve(__dirname, '..', 'public', 'generated')
app.use('/generated', express.static(GENERATED_DIR))

// Health & configuration status
app.get(['/api/health', '/health'], (_req, res) => {
  const ue5ProjectReady = fs.existsSync(
    path.resolve(__dirname, '..', 'unreal_project', 'InfinityWorldUE', 'InfinityWorldUE.uproject')
  )
  let pbrOverridesCount = 0
  try {
    const manifestPath = path.resolve(__dirname, '..', 'public', 'assets', 'manifest.json')
    if (fs.existsSync(manifestPath)) {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
      pbrOverridesCount = m?.overrides ? Object.keys(m.overrides).length : 0
    }
  } catch {}
  res.json({
    ok: true,
    providers: getAvailableProviders(),
    defaultProvider: getDefaultProvider(),
    blender: isBlenderAvailable(),
    ue5ProjectReady,
    pbrOverridesCount,
    tts: getTtsEngineInfo(),
  })
})

// Live Gemini model discovery for browser or server-env keys
app.get(['/api/gemini-models', '/gemini-models'], async (req, res) => {
  const apiKey = ((req.headers['x-gemini-api-key'] as string) || process.env.GEMINI_API_KEY || '').trim()
  if (!apiKey) {
    res.status(400).json({ ok: false, error: 'No Gemini API key configured', models: [] })
    return
  }
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(8000) }
    )
    if (!resp.ok) {
      const errJson = await resp.json().catch(() => ({}))
      res.status(resp.status).json({
        ok: false,
        error: errJson?.error?.message || `HTTP ${resp.status}`,
        models: [],
      })
      return
    }
    const data = await resp.json()
    const models = normalizeLiveGeminiModels(Array.isArray(data?.models) ? data.models : [])
    res.json({ ok: true, models })
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Failed to fetch Gemini models', models: [] })
  }
})

// Generate custom or AI-inspired campaign premise
app.post(['/api/generate-premise', '/generate-premise'], async (req, res) => {
  try {
    const { theme = 'premise_driven', tone = 'Premise Driven', prompt = '' } = req.body
    const style: PremiseGenerationStyle = req.body?.style === 'silly' ? 'silly' : 'standard'
    const effectiveTone = tone || (style === 'silly' ? 'Absurd Comedy & Satire' : 'Premise Driven')
    const userGeminiKey = (req.headers['x-gemini-api-key'] as string) || req.body.geminiApiKey || process.env.GEMINI_API_KEY
    const userOpenAIKey = (req.headers['x-openai-api-key'] as string) || req.body.openaiApiKey || process.env.OPENAI_API_KEY

    const effectiveInspiration = style === 'silly' ? getSillyOfflinePremise().text : getCreativeInspirationSpark(theme, prompt)
    const userMsg = buildPremiseGenerationPrompt({
      theme,
      tone: effectiveTone,
      prompt,
      style,
      themes: THEMES,
    })

    const formatGeneratedPremise = (parsed: any) => {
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
        tone: parsed.tone || (effectiveTone === 'Premise Driven' ? 'Adventurous' : effectiveTone),
        theme: resolvedTheme,
        text: generatedText,
        ...(protagonistName ? { protagonistName } : {}),
      }
    }

    if (userGeminiKey) {
      try {
        const { GoogleGenAI } = await import('@google/genai')
        const ai = new GoogleGenAI({ apiKey: userGeminiKey })
        const candidateModels = getGeminiModelCandidates()

        let resp: any = null
        for (const model of candidateModels) {
          try {
            resp = await ai.models.generateContent({
              model,
              contents: userMsg,
              config: {
                responseMimeType: 'application/json',
                temperature: style === 'silly' ? 1.15 : 0.85,
                abortSignal: AbortSignal.timeout(5000),
              },
            })
            if (resp?.text) {
              console.log(`[Premise Generator] Generated ${style} premise using ${model}`)
              break
            }
          } catch (modelErr: any) {
            console.warn(`[Premise Generator] Model ${model} failed (${modelErr.message?.slice(0, 80)}), trying next candidate...`)
          }
        }

        if (resp?.text) {
          res.json(formatGeneratedPremise(JSON.parse(resp.text)))
          return
        }
      } catch (geminiOuterErr: any) {
        console.warn('[Premise Generator] Gemini premise generation failed, checking OpenAI or fallback:', geminiOuterErr.message)
      }
    }

    if (userOpenAIKey) {
      try {
        const { OpenAI } = await import('openai')
        const openai = new OpenAI({ apiKey: userOpenAIKey })
        const comp = await openai.chat.completions.create({
          model: process.env.OPENAI_MODEL || 'gpt-4o',
          messages: [{ role: 'user', content: userMsg }],
          temperature: style === 'silly' ? 1.15 : 0.85,
          response_format: { type: 'json_object' },
        })
        const content = comp.choices[0]?.message?.content
        if (content) {
          res.json(formatGeneratedPremise(JSON.parse(content)))
          return
        }
      } catch (openAiErr: any) {
        console.warn('[Premise Generator] OpenAI generation failed, using procedural fallback:', openAiErr.message)
      }
    }

    if (style === 'silly') {
      const sillyFallback = getSillyOfflinePremise()
      res.json({
        id: `custom_${Date.now().toString(36)}`,
        title: sillyFallback.title,
        icon: sillyFallback.icon,
        tone: sillyFallback.tone,
        theme: theme === 'premise_driven' ? sillyFallback.theme : theme,
        text: sillyFallback.text,
      })
      return
    }

    // Procedural Fallback Generator (if AI key not yet set or offline)
    const titles: Record<string, string[]> = {
      crypt: ['Tomb of the Obsidian King', 'The Weeping Catacombs', 'Cenotaph of Broken Oaths', 'Shadows of the Ashen Vault'],
      forest: ['Curse of the Whispering Boughs', 'The Sylvan Eclipse', 'Heart of the Thornwood', 'Wrath of the Greenwood'],
      tavern: ['The Smuggler’s Reckoning', 'Night of the Crimson Tankard', 'A Conspiracy at Lowspire', 'The Gilded Trap'],
      cavern: ['The Abyssal Vein', 'Hollow of the Blind Wurm', 'Descent into Echoing Deep', 'Veins of Sunken Silver'],
      temple: ['The Sunstone Heresy', 'Sanctum of the Silent Star', 'Chrono-Forge of Eternity', 'The Clockwork Prophecy'],
      village: ['The Black Marsh Tithe', 'Strangers of Duskhaven', 'Night of the Red Harvest', 'Siege of Oakhollow'],
      swamp: ['The Drowned Idol', 'Mire of the Pale Witch', 'The Sunken Sepulcher', 'Fever of the Bog Reavers'],
      ruins: ['Remnants of the Sky-Citadel', 'The Sunken Colosseum', 'Echoes of the High Arcanum', 'Citadel of Glass and Ash'],
      volcano: ['Caldera of the Molten Drake', 'Ashfall Fissure', 'The Cinder Spire', 'Furnace of the Under-King'],
      glacier: ['Precipice of Frozen Rime', 'Tomb of the Frost Titan', 'Blizzard of the Weeping Ice', 'The Permafrost Vault'],
      astral: ['The Spectral Convergence', 'Drift of the Astral Wayfarers', 'Citadel of the Starlight Beacon', 'The Ethereal Vault'],
      sky: ['Floating Sanctuary of Aetheria', 'Spire of the Tempest Cloud', 'Gardens of the Wind Sovereign', 'The Skyward Citadel'],
      abyssal: ['Crucible of the Nether-Pit', 'Demon-Gate of Brimstone', 'The Soul-Forge Chasm', 'Bastion of the Blood Oath'],
      space: ['The Derelict Starlight Engine', 'Void-Drift of the Astral Maw', 'Orbital Bastion Alpha', 'The Starlit Ruin'],
      celestial: ['The Empyrean Solar Court', 'Radiance of the Dawn-Well', 'Sanctuary of the Sun-Gems', 'Colonnade of the Ascended Archons'],
      ocean: ['The Leviathan Abyss', 'Galleon of the Drowned Corsair', 'Maelstrom Trench', 'Secrets of the Sunken Flagship'],
      island: ['The Forbidden Coral Atoll', 'Castaway Shore of Skulls', 'Lagoon of the Siren Queen', 'The Palm Isle Sanctuary'],
      city: ['Shadows of the Concrete Jungle', 'Blackout at Metro Plaza', 'The High-Rise Syndicate', 'Sirens Over Midtown'],
      cyberpunk: ['Protocol Zero: Neo-Veridia', 'Ghost in the Arcology Spire', 'Neon Rain & Chrome Blood', 'The Quantum Black-Market'],
      steampunk: ['Gears of the Brass Citadel', 'The Clockwork Foundry', 'Aether & Ironclad', 'Conspiracy at Sky-Dock'],
      sanguine: ['Court of the Blood Countess', 'Masquerade of the Crimson Fang', 'The Midnight Sarcophagus', 'Chalice of the Undying'],
      castle: ['Siege of the High Bailey', 'The King’s Treason', 'Shadow of the Iron Keep', 'The Poisoned Scepter'],
      sewer: ['The Slime-Cistern Rebellion', 'Vault of the Under-Guild', 'Night of the Sewer Reavers', 'The Poison Canal'],
      mountain: ['Grip of the Alpine Blizzard', 'Roost of the Cloud-Roc', 'The Jagged Crag Pass', 'Echoes of Mount Sorrow'],
      plains: ['Wrath of the Prairie Fire', 'The Windmill Outpost', 'The Golden Basin Stampede', 'Highwaymen of the Steppe'],
      desert: ['The Sun-Drowned Oasis', 'Pylons of the Salt Wastes', 'Wrath of the Dune Stalkers', 'Mirage of the Sunken Spires'],
    }

    const hooks: Record<string, string[]> = {
      crypt: ['Tomb robbers breached the sarcophagus of the Ashen Sovereign, waking blind skeletal sentinels who guard the burial crown. Your party descends into the crypt seeking the source of the tremor before the dead march upon the valley.'],
      forest: ['The ancient trees have begun to weep glowing crimson resin, and travelers along the old highway are disappearing into the fog. Armed with iron and torchlight, your party enters the primordial wood to uncover the dark ritual taking root.'],
      tavern: ['What was meant to be a quiet drink at the crossroads turns into a desperate struggle when a wounded messenger collapses at your table, bearing an unbroken signet ring and warning that assassins are already surrounding the inn.'],
      cavern: ['The mining tunnels beneath Mount Sorrow broke into an uncharted underworld of glowing crystal pillars and ancient aqueducts. Now the miners refuse to return, and only your party has the courage to explore the depths.'],
      temple: ['The eternal beacon of the Sunstone has flickered out for the first time in a thousand years. Dark zealots swarm the temple steps, and only your party stands between the shrine and total oblivion.'],
      village: ['A chilling mist has rolled off the moors, isolating the border settlement from the rest of the kingdom. With livestock slaughtered and shadows moving along the palisade, the villagers look to your party for salvation.'],
      swamp: ['The marsh witch of Grey Hollow has sent swarms of bloated bog-leeches toward the frontier causeway. Guided by phosphorescent corpse-candles, your party must navigate treacherous bogs to cleanse the sunken altar.'],
      ruins: ['Lightning struck the shattered triumphal arch of the Sky-Citadel, bringing ancient marble centurions back to mechanical life. Your party must fight your way inside and disable the central power core before the automatons overrun the province.'],
      volcano: ['A surge of fiery tremors has cracked the basalt caldera, unleashing magma streams and ash-born horrors into the valley. Your party must delve into the volcanic crater to quell the primordial fire.'],
      glacier: ['A melting ice wall at the head of the glacier has revealed the perfectly preserved war galley of frost giants who drowned ten millennia ago. Your party braves howling polar gales to retrieve their relic before the frost claims you.'],
      astral: ['Spectral monoliths drifting upon shimmering aurora currents have aligned for the first time in an eon, revealing a pathway to an ethereal vault. Your party traverses weightless starlight platforms to claim the celestial treasure.'],
      sky: ['Hovering high above the cloud ocean, the gravity runes anchoring the floating marble sanctuary have begun to flicker. Your party must cross the wind bridges and restore the celestial wards before the sanctuary plummets.'],
      abyssal: ['Sulfurous fumes and demonic wails rise from a jagged nether-chasm cracked open in the scorched earth. Your party descends into the abyss to sever the infernal chains fueling a dark soul forge.'],
      space: ['Drifting through the cold void among constellations, a derelict astral research vessel has reactivated its automated defense turrets and distress beacon. Your party seals your helms and boards the orbital hull to prevent a core meltdown.'],
      celestial: ['Golden dawnlight blazes across the marble terraces of the Empyrean Court. An ancient solar decree has summoned your party before the Archons as an eclipse shadow encroaches upon the higher spheres.'],
      ocean: ['A rogue tidal surge drew your vessel into the eye of a perpetual hurricane, where the shattered hulks of fifty lost galleons float trapped together. Sahuagin boarding raiders scale the hull as a colossal shadow rises from the sea trenches below.'],
      island: ['Shipwrecked on the pristine sands of a secluded tropical atoll, your party discovers ancient driftwood idols and freshwater springs guarded by siren songs and hidden corsair caches.'],
      city: ['A citywide power grid surge has locked down the downtown financial district as syndicate convoys and rogue security drones block the avenues. Your party steps onto the rain-slicked asphalt to uncover the conspiracy at the heart of the metropolis.'],
      cyberpunk: ['Towering holographic billboards flicker above the rain-slicked skyways of Neo-Veridia as a rogue corporate AI hijacks the sector security grid. Your squad drops onto the neon plaza to breach the central arcology core.'],
      steampunk: ['Plumes of pressurized steam billow across riveted brass catwalks and Victorian cobblestone lanes as the Grand Airship Dock sounds the alarm. Your party steps between roaring copper boilers and spinning clockwork gears to stop a plot against the central Aether-Dynamo.'],
      sanguine: ['The vampire lord’s grand masquerade ball has locked its iron gates, and your party has one hour to find the cure before the crimson feast begins.'],
      castle: ['The King’s coronation feast was interrupted when the drawbridge cables snapped and heraldic armor in the Great Hall began attacking the guests. Your party draws steel to protect the royal family and uncover the traitor within the guard.'],
      sewer: ['Toxic green runoff in the lower aqueducts has spawned mutated bog-crawlers that are prying open drainage grates into market basements. Your party wades into the dark brick cisterns to locate the illegal alchemy lab.'],
      mountain: ['An avalanche severed the only goat trail across the jagged pass, leaving your party stranded near a ruined mountaintop monastery where giant cloud-rocs hunt in the howling alpine winds.'],
      plains: ['A prairie grass fire driven by gale-force winds is sweeping across the grasslands toward an isolated homestead holding imperial couriers. Armed with wagons and magic, your party races to hold the defensive perimeter.'],
      desert: ['A violent sandstorm stripped away the dunes to expose the limestone pylons of an oasis sanctum buried for three thousand years. With nomad water-merchants disappearing into the dunes, your party ventures into the blazing sands.'],
    }

    const validThemes = Object.keys(titles)
    const effectiveTheme = theme === 'premise_driven'
      ? (detectThemeFromPrompt(effectiveInspiration, '', 'forest') as string)
      : theme
    const chosenTitles = titles[effectiveTheme] || titles.crypt
    const chosenHooks = hooks[effectiveTheme] || hooks.crypt
    const title = chosenTitles[Math.floor(Math.random() * chosenTitles.length)]
    const hook = chosenHooks[Math.floor(Math.random() * chosenHooks.length)]

    const themeIcons: Record<string, string> = {
      crypt: '💀',
      forest: '🌲',
      tavern: '🍺',
      cavern: '💎',
      temple: '🏛️',
      village: '🏡',
      swamp: '🌑',
      ruins: '🌀',
      volcano: '🌋',
      glacier: '❄️',
      astral: '🌌',
      sky: '☁️',
      abyssal: '🔥',
      space: '🚀',
      celestial: '☀️',
      ocean: '🌊',
      island: '🏝️',
      city: '🏙️',
      cyberpunk: '🌆',
      steampunk: '⚙️',
      sanguine: '🩸',
      castle: '🏰',
      sewer: '🐀',
      mountain: '🏔️',
      plains: '🌾',
      desert: '🏜️',
    }

    const text = prompt ? `${prompt} ${hook}` : hook
    const protagonistName = extractProtagonistNameFromPremise(text) || undefined
    res.json({
      id: `custom_${Date.now().toString(36)}`,
      title,
      icon: themeIcons[effectiveTheme] || '⚔️',
      tone,
      theme: theme === 'premise_driven' ? effectiveTheme : theme,
      text,
      ...(protagonistName ? { protagonistName } : {}),
    })
  } catch (err: any) {
    console.error('Error generating premise:', err)
    res.status(500).json({ error: err.message })
  }
})

// Ask Dungeon Master
app.post(['/api/chat', '/chat'], async (req, res) => {
  try {
    const rawBody = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {}
    const dmReq = rawBody as DMRequest
    if (!dmReq.state) {
      dmReq.state = createStarterGameState()
    }
    const userGeminiKey = (req.headers['x-gemini-api-key'] as string) || (dmReq as any).geminiApiKey || process.env.GEMINI_API_KEY
    const userOpenAIKey = (req.headers['x-openai-api-key'] as string) || (dmReq as any).openaiApiKey || process.env.OPENAI_API_KEY
    const userProvider = ((req.headers['x-ai-provider'] as string) || dmReq.provider) as any
    const geminiModel = (req.headers['x-gemini-model'] as string) || (dmReq as any).geminiModel
    const openaiModel = (req.headers['x-openai-model'] as string) || (dmReq as any).openaiModel
    const maxTokens = req.headers['x-max-tokens'] ? parseInt(req.headers['x-max-tokens'] as string, 10) : undefined
    const temperature = req.headers['x-temperature'] ? parseFloat(req.headers['x-temperature'] as string) : undefined

    const response = await askDM(dmReq, {
      geminiKey: userGeminiKey,
      openaiKey: userOpenAIKey,
      provider: userProvider,
      geminiModel,
      openaiModel,
      maxTokens,
      temperature,
    })
    res.json(response)
  } catch (err: any) {
    console.error('[API /api/chat Error]:', err)
    res.status(500).json({ error: err.message })
  }
})

// Authoritative UE5 RPG Engine: deterministic combat, movement, rests, camp, abilities, items & skill checks
app.post(['/api/ue/action', '/ue/action'], (req, res) => {
  try {
    const rawBody = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {}
    const result = executeUEAction(rawBody)
    res.json(result)
  } catch (err: any) {
    console.error('[API /api/ue/action Error]:', err)
    res.status(500).json({ ok: false, error: err?.message || 'UE Engine action failed' })
  }
})

// Authoritative UE5 AI DM Chat: runs askDM AND applies all returned effects[]/rolls/XP to GameState
app.post(['/api/ue/chat', '/ue/chat'], async (req, res) => {
  try {
    const rawBody = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {}
    const dmReq = rawBody as DMRequest
    if (!dmReq.state || !dmReq.state.scene) {
      dmReq.state = createStarterGameState()
    }
    const actorId = (rawBody.actorId || rawBody.activeEntityId || dmReq.state?.leaderId || '') as string
    dmReq.actorId = actorId
    if (!dmReq.kind) dmReq.kind = 'action'

    const userGeminiKey = (req.headers['x-gemini-api-key'] as string) || (dmReq as any).geminiApiKey || process.env.GEMINI_API_KEY
    const userOpenAIKey = (req.headers['x-openai-api-key'] as string) || (dmReq as any).openaiApiKey || process.env.OPENAI_API_KEY
    const userProvider = ((req.headers['x-ai-provider'] as string) || dmReq.provider) as any
    const geminiModel = (req.headers['x-gemini-model'] as string) || (dmReq as any).geminiModel
    const openaiModel = (req.headers['x-openai-model'] as string) || (dmReq as any).openaiModel
    const maxTokens = req.headers['x-max-tokens'] ? parseInt(req.headers['x-max-tokens'] as string, 10) : undefined
    const temperature = req.headers['x-temperature'] ? parseFloat(req.headers['x-temperature'] as string) : undefined

    const dmResp = await askDM(dmReq, {
      geminiKey: userGeminiKey,
      openaiKey: userOpenAIKey,
      provider: userProvider,
      geminiModel,
      openaiModel,
      maxTokens,
      temperature,
    })

    const applied = applyDMResponseToState(dmReq.state, dmResp, {
      kind: dmReq.kind,
      message: dmReq.message,
      actorId,
    })
    res.json(applied)
  } catch (err: any) {
    console.error('[API /api/ue/chat Error]:', err)
    res.status(500).json({ ok: false, error: err?.message || 'UE Engine AI DM chat failed' })
  }
})

// Authoritative UE5 Tactical Grid Query: reachable tiles, A* path & distance
app.post(['/api/ue/tactical-query', '/ue/tactical-query'], (req, res) => {
  try {
    const rawBody = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {}
    res.json(runUeTacticalQuery(rawBody))
  } catch (err: any) {
    console.error('[API /api/ue/tactical-query Error]:', err)
    res.status(500).json({ ok: false, error: err?.message || 'Tactical query failed' })
  }
})

// Trigger Blender scene bake
app.post(['/api/bake', '/bake'], async (req, res) => {
  try {
    const rawBody = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {}
    const blueprint = rawBody
    if (!blueprint || !blueprint.id) {
      res.status(400).json({ ok: false, error: 'Invalid SceneBlueprint' })
      return
    }
    const result = await bakeSceneGlb(blueprint)
    res.json(result)
  } catch (err: any) {
    console.error('[API /api/bake Error]:', err)
    res.status(500).json({ ok: false, error: err.message })
  }
})

function saveEnvVar(key: string, value: string) {
  if (process.env.VERCEL) return
  try {
    const envPath = path.resolve(__dirname, '..', '.env')
    let content = ''
    if (fs.existsSync(envPath)) {
      content = fs.readFileSync(envPath, 'utf8')
    }
    const regex = new RegExp(`^${key}=.*$`, 'm')
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`)
    } else {
      content += `\n${key}=${value}`
    }
    fs.writeFileSync(envPath, content, 'utf8')
  } catch (e) {
    console.warn(`[saveEnvVar] Notice: Could not persist ${key} to disk (read-only environment):`, e)
  }
}

// Update runtime settings & save API keys
app.post(['/api/settings', '/settings'], (req, res) => {
  try {
    const { geminiApiKey, openaiApiKey, defaultProvider } = req.body
    if (typeof geminiApiKey === 'string') {
      process.env.GEMINI_API_KEY = geminiApiKey.trim()
      saveEnvVar('GEMINI_API_KEY', geminiApiKey.trim())
    }
    if (typeof openaiApiKey === 'string') {
      process.env.OPENAI_API_KEY = openaiApiKey.trim()
      saveEnvVar('OPENAI_API_KEY', openaiApiKey.trim())
    }
    if (defaultProvider) {
      process.env.DEFAULT_PROVIDER = defaultProvider
      saveEnvVar('DEFAULT_PROVIDER', defaultProvider)
    }

    res.json({
      ok: true,
      providers: getAvailableProviders(),
      defaultProvider: getDefaultProvider(),
      blender: isBlenderAvailable(),
    })
  } catch (err: any) {
    console.error('[API /api/settings Error]:', err)
    res.status(500).json({ error: err.message })
  }
})

async function generateOpeningSceneWithAI(
  premise: any,
  character: any,
  userKeys?: { geminiKey?: string; openaiKey?: string }
): Promise<{ scene?: any; openingNarration?: string; campaignTitle?: string } | null> {
  const geminiKey = userKeys?.geminiKey || process.env.GEMINI_API_KEY
  const openaiKey = userKeys?.openaiKey || process.env.OPENAI_API_KEY
  const manualTitle = premise?.title?.trim() || ''
  const hook = premise?.text || getCreativeInspirationSpark(premise?.theme)

  const rawTheme = premise?.theme
  const isPremiseDrivenTheme = !rawTheme || rawTheme === 'premise_driven' || rawTheme === 'auto'
  const theme: Theme = isPremiseDrivenTheme
    ? detectThemeFromPrompt(hook, manualTitle, 'ruins')
    : (rawTheme as Theme)

  const rawTone = premise?.tone
  const isPremiseDrivenTone = !rawTone || rawTone === 'Premise Driven'
  const toneDesc = isPremiseDrivenTone
    ? 'Premise Driven (derive tone, mood, and atmosphere authentically from the narrative hook)'
    : rawTone

  const charName = character?.name || extractProtagonistNameFromPremise(hook, premise?.protagonistName) || 'The Hero'
  const charClass = character?.archetype || 'vanguard'
  const charRace = character?.raceName || character?.race || 'Human'
  const charTraits = Array.isArray(character?.traits) ? character.traits.join(', ') : ''
  const charBio = character?.bio || ''

  const isPeaceful = isPeacefulTheme(theme) || (theme === 'forest' && !hook.toLowerCase().includes('ambush') && !hook.toLowerCase().includes('attack'))

  let layoutGuide = 'room'
  let propsGuide = ''
  let interactablesGuide = ''
  let npcsGuide = ''
  let enemiesGuide = ''
  let moodGuide = 'dim'

  if (theme === 'tavern') {
    layoutGuide = '"room" or "chamber_complex"'
    moodGuide = 'warm'
    propsGuide = `[
      { "type": "table", "count": 6 },
      { "type": "barrel", "count": 6 },
      { "type": "crate", "count": 4 },
      { "type": "bookshelf", "count": 2 }
    ]`
    interactablesGuide = `[
      { "type": "bookstand", "name": "Barkeeper's Ledger", "description": "Stained oak guestbook tracking tabs and caravan rumors", "placement": "edge" },
      { "type": "sign", "name": "Tavern Notice Board", "description": "Bounties and regional rumors", "placement": "edge" },
      { "type": "chest", "name": "Innkeeper's Strongbox", "description": "Heavy brass-bound chest behind the counter", "placement": "corner" }
    ]`
    npcsGuide = `[
      {
        "name": "Garrick the Barkeep",
        "role": "Tavernkeeper & Frontier Rumor Broker",
        "description": "A robust, jovial tavernkeeper wiping down the bar with a rag and watching the room with sharp, knowing eyes",
        "disposition": "friendly",
        "dialogue": "Keep your voices low and warm your boots by the hearth. Ever since the old seals up on the ridge cracked, the garrison has doubled its patrols. What news from the road?",
        "lore": "Knows about mysterious ash falling from the ridges and whispered bounties on missing scouts."
      },
      {
        "name": "Old Brand",
        "role": "Scarred Veteran of the Border Wars",
        "description": "A grizzled veteran nursing a horn of dark ale in the shadowy corner booth",
        "disposition": "neutral",
        "dialogue": "I know that look in your eyes, travelers. Don't go trusting the quiet in these parts—whatever stirred in the deep earth has the wildlife fleeing down from the high passes.",
        "lore": "Knows the tactical layout of the surrounding ruins and warns of ambush choke points."
      },
      {
        "name": "Lyra the Minstrel",
        "role": "Traveling Chronicler & Arcane Balladeer",
        "description": "A quick-witted traveling bard tuning her silver-strung lute beside the warm hearth",
        "disposition": "friendly",
        "dialogue": "The couriers from the eastern pass speak of strange runes glowing in the night. If your blades are sharp and your wits intact, there is coin and glory in untangling that riddle.",
        "lore": "Possesses an ancient fragment of a ballad describing the seal's original binding verses."
      }
    ]`
    enemiesGuide = `[] // PEACEFUL SOCIAL START! 0 enemies! Never spawn enemies in a peaceful tavern.`
  } else if (theme === 'forest') {
    layoutGuide = '"open" or "crossroads"'
    moodGuide = 'bright'
    propsGuide = `[
      { "type": "tree", "count": 12 },
      { "type": "bush", "count": 8 },
      { "type": "rock", "count": 4 },
      { "type": "water", "count": 2 }
    ]`
    interactablesGuide = `[
      { "type": "campfire", "name": "Trail Campfire", "description": "Warm glowing embers in a circle of stones", "placement": "center" },
      { "type": "well", "name": "Ancient Overgrown Well", "description": "Carved stone well sacred to old woodland spirits", "placement": "edge" },
      { "type": "chest", "name": "Hunter's Cache", "description": "Hollow log stash wrapped in oiled canvas", "placement": "random" }
    ]`
    npcsGuide = `[
      {
        "name": "Ranger Kimberly",
        "role": "Woodland Scout & Trail Warden",
        "description": "A lean, sharp-eyed scout clad in dappled green leathers, fletching ash-wood arrows by the embers",
        "disposition": "friendly",
        "dialogue": "Tread soft along the trail. The old standing stones north of the ravine have been bleeding black sap, and the wolves are hunting in packs during broad daylight.",
        "lore": "Knows hidden game trails through the briars and the location of a concealed herbalist cache."
      },
      {
        "name": "Traveling Pilgrim",
        "role": "Itinerant Scholar of the Old Gods",
        "description": "A weary wayfarer resting along the path, clutching a leather-bound journal and a rune-carved staff",
        "disposition": "neutral",
        "dialogue": "The constellations have shifted three degrees southward this past lunar cycle. An old prophecy is stirring awake beneath our boots.",
        "lore": "Can decipher ancient sylvan glyphs and identify corrupted blessings."
      }
    ]`
    enemiesGuide = `[] // Peaceful camp or wilderness path start! Only include 1-2 woodland beasts if the premise explicitly describes an active ambush.`
  } else if (theme === 'village') {
    layoutGuide = '"crossroads" or "courtyard"'
    moodGuide = 'bright'
    propsGuide = `[
      { "type": "barrel", "count": 5 },
      { "type": "crate", "count": 5 },
      { "type": "tree", "count": 4 },
      { "type": "bush", "count": 4 },
      { "type": "table", "count": 3 }
    ]`
    interactablesGuide = `[
      { "type": "well", "name": "Village Well", "description": "Fresh water well at the center of the square", "placement": "center" },
      { "type": "sign", "name": "Town Crier's Board", "description": "Proclamations and lost livestock bounties", "placement": "edge" },
      { "type": "chest", "name": "Merchant's Cart", "description": "A wagon laden with canvas sacks and gear", "placement": "edge" }
    ]`
    npcsGuide = `[
      {
        "name": "Captain Orson",
        "role": "Captain of the Frontier Watch",
        "description": "A stern watch captain in polished chainmail, studying a tactical defense map of the perimeter",
        "disposition": "friendly",
        "dialogue": "Keep your steel sheathed inside the gates, but don't wander past the western palisade after dusk. Something has been slaughtering the livestock and hauling them into the barrows.",
        "lore": "Offers official village bounties and supplies keys to the watchtower armory."
      },
      {
        "name": "Merchant Dania",
        "role": "Curio Importer & Smuggler",
        "description": "An energetic trader tending a colorful cart laden with rare alchemical reagents and adventuring gear",
        "disposition": "neutral",
        "dialogue": "I sell iron, oils, and silvered charms to anyone brave enough to delve the old tombs. Bring me back any unbroken tablets and I will pay double their weight in silver.",
        "lore": "Sells rare potions, maps of regional ruins, and buys uncovered antiquities."
      }
    ]`
    enemiesGuide = `[] // Peaceful town start! 0 enemies.`
  } else if (theme === 'cavern') {
    layoutGuide = '"cave" or "chasm"'
    moodGuide = 'dim'
    propsGuide = `[
      { "type": "crystal", "count": 6 },
      { "type": "rock", "count": 8 },
      { "type": "water", "count": 2 },
      { "type": "rubble", "count": 4 }
    ]`
    interactablesGuide = `[
      { "type": "chest", "name": "Prospector's Cache", "description": "Iron-bound coffer wedged between stalagmites", "placement": "corner" },
      { "type": "portal", "name": "Luminous Fissure", "description": "Violet rift humming with arcane crystal resonance", "placement": "edge" }
    ]`
    npcsGuide = `[
      {
        "name": "Prospector Harek",
        "role": "Deep-Delve Geologist & Sapper",
        "description": "A soot-streaked dwarven miner clutching a dim lantern and examining fissure wall fractures",
        "disposition": "friendly",
        "dialogue": "Watch your step around the crystal shelves. The cavern floor sounded hollow when my pick struck the quartz vein half an hour ago. Something heavy is pacing beneath us.",
        "lore": "Knows how to spot unstable cave ceilings and identify explosive crystal nodes."
      }
    ]`
    enemiesGuide = `[
      { "template": "void_stalker", "name": "Chittering Cave Stalker", "count": 1 }
    ]`
  } else if (theme === 'crypt') {
    layoutGuide = '"chamber_complex" or "cathedral"'
    moodGuide = 'eerie'
    propsGuide = `[
      { "type": "sarcophagus", "count": 3 },
      { "type": "pillar", "count": 4 },
      { "type": "statue", "count": 2 },
      { "type": "rubble", "count": 5 }
    ]`
    interactablesGuide = `[
      { "type": "altar", "name": "Altar of Ash", "description": "Cold stone altar weeping grey ash", "placement": "center" },
      { "type": "chest", "name": "Sealed Crypt Reliquary", "description": "Heavy iron-bound chest", "placement": "edge" }
    ]`
    npcsGuide = `[]`
    enemiesGuide = `[
      { "template": "ash_ghoul", "name": "Ash Ghoul", "count": 2 }
    ]`
  } else if (theme === 'ocean') {
    layoutGuide = '"courtyard" or "open"'
    moodGuide = 'bright'
    propsGuide = `[
      { "type": "ship_mast", "count": 2 },
      { "type": "cannon", "count": 3 },
      { "type": "ship_wheel", "count": 1 },
      { "type": "ship_railing", "count": 6 },
      { "type": "barrel", "count": 4 },
      { "type": "cargo_net", "count": 2 }
    ]`
    interactablesGuide = `[
      { "type": "chest", "name": "Buccaneer's Sea Chest", "description": "Salt-crusted brass coffer", "placement": "edge" },
      { "type": "altar", "name": "Leviathan Tide Stone", "description": "Ancient carved nautical monolith", "placement": "center" }
    ]`
    npcsGuide = `[
      {
        "name": "Captain Vane",
        "role": "Privateer Captain",
        "description": "A seasoned sea captain in a salt-stained coat scanning the swells with a brass spyglass",
        "disposition": "friendly",
        "dialogue": "Heave to! Uncharted waters ahead and the reef is singing. Keep your blades close—sahuagin raiders follow the wake of any ship carrying treasure.",
        "lore": "Knows the safe navigation currents through kraken territory."
      }
    ]`
    enemiesGuide = `[
      { "template": "sahuagin_raider", "name": "Sahuagin Boarder", "count": 2 }
    ]`
  } else if (theme === 'space') {
    layoutGuide = '"open" or "courtyard"'
    moodGuide = 'dim'
    propsGuide = `[
      { "type": "warp_core", "count": 2 },
      { "type": "sci_fi_console", "count": 2 },
      { "type": "cannon", "count": 4 },
      { "type": "ship_railing", "count": 8 },
      { "type": "cryo_pod", "count": 2 },
      { "type": "conduit_pipe", "count": 2 }
    ]`
    interactablesGuide = `[
      { "type": "chest", "name": "Pressurized Cargo Pod", "description": "Airtight titanium starship supply pod", "placement": "center" },
      { "type": "portal", "name": "Hyperdrive Jump Gate", "description": "Shimmering warp-drive aperture", "placement": "far" }
    ]`
    npcsGuide = `[
      {
        "name": "Captain Zeph",
        "role": "Star-Cruiser Commander",
        "description": "A seasoned void-farer in a high-collared naval exo-coat standing by the holographic bridge helm",
        "disposition": "friendly",
        "dialogue": "All hands to battle stations! Deflector shields are holding at eighty percent, and void-corsairs are decloaking off the port bow.",
        "lore": "Commands the star-cruiser across uncharted deep-space sectors."
      }
    ]`
    enemiesGuide = `[
      { "template": "void_stalker", "name": "Void Boarder", "count": 2 }
    ]`
  } else if (theme === 'sky') {
    layoutGuide = '"open" or "courtyard"'
    moodGuide = 'bright'
    propsGuide = `[
      { "type": "celestial_orrery", "count": 1 },
      { "type": "wind_turbine_aeolian", "count": 2 },
      { "type": "winged_reliquary", "count": 1 },
      { "type": "cargo_net", "count": 3 },
      { "type": "barrel", "count": 3 },
      { "type": "crate", "count": 3 }
    ]`
    interactablesGuide = `[
      { "type": "chest", "name": "Skyship Flight Locker", "description": "Varnished cedar and polished brass aether-chest", "placement": "edge" },
      { "type": "altar", "name": "Aether Astrolabe Dais", "description": "Gilded navigational shrine channeling cloud currents", "placement": "center" }
    ]`
    npcsGuide = `[
      {
        "name": "Captain Zephyr",
        "role": "Skyship Sky-Captain",
        "description": "A dashing aeronaut in a gilded aviator coat and brass goggles scanning the cloudbanks with a spyglass",
        "disposition": "friendly",
        "dialogue": "Hold fast to the gunwales! Uncharted winds ahead and the cloud-reefs are turbulent. Keep your harpoons ready—sky harpies and storm wyrms ride the updrafts.",
        "lore": "Knows how to navigate treacherous thunderhead currents and sky-reefs."
      }
    ]`
    enemiesGuide = `[
      { "template": "harpy", "name": "Sky Harpy Boarder", "count": 2 }
    ]`
  } else if (theme === 'island') {
    layoutGuide = '"open" or "crossroads"'
    moodGuide = 'bright'
    propsGuide = `[
      { "type": "palm_tree", "count": 6 },
      { "type": "coral_reef", "count": 3 },
      { "type": "driftwood", "count": 4 },
      { "type": "beach_shack", "count": 1 },
      { "type": "shipwreck", "count": 1 },
      { "type": "rock", "count": 4 }
    ]`
    interactablesGuide = `[
      { "type": "chest", "name": "Castaway Treasure Cache", "description": "Weather-beaten chest half-buried in coral sand", "placement": "corner" },
      { "type": "campfire", "name": "Driftwood Beach Fire", "description": "Crackling palm campfire", "placement": "center" }
    ]`
    npcsGuide = `[
      {
        "name": "Koa the Tide-Caller",
        "role": "Island Shaman",
        "description": "A sun-bronzed elder holding a conch-topped driftwood staff",
        "disposition": "friendly",
        "dialogue": "Welcome to the white sands, travelers. The Great Reef is restless; ancient sea monsters stir in the deep lagoons.",
        "lore": "Knows secret trails through the mangrove groves."
      }
    ]`
    enemiesGuide = `[
      { "template": "merfolk_skirmisher", "name": "Coral Skirmisher", "count": 2 }
    ]`
  } else if (theme === 'steampunk' || theme === 'city' || theme === 'cyberpunk') {
    layoutGuide = '"boulevard", "alleyway", "bridge_crossing", or "compound"'
    moodGuide = theme === 'steampunk' ? 'dim' : theme === 'cyberpunk' ? 'eerie' : 'bright'
    propsGuide = theme === 'steampunk'
      ? `[{ "type": "steam_boiler", "count": 3, "placement": "row_north" }, { "type": "coal_cart", "count": 4, "placement": "line_ew" }, { "type": "clockwork_kiosk", "count": 3, "placement": "sidewalk_row" }, { "type": "gas_lamp", "count": 4, "placement": "avenue_flank" }, { "type": "aether_coil", "count": 2, "placement": "curbside" }, { "type": "steam_pipe", "count": 3, "placement": "colonnade" }]`
      : theme === 'cyberpunk'
        ? `[{ "type": "arcology_spire", "count": 4, "placement": "row_north" }, { "type": "hover_car", "count": 4, "placement": "line_ew" }, { "type": "cyber_kiosk", "count": 3, "placement": "sidewalk_row" }, { "type": "cyber_street_light", "count": 4, "placement": "avenue_flank" }, { "type": "holo_billboard", "count": 2, "placement": "curbside" }]`
        : `[{ "type": "skyscraper", "count": 4, "placement": "row_north" }, { "type": "city_car", "count": 4, "placement": "line_ew" }, { "type": "market_stall", "count": 3, "placement": "sidewalk_row" }, { "type": "street_light", "count": 4, "placement": "avenue_flank" }, { "type": "newsstand", "count": 2, "placement": "curbside" }]`
    interactablesGuide = theme === 'steampunk'
      ? `[{ "type": "lever", "name": "Master Pressure Valve", "description": "Heavy brass valve controlling district steam mains", "placement": "center" }, { "type": "chest", "name": "Guild Strongbox", "description": "Riveted brass combination chest", "placement": "sidewalk_row" }]`
      : theme === 'cyberpunk'
        ? `[{ "type": "portal", "name": "Metro Access Terminal", "description": "Encrypted mag-lev security gate", "placement": "edge" }, { "type": "chest", "name": "Syndicate Data-Cache", "description": "Locked titanium dead-drop locker", "placement": "sidewalk_row" }]`
        : `[{ "type": "sign", "name": "City Transit Kiosk", "description": "Illuminated downtown district map and civil bulletin", "placement": "sidewalk_row" }, { "type": "chest", "name": "Armored Courier Case", "description": "Reinforced transit vault box", "placement": "curbside" }]`
    npcsGuide = theme === 'steampunk'
      ? `[{ "name": "Artificer Cogsworth", "role": "Guild Boiler Master", "description": "A brass-goggled Victorian engineer carrying pressure gauges and steam-wrenches", "disposition": "friendly", "dialogue": "Keep your lantern steady—pressure surges below the foundry grates have rattled every clockwork sentinel on this avenue!", "lore": "Knows the secret sluiceways and guild vault passcodes beneath the district." }]`
      : `[{ "name": "Inspector Vance", "role": "District Precinct Investigator", "description": "A keen-eyed investigator in a long coat scanning the avenue barricades", "disposition": "friendly", "dialogue": "Stay low behind the curbside cover—the syndicate locked down this avenue ten minutes ago.", "lore": "Knows municipal utility tunnels and rooftop sightlines." }]`
    enemiesGuide = theme === 'cyberpunk'
      ? `[{ "template": "chrono_golem", "name": "Syndicate Enforcer Mech", "count": 1 }]`
      : theme === 'steampunk'
        ? `[{ "template": "chrono_golem", "name": "Clockwork Sentinel", "count": 1 }]`
        : `[{ "template": "hollow_cultist", "name": "Street Syndicate Agent", "count": 1 }]`
  } else {
    // Temple / Ruins / Swamp
    layoutGuide = theme === 'temple' ? '"cathedral"' : theme === 'swamp' ? '"chasm" or "open"' : '"courtyard"'
    moodGuide = theme === 'temple' ? 'bright' : 'dim'
    propsGuide = theme === 'temple'
      ? `[{ "type": "pillar", "count": 6 }, { "type": "statue", "count": 4 }, { "type": "archway", "count": 2 }, { "type": "bookshelf", "count": 2 }]`
      : `[{ "type": "archway", "count": 2 }, { "type": "rubble", "count": 6 }, { "type": "crystal", "count": 3 }, { "type": "pillar", "count": 3 }]`
    interactablesGuide = theme === 'temple'
      ? `[{ "type": "altar", "name": "Sunstone Altar", "description": "Radiant golden altar", "placement": "center" }]`
      : `[{ "type": "portal", "name": "Broken Waygate", "description": "Faintly humming standing stones", "placement": "center" }]`
    npcsGuide = `[
      {
        "name": "Valerie the Explorer",
        "role": "Arcane Relic Antiquarian",
        "description": "An expedition researcher tracing glowing hieroglyphs across the weathered masonry",
        "disposition": "friendly",
        "dialogue": "Look at these relief carvings—they depict the cataclysm from six centuries ago. The celestial seal didn't break on its own; someone uncoupled the primary keystone from the inside.",
        "lore": "Knows how to disarm ancient guardian wards and decipher archaic cipher runes."
      }
    ]`
    enemiesGuide = `[
      { "template": "rune_knight", "name": "Ancient Sentry", "count": 1 }
    ]`
  }

  const themeSettingDesc = isPremiseDrivenTheme
    ? `Premise Driven — YOU MUST choose the single best-fitting starting zone theme from [${THEMES.join(', ')}] based on the Premise Hook (heuristic baseline suggestion: "${theme}"). Do not default to ruins unless the premise truly calls for ruins.`
    : `${theme} (Player Explicit Choice)`

  const prompt = `You are the AI Game Master (Dungeon Master) for Infinity World.
Architect an authentic, context-appropriate 3D opening scene and introductory narration for this campaign adventure.
Campaign Title: ${manualTitle ? manualTitle : 'None provided (Please invent an evocative, epic 2-5 word adventure title for this campaign based on the hook)'}
Premise Hook: ${hook}
Narrative Tone: ${toneDesc}
Setting Theme: ${themeSettingDesc}
${isPremiseDrivenTheme ? 'Peaceful Exploration Hub: Determine from the Premise Hook whether the opening scene is a peaceful social/exploration hub or an active peril encounter.' : `Peaceful Exploration Hub: ${isPeaceful ? 'YES' : 'NO'}`}
Hero: ${charName} (Race: ${charRace}, Class: ${charClass}, Traits: ${charTraits || 'None'})
Hero Backstory: ${charBio}

${ANTI_CLICHE_PROMPT_DIRECTIVES}

CRITICAL RULES FOR MAP ARCHITECTURE:
1. THEME FIDELITY & INTENTIONAL MAP ARCHITECTURE (NO RANDOM CLUTTER):
   - The props, layout, mapShape, terrainFeatures, structures, secrets, enemies, npcs, exits, and atmosphere MUST match your chosen starting zone theme${isPremiseDrivenTheme ? ' (based authentically on the Premise Hook)' : ` ("${theme}")`}.
   - Choose expressive, story-driven layouts: "boulevard", "alleyway", "crescent", "bridge_crossing", "compound", "rotunda", "l_shape", "t_junction", "island_bastion", "winding_canyon", "split_level", "homestead", "dungeon_outpost", "village_square", "oasis_sanctum", "cathedral", "chasm", "courtyard", "chamber_complex", "cave", "crossroads", "open", "hall", "room".
   - Set "mapShape" ("standard", "wide_boulevard", "deep_corridor", "l_bend", "t_junction", "crescent", "hourglass", "diagonal_pass") and "terrainFeatures" (array including "road | highway | alley | river | canal | bridge | plaza | elevated_terrace | sunken_pit | chasm_cut | hazard_zone | cliff_ledge | island_platform | ritual_dais | ambush_balcony | secret_alcove | sniper_nest | collapsed_breach | camp_perimeter", orientation, position, width: 2..5) to sculpt real streets, canals, cliffs, sniper nests, breaches, camps, sanctuaries, and hidden alcoves!
   - NEVER use walled indoor layouts ("chamber_complex", "room", "hall") inside natural outdoor themes ("island", "forest", "plains", "desert", "swamp", "mountain", "village") — that traps raw sand or grass inside stone walls! Instead, for buildings in outdoor biomes (coastal villas, backrooms, cottages, safehouses), use an outdoor layout ("homestead", "oasis_sanctum", "dungeon_outpost", "open") paired with a multi-room walkable "structures" entry (plus exterior nature props), OR use a pure interior theme ("temple", "tavern", "dungeon") if the whole scene is indoors.
   - Optionally include walkable multi-tile "structures" ("cottage", "tavern_inn", "barn", "stone_dungeon", "ruined_keep", "temple_sanctum", "smithy_shop", "guard_barracks", "tech_bunker", "wizard_tower", "watchtower_post", "market_bazaar") on outdoor/urban maps, plus a discoverable hidden secret interactable (hidden: true) and story-named "exits".
   - Place "props" intentionally using formation placements ("row_north", "row_south", "row_east", "row_west", "avenue_flank", "line_ns", "line_ew", "curbside", "convoy", "sidewalk_row", "market_row", "colonnade", "barricade_line", "encampment_ring", "ambush_corridor", "ritual_circle", "siege_line", "flanking", "high_ground", "ring", "chokepoint", "clustered", "edge", "center", "north", "south", "east", "west", "corner") and rich story assets (e.g. "siege_catapult", "wooden_watchtower", "merchant_wagon", "blacksmith_anvil", "gibbet_cage", "arcane_circle", "ballista_turret", "collapse_trap", "alchemist_workbench", "camp_tent_pavilion", "crane_gantry", "statue_gargoyle_perch", "holo_command_table", "server_mainframe", "treasure_hoard", "banner_war_standard"). NEVER scatter random junk or border a whole map in streetlamps.
   - In STEAMPUNK: Use steam_boiler, clockwork_gear, steam_pipe, clockwork_kiosk, coal_cart, aether_coil, airship_dock, market_stall, plus sparingly placed gas_lamp (only 2-4 along avenues). For canals/cisterns, include a canal + bridge in terrainFeatures and use "bridge_crossing" or "boulevard".
   - In CITY: Use skyscraper rows ("row_north"), city_car ("line_ew"/"convoy"), market_stall/newsstand/bus_stop ("sidewalk_row"/"curbside"), traffic_light/street_light ("avenue_flank").
   - In CYBERPUNK: Use arcology_spire ("row_north"), hover_car ("line_ew"/"convoy"), cyber_kiosk/holo_billboard ("sidewalk_row"/"curbside"), energy_barrier ("barricade_line").
   - In a TAVERN: Use tables, barrels, crates, hearth_oven, bookshelves. DO NOT place stone pillars, sarcophagi, crystals, or outdoor campfire interactables in a tavern or inside buildings (taverns automatically get a masonry hearth_oven fireplace; use "brazier" if an indoor fire interactable is needed)!
   - In a FOREST: Layout can be "winding_canyon", "island_bastion", "bridge_crossing", "crescent", "open", or "crossroads". Use trees, bushes, rocks, water, campfire. DO NOT place stone dungeon walls!
   - In a VILLAGE: Use market_stall ("market_row"), barrels, crates, tables, trees, and a town well.
   - In a CAVERN: Use crystals, rocks, subterranean pools, and mine_cart ("line_ew").
   - In a CRYPT: Use sarcophagi, stone pillars ("colonnade"), statues, and rubble.
2. ENEMIES vs PEACEFUL NPCS:
   ${isPremiseDrivenTheme
     ? `- If the chosen setting is a PEACEFUL / SOCIAL location (e.g. tavern, village, peaceful camp), "enemies" MUST BE [] (EMPTY ARRAY!) and "npcs" MUST contain 2 to 3 interactive friendly or neutral NPCs.
   - If the chosen setting is an active peril / delve / ambush location, include 1 to 2 thematic enemies (with tactical "placement" like "high_ground", "chokepoint", "flanking") and optional friendly/neutral NPCs.`
     : isPeaceful
     ? `- This is a PEACEFUL / SOCIAL location. "enemies" MUST BE [] (EMPTY ARRAY!). The party starts in exploration mode.
   - "npcs" MUST contain 2 to 3 interactive friendly or neutral NPCs (e.g. Barkeep, Patrons, Merchants, Scouts) so the party can converse, trade, and investigate.`
     : `- This is an active peril / delve location. Include 1 to 2 thematic enemies (with tactical "placement" like "high_ground", "chokepoint", "flanking") and optional friendly/neutral NPCs.`}
3. LIVING NPCS WITH RICH DIALOGUE & WORLD ROLES:
   - Every NPC in "npcs" MUST have:
     * "role": Their specific occupation and place in the world (e.g. "Frontier Rumor Broker", "Veteran of the Border Wars", "Curio Smuggler", "Sylvan Herbalist").
     * "description": Evocative, sensory physical appearance.
     * "dialogue": A compelling, flavorful opening in-character statement introducing regional rumors, urgent dilemmas, warnings, or personal stakes. NEVER write generic lines like "What brings you here?", "What are you doing?", or "Hail, adventurer".
     * "lore": Specific secrets, warnings, or knowledge they hold about nearby threats or dungeons.
     * Optional "placement": e.g. "sidewalk_row", "market_row", "center", "north".

Return JSON strictly matching this schema:
{
  "campaignTitle": "Evocative 2-5 word adventure title (e.g. Tomb of the Obsidian King / Shadows of the Pale Mire / Whispers of Oakhaven)",
  "openingNarration": "1-2 concise, atmospheric paragraphs (2-3 sentences each) introducing the setting, immediate surroundings, and an intriguing hook — keeping it punchy and leaving room to breathe.",
  "scene": {
    "name": "Location Name (e.g. The Hearth & Tankard / Whispering Pines Clearing / Brassworks Boulevard / Sump-Vault Canal)",
    "description": "Sensory atmosphere and description of this place",
    "theme": "${isPremiseDrivenTheme ? `Best fitting theme from: ${THEMES.join(', ')} (suggested baseline: ${theme})` : theme}",
    "layout": ${isPremiseDrivenTheme ? '"Choose best matching layout"' : layoutGuide},
    "mapShape": "standard | wide_boulevard | deep_corridor | l_bend | t_junction | crescent | hourglass | diagonal_pass",
    "size": "medium | large",
    "mood": "${isPremiseDrivenTheme ? 'warm | bright | dim | eerie | misty' : moodGuide}",
    "intentionalProps": true,
    "terrainFeatures": [{ "kind": "road | highway | alley | river | canal | bridge | plaza | elevated_terrace | sunken_pit | chasm_cut | hazard_zone | cliff_ledge | island_platform | ritual_dais | ambush_balcony | secret_alcove | sniper_nest | collapsed_breach | camp_perimeter", "orientation": "ns | ew | diagonal", "position": "center | north | south | east | west | flanks", "width": 2 }],
    "structures": [{ "kind": "cottage | tavern_inn | barn | stone_dungeon | ruined_keep | temple_sanctum | smithy_shop | guard_barracks | tech_bunker | wizard_tower | watchtower_post | market_bazaar", "name": "Walkable building or vault name", "placement": "north | northwest | northeast | west | east" }],
    "props": ${propsGuide},
    "interactables": [
      ...${interactablesGuide},
      { "type": "chest", "name": "Hidden Secret Cache", "description": "Concealed compartment or cache tied to the hook", "placement": "corner", "state": "locked", "hidden": true }
    ],
    "npcs": ${npcsGuide},
    "enemies": ${enemiesGuide},
    "exits": [{ "label": "Story-Named Exit", "leadsTo": "Next destination", "side": "north | east | west | south" }]
  }
}`

  try {
    if (geminiKey) {
      const { GoogleGenAI } = await import('@google/genai')
      const ai = new GoogleGenAI({ apiKey: geminiKey })
      const candidateModels = getGeminiModelCandidates()

      for (const model of candidateModels) {
        try {
          const resp = await ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              maxOutputTokens: 2500,
              abortSignal: AbortSignal.timeout(15000),
            },
          })
          if (resp?.text) {
            console.log(`[AI Opening Scene] Gemini (${model}) successfully generated custom starting scene!`)
            return JSON.parse(resp.text)
          }
        } catch (mErr: any) {
          console.warn(`[AI Opening Scene] Gemini model ${model} failed (${mErr.message?.slice(0, 80)}), trying next candidate...`)
        }
      }
    } else if (openaiKey) {
      const { OpenAI } = await import('openai')
      const openai = new OpenAI({ apiKey: openaiKey })
      const comp = await openai.chat.completions.create({
        model: process.env.OPENAI_MODEL || 'gpt-4o',
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      })
      const content = comp.choices[0]?.message?.content
      if (content) {
        console.log('[AI Opening Scene] OpenAI successfully generated custom starting scene!')
        return JSON.parse(content)
      }
    }
  } catch (err: any) {
    console.warn('[AI Opening Generator] AI generation failed, falling back to procedural:', err.message)
  }

  return null
}

// Create new game with custom character
app.post(['/api/new-game', '/new-game'], async (req, res) => {
  try {
    const rawBody = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {}
    const { character, premisePreset } = rawBody
    const userGeminiKey = (req.headers['x-gemini-api-key'] as string) || rawBody.geminiApiKey || process.env.GEMINI_API_KEY
    const userOpenAIKey = (req.headers['x-openai-api-key'] as string) || rawBody.openaiApiKey || process.env.OPENAI_API_KEY

    if (!userGeminiKey && !userOpenAIKey) {
      res.status(400).json({
        error: 'AI_KEY_REQUIRED',
        message: 'An active AI Game Master (Google Gemini or OpenAI) is required to architect your adventure. Please enter your API key in Settings.',
      })
      return
    }

    const aiResult = await generateOpeningSceneWithAI(premisePreset, character, {
      geminiKey: userGeminiKey,
      openaiKey: userOpenAIKey,
    })

    if (aiResult?.scene) {
      const isCustomPremiseDriven = !premisePreset?.theme || premisePreset.theme === 'premise_driven' || premisePreset.theme === 'auto'
      const aiSceneTheme = typeof aiResult.scene.theme === 'string'
        ? (aiResult.scene.theme.toLowerCase().trim() as Theme)
        : undefined
      const resolvedTheme: Theme = isCustomPremiseDriven
        ? (aiSceneTheme && THEMES.includes(aiSceneTheme)
            ? aiSceneTheme
            : detectThemeFromPrompt(premisePreset?.text || '', premisePreset?.title || '', 'ruins'))
        : (premisePreset.theme as Theme)

      const assignedTitle = (premisePreset?.title && premisePreset.title.trim())
        || aiResult.campaignTitle
        || aiResult.scene?.name
        || generateThematicTitle(resolvedTheme)

      const spec = sanitizeSpec(aiResult.scene, resolvedTheme)
      spec.theme = resolvedTheme
      const sceneId = `scene_${Date.now().toString(36)}`
      const generatedScene = generateScene(spec, sceneId)

      const initialGameState = createStarterGameState({
        character,
        premisePreset: {
          ...premisePreset,
          title: assignedTitle,
          theme: resolvedTheme,
        },
        customScene: generatedScene,
        openingNarration: aiResult.openingNarration,
      })

      res.json(initialGameState)
      return
    }

    // Dynamic initial state with active AI requirement
    const initialGameState = createStarterGameState(rawBody)
    res.json(initialGameState)
  } catch (err: any) {
    console.error('[API /api/new-game Error]:', err)
    res.status(500).json({ error: err.message })
  }
})

// Free Hybrid AI Narrator Speech Synthesis (Gemini Flash TTS Free Tier + Local Kokoro-82M ONNX, $0 forever)
app.post(['/api/tts', '/tts'], async (req, res) => {
  try {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
    if (!rawText) {
      res.status(400).json({ ok: false, error: 'Text is required for TTS synthesis.' })
      return
    }
    const geminiApiKey =
      (req.headers['x-gemini-api-key'] as string) ||
      req.body?.geminiApiKey ||
      process.env.GEMINI_API_KEY

    const result = await synthesizeFreeNarration({
      text: rawText,
      voice: req.body?.voice,
      personaId: req.body?.personaId,
      geminiApiKey: geminiApiKey ? String(geminiApiKey).trim() : undefined,
      preferLocal: Boolean(req.body?.preferLocal),
    })

    res.setHeader('Content-Type', 'audio/wav')
    res.setHeader('X-TTS-Provider', result.provider)
    res.setHeader('X-TTS-Voice', result.voiceUsed)
    res.setHeader('Cache-Control', 'no-store')
    res.send(result.wav)
  } catch (err: any) {
    console.warn('[API /api/tts Error]:', err?.message || err)
    res.status(502).json({ ok: false, error: err?.message || 'Free neural TTS synthesis failed.' })
  }
})

// Clean JSON 404 response for any unhandled API routes (prevents HTML 404s breaking res.json())
app.use((req, res, next) => {
  const isApi = req.url.startsWith('/api') || req.originalUrl?.startsWith('/api')
  if (isApi) {
    res.status(404).json({
      ok: false,
      error: `API endpoint not found: ${req.method} ${req.url}`,
      receivedUrl: req.url,
      originalUrl: req.originalUrl,
    })
    return
  }
  next()
})

if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`[Infinity World Server] Running at http://localhost:${PORT}`)
    console.log(`[Infinity World Server] Blender available: ${isBlenderAvailable()}`)
    console.log(`[Infinity World Server] AI Providers:`, getAvailableProviders())
  })
}

export default app
