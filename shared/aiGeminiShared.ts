import type { DMRequest, Effect, RollRecord, SceneBlueprint, SceneSpec, GameState, Entity, Theme, ObstacleType, PlacementZone, RaceId } from './types.js'
import { rollCheck } from './rules.js'
import { generateScene, sanitizeSpec, detectThemeFromPrompt } from './sceneBuilder.js'
import { hasDistinctNonPartyNpc, isNameAlreadyInCompany, isRecruitmentPlayerIntent } from './recruitment.js'
import { findEntity, isPlaceholderSceneName, orderEffectsForExecution } from './state.js'

export const GEMINI_CANDIDATE_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-pro-latest',
  'gemini-2.5-pro',
]

export const DEPRECATED_GEMINI_MODELS = new Set([
  'gemini-1.0-pro',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
])

export type GeminiModelTier = 'recommended' | 'fast' | 'balanced' | 'pro' | 'frontier' | 'stable'

export interface CuratedGeminiModel {
  id: string
  label: string
  tier: GeminiModelTier
  description?: string
  inputTokenLimit?: number
  outputTokenLimit?: number
  isLive?: boolean
}

export const CURATED_GEMINI_MODELS: CuratedGeminiModel[] = [
  { id: 'gemini-flash-lite-latest', label: 'gemini-flash-lite-latest (Ultra Fast & Recommended)', tier: 'recommended', description: 'Auto-tracks the latest ultra-fast Flash-Lite release' },
  { id: 'gemini-flash-latest', label: 'gemini-flash-latest (Latest General Flash)', tier: 'recommended', description: 'Auto-tracks the latest balanced Flash release' },
  { id: 'gemini-pro-latest', label: 'gemini-pro-latest (Latest Pro Reasoning)', tier: 'pro', description: 'Auto-tracks the latest Pro reasoning release' },
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash (Latest 3.8 Flash)', tier: 'balanced' },
  { id: 'gemini-3.7-flash', label: 'gemini-3.7-flash (High Performance Flash)', tier: 'balanced' },
  { id: 'gemini-3.6-flash', label: 'gemini-3.6-flash (Advanced Flash)', tier: 'balanced' },
  { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash (Balanced Flash)', tier: 'balanced' },
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Fast Lightweight)', tier: 'fast' },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite (Standard Fast)', tier: 'fast' },
  { id: 'gemini-3-flash-preview', label: 'gemini-3-flash-preview (Gemini 3 Flash Preview)', tier: 'balanced' },
  { id: 'gemini-3.1-pro-preview', label: 'gemini-3.1-pro-preview (Deep Reasoning)', tier: 'pro' },
  { id: 'gemini-4-argon', label: 'gemini-4-argon (Frontier Model)', tier: 'frontier' },
  { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Stable Workhorse Flash)', tier: 'stable' },
  { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (Stable Ultra-Fast)', tier: 'stable' },
  { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Stable Deep Reasoning)', tier: 'stable' },
]

const NON_DM_GEMINI_MODEL_PATTERN =
  /(?:embedding|aqa|imagen|veo|-tts|-image|native-audio|computer-use|robotics|bisection|-001$)/i

export function classifyGeminiModelTier(id: string): GeminiModelTier {
  const lower = id.toLowerCase()
  if (lower.includes('-latest')) return lower.includes('pro') ? 'pro' : 'recommended'
  if (lower.startsWith('gemini-4')) return 'frontier'
  if (lower.includes('pro')) return 'pro'
  if (lower.includes('lite')) return 'fast'
  if (lower.startsWith('gemini-2.5')) return 'stable'
  return 'balanced'
}

function modelVersionScore(id: string): number {
  const lower = id.toLowerCase()
  if (lower === 'gemini-flash-lite-latest') return 10000
  if (lower === 'gemini-flash-latest') return 9900
  if (lower === 'gemini-pro-latest') return 9800
  const m = lower.match(/gemini-(\d+)(?:\.(\d+))?/)
  const major = m ? parseInt(m[1], 10) : 0
  const minor = m && m[2] ? parseInt(m[2], 10) : 0
  const isLite = lower.includes('lite') ? 3 : 0
  const isFlash = lower.includes('flash') ? 2 : 0
  const isPreview = lower.includes('preview') || lower.includes('exp') ? -0.5 : 0
  return major * 100 + minor * 10 + isLite + isFlash + isPreview
}

/**
 * Filter & sort raw `/v1beta/models` entries into live DM-compatible Gemini chat/tool models.
 */
export function normalizeLiveGeminiModels(rawModels: any[]): CuratedGeminiModel[] {
  const byId = new Map<string, CuratedGeminiModel>()
  for (const m of rawModels || []) {
    const rawName = String(m?.name || '')
    const id = rawName.replace(/^models\//, '').trim()
    if (!id || !id.toLowerCase().startsWith('gemini-')) continue
    if (DEPRECATED_GEMINI_MODELS.has(id) || NON_DM_GEMINI_MODEL_PATTERN.test(id)) continue
    const methods: string[] = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : []
    if (methods.length > 0 && !methods.includes('generateContent')) continue

    const displayName = String(m?.displayName || '').trim()
    const tier = classifyGeminiModelTier(id)
    const suffix = displayName && displayName.toLowerCase() !== id.toLowerCase() ? ` — ${displayName}` : ''
    byId.set(id, {
      id,
      label: `${id}${suffix}`,
      tier,
      description: typeof m?.description === 'string' ? m.description : undefined,
      inputTokenLimit: typeof m?.inputTokenLimit === 'number' ? m.inputTokenLimit : undefined,
      outputTokenLimit: typeof m?.outputTokenLimit === 'number' ? m.outputTokenLimit : undefined,
      isLive: true,
    })
  }

  // Ensure standard `-latest` aliases stay available when the API returns live models
  for (const alias of CURATED_GEMINI_MODELS.filter((c) => c.id.endsWith('-latest'))) {
    if (!byId.has(alias.id)) {
      byId.set(alias.id, { ...alias, isLive: true })
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const diff = modelVersionScore(b.id) - modelVersionScore(a.id)
    return diff !== 0 ? diff : a.id.localeCompare(b.id)
  })
}

export function getGeminiModelCandidates(userConfiguredModel?: string): string[] {
  const configured = userConfiguredModel?.trim()
  const validConfigured =
    configured && !DEPRECATED_GEMINI_MODELS.has(configured) && configured !== 'custom'
      ? configured
      : undefined
  if (validConfigured) {
    return Array.from(new Set([validConfigured, ...GEMINI_CANDIDATE_MODELS]))
  }
  return [...GEMINI_CANDIDATE_MODELS]
}

export const GEMINI_TOOLS_CONFIG = [
  {
    functionDeclarations: [
      {
        name: 'deal_damage',
        description: 'Deal damage to an entity (party member, enemy, or NPC).',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            targetId: { type: 'string', description: 'ID or exact name of the entity taking damage' },
            amount: { type: 'integer', description: 'Amount of damage' },
            damageType: { type: 'string', description: 'slashing, piercing, bludgeoning, fire, cold, necrotic, radiant, force' },
          },
          required: ['targetId', 'amount'],
        },
      },
      {
        name: 'heal_target',
        description: 'Restore HP to an entity.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            targetId: { type: 'string', description: 'ID or exact name of the entity being healed' },
            amount: { type: 'integer', description: 'Amount of HP restored' },
          },
          required: ['targetId', 'amount'],
        },
      },
      {
        name: 'apply_condition',
        description: 'Apply a tactical condition (prone, burning, poisoned, hidden, warded, stunned, blessed, frozen).',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            targetId: { type: 'string', description: 'ID or exact name of the target entity' },
            conditionId: { type: 'string', enum: ['prone', 'burning', 'poisoned', 'hidden', 'warded', 'stunned', 'blessed', 'frozen'] },
            turns: { type: 'integer', description: 'Duration in turns (-1 for until cleared, default 2)' },
          },
          required: ['targetId', 'conditionId'],
        },
      },
      {
        name: 'trigger_combat',
        description:
          'Begin turn-based tactical combat initiative. If NEW hostile NPCs or monsters enter the scene, you MUST ALSO call spawn_npc(..., disposition: "hostile") or spawn_creature in the same turn so the new foes physically spawn on the map — NEVER turn innocent existing friendly NPCs hostile as a substitute.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            reason: { type: 'string', description: 'Brief description of what sparked combat (include attacker names/counts if new foes arrived)' },
          },
        },
      },
      {
        name: 'end_combat',
        description: 'End tactical combat initiative and return to free exploration mode.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            reason: { type: 'string', description: 'e.g. All enemies defeated, foes fled, truce struck' },
          },
        },
      },
      {
        name: 'award_xp',
        description: 'Award experience points to the party.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            amount: { type: 'integer', description: 'Total XP awarded' },
          },
          required: ['amount'],
        },
      },
      {
        name: 'give_item',
        description: 'Give a discovered item or loot to the party inventory.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Item name' },
            quantity: { type: 'integer', description: 'Quantity (default 1)' },
            kind: { type: 'string', enum: ['potion', 'weapon', 'armor', 'key', 'treasure', 'scroll', 'misc'] },
            description: { type: 'string', description: 'Lore or mechanical description' },
          },
          required: ['name', 'kind'],
        },
      },
      {
        name: 'give_gold',
        description: 'Award gold pieces (gp) to the party treasury from discovered loot, quest rewards, enemy spoils, or selling wares.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            amount: { type: 'integer', description: 'Amount of gold pieces awarded' },
            reason: { type: 'string', description: 'Source of the gold reward (e.g. Chest spoils, Bounty reward, Sold pelt)' },
          },
          required: ['amount'],
        },
      },
      {
        name: 'spend_gold',
        description: 'Deduct gold pieces (gp) from the party treasury for purchases, tavern lodging/fare, bribes, hiring guides, or crossing fees.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            amount: { type: 'integer', description: 'Amount of gold pieces deducted' },
            reason: { type: 'string', description: 'What the gold was spent on (e.g. Bought Healing Draught, Tavern night, Bribe)' },
          },
          required: ['amount'],
        },
      },
      {
        name: 'change_scene',
        description:
          'Generate and travel to a new 3D location. Supports diverse architectural & natural silhouettes (boulevard, alleyway, crescent, bridge_crossing, compound, rotunda, l_shape, t_junction, island_bastion, winding_canyon, split_level, cathedral, chasm, courtyard, chamber_complex, cave, crossroads, open, hall, room), non-rectangular mapShape cutouts, custom terrainFeatures (roads, rivers, bridges, plazas, terraces), and intentional zone/line-placed props.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Location name' },
            description: { type: 'string', description: 'Sensory atmosphere description' },
            theme: {
              type: 'string',
              enum: ['crypt', 'forest', 'tavern', 'cavern', 'temple', 'village', 'swamp', 'ruins', 'volcano', 'glacier', 'astral', 'sky', 'abyssal', 'space', 'celestial', 'ocean', 'island', 'city', 'cyberpunk', 'steampunk', 'sanguine', 'castle', 'sewer', 'mountain', 'plains', 'dessert', 'desert'],
              description: 'Environmental theme (celestial, sky, abyssal, space, volcano, glacier, astral, crypt, forest, tavern, cavern, temple, village, swamp, ruins, ocean, island, city, cyberpunk, steampunk, sanguine, castle, sewer, mountain, plains, dessert, desert)',
            },
            layout: {
              type: 'string',
              enum: [
                'room',
                'hall',
                'cave',
                'open',
                'crossroads',
                'cathedral',
                'chasm',
                'courtyard',
                'chamber_complex',
                'l_shape',
                't_junction',
                'rotunda',
                'island_bastion',
                'winding_canyon',
                'split_level',
                'homestead',
                'dungeon_outpost',
                'village_square',
                'oasis_sanctum',
                'boulevard',
                'alleyway',
                'crescent',
                'bridge_crossing',
                'compound',
                'sewer_canal',
                'cistern_hub',
                'multi_room_dungeon',
                'tiered_aqueduct',
                'dockside_pier',
                'sunken_arena',
              ],
              description:
                'Map layout archetype: sewer_canal (winding/forked subterranean canal & stone catwalk bridges), cistern_hub (chamfered cistern vault with flooded basin ring & central island dais), multi_room_dungeon (3-5 interconnected chambers with doorways, loop halls & vault), tiered_aqueduct (3-tier stone aqueduct galleries overlooking a recessed sluice canal), dockside_pier (elevated harbor quay & wooden finger piers over water), sunken_arena (terraced amphitheater rim over sunken fighting pit), boulevard, alleyway, crescent, bridge_crossing, compound, homestead, dungeon_outpost, village_square, oasis_sanctum, rotunda, l_shape, t_junction, island_bastion, winding_canyon, split_level, cathedral, chasm, courtyard, chamber_complex, cave, crossroads, open, hall, room.',
            },
            waterway: {
              type: 'string',
              enum: ['none', 'straight_canal', 'winding_canal', 'forked_canal', 'flooded_basin'],
              description: 'Optional waterway channel carving a canal or basin into the map.',
            },
            verticality: {
              type: 'string',
              enum: ['flat', 'raised_catwalks', 'tiered_terraces', 'sunken_center'],
              description: 'Optional vertical elevation profile (catwalks, tiered terraces, or sunken central pit).',
            },
            roomStructure: {
              type: 'string',
              enum: ['open', 'partitioned_rooms', 'alcove_galleries', 'cistern_hub'],
              description: 'Optional architectural partitioning guidance for dungeons and vaults.',
            },
            coverDensity: {
              type: 'string',
              enum: ['sparse', 'moderate', 'dense'],
              description: 'Optional prop and tactical cover density.',
            },
            mapShape: {
              type: 'string',
              enum: ['standard', 'wide_boulevard', 'deep_corridor', 'l_bend', 't_junction', 'crescent', 'hourglass', 'diagonal_pass'],
              description:
                'Optional silhouette/proportions modifier: wide_boulevard (wider horizontal corridor), deep_corridor (longer N-S chase/approach), l_bend, t_junction, crescent (curved amphitheater), hourglass (narrow middle pinch point), diagonal_pass.',
            },
            size: { type: 'string', enum: ['small', 'medium', 'large', 'huge'], description: 'Board dimensions: small (16x18), medium (22x24), large (28x30), huge (34x36). Prefer large or huge for outdoor maps with walkable structures.' },
            mood: { type: 'string', enum: ['bright', 'dim', 'dark', 'eerie', 'warm', 'misty'], description: 'Atmospheric mood and lighting' },
            skyPreset: {
              type: 'string',
              enum: ['auto', 'golden_sunset', 'blood_moon', 'storm_tempest', 'aurora_borealis', 'crimson_eclipse', 'starry_nebula', 'sunlit_day', 'moonlit_night', 'ash_sky', 'abyssal_void', 'neon_smog', 'cathedral_shafts'],
              description: 'Optional dramatic sky dome & celestial backdrop preset (e.g. blood_moon, aurora_borealis, crimson_eclipse, storm_tempest, golden_sunset, starry_nebula, cathedral_shafts).',
            },
            weather: {
              type: 'string',
              enum: ['none', 'rain', 'heavy_storm', 'snow', 'ash_embers', 'fireflies', 'spores', 'sandstorm', 'arcane_motes', 'sea_spray', 'petals'],
              description: 'Optional dynamic particle & atmospheric weather layer.',
            },
            landmarkVista: {
              type: 'string',
              enum: ['auto', 'none', 'distant_citadel', 'erupting_caldera', 'colossal_statue', 'waterfall_cliff', 'floating_monoliths', 'mountain_range', 'megacity_skyline', 'sunken_shipwreck_bay', 'world_tree', 'cathedral_spires'],
              description: 'Optional monumental distant horizon landmark towering beyond the playable map.',
            },
            difficulty: {
              type: 'string',
              enum: ['none', 'light', 'medium', 'hard', 'boss'],
              description: 'Encounter difficulty. Set to "boss" when reaching the climax of an adventure, deep sanctum, ancient guardian seal, or confronting an arch-nemesis.',
            },
            intentionalProps: {
              type: 'boolean',
              description: 'Set true when composing the scene deliberately via props/terrainFeatures so default clutter and unrequested corner towers are suppressed.',
            },
            terrainFeatures: {
              type: 'array',
              description: 'Intentional terrain features sculpted directly onto the map (roads, highways, alleys, rivers, canals, bridges, plazas, terraces, sunken pits, chasm cuts, hazard zones).',
              items: {
                type: 'object',
                properties: {
                  kind: {
                    type: 'string',
                    enum: ['road', 'highway', 'alley', 'river', 'canal', 'bridge', 'plaza', 'elevated_terrace', 'sunken_pit', 'chasm_cut', 'hazard_zone', 'cliff_ledge', 'island_platform', 'ritual_dais', 'ambush_balcony', 'secret_alcove', 'sniper_nest', 'collapsed_breach', 'camp_perimeter'],
                  },
                  orientation: { type: 'string', enum: ['ns', 'ew', 'diagonal'] },
                  position: { type: 'string', enum: ['center', 'north', 'south', 'east', 'west', 'flanks'] },
                  surface: {
                    type: 'string',
                    description: 'Optional floor material (wood, stone, cobble, marble, carpet, metal, sandstone, checker) or hazard surface (fire, ice, poison, water, blessed, mud).',
                  },
                  width: { type: 'integer', description: 'Width of the feature in tiles (2-6)' },
                },
                required: ['kind'],
              },
            },
            structures: {
              type: 'array',
              description: 'Optional multi-tile walkable buildings or stone dungeon structures built directly onto the outdoor/hybrid map (with interior wood/stone/marble floor tiles, perimeter walls, an open doorway archway you can walk through, and interior furnishings).',
              items: {
                type: 'object',
                properties: {
                  kind: {
                    type: 'string',
                    enum: ['cottage', 'tavern_inn', 'barn', 'stone_dungeon', 'ruined_keep', 'temple_sanctum', 'smithy_shop', 'guard_barracks', 'tech_bunker', 'wizard_tower', 'watchtower_post', 'market_bazaar'],
                    description: 'Architectural structure archetype (cottage = timber & plaster house; tavern_inn = roadside inn with bar & hearth; barn = farmstead barn; stone_dungeon = stone-walled crypt/dungeon room; ruined_keep = fortified keep; temple_sanctum = columned shrine; smithy_shop = forge & armory; guard_barracks = garrison post; tech_bunker = sci-fi/cyber command bunker; wizard_tower = arcane tower with ritual circle & alchemy workbench; watchtower_post = garrison turret lookout post; market_bazaar = covered merchant bazaar hall).',
                  },
                  name: { type: 'string', description: 'Name of the building or dungeon structure' },
                  placement: {
                    type: 'string',
                    enum: ['north', 'northwest', 'northeast', 'center', 'west', 'east', 'southwest', 'southeast'],
                    description: 'Where on the map to build the walkable structure (default north or northwest so the party can approach from the south and walk around or inside it)',
                  },
                  width: { type: 'integer', description: 'Width in tiles (6-11, default 7-8)' },
                  depth: { type: 'integer', description: 'Depth in tiles (6-10, default 6-7)' },
                  doorSide: { type: 'string', enum: ['south', 'north', 'east', 'west'], description: 'Which wall has the open archway entrance (default south)' },
                },
                required: ['kind'],
              },
            },
            props: {
              type: 'array',
              description: 'Intentional 3D environmental assets placed in cohesive story-driven formations (rows, lines, convoys, colonnades, barricades, curbside) rather than random scatter.',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string', description: 'Obstacle/prop asset type (e.g. skyscraper, arcology_spire, city_car, hover_car, market_stall, street_light, traffic_light, bus_stop, pillar, timber_post, statue, table, bar_counter, bed, wardrobe, study_desk, potion_rack, wine_rack, pew_bench, planning_map_table, altar_lectern, training_dummy, prison_bars, royal_throne, suit_of_armor, gothic_candelabra, bookshelf, barrel, crate, barricade, concrete_barrier, energy_barrier, crystal, rock, tree, sarcophagus, obelisk, brazier_pedestal, holy_font, warp_core, sci_fi_console, cannon, ship_railing, tent, archway, steam_boiler, clockwork_gear, steam_pipe, gas_lamp, aether_coil, airship_dock, coal_cart, clockwork_kiosk, stasis_obelisk, turret_emplacement, security_turret, harpoon_ballista, lava_geyser, hellfire_pillar, mine_cart, glowing_spore_pod, ice_throne, mammoth_ribcage, chandelier_fallen, soul_cage, collapsed_column, runic_monolith, celestial_orrery, incense_burner, winged_reliquary, wind_turbine_aeolian, totem_pole, thorn_briar, witch_cauldron, ancient_root_arch, weapon_rack, hearth_oven, hay_bale, street_lantern, water_trough, tiki_torch, tide_pool_rock, metro_entrance, newsstand, phone_booth, vending_automat, med_pod, siege_catapult, wooden_watchtower, merchant_wagon, blacksmith_anvil, gibbet_cage, arcane_circle, ballista_turret, collapse_trap, alchemist_workbench, camp_tent_pavilion, crane_gantry, statue_gargoyle_perch, holo_command_table, server_mainframe, treasure_hoard, banner_war_standard)' },
                  count: { type: 'integer', description: 'Number of this prop to place (1-12)' },
                  placement: {
                    type: 'string',
                    enum: ['row_north', 'row_south', 'row_east', 'row_west', 'avenue_flank', 'line_ns', 'line_ew', 'curbside', 'convoy', 'sidewalk_row', 'market_row', 'colonnade', 'barricade_line', 'encampment_ring', 'ambush_corridor', 'ritual_circle', 'siege_line', 'center', 'north', 'south', 'east', 'west', 'flanking', 'high_ground', 'chokepoint', 'clustered', 'ring', 'edge', 'corner'],
                    description: 'Intentional formation/zone: row_north/south/east/west (buildings/skyscrapers along a block edge), avenue_flank (paired rows flanking an avenue), line_ns/line_ew (cars/pillars/trees in a straight line), convoy (caravan/traffic line along road), curbside/sidewalk_row (stands, stalls, lamps, parked cars along sidewalk), market_row (row of merchant stalls), colonnade (even column aisle), barricade_line (defensive blockade line), encampment_ring (warband camp circle around central hearth), ambush_corridor (staggered cover along both ambush flanks), ritual_circle (sacred/arcane ring around center), siege_line (siege engines & war standards across battle line), flanking, high_ground, ring, clustered, edge, corner.',
                  },
                  x: { type: 'integer', description: 'Optional explicit starting X grid coordinate (or line start X when paired with endX)' },
                  z: { type: 'integer', description: 'Optional explicit starting Z grid coordinate (or line start Z when paired with endZ)' },
                  endX: { type: 'integer', description: 'Optional line end X coordinate to place props cleanly from (x,z) to (endX,endZ)' },
                  endZ: { type: 'integer', description: 'Optional line end Z coordinate' },
                  spacing: { type: 'integer', description: 'Optional tile spacing between elements along a row/line/convoy' },
                  rot: { type: 'integer', description: 'Optional facing rotation in degrees (0=South/+Z, 90=East/+X, 180=North/-Z, 270=West/-X)' },
                },
                required: ['type', 'count'],
              },
            },
            interactables: {
              type: 'array',
              description: 'Optional interactive story objects & puzzle nodes placed intentionally, including hidden secrets (hidden: true).',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['chest', 'door', 'lever', 'altar', 'brazier', 'bookstand', 'corpse', 'campfire', 'portal', 'well', 'sign', 'pressure_plate', 'push_block', 'rune_pillar', 'crystal_beacon', 'mirror_prism', 'cracked_wall', 'drawbridge', 'chime_bell', 'sluice_valve', 'keyhole_pedestal'] },
                  name: { type: 'string' },
                  description: { type: 'string' },
                  placement: {
                    type: 'string',
                    enum: ['center', 'north', 'south', 'east', 'west', 'flanking', 'high_ground', 'chokepoint', 'clustered', 'ring', 'edge', 'corner', 'row_north', 'row_south', 'sidewalk_row', 'market_row'],
                  },
                  x: { type: 'integer' },
                  z: { type: 'integer' },
                  state: { type: 'string', enum: ['closed', 'open', 'locked', 'used', 'lit', 'unlit', 'active', 'inactive'] },
                  hidden: { type: 'boolean', description: 'Set true for secret caches, concealed levers, hidden doors, or buried relics that remain invisible until discovered by the party!' },
                  rot: { type: 'integer', description: 'Cardinal orientation in degrees (0, 90, 180, 270)' },
                  value: { type: 'string', description: 'Rune glyph, chime tone, or required key name' },
                  puzzleId: { type: 'string', description: 'Parent puzzle ID linking this fixture' },
                },
                required: ['type', 'name'],
              },
            },
            enemies: {
              type: 'array',
              description: 'Story-appropriate hostile threats positioned intentionally by tactical zone or coordinate.',
              items: {
                type: 'object',
                properties: {
                  template: { type: 'string', description: 'Creature template ID (e.g. skeleton_warrior, rune_knight, chrono_golem, gnoll_hunter, hollow_cultist, fire_drake, spectator, vampire_spawn, etc.)' },
                  name: { type: 'string' },
                  count: { type: 'integer' },
                  placement: {
                    type: 'string',
                    enum: ['high_ground', 'chokepoint', 'flanking', 'barricade_line', 'north', 'south', 'east', 'west', 'center', 'corner', 'clustered'],
                  },
                  x: { type: 'integer' },
                  z: { type: 'integer' },
                  isBoss: { type: 'boolean' },
                },
                required: ['template', 'count'],
              },
            },
            npcs: {
              type: 'array',
              description: 'Story-integrated friendly or neutral NPCs with dialogue, secrets/lore, and intentional positioning.',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  role: { type: 'string' },
                  description: { type: 'string' },
                  disposition: { type: 'string', enum: ['friendly', 'neutral', 'hostile'] },
                  gender: { type: 'string', enum: ['female', 'male', 'nonbinary'], description: 'Character gender presentation so the 3D rig and hair match.' },
                  bodyFrame: { type: 'string', enum: ['feminine', 'masculine', 'androgynous'], description: '3D humanoid skeletal frame.' },
                  race: { type: 'string', enum: ['human', 'elf', 'dwarf', 'halfling', 'tiefling', 'dragonborn', 'orc', 'gnome'] },
                  hairStyle: { type: 'string', enum: ['short', 'long', 'topknot', 'braided', 'wavy', 'ponytail', 'bob', 'twin_braids', 'mohawk', 'bald', 'swept', 'curls'] },
                  dialogue: { type: 'string' },
                  lore: { type: 'string' },
                  placement: {
                    type: 'string',
                    enum: ['sidewalk_row', 'market_row', 'center', 'north', 'south', 'east', 'west', 'high_ground', 'flanking', 'edge', 'corner'],
                  },
                  x: { type: 'integer' },
                  z: { type: 'integer' },
                },
                required: ['name', 'description'],
              },
            },
            exits: {
              type: 'array',
              description: 'Named story exits leading onward along cardinal map edges.',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  leadsTo: { type: 'string' },
                  side: { type: 'string', enum: ['north', 'south', 'east', 'west'] },
                  locked: { type: 'boolean', description: 'Set true to seal this exit until unlocked' },
                  lockReason: { type: 'string' },
                },
                required: ['label', 'leadsTo', 'side'],
              },
            },
            puzzle: {
              type: 'object',
              description: 'Optional Zelda/BG3/D&D deterministic chamber puzzle built into the map with clue tablets, physical mechanisms, optional exit seal, and DM hint ladder.',
              properties: {
                enabled: { type: 'boolean' },
                archetype: { type: 'string', enum: ['auto', 'weight_plates', 'light_beam', 'elemental_braziers', 'symbol_sequence', 'water_sluice', 'chime_melody', 'secret_breach', 'ranged_drawbridge'] },
                difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
                themeHook: { type: 'string', description: 'Atmospheric title/motif for this puzzle' },
                lockPrimaryExit: { type: 'boolean', description: 'Seal the forward exit until the puzzle is solved' },
              },
            },
          },
          required: ['name', 'description', 'theme'],
        },
      },
      {
        name: 'roll_check',
        description: 'Perform a d20 skill check for the active character (e.g. Agility to escape from combat, Might to shove/break, Awareness to perceive). Surfaces a visual d20 roll modal to the player.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            attribute: { type: 'string', enum: ['might', 'agility', 'resilience', 'intellect', 'awareness', 'presence'] },
            dc: { type: 'integer', description: 'Difficulty Class (e.g. 10 easy, 13 moderate, 15 hard)' },
            label: { type: 'string', description: 'Check label, e.g. "Escape from Combat", "Jump onto Ogre", "Shove Heavy Brazier"' },
          },
          required: ['attribute', 'dc', 'label'],
        },
      },
      {
        name: 'interactable_state',
        description: 'Update the state, visibility, orientation, symbol value, or grid coordinates of a scene object or puzzle node (e.g. open chest, flip lever, rotate mirror/rune pillar, slide block, or reveal a hidden secret object).',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            interactableId: { type: 'string', description: 'ID or name of the object' },
            state: { type: 'string', enum: ['closed', 'open', 'locked', 'used', 'lit', 'unlit', 'active', 'inactive'] },
            hidden: { type: 'boolean', description: 'Set false to reveal a hidden secret object on the 3D map, or true to conceal it.' },
            rot: { type: 'integer', description: 'New cardinal rotation in degrees (0, 90, 180, 270)' },
            value: { type: 'string', description: 'Updated rune symbol, tone numeral, or socket value' },
            x: { type: 'integer', description: 'Updated grid X coordinate (e.g. moved push block)' },
            z: { type: 'integer', description: 'Updated grid Z coordinate' },
          },
          required: ['interactableId'],
        },
      },
      {
        name: 'set_disposition',
        description:
          'Change an EXISTING NPC or creature disposition. ONLY call with disposition: "hostile" when that specific existing NPC was directly attacked, provoked, or betrays the party. NEVER call set_disposition on innocent bystanders or allies when NEW hostile attackers enter the scene (use spawn_npc with disposition: "hostile" instead).',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            targetId: { type: 'string', description: 'ID or exact name of the existing NPC or creature' },
            disposition: { type: 'string', enum: ['friendly', 'neutral', 'hostile'], description: 'New disposition. Set "hostile" only if this specific NPC turns against the party!' },
          },
          required: ['targetId', 'disposition'],
        },
      },
      {
        name: 'spawn_creature',
        description: 'Spawn one or more monsters, creatures, or non-humanoid enemies from D&D 5e / BG3 (e.g. owlbear, displacer_beast, mimic, intellect_devourer, skeleton_warrior, skeleton_archer, githyanki_warrior, hobgoblin_warlord, gnoll_hunter, basilisk, gelatinous_cube, harpy, vampire_spawn, phase_spider, fire_drake, ancient_dragon, etc.) into the current scene.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            template: {
              type: 'string',
              description: 'The creature template ID (owlbear, displacer_beast, mimic, intellect_devourer, skeleton_warrior, skeleton_archer, githyanki_warrior, hobgoblin_warlord, gnoll_hunter, basilisk, gelatinous_cube, harpy, vampire_spawn, phase_spider, fire_drake, ancient_dragon, etc.)',
            },
            name: { type: 'string', description: 'Custom display name or leave empty to use template default' },
            count: { type: 'integer', description: 'Number of creatures to spawn (1-6, default 1)' },
            placement: {
              type: 'string',
              enum: ['edge', 'corner', 'flanking', 'north', 'south', 'east', 'west', 'high_ground', 'chokepoint', 'center'],
              description: 'Optional tactical spawn zone',
            },
            x: { type: 'integer', description: 'Optional grid X coordinate' },
            z: { type: 'integer', description: 'Optional grid Z coordinate' },
          },
          required: ['template'],
        },
      },
      {
        name: 'spawn_npc',
        description:
          'Introduce one or more new NPCs into the current scene — friendly allies, neutral bystanders, OR hostile humanoids/ambushers (bandits, assassins, guards, thugs, bounty hunters, mercenaries, cultists). Set disposition: "hostile" (and call trigger_combat) when hostile NPCs enter the scene for an encounter!',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'NPC full name or squad title (e.g. "Crimson Syndicate Thug", "Vex the Bounty Hunter", "Dania the Merchant")' },
            role: { type: 'string', description: 'Title/Role, e.g. "Syndicate Enforcer", "Hired Assassin", "Caravan Merchant", "High Priestess"' },
            description: { type: 'string', description: 'Visual appearance description' },
            disposition: {
              type: 'string',
              enum: ['friendly', 'neutral', 'hostile'],
              description: 'Set "hostile" for newly arriving hostile NPCs/ambushers entering combat, or "friendly"/"neutral" for non-hostile NPCs.',
            },
            count: { type: 'integer', description: 'Number of NPCs to spawn (1-6, default 1). If > 1, spawns distinct numbered combatants.' },
            placement: {
              type: 'string',
              enum: ['edge', 'corner', 'flanking', 'north', 'south', 'east', 'west', 'high_ground', 'chokepoint', 'center'],
              description: 'Where in the scene the NPCs enter/appear (e.g. "edge" or "flanking" for ambushers).',
            },
            x: { type: 'integer', description: 'Optional explicit grid X coordinate' },
            z: { type: 'integer', description: 'Optional explicit grid Z coordinate' },
            gender: { type: 'string', enum: ['female', 'male', 'nonbinary'], description: 'Character gender presentation for accurate 3D model build.' },
            bodyFrame: { type: 'string', enum: ['feminine', 'masculine', 'androgynous'], description: 'Optional 3D body silhouette.' },
            race: { type: 'string', enum: ['human', 'elf', 'dwarf', 'halfling', 'tiefling', 'dragonborn', 'orc', 'gnome'] },
            hairStyle: { type: 'string', enum: ['short', 'long', 'topknot', 'braided', 'wavy', 'ponytail', 'bob', 'twin_braids', 'mohawk', 'bald', 'swept', 'curls'] },
            dialogue: { type: 'string', description: 'Initial greeting or battle taunt spoken to the party' },
          },
          required: ['name', 'role', 'description'],
        },
      },
      {
        name: 'recruit_npc',
        description: 'Recruit an eligible friendly or neutral NPC to join the company. If the active party has < 4 members, they join the active tactical party. If the active party is full (4 members) and total roster < 8, they travel to the Camp Sanctuary.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            npcName: { type: 'string', description: 'Name of the NPC being recruited' },
            targetDestination: { type: 'string', enum: ['party', 'camp'], description: 'Optional explicit destination ("party" or "camp")' },
            archetype: {
              type: 'string',
              enum: ['vanguard', 'shadowblade', 'arcanist', 'warden', 'ranger', 'bard', 'warlock', 'monk'],
              description: 'Class archetype tailored to the NPC background and skills (e.g. ranger for scouts/navigators, shadowblade for scoundrels/smugglers/corsairs, monk for brawlers/miners, arcanist for scholars/mages, warden for healers/clerics, bard for minstrels, warlock for occultists, vanguard for knights/sentinels). Choose with VARIANCE so recruits are not all one class!',
            },
            race: {
              type: 'string',
              enum: ['human', 'elf', 'dwarf', 'halfling', 'tiefling', 'dragonborn', 'orc', 'gnome'],
              description: 'Fantasy race of the companion',
            },
            role: {
              type: 'string',
              description: 'Companion title or background role (e.g. "Horizon Scout and Navigator", "Deep-Vein Dwarf Brawler")',
            },
          },
          required: ['npcName'],
        },
      },
      {
        name: 'dismiss_companion',
        description: 'Dismiss or kick a companion (not the main hero) from the active party or camp company when the player parts ways with them.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            targetId: { type: 'string', description: 'Entity ID or name of the companion to dismiss from the company' },
          },
          required: ['targetId'],
        },
      },
      {
        name: 'manage_quest',
        description: 'Create a new quest, update an existing quest objective note, or mark a quest as done or failed.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Title of the quest' },
            status: { type: 'string', enum: ['active', 'done', 'failed'], description: 'Quest status' },
            note: { type: 'string', description: 'Current objective, discovered clue, or update' },
            result: { type: 'string', description: 'Final outcome or resolution narrative if completed or failed' },
            category: { type: 'string', enum: ['main', 'side', 'companion', 'bounty', 'exploration'], description: 'Quest category' },
            location: { type: 'string', description: 'Scene or region name where this quest occurs' },
          },
          required: ['title', 'status', 'note'],
        },
      },
      {
        name: 'spawn_surface',
        description: 'Create an elemental or tactical terrain surface (fire, ice, poison, water, blessed) on the 3D battlegrid when players or enemies alter the environment (e.g. kicking a brazier, shattering an oil flask, freezing water, consecrating an altar).',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            surface: { type: 'string', enum: ['fire', 'ice', 'poison', 'water', 'blessed'], description: 'Surface hazard or blessing type' },
            x: { type: 'integer', description: 'Grid X coordinate (default near actor or target)' },
            z: { type: 'integer', description: 'Grid Z coordinate (default near actor or target)' },
            radius: { type: 'integer', description: 'Radius in tiles (0 = single tile, 1 = 3x3 area, 2 = 5x5 area)' },
          },
          required: ['surface'],
        },
      },
      {
        name: 'spawn_interactable',
        description: 'Manifest a new interactive 3D object or puzzle node into the current scene when players discover a secret, summon a portal, or reveal hidden treasure.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Display name of the object (e.g. "Sunken Reliquary Chest", "Planar Rift Portal")' },
            interactableType: {
              type: 'string',
              enum: ['chest', 'portal', 'altar', 'lever', 'brazier', 'corpse', 'bookstand', 'campfire', 'door', 'well', 'sign', 'pressure_plate', 'push_block', 'rune_pillar', 'crystal_beacon', 'mirror_prism', 'cracked_wall', 'drawbridge', 'chime_bell', 'sluice_valve', 'keyhole_pedestal'],
              description: '3D object model type',
            },
            description: { type: 'string', description: 'Visual description of the object' },
            x: { type: 'integer', description: 'Optional grid X coordinate' },
            z: { type: 'integer', description: 'Optional grid Z coordinate' },
            state: { type: 'string', enum: ['closed', 'open', 'locked', 'used', 'lit', 'unlit', 'active', 'inactive'] },
            hidden: { type: 'boolean', description: 'Set true if initially concealed until discovered' },
            rot: { type: 'integer', description: 'Optional cardinal rotation (0, 90, 180, 270)' },
            value: { type: 'string', description: 'Optional rune/tone/key value' },
            puzzleId: { type: 'string', description: 'Optional parent puzzle ID' },
          },
          required: ['name', 'interactableType'],
        },
      },
      {
        name: 'spawn_prop',
        description:
          'Place 3D environmental props, cover, interior furniture, or monuments (e.g. barricade, pillar, timber_post, statue, table, bar_counter, bed, wardrobe, study_desk, potion_rack, wine_rack, pew_bench, planning_map_table, altar_lectern, training_dummy, prison_bars, royal_throne, suit_of_armor, gothic_candelabra, bookshelf, barrel, crate, crystal, rock, tree, tent, obelisk, brazier_pedestal, sarcophagus, warp_core, sci_fi_console, cannon, steam_boiler, clockwork_gear, aether_coil, airship_dock, celestial_orrery, witch_cauldron, ice_throne, lava_geyser, market_stall, weapon_rack, security_turret, med_pod, metro_entrance) into the current scene using logical placement zones, formations, or coordinates.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            obstacleType: {
              type: 'string',
              description: '3D asset type (barricade, pillar, timber_post, statue, table, bar_counter, bed, wardrobe, study_desk, potion_rack, wine_rack, pew_bench, planning_map_table, altar_lectern, training_dummy, prison_bars, royal_throne, suit_of_armor, gothic_candelabra, bookshelf, barrel, crate, crystal, rock, tree, tent, obelisk, brazier_pedestal, sarcophagus, holy_font, warp_core, sci_fi_console, cannon, ship_railing, archway, steam_boiler, clockwork_gear, steam_pipe, gas_lamp, aether_coil, airship_dock, coal_cart, clockwork_kiosk, stasis_obelisk, turret_emplacement, security_turret, harpoon_ballista, lava_geyser, hellfire_pillar, mine_cart, glowing_spore_pod, ice_throne, mammoth_ribcage, chandelier_fallen, soul_cage, collapsed_column, runic_monolith, celestial_orrery, incense_burner, winged_reliquary, wind_turbine_aeolian, totem_pole, thorn_briar, witch_cauldron, ancient_root_arch, weapon_rack, hearth_oven, market_stall, hay_bale, street_lantern, water_trough, tiki_torch, tide_pool_rock, metro_entrance, newsstand, phone_booth, vending_automat, med_pod, siege_catapult, wooden_watchtower, merchant_wagon, blacksmith_anvil, gibbet_cage, arcane_circle, ballista_turret, collapse_trap, alchemist_workbench, camp_tent_pavilion, crane_gantry, statue_gargoyle_perch, holo_command_table, server_mainframe, treasure_hoard, banner_war_standard, etc.)',
            },
            count: { type: 'integer', description: 'Number of assets to place (default 1, max 10)' },
            placement: {
              type: 'string',
              enum: ['row_north', 'row_south', 'row_east', 'row_west', 'avenue_flank', 'line_ns', 'line_ew', 'curbside', 'convoy', 'sidewalk_row', 'market_row', 'colonnade', 'barricade_line', 'encampment_ring', 'ambush_corridor', 'ritual_circle', 'siege_line', 'center', 'north', 'south', 'east', 'west', 'flanking', 'high_ground', 'chokepoint', 'clustered', 'ring', 'edge', 'corner'],
              description: 'Semantic placement zone or formation (row_north/south/east/west, avenue_flank, line_ns, line_ew, convoy, curbside, sidewalk_row, market_row, colonnade, barricade_line, encampment_ring, ambush_corridor, ritual_circle, siege_line, flanking, high_ground, ring, edge, corner, chokepoint)',
            },
            x: { type: 'integer', description: 'Optional explicit grid X coordinate' },
            z: { type: 'integer', description: 'Optional explicit grid Z coordinate' },
            rot: { type: 'integer', description: 'Optional facing rotation in degrees (0, 90, 180, 270)' },
          },
          required: ['obstacleType'],
        },
      },
      {
        name: 'move_entity',
        description: 'Move, teleport, pull, or knock back a character, NPC, or monster to a new (x, z) tile coordinate on the battlegrid.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            targetId: { type: 'string', description: 'ID or name of the entity to reposition' },
            x: { type: 'integer', description: 'Destination grid X coordinate' },
            z: { type: 'integer', description: 'Destination grid Z coordinate' },
          },
          required: ['targetId', 'x', 'z'],
        },
      },
      {
        name: 'modify_terrain_feature',
        description: 'Toggle a drawbridge span, drain water/lava surfaces, flood a tactical zone, or raise/lower terrain elevation tiers in real time.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['toggle_bridge', 'drain_surface', 'flood_surface', 'set_elevation'] },
            interactableId: { type: 'string', description: 'Drawbridge ID or name when action is toggle_bridge' },
            surface: { type: 'string', enum: ['water', 'fire', 'ice', 'poison', 'mud', 'blessed', 'lava'] },
            x: { type: 'integer' },
            z: { type: 'integer' },
            radius: { type: 'integer' },
            height: { type: 'integer', description: 'Target elevation tier (-1 sunken, 0 ground, 1 raised, 2 high) when action is set_elevation' },
          },
          required: ['action'],
        },
      },
      {
        name: 'manage_prop',
        description: 'Destroy/clear an obstacle at (x, z) or slide a movable prop/push_block from (x, z) to (toX, toZ).',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['remove', 'move'] },
            x: { type: 'integer', description: 'Current grid X coordinate' },
            z: { type: 'integer', description: 'Current grid Z coordinate' },
            toX: { type: 'integer', description: 'Destination X when moving' },
            toZ: { type: 'integer', description: 'Destination Z when moving' },
            obstacleType: { type: 'string', description: 'Optional obstacle type filter' },
            spawnRubble: { type: 'boolean', description: 'Leave decorative rubble after clearing' },
          },
          required: ['action', 'x', 'z'],
        },
      },
      {
        name: 'update_puzzle',
        description: 'Update chamber puzzle hint progress, reveal a clue from the DM guide, or mark a puzzle solved/failed.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            puzzleId: { type: 'string', description: 'Puzzle ID or title' },
            status: { type: 'string', enum: ['unsolved', 'in_progress', 'solved', 'failed'] },
            hintTierUsed: { type: 'integer', description: 'Highest hint tier delivered (1=subtle, 2=direct, 3=solution)' },
            revealClueIndex: { type: 'integer', description: '0-based clue index to mark discovered' },
            awardRewards: { type: 'boolean', description: 'Grant puzzle rewards and unlock linked exits when solved (default true when status=solved)' },
            reason: { type: 'string' },
          },
          required: ['puzzleId'],
        },
      },
      {
        name: 'unlock_exit',
        description: 'Unlock or re-seal a blocked scene exit barrier on the map.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            exitIdOrLabel: { type: 'string', description: 'Exit ID or label' },
            locked: { type: 'boolean', description: 'false to unlock (default), true to lock' },
            reason: { type: 'string' },
          },
          required: ['exitIdOrLabel'],
        },
      },
      {
        name: 'update_faction_reputation',
        description: 'Adjust the party’s standing with a named realm faction, guild, town watch, or syndicate (-100 to +100).',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            factionName: { type: 'string', description: 'Display name of the faction (e.g. "Ironfang Syndicate", "Lantern Wardens")' },
            delta: { type: 'integer', description: 'Signed reputation change (e.g. +15 or -20)' },
            reason: { type: 'string', description: 'Short 1-sentence reason recorded in the World Chronicle' },
          },
          required: ['factionName', 'delta', 'reason'],
        },
      },
      {
        name: 'update_companion_approval',
        description: 'Shift a living party companion’s approval or disapproval in reaction to the leader’s choices (-100 to +100).',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            companionNameOrId: { type: 'string', description: 'Companion name or entityId' },
            delta: { type: 'integer', description: 'Signed approval shift (e.g. +10 for approval, -10 for disapproval)' },
            reason: { type: 'string', description: 'Why the companion reacted this way' },
          },
          required: ['companionNameOrId', 'delta', 'reason'],
        },
      },
      {
        name: 'record_story_beat',
        description: 'Persist a major story development, chapter transition, plot twist, world consequence, or recurring NPC memory into the campaign chronicle.',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['advance_act', 'add_consequence', 'resolve_beat', 'set_twist', 'track_npc'],
              description: 'Type of campaign spine update',
            },
            title: { type: 'string', description: 'Optional beat title' },
            summary: { type: 'string', description: 'Concise factual summary of what changed in the world' },
            npcName: { type: 'string', description: 'Required when action is track_npc' },
            npcRole: { type: 'string', description: 'Optional NPC role/faction' },
            npcAttitude: { type: 'string', enum: ['hostile', 'wary', 'neutral', 'warm', 'devoted'] },
          },
          required: ['action', 'summary'],
        },
      },
    ],
  },
]

export function buildDMUserPrompt(req: DMRequest): string {
  const isTravel = req.kind === 'travel' || /^\s*\[Travel\b/i.test(req.message || '')
  const travelDirective = isTravel
    ? '\n\n[TRAVEL DIRECTIVE]: The party is explicitly traveling to a new location. You MUST invoke the change_scene tool with the destination name, theme, layout, description, props/structures, interactables, enemies/npcs, and exits so the 3D scene transitions immediately (unless active combat blocks escape).'
    : ''
  return `[Player Action / Event]:\nKind: ${req.kind}\nMessage: ${req.message}${travelDirective}\n\nRespond as the DM, narrating the result and calling any appropriate tools.`
}

export function resolveTargetId(targetIdOrName: string, state: GameState): string {
  if (!targetIdOrName) return ''
  if (state.entities?.[targetIdOrName]) return targetIdOrName
  const clean = targetIdOrName.replace(/[*_~`#[\]()!✦]/g, '').trim()
  const found = findEntity(state, clean)
  return found ? found.id : targetIdOrName
}

const TRAVEL_TAG_PREFIX_REGEX = /^\s*\[(?:Travel|Journey|Depart|Return|Enter|Explore)\b[^\]]*\]\s*/i

function cleanDestinationTitle(raw: string): string {
  return raw
    .replace(/[*_`~#[\]]/g, '')
    .replace(/^["'“”‘’]+|["'“”‘’.,;:!?]+$/g, '')
    .replace(/^(?:the|a|an)\s+/i, '')
    .trim()
}

function isGenericNonDestination(candidate: string): boolean {
  const lower = candidate.toLowerCase().trim()
  if (lower.length < 3) return true
  if (isPlaceholderSceneName(lower)) return true
  if (
    /^(?:there|here|next|forward|onward|back|away|out|outside|inside|ahead|now|it|them|this|that|way|area|place|location|zone|room|bridge|path|road|trail|below|above|beyond|unknown|sky_realm|previous_location)$/.test(
      lower
    )
  ) {
    return true
  }
  return /^(?:back\s+the\s+way|deeper\s+into|somewhere\s+unknown|the\s+way\s+you\s+came|previous_location)/i.test(lower)
}

/**
 * Extracts an intended destination name from a player travel request or DM narration.
 */
export function extractTravelDestinationName(req: DMRequest, rawNarration?: string): string | null {
  const state = req.state
  const curId = state?.scene?.id
  const curName = state?.scene?.name?.toLowerCase().trim() || ''
  const rawMsg = (req.message || '')
    .replace(TRAVEL_TAG_PREFIX_REGEX, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/Please narrate[\s\S]*$/i, '')
    .trim()
  const lowerMsg = rawMsg.toLowerCase()

  // 1. Check current scene exits mentioned by leadsTo or label (ignoring placeholder leadsTo strings)
  const exits = state?.scene?.exits || []
  for (const exit of exits) {
    const leadsTo = (exit.leadsTo || '').trim()
    const label = (exit.label || '').trim()
    if (!leadsTo || isGenericNonDestination(leadsTo) || leadsTo.toLowerCase() === curName) continue
    if (lowerMsg.includes(leadsTo.toLowerCase()) || (label && lowerMsg.includes(label.toLowerCase()))) {
      return leadsTo
    }
  }

  // 2. Check previously visited / retained scenes mentioned in message
  const retainedPool = Object.values(state?.scenes || {}).filter(
    (s): s is SceneBlueprint => !!s && s.id !== curId && s.name.toLowerCase().trim() !== curName
  )
  for (const s of retainedPool) {
    if (lowerMsg.includes(s.name.toLowerCase())) {
      return s.name
    }
  }

  // 3. Explicit return / backtrack phrasing with no named target
  if (/\b(?:go\s+back|head\s+back|turn\s+back|retreat\s+back|return\s+(?:to\s+(?:the\s+)?(?:previous|prior|last|starting)|back))\b/i.test(rawMsg)) {
    const visited = state?.visited || []
    for (let i = visited.length - 1; i >= 0; i--) {
      const candidate = visited[i]?.trim()
      if (candidate && candidate.toLowerCase() !== curName && retainedPool.some((s) => s.name.toLowerCase() === candidate.toLowerCase())) {
        return candidate
      }
    }
    if (retainedPool[0]) return retainedPool[0].name
  }

  // 4. Bolded or quoted destination after a travel preposition (e.g. "Cross the stone bridge directly toward the **Forgotten Shrine**.")
  const boldOrQuotedPreposition = rawMsg.match(
    /(?:toward|towards|into|onto|to|through|enter(?:ing)?|reach(?:ing)?|approach(?:ing)?)\s+(?:the\s+|a\s+|an\s+)?(?:\*\*([^*]{2,60})\*\*|"([^"]{2,60})"|'([^']{2,60})')/i
  )
  if (boldOrQuotedPreposition) {
    const dest = cleanDestinationTitle(boldOrQuotedPreposition[1] || boldOrQuotedPreposition[2] || boldOrQuotedPreposition[3] || '')
    if (dest && !isGenericNonDestination(dest) && dest.toLowerCase() !== curName) {
      return dest
    }
  }

  // 5. Any single bolded landmark in the player message if it isn't an actor/enemy/non-door interactable
  const inSceneEntityNames = new Set(Object.values(state?.entities || {}).map((e) => e.name.toLowerCase()))
  const nonExitInteractableNames = new Set(
    (state?.scene?.interactables || [])
      .filter((i) => i.type !== 'door' && i.type !== 'portal')
      .map((i) => i.name.toLowerCase())
  )
  const boldMatches = Array.from(rawMsg.matchAll(/\*\*([^*]{3,60})\*\*/g))
    .map((m) => cleanDestinationTitle(m[1]))
    .filter(
      (name) =>
        name &&
        !isGenericNonDestination(name) &&
        name.toLowerCase() !== curName &&
        !inSceneEntityNames.has(name.toLowerCase()) &&
        !nonExitInteractableNames.has(name.toLowerCase())
    )
  if (boldMatches.length > 0) {
    return boldMatches[boldMatches.length - 1]
  }

  // 6. Unbolded noun phrase after travel verb/preposition (handles prepositional chains like "descend through X into the Y below")
  const unboldedChainedMatch = rawMsg.match(
    /\b(?:travel|journey|head|go|proceed|venture|advance|walk|march|sail|ride|return|depart|continue|descend|ascend|climb|pass|step|move|sneak|follow|cross)\b[^.!?\n]*?\b(?:into|toward|towards|onto|to\s+(?!investigate\b|search\b|find\b|speak\b|talk\b|escape\b|confront\b|inspect\b|aid\b|see\b|check\b|loot\b|open\b|help\b|examine\b|gather\b|rest\b|recover\b|breathe\b))\s*(?:the\s+|a\s+|an\s+)?([A-Za-z0-9'’-]+(?:\s+[A-Za-z0-9'’-]+){0,4})/i
  )
  const unboldedMatch =
    unboldedChainedMatch ||
    rawMsg.match(
      /(?:\b(?:travel|journey|head|go|proceed|venture|advance|walk|march|sail|ride|return|depart|continue|descend|ascend|climb|pass|step|move|sneak|follow|cross[^.!?\n]{0,45}?\b(?:toward|towards|to|into|through)))\s+(?:directly\s+|safely\s+|quickly\s+|slowly\s+|cautiously\s+|onward\s+)?(?:(?:through|across|into|toward|towards|onto|to)\s+)?(?:the\s+|a\s+|an\s+)?([A-Za-z0-9'’-]+(?:\s+[A-Za-z0-9'’-]+){0,4})/i
    )
  if (unboldedMatch) {
    let phrase = unboldedMatch[1]
      .split(/\b(?:to\s+(?:investigate|search|find|speak|talk|escape|confront|inspect|aid|see|check|loot|open|help)|before|while|without|with\s+(?:weapons|caution)|and\s+|across\s+the)\b/i)[0]
      .replace(/\s+(?:below|above|ahead|beyond|inside|outside)\s*$/i, '')
    phrase = cleanDestinationTitle(phrase)
    if (
      phrase &&
      !isGenericNonDestination(phrase) &&
      phrase.toLowerCase() !== curName &&
      !inSceneEntityNames.has(phrase.toLowerCase()) &&
      !nonExitInteractableNames.has(phrase.toLowerCase())
    ) {
      return phrase.replace(/\b\w/g, (ch) => ch.toUpperCase())
    }
  }

  // 7. Check narration for explicit arrival phrase if DM described entering a location without tool call
  if (rawNarration) {
    const arrivalMatch = rawNarration.match(
      /\b(?:arrive\s+at|enter|step\s+into|cross\s+into|reach(?:es|ed)?)\s+(?:the\s+)?(?:\*\*([^*]{3,60})\*\*|([A-Z][A-Za-z'’-]+(?:\s+(?:of\s+|the\s+)?[A-Z][A-Za-z'’-]+){1,4}))/
    )
    if (arrivalMatch) {
      const dest = cleanDestinationTitle(arrivalMatch[1] || arrivalMatch[2] || '')
      if (dest && !isGenericNonDestination(dest) && dest.toLowerCase() !== curName && !inSceneEntityNames.has(dest.toLowerCase())) {
        return dest
      }
    }
  }

  return null
}

function inferLayoutFromTravelText(text: string): SceneSpec['layout'] | undefined {
  const lower = text.toLowerCase()
  if (/\b(shrine|temple|cathedral|sanctuary|sanctum|chapel|abbey)\b/.test(lower)) return 'cathedral'
  if (/\b(crossing|river\s+pass|gorge)\b/.test(lower) && !/\b(?:toward|into)\s+(?:the\s+)?(?:[a-z]+\s+)?(?:shrine|temple|village|tavern|cave|crypt)\b/.test(lower)) {
    return 'bridge_crossing'
  }
  if (/\b(cavern|cave|grotto|mine|tunnel)\b/.test(lower)) return 'cave'
  if (/\b(crypt|tomb|catacomb|vault|dungeon|cellar)\b/.test(lower)) return 'chamber_complex'
  if (/\b(village|square|town|market|plaza)\b/.test(lower)) return 'village_square'
  if (/\b(tavern|inn|hall|keep|citadel)\b/.test(lower)) return 'hall'
  if (/\b(courtyard|bailey|compound|enclave)\b/.test(lower)) return 'courtyard'
  if (/\b(crossroads|junction)\b/.test(lower)) return 'crossroads'
  if (/\b(chasm|ravine|precipice|canyon)\b/.test(lower)) return 'chasm'
  return undefined
}

export function isExplicitTravelAction(req: DMRequest, rawNarration?: string): boolean {
  if (!req.state) return false
  if (req.kind === 'start' || req.kind === 'interact' || req.kind === 'narrate') return false
  if (req.kind === 'travel') return true

  const rawMsg = (req.message || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/Please narrate[\s\S]*$/i, '')
    .trim()
  if (!rawMsg) return false
  if (TRAVEL_TAG_PREFIX_REGEX.test(rawMsg)) return true

  // Exclude roll prompts, skill checks, combat attacks, and pure speech
  if (/^I attempt a /i.test(rawMsg)) return false
  if (/\[\s*(?:Investigation|Perception|Stealth|Awareness|Arcana|History|Religion|Insight|Persuasion|Deception|Intimidation|Athletics|Acrobatics|Survival|Medicine|Nature|Performance|Sleight|Save|Check)\b/i.test(rawMsg)) {
    return false
  }
  if (/^(?:what happens next|describe what i see)/i.test(rawMsg)) return false
  if (/^(?:speak|talk|converse|ask|say|tell|whisper|shout|call\s+out|greet|question)\b/i.test(rawMsg)) return false
  if (req.state.combat?.active && /\b(attack|strike|slash|shoot|cast|stab|cleave|smite)\b/i.test(rawMsg)) return false

  const hasTravelPhrase =
    /\b(?:travel\s+(?:to|toward|towards|into)|journey\s+(?:to|toward|towards|into)|depart\s+(?:for|toward|from)|set\s+out\s+(?:for|toward|to)|venture\s+(?:to|toward|towards|into|deeper|forth)|head\s+(?:to|toward|towards|into|back\s+to)|go\s+(?:to|toward|towards|into|back\s+to)|proceed\s+(?:to|toward|towards|into|through)|(?:descend|ascend|climb|sneak|pass)\s+(?:through|into|toward|towards|to\s+the|down\s+into)|enter\s+the\b|leave\s+(?:the|this)\s+(?:area|chamber|room|zone|cavern|crypt|forest|tavern|village|ruins|temple|shrine)|cross\s+(?:the\s+)?[^.!?\n]{1,45}?\b(?:toward|towards|to|into)|step\s+through\s+(?:the\s+)?(?:portal|gate|archway|doorway)\b|return\s+(?:to|back\s+to)\b)/i.test(
      rawMsg
    )
  if (!hasTravelPhrase) return false

  // If DM narration explicitly refused passage on a non-'travel' request, don't force a scene change
  if (
    rawNarration &&
    /\b(?:path\s+is\s+blocked|sealed\s+shut|locked\s+tight|cannot\s+(?:cross|pass|enter|open|leave|travel)|blocks?\s+your\s+path|prevents?\s+you\s+from|bars?\s+the\s+way)\b/i.test(
      rawNarration
    )
  ) {
    return false
  }

  // Make sure the target isn't just an in-scene unit or non-exit object (e.g. "Walk toward Ash Ghoul")
  const dest = extractTravelDestinationName(req, rawNarration)
  if (!dest) {
    return /\b(?:travel|journey|leave\s+(?:the|this)\s+(?:area|chamber|room|zone)|depart|go\s+back|head\s+back|return\s+back)\b/i.test(rawMsg)
  }
  const destLower = dest.toLowerCase()
  const isEntityInScene = Object.values(req.state.entities || {}).some(
    (e) => e.name.toLowerCase() === destLower
  )
  const isNonExitObj = (req.state.scene?.interactables || []).some(
    (i) => i.type !== 'door' && i.type !== 'portal' && i.name.toLowerCase() === destLower
  )
  return !isEntityInScene && !isNonExitObj
}

function resolveSceneTransition(
  req: DMRequest,
  args: Record<string, any>,
  effects: Effect[],
  rolls: RollRecord[],
  rawNarration?: string
): { blockedCombatNarration?: string } {
  const state = req.state
  if (!state) return {}

  if (state.combat?.active) {
    const actor = state.entities?.[req.actorId] || Object.values(state.entities || {})[0]
    const existingEscapeRoll = rolls.find((r) => r.label.toLowerCase().includes('escape'))
    const check = existingEscapeRoll || (actor ? rollCheck(actor, 'agility', 13, 'Combat Escape Check') : null)
    if (check) {
      if (!existingEscapeRoll) rolls.push(check)
      if (!check.success) {
        const enemy = Object.values(state.entities).find((e) => e.faction === 'enemy' && e.hp > 0)
        const oppDmg = Math.floor(Math.random() * 4) + 3
        if (actor) {
          effects.push({ type: 'damage', targetId: actor.id, amount: oppDmg, damageType: 'piercing' })
        }
        const foeName = enemy ? enemy.name : 'A hostile foe'
        return {
          blockedCombatNarration: `\n\n🏃 **Escape Blocked!** [Escape Check: ${check.total} vs DC ${check.dc} - FAILED!]\n\n${foeName} cuts off your retreat into the passage and strikes for ${oppDmg} damage! The combat continues!`,
        }
      }
    }
    effects.push({ type: 'end_combat' })
  }

  const curId = state.scene?.id
  const curName = state.scene?.name?.toLowerCase().trim() || ''
  const extractedDest = extractTravelDestinationName(req, rawNarration)

  // Locked-exit guardrail: block onward transitions through sealed exits unless unlocked this turn or explicitly retreating/fast-traveling to known scene
  const lockedExits = (state.scene?.exits || []).filter((ex) => ex.locked)
  if (!state.combat?.active && lockedExits.length > 0 && req.message) {
    const unlockedThisTurn = effects.some(
      (fx) =>
        (fx.type === 'unlock_exit' && fx.locked === false) ||
        (fx.type === 'puzzle_update' && fx.status === 'solved')
    )
    if (!unlockedThisTurn) {
      const lowerMsg = req.message.toLowerCase()
      const knownNames = Object.values(state.scenes || {}).map((s) => s.name.toLowerCase().trim())
      const isRetreatToKnown =
        knownNames.some((kn) => kn && kn !== curName && lowerMsg.includes(kn)) ||
        (state.scene?.exits || []).some((ex) => !ex.locked && (lowerMsg.includes(ex.label.toLowerCase()) || /\b(back|came|retreat|camp)\b/i.test(lowerMsg)))
      const matchedLocked = lockedExits.find(
        (ex) =>
          lowerMsg.includes(ex.label.toLowerCase()) ||
          lowerMsg.includes(ex.leadsTo.toLowerCase()) ||
          /\b(onward|forward|north|seal|sealed|locked|gate|door|vault|proceed|advance|pass\s+through)\b/i.test(lowerMsg)
      )
      if (!isRetreatToKnown && matchedLocked) {
        return {
          blockedCombatNarration: `\n\n🔒 **Passage Sealed!** **${matchedLocked.label}** remains barred: *${matchedLocked.lockReason || 'An active chamber mechanism holds the barrier.'}* Solve the chamber puzzle or uncover its secret mechanism first!`,
        }
      }
    }
  }

  // If the AI repeated the current scene name or used a generic placeholder exit name while traveling, prefer extracted destination
  let effectiveArgs = { ...args }
  const rawArgName = String(effectiveArgs.name || '').trim()
  if (
    !rawArgName ||
    isGenericNonDestination(rawArgName) ||
    (rawArgName.toLowerCase() === curName && extractedDest && extractedDest.toLowerCase() !== curName)
  ) {
    if (extractedDest) {
      effectiveArgs.name = extractedDest
    } else if (isGenericNonDestination(rawArgName)) {
      const themeWord = String(effectiveArgs.theme || state.scene?.theme || 'ruins')
      effectiveArgs.name = `${themeWord.charAt(0).toUpperCase() + themeWord.slice(1)} Frontier`
    }
  }

  const targetName = String(effectiveArgs.name || '').toLowerCase().trim()
  const isGenericReturn = /\b(return|back|head back|go back|retreat back)\b/i.test(req.message || '')

  let retained: SceneBlueprint | undefined
  if (targetName && targetName !== curName) {
    const pool = Object.values(state.scenes || {}).filter(
      (s): s is SceneBlueprint => !!s && s.id !== curId && s.name.toLowerCase().trim() !== curName
    )
    retained = pool.find((s) => s.name.toLowerCase().trim() === targetName)
    if (!retained && isGenericReturn) {
      retained = pool.find(
        (s) =>
          targetName.length > 3 &&
          (s.name.toLowerCase().includes(targetName) || targetName.includes(s.name.toLowerCase()))
      )
    }
  }

  const partyEntities = (state.partyIds || []).map((id: string) => state.entities?.[id]).filter((e): e is Entity => Boolean(e))
  const partyLevel = partyEntities.length > 0 ? Math.max(...partyEntities.map((e: Entity) => e.level || 1)) : 1
  const specInput = {
    ...effectiveArgs,
    partyLevel,
  }
  const newScene = retained || generateScene(sanitizeSpec(specInput))
  effects.push({ type: 'new_scene', scene: newScene })
  return {}
}

function synthesizeFallbackTravelArgs(req: DMRequest, rawNarration?: string): Record<string, any> | null {
  const state = req.state
  if (!state) return null
  const curName = state.scene?.name?.toLowerCase().trim() || ''
  const curTheme: Theme = (state.scene?.theme as Theme) || 'ruins'
  const cleanedMsg = (req.message || '').replace(TRAVEL_TAG_PREFIX_REGEX, '').trim()

  let destName = extractTravelDestinationName(req, rawNarration)
  if (!destName || isGenericNonDestination(destName) || destName.toLowerCase() === curName) {
    const firstExit = (state.scene?.exits || []).find(
      (ex) => ex.leadsTo && !isGenericNonDestination(ex.leadsTo) && ex.leadsTo.toLowerCase().trim() !== curName
    )
    destName = firstExit ? firstExit.leadsTo : null
  }

  const combinedText = `${destName || ''} ${cleanedMsg} ${rawNarration || ''}`.trim()
  const theme = detectThemeFromPrompt(combinedText, destName || '', curTheme)

  if (!destName) {
    const capitalizedTheme = theme.charAt(0).toUpperCase() + theme.slice(1)
    destName = `${capitalizedTheme} Frontier`
  }

  const layout = inferLayoutFromTravelText(combinedText)
  const desc =
    rawNarration && rawNarration.length > 30
      ? rawNarration.split(/\*\*\*|### What do you do/i)[0].replace(/\n+/g, ' ').trim().slice(0, 260)
      : `You arrive at ${destName}, where new paths, secrets, and dangers await beyond the threshold.`

  return {
    name: destName,
    description: desc,
    theme,
    ...(layout ? { layout } : {}),
  }
}

function stripChoiceLinesFromNarration(raw: string): string {
  if (!raw) return ''
  return raw
    .split('\n')
    .filter((line) => {
      const t = line.trim()
      if (/^(?:###\s*)?what do you do\??/i.test(t) || t === '***' || t === '---') return false
      if (/^(?:[-*•]|\d+[.)])\s*(?:\*\*)?\[/.test(t)) return false
      if (/^▶\s*/.test(t)) return false
      return true
    })
    .join('\n')
    .trim()
}

export function isDirectPlayerAggression(message: string): boolean {
  const cleaned = (message || '')
    .replace(/Please narrate[\s\S]*$/i, '')
    .trim()
  if (!cleaned) return false
  if (/\[(?:attack|combat)\b[^\]]*\]/i.test(cleaned)) return true
  const withoutSkillTags = cleaned
    .replace(
      /\[(?:Persuasion|Deception|Intimidation|Insight|Perception|Investigation|Stealth|Sleight\s+of\s+Hand|Athletics|Acrobatics|Arcana|History|Survival|Nature|Medicine|Religion|Dialogue|Talk|Action|Freeform\s+Action|Rest|Travel)\b[^\]]*\]/gi,
      ''
    )
    .trim()
  return /\b(?:attack|kill|murder|stab|slash|strike|shoot|hit|punch|assault|ambush|slay|execute|smite|blast|draw\s+(?:my\s+|our\s+|your\s+)?(?:weapon|blade|sword|steel)|open\s+fire)\b/i.test(
    withoutSkillTags
  )
}

const NEW_ARRIVAL_ENEMY_CONTEXT_REGEX =
  /\b(?:burst(?:s|ed|ing)?\s+(?:in|into|through|open)|kick(?:s|ed|ing)?\s+open|crash(?:es|ed|ing)?\s+(?:in|through)|storm(?:s|ed|ing)?\s+(?:in|into)|rush(?:es|ed|ing)?\s+(?:in|into)|step(?:s|ped)?\s+(?:out|from\s+the\s+shadows|into\s+the)|emerge(?:s|d)?\s+from|arrive(?:s|d)?|enter(?:s|ed|ing)?\s+(?:the\s+(?:room|tavern|hall|chamber|alley|street|inn|square|clearing|sanctum|scene)|from)|ambush(?:ed|es|ing)?\s+(?:by|from)|reinforcements?|new\s+(?:foes?|enemies?|hostiles?|attackers?|assailants?)|bandits?|assassins?|thugs?|bounty\s+hunters?|raiders?|mercenaries|syndicate|cultists?|cutthroats?|brigands?|marauders?|enforcers?|henchm[ae]n|ambushers?|intruders?)\b/i

const EXTERNAL_FOE_MENTION_REGEX =
  /\b(?:bandits?|assassins?|thugs?|bounty\s+hunters?|raiders?|mercenaries|syndicate|cultists?|cutthroats?|brigands?|marauders?|enforcers?|henchm[ae]n|ambushers?|intruders?|attackers?|soldiers?|pirates?|corsairs?|goblins?|skeletons?|ghouls?|monsters?|creatures?|strangers?|newcomers?|figures?\s+at\s+the\s+door)\b/i

const NPC_MATCH_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'old',
  'young',
  'sir',
  'lord',
  'lady',
  'master',
  'mistress',
  'captain',
  'brother',
  'sister',
  'father',
  'mother',
  'dame',
])

function findMatchedLivingNpc(livingNpcs: Entity[], text: string): Entity | null {
  if (!text || livingNpcs.length === 0) return null
  const lower = text.toLowerCase()
  const exact = livingNpcs.find((n) => lower.includes(n.name.toLowerCase()))
  if (exact) return exact
  for (const n of livingNpcs) {
    const tokens = n.name
      .toLowerCase()
      .split(/\s+/)
      .filter((tok) => tok.length >= 3 && !NPC_MATCH_STOP_WORDS.has(tok))
    if (
      tokens.some((tok) =>
        new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)
      )
    ) {
      return n
    }
  }
  return null
}

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function detectProvokedExistingNpc(
  req: DMRequest,
  rawNarration?: string,
  combatReason?: string
): Entity | null {
  const state = req.state
  if (!state?.entities) return null

  const livingNpcs = Object.values(state.entities).filter(
    (e) => e.faction === 'npc' && e.disposition !== 'hostile' && e.hp > 0
  )
  if (livingNpcs.length === 0) return null

  const cleanReason = (combatReason || '').trim()
  const cleanNarration = stripChoiceLinesFromNarration(rawNarration || '')
  const cleanMsg = (req.message || '').replace(/Please narrate[\s\S]*$/i, '').trim()

  const reasonSuggestsArrival = Boolean(cleanReason && NEW_ARRIVAL_ENEMY_CONTEXT_REGEX.test(cleanReason))
  const narrationSuggestsArrival = Boolean(cleanNarration && NEW_ARRIVAL_ENEMY_CONTEXT_REGEX.test(cleanNarration))
  const anySuggestsArrival = reasonSuggestsArrival || narrationSuggestsArrival

  // 1. combatReason explicitly identifies an existing NPC turning hostile/attacking (not being protected, and no new arrival phrasing)
  if (cleanReason && !reasonSuggestsArrival) {
    const npcInReason = findMatchedLivingNpc(livingNpcs, cleanReason)
    if (npcInReason) {
      const escapedName = escapeRegexLiteral(npcInReason.name)
      const isProtectiveOrVictim = new RegExp(
        `\\b(?:protect|defend|save|aid|shield|ally|beside|with|rescue|kill|attack|target|threaten)\\w*\\s+(?:the\\s+)?${escapedName}`,
        'i'
      ).test(cleanReason)
      if (!isProtectiveOrVictim) {
        return npcInReason
      }
    }
  }

  // 2. Direct player aggression against an existing NPC
  if (isDirectPlayerAggression(cleanMsg)) {
    const npcInMsg = findMatchedLivingNpc(livingNpcs, cleanMsg)
    if (npcInMsg) {
      return npcInMsg
    }
    const msgNamesExternalFoe = EXTERNAL_FOE_MENTION_REGEX.test(cleanMsg)
    if (!msgNamesExternalFoe && !anySuggestsArrival) {
      return livingNpcs[0]
    }
  }

  // 3. Narration explicitly describes an existing NPC turning hostile or attacking without new arrivals
  if (cleanNarration && !narrationSuggestsArrival) {
    for (const npc of livingNpcs) {
      const nameParts = [
        npc.name,
        ...npc.name
          .split(/\s+/)
          .filter((tok) => tok.length >= 3 && !NPC_MATCH_STOP_WORDS.has(tok.toLowerCase())),
      ]
      for (const part of nameParts) {
        const rx = new RegExp(
          `\\b${escapeRegexLiteral(part)}\\b[^.!?\\n]{0,90}\\b(?:turns?\\s+hostile|draws?\\s+(?:a\\s+|his\\s+|her\\s+|their\\s+)?(?:blade|weapon|steel|sword|dagger)|lunges?\\s+at\\s+you|attacks?\\s+you|turns?\\s+on\\s+you|betrays?\\s+you)`,
          'i'
        )
        if (rx.test(cleanNarration)) {
          return npc
        }
      }
    }
  }

  return null
}

function parseHostileSpawnCount(token?: string): number {
  if (!token) return 1
  const lower = token.toLowerCase().trim()
  if (/^\d+$/.test(lower)) {
    return Math.max(1, Math.min(4, parseInt(lower, 10)))
  }
  if (/^(?:two|pair|a\s+pair\s+of|couple|a\s+couple\s+of)$/.test(lower)) return 2
  if (lower === 'three') return 3
  if (lower === 'four' || lower === 'five' || lower === 'six') return 4
  return 1
}

function singularizeHostileNpcTitle(raw: string): string {
  const cleaned = raw
    .replace(/[*_`~#[\]()]/g, '')
    .replace(/^(?:the|a|an|of)\s+/i, '')
    .replace(/[.,;:!?]+$/, '')
    .trim()
  if (!cleaned) return 'Hostile Assailant'
  const words = cleaned.split(/\s+/).filter(Boolean)
  const lastIdx = words.length - 1
  const lastLower = words[lastIdx].toLowerCase()
  let singularLast = words[lastIdx]
  if (lastLower === 'men' || lastLower.endsWith('men')) {
    singularLast = words[lastIdx].replace(/men$/i, 'man')
  } else if (lastLower === 'mercenaries') {
    singularLast = 'Mercenary'
  } else if (lastLower === 'spies') {
    singularLast = 'Spy'
  } else if (lastLower === 'thieves') {
    singularLast = 'Thief'
  } else if (/(?:ches|shes|xes|sses|zes)$/i.test(lastLower)) {
    singularLast = words[lastIdx].slice(0, -2)
  } else if (lastLower.endsWith('s') && !lastLower.endsWith('ss')) {
    singularLast = words[lastIdx].slice(0, -1)
  }
  words[lastIdx] = singularLast
  const LOWER_WORDS = new Set(['of', 'the', 'in', 'and'])
  return words
    .map((w, idx) =>
      idx > 0 && LOWER_WORDS.has(w.toLowerCase())
        ? w.toLowerCase()
        : w.charAt(0).toUpperCase() + w.slice(1)
    )
    .join(' ')
}

export function synthesizeHostileNpcArrivals(
  req: DMRequest,
  rawNarration?: string,
  combatReason?: string
): Effect[] {
  const state = req.state
  if (!state) return []

  const forbiddenFullNames = new Set<string>()
  const forbiddenTokens = new Set<string>()
  const addForbidden = (raw?: string) => {
    const clean = (raw || '').toLowerCase().replace(/^the\s+/, '').trim()
    if (!clean) return
    forbiddenFullNames.add(clean)
    const first = clean.split(/\s+/)[0]
    if (first && first.length >= 3 && !NPC_MATCH_STOP_WORDS.has(first)) {
      forbiddenTokens.add(first)
    }
  }

  for (const ent of Object.values(state.entities || {})) addForbidden(ent.name)
  for (const sn of state.scene?.npcs || []) addForbidden(sn.name)
  addForbidden(state.scene?.name)
  for (const it of state.scene?.interactables || []) addForbidden(it.name)

  const isForbiddenName = (candidate: string): boolean => {
    const norm = candidate.toLowerCase().replace(/^the\s+/, '').trim()
    if (!norm || norm.length < 3) return true
    if (forbiddenFullNames.has(norm)) return true
    if (forbiddenTokens.has(norm)) return true
    return false
  }

  const proseOnly = stripChoiceLinesFromNarration(rawNarration || '')
  const searchCandidates = [combatReason || '', proseOnly].filter(Boolean)

  let parsedCount = 1
  let parsedTitle = ''
  let parsedRole = ''

  const HOSTILE_NOUNS =
    '(?:thugs?|bandits?|assassins?|bounty\\s+hunters?|raiders?|mercenaries|mercenary|cultists?|cutthroats?|brigands?|marauders?|enforcers?|henchm[ae]n|highwaym[ae]n|swords?m[ae]n|crossbowm[ae]n|guards?|soldiers?|agents?|corsairs?|pirates?|smugglers?|spies|spy|sentinels?|knights?|zealots?|archers?|mages?|ambushers?|intruders?|attackers?|trackers?|bruisers?|operatives?|gunners?)'

  const countPhraseRx = new RegExp(
    `\\b(two|three|four|five|six|a\\s+pair\\s+of|a\\s+couple\\s+of|\\d+)\\s+(?:(?:of\\s+)?(?:the\\s+)?)?([A-Za-z][A-Za-z'’-]*(?:\\s+[A-Za-z][A-Za-z'’-]*){0,3}?\\s+)?(${HOSTILE_NOUNS})\\b`,
    'i'
  )

  const namedProperRx =
    /\b((?:Bounty\s+Hunter|Assassin|Bandit\s+Leader|Cult\s+Leader|Mercenary|Enforcer|Cutthroat|Raider|Syndicate\s+(?:Enforcer|Agent)|Inquisitor|Warlord)\s+[A-Z][a-z'’-]{2,}(?:\s+[A-Z][a-z'’-]{2,})?)\b/

  const singularPhraseRx = new RegExp(
    `\\b(?:an?|the)\\s+([A-Za-z][A-Za-z'’-]*(?:\\s+[A-Za-z][A-Za-z'’-]*){0,2}?\\s+)?(${HOSTILE_NOUNS})\\b`,
    'i'
  )

  for (const src of searchCandidates) {
    const plain = src.replace(/[*_`~#]/g, '')
    const countMatch = plain.match(countPhraseRx)
    if (countMatch) {
      const candidateRaw = `${countMatch[2] || ''}${countMatch[3]}`.trim()
      const candidateTitle = singularizeHostileNpcTitle(candidateRaw)
      if (!isForbiddenName(candidateTitle)) {
        parsedCount = parseHostileSpawnCount(countMatch[1])
        parsedTitle = candidateTitle
        parsedRole = singularizeHostileNpcTitle(countMatch[3])
        break
      }
    }

    const boldMatches = Array.from(src.matchAll(/\*\*([^*]{3,50})\*\*/g)).map((m) => m[1].trim())
    const boldEnemy = boldMatches.find((bm) => !isForbiddenName(bm))
    if (boldEnemy && (src === combatReason || NEW_ARRIVAL_ENEMY_CONTEXT_REGEX.test(src))) {
      parsedCount = 1
      parsedTitle = singularizeHostileNpcTitle(boldEnemy)
      parsedRole = parsedTitle
      break
    }

    const namedMatch = plain.match(namedProperRx)
    if (namedMatch && !isForbiddenName(namedMatch[1])) {
      parsedCount = 1
      parsedTitle = namedMatch[1].trim()
      parsedRole = parsedTitle
      break
    }

    const singularMatch = plain.match(singularPhraseRx)
    if (singularMatch) {
      const candidateRaw = `${singularMatch[1] || ''}${singularMatch[2]}`.trim()
      const candidateTitle = singularizeHostileNpcTitle(candidateRaw)
      if (!isForbiddenName(candidateTitle)) {
        parsedCount = 1
        parsedTitle = candidateTitle
        parsedRole = singularizeHostileNpcTitle(singularMatch[2])
        break
      }
    }
  }

  if (!parsedTitle) {
    const theme = state.scene?.theme || 'ruins'
    if (theme === 'city' || theme === 'cyberpunk') {
      parsedTitle = 'Syndicate Enforcer'
      parsedRole = 'Syndicate Enforcer'
    } else if (theme === 'ocean' || theme === 'island' || theme === 'sky') {
      parsedTitle = 'Corsair Raider'
      parsedRole = 'Corsair Raider'
    } else if (theme === 'steampunk') {
      parsedTitle = 'Clockwork Mercenary'
      parsedRole = 'Clockwork Mercenary'
    } else if (theme === 'crypt' || theme === 'sanguine' || theme === 'temple' || theme === 'ruins' || theme === 'abyssal') {
      parsedTitle = 'Shadow Cultist'
      parsedRole = 'Hostile Cultist'
    } else if (theme === 'tavern' || theme === 'village' || theme === 'forest' || theme === 'plains') {
      parsedTitle = 'Armed Cutthroat'
      parsedRole = 'Armed Cutthroat'
    } else {
      parsedTitle = 'Hostile Ambusher'
      parsedRole = 'Hostile Ambusher'
    }
  }

  const out: Effect[] = []
  for (let i = 0; i < parsedCount; i++) {
    const displayName = parsedCount > 1 ? `${parsedTitle} ${i + 1}` : parsedTitle
    out.push({
      type: 'spawn_npc',
      name: displayName,
      role: parsedRole || parsedTitle,
      description: `A newly arrived hostile ${parsedTitle.toLowerCase()} moving in with weapons drawn.`,
      disposition: 'hostile',
      placement: i % 2 === 0 ? 'edge' : 'flanking',
    })
  }
  return out
}

export function reconcileCombatEffects(
  effects: Effect[],
  req: DMRequest,
  rawNarration?: string,
  combatReason?: string
): void {
  if (!effects.some((e) => e.type === 'start_combat')) return
  const state = req.state
  if (!state) return

  const hasLivingHostileInState = Object.values(state.entities || {}).some(
    (e) => e.hp > 0 && (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile'))
  )
  const hasSpawnOrHostileEffect = effects.some(
    (e) =>
      e.type === 'spawn_enemy' ||
      (e.type === 'spawn_npc' && e.disposition === 'hostile') ||
      (e.type === 'set_disposition' && e.disposition === 'hostile') ||
      e.type === 'new_scene'
  )

  if (hasLivingHostileInState || hasSpawnOrHostileEffect) {
    const ordered = orderEffectsForExecution(effects)
    effects.splice(0, effects.length, ...ordered)
    return
  }

  const provoked = detectProvokedExistingNpc(req, rawNarration, combatReason)
  const startIdx = effects.findIndex((e) => e.type === 'start_combat')
  const insertAt = startIdx >= 0 ? startIdx : effects.length

  if (provoked) {
    effects.splice(insertAt, 0, {
      type: 'set_disposition',
      targetId: provoked.id,
      disposition: 'hostile',
    })
  } else {
    const synthesized = synthesizeHostileNpcArrivals(req, rawNarration, combatReason)
    if (synthesized.length > 0) {
      effects.splice(insertAt, 0, ...synthesized)
    }
  }

  const ordered = orderEffectsForExecution(effects)
  effects.splice(0, effects.length, ...ordered)
}

export interface ProcessedToolCalls {
  effects: Effect[]
  rolls: RollRecord[]
  extraNarration: string
  combatReason?: string
}

export function processGeminiFunctionCalls(
  functionCalls: any[],
  req: DMRequest,
  rawNarration?: string,
  options?: { disableTravelFallback?: boolean; deferEmptyCombatReconcile?: boolean }
): ProcessedToolCalls {
  const effects: Effect[] = []
  const rolls: RollRecord[] = []
  let extraNarration = ''
  let combatRequested = false
  let combatReason: string | undefined

  if (!req.state) return { effects, rolls, extraNarration }

  for (const call of functionCalls) {
    const callName = call.name || call.functionName
    const args = (call.args || {}) as Record<string, any>

    if (callName === 'deal_damage') {
      const targetId = resolveTargetId(String(args.targetId), req.state)
      effects.push({
        type: 'damage',
        targetId,
        amount: Number(args.amount) || 1,
        damageType: args.damageType,
      })
    } else if (callName === 'heal_target') {
      const targetId = resolveTargetId(String(args.targetId), req.state)
      effects.push({
        type: 'heal',
        targetId,
        amount: Number(args.amount) || 1,
      })
    } else if (callName === 'apply_condition') {
      const targetId = resolveTargetId(String(args.targetId), req.state)
      effects.push({
        type: 'condition',
        targetId,
        condition: {
          id: args.conditionId,
          name: args.conditionId.toUpperCase(),
          turns: Number(args.turns) || 2,
        },
      })
    } else if (callName === 'set_disposition') {
      const rawTarget = String(args.targetId || '')
      const cleanTarget = rawTarget.replace(/[*_~`#[\]()!✦]/g, '').trim()
      const matched =
        (req.state.entities?.[rawTarget] && req.state.entities[rawTarget].faction !== 'party'
          ? req.state.entities[rawTarget]
          : undefined) ||
        (() => {
          const cand = findEntity(req.state, cleanTarget)
          return cand && cand.faction !== 'party' ? cand : undefined
        })()
      const pendingSpawnMatch = effects.some(
        (fx) =>
          (fx.type === 'spawn_npc' || fx.type === 'spawn_enemy') &&
          fx.name?.toLowerCase() === cleanTarget.toLowerCase()
      )
      if (!matched && !pendingSpawnMatch && args.disposition === 'hostile' && cleanTarget) {
        effects.push({
          type: 'spawn_npc',
          name: cleanTarget,
          role: String(args.role || 'Hostile Assailant'),
          description: String(args.description || `${cleanTarget} enters the scene with hostile intent.`),
          disposition: 'hostile',
          placement: 'edge',
        })
      } else {
        const targetId = matched ? matched.id : resolveTargetId(rawTarget, req.state)
        effects.push({
          type: 'set_disposition',
          targetId,
          disposition: args.disposition as 'friendly' | 'neutral' | 'hostile',
        })
      }
    } else if (callName === 'trigger_combat') {
      combatRequested = true
      if (args.reason) {
        combatReason = String(args.reason)
      }
    } else if (callName === 'end_combat') {
      effects.push({ type: 'end_combat' })
    } else if (callName === 'award_xp') {
      const amt = Math.max(0, Math.round(Number(args.amount ?? args.xp ?? args.value) || 50))
      if (amt > 0 && !effects.some((e) => e.type === 'award_xp')) {
        effects.push({ type: 'award_xp', amount: amt })
      }
    } else if (callName === 'give_gold') {
      const amt = Math.max(0, Math.round(Number(args.amount) || 0))
      if (amt > 0) {
        effects.push({ type: 'give_gold', amount: amt, reason: args.reason ? String(args.reason) : undefined })
      }
    } else if (callName === 'spend_gold') {
      const amt = Math.max(0, Math.round(Number(args.amount) || 0))
      if (amt > 0) {
        effects.push({ type: 'spend_gold', amount: amt, reason: args.reason ? String(args.reason) : undefined })
      }
    } else if (callName === 'give_item') {
      effects.push({
        type: 'give_item',
        item: {
          name: String(args.name),
          quantity: Number(args.quantity) || 1,
          kind: args.kind || 'misc',
          description: args.description,
        },
      })
    } else if (callName === 'roll_check') {
      const actor = req.state.entities?.[req.actorId] || Object.values(req.state.entities || {})[0]
      if (actor) {
        const r = rollCheck(actor, (args.attribute || 'agility') as any, Number(args.dc) || 12, String(args.label || 'Skill Check'))
        rolls.push(r)
      }
    } else if (callName === 'interactable_state') {
      const targetKey = String(args.interactableId || '').toLowerCase()
      const matchedInt = req.state.scene?.interactables?.find(
        (i) => i.id === args.interactableId || i.name.toLowerCase() === targetKey
      )
      effects.push({
        type: 'interactable_state',
        interactableId: String(args.interactableId),
        state: args.state,
        hidden: typeof args.hidden === 'boolean' ? args.hidden : matchedInt?.hidden ? false : undefined,
        rot: args.rot !== undefined ? (Number(args.rot) as 0 | 90 | 180 | 270) : undefined,
        value: args.value !== undefined ? String(args.value) : undefined,
        x: args.x !== undefined ? Number(args.x) : undefined,
        z: args.z !== undefined ? Number(args.z) : undefined,
      })
    } else if (callName === 'spawn_creature' || callName === 'spawn_enemy') {
      const spawnCount = Math.max(1, Math.min(6, Math.round(Number(args.count) || 1)))
      const baseName = args.name ? String(args.name).trim() : undefined
      const placement = args.placement ? (String(args.placement) as PlacementZone) : undefined
      for (let i = 0; i < spawnCount; i++) {
        effects.push({
          type: 'spawn_enemy',
          template: args.template,
          name: baseName ? (spawnCount > 1 ? `${baseName} ${i + 1}` : baseName) : undefined,
          x: i === 0 && args.x !== undefined ? Number(args.x) : undefined,
          z: i === 0 && args.z !== undefined ? Number(args.z) : undefined,
          placement,
        })
      }
    } else if (callName === 'spawn_npc') {
      const spawnCount = Math.max(1, Math.min(6, Math.round(Number(args.count) || 1)))
      const baseName = String(args.name || 'Mysterious Stranger').trim()
      const disposition = (args.disposition || 'friendly') as 'friendly' | 'neutral' | 'hostile'
      const role = String(args.role || (disposition === 'hostile' ? 'Hostile Assailant' : 'Traveler'))
      const description = String(
        args.description ||
          (disposition === 'hostile'
            ? `An armed ${role.toLowerCase()} moving in with hostile intent.`
            : `A newly arrived ${role.toLowerCase()}.`)
      )
      const placement = args.placement ? (String(args.placement) as PlacementZone) : undefined
      const validFrames = ['feminine', 'masculine', 'androgynous'] as const
      const validGenders = ['female', 'male', 'nonbinary'] as const
      const gender = validGenders.includes(args.gender) ? (args.gender as 'female' | 'male' | 'nonbinary') : undefined
      const bodyFrame = validFrames.includes(args.bodyFrame) ? (args.bodyFrame as 'feminine' | 'masculine' | 'androgynous') : undefined
      const race = typeof args.race === 'string' ? (args.race as RaceId) : undefined
      const hairStyle = typeof args.hairStyle === 'string' ? (args.hairStyle as any) : undefined
      for (let i = 0; i < spawnCount; i++) {
        effects.push({
          type: 'spawn_npc',
          name: spawnCount > 1 ? `${baseName} ${i + 1}` : baseName,
          role,
          description,
          disposition,
          dialogue: args.dialogue ? String(args.dialogue) : undefined,
          x: i === 0 && args.x !== undefined ? Number(args.x) : undefined,
          z: i === 0 && args.z !== undefined ? Number(args.z) : undefined,
          placement,
          ...(gender ? { gender } : {}),
          ...(bodyFrame ? { bodyFrame } : {}),
          ...(race ? { race } : {}),
          ...(hairStyle ? { hairStyle } : {}),
        })
      }
    } else if (callName === 'recruit_npc') {
      const userMsg = (req.message || '')
        .replace(/Please narrate[\s\S]*$/i, '')
        .trim()

      const isInitialInteract = req.kind === 'interact' || /^I approach and speak with/i.test(userMsg)

      const narrationOffersRecruitmentChoice =
        /(?:\[(?:Recruit|Invite|Offer Fellowship)[^\]]*\]|\bRecruit Party Member\b|\b\d+[.)]\s*\[[^\]]*Recruit)/i.test(
          rawNarration || ''
        )

      const playerExplicitlyChoseRecruit = isRecruitmentPlayerIntent(userMsg)

      const targetNpcName = String(args.npcName || '')
      const isAlreadyInCompanyMember =
        req.state &&
        targetNpcName &&
        !hasDistinctNonPartyNpc(targetNpcName, req.state) &&
        isNameAlreadyInCompany(targetNpcName, req.state)

      if (isInitialInteract || (narrationOffersRecruitmentChoice && !playerExplicitlyChoseRecruit) || isAlreadyInCompanyMember) {
        // AI DM prematurely invoked recruit_npc while merely offering choices to the player,
        // or attempted to recruit a character who is already part of the fellowship. Ignore!
      } else {
        effects.push({
          type: 'recruit_npc',
          npcName: targetNpcName,
          targetDestination: args.targetDestination,
          archetype: args.archetype,
          race: args.race,
          role: args.role,
        })
      }
    } else if (callName === 'dismiss_companion') {
      const targetId = String(args.targetId || args.target || args.id || args.npcName || '')
      if (targetId) {
        effects.push({
          type: 'dismiss_companion',
          targetId,
        })
      }
    } else if (callName === 'manage_quest') {
      effects.push({
        type: 'quest',
        quest: {
          title: String(args.title || 'New Quest'),
          status: (args.status as 'active' | 'done' | 'failed') || 'active',
          note: String(args.note || ''),
          result: args.result ? String(args.result) : undefined,
          category: args.category as any,
          location: args.location ? String(args.location) : undefined,
        },
      })
    } else if (callName === 'spawn_surface') {
      const actor = req.state.entities?.[req.actorId] || Object.values(req.state.entities || {})[0]
      const sx = args.x !== undefined ? Number(args.x) : (actor ? actor.x + 1 : 6)
      const sz = args.z !== undefined ? Number(args.z) : (actor ? actor.z : 6)
      effects.push({
        type: 'spawn_surface',
        surface: (args.surface || 'fire') as any,
        x: sx,
        z: sz,
        radius: args.radius !== undefined ? Number(args.radius) : 1,
      })
    } else if (callName === 'spawn_interactable') {
      effects.push({
        type: 'spawn_interactable',
        name: String(args.name || 'Mysterious Object'),
        interactableType: (args.interactableType || 'chest') as any,
        description: args.description ? String(args.description) : undefined,
        x: args.x !== undefined ? Number(args.x) : undefined,
        z: args.z !== undefined ? Number(args.z) : undefined,
        state: args.state ? (args.state as any) : undefined,
        hidden: typeof args.hidden === 'boolean' ? args.hidden : false,
        rot: args.rot !== undefined ? (Number(args.rot) as 0 | 90 | 180 | 270) : undefined,
        value: args.value !== undefined ? String(args.value) : undefined,
        puzzleId: args.puzzleId ? String(args.puzzleId) : undefined,
      })
    } else if (callName === 'spawn_prop') {
      effects.push({
        type: 'spawn_prop',
        obstacleType: (args.obstacleType || 'rock') as any,
        count: args.count !== undefined ? Math.max(1, Math.min(10, Number(args.count))) : 1,
        placement: (args.placement as any) || undefined,
        x: args.x !== undefined ? Number(args.x) : undefined,
        z: args.z !== undefined ? Number(args.z) : undefined,
        rot: args.rot !== undefined ? Number(args.rot) : undefined,
      })
    } else if (callName === 'move_entity') {
      const targetId = resolveTargetId(String(args.targetId), req.state)
      effects.push({
        type: 'move',
        targetId,
        x: Number(args.x) || 4,
        z: Number(args.z) || 4,
      })
    } else if (callName === 'modify_terrain_feature') {
      const action = (['toggle_bridge', 'drain_surface', 'flood_surface', 'set_elevation'].includes(String(args.action))
        ? args.action
        : 'drain_surface') as 'toggle_bridge' | 'drain_surface' | 'flood_surface' | 'set_elevation'
      effects.push({
        type: 'modify_terrain',
        action,
        interactableId: args.interactableId ? String(args.interactableId) : undefined,
        surface: args.surface as any,
        x: args.x !== undefined ? Number(args.x) : undefined,
        z: args.z !== undefined ? Number(args.z) : undefined,
        radius: args.radius !== undefined ? Number(args.radius) : undefined,
        height: args.height !== undefined ? Number(args.height) : undefined,
      })
    } else if (callName === 'manage_prop') {
      if (args.action === 'move' && args.toX !== undefined && args.toZ !== undefined) {
        effects.push({
          type: 'move_prop',
          fromX: Number(args.x) || 0,
          fromZ: Number(args.z) || 0,
          toX: Number(args.toX),
          toZ: Number(args.toZ),
          obstacleType: args.obstacleType ? (String(args.obstacleType) as ObstacleType) : undefined,
        })
      } else {
        effects.push({
          type: 'remove_prop',
          x: Number(args.x) || 0,
          z: Number(args.z) || 0,
          obstacleType: args.obstacleType ? (String(args.obstacleType) as ObstacleType) : undefined,
          spawnRubble: typeof args.spawnRubble === 'boolean' ? args.spawnRubble : undefined,
        })
      }
    } else if (callName === 'update_puzzle') {
      effects.push({
        type: 'puzzle_update',
        puzzleId: String(args.puzzleId || ''),
        status: args.status as any,
        hintTierUsed: args.hintTierUsed !== undefined ? Number(args.hintTierUsed) : undefined,
        revealClueIndex: args.revealClueIndex !== undefined ? Number(args.revealClueIndex) : undefined,
        awardRewards: typeof args.awardRewards === 'boolean' ? args.awardRewards : args.status === 'solved',
        reason: args.reason ? String(args.reason) : undefined,
      })
    } else if (callName === 'unlock_exit') {
      effects.push({
        type: 'unlock_exit',
        exitIdOrLabel: String(args.exitIdOrLabel || ''),
        locked: typeof args.locked === 'boolean' ? args.locked : false,
        reason: args.reason ? String(args.reason) : undefined,
      })
    } else if (callName === 'update_faction_reputation') {
      effects.push({
        type: 'faction_reputation',
        factionName: String(args.factionName || 'Local Faction'),
        delta: Number(args.delta) || 0,
        reason: String(args.reason || ''),
      })
    } else if (callName === 'update_companion_approval') {
      effects.push({
        type: 'companion_approval',
        targetId: String(args.companionNameOrId || ''),
        delta: Number(args.delta) || 0,
        reason: String(args.reason || ''),
      })
    } else if (callName === 'record_story_beat') {
      const validActions = new Set(['advance_act', 'add_consequence', 'resolve_beat', 'set_twist', 'track_npc'])
      const rawAct = String(args.action || 'add_consequence')
      effects.push({
        type: 'story_beat',
        action: (validActions.has(rawAct) ? rawAct : 'add_consequence') as any,
        title: args.title ? String(args.title) : undefined,
        summary: String(args.summary || ''),
        npcName: args.npcName ? String(args.npcName) : undefined,
        npcRole: args.npcRole ? String(args.npcRole) : undefined,
        npcAttitude: args.npcAttitude as any,
      })
    } else if (callName === 'change_scene') {
      if (effects.some((e) => e.type === 'new_scene')) continue
      const transition = resolveSceneTransition(req, args, effects, rolls, rawNarration)
      if (transition.blockedCombatNarration) {
        extraNarration += transition.blockedCombatNarration
      }
    }
  }

  // Fallback: If player chose/requested a travel action and no new_scene effect was emitted,
  // synthesize a valid scene transition (or retained scene lookup) instead of failing silently.
  if (
    !options?.disableTravelFallback &&
    !effects.some((e) => e.type === 'new_scene') &&
    !effects.some((e) => e.type === 'damage') &&
    isExplicitTravelAction(req, rawNarration)
  ) {
    const fallbackArgs = synthesizeFallbackTravelArgs(req, rawNarration)
    if (fallbackArgs) {
      const transition = resolveSceneTransition(req, fallbackArgs, effects, rolls, rawNarration)
      if (transition.blockedCombatNarration) {
        extraNarration += transition.blockedCombatNarration
      }
    }
  }

  // Fallback: If AI narrated recruitment agreement without an explicit function call, auto-synthesize recruit_npc
  if (rawNarration && !effects.some((e) => e.type === 'recruit_npc')) {
    const recruitFx = detectRecruitmentFromNarration(rawNarration, req)
    if (recruitFx) {
      effects.push(recruitFx)
    }
  }

  // Fallback: If AI narrated or indicated an XP reward in prose/markdown (e.g. "*(+50 XP)*", "(+50 XP)", "You gain 50 XP")
  // without calling the award_xp tool, auto-synthesize the award_xp effect so party XP updates reliably.
  if (rawNarration && !effects.some((e) => e.type === 'award_xp')) {
    const xpFromNarration = detectXpFromNarration(rawNarration)
    if (xpFromNarration > 0) {
      effects.push({ type: 'award_xp', amount: xpFromNarration })
    }
  }

  // Fallback: If player explicitly asks to kick/dismiss a companion (excluding main leader)
  // Require unambiguous dismissal verbs ("dismiss X", "part ways with X", "kick X out") or explicit
  // party/camp context ("remove/fire/release X from the party") so combat actions like "Fire a ranged shot" never match.
  if (req.message && req.state && !effects.some((e) => e.type === 'dismiss_companion')) {
    const kickMatch =
      req.message.match(
        /\b(?:dismiss|part\s+ways\s+with)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)(?:\s+(?:from|out\s+of)\s+(?:the\s+|our\s+|my\s+)?(?:party|company|fellowship|camp|roster|group)\b)?/i
      ) ||
      req.message.match(
        /\b(?:kick|remove|fire|release)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)\s+(?:(?:from|out\s+of)\s+(?:the\s+|our\s+|my\s+)?(?:party|company|fellowship|camp|roster|group)|out\s+of\s+(?:the\s+|our\s+|my\s+)?(?:party|company|fellowship|camp|roster|group)|out)\b/i
      )
    if (kickMatch) {
      const KICK_STOP_WORDS = new Set(['a', 'an', 'the', 'at', 'on', 'in', 'to', 'it', 'him', 'her', 'them', 'this', 'that', 'all', 'my', 'our', 'your', 'his', 'their', 'from', 'out', 'shot', 'arrow'])
      const rawTarget = kickMatch[1]
        .toLowerCase()
        .replace(/\b(?:from|out|the|my|our)\b.*$/, '')
        .trim()
      const targetTokens = rawTarget.split(/\s+/).filter((t) => t.length >= 2 && !KICK_STOP_WORDS.has(t))
      if (targetTokens.length > 0) {
        const cleanTarget = targetTokens.join(' ')
        const foundCompanion = Object.values(req.state.entities).find((e) => {
          const isComp = req.state?.partyIds?.includes(e.id) || req.state?.campPartyIds?.includes(e.id)
          if (!isComp) return false
          if (e.isPlayer || e.id === req.state?.leaderId) return false
          const compClean = e.name.toLowerCase().trim()
          const compTokens = compClean.split(/\s+/)
          return compClean === cleanTarget || targetTokens.every((tok) => compTokens.includes(tok))
        })
        if (foundCompanion) {
          effects.push({
            type: 'dismiss_companion',
            targetId: foundCompanion.id,
          })
        }
      }
    }
  }

  // Reveal hidden secret interactables when narration explicitly names them or celebrates discovering a secret
  if (rawNarration && req.state.scene?.interactables) {
    const lowerNarration = rawNarration.toLowerCase()
    const hasSuccessfulSearch =
      rolls.some((r) => r.success) ||
      (/\[\s*(?:Awareness|Perception|Investigation|Arcana)\b/i.test(req.message || '') && /\b(?:success|succeeded|beats?|passed|roll\s*[:=-]?\s*(?:1[2-9]|2\d))\b/i.test(req.message || ''))
    const describesDiscovery = /\b(secret|hidden|concealed|uncover|discover|reveal|trapdoor|false\s+panel|secret\s+cache)\b/i.test(rawNarration)

    for (const hiddenIt of req.state.scene.interactables) {
      if (!hiddenIt.hidden) continue
      const alreadyHandled = effects.some(
        (e) =>
          e.type === 'interactable_state' &&
          (e.interactableId === hiddenIt.id || e.interactableId.toLowerCase() === hiddenIt.name.toLowerCase())
      )
      if (alreadyHandled) continue
      const namedInNarration = hiddenIt.name.length > 3 && lowerNarration.includes(hiddenIt.name.toLowerCase())
      if (namedInNarration || (hasSuccessfulSearch && describesDiscovery)) {
        effects.push({
          type: 'interactable_state',
          interactableId: hiddenIt.id,
          hidden: false,
        })
        if (!namedInNarration) break
      }
    }
  }

  if (combatRequested && !effects.some((e) => e.type === 'start_combat')) {
    effects.push({ type: 'start_combat' })
  }

  if (combatRequested) {
    if (options?.deferEmptyCombatReconcile) {
      const ordered = orderEffectsForExecution(effects)
      effects.splice(0, effects.length, ...ordered)
    } else {
      reconcileCombatEffects(effects, req, rawNarration, combatReason)
    }
  }

  return { effects, rolls, extraNarration, combatReason }
}

/**
 * Detects whether the DM's narrative text states an XP reward (e.g. `*(+50 XP)*`, `(+50 XP)`,
 * `[+50 XP]`, `[Award XP: 50]`, `**+50 XP**`, `"You gain 50 XP"`, `"The party gains 50 XP"`, `"awarded 50 XP"`).
 * Returns the awarded XP amount (> 0) or 0 if none is found.
 */
export function detectXpFromNarration(narration: string): number {
  if (!narration || typeof narration !== 'string') return 0

  // Exclude trailing option choice bullets so option labels never trigger false matches
  const proseLines = narration
    .split('\n')
    .filter((line) => {
      const t = line.trim()
      if (/^(?:[-*•]|\d+[.)])\s*(?:\*\*)?\[/.test(t)) return false
      return true
    })
  const prose = proseLines.join('\n')

  const patterns: RegExp[] = [
    // 1. Parenthetical or bracketed XP callouts: *(+50 XP)*, (+50 XP), (+35 Exploration XP), (+50 XP, +35 GP), [+50 XP], [50 XP Awarded]
    /[([](?:Award\s+XP|XP\s+Award|Awarded\s+XP|Gain\s+XP|Gained\s+XP|XP\s+Awarded|XP\s+Gained|Reward|XP)?[\s:=-]*\+?(\d{1,5})\s*(?:[A-Za-z]+\s+)?(?:XP|EXP)(?:\b|[^)\]]*)[)\]]/i,
    // 2. Bracketed or parenthetical prefix with amount after colon: (XP: +50), [Award XP: 150], (Awarded: 50 XP)
    /[([](?:Award\s+XP|XP\s+Award|Awarded\s+XP|Gain\s+XP|Gained\s+XP|XP\s+Awarded|XP\s+Gained|XP)\s*[:=-]\s*\+?(\d{1,5})\b[^)\]]*[)\]]/i,
    // 3. Explicit signed +50 XP / *+50 XP* / **+50 XP** anywhere in prose
    /(?:^|[\s*_~✦•([\-])\+(\d{1,5})\s*(?:[A-Za-z]+\s+)?(?:XP|EXP|experience\s+points?)\b/i,
    // 4. Natural prose: "You gain 50 XP", "The party gains 50 XP", "earned 50 XP", "awarded 50 XP", "receives 50 XP"
    /\b(?:gain|gains|gained|earning|earned|earns|awarded|awards|awarding|receive|receives|received|grant|grants|granted)\s+(?:you\s+|the\s+party\s+|your\s+party\s+|each\s+hero\s+)?\+?(\d{1,5})\s*(?:[A-Za-z]+\s+)?(?:XP|EXP|experience\s+points?)\b/i,
    // 5. Natural prose passive: "50 XP awarded", "50 XP gained", "50 experience points earned"
    /\b\+?(\d{1,5})\s*(?:[A-Za-z]+\s+)?(?:XP|EXP|experience\s+points?)\s+(?:awarded|gained|earned|granted|received)\b/i,
    // 6. Key-value style in prose: "Award XP: 50", "XP Awarded: 50", "XP: +50"
    /\b(?:Award\s+XP|XP\s+Award|Awarded\s+XP|Gain\s+XP|XP\s+Awarded|XP\s+Gained|XP\s+Reward)\s*[:=-]\s*\+?(\d{1,5})\b/i,
  ]

  for (const regex of patterns) {
    const m = prose.match(regex)
    if (m && m[1]) {
      const amt = parseInt(m[1], 10)
      if (!isNaN(amt) && amt > 0 && amt <= 10000) {
        return amt
      }
    }
  }

  return 0
}

/**
 * Detects whether the DM's narrative text indicates that an NPC has agreed to join or guide the party.
 * If the AI model roleplays agreement without calling the recruit_npc tool directly,
 * this synthesizes the recruit_npc effect so the game state and 3D token update seamlessly.
 */
export function detectRecruitmentFromNarration(
  narration: string,
  req: DMRequest
): { type: 'recruit_npc'; npcName: string; npcId?: string } | null {
  if (!narration || !req.state) return null

  // Initial interaction (approaching to talk) is conversation start, NEVER premature recruitment
  const userMsg = (req.message || '')
    .replace(/Please narrate[\s\S]*$/i, '')
    .trim()

  if (req.kind === 'interact' || /^I approach and speak with/i.test(userMsg)) {
    return null
  }

  // If the player just failed a recruitment check roll, do not auto-recruit from narration
  const isFailedRoll = /\bDC\s*\d+\s*->\s*FAIL(?:ED|URE)?\b/i.test(req.message || '')
  if (isFailedRoll) return null

  const livingNpcs = Object.values(req.state.entities).filter(
    (e) => e.faction !== 'party' && (e.isNpc || e.faction === 'npc') && e.hp > 0 && e.disposition !== 'hostile'
  )

  const playerExplicitlyChoseRecruit = isRecruitmentPlayerIntent(userMsg)

  // If the narration is presenting a choice menu specifically offering recruitment and player hasn't chosen recruit yet, do not recruit
  const narrationOffersRecruitmentChoice =
    /(?:\[(?:Recruit|Invite|Offer Fellowship)[^\]]*\]|\bRecruit Party Member\b|\b\d+[.)]\s*\[[^\]]*Recruit)/i.test(
      narration
    )

  if (narrationOffersRecruitmentChoice && !playerExplicitlyChoseRecruit) {
    return null
  }

  // Strip trailing choice prompts so option buttons don't confuse prose agreement/refusal/name checks
  const narrationProse = narration
    .split('\n')
    .filter((line) => {
      const t = line.trim()
      if (/^(?:[-*•]|\d+[.)])\s*(?:\*\*)?\[/.test(t)) return false
      if (/^▶\s*/.test(t)) return false
      return true
    })
    .join('\n')

  // Check for targeted refusal or conditional deferral of recruitment (not unrelated negatives like "I can't stay here alone—I'll join you!")
  const explicitRefusalRegex =
    /\b(?:refuse[sd]?|decline[sd]?|turn(?:s|ed)?\s+down\s+(?:the|your)\s+offer|(?:cannot|can't|will\s+not|won't|unable\s+to|not\s+(?:ready|willing|able|convinced)\s+(?:yet\s+)?to?)\s*(?:join|accompany|come\s+with|travel\s+with|leave\s+(?:yet|now)|abandon\s+(?:my|the|this)\s+(?:post|forge|shop|stall|tavern|town|village|duty)|leave\s+(?:my|the|this)\s+(?:post|forge|shop|stall|tavern|town|village|duty|family|home|people))|must\s+(?:stay|remain)\s+(?:here|behind|at\s+(?:my|the)\s+(?:post|forge|shop|stall|tavern|town|village))|not\s+(?:ready|willing|convinced)\s+to\s+(?:join|leave|trust))\b/i
  if (explicitRefusalRegex.test(narrationProse)) return null

  const isAlreadyRecruitedName = (name: string): boolean =>
    !hasDistinctNonPartyNpc(name, req.state!) && isNameAlreadyInCompany(name, req.state!)

  // 1. Bracketed or bolded pattern: e.g. "✦[The **Frostbitten Hermit** agrees to join your company as a guide!]" or "**Captain Vane** joins..."
  const mBracket =
    narration.match(/(?:The\s+)?\*\*([^*]+)\*\*\s+(?:agrees? to (?:join|accompany|come with|travel with)|joins?|has joined|officially joining|now sworn to)/i) ||
    narration.match(/\[(?:The\s+)?\*\*([^*]+)\*\*\s+(?:agrees? to (?:join|accompany|come with|travel with)|joins?|has joined|officially joining|now sworn to)/i)
  if (mBracket) {
    const rawName = mBracket[1].trim()
    if (!isAlreadyRecruitedName(rawName)) {
      const cleanRaw = rawName.toLowerCase().replace(/^the\s+/, '')
      const found = livingNpcs.find((n) => {
        const cleanN = n.name.toLowerCase().replace(/^the\s+/, '')
        return cleanN.includes(cleanRaw) || cleanRaw.includes(cleanN)
      })
      if (found) {
        return { type: 'recruit_npc', npcName: found.name, npcId: found.id }
      }
      return { type: 'recruit_npc', npcName: rawName }
    }
  }

  // 2. Named NPC Companion Narrative Agreement (e.g. "Lyra agrees to join...", "Captain Vane... officially joining", "Captain Vane now sworn to your banner")
  const STOP_WORDS = new Set(['to', 'the', 'and', 'or', 'if', 'we', 'you', 'they', 'he', 'she', 'it', 'will', 'shall', 'who', 'with', 'a', 'an', 'as', 'that', 'for', 'are', 'but', 'not', 'her', 'his', 'him', 'our', 'out', 'one', 'two', 'way', 'man', 'old', 'new', 'now', 'has', 'had', 'was'])
  const cleanUnstarred = narrationProse.replace(/[*_`#]/g, '')
  const namedJoinMatch =
    cleanUnstarred.match(
      /\b((?:(?:Captain|Quartermaster|Prospector|Brother|Sister|Father|Mother|Lord|Lady|Master|Mistress|Sir|Dame|Detective|Inspector|Scout|Ranger)\s+)?[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\s+(?:agrees?\s+to\s+(?:join|accompany|come\s+with|travel\s+with)|(?:has\s+)?joined\s+(?:your|the)|joins?\s+(?:your|the)\s+(?:company|party|fellowship|expedition|ranks)|officially\s+joining\s+your\s+company'?s?\s+ranks|steps?\s+forward\s+to\s+join\s+your\s+(?:company|party|fellowship)|gladly\s+accepts?\s+(?:your|the)\s+offer|pledges?\s+(?:her|his|their)\s+(?:blade|bow|staff|sword|axe|service)\s+to\s+(?:you|the\s+party))/i
    ) ||
    cleanUnstarred.match(
      /(?:(?:with|and)\s+)?\b((?:(?:Captain|Quartermaster|Prospector|Brother|Sister|Father|Mother|Lord|Lady|Master|Mistress|Sir|Dame)\s+)?[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\s+(?:is\s+)?now\s+sworn\s+to\s+your\s+banner/i
    ) ||
    cleanUnstarred.match(
      /\b((?:(?:Captain|Quartermaster|Prospector|Brother|Sister|Father|Mother|Lord|Lady|Master|Mistress|Sir|Dame)\s+)?[A-Z][a-z]{2,})\b[^\n.!?]{0,80}\bofficially\s+joining\s+your\s+company'?s?\s+ranks/i
    )

  if (namedJoinMatch) {
    const rawName = namedJoinMatch[1].trim()
    if (!STOP_WORDS.has(rawName.toLowerCase()) && !isAlreadyRecruitedName(rawName)) {
      const found = livingNpcs.find((n) => n.name.toLowerCase().includes(rawName.toLowerCase()) || rawName.toLowerCase().includes(n.name.toLowerCase()))
      if (found) {
        return { type: 'recruit_npc', npcName: found.name, npcId: found.id }
      }
      return { type: 'recruit_npc', npcName: rawName }
    }
  }

  // 3. General agreement / acceptance regex
  const agreementRegex =
    /(?:agrees? to (?:join|accompany|come with|travel with|venture with|journey with|fight alongside)|(?:has\s+)?joined (?:your|the) (?:company|party|fellowship|active party|ranks|expedition)|joins? (?:your|the) (?:company|party|fellowship|active party|expedition)|(?:i'll|i will|let me)\s+(?:join|accompany|come with|travel with|go with|ride with)\s+(?:you|your\s+(?:party|company|fellowship))|i'm\s+with\s+you|officially joining your company'?s? ranks|sworn to your banner|welcome (?:to|into|in) (?:the|your) (?:company|party|fellowship|ranks)|pledges? (?:their|his|her) (?:blade|staff|bow|sword|axe|service|loyalty) to (?:you|your company|the party)|(?:my\s+(?:blade|bow|staff|sword|axe|service|shield)|you have my\s+(?:blade|bow|staff|sword|axe|word|loyalty|allegiance))\s+(?:is\s+yours|are\s+yours)|(?:gladly|warmly|readily)?\s*accepts?\s+(?:your|the)\s+(?:offer|invitation|proposal)|stands? complete at (?:three|four|\d+) souls?|["']?count me in["']?|(?:shoulders?|picks?\s+up|gathers?)\s+(?:his|her|their)\s+(?:pack|gear|belongings)[^.!?\n]{0,60}(?:follow|join|step|fall in|ready)|falls?\s+in\s+(?:beside|behind|with)\s+(?:you|the\s+party))/i

  const deferralRegex =
    /\b(?:prove\s+yourself|earn\s+my\s+trust|first\s+(?:clear|defeat|help|bring|find|finish|prove)|need\s+(?:more\s+)?time\s+to\s+think|maybe\s+later|only\s+if\s+you)\b/i

  const firstPersonAcceptWhenChosen =
    playerExplicitlyChoseRecruit &&
    !deferralRegex.test(narrationProse) &&
    /(?:\bi\s+accept\b|\bvery\s+well\b|\blead\s+the\s+way\b|\bit'?s\s+settled\b|\byou\s+have\s+a\s+deal\b|\bwe\s+have\s+(?:a\s+deal|an\s+accord)\b|\bi'?m\s+in\b|\bi'?m\s+ready\b|\bwe\s+travel\s+together\b|\bshall\s+we\s+go\b|\blet'?s\s+(?:move\s+out|head\s+out|set\s+out|be\s+off|go\s+together)\b|\bi'?ll\s+(?:march|ride|fight|stand|go|come|head\s+out)\s+with\s+(?:you|the\s+party)\b|\bi'?d\s+be\s+(?:honored|glad|happy|proud)\s+to\s+(?:join|accompany|travel|fight)\b|(?:at|by)\s+your\s+side\b)/i.test(
      narrationProse
    )

  if (!agreementRegex.test(narrationProse) && !firstPersonAcceptWhenChosen) return null

  // 4. Check if any living NPC's name appears in the narration prose (supporting >= 3 char tokens like "Eli", "Ada", "Kai")
  const lowerProse = narrationProse.toLowerCase()
  for (const npc of livingNpcs) {
    if (isAlreadyRecruitedName(npc.name)) continue
    const cleanName = npc.name.toLowerCase().replace(/^the\s+/, '').trim()
    const nameParts = cleanName.split(/\s+/)
    const hasNameMatch =
      cleanName.length > 2 &&
      (lowerProse.includes(cleanName) ||
        nameParts.some((part) => part.length >= 3 && !STOP_WORDS.has(part) && new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lowerProse)))
    if (hasNameMatch) {
      return { type: 'recruit_npc', npcName: npc.name, npcId: npc.id }
    }
  }

  // 5. Check if the player explicitly named one of the living NPCs in their recruit choice (e.g. DM replied using "she/he")
  if (playerExplicitlyChoseRecruit) {
    const lowerUserMsg = userMsg.toLowerCase()
    for (const npc of livingNpcs) {
      if (isAlreadyRecruitedName(npc.name)) continue
      const cleanName = npc.name.toLowerCase().replace(/^the\s+/, '').trim()
      const nameParts = cleanName.split(/\s+/)
      const namedInChoice =
        cleanName.length > 2 &&
        (lowerUserMsg.includes(cleanName) ||
          nameParts.some((part) => part.length >= 3 && !STOP_WORDS.has(part) && new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lowerUserMsg)))
      if (namedInChoice) {
        return { type: 'recruit_npc', npcName: npc.name, npcId: npc.id }
      }
    }
  }

  // 6. Check if a titled NPC was introduced in the narrative (e.g. Captain Vane, Quartermaster Tilly)
  const titleNameMatch = cleanUnstarred.match(
    /\b((?:Captain|Quartermaster|Prospector|Brother|Sister|Father|Mother|Lord|Lady|Master)\s+[A-Z][a-z]{2,})\b/
  )
  if (titleNameMatch) {
    const candidateName = titleNameMatch[1].trim()
    if (!isAlreadyRecruitedName(candidateName)) {
      return { type: 'recruit_npc', npcName: candidateName }
    }
  }

  // 7. If player explicitly chose to recruit and there is 1 living NPC in scene:
  if (livingNpcs.length === 1 && playerExplicitlyChoseRecruit && !isAlreadyRecruitedName(livingNpcs[0].name)) {
    return { type: 'recruit_npc', npcName: livingNpcs[0].name, npcId: livingNpcs[0].id }
  }

  return null
}

export const KNOWN_DM_TOOL_NAMES = new Set([
  'deal_damage',
  'heal_target',
  'apply_condition',
  'set_disposition',
  'trigger_combat',
  'end_combat',
  'award_xp',
  'give_gold',
  'spend_gold',
  'give_item',
  'roll_check',
  'interactable_state',
  'change_scene',
  'spawn_creature',
  'spawn_enemy',
  'spawn_npc',
  'recruit_npc',
  'dismiss_companion',
  'manage_quest',
  'spawn_surface',
  'spawn_interactable',
  'spawn_prop',
  'move_entity',
  'modify_terrain_feature',
  'manage_prop',
  'update_puzzle',
  'unlock_exit',
  'update_faction_reputation',
  'update_companion_approval',
  'record_story_beat',
])

function formatChoiceItemToBullet(item: any): string | null {
  if (!item) return null
  if (typeof item === 'string') {
    const trimmed = item.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, '').trim()
    if (!trimmed) return null
    const bracketMatch = trimmed.match(/^(?:\*\*)?\[([^\]]+)\](?:\*\*)?\s*(.*)$/)
    if (bracketMatch) {
      const tag = bracketMatch[1].trim()
      const act = bracketMatch[2].trim().replace(/^["']+|["']+$/g, '')
      return `* **[${tag}]** ${act || tag}`
    }
    const clean = trimmed.replace(/^["']+|["']+$/g, '')
    return `* **[Action]** ${clean}`
  }
  if (typeof item === 'object') {
    const rawTag = item.tag || item.check || item.skill || item.category || item.type || item.label || 'Action'
    const rawAction = item.action || item.text || item.description || item.prompt || item.choice || item.title || ''
    if (!rawAction && typeof item.label === 'string') {
      return `* **[Action]** ${item.label}`
    }
    if (rawAction) {
      const cleanTag = String(rawTag).replace(/^\[|\]$/g, '').trim() || 'Action'
      const cleanAct = String(rawAction).trim().replace(/^["']+|["']+$/g, '')
      return `* **[${cleanTag}]** ${cleanAct}`
    }
  }
  return null
}

/** Strips codified engine/entity/interactable IDs from player-facing prose and choice labels without disturbing normal text or dice notation. */
export function stripInternalIds(text: string): string {
  if (!text || typeof text !== 'string') return ''
  let out = text
  const idPrefix =
    '(?:scene|npc|enemy|hero|party|obj|int|interactable|exit|puz|puzzle|quest|camp|prop|node|clue|entity|starter|boss)'

  // 1. Parenthesized or bracketed explicit ID metadata: (id: scene_abc_i2), [interactableId: npc_1]
  out = out.replace(
    /\s*[\[(]\s*(?:id|entityId|targetId|interactableId|exitId|puzzleId|sceneId|nodeId)\s*[:=]\s*["'`]?[a-z0-9_-]+["'`]?\s*[\])]/gi,
    ''
  )

  // 2. Parenthesized or bracketed codified engine IDs: (`scene_mwx4hewe_3d6_i2`), [scene_abc_x0], (npc_recruited_rowan_1)
  out = out.replace(
    new RegExp(`\\s*[\\[(]\\s*["'\`]?${idPrefix}_[a-z0-9_-]+["'\`]?\\s*[\\])]`, 'gi'),
    ''
  )

  // 3. Parenthesized or bracketed backticked snake_case code tokens: (`fire_forged_chest_2`)
  out = out.replace(/\s*[\[(]\s*`[a-z][a-z0-9]*(?:_[a-z0-9]+)+`\s*[\])]/gi, '')

  // 4. Backticked or bare codified engine IDs anywhere in prose/choices
  out = out.replace(new RegExp(`\`${idPrefix}_[a-z0-9_-]+\``, 'gi'), '')
  out = out.replace(new RegExp(`\\b${idPrefix}_[a-z0-9_-]+\\b`, 'gi'), '')

  // Clean up empty brackets/parens or horizontal whitespace artifacts left behind
  out = out.replace(/\(\s*\)|\[\s*\]/g, '')
  out = out.replace(/[ \t]{2,}/g, ' ')
  out = out.replace(/[ \t]+([.,!?;:])/g, '$1')
  out = out.replace(/[ \t]+$/gm, '')
  return out.trim()
}

/**
 * Inspects a Gemini/OpenAI text response for any accidentally emitted raw JSON blocks,
 * tool-call JSON payloads, or JSON-wrapped narrative objects.
 * Extracts tool calls so they can still be executed, extracts narrative/choices into clean Markdown,
 * and strips raw JSON so the player NEVER sees raw JSON in the DM panel.
 */
export function extractJsonAndSanitizeNarration(rawText: string): {
  cleanText: string
  extractedCalls: Array<{ name: string; args: Record<string, any> }>
} {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: '', extractedCalls: [] }
  }

  const extractedCalls: Array<{ name: string; args: Record<string, any> }> = []
  const extractedProse: string[] = []
  const extractedChoices: string[] = []

  const inspectParsedJson = (parsed: any): boolean => {
    if (!parsed || typeof parsed !== 'object') return false
    if (Array.isArray(parsed)) {
      let handledAny = false
      for (const item of parsed) {
        if (typeof item === 'string') {
          const b = formatChoiceItemToBullet(item)
          if (b) {
            extractedChoices.push(b)
            handledAny = true
          }
        } else if (inspectParsedJson(item)) {
          handledAny = true
        }
      }
      return handledAny
    }

    let handled = false

    // 1. Check for nested tool call arrays
    const callArrays = [parsed.tool_calls, parsed.functionCalls, parsed.function_calls, parsed.tools, parsed.calls]
    for (const arr of callArrays) {
      if (Array.isArray(arr)) {
        for (const c of arr) inspectParsedJson(c)
        handled = true
      }
    }

    // 2. Check for nested functionCall object (Gemini REST format)
    if (parsed.functionCall && typeof parsed.functionCall === 'object' && parsed.functionCall.name) {
      extractedCalls.push({
        name: String(parsed.functionCall.name),
        args: (parsed.functionCall.args || parsed.functionCall.arguments || {}) as Record<string, any>,
      })
      handled = true
    }

    // 3. Check for direct tool call object ({ name/tool/function: "award_xp", args/arguments: {...} })
    const candName = parsed.name || parsed.function || parsed.tool || parsed.functionName || parsed.tool_name || parsed.action
    if (typeof candName === 'string' && KNOWN_DM_TOOL_NAMES.has(candName.trim())) {
      let argsObj = parsed.args || parsed.arguments || parsed.parameters || parsed.input || parsed.params
      if (typeof argsObj === 'string') {
        try {
          argsObj = JSON.parse(argsObj)
        } catch {
          argsObj = {}
        }
      }
      if (!argsObj || typeof argsObj !== 'object') {
        const copy = { ...parsed }
        delete copy.name
        delete copy.function
        delete copy.tool
        delete copy.functionName
        delete copy.tool_name
        delete copy.action
        argsObj = copy
      }
      extractedCalls.push({ name: candName.trim(), args: argsObj })
      handled = true
    } else if (!candName || !KNOWN_DM_TOOL_NAMES.has(String(candName))) {
      // 4. Check for bare tool-argument JSON objects emitted without a wrapper name
      if (typeof parsed.attribute === 'string' && parsed.dc !== undefined && parsed.label) {
        extractedCalls.push({ name: 'roll_check', args: parsed })
        handled = true
      } else if (typeof parsed.interactableId === 'string' && typeof parsed.state === 'string') {
        extractedCalls.push({ name: 'interactable_state', args: parsed })
        handled = true
      } else if (typeof parsed.theme === 'string' && typeof parsed.name === 'string' && (parsed.layout || parsed.description)) {
        extractedCalls.push({ name: 'change_scene', args: parsed })
        handled = true
      } else if (typeof parsed.targetId === 'string' && parsed.amount !== undefined && Object.keys(parsed).length <= 4) {
        extractedCalls.push({ name: parsed.damageType ? 'deal_damage' : 'heal_target', args: parsed })
        handled = true
      } else if (typeof parsed.amount === 'number' && Object.keys(parsed).every((k) => ['amount', 'reason', 'xp'].includes(k))) {
        extractedCalls.push({ name: 'award_xp', args: parsed })
        handled = true
      } else if (typeof parsed.amount === 'number' && Object.keys(parsed).some((k) => ['gold', 'gp', 'coins'].includes(k))) {
        const isSpend = Boolean(parsed.spend || parsed.deduct || parsed.cost || parsed.type === 'spend_gold')
        extractedCalls.push({ name: isSpend ? 'spend_gold' : 'give_gold', args: parsed })
        handled = true
      } else if (typeof parsed.surface === 'string' && (parsed.x !== undefined || parsed.radius !== undefined)) {
        extractedCalls.push({ name: 'spawn_surface', args: parsed })
        handled = true
      } else if (typeof parsed.npcName === 'string') {
        extractedCalls.push({ name: 'recruit_npc', args: parsed })
        handled = true
      } else if (typeof parsed.name === 'string' && typeof parsed.role === 'string' && typeof parsed.description === 'string') {
        extractedCalls.push({ name: 'spawn_npc', args: parsed })
        handled = true
      }
    }

    // 5. Check for narrative prose fields inside JSON response wrapper
    const proseFields = ['narration', 'narrative', 'response', 'text', 'message', 'story', 'content', 'scene_description', 'outcome']
    for (const f of proseFields) {
      if (typeof parsed[f] === 'string' && parsed[f].trim().length > 0 && !KNOWN_DM_TOOL_NAMES.has(parsed[f].trim())) {
        extractedProse.push(parsed[f].trim())
        handled = true
      }
    }

    // 6. Check for choices / options arrays inside JSON response wrapper
    const choiceArrays = [parsed.choices, parsed.options, parsed.actions, parsed.prompts, parsed.suggestions, parsed.what_do_you_do]
    for (const cArr of choiceArrays) {
      if (Array.isArray(cArr)) {
        for (const item of cArr) {
          const b = formatChoiceItemToBullet(item)
          if (b) extractedChoices.push(b)
        }
        handled = true
      }
    }

    // Even if it was some unknown JSON object, return true so raw JSON is stripped from prose
    return handled || Object.keys(parsed).length > 0
  }

  let working = rawText

  // Step 1: Strip XML-style <tool_call>...</tool_call> or <function_call>...</function_call> blocks
  working = working.replace(/<(?:tool_call|function_call|tool_code)>([\s\S]*?)<\/(?:tool_call|function_call|tool_code)>/gi, (_, inner) => {
    try {
      const parsed = JSON.parse(inner.trim())
      inspectParsedJson(parsed)
    } catch {
      // ignore malformed
    }
    return ''
  })

  // Step 2: Strip fenced ```json ... ``` or ``` ... ``` blocks
  working = working.replace(/```(?:json|javascript|ts|tool_call|tool_code)?\s*([\s\S]*?)```/gi, (full, inner) => {
    const trimmedInner = inner.trim()
    if (trimmedInner.startsWith('{') || trimmedInner.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmedInner)
        inspectParsedJson(parsed)
        return ''
      } catch {
        return ''
      }
    }
    // Also strip fenced tool call expressions like award_xp({"amount": 75})
    const fnCallMatch = trimmedInner.match(/^([a-z_]+)\s*\(\s*(\{[\s\S]*\})\s*\)$/i)
    if (fnCallMatch && KNOWN_DM_TOOL_NAMES.has(fnCallMatch[1])) {
      try {
        const args = JSON.parse(fnCallMatch[2])
        extractedCalls.push({ name: fnCallMatch[1], args })
      } catch {
        // ignore
      }
      return ''
    }
    return full
  })

  // Step 3: Strip inline function call expressions like award_xp({"amount": 75}) or call:roll_check{...}
  working = working.replace(/\b(?:call:)?([a-z_]+)\s*\(\s*(\{[^{}]*\})\s*\)/gi, (full, fnName, jsonArg) => {
    if (KNOWN_DM_TOOL_NAMES.has(fnName)) {
      try {
        const args = JSON.parse(jsonArg)
        extractedCalls.push({ name: fnName, args })
      } catch {
        // ignore
      }
      return ''
    }
    return full
  })

  // Step 3.5: Strip and extract pseudo-tool bracket commands emitted in prose
  // e.g. [Award XP: 150] or [Manage Quest: "Explore The Docks of Oakhaven" - Objective Updated: "..."]
  working = working.replace(
    /\[(?:Award\s+XP|XP\s+Award|Awarded\s+XP|Gain\s+XP|XP):\s*\+?(\d+)(?:\s*XP)?(?:\s*\(?[^\])]*\)?)?\]/gi,
    (_, amountStr) => {
      const amt = parseInt(amountStr, 10)
      if (!isNaN(amt) && amt > 0) {
        extractedCalls.push({ name: 'award_xp', args: { amount: amt } })
      }
      return ''
    }
  )

  working = working.replace(
    /\[(?:\+?(\d+)\s*(?:[A-Za-z]+\s+)?XP(?:\s+(?:awarded|gained))?|Party\s+gains\s+(\d+)\s*XP)\]/gi,
    (_, a1, a2) => {
      const amt = parseInt(a1 || a2, 10)
      if (!isNaN(amt) && amt > 0) {
        extractedCalls.push({ name: 'award_xp', args: { amount: amt } })
      }
      return ''
    }
  )

  // Also detect parenthetical or inline XP callouts like *(+50 XP)*, (+50 XP), **+50 XP**, or "You gain 50 XP"
  // while keeping natural markdown callouts intact in the narrative text
  if (!extractedCalls.some((c) => c.name === 'award_xp')) {
    const proseXp = detectXpFromNarration(working)
    if (proseXp > 0) {
      extractedCalls.push({ name: 'award_xp', args: { amount: proseXp } })
    }
  }

  // Strip and extract pseudo-tool bracket commands for Currency / Gold
  // e.g. [Award Gold: 50], [Gain Gold: 50], [+50 Gold], [Found: 50 gp]
  working = working.replace(
    /\[(?:Award\s+Gold|Gain\s+Gold|Awarded\s+Gold|Found\s+Gold|Loot\s+Gold|Gold\s+Found|Gold\s+Awarded|Gold):\s*\+?(\d+)(?:\s*(?:gold|gp|coins?))?(?:\s*\(?[^\])]*\)?)?\]/gi,
    (_, amountStr) => {
      const amt = parseInt(amountStr, 10)
      if (!isNaN(amt) && amt > 0) {
        extractedCalls.push({ name: 'give_gold', args: { amount: amt } })
      }
      return ''
    }
  )

  working = working.replace(
    /\[(?:\+?(\d+)\s*(?:gold|gp|gold\s+coins?)(?:\s+(?:awarded|gained|looted|found))?|Party\s+gains\s+(\d+)\s*(?:gold|gp))\]/gi,
    (_, a1, a2) => {
      const amt = parseInt(a1 || a2, 10)
      if (!isNaN(amt) && amt > 0) {
        extractedCalls.push({ name: 'give_gold', args: { amount: amt } })
      }
      return ''
    }
  )

  // e.g. [Spend Gold: 20], [Cost: 20 Gold], [Pay: 20 gp], [-20 gp]
  working = working.replace(
    /\[(?:Spend\s+Gold|Spent\s+Gold|Cost|Pay|Paid):\s*-?(\d+)(?:\s*(?:gold|gp|coins?))?(?:\s*\(?[^\])]*\)?)?\]/gi,
    (_, amountStr) => {
      const amt = parseInt(amountStr, 10)
      if (!isNaN(amt) && amt > 0) {
        extractedCalls.push({ name: 'spend_gold', args: { amount: amt } })
      }
      return ''
    }
  )

  working = working.replace(
    /\[(?:Manage\s+Quest|Quest\s+Updated|New\s+Quest|Quest\s+Complete|Quest\s+Completed|Quest\s+Failed|Quest):\s*([^\]]+)\]/gi,
    (full, inner) => {
      let status: 'active' | 'done' | 'failed' = 'active'
      if (/complete|done|resolved|finished/i.test(full) || /status\s*[:=]\s*(?:complete|done|resolved)/i.test(inner)) {
        status = 'done'
      } else if (/failed|failure|lost/i.test(full) || /status\s*[:=]\s*(?:failed|failure)/i.test(inner)) {
        status = 'failed'
      }

      const quotedStrings: string[] = []
      const quoteRegex = /["'“”]([^"'“”]+)["'“”]/g
      let qMatch: RegExpExecArray | null
      while ((qMatch = quoteRegex.exec(inner)) !== null) {
        quotedStrings.push(qMatch[1].trim())
      }

      let title = ''
      let note = ''
      let result: string | undefined

      if (quotedStrings.length >= 2) {
        title = quotedStrings[0]
        note = quotedStrings[quotedStrings.length - 1]
      } else if (quotedStrings.length === 1) {
        title = quotedStrings[0]
        const afterQuote = inner.slice(inner.indexOf(quotedStrings[0]) + quotedStrings[0].length + 1)
        const noteMatch = afterQuote.match(/(?:Objective(?:\s+Updated)?|Note|Task|Directive|Result|Reason)\s*[:=-]\s*(.*)$/i)
        if (noteMatch) {
          note = noteMatch[1].replace(/^["'“”]+|["'“”]+$/g, '').trim()
        }
      } else {
        const parts = inner.split(/\s*-\s*|\s*;\s*/)
        title = parts[0].replace(/^(?:title\s*[:=]\s*)/i, '').replace(/^["'“”]+|["'“”]+$/g, '').trim()
        if (parts.length > 1) {
          note = parts.slice(1).join(' - ').replace(/^(?:Objective(?:\s+Updated)?|Note|Task|Directive|Result|Reason)\s*[:=-]\s*/i, '').replace(/^["'“”]+|["'“”]+$/g, '').trim()
        }
      }

      const resMatch = inner.match(/(?:Result|Outcome|Resolution|Reason)\s*[:=-]\s*["'“”]?([^"'“”\]]+)["'“”]?/i)
      if (resMatch) {
        result = resMatch[1].trim()
      } else if (status === 'done' && note && !result) {
        result = note
      }

      if (title) {
        extractedCalls.push({
          name: 'manage_quest',
          args: {
            title,
            status,
            note: note || undefined,
            result: result || undefined,
          },
        })
      }
      return ''
    }
  )

  working = working.replace(
    /\[(?:Give\s+Item|Item\s+Discovered|Item\s+Found|Item\s+Received|Item\s+Given|Item):\s*([^\]]+)\]/gi,
    (_, inner) => {
      const quoteMatch = inner.match(/["'“”]([^"'“”]+)["'“”]/)
      const name = quoteMatch ? quoteMatch[1] : inner.split(/[(,:;]/)[0].trim()
      const qtyMatch = inner.match(/(?:qty|quantity|x|\*)\s*[:=]?\s*(\d+)/i) || inner.match(/\((\d+)\)/)
      const quantity = qtyMatch ? parseInt(qtyMatch[1], 10) : 1
      if (name) {
        extractedCalls.push({
          name: 'give_item',
          args: { name, quantity },
        })
      }
      return ''
    }
  )

  working = working.replace(
    /\[(?:Roll\s+Check|Skill\s+Check|Check):\s*([A-Za-z]+)\s*(?:DC\s*(\d+))?(?:\s*-\s*([^\]]+))?\]/gi,
    (_, attr, dcStr, label) => {
      const attribute = attr.toLowerCase()
      const dc = dcStr ? parseInt(dcStr, 10) : 12
      extractedCalls.push({
        name: 'roll_check',
        args: { attribute, dc, label: label ? label.trim() : `${attr} Check` },
      })
      return ''
    }
  )

  // Support Attack Resolution brackets: [Attack: 17 vs DEF 12 - Hit! 6 Bludgeoning Damage to Ash Ghoul A]
  // or [Hit! 6 Bludgeoning Damage to Ash Ghoul A]
  working = working.replace(
    /\[(?:Attack:[^\]]*?Hit!?\s*)?(\d+)\s*(?:points\s+of\s+)?([A-Za-z]+)?\s*Damage\s+(?:to\s+)?([^\]]+)\]/gi,
    (full, amtStr, dmgType, target) => {
      extractedCalls.push({
        name: 'deal_damage',
        args: {
          targetId: target.replace(/[*_~`#[\]()!✦]/g, '').trim(),
          amount: parseInt(amtStr, 10),
          damageType: dmgType ? dmgType.toLowerCase() : undefined,
        },
      })
      return full
    }
  )

  working = working.replace(
    /\[(?:Deal\s+Damage|Damage):\s*([^,\]]+)(?:,\s*|\s+)(\d+)(?:\s*(?:damage|slashing|piercing|fire|bludgeoning|radiant|necrotic|cold|force))?\]/gi,
    (_, target, amtStr, dmgType) => {
      extractedCalls.push({
        name: 'deal_damage',
        args: {
          targetId: target.replace(/[*_~`#[\]()!✦]/g, '').trim(),
          amount: parseInt(amtStr, 10),
          damageType: dmgType ? dmgType.toLowerCase() : undefined,
        },
      })
      return ''
    }
  )

  working = working.replace(
    /\[(?:Deal\s+Damage|Damage):\s*(\d+)\s*([A-Za-z]+)?\s*(?:Damage)?\s+(?:to\s+)?([^\]]+)\]/gi,
    (_, amtStr, dmgType, target) => {
      extractedCalls.push({
        name: 'deal_damage',
        args: {
          targetId: target.replace(/[*_~`#[\]()!✦]/g, '').trim(),
          amount: parseInt(amtStr, 10),
          damageType: dmgType ? dmgType.toLowerCase() : undefined,
        },
      })
      return ''
    }
  )

  working = working.replace(
    /\[(?:Heal\s+Target|Heal):\s*([^,\]]+)(?:,|\s+)(\d+)(?:\s*HP)?\]/gi,
    (_, target, amtStr) => {
      extractedCalls.push({
        name: 'heal_target',
        args: { targetId: target.replace(/[*_~`#[\]()!✦]/g, '').trim(), amount: parseInt(amtStr, 10) },
      })
      return ''
    }
  )

  working = working.replace(
    /\[(?:Heal\s+Target|Heal):\s*(\d+)\s*HP\s+(?:to\s+)?([^\]]+)\]/gi,
    (_, amtStr, target) => {
      extractedCalls.push({
        name: 'heal_target',
        args: { targetId: target.replace(/[*_~`#[\]()!✦]/g, '').trim(), amount: parseInt(amtStr, 10) },
      })
      return ''
    }
  )

  // Step 4: Scan for balanced top-level { ... } or [ { ... } ] JSON blocks embedded in text
  let idx = 0
  const pieces: string[] = []
  while (idx < working.length) {
    const ch = working[idx]
    const isObjStart = ch === '{'
    const isArrOfObjStart = ch === '[' && /^\[\s*\{/.test(working.slice(idx))

    if (isObjStart || isArrOfObjStart) {
      const openChar = ch
      const closeChar = ch === '{' ? '}' : ']'
      let depth = 0
      let inStr = false
      let esc = false
      let endIdx = -1

      for (let j = idx; j < working.length; j++) {
        const c = working[j]
        if (esc) {
          esc = false
          continue
        }
        if (c === '\\' && inStr) {
          esc = true
          continue
        }
        if (c === '"') {
          inStr = !inStr
          continue
        }
        if (!inStr) {
          if (c === openChar) depth++
          else if (c === closeChar) {
            depth--
            if (depth === 0) {
              endIdx = j
              break
            }
          }
        }
      }

      if (endIdx !== -1) {
        const candidate = working.slice(idx, endIdx + 1)
        if (candidate.includes(':') && candidate.includes('"')) {
          try {
            const parsed = JSON.parse(candidate)
            if (inspectParsedJson(parsed)) {
              idx = endIdx + 1
              continue
            }
          } catch {
            // If truncated or slightly invalid JSON that clearly looks like a raw tool/JSON dump, strip it
            if (/^\{\s*"(?:name|tool|function|narration|response|effects|rolls|targetId|interactableId|attribute|dc)"\s*:/.test(candidate)) {
              idx = endIdx + 1
              continue
            }
          }
        }
      }
    }

    pieces.push(working[idx])
    idx++
  }

  let cleanText = pieces.join('').trim()

  // Step 5: Salvage truncated change_scene parameters before stripping truncated trailing raw JSON fragments
  const truncatedJsonRegex = /\{\s*"(?:name|tool|function|args|arguments|narration|effects|rolls|targetId|interactableId|theme|layout|mapShape|terrainFeatures|structures|props)"\s*:[\s\S]*$/i
  const truncatedMatch = cleanText.match(truncatedJsonRegex)
  if (truncatedMatch) {
    const fragment = truncatedMatch[0]
    if (
      !extractedCalls.some((c) => c.name === 'change_scene') &&
      (/"change_scene"/.test(fragment) || (/"theme"\s*:/.test(fragment) && /"name"\s*:/.test(fragment)))
    ) {
      const argsFragment = fragment.match(/"(?:args|arguments|parameters|input|params)"\s*:\s*\{([\s\S]*)$/i)?.[1] || fragment
      const readStr = (key: string): string | undefined => {
        const m = argsFragment.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`))
        if (!m?.[1]) return undefined
        let val: string
        try {
          val = JSON.parse(`"${m[1]}"`)
        } catch {
          val = m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim()
        }
        return KNOWN_DM_TOOL_NAMES.has(val) ? undefined : val
      }
      const sName = readStr('name')
      const sTheme = readStr('theme')
      const sDesc = readStr('description')
      const sLayout = readStr('layout')
      const sMood = readStr('mood')
      const sDiff = readStr('difficulty')
      if (sName || sTheme) {
        extractedCalls.push({
          name: 'change_scene',
          args: {
            ...(sName ? { name: sName } : {}),
            ...(sDesc ? { description: sDesc } : {}),
            ...(sTheme ? { theme: sTheme } : {}),
            ...(sLayout ? { layout: sLayout } : {}),
            ...(sMood ? { mood: sMood } : {}),
            ...(sDiff ? { difficulty: sDiff } : {}),
          },
        })
      }
    }
    cleanText = cleanText.replace(truncatedJsonRegex, '').trim()
  }

  if (extractedProse.length > 0) {
    const joinedProse = extractedProse.join('\n\n')
    cleanText = cleanText ? `${cleanText}\n\n${joinedProse}` : joinedProse
  }

  if (extractedChoices.length > 0) {
    const joinedChoices = extractedChoices.join('\n')
    cleanText = cleanText ? `${cleanText}\n\n${joinedChoices}` : joinedChoices
  }

  // Strip any leaked internal engine IDs from player-facing prose & choices after tool extraction
  cleanText = stripInternalIds(cleanText)

  // Collapse 3+ consecutive blank lines into 2
  cleanText = cleanText.replace(/\n{3,}/g, '\n\n').trim()

  return { cleanText, extractedCalls }
}

export function buildFollowUpPrompt(
  systemInstruction: string,
  req: DMRequest,
  functionCalls: any[],
  rolls: RollRecord[],
  effects: Effect[]
): string {
  const actor = req.state?.entities?.[req.actorId] || Object.values(req.state?.entities || {})[0]
  const actorName = actor ? actor.name : 'The hero'
  const toolSummaries = functionCalls.map((call: any) => {
    const cName = call.name || call.functionName
    const cArgs = call.args || {}
    return `${cName}(${Object.entries(cArgs).map(([k, v]) => `${k}: ${v}`).join(', ')})`
  }).join('; ')

  const rollsSummary = rolls.map((r) => `${r.label}: ${r.total} vs DC ${r.dc} (${r.success ? 'Success' : 'Failure'})`).join(', ')
  const effectsSummary = effects
    .map((e) => {
      if (e.type === 'spawn_npc') return `spawn_npc(${e.name}, ${e.disposition || 'friendly'})`
      if (e.type === 'spawn_enemy') return `spawn_enemy(${e.name || e.template})`
      if (e.type === 'set_disposition') return `set_disposition(${e.targetId}, ${e.disposition})`
      return e.type
    })
    .join(', ')

  return `${systemInstruction}

[PLAYER ACTION / SPEECH]:
Character: ${actorName}
Action/Message: "${req.message || 'proceed'}"

[GAME RULES & TACTICAL RESOLUTION ALREADY EXECUTED]:
Tools called: ${toolSummaries || 'None'}
Skill rolls: ${rollsSummary || 'None'}
Applied effects: ${effectsSummary || 'State updated'}

[DUNGEON MASTER NARRATIVE DIRECTIVE]:
1. Narrate the scene and outcome concisely and punchily (1-2 short paragraphs, 2-4 sentences total). Avoid bloated walls of text.
2. NEVER output raw JSON, code blocks, or tool-call syntax in your response. Write pure, atmospheric Markdown prose.
3. If the player is speaking to or interacting with an NPC, portray that NPC speaking directly in quotation marks ("...") with natural, conversational lines (1-3 sentences) rather than long speeches.
4. Check the "Permanently Slain & Deceased Characters" list: NEVER depict deceased characters as alive or peaceful bystanders!
5. ALWAYS conclude your response with 2-3 clickable player choices formatted on new bullet lines as:
* **[Skill Check (Attribute DC X) or Action Tag]** Clear description of the choice.`
}

export function buildNarrativeFallback(req: DMRequest, effects: Effect[], rolls: RollRecord[]): string {
  const actor = req.state?.entities?.[req.actorId] || Object.values(req.state?.entities || {})[0]
  const actorName = actor ? actor.name : 'The party'
  const sceneEffect = effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any } | undefined
  const activeInteractable = req.state?.scene?.interactables?.find((i) =>
    (req.message || '').toLowerCase().includes(i.name.toLowerCase()) ||
    (req.message || '').toLowerCase().includes(i.type) ||
    (req.state?.scene?.interactables && req.state.scene.interactables.length === 1)
  ) || req.state?.scene?.interactables?.[0]

  if (sceneEffect?.scene) {
    return `🚶 **Journeying to ${sceneEffect.scene.name}...**\n\n${sceneEffect.scene.description}\n\n***\n\n### What do you do?\n* **[Awareness / Perception DC 12]** *Scan your new surroundings for hidden threats, tracks, or points of interest.*\n* **[Intellect / Investigation DC 12]** *Examine nearby structures, relics, or landmarks in detail.*\n* **[Action]** *Move deeper into ${sceneEffect.scene.name} or speak with anyone nearby.*`
  }

  if (rolls.length > 0) {
    const r = rolls[0]
    if (r.success) {
      if (activeInteractable) {
        return `🎲 **${r.label} [Success: ${r.total} vs DC ${r.dc}]**\n\n**${actorName}** steps close to examine the **${activeInteractable.name}**.\n\nBrushing aside the accumulated soot and cold dust, you reveal ancient runic sigils carved deep into the stone. ${activeInteractable.description || 'A faint hum of residual energy vibrates beneath your fingers, hinting at concealed mechanisms.'}\n\n***\n\n### What do you do?\n* **[Freeform Action]** *Manipulate the ${activeInteractable.name} or search for a hidden compartment.*\n* **[Arcana / Intellect DC 12]** *Decipher the glowing runic sigils and magical resonance.*\n* **[Awareness / Perception DC 11]** *Scan the chamber for lurking threats or secret doors.*`
      }
      return `🎲 **${r.label} [Success: ${r.total} vs DC ${r.dc}]**\n\n**${actorName}** succeeds on the check! Your deliberate focus reveals clear tactical sightlines, subtle drafts in the masonry, and faint tracks along the flagstones.\n\n***\n\n### What do you do?\n* **[Investigation / Intellect DC 12]** *Follow the faint tracks to see where they lead.*\n* **[Awareness / Perception DC 11]** *Listen closely for sounds beyond the walls.*\n* **[Freeform Action]** *Declare your next move or speak with your companions.*`
    }
    return `🎲 **${r.label} [Check: ${r.total} vs DC ${r.dc} - Complication!]**\n\n**${actorName}** strains to discern the mechanism, but ancient shadows and shifting echoes obscure the way forward. The chamber remains tense. What will you do next?`
  }

  const damageEffect = effects.find((e) => e.type === 'damage') as { type: 'damage'; targetId: string; amount: number; damageType?: string } | undefined
  if (damageEffect) {
    const target = req.state?.entities?.[damageEffect.targetId]
    const targetName = target ? target.name : 'the target'
    return `⚔️ **${actorName}** strikes **${targetName}** with lethal precision, dealing **${damageEffect.amount}** ${damageEffect.damageType || 'slashing'} damage! Dust and sparks fly as the foe staggers backward.`
  }

  const healEffect = effects.find((e) => e.type === 'heal') as { type: 'heal'; targetId: string; amount: number } | undefined
  if (healEffect) {
    const target = req.state?.entities?.[healEffect.targetId]
    const targetName = target ? target.name : 'the wounded'
    return `✨ Soothing restorative light washes over **${targetName}**, healing **${healEffect.amount}** HP. Their wounds mend and their resolve is renewed.`
  }

  const spawnedHostiles = effects.filter(
    (e): e is Extract<Effect, { type: 'spawn_npc' | 'spawn_enemy' }> =>
      (e.type === 'spawn_npc' && e.disposition === 'hostile') || e.type === 'spawn_enemy'
  )
  if (spawnedHostiles.length > 0) {
    const foeNames = spawnedHostiles
      .map((e) => `**${e.name || (e.type === 'spawn_enemy' ? e.template : 'Hostile Foe')}**`)
      .join(', ')
    return `⚔️ **Hostile Ambush!** ${foeNames} ${spawnedHostiles.length === 1 ? 'steps' : 'step'} into the fray with weapons drawn! Roll for initiative!`
  }

  return `**${actorName}** acts with decisive intent. The atmosphere hangs thick with ancient tension as the party holds their formation. What is your next move?`
}

/**
 * Scan AI DM narration for combat damage / attack outcomes and synthesize real damage effects.
 * Guarantees that when the DM narrates an attack hitting or deals damage in prose or brackets,
 * the target entity actually loses HP and floating combat numbers display on the 3D board.
 */
export function detectCombatDamageFromText(
  narration: string,
  state: GameState
): Array<{ targetId: string; amount: number; damageType?: string }> {
  if (!narration || !state?.entities) return []
  const results: Array<{ targetId: string; amount: number; damageType?: string }> = []
  const text = narration.trim()

  // 1. Bracketed Attack Resolution: [Attack: 17 vs DEF 12 - Hit! 6 Bludgeoning Damage to Ash Ghoul A]
  const attackBracketRegex = /\[(?:Attack:[^\]]*?Hit!?\s*)?(\d+)\s*(?:points\s+of\s+)?([A-Za-z]+)?\s*Damage\s+(?:to\s+)?([^\]]+)\]/gi
  let m: RegExpExecArray | null
  while ((m = attackBracketRegex.exec(text)) !== null) {
    const amt = parseInt(m[1], 10)
    const dmgType = m[2] ? m[2].toLowerCase() : undefined
    const rawTarget = m[3].replace(/[*_~`#[\]()!✦]/g, '').trim()
    const targetEntity = findEntity(state, rawTarget)
    if (amt > 0 && targetEntity) {
      results.push({ targetId: targetEntity.id, amount: amt, damageType: dmgType })
    }
  }

  // 2. Bracketed Damage: [Damage: Ash Ghoul A, 6] or [Damage: 6 bludgeoning to Ash Ghoul A]
  const dmgBracketRegex1 = /\[(?:Deal\s+Damage|Damage):\s*([^,\]]+)(?:,\s*|\s+)(\d+)(?:\s*(?:damage|([A-Za-z]+)))?\]/gi
  while ((m = dmgBracketRegex1.exec(text)) !== null) {
    const rawTarget = m[1].replace(/[*_~`#[\]()!✦]/g, '').trim()
    const amt = parseInt(m[2], 10)
    const dmgType = m[3] ? m[3].toLowerCase() : undefined
    const targetEntity = findEntity(state, rawTarget)
    if (amt > 0 && targetEntity && !results.some((r) => r.targetId === targetEntity.id)) {
      results.push({ targetId: targetEntity.id, amount: amt, damageType: dmgType })
    }
  }

  const dmgBracketRegex2 = /\[(?:Deal\s+Damage|Damage):\s*(\d+)\s*([A-Za-z]+)?\s*(?:Damage)?\s+(?:to\s+)?([^\]]+)\]/gi
  while ((m = dmgBracketRegex2.exec(text)) !== null) {
    const amt = parseInt(m[1], 10)
    const dmgType = m[2] ? m[2].toLowerCase() : undefined
    const rawTarget = m[3].replace(/[*_~`#[\]()!✦]/g, '').trim()
    const targetEntity = findEntity(state, rawTarget)
    if (amt > 0 && targetEntity && !results.some((r) => r.targetId === targetEntity.id)) {
      results.push({ targetId: targetEntity.id, amount: amt, damageType: dmgType })
    }
  }

  // 3. Natural prose damage statements if no bracketed attacks were found for that entity:
  const proseRegex1 = /(?:hits?|strikes?)\s+([A-Za-z0-9\s*]+?)\s+(?:for|dealing|inflicting)\s+(\d+)\s*(?:points\s+of\s+)?([A-Za-z]+)?\s*damage/gi
  while ((m = proseRegex1.exec(text)) !== null) {
    const rawTarget = m[1].replace(/[*_~`#[\]()!✦]/g, '').trim()
    const amt = parseInt(m[2], 10)
    const dmgType = m[3] ? m[3].toLowerCase() : undefined
    const targetEntity = findEntity(state, rawTarget)
    if (amt > 0 && targetEntity && !results.some((r) => r.targetId === targetEntity.id)) {
      results.push({ targetId: targetEntity.id, amount: amt, damageType: dmgType })
    }
  }

  const proseRegex2 = /(?:deals?|delivers?|inflicts?)\s+(\d+)\s*(?:points\s+of\s+)?([A-Za-z]+)?\s*damage\s+to\s+([A-Za-z0-9\s*]+?)(?:\.|!|,|\s+and|\s*$)/gi
  while ((m = proseRegex2.exec(text)) !== null) {
    const amt = parseInt(m[1], 10)
    const dmgType = m[2] ? m[2].toLowerCase() : undefined
    const rawTarget = m[3].replace(/[*_~`#[\]()!✦]/g, '').trim()
    const targetEntity = findEntity(state, rawTarget)
    if (amt > 0 && targetEntity && !results.some((r) => r.targetId === targetEntity.id)) {
      results.push({ targetId: targetEntity.id, amount: amt, damageType: dmgType })
    }
  }

  return results
}
