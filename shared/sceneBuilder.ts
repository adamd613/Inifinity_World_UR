/**
 * Deterministic scene builder: SceneSpec (what the AI wants) → SceneBlueprint (exact, playable grid).
 *
 * The AI describes *what* is in a place (theme, layout, props, enemies, exits, story objects).
 * This module decides *where* everything goes and guarantees the map is playable:
 * everything important is reachable from the party's entry point.
 */
import type {
  EnemyTemplateId,
  Exit,
  FloorMaterialKind,
  FloorTileOverride,
  GridPoint,
  HairStyle,
  Interactable,
  InteractableType,
  LandmarkVista,
  MapShape,
  Obstacle,
  ObstacleType,
  PlacementZone,
  PuzzleArchetype,
  RaceId,
  SceneAmbient,
  SceneBlueprint,
  SceneLayout,
  SceneLight,
  ScenePuzzleSpec,
  SceneSpec,
  SceneStructureSpec,
  SceneTerrainFeatureSpec,
  SkyPreset,
  StructureKind,
  SurfaceTile,
  SurfaceType,
  TerrainFeatureKind,
  Theme,
  WallStyle,
  WeatherType,
} from './types.js'
import { OBSTACLE_HEIGHT } from './types.js'
import { Rng, hashString, mulberry32 } from './dice.js'
import { ENEMY_TEMPLATES, ENEMY_TEMPLATE_IDS, getScaledEnemyStats } from './rules.js'
import { PARTY_LEVEL_THRESHOLDS, getEncounterMultiplier, getPartyThresholds, calculateEncounterRating, formatCr, xpToCr } from './combatRating.js'
import { buildGrid, flood, idx, inBounds } from './grid.js'
import { generateScenePuzzle } from './puzzles.js'

// ─────────────────────────────────────────── Theme data

export const THEMES: Theme[] = ['crypt', 'forest', 'tavern', 'cavern', 'temple', 'village', 'swamp', 'ruins', 'volcano', 'glacier', 'astral', 'sky', 'abyssal', 'space', 'celestial', 'ocean', 'island', 'city', 'cyberpunk', 'steampunk', 'sanguine', 'castle', 'sewer', 'mountain', 'plains', 'dessert', 'desert']
export const SKY_PRESETS: readonly SkyPreset[] = [
  'auto',
  'golden_sunset',
  'blood_moon',
  'storm_tempest',
  'aurora_borealis',
  'crimson_eclipse',
  'starry_nebula',
  'sunlit_day',
  'moonlit_night',
  'ash_sky',
  'abyssal_void',
  'neon_smog',
  'cathedral_shafts',
]
export const WEATHER_TYPES: readonly WeatherType[] = [
  'none',
  'rain',
  'heavy_storm',
  'snow',
  'ash_embers',
  'fireflies',
  'spores',
  'sandstorm',
  'arcane_motes',
  'sea_spray',
  'petals',
]
export const LANDMARK_VISTAS: readonly LandmarkVista[] = [
  'auto',
  'none',
  'distant_citadel',
  'erupting_caldera',
  'colossal_statue',
  'waterfall_cliff',
  'floating_monoliths',
  'mountain_range',
  'megacity_skyline',
  'sunken_shipwreck_bay',
  'world_tree',
  'cathedral_spires',
]
export const INTERIOR_THEMES: Theme[] = ['crypt', 'tavern', 'temple', 'volcano', 'astral', 'abyssal', 'sanguine', 'castle', 'sewer']
export const OUTDOOR_THEMES: Theme[] = ['forest', 'village', 'swamp', 'ruins', 'glacier', 'sky', 'space', 'celestial', 'ocean', 'island', 'city', 'cyberpunk', 'steampunk', 'mountain', 'plains', 'dessert', 'desert']
export const NATURAL_OUTDOOR_BIOMES: readonly Theme[] = ['island', 'forest', 'plains', 'desert', 'swamp', 'mountain', 'village']
const BUILDING_SCENE_REGEX = /\b(villa|backroom|estate|manor|mansion|palace|chateau|bungalow|cabana|cabin|lodge|hideout|headquarters|safehouse|office|study|quarters|chamber|parlor|saloon|tavern|inn|alehouse|taproom|house|homestead|cottage|farmhouse|temple|sanctum|shrine|keep|fortress|bunker|outpost|tower|wizard\s*tower|watchtower|bazaar|guildhall|smithy|forge|armory|laboratory|workshop|dungeon|vault|cellar)\b/i
const VILLA_DOMESTIC_REGEX = /\b(villa|backroom|estate|manor|mansion|palace|chateau|bungalow|cabana|cabin|lodge|hideout|headquarters|safehouse|office|study|quarters|chamber|parlor|saloon|tavern|inn|alehouse|taproom|house|cottage|farmhouse)\b/i
const WALLED_INDOOR_LAYOUTS: readonly SceneLayout[] = [
  'chamber_complex',
  'room',
  'hall',
  'l_shape',
  't_junction',
  'cathedral',
  'compound',
  'sewer_canal',
  'cistern_hub',
  'multi_room_dungeon',
  'tiered_aqueduct',
  'sunken_arena',
]

export const MAP_LAYOUT_OPTIONS: ReadonlyArray<{ id: SceneLayout | 'auto'; label: string; group: string }> = [
  { id: 'auto', label: '🎲 Auto (DM & Story Driven)', group: 'Automatic' },
  { id: 'sewer_canal', label: '🌊 Sewer Canal & Culverts', group: 'Underground & Water' },
  { id: 'cistern_hub', label: '💧 Flooded Cistern Hub', group: 'Underground & Water' },
  { id: 'tiered_aqueduct', label: '🏛️ Tiered Stone Aqueduct', group: 'Underground & Water' },
  { id: 'dockside_pier', label: '⚓ Dockside Harbor & Piers', group: 'Underground & Water' },
  { id: 'multi_room_dungeon', label: '🗝️ Multi-Room Dungeon Warren', group: 'Dungeons & Ruins' },
  { id: 'sunken_arena', label: '⚔️ Sunken Gladiatorial Arena', group: 'Dungeons & Ruins' },
  { id: 'cathedral', label: '⛪ Grand Nave / Cathedral', group: 'Dungeons & Ruins' },
  { id: 'chamber_complex', label: '🏰 Twin Vault Chambers', group: 'Dungeons & Ruins' },
  { id: 't_junction', label: '🔀 T-Junction Galleries', group: 'Dungeons & Ruins' },
  { id: 'l_shape', label: '📐 L-Shaped Dogleg Wing', group: 'Dungeons & Ruins' },
  { id: 'rotunda', label: '⭕ Octagonal Rotunda', group: 'Dungeons & Ruins' },
  { id: 'split_level', label: '🪜 Three-Tiered Terraces', group: 'Dungeons & Ruins' },
  { id: 'chasm', label: '🌉 Chasm & Bridge Crossing', group: 'Wilderness & Frontier' },
  { id: 'bridge_crossing', label: '🛶 Dual Bridge River Span', group: 'Wilderness & Frontier' },
  { id: 'winding_canyon', label: '🏜️ Winding Serpentine Gorge', group: 'Wilderness & Frontier' },
  { id: 'island_bastion', label: '🏝️ Moat & Bastion Island', group: 'Wilderness & Frontier' },
  { id: 'compound', label: '🛡️ Fortified Compound', group: 'Settlement & Urban' },
  { id: 'boulevard', label: '🏙️ Wide Urban Boulevard', group: 'Settlement & Urban' },
  { id: 'alleyway', label: '🌙 Back-Alley Corridor', group: 'Settlement & Urban' },
  { id: 'crescent', label: '🌙 Crescent Amphitheater', group: 'Settlement & Urban' },
  { id: 'courtyard', label: '🧱 Fortified Courtyard', group: 'Settlement & Urban' },
]

/** Enclosed architectural realms whose open/crossroads layouts should be framed by real walls, never tree-substitute props. */
const ARCHITECTURAL_BORDER_THEMES: readonly Theme[] = ['sanguine', 'castle', 'crypt', 'temple', 'sewer', 'tavern']
const ARCHITECTURAL_BORDER_ACCENT: Partial<Record<Theme, ObstacleType>> = {
  sanguine: 'gothic_candelabra',
  castle: 'heraldic_banner',
  crypt: 'brazier_pedestal',
  temple: 'brazier_pedestal',
  sewer: 'sewer_pipe_junction',
  tavern: 'barrel',
}

export const INDOOR_ENCLOSED_LAYOUTS: readonly SceneLayout[] = [
  'chamber_complex',
  'room',
  'hall',
  'l_shape',
  't_junction',
  'cathedral',
  'rotunda',
]
export const OUTDOOR_CAMPFIRE_THEMES: readonly Theme[] = [
  'forest',
  'plains',
  'mountain',
  'island',
  'glacier',
  'swamp',
  'ruins',
  'cavern',
  'desert',
  'village',
  'dessert',
]
export const ARCHITECTURAL_FLOOR_KINDS: ReadonlySet<FloorMaterialKind> = new Set(['carpet', 'marble', 'checker', 'wood'])

export function isIndoorEnclosedContext(theme: Theme, layout?: SceneLayout): boolean {
  return !OUTDOOR_CAMPFIRE_THEMES.includes(theme) || (!!layout && INDOOR_ENCLOSED_LAYOUTS.includes(layout))
}

/** Converts an outdoor stone-ring campfire into an iron ember brazier when placed inside a tavern, keep, dungeon, or building. */
export function sanitizeCampfireInteractable<T extends { type: InteractableType; name: string; description?: string }>(
  item: T,
  theme: Theme,
  layout?: SceneLayout,
  forceBrazier = false
): T {
  if (item.type !== 'campfire' || (!forceBrazier && !isIndoorEnclosedContext(theme, layout))) return item
  const replacedName = /campfire/i.test(item.name)
    ? item.name.replace(/campfire/gi, 'Brazier')
    : /hearth/i.test(item.name)
      ? 'Brass Ember Brazier'
      : item.name
  const replacedDesc =
    typeof item.description === 'string' && /campfire|fireplace/i.test(item.description)
      ? item.description.replace(/campfire/gi, 'ember brazier').replace(/fireplace/gi, 'iron brazier')
      : item.description
  return {
    ...item,
    type: 'brazier',
    name: replacedName,
    ...(item.description !== undefined ? { description: replacedDesc } : {}),
  }
}

/** Converts rustic outdoor stone wishing wells into modern terminal/kiosk signage in urban or sci-fi scenes. */
export function sanitizeModernWellInteractable<T extends { type: InteractableType; name: string; description?: string }>(
  item: T,
  theme: Theme
): T {
  if (item.type !== 'well' || (theme !== 'city' && theme !== 'cyberpunk' && theme !== 'space')) return item
  const replacementName =
    theme === 'city'
      ? 'Municipal Transit & Utility Terminal'
      : theme === 'cyberpunk'
        ? 'Sub-Grid Holo Directory Terminal'
        : 'Bulkhead Diagnostic Terminal'
  const replacementDesc =
    theme === 'city'
      ? 'A backlit municipal street terminal displaying transit maps, utility conduits, and emergency civil bulletins.'
      : theme === 'cyberpunk'
        ? 'A flickering neon data pylon humming with encrypted municipal feeds and local district schematics.'
        : 'A hardened bulkhead console relaying deck diagnostics and sector life-support telemetry.'
  return {
    ...item,
    type: 'sign',
    name: /well|spring/i.test(item.name) ? replacementName : item.name,
    description: replacementDesc,
  }
}

// Mirrors MaterialLibrary.ts's 8x8 N-S city street texture UV layout (76/512 sidewalk borders, lanes in middle)
const CITY_TILE_CELLS = 8
const CITY_SIDEWALK_U = 76 / 512

export function cityTileU(x: number, w: number): number {
  const repX = Math.max(1, Math.round(w / CITY_TILE_CELLS))
  return (((x + 0.5) * repX) / w) % 1
}

export function isCitySidewalkX(x: number, w: number): boolean {
  const u = cityTileU(x, w)
  return u <= CITY_SIDEWALK_U || u >= 1 - CITY_SIDEWALK_U
}

export function getCitySidewalkRoadDir(x: number, w: number): 'east' | 'west' | null {
  const u = cityTileU(x, w)
  if (u <= CITY_SIDEWALK_U) return 'east'
  if (u >= 1 - CITY_SIDEWALK_U) return 'west'
  return null
}

export function isCityRoadLaneX(x: number, w: number): boolean {
  const u = cityTileU(x, w)
  return u > CITY_SIDEWALK_U + 0.02 && u < 1 - CITY_SIDEWALK_U - 0.02
}

export function isCityDrivingLaneCenterX(x: number, w: number): boolean {
  const u = cityTileU(x, w)
  return (u >= 0.24 && u <= 0.39) || (u >= 0.61 && u <= 0.76)
}

export function isCityCrosswalkZ(z: number, d: number): boolean {
  const repY = Math.max(1, Math.round(d / CITY_TILE_CELLS))
  const v = (((z + 0.5) * repY) / d) % 1
  return v <= 78 / 512
}

function citySidewalkFacingRot(propType: ObstacleType, x: number, w: number, fallbackRot = 0): number {
  const dir = getCitySidewalkRoadDir(x, w)
  if (!dir) return fallbackRot
  // street_light arm extends along local +X (0=East, 180=West); sidewalk kiosks/signals front +Z (90=East, 270=West)
  if (propType === 'street_light') return dir === 'east' ? 0 : 180
  return dir === 'east' ? 90 : 270
}

function getCitySidewalkColumns(w: number, minX = 1, maxX = w - 2): number[] {
  const interior: number[] = []
  const edge: number[] = []
  for (let x = minX; x <= maxX; x++) {
    if (!isCitySidewalkX(x, w)) continue
    if (x >= 2 && x <= w - 3) interior.push(x)
    else edge.push(x)
  }
  const midX = (w - 1) / 2
  interior.sort((a, b) => Math.abs(a - midX) - Math.abs(b - midX))
  edge.sort((a, b) => Math.abs(a - midX) - Math.abs(b - midX))
  return [...interior, ...edge]
}

function getCityDrivingLaneColumns(w: number, minX = 1, maxX = w - 2): number[] {
  const centers: number[] = []
  const lanes: number[] = []
  for (let x = minX; x <= maxX; x++) {
    if (isCityDrivingLaneCenterX(x, w)) centers.push(x)
    else if (isCityRoadLaneX(x, w)) lanes.push(x)
  }
  const midX = (w - 1) / 2
  centers.sort((a, b) => Math.abs(a - midX) - Math.abs(b - midX))
  lanes.sort((a, b) => Math.abs(a - midX) - Math.abs(b - midX))
  return [...centers, ...lanes]
}

function outdoorBuildingFallbackLayout(theme: Theme): SceneLayout {
  if (theme === 'desert') return 'oasis_sanctum'
  if (theme === 'forest' || theme === 'swamp' || theme === 'mountain') return 'dungeon_outpost'
  return 'homestead'
}

const THEME_AMBIENT: Record<Theme, SceneAmbient & { floor: string }> = {
  crypt: { floor: '#4b4b55', skyColor: '#4a5270', groundColor: '#20222a', fogColor: '#1c1f2b', fogDensity: 0.013, fogLevel: 'dense', sunColor: '#a8b8e0', sunIntensity: 1.0, timeOfDay: 'underground' },
  temple: { floor: '#8c816b', skyColor: '#f0dfb8', groundColor: '#4a3d28', fogColor: '#362f20', fogDensity: 0.011, fogLevel: 'misty', sunColor: '#ffe2a8', sunIntensity: 1.2, timeOfDay: 'underground' },
  tavern: { floor: '#6e4b2f', skyColor: '#ffd9a8', groundColor: '#422814', fogColor: '#331d0f', fogDensity: 0.008, fogLevel: 'clear', sunColor: '#ffba78', sunIntensity: 1.25, timeOfDay: 'night' },
  cavern: { floor: '#483f38', skyColor: '#585274', groundColor: '#221c28', fogColor: '#1d1928', fogDensity: 0.012, fogLevel: 'misty', sunColor: '#8a98c8', sunIntensity: 0.95, timeOfDay: 'underground' },
  forest: { floor: '#4f7a3a', skyColor: '#bfe4ff', groundColor: '#2d4a22', fogColor: '#9fc29a', fogDensity: 0.009, fogLevel: 'clear', sunColor: '#fff5dc', sunIntensity: 1.9, timeOfDay: 'day' },
  village: { floor: '#7d8c4c', skyColor: '#cfe8ff', groundColor: '#3a4a22', fogColor: '#b9d3e0', fogDensity: 0.008, fogLevel: 'clear', sunColor: '#fff2d6', sunIntensity: 2.0, timeOfDay: 'day' },
  swamp: { floor: '#3f5233', skyColor: '#a7b597', groundColor: '#24301c', fogColor: '#5e6e52', fogDensity: 0.015, fogLevel: 'dense', sunColor: '#d6e2b6', sunIntensity: 1.15, timeOfDay: 'dusk' },
  ruins: { floor: '#7d7761', skyColor: '#ffd3a1', groundColor: '#3a2f22', fogColor: '#b98a63', fogDensity: 0.011, fogLevel: 'misty', sunColor: '#ffb576', sunIntensity: 1.5, timeOfDay: 'dusk' },
  volcano: { floor: '#2a1a16', skyColor: '#4e1b10', groundColor: '#220b05', fogColor: '#38140c', fogDensity: 0.014, fogLevel: 'misty', sunColor: '#ff6633', sunIntensity: 1.15, timeOfDay: 'dusk' },
  glacier: { floor: '#b0d6eb', skyColor: '#d6ecff', groundColor: '#4a6b82', fogColor: '#c5e2f5', fogDensity: 0.012, fogLevel: 'misty', sunColor: '#e0f4ff', sunIntensity: 1.6, timeOfDay: 'day' },
  astral: { floor: '#241a3e', skyColor: '#22163e', groundColor: '#140c24', fogColor: '#261642', fogDensity: 0.012, fogLevel: 'spectral', sunColor: '#d8b4fe', sunIntensity: 1.2, timeOfDay: 'night' },
  sky: { floor: '#e0f2fe', skyColor: '#7dd3fc', groundColor: '#bae6fd', fogColor: '#e0f2fe', fogDensity: 0.006, fogLevel: 'clear', sunColor: '#fef08a', sunIntensity: 2.2, timeOfDay: 'day' },
  abyssal: { floor: '#1c0b0b', skyColor: '#3f0b0b', groundColor: '#180303', fogColor: '#2b0707', fogDensity: 0.015, fogLevel: 'dense', sunColor: '#ef4444', sunIntensity: 1.15, timeOfDay: 'night' },
  space: { floor: '#050510', skyColor: '#02020a', groundColor: '#030308', fogColor: '#080816', fogDensity: 0.005, fogLevel: 'spectral', sunColor: '#38bdf8', sunIntensity: 1.15, timeOfDay: 'night' },
  celestial: { floor: '#fef3c7', skyColor: '#fef08a', groundColor: '#fde047', fogColor: '#fffbeb', fogDensity: 0.007, fogLevel: 'clear', sunColor: '#fbbf24', sunIntensity: 2.3, timeOfDay: 'day' },
  ocean: { floor: '#0d3268', skyColor: '#38bdf8', groundColor: '#072552', fogColor: '#1e40af', fogDensity: 0.010, fogLevel: 'misty', sunColor: '#bae6fd', sunIntensity: 1.85, timeOfDay: 'day' },
  island: { floor: '#e8d4a2', skyColor: '#7dd3fc', groundColor: '#ca8a04', fogColor: '#fef08a', fogDensity: 0.007, fogLevel: 'clear', sunColor: '#fef08a', sunIntensity: 2.1, timeOfDay: 'day' },
  city: { floor: '#232834', skyColor: '#1e293b', groundColor: '#0f172a', fogColor: '#1e293b', fogDensity: 0.009, fogLevel: 'misty', sunColor: '#93c5fd', sunIntensity: 1.45, timeOfDay: 'dusk' },
  cyberpunk: { floor: '#0c1021', skyColor: '#090d1e', groundColor: '#050814', fogColor: '#121836', fogDensity: 0.010, fogLevel: 'spectral', sunColor: '#38bdf8', sunIntensity: 1.35, timeOfDay: 'night' },
  steampunk: { floor: '#3d3024', skyColor: '#5c4028', groundColor: '#261b12', fogColor: '#4a3522', fogDensity: 0.011, fogLevel: 'misty', sunColor: '#fbbf24', sunIntensity: 1.55, timeOfDay: 'dusk' },
  sanguine: { floor: '#260a12', skyColor: '#1c050c', groundColor: '#140308', fogColor: '#2a0914', fogDensity: 0.012, fogLevel: 'dense', sunColor: '#f43f5e', sunIntensity: 1.15, timeOfDay: 'night' },
  castle: { floor: '#43464f', skyColor: '#334155', groundColor: '#1e293b', fogColor: '#29303d', fogDensity: 0.009, fogLevel: 'misty', sunColor: '#f59e0b', sunIntensity: 1.6, timeOfDay: 'dusk' },
  sewer: { floor: '#1e241b', skyColor: '#0d160f', groundColor: '#081009', fogColor: '#16281b', fogDensity: 0.015, fogLevel: 'dense', sunColor: '#22c55e', sunIntensity: 0.95, timeOfDay: 'underground' },
  mountain: { floor: '#585e6b', skyColor: '#93c5fd', groundColor: '#334155', fogColor: '#cbd5e1', fogDensity: 0.008, fogLevel: 'clear', sunColor: '#f8fafc', sunIntensity: 2.2, timeOfDay: 'day' },
  plains: { floor: '#887f42', skyColor: '#bfdbfe', groundColor: '#453f1c', fogColor: '#e2e8f0', fogDensity: 0.007, fogLevel: 'clear', sunColor: '#fef08a', sunIntensity: 2.1, timeOfDay: 'day' },
  dessert: { floor: '#f472b6', skyColor: '#fbcfe8', groundColor: '#fb7185', fogColor: '#fdf2f8', fogDensity: 0.007, fogLevel: 'clear', sunColor: '#fda4af', sunIntensity: 1.95, timeOfDay: 'day' },
  desert: { floor: '#d4a359', skyColor: '#38bdf8', groundColor: '#92400e', fogColor: '#fef3c7', fogDensity: 0.008, fogLevel: 'clear', sunColor: '#fde047', sunIntensity: 2.3, timeOfDay: 'day' },
}

export const THEME_BOSS: Record<Theme, EnemyTemplateId> = {
  crypt: 'sepulcher_lich',
  volcano: 'infernal_pyrolord',
  glacier: 'rime_colossus',
  astral: 'void_archon',
  cavern: 'crystal_gargant',
  temple: 'high_inquisitor',
  ruins: 'high_inquisitor',
  swamp: 'swamp_hydra',
  forest: 'fey_shadow_lord',
  village: 'gnarlkin_raider',
  tavern: 'gnarlkin_raider',
  sky: 'storm_sovereign',
  abyssal: 'pit_lord',
  space: 'astral_dread_leviathan',
  celestial: 'solar_seraph',
  ocean: 'deep_sea_kraken',
  island: 'leviathan_sea_dragon',
  city: 'high_inquisitor',
  cyberpunk: 'void_archon',
  steampunk: 'chrono_golem',
  sanguine: 'vampire_spawn',
  castle: 'high_inquisitor',
  sewer: 'cavern_troll',
  mountain: 'sky_gryphon',
  plains: 'hobgoblin_warlord',
  dessert: 'mimic',
  desert: 'ancient_dragon',
}

export const THEME_ENEMIES: Record<Theme, EnemyTemplateId[]> = {
  crypt: ['ash_ghoul', 'skeleton_warrior', 'skeleton_archer', 'hollow_cultist', 'mimic', 'crypt_wight', 'vampire_spawn', 'rune_knight', 'sepulcher_lich'],
  forest: ['gnarlkin_raider', 'gnarlkin_archer', 'gnoll_hunter', 'shadow_direwolf', 'owlbear', 'displacer_beast', 'dread_bear', 'ancient_treant', 'fey_shadow_lord'],
  tavern: ['gnarlkin_raider', 'gnarlkin_archer', 'gnoll_hunter', 'mimic'],
  cavern: ['bog_wretch', 'void_stalker', 'gelatinous_cube', 'phase_spider', 'basilisk', 'owlbear', 'cavern_troll', 'crystal_gargant'],
  temple: ['hollow_cultist', 'skeleton_warrior', 'rune_knight', 'sunstone_sentinel', 'chrono_golem', 'vampire_spawn', 'high_inquisitor'],
  village: ['gnarlkin_raider', 'gnarlkin_archer', 'gnoll_hunter', 'shadow_direwolf', 'hobgoblin_warlord'],
  swamp: ['bog_wretch', 'ash_ghoul', 'gelatinous_cube', 'phase_spider', 'basilisk', 'mire_hag', 'swamp_hydra'],
  ruins: ['skeleton_warrior', 'skeleton_archer', 'mimic', 'rune_knight', 'void_stalker', 'crypt_wight', 'harpy', 'hobgoblin_warlord', 'sunstone_sentinel', 'spectator', 'high_inquisitor'],
  volcano: ['ash_ghoul', 'hollow_cultist', 'hobgoblin_warlord', 'fire_drake', 'ancient_dragon', 'volcanic_behemoth', 'infernal_pyrolord'],
  glacier: ['frost_wight', 'void_stalker', 'owlbear', 'rime_drake', 'rime_colossus'],
  astral: ['void_stalker', 'hollow_cultist', 'displacer_beast', 'githyanki_warrior', 'astral_reaver', 'intellect_devourer', 'mind_flayer', 'void_archon'],
  sky: ['sky_gryphon', 'harpy', 'githyanki_warrior', 'cloud_dragon', 'ancient_dragon', 'storm_sovereign'],
  abyssal: ['abyssal_imp', 'abyssal_demon', 'gnoll_hunter', 'displacer_beast', 'abyssal_dragon', 'beholder', 'pit_lord'],
  space: ['void_star_spawn', 'intellect_devourer', 'spectator', 'githyanki_warrior', 'mind_flayer', 'beholder', 'ulitharid', 'astral_dread_leviathan'],
  celestial: ['sunstone_sentinel', 'rune_knight', 'chrono_golem', 'githyanki_warrior', 'sky_gryphon', 'solar_seraph'],
  ocean: ['sahuagin_raider', 'merfolk_skirmisher', 'harpy', 'sea_hag', 'siren_songstress', 'tide_elemental', 'deep_sea_kraken', 'leviathan_sea_dragon'],
  island: ['gnoll_hunter', 'sahuagin_raider', 'merfolk_skirmisher', 'mimic', 'harpy', 'siren_songstress', 'sea_hag', 'tide_elemental', 'leviathan_sea_dragon'],
  city: ['hollow_cultist', 'rune_knight', 'chrono_golem', 'vampire_spawn', 'void_stalker', 'mimic', 'hobgoblin_warlord', 'mind_flayer', 'high_inquisitor'],
  cyberpunk: ['chrono_golem', 'rune_knight', 'void_stalker', 'intellect_devourer', 'astral_reaver', 'githyanki_warrior', 'spectator', 'mind_flayer', 'void_archon'],
  steampunk: ['chrono_golem', 'rune_knight', 'sunstone_sentinel', 'hobgoblin_warlord', 'mimic', 'hollow_cultist', 'fire_drake', 'high_inquisitor'],
  sanguine: ['vampire_spawn', 'ash_ghoul', 'shadow_direwolf', 'hollow_cultist', 'crypt_wight', 'skeleton_warrior', 'sepulcher_lich'],
  castle: ['rune_knight', 'skeleton_warrior', 'skeleton_archer', 'hobgoblin_warlord', 'mimic', 'high_inquisitor'],
  sewer: ['bog_wretch', 'gelatinous_cube', 'phase_spider', 'ash_ghoul', 'cavern_troll', 'basilisk', 'swamp_hydra'],
  mountain: ['sky_gryphon', 'rime_drake', 'harpy', 'owlbear', 'dread_bear', 'cavern_troll', 'ancient_dragon'],
  plains: ['gnarlkin_raider', 'gnarlkin_archer', 'gnoll_hunter', 'shadow_direwolf', 'dread_bear', 'hobgoblin_warlord'],
  dessert: ['mimic', 'gelatinous_cube', 'gnarlkin_raider', 'chrono_golem', 'void_stalker'],
  desert: ['gnoll_hunter', 'basilisk', 'fire_drake', 'mimic', 'hobgoblin_warlord', 'ancient_dragon'],
}

const THEME_PROPS: Record<Theme, { type: ObstacleType; count: number; placement?: PlacementZone }[]> = {
  crypt: [
    { type: 'sarcophagus', count: 2, placement: 'row_north' },
    { type: 'brazier_pedestal', count: 2, placement: 'flanking' },
    { type: 'statue', count: 2, placement: 'north' },
    { type: 'gargoyle', count: 2, placement: 'corner' },
    { type: 'bookshelf', count: 2, placement: 'edge' },
  ],
  temple: [
    { type: 'holy_font', count: 1, placement: 'high_ground' },
    { type: 'celestial_orrery', count: 1, placement: 'high_ground' },
    { type: 'brazier_pedestal', count: 4, placement: 'colonnade' },
    { type: 'statue', count: 2, placement: 'north' },
    { type: 'incense_burner', count: 2, placement: 'flanking' },
  ],
  tavern: [
    { type: 'hearth_oven', count: 1, placement: 'north' },
    { type: 'bar_counter', count: 1, placement: 'north' },
    { type: 'table', count: 4, placement: 'center' },
    { type: 'pew_bench', count: 2, placement: 'center' },
    { type: 'wine_rack', count: 1, placement: 'edge' },
    { type: 'barrel', count: 4, placement: 'clustered' },
    { type: 'bookshelf', count: 2, placement: 'edge' },
    { type: 'weapon_rack', count: 1, placement: 'edge' },
    { type: 'street_lantern', count: 2, placement: 'flanking' },
  ],
  cavern: [
    { type: 'stalagmite', count: 4, placement: 'edge' },
    { type: 'crystal', count: 4, placement: 'clustered' },
    { type: 'mushroom', count: 3, placement: 'clustered' },
    { type: 'mine_cart', count: 2, placement: 'line_ew' },
  ],
  forest: [
    { type: 'tree', count: 6, placement: 'edge' },
    { type: 'bush', count: 3, placement: 'clustered' },
    { type: 'rock', count: 3, placement: 'clustered' },
    { type: 'hollow_log', count: 2, placement: 'edge' },
    { type: 'ancient_menhir', count: 2, placement: 'north' },
  ],
  village: [
    { type: 'market_stall', count: 3, placement: 'market_row' },
    { type: 'street_lantern', count: 4, placement: 'avenue_flank' },
    { type: 'barrel', count: 2, placement: 'clustered' },
    { type: 'water_trough', count: 1, placement: 'curbside' },
    { type: 'tree', count: 2, placement: 'corner' },
  ],
  swamp: [
    { type: 'tree', count: 5, placement: 'edge' },
    { type: 'water', count: 2, placement: 'edge' },
    { type: 'witch_cauldron', count: 1, placement: 'high_ground' },
    { type: 'totem_pole', count: 2, placement: 'north' },
    { type: 'hollow_log', count: 2, placement: 'edge' },
  ],
  ruins: [
    { type: 'runic_monolith', count: 2, placement: 'north' },
    { type: 'collapsed_column', count: 3, placement: 'colonnade' },
    { type: 'statue', count: 2, placement: 'corner' },
    { type: 'rubble', count: 2, placement: 'barricade_line' },
  ],
  volcano: [
    { type: 'obsidian_spire', count: 3, placement: 'colonnade' },
    { type: 'magma_vent', count: 2, placement: 'edge' },
    { type: 'mine_cart', count: 2, placement: 'line_ew' },
    { type: 'rock', count: 3, placement: 'edge' },
  ],
  glacier: [
    { type: 'ice_throne', count: 1, placement: 'high_ground' },
    { type: 'frozen_relic', count: 2, placement: 'north' },
    { type: 'crystal', count: 4, placement: 'clustered' },
    { type: 'ice_crevasse', count: 2, placement: 'edge' },
  ],
  astral: [
    { type: 'celestial_orrery', count: 1, placement: 'high_ground' },
    { type: 'stasis_obelisk', count: 3, placement: 'colonnade' },
    { type: 'crystal', count: 4, placement: 'clustered' },
    { type: 'sci_fi_console', count: 2, placement: 'north' },
  ],
  sky: [
    { type: 'cargo_net', count: 2, placement: 'edge' },
    { type: 'barrel', count: 2, placement: 'clustered' },
    { type: 'crate', count: 2, placement: 'clustered' },
  ],
  abyssal: [
    { type: 'hellfire_pillar', count: 3, placement: 'colonnade' },
    { type: 'obsidian_spire', count: 2, placement: 'north' },
    { type: 'soul_cage', count: 2, placement: 'corner' },
    { type: 'magma_vent', count: 2, placement: 'edge' },
  ],
  space: [
    { type: 'sci_fi_console', count: 1, placement: 'edge' },
    { type: 'cryo_pod', count: 2, placement: 'edge' },
    { type: 'conduit_pipe', count: 2, placement: 'edge' },
    { type: 'airlock_door', count: 2, placement: 'edge' },
  ],
  celestial: [
    { type: 'celestial_orrery', count: 1, placement: 'high_ground' },
    { type: 'holy_font', count: 1, placement: 'high_ground' },
    { type: 'statue', count: 4, placement: 'colonnade' },
    { type: 'brazier_pedestal', count: 2, placement: 'corner' },
  ],
  ocean: [
    { type: 'cargo_net', count: 2, placement: 'edge' },
    { type: 'barrel', count: 2, placement: 'clustered' },
    { type: 'crate', count: 2, placement: 'clustered' },
  ],
  island: [
    { type: 'beach_shack', count: 1, placement: 'north' },
    { type: 'shipwreck', count: 1, placement: 'edge' },
    { type: 'palm_tree', count: 4, placement: 'row_north' },
    { type: 'tiki_torch', count: 2, placement: 'avenue_flank' },
    { type: 'coral_reef', count: 2, placement: 'edge' },
  ],
  city: [
    { type: 'skyscraper', count: 4, placement: 'row_north' },
    { type: 'city_car', count: 4, placement: 'convoy' },
    { type: 'market_stall', count: 3, placement: 'sidewalk_row' },
    { type: 'newsstand', count: 2, placement: 'curbside' },
    { type: 'street_light', count: 4, placement: 'avenue_flank' },
    { type: 'concrete_barrier', count: 2, placement: 'barricade_line' },
  ],
  cyberpunk: [
    { type: 'arcology_spire', count: 4, placement: 'row_north' },
    { type: 'hover_car', count: 4, placement: 'line_ew' },
    { type: 'cyber_kiosk', count: 3, placement: 'sidewalk_row' },
    { type: 'holo_billboard', count: 2, placement: 'curbside' },
    { type: 'cyber_street_light', count: 4, placement: 'avenue_flank' },
    { type: 'energy_barrier', count: 2, placement: 'barricade_line' },
  ],
  steampunk: [
    { type: 'steam_boiler', count: 3, placement: 'row_north' },
    { type: 'coal_cart', count: 4, placement: 'line_ew' },
    { type: 'clockwork_kiosk', count: 3, placement: 'sidewalk_row' },
    { type: 'gas_lamp', count: 4, placement: 'avenue_flank' },
    { type: 'aether_coil', count: 2, placement: 'curbside' },
  ],
  sanguine: [
    { type: 'vampire_throne', count: 1, placement: 'high_ground' },
    { type: 'blood_fountain', count: 1, placement: 'center' },
    { type: 'gothic_candelabra', count: 4, placement: 'colonnade' },
    { type: 'coffin', count: 2, placement: 'row_north' },
  ],
  castle: [
    { type: 'royal_throne', count: 1, placement: 'high_ground' },
    { type: 'suit_of_armor', count: 4, placement: 'colonnade' },
    { type: 'heraldic_banner', count: 4, placement: 'edge' },
    { type: 'weapon_rack', count: 2, placement: 'edge' },
  ],
  sewer: [
    { type: 'sewer_pipe_junction', count: 2, placement: 'edge' },
    { type: 'sewer_valve', count: 2, placement: 'edge' },
    { type: 'sewer_grate', count: 3, placement: 'line_ew' },
    { type: 'sludge_barrel', count: 3, placement: 'clustered' },
  ],
  mountain: [
    { type: 'mountain_shrine', count: 1, placement: 'high_ground' },
    { type: 'mountain_peak_crag', count: 3, placement: 'row_north' },
    { type: 'alpine_pine', count: 4, placement: 'edge' },
    { type: 'snow_boulder', count: 3, placement: 'clustered' },
  ],
  plains: [
    { type: 'windmill', count: 1, placement: 'north' },
    { type: 'grain_silo', count: 1, placement: 'north' },
    { type: 'haystack', count: 3, placement: 'clustered' },
    { type: 'prairie_cart', count: 2, placement: 'line_ew' },
    { type: 'tree', count: 3, placement: 'corner' },
  ],
  dessert: [
    { type: 'frosting_fountain', count: 1, placement: 'center' },
    { type: 'candy_cane', count: 4, placement: 'avenue_flank' },
    { type: 'lollipop_tree', count: 4, placement: 'edge' },
    { type: 'gingerbread_wall', count: 3, placement: 'barricade_line' },
  ],
  desert: [
    { type: 'desert_oasis_well', count: 1, placement: 'center' },
    { type: 'desert_tent', count: 3, placement: 'market_row' },
    { type: 'sandstone_pillar', count: 2, placement: 'north' },
    { type: 'saguaro_cactus', count: 4, placement: 'edge' },
  ],
}

export const THEME_ALLOWED_OBSTACLES: Record<Theme, readonly ObstacleType[]> = {
  space: ['crystal', 'obelisk', 'pillar', 'archway', 'rock', 'rubble', 'stairs', 'sci_fi_console', 'warp_core', 'cryo_pod', 'conduit_pipe', 'airlock_door', 'stasis_obelisk', 'turret_emplacement', 'cannon', 'ship_railing', 'space_void', 'pit', 'wall', 'holo_command_table', 'server_mainframe', 'frozen_pillar', 'lightning_conduit'],
  astral: ['crystal', 'obelisk', 'pillar', 'archway', 'statue', 'rubble', 'stairs', 'sci_fi_console', 'warp_core', 'cryo_pod', 'conduit_pipe', 'stasis_obelisk', 'runic_monolith', 'celestial_orrery', 'space_void', 'pit', 'wall', 'arcane_circle', 'holo_command_table', 'server_mainframe', 'frozen_pillar', 'lightning_conduit'],
  abyssal: ['obelisk', 'stalagmite', 'rock', 'rubble', 'pit', 'bone_pile', 'pillar', 'barricade', 'stairs', 'magma_vent', 'obsidian_spire', 'lava_geyser', 'hellfire_pillar', 'soul_cage', 'iron_maiden', 'brazier_pedestal', 'sarcophagus', 'lava', 'wall', 'archway', 'gibbet_cage', 'arcane_circle', 'collapse_trap', 'statue_gargoyle_perch', 'treasure_hoard', 'banner_war_standard', 'explosive_barrel', 'oil_barrel', 'spike_grate', 'climbable_ladder', 'prison_bars', 'altar_lectern', 'planning_map_table'],
  volcano: ['stalagmite', 'rock', 'rubble', 'pit', 'crystal', 'obelisk', 'stairs', 'magma_vent', 'obsidian_spire', 'lava_geyser', 'hellfire_pillar', 'mine_cart', 'lava', 'wall', 'archway', 'pillar', 'sarcophagus', 'brazier_pedestal', 'blacksmith_anvil', 'gibbet_cage', 'collapse_trap', 'treasure_hoard', 'banner_war_standard', 'explosive_barrel', 'oil_barrel', 'spike_grate', 'climbable_ladder', 'prison_bars', 'planning_map_table', 'altar_lectern'],
  glacier: ['stalagmite', 'crystal', 'rock', 'rubble', 'stairs', 'water', 'ice_crevasse', 'frozen_relic', 'ice_throne', 'mammoth_ribcage', 'wall', 'archway', 'pillar', 'sarcophagus', 'brazier_pedestal', 'arcane_circle', 'collapse_trap', 'treasure_hoard', 'banner_war_standard', 'frozen_pillar', 'water_barrel', 'timber_post', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars'],
  cavern: ['stalagmite', 'crystal', 'rock', 'rubble', 'mushroom', 'glowing_spore_pod', 'mine_cart', 'bone_pile', 'water', 'pit', 'stairs', 'hollow_log', 'wall', 'archway', 'pillar', 'sarcophagus', 'brazier_pedestal', 'arcane_circle', 'ballista_turret', 'collapse_trap', 'crane_gantry', 'treasure_hoard', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'frozen_pillar', 'bramble_wall', 'spike_grate', 'climbable_ladder', 'timber_post', 'prison_bars', 'bed', 'wine_rack', 'potion_rack'],
  crypt: ['pillar', 'bone_pile', 'rubble', 'pit', 'statue', 'wall', 'archway', 'stairs', 'sarcophagus', 'bookshelf', 'obelisk', 'iron_maiden', 'gargoyle', 'chandelier_fallen', 'soul_cage', 'collapsed_column', 'brazier_pedestal', 'gibbet_cage', 'arcane_circle', 'collapse_trap', 'alchemist_workbench', 'statue_gargoyle_perch', 'treasure_hoard', 'barricade', 'explosive_barrel', 'oil_barrel', 'frozen_pillar', 'spike_grate', 'climbable_ladder', 'prison_bars', 'altar_lectern', 'study_desk', 'potion_rack', 'pew_bench', 'wardrobe'],
  temple: ['pillar', 'statue', 'archway', 'obelisk', 'rubble', 'stairs', 'sarcophagus', 'bookshelf', 'holy_font', 'brazier_pedestal', 'celestial_orrery', 'incense_burner', 'winged_reliquary', 'collapsed_column', 'wall', 'water', 'arcane_circle', 'collapse_trap', 'alchemist_workbench', 'statue_gargoyle_perch', 'treasure_hoard', 'barricade', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'frozen_pillar', 'lightning_conduit', 'spike_grate', 'climbable_ladder', 'pew_bench', 'altar_lectern', 'study_desk', 'potion_rack', 'wardrobe'],
  celestial: ['pillar', 'statue', 'archway', 'obelisk', 'crystal', 'stairs', 'holy_font', 'brazier_pedestal', 'celestial_orrery', 'incense_burner', 'winged_reliquary', 'wall', 'arcane_circle', 'holo_command_table', 'lightning_conduit', 'pew_bench', 'altar_lectern', 'study_desk'],
  sky: ['pillar', 'archway', 'obelisk', 'statue', 'crystal', 'stairs', 'ship_mast', 'ship_wheel', 'cannon', 'ship_railing', 'harpoon_ballista', 'wind_turbine_aeolian', 'celestial_orrery', 'winged_reliquary', 'airship_dock', 'cargo_net', 'barrel', 'crate', 'table', 'space_void', 'wall', 'ballista_turret', 'crane_gantry', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'frozen_pillar', 'lightning_conduit', 'climbable_ladder', 'timber_post', 'planning_map_table', 'bed', 'bar_counter'],
  ruins: ['archway', 'pillar', 'obelisk', 'rubble', 'rock', 'statue', 'stairs', 'crystal', 'bone_pile', 'bush', 'ancient_menhir', 'gargoyle', 'collapsed_column', 'runic_monolith', 'chandelier_fallen', 'ship_anchor', 'cannon', 'wall', 'sarcophagus', 'brazier_pedestal', 'holy_font', 'barricade', 'siege_catapult', 'wooden_watchtower', 'merchant_wagon', 'blacksmith_anvil', 'gibbet_cage', 'arcane_circle', 'ballista_turret', 'collapse_trap', 'alchemist_workbench', 'camp_tent_pavilion', 'statue_gargoyle_perch', 'treasure_hoard', 'banner_war_standard', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'frozen_pillar', 'bramble_wall', 'lightning_conduit', 'spike_grate', 'climbable_ladder', 'pew_bench', 'altar_lectern', 'prison_bars', 'planning_map_table', 'potion_rack', 'study_desk', 'wardrobe'],
  village: ['bush', 'tree', 'crate', 'barrel', 'table', 'barricade', 'tent', 'rock', 'stairs', 'cargo_net', 'market_stall', 'hay_bale', 'street_lantern', 'water_trough', 'weapon_rack', 'hearth_oven', 'bookshelf', 'wall', 'archway', 'pillar', 'split_rail_fence', 'ship_wheel', 'cannon', 'ship_mast', 'ship_railing', 'ship_anchor', 'windmill', 'grain_silo', 'water', 'wooden_watchtower', 'merchant_wagon', 'blacksmith_anvil', 'ballista_turret', 'alchemist_workbench', 'camp_tent_pavilion', 'crane_gantry', 'treasure_hoard', 'banner_war_standard', 'brazier_pedestal', 'gothic_candelabra', 'royal_throne', 'statue', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'bramble_wall', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars'],
  forest: ['tree', 'bush', 'rock', 'mushroom', 'tent', 'barricade', 'stairs', 'water', 'hollow_log', 'ancient_menhir', 'totem_pole', 'thorn_briar', 'ancient_root_arch', 'wall', 'archway', 'pillar', 'sarcophagus', 'brazier_pedestal', 'holy_font', 'rubble', 'table', 'barrel', 'crate', 'hearth_oven', 'bookshelf', 'weapon_rack', 'wooden_watchtower', 'merchant_wagon', 'arcane_circle', 'alchemist_workbench', 'camp_tent_pavilion', 'treasure_hoard', 'banner_war_standard', 'gothic_candelabra', 'royal_throne', 'statue', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'frozen_pillar', 'bramble_wall', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars'],
  swamp: ['tree', 'bush', 'rock', 'mushroom', 'bone_pile', 'rubble', 'pit', 'stairs', 'water', 'hollow_log', 'witch_cauldron', 'totem_pole', 'thorn_briar', 'ancient_root_arch', 'ship_anchor', 'cargo_net', 'wall', 'archway', 'pillar', 'sarcophagus', 'brazier_pedestal', 'holy_font', 'table', 'barrel', 'crate', 'hearth_oven', 'bookshelf', 'barricade', 'wooden_watchtower', 'merchant_wagon', 'gibbet_cage', 'arcane_circle', 'alchemist_workbench', 'camp_tent_pavilion', 'banner_war_standard', 'weapon_rack', 'gothic_candelabra', 'royal_throne', 'statue', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'frozen_pillar', 'bramble_wall', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'prison_bars'],
  tavern: ['table', 'barrel', 'crate', 'barricade', 'stairs', 'bookshelf', 'weapon_rack', 'hearth_oven', 'street_lantern', 'chandelier_fallen', 'ship_wheel', 'cargo_net', 'cannon', 'wall', 'archway', 'pillar', 'blacksmith_anvil', 'alchemist_workbench', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'training_dummy', 'gothic_candelabra', 'treasure_hoard'],
  ocean: ['shipwreck', 'coral_reef', 'ship_mast', 'ship_wheel', 'cannon', 'harpoon_ballista', 'ship_anchor', 'ship_railing', 'cargo_net', 'barrel', 'crate', 'table', 'stairs', 'water', 'driftwood', 'wall', 'archway', 'ballista_turret', 'crane_gantry', 'treasure_hoard', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'planning_map_table', 'wine_rack'],
  island: ['palm_tree', 'tiki_torch', 'tide_pool_rock', 'coral_reef', 'driftwood', 'beach_shack', 'shipwreck', 'totem_pole', 'bush', 'rock', 'water', 'barrel', 'crate', 'tent', 'table', 'barricade', 'stairs', 'cargo_net', 'ship_anchor', 'wall', 'archway', 'pillar', 'hearth_oven', 'bookshelf', 'weapon_rack', 'gothic_candelabra', 'alchemist_workbench', 'royal_throne', 'suit_of_armor', 'heraldic_banner', 'statue', 'obelisk', 'arcane_circle', 'market_stall', 'banner_war_standard', 'sarcophagus', 'brazier_pedestal', 'holy_font', 'wooden_watchtower', 'camp_tent_pavilion', 'treasure_hoard', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'bramble_wall', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars'],
  city: ['skyscraper', 'street_light', 'city_car', 'traffic_light', 'dumpster', 'fire_hydrant', 'bus_stop', 'concrete_barrier', 'neon_kiosk', 'metro_entrance', 'newsstand', 'phone_booth', 'market_stall', 'wall', 'pillar', 'archway', 'stairs', 'sci_fi_console', 'conduit_pipe', 'cyber_kiosk', 'med_pod', 'table', 'crate', 'barrel', 'water', 'siege_catapult', 'merchant_wagon', 'blacksmith_anvil', 'arcane_circle', 'ballista_turret', 'alchemist_workbench', 'crane_gantry', 'statue_gargoyle_perch', 'holo_command_table', 'server_mainframe', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'lightning_conduit', 'climbable_ladder', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'wine_rack', 'pew_bench', 'planning_map_table', 'prison_bars'],
  cyberpunk: ['arcology_spire', 'hover_car', 'holo_billboard', 'cyber_street_light', 'energy_barrier', 'cyber_kiosk', 'drone_pad', 'plasma_generator', 'vending_automat', 'med_pod', 'security_turret', 'market_stall', 'sci_fi_console', 'warp_core', 'cryo_pod', 'conduit_pipe', 'airlock_door', 'wall', 'pillar', 'archway', 'stairs', 'alchemist_workbench', 'crane_gantry', 'holo_command_table', 'server_mainframe', 'explosive_barrel', 'oil_barrel', 'lightning_conduit', 'spike_grate', 'climbable_ladder', 'bar_counter', 'bed', 'study_desk', 'prison_bars'],
  steampunk: ['steam_boiler', 'clockwork_gear', 'steam_pipe', 'gas_lamp', 'aether_coil', 'airship_dock', 'coal_cart', 'clockwork_kiosk', 'market_stall', 'conduit_pipe', 'sci_fi_console', 'cyber_kiosk', 'med_pod', 'cannon', 'harpoon_ballista', 'ship_wheel', 'ship_railing', 'barrel', 'crate', 'wall', 'pillar', 'archway', 'stairs', 'table', 'weapon_rack', 'hearth_oven', 'water', 'siege_catapult', 'blacksmith_anvil', 'ballista_turret', 'alchemist_workbench', 'crane_gantry', 'holo_command_table', 'server_mainframe', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'lightning_conduit', 'spike_grate', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'planning_map_table', 'prison_bars'],
  sanguine: ['vampire_throne', 'coffin', 'blood_fountain', 'gothic_candelabra', 'iron_portcullis', 'gothic_mirror', 'blood_chalice_pedestal', 'pillar', 'sarcophagus', 'statue', 'rubble', 'stairs', 'wall', 'archway', 'chandelier_fallen', 'bookshelf', 'table', 'brazier_pedestal', 'gibbet_cage', 'arcane_circle', 'collapse_trap', 'alchemist_workbench', 'statue_gargoyle_perch', 'treasure_hoard', 'banner_war_standard', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'spike_grate', 'climbable_ladder', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'altar_lectern', 'prison_bars'],
  castle: ['royal_throne', 'castle_turret', 'suit_of_armor', 'grand_chandelier', 'drawbridge_winch', 'heraldic_banner', 'castle_portcullis', 'weapon_rack', 'wall', 'pillar', 'archway', 'stairs', 'table', 'barrel', 'crate', 'bookshelf', 'hearth_oven', 'brazier_pedestal', 'sarcophagus', 'water', 'barricade', 'siege_catapult', 'wooden_watchtower', 'merchant_wagon', 'blacksmith_anvil', 'gibbet_cage', 'arcane_circle', 'ballista_turret', 'collapse_trap', 'alchemist_workbench', 'camp_tent_pavilion', 'statue_gargoyle_perch', 'treasure_hoard', 'banner_war_standard', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'lightning_conduit', 'spike_grate', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars'],
  sewer: ['sewer_pipe_junction', 'sewer_grate', 'sewer_valve', 'sludge_barrel', 'iron_ladder', 'drainage_culvert', 'conduit_pipe', 'rubble', 'water', 'pit', 'wall', 'archway', 'pillar', 'stairs', 'barricade', 'gibbet_cage', 'collapse_trap', 'alchemist_workbench', 'crane_gantry', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'lightning_conduit', 'spike_grate', 'climbable_ladder', 'prison_bars', 'timber_post', 'potion_rack'],
  mountain: ['mountain_peak_crag', 'mountain_cairn', 'rope_bridge', 'alpine_pine', 'snow_boulder', 'mountain_shrine', 'rock', 'rubble', 'stairs', 'pit', 'wall', 'archway', 'pillar', 'brazier_pedestal', 'sarcophagus', 'holy_font', 'hearth_oven', 'table', 'crate', 'barrel', 'bookshelf', 'weapon_rack', 'gothic_candelabra', 'alchemist_workbench', 'royal_throne', 'statue', 'water', 'barricade', 'siege_catapult', 'wooden_watchtower', 'merchant_wagon', 'ballista_turret', 'camp_tent_pavilion', 'treasure_hoard', 'banner_war_standard', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'frozen_pillar', 'bramble_wall', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars'],
  plains: ['windmill', 'haystack', 'hay_bale', 'split_rail_fence', 'scarecrow', 'prairie_cart', 'grain_silo', 'bush', 'tree', 'rock', 'barrel', 'crate', 'tent', 'stairs', 'wall', 'archway', 'pillar', 'table', 'hearth_oven', 'bookshelf', 'water_trough', 'weapon_rack', 'sarcophagus', 'brazier_pedestal', 'holy_font', 'gothic_candelabra', 'royal_throne', 'statue', 'water', 'siege_catapult', 'wooden_watchtower', 'merchant_wagon', 'blacksmith_anvil', 'ballista_turret', 'alchemist_workbench', 'camp_tent_pavilion', 'treasure_hoard', 'banner_war_standard', 'barricade', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'bramble_wall', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars'],
  dessert: ['giant_cupcake', 'candy_cane', 'gingerbread_wall', 'lollipop_tree', 'jellybean_cluster', 'frosting_fountain', 'table', 'stairs', 'wall', 'archway', 'pillar', 'bar_counter', 'bed', 'pew_bench', 'timber_post'],
  desert: ['saguaro_cactus', 'sandstone_pillar', 'sand_dune_crest', 'desert_oasis_well', 'desert_tent', 'sun_bleached_skull', 'rock', 'rubble', 'obelisk', 'stairs', 'wall', 'archway', 'pillar', 'sarcophagus', 'brazier_pedestal', 'holy_font', 'table', 'barrel', 'crate', 'bookshelf', 'hearth_oven', 'weapon_rack', 'alchemist_workbench', 'royal_throne', 'arcane_circle', 'gothic_candelabra', 'statue', 'water', 'palm_tree', 'barricade', 'merchant_wagon', 'collapse_trap', 'camp_tent_pavilion', 'treasure_hoard', 'banner_war_standard', 'explosive_barrel', 'oil_barrel', 'water_barrel', 'climbable_ladder', 'timber_post', 'bar_counter', 'bed', 'wardrobe', 'study_desk', 'potion_rack', 'wine_rack', 'pew_bench', 'planning_map_table', 'altar_lectern', 'training_dummy', 'prison_bars'],
}

const INTERIOR_PROP_FALLBACKS: Partial<Record<ObstacleType, ObstacleType[]>> = {
  table: ['alchemist_workbench', 'brazier_pedestal', 'holo_command_table', 'sci_fi_console', 'sarcophagus'],
  bookshelf: ['ancient_menhir', 'obelisk', 'runic_monolith', 'server_mainframe', 'sarcophagus', 'alchemist_workbench'],
  weapon_rack: ['barricade', 'blacksmith_anvil', 'brazier_pedestal', 'security_turret'],
  hearth_oven: ['brazier_pedestal', 'magma_vent', 'steam_boiler', 'alchemist_workbench'],
  royal_throne: ['ice_throne', 'obsidian_spire', 'statue', 'brazier_pedestal'],
  alchemist_workbench: ['arcane_circle', 'brazier_pedestal', 'sci_fi_console', 'steam_boiler'],
  barrel: ['treasure_hoard', 'barricade', 'rock', 'crate'],
  crate: ['treasure_hoard', 'barricade', 'rubble', 'barrel'],
  treasure_hoard: ['brazier_pedestal', 'crystal', 'alchemist_workbench'],
  banner_war_standard: ['pillar', 'obelisk', 'brazier_pedestal'],
  ballista_turret: ['cannon', 'security_turret', 'brazier_pedestal'],
  market_stall: ['cyber_kiosk', 'clockwork_kiosk', 'table'],
  hay_bale: ['crate', 'barrel', 'rock'],
  water_trough: ['holy_font', 'barrel', 'brazier_pedestal'],
  timber_post: ['pillar'],
  bar_counter: ['table', 'market_stall', 'sci_fi_console'],
  bed: ['table', 'med_pod', 'sarcophagus'],
  wardrobe: ['bookshelf', 'server_mainframe', 'obelisk'],
  study_desk: ['table', 'alchemist_workbench', 'sci_fi_console'],
  potion_rack: ['alchemist_workbench', 'bookshelf', 'crystal'],
  wine_rack: ['barrel', 'bookshelf', 'crate'],
  pew_bench: ['table', 'barricade'],
  planning_map_table: ['holo_command_table', 'table', 'alchemist_workbench'],
  altar_lectern: ['holy_font', 'bookshelf', 'brazier_pedestal'],
  training_dummy: ['weapon_rack', 'suit_of_armor', 'barricade'],
  prison_bars: ['iron_portcullis', 'gibbet_cage', 'barricade'],
}

function resolveThemeSafeObstacle(
  theme: Theme,
  desiredType: ObstacleType,
  rng: () => number = Math.random
): ObstacleType | null {
  const allowed = THEME_ALLOWED_OBSTACLES[theme]
  if (!allowed || allowed.length === 0 || allowed.includes(desiredType)) return desiredType
  for (const alt of INTERIOR_PROP_FALLBACKS[desiredType] ?? []) {
    if (allowed.includes(alt)) return alt
  }
  const thematic = toThematicObstacle(theme, desiredType, rng)
  if (allowed.includes(thematic)) return thematic
  const rubble = toThematicObstacle(theme, 'rubble', rng)
  return allowed.includes(rubble) ? rubble : null
}

export function toThematicObstacle(theme: Theme, preferred: ObstacleType, rng: () => number = Math.random): ObstacleType {
  const allowed = THEME_ALLOWED_OBSTACLES[theme]
  if (allowed && allowed.includes(preferred)) {
    return preferred
  }

  // Map disallowed obstacle to the closest theme-appropriate asset
  switch (theme) {
    case 'space':
      return preferred === 'bush' || preferred === 'tree' || preferred === 'mushroom'
        ? (rng() < 0.6 ? 'sci_fi_console' : 'conduit_pipe')
        : preferred === 'water'
          ? 'space_void'
          : preferred === 'table' || preferred === 'crate' || preferred === 'ship_anchor'
            ? 'sci_fi_console'
            : preferred === 'ship_wheel'
              ? 'sci_fi_console'
              : preferred === 'ship_mast' || preferred === 'warp_core'
                ? 'warp_core'
                : preferred === 'tent' || preferred === 'sarcophagus' || preferred === 'barrel' || preferred === 'cargo_net'
                  ? (rng() < 0.5 ? 'cryo_pod' : 'conduit_pipe')
                  : preferred === 'barricade'
                    ? 'airlock_door'
                    : 'ship_railing'

    case 'astral':
      return preferred === 'bush' || preferred === 'tree' || preferred === 'mushroom'
        ? (rng() < 0.6 ? 'crystal' : 'pillar')
        : preferred === 'water'
          ? 'space_void'
          : preferred === 'table' || preferred === 'crate'
            ? 'sci_fi_console'
            : (rng() < 0.5 ? 'obelisk' : 'archway')

    case 'abyssal':
      return preferred === 'bush' || preferred === 'tree' || preferred === 'mushroom'
        ? (rng() < 0.6 ? 'magma_vent' : 'obsidian_spire')
        : preferred === 'water'
          ? 'lava'
          : (rng() < 0.5 ? 'obelisk' : 'bone_pile')

    case 'volcano':
      return preferred === 'bush' || preferred === 'tree' || preferred === 'mushroom'
        ? (rng() < 0.6 ? 'magma_vent' : 'obsidian_spire')
        : preferred === 'water'
          ? 'lava'
          : 'rubble'

    case 'glacier':
      return preferred === 'bush' || preferred === 'tree' || preferred === 'mushroom'
        ? (rng() < 0.5 ? 'ice_crevasse' : 'frozen_relic')
        : 'rock'

    case 'cavern':
      return preferred === 'bush' || preferred === 'tree'
        ? (rng() < 0.5 ? 'stalagmite' : 'mushroom')
        : 'crystal'

    case 'crypt':
      return preferred === 'bush' || preferred === 'tree' || preferred === 'mushroom'
        ? (rng() < 0.6 ? 'pillar' : 'rubble')
        : preferred === 'statue'
          ? (rng() < 0.5 ? 'statue' : 'gargoyle')
          : 'bone_pile'

    case 'temple':
    case 'celestial':
      return preferred === 'bush' || preferred === 'tree' || preferred === 'mushroom'
        ? (rng() < 0.5 ? 'holy_font' : 'brazier_pedestal')
        : 'archway'

    case 'sky':
      return preferred === 'bush' || preferred === 'tree' || preferred === 'mushroom'
        ? (rng() < 0.5 ? 'pillar' : 'archway')
        : 'crystal'

    case 'ruins':
      return preferred === 'tree' ? (rng() < 0.5 ? 'ancient_menhir' : 'pillar') : 'rubble'

    case 'tavern':
      return 'barrel'

    case 'ocean':
      return preferred === 'tree' || preferred === 'bush' || preferred === 'mushroom'
        ? (rng() < 0.55 ? 'barrel' : 'cargo_net')
        : preferred === 'stalagmite' || preferred === 'rock' || preferred === 'rubble'
          ? (rng() < 0.5 ? 'coral_reef' : 'shipwreck')
          : preferred === 'statue' || preferred === 'pillar'
            ? (rng() < 0.5 ? 'barrel' : 'crate')
            : 'ship_railing'

    case 'island':
      return preferred === 'tree'
        ? 'palm_tree'
        : preferred === 'wall' || preferred === 'archway' || preferred === 'pillar' || preferred === 'table' || preferred === 'bookshelf' || preferred === 'hearth_oven' || preferred === 'weapon_rack' || preferred === 'brazier_pedestal'
          ? preferred
          : preferred === 'stalagmite' || preferred === 'crystal'
            ? (rng() < 0.6 ? 'coral_reef' : 'driftwood')
            : preferred === 'rubble'
              ? (rng() < 0.5 ? 'driftwood' : 'rock')
              : 'palm_tree'

    case 'city':
      return preferred === 'tree' || preferred === 'palm_tree' || preferred === 'skyscraper'
        ? (rng() < 0.65 ? 'skyscraper' : 'concrete_barrier')
        : preferred === 'bush' || preferred === 'mushroom' || preferred === 'rubble' || preferred === 'bone_pile' || preferred === 'driftwood'
          ? (rng() < 0.55 ? 'fire_hydrant' : 'concrete_barrier')
          : preferred === 'rock' || preferred === 'stalagmite' || preferred === 'barricade'
            ? (rng() < 0.5 ? 'city_car' : 'concrete_barrier')
            : preferred === 'crate' || preferred === 'barrel' || preferred === 'sarcophagus'
              ? (rng() < 0.6 ? 'dumpster' : 'city_car')
              : preferred === 'table' || preferred === 'tent' || preferred === 'beach_shack'
                ? 'bus_stop'
                : preferred === 'statue' || preferred === 'obelisk' || preferred === 'crystal' || preferred === 'bookshelf'
                  ? 'neon_kiosk'
                  : 'street_light'

    case 'cyberpunk':
      return preferred === 'tree' || preferred === 'palm_tree' || preferred === 'skyscraper'
        ? (rng() < 0.65 ? 'arcology_spire' : 'holo_billboard')
        : preferred === 'bush' || preferred === 'mushroom' || preferred === 'rubble' || preferred === 'bone_pile' || preferred === 'driftwood' || preferred === 'fire_hydrant'
          ? (rng() < 0.55 ? 'drone_pad' : 'energy_barrier')
          : preferred === 'rock' || preferred === 'stalagmite' || preferred === 'barricade' || preferred === 'concrete_barrier' || preferred === 'city_car'
            ? (rng() < 0.55 ? 'hover_car' : 'energy_barrier')
            : preferred === 'crate' || preferred === 'barrel' || preferred === 'sarcophagus' || preferred === 'dumpster'
              ? (rng() < 0.55 ? 'plasma_generator' : 'hover_car')
              : preferred === 'table' || preferred === 'tent' || preferred === 'beach_shack' || preferred === 'bus_stop'
                ? 'cyber_kiosk'
                : preferred === 'statue' || preferred === 'obelisk' || preferred === 'crystal' || preferred === 'bookshelf' || preferred === 'neon_kiosk'
                  ? 'holo_billboard'
                  : 'cyber_street_light'

    case 'steampunk':
      return preferred === 'tree' || preferred === 'palm_tree' || preferred === 'skyscraper' || preferred === 'arcology_spire'
        ? (rng() < 0.6 ? 'steam_boiler' : rng() < 0.85 ? 'clockwork_gear' : 'steam_pipe')
        : preferred === 'bush' || preferred === 'mushroom' || preferred === 'rubble' || preferred === 'bone_pile' || preferred === 'driftwood'
          ? (rng() < 0.6 ? 'steam_pipe' : 'coal_cart')
          : preferred === 'rock' || preferred === 'stalagmite' || preferred === 'barricade' || preferred === 'city_car' || preferred === 'hover_car'
            ? (rng() < 0.55 ? 'coal_cart' : 'clockwork_gear')
            : preferred === 'crate' || preferred === 'barrel' || preferred === 'sarcophagus' || preferred === 'dumpster'
              ? (rng() < 0.55 ? 'steam_boiler' : 'aether_coil')
              : preferred === 'table' || preferred === 'tent' || preferred === 'beach_shack' || preferred === 'bus_stop'
                ? 'clockwork_kiosk'
                : preferred === 'statue' || preferred === 'obelisk' || preferred === 'crystal' || preferred === 'bookshelf'
                  ? (rng() < 0.5 ? 'clockwork_gear' : 'aether_coil')
                  : 'gas_lamp'

    case 'sanguine':
      return preferred === 'tree' || preferred === 'pillar'
        ? (rng() < 0.5 ? 'pillar' : 'iron_portcullis')
        : preferred === 'statue' || preferred === 'obelisk'
          ? (rng() < 0.5 ? 'vampire_throne' : 'blood_fountain')
          : preferred === 'crate' || preferred === 'sarcophagus'
            ? 'coffin'
            : preferred === 'table' || preferred === 'barrel'
              ? 'blood_chalice_pedestal'
              : preferred === 'bookshelf' || preferred === 'crystal'
                ? 'gothic_mirror'
                : 'gothic_candelabra'

    case 'castle':
      return preferred === 'tree' || preferred === 'pillar' || preferred === 'wall'
        ? (rng() < 0.45 ? 'castle_turret' : 'castle_portcullis')
        : preferred === 'statue' || preferred === 'obelisk'
          ? (rng() < 0.55 ? 'suit_of_armor' : 'royal_throne')
          : preferred === 'barrel' || preferred === 'crate'
            ? 'weapon_rack'
            : preferred === 'table'
              ? 'drawbridge_winch'
              : preferred === 'bush' || preferred === 'rock'
                ? 'heraldic_banner'
                : 'grand_chandelier'

    case 'sewer':
      return preferred === 'tree' || preferred === 'pillar' || preferred === 'wall'
        ? (rng() < 0.5 ? 'sewer_pipe_junction' : 'drainage_culvert')
        : preferred === 'crate' || preferred === 'barrel'
          ? 'sludge_barrel'
          : preferred === 'table' || preferred === 'stairs'
            ? 'iron_ladder'
            : preferred === 'bush' || preferred === 'mushroom' || preferred === 'rubble'
              ? (rng() < 0.5 ? 'sewer_grate' : 'rubble')
              : 'sewer_valve'

    case 'mountain':
      return preferred === 'tree'
        ? 'alpine_pine'
        : preferred === 'rock'
          ? (rng() < 0.5 ? 'mountain_peak_crag' : 'snow_boulder')
          : preferred === 'statue' || preferred === 'obelisk'
            ? (rng() < 0.5 ? 'mountain_shrine' : 'mountain_cairn')
            : preferred === 'barricade' || preferred === 'table'
              ? 'rope_bridge'
              : 'mountain_cairn'

    case 'plains':
      return preferred === 'tree'
        ? (rng() < 0.7 ? 'tree' : 'bush')
        : preferred === 'pillar'
          ? 'rock'
          : preferred === 'barricade'
            ? 'split_rail_fence'
            : preferred === 'crate' || preferred === 'barrel'
              ? 'haystack'
              : preferred === 'statue' || preferred === 'obelisk'
                ? 'scarecrow'
                : preferred === 'table'
                  ? 'prairie_cart'
                  : 'bush'

    case 'dessert':
      return preferred === 'tree'
        ? (rng() < 0.5 ? 'lollipop_tree' : 'candy_cane')
        : preferred === 'wall' || preferred === 'pillar'
          ? 'gingerbread_wall'
          : preferred === 'rock' || preferred === 'bush'
            ? (rng() < 0.5 ? 'giant_cupcake' : 'jellybean_cluster')
            : preferred === 'statue' || preferred === 'obelisk'
              ? 'frosting_fountain'
              : 'candy_cane'

    case 'desert':
      return preferred === 'tree'
        ? 'saguaro_cactus'
        : preferred === 'pillar' || preferred === 'obelisk' || preferred === 'statue'
          ? 'sandstone_pillar'
          : preferred === 'rock' || preferred === 'rubble'
            ? (rng() < 0.5 ? 'sand_dune_crest' : 'sun_bleached_skull')
            : preferred === 'barrel' || preferred === 'table'
              ? 'desert_oasis_well'
              : 'desert_tent'

    default:
      return preferred === 'crystal' || preferred === 'obelisk' ? 'rock' : 'tree'
  }
}


const THEME_INTERACTABLES: Record<Theme, SceneSpec['interactables']> = {
  crypt: [
    { type: 'chest', name: 'Iron-bound Sarcophagus Chest', description: 'A heavy chest bound in rusted iron, carved with weeping faces.', placement: 'edge', state: 'locked' },
    { type: 'altar', name: 'Altar of Ash', description: 'Grey ash drifts upward from its surface, defying gravity.', placement: 'center' },
    { type: 'lever', name: 'Corroded Lever', description: 'A lever set into the wall, crusted with verdigris.', placement: 'edge' },
  ],
  temple: [
    { type: 'altar', name: 'Sunstone Altar', description: 'An altar of golden stone, warm to the touch.', placement: 'center' },
    { type: 'bookstand', name: 'Gilded Lectern', description: 'Holds an enormous book chained shut.', placement: 'edge' },
    { type: 'brazier', name: 'Eternal Brazier', description: 'A brazier of white flame that gives no heat.', placement: 'corner', state: 'lit' },
  ],
  tavern: [
    { type: 'chest', name: 'Innkeeper\'s Strongbox', description: 'A squat strongbox behind the bar.', placement: 'corner', state: 'locked' },
    { type: 'bookstand', name: 'Barkeeper\'s Ledger', description: 'A stained oak ledger tracking room tabs, caravan manifests, and hurried margin warnings.', placement: 'edge' },
    { type: 'sign', name: 'Notice Board', description: 'Bounties, rumours and a crude drawing of a tentacled thing.', placement: 'edge' },
  ],
  cavern: [
    { type: 'corpse', name: 'Fallen Prospector', description: 'A long-dead miner still clutching a satchel.', placement: 'random' },
    { type: 'chest', name: 'Smuggler\'s Cache', description: 'A crate wedged between stalagmites.', placement: 'corner' },
    { type: 'portal', name: 'Shimmering Fissure', description: 'A crack in the rock leaking violet light.', placement: 'edge', state: 'inactive' },
  ],
  forest: [
    { type: 'campfire', name: 'Abandoned Campfire', description: 'Still-warm embers. Someone left in a hurry.', placement: 'center', state: 'lit' },
    { type: 'corpse', name: 'Ambushed Courier', description: 'A courier in torn livery, satchel missing.', placement: 'random' },
    { type: 'well', name: 'Overgrown Shrine Well', description: 'An old well swallowed by roots. Something glints at the bottom.', placement: 'random' },
  ],
  village: [
    { type: 'well', name: 'Village Well', description: 'The heart of the village. Coins glimmer below.', placement: 'center' },
    { type: 'sign', name: 'Town Crier\'s Board', description: 'Notices about missing livestock and stranger things.', placement: 'edge' },
    { type: 'chest', name: 'Merchant\'s Cart', description: 'A cart loaded with goods under a tarp.', placement: 'random' },
  ],
  swamp: [
    { type: 'altar', name: 'Moss-choked Idol', description: 'A frog-headed idol leering from the reeds.', placement: 'center' },
    { type: 'corpse', name: 'Drowned Villager', description: 'Pale, bloated, and wearing a Hollow Star pendant.', placement: 'random' },
    { type: 'chest', name: 'Sunken Coffer', description: 'Half-submerged in black mud.', placement: 'edge' },
  ],
  ruins: [
    { type: 'portal', name: 'Broken Waygate', description: 'A ring of standing stones humming faintly.', placement: 'center', state: 'inactive' },
    { type: 'chest', name: 'Collapsed Reliquary', description: 'A stone box beneath fallen masonry.', placement: 'edge' },
    { type: 'bookstand', name: 'Weathered Obelisk', description: 'Carved with a language that seems to rearrange itself.', placement: 'random' },
  ],
  volcano: [
    { type: 'altar', name: 'Molten Obsidian Dais', description: 'A slab of obsidian veined with pulsing orange magma.', placement: 'center' },
    { type: 'brazier', name: 'Sulfur Basin', description: 'A basin spitting blue and yellow flames.', placement: 'corner', state: 'lit' },
    { type: 'chest', name: 'Fire-Forged Chest', description: 'A chest of blackened iron impervious to flame.', placement: 'edge' },
  ],
  glacier: [
    { type: 'corpse', name: 'Frozen Explorer', description: 'Preserved perfectly inside a block of glacial ice.', placement: 'random' },
    { type: 'portal', name: 'Frostgate Arch', description: 'A ring of rime-covered stones emitting frigid mist.', placement: 'center', state: 'inactive' },
    { type: 'chest', name: 'Rime-crusted Coffer', description: 'Locked tight by thick crystalline frost.', placement: 'corner', state: 'locked' },
  ],
  astral: [
    { type: 'portal', name: 'Celestial Nexus', description: 'A swirling rift displaying distant nebulae.', placement: 'center', state: 'active' },
    { type: 'bookstand', name: 'Starlight Astrolabe', description: 'Brass rings rotating smoothly on their own.', placement: 'edge' },
    { type: 'altar', name: 'Voidstone Pedestal', description: 'A pedestal that reflects no light, absorbing nearby color.', placement: 'random' },
  ],
  sky: [
    { type: 'altar', name: 'Altar of the Cloud Sovereign', description: 'A floating pedestal of white marble carved with feather plumes and gilded runes.', placement: 'center' },
    { type: 'chest', name: 'Celestial Sky-Chest', description: 'A polished chest forged of sun-gold and mother-of-pearl.', placement: 'edge', state: 'locked' },
    { type: 'portal', name: 'Zephyr Slipstream Arch', description: 'A ring of floating ivory stones whipping with aerial wind currents.', placement: 'edge', state: 'inactive' },
  ],
  abyssal: [
    { type: 'altar', name: 'Bloodstone Demon Altar', description: 'An altar of black obsidian dripping with unquenched abyssal fire.', placement: 'center' },
    { type: 'chest', name: 'Brimstone Strongbox', description: 'A heavy iron box wrapped in barbed chains and smoking with sulfur.', placement: 'corner', state: 'locked' },
    { type: 'brazier', name: 'Netherfire Cauldron', description: 'A cauldron of bubbling green hellfire that illuminates the shadows.', placement: 'corner', state: 'lit' },
  ],
  space: [
    { type: 'portal', name: 'Cosmic Warp Gateway', description: 'A ring of zero-gravity star fragments orbiting an event horizon.', placement: 'center', state: 'inactive' },
    { type: 'chest', name: 'Starmetal Reliquary', description: 'An ancient container etched with celestial star charts.', placement: 'edge', state: 'locked' },
    { type: 'altar', name: 'Singularity Crystal Core', description: 'A levitating dark crystal pedestal pulsing with gravitational distortion waves.', placement: 'corner' },
  ],
  celestial: [
    { type: 'altar', name: 'Empyrean Sun Altar', description: 'A radiant dais of white marble pulsing with warm golden light.', placement: 'center' },
    { type: 'chest', name: 'Gilded Seraph Reliquary', description: 'A sacred golden coffer sealed with solar runes.', placement: 'corner', state: 'locked' },
    { type: 'brazier', name: 'Font of Radiant Grace', description: 'A basin of sacred solar light that purifies darkness.', placement: 'edge', state: 'lit' },
  ],
  ocean: [
    { type: 'chest', name: "Sunken Buccaneer's Coffer", description: 'A brass-bound nautical sea chest encrusted with barnacles and dried sea salt.', placement: 'edge', state: 'locked' },
    { type: 'altar', name: 'Leviathan Tide Stone', description: 'A massive carved oceanic obelisk resonating with the ebb and flow of ancient abyssal currents.', placement: 'center' },
    { type: 'corpse', name: 'Marooned Navigator', description: 'The skeletal remains of a shipwrecked captain clutching a bronze sextant and sea chart.', placement: 'random' },
  ],
  island: [
    { type: 'chest', name: 'Castaway Treasure Cache', description: 'A weather-beaten wooden crate half-buried in the white sands and tropical shells.', placement: 'corner', state: 'locked' },
    { type: 'campfire', name: 'Castaway Palm Hearth', description: 'A smoking driftwood fire surrounded by smooth volcanic beach stones and dried coconut husks.', placement: 'center', state: 'lit' },
    { type: 'well', name: 'Freshwater Lagoon Spring', description: 'A natural freshwater oasis ringed by flowering beach hibiscus and palm ferns.', placement: 'edge' },
  ],
  city: [
    { type: 'chest', name: 'Armored Bank Transit Vault', description: 'A reinforced steel armored-car dropbox with an electronic keypad and heavy titanium bolts.', placement: 'edge', state: 'locked' },
    { type: 'portal', name: 'Metro Subway Express Gate', description: 'An illuminated underground rapid-transit turnstile descending toward the humming rail tunnels.', placement: 'edge', state: 'inactive' },
    { type: 'sign', name: 'Digital City Directory Kiosk', description: 'A backlit touchscreen municipal transit map broadcasting emergency civil alerts across the avenues.', placement: 'center' },
  ],
  cyberpunk: [
    { type: 'chest', name: 'Encrypted Megacorp Datavault', description: 'A biometric carbon-alloy lockbox pulsing with neon security firewalls and quantum encryption.', placement: 'edge', state: 'locked' },
    { type: 'portal', name: 'Mag-Lev Skytrain Tele-Node', description: 'A high-voltage transit portal humming with cyan tachyon rails and holographic destination glyphs.', placement: 'center', state: 'active' },
    { type: 'altar', name: 'Neural Net Mainframe Terminal', description: 'A sleek cybernetic interface console projecting cascading streams of neon matrix telemetry.', placement: 'corner' },
  ],
  steampunk: [
    { type: 'chest', name: 'Brass Combination Safe', description: 'A heavy riveted bronze-and-iron strongbox fitted with interlocking clockwork tumblers and pressure seals.', placement: 'edge', state: 'locked' },
    { type: 'lever', name: 'Master Steam Pressure Valve', description: 'A polished brass wheel-valve regulating superheated steam through the foundry mains.', placement: 'center' },
    { type: 'bookstand', name: 'Grand Artificer Blueprints', description: 'An angled mahogany drafting table covered in vellum schematics, brass calipers, and aether-coil formulas.', placement: 'corner' },
  ],
  sanguine: [
    { type: 'altar', name: 'Altar of Crimson Sanguis', description: 'A dark marble altar weeping glowing crimson blood into carved runes.', placement: 'center' },
    { type: 'chest', name: 'Vampire Count\'s Velvet Coffer', description: 'A casket of blackened silver lined with blood-red silk and sealed with a bat crest.', placement: 'corner', state: 'locked' },
    { type: 'brazier', name: 'Sanguine Candelabrum', description: 'Gothic wrought-iron candelabra burning with blood-tinted fire.', placement: 'edge', state: 'lit' },
  ],
  castle: [
    { type: 'chest', name: 'Royal Armory Strongbox', description: 'A heavy iron-banded treasury chest embossed with the royal heraldic crest.', placement: 'edge', state: 'locked' },
    { type: 'altar', name: 'High King\'s Dais', description: 'A raised stone dais upon which the sovereign royal throne rests.', placement: 'center' },
    { type: 'lever', name: 'Portcullis Iron Lever', description: 'A heavy forged lever that operates the fortress drawbridge and iron portcullis gates.', placement: 'edge' },
  ],
  sewer: [
    { type: 'chest', name: 'Smuggler\'s Sunken Lockbox', description: 'A rusted waterproof lockbox wedged behind slime-encrusted drainage pipes.', placement: 'corner', state: 'locked' },
    { type: 'lever', name: 'Floodgate Sluice Valve', description: 'A massive iron wheel regulating wastewater flow through the central aqueduct channels.', placement: 'edge' },
    { type: 'corpse', name: 'Fallen Sewer Scavenger', description: 'A drowned rogue clutching an antique sewer map and brass skeleton keys.', placement: 'random' },
  ],
  mountain: [
    { type: 'altar', name: 'Summit Shrine of the North Wind', description: 'An ancient alpine altar etched with eagle feathers and storm runes.', placement: 'center' },
    { type: 'chest', name: 'Mountaineer\'s Supply Cache', description: 'A sealed leather-wrapped pack anchored to the granite rock face with iron pitons.', placement: 'edge' },
    { type: 'sign', name: 'High Pass Trail Marker', description: 'A weathered wooden signpost warning of treacherous crevasses and avalanches ahead.', placement: 'edge' },
  ],
  plains: [
    { type: 'well', name: 'Prairieland Artesian Well', description: 'A stone well with an oak bucket offering cool, clear groundwater to weary travelers.', placement: 'center' },
    { type: 'chest', name: 'Harvest Wagon Chest', description: 'A sturdy farm chest tucked beneath a weather-worn canvas tarpaulin.', placement: 'edge' },
    { type: 'sign', name: 'Crossroads Boundary Post', description: 'A carved cedar post pointing toward neighboring pastures, mills, and frontier trade routes.', placement: 'edge' },
  ],
  dessert: [
    { type: 'chest', name: 'Frosted Confection Chest', description: 'A treasure chest sculpted of spun sugar and hard-candy crystals with a wafer lock.', placement: 'edge', state: 'locked' },
    { type: 'altar', name: 'Royal Sugar Altar', description: 'A towering dais of layered sponge cake, butter frosting, and shimmering spun sugar.', placement: 'center' },
    { type: 'campfire', name: 'Marshmallow Fire Pit', description: 'A cozy campfire surrounded by toasted marshmallow seats and wafer benches.', placement: 'corner', state: 'lit' },
  ],
  desert: [
    { type: 'well', name: 'Oasis Well of Living Waters', description: 'A limestone well surrounded by date palms, offering cool water beneath the desert sun.', placement: 'center' },
    { type: 'chest', name: 'Sunken Pharaoh\'s Reliquary', description: 'A carved sandstone chest inscribed with ancient hieroglyphs and scarab seals.', placement: 'edge', state: 'locked' },
    { type: 'corpse', name: 'Sun-Bleached Nomad', description: 'A desert traveler preserved by dry sands, holding an ornate brass compass.', placement: 'random' },
  ],
}

const SIZE_DIMS: Record<SceneSpec['size'], [number, number]> = {
  small: [16, 18],
  medium: [22, 24],
  large: [28, 30],
  huge: [34, 36],
}

// ─────────────────────────────────────────── Spec helpers

const pick = <T>(rng: Rng, arr: T[]): T => arr[Math.floor(rng() * arr.length)]
const randInt = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1))

export function isPeacefulTheme(theme: Theme): boolean {
  return theme === 'tavern' || theme === 'village'
}

/** Validates and normalizes an arbitrary theme string against supported THEMES. */
export function resolveValidTheme(raw: unknown): Theme | undefined {
  if (typeof raw !== 'string') return undefined
  const normalized = raw.toLowerCase().trim() as Theme
  return THEMES.includes(normalized) ? normalized : undefined
}

const THEME_DETECTION_RULES: Array<{
  theme: Theme
  patterns: Array<{ regex: RegExp; weight: number }>
}> = [
    {
      theme: 'tavern',
      patterns: [
        { regex: /\b(tavern|inn|pub|alehouse|taproom|barkeep|innkeeper|tankard|flagon|mug of ale)\b/gi, weight: 4 },
        { regex: /\b(hearth|drinking|spiced cider|corner booth)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'sanguine',
      patterns: [
        { regex: /\b(sanguine|vampir(e|ic|es)?|dracula|nosferatu|strigoi|blood\s*(court|spire|font|keep|moon|countess)|crimson\s*(court|keep|manor|hall|masquerade)|gothic\s*(manor|castle|spire))\b/gi, weight: 4 },
        { regex: /\b(crimson feast|velvet-draped coffins|vampiric)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'castle',
      patterns: [
        { regex: /\b(castle|fortress|keep|battlements|ramparts|drawbridge|throne\s*room|royal\s*court|palace|stronghold|high\s*bailey)\b/gi, weight: 4 },
        { regex: /\b(citadel|bastion|king['’]?s?\s*(?:coronation|guard|magistrate)|royal\s*(?:armory|family|guard|spymaster|treasury))\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'sewer',
      patterns: [
        { regex: /\b(sewer(s)?|sewage|aqueduct(s)?|sludge|culvert(s)?|effluent|cesspool|under-sewer|undersewer|slime-cistern|cistern(s)?)\b/gi, weight: 4 },
        { regex: /\b(drainage|floodgate|sluice|sewerage)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'mountain',
      patterns: [
        { regex: /\b(mountain(s|top)?|alpine|crag(s)?|summit|precipice|mountain\s*pass|avalanche)\b/gi, weight: 4 },
        { regex: /\b(peak(s)?|ridge(line)?|cliff(s)?|highland(s)?|scree|cairns?|goat trail)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'plains',
      patterns: [
        { regex: /\b(plain(s)?|grassland(s)?|prairie|steppe|savanna(h)?|pasture|meadow(s)?|farmland|homestead|windmill)\b/gi, weight: 4 },
        { regex: /\b(field(s)?|wheat|granary|grainmaster)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'dessert',
      patterns: [
        { regex: /\b(dessert(s)?|candyland|candy|confection(ery)?|gingerbread|sugar\s*(spires|plains)|frosting|cupcake(s)?|lollipop(s)?)\b/gi, weight: 4 },
        { regex: /\b(pastry|marshmallow|wafer|bonbon(s)?|peppermint)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'desert',
      patterns: [
        { regex: /\b(desert(s)?|sand\s*dunes?|dune(s)?|sahara|oasis|sandstorm|arid|sandstone\s*(ruins?|pyramid|sanctum)?|pyramid(s)?|cact(us|i)|badlands?)\b/gi, weight: 4 },
        { regex: /\b(mirage|salt wastes|salt basin|nomad(s|ic)?)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'steampunk',
      patterns: [
        { regex: /\b(steampunk|clockwork|brass\s*(city|boiler|citadel|gearworks|clocktower)|steam\s*(boiler|powered|mains|citadel)|steam-powered|airship|dirigible|zeppelin|cogwheel|gearworks|aetherworks|gaslamp|aether-airship)\b/gi, weight: 4 },
        { regex: /\b(victorian|automaton(s)?|foundry|locomotive|boiler|aether-dynamo|riveted brass)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'cyberpunk',
      patterns: [
        { regex: /\b(cyberpunk|futuristic\s*city|future\s*city|cyber\s*city|neon\s*city|megacity|mega-city|arcology|hover\s*car|hovercar|holo(gram|graphic)?|synthwave|dystopian?\s*(city|future)?|cybernetic|megacorp|night\s*city|neo-\w+|distillation\s*syndicate|asset\s*seizure)\b/gi, weight: 4 },
        { regex: /\b(corporate|corporation|magnates?|cartel|syndicate|lower\s*wards?|blood-distillation|shredder|biotech|netrunner|sub-?routine|neural(?:\s*splinter|\s*net)?|black-ops|cyber-?clinic|mainframe|encrypt(ed|ion)|chrome|implant|android|cyborg|neon)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'city',
      patterns: [
        { regex: /\b(modern\s*city|metropolis|downtown|skyscraper(s)?|city\s*(block|street|watch)|high-rise|police\s*cruiser|subway|metro\s*(station|plaza|central)?|tax\s*bureau|grand\s*bank)\b/gi, weight: 4 },
        { regex: /\b(urban|asphalt|crosswalk|sidewalk|traffic\s*light|boulevard|avenue|taxi|bus\s*stop|dumpster|precinct|detective|municipal|bureau|whistleblow(?:er|ing)|courthouse|chancellor|payroll|citywide|blackout|alleyway|alley)\b/gi, weight: 2 },
        { regex: /\b(auditor|desk|promotion|evidence|ledger)\b/gi, weight: 1 },
      ],
    },
    {
      theme: 'village',
      patterns: [
        { regex: /\b(village|hamlet|market\s*square|villagers|town\s*crier|oakhaven|oakhollow|duskhaven)\b/gi, weight: 4 },
        { regex: /\b(town|townsfolk|cottage(s)?|settlement|palisade)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'space',
      patterns: [
        { regex: /\b(deep\s*space|outer\s*space|spaceship|space\s*ship|starship|star\s*cruiser|star-cruiser|dreadnought|void\s*ship|orbit(al)?|galaxy|galactic|nebula|star\s*system|spelljammer|interstellar|asteroid(s)?|zero-gravity)\b/gi, weight: 4 },
        { regex: /\b(space|vacuum|reactor|stasis|airlock|plasma|hyperdrive|deflector)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'ocean',
      patterns: [
        { regex: /\b(ocean|high\s*seas|deep\s*sea|nautical|maritime|galleon|flagship|ship\s*deck|pirate\s*ship|sahuagin|kraken|leviathan|buccaneer|corsair)\b/gi, weight: 4 },
        { regex: /\b(seas?|waters|pirate(s)?|sails?|naval|coral\s*reef|tide\s*pool|gun\s*deck|harbor)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'island',
      patterns: [
        { regex: /\b(island(s)?|isle(s)?|tropical|lagoon(s)?|atoll|castaway|palm\s*tree(s)?|beach(es)?|coral\s*atoll)\b/gi, weight: 4 },
        { regex: /\b(coast(al)?|shore(line)?|cove|palm(s)?|hibiscus|sea\s*cliff)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'forest',
      patterns: [
        { regex: /\b(forest|woodland|deep\s*woods|whispering\s*woods|pine\s*trees?|camp\s*in\s*the\s*woods|thornwood|greenwood)\b/gi, weight: 4 },
        { regex: /\b(woods|trees?|grove|thicket|wilderness|pines?|ranger|elder-oak|lumberjacks?)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'cavern',
      patterns: [
        { regex: /\b(cavern(s)?|grotto|stalagmite(s)?|crystal\s*grotto|underground\s*spring|subterranean|mining\s*tunnel(s)?)\b/gi, weight: 4 },
        { regex: /\b(cave(s)?|prospector|miners?|crevice(s)?|obsidian\s*highway|drake(s)?)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'crypt',
      patterns: [
        { regex: /\b(crypt(s)?|catacomb(s)?|sepulcher|mausoleum|sarcophag(us|i)|graveyard|tomb\s*robbers?|burial\s*(crown|vault))\b/gi, weight: 4 },
        { regex: /\b(tomb(s)?|undead|ghoul(s)?|skeletal|skeleton(s)?|lich)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'temple',
      patterns: [
        { regex: /\b(temple|shrine|cathedral|monastery|abbey|sunstone\s*temple|holy\s*dais)\b/gi, weight: 4 },
        { regex: /\b(sanctuary|sanctum|altar|dais|chrono|acolyte(s)?|liturgy|cathedral\s*gates)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'swamp',
      patterns: [
        { regex: /\b(swamp|marsh(es)?|bog(s)?|mire|wetland(s)?|fen|slough|quagmire|marsh\s*witch|grey\s*hollow)\b/gi, weight: 4 },
        { regex: /\b(mangrove|reeds|corpse-candles|bog-leeches)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'ruins',
      patterns: [
        { regex: /\b(ruin(s)?|waygate|triumphal\s*arch|colosseum|ancient\s*ruins?|collapsed\s*arch|fallen\s*empire)\b/gi, weight: 4 },
        { regex: /\b(rubble|obelisk|relic\s*antiquarian|waygate\s*runes|shattered\s*arch)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'volcano',
      patterns: [
        { regex: /\b(volcan(o|ic|oes)?|vulcan(o|ic|oes)?|magma(tic)?|lava|caldera|molten)\b/gi, weight: 4 },
        { regex: /\b(infernal|ashfall|obsidian\s*(dais|bridges?)|fissure|embers?|crater|sulfur)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'glacier',
      patterns: [
        { regex: /\b(glacier|glacial|permafrost|frost\s*giant(s)?|frost\s*titan|ice\s*cavern|ice\s*wall)\b/gi, weight: 4 },
        { regex: /\b(frost|frozen|ice|snow|tundra|rime|blizzard|arctic|katabatic)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'celestial',
      patterns: [
        { regex: /\b(celestial|seraph(im)?|elysium|elysian|solar\s*court|angel(ic)?|empyrean|divine\s*sanctum|radiant\s*realm|sunlit\s*court)\b/gi, weight: 4 },
        { regex: /\b(archon(s)?|sun-gems|high\s*tribunal|woven\s*sunlight)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'sky',
      patterns: [
        { regex: /\b(sky\s*realm|skyship|floating\s*(island|isles?|continent|sanctuary)|garden\s*in\s*the\s*sky|skyland|cloudbanks?|cloud-ocean)\b/gi, weight: 4 },
        { regex: /\b(clouds?|cloudy|aerial|aether(ia|ial)?|zephyr|heavens?|firmament|gravity-anchoring|wind\s*bridges?)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'abyssal',
      patterns: [
        { regex: /\b(abyss(al)?|demon(ic)?|fiend(ish)?|nether(world|reaches|-chasm)?|hell(fire|ish)?|brimstone|pandemonium|blood\s*rift)\b/gi, weight: 4 },
        { regex: /\b(soul-forge|pit\s*lord|underworld)\b/gi, weight: 2 },
      ],
    },
    {
      theme: 'astral',
      patterns: [
        { regex: /\b(astral|planar|spectral\s*monoliths?|ethereal\s*(vault|skiffs?)|aurora\s*currents?)\b/gi, weight: 4 },
        { regex: /\b(starlight|cosmos|void|stellar|nexus|nebulae|planes)\b/gi, weight: 2 },
      ],
    },
  ]

/** Detects the intended setting theme from the prompt text and campaign title using weighted keyword scoring. */
export function detectThemeFromPrompt(text: string, title = '', fallbackTheme: Theme = 'ruins'): Theme {
  const combined = `${title} ${text}`.toLowerCase()
  if (!combined.trim()) return fallbackTheme

  let bestTheme: Theme | null = null
  let bestScore = 0

  for (const entry of THEME_DETECTION_RULES) {
    let score = 0
    for (const { regex, weight } of entry.patterns) {
      const matches = combined.match(regex)
      if (matches) {
        score += matches.length * weight
      }
    }
    if (score > bestScore) {
      bestScore = score
      bestTheme = entry.theme
    }
  }

  return bestTheme ?? fallbackTheme
}

export const THEME_DEFAULT_NPCS: Record<Theme, NonNullable<SceneSpec['npcs']>> = {
  tavern: [
    {
      name: 'Garrick the Barkeep',
      role: 'Tavernkeeper & Frontier Rumor Broker',
      description: 'A robust, jovial tavernkeeper wiping down the bar with a rag and watching the room with sharp, knowing eyes.',
      disposition: 'friendly',
      dialogue: 'Keep your voices low and warm your boots by the hearth. Ever since the old seals up on Ashen Ridge cracked three nights ago, the garrison has doubled its patrols and the trade wagons are arriving late, if at all. What news from the road?',
      lore: 'Knows about mysterious ash falling from the ridges and whispered bounties on missing frontier scouts.',
    },
    {
      name: 'Old Brand',
      role: 'Scarred Veteran of the Border Wars',
      description: 'A grizzled, one-eyed mercenary nursing a horn of dark ale in the shadowy corner booth.',
      disposition: 'neutral',
      dialogue: 'I know that look in your eyes, travelers. Saw it thirty winters ago before the Siege of Kar-Drak. Don\'t go trusting the quiet in these parts—whatever stirred in the deep earth has the wolves and ravens fleeing down from the high passes.',
      lore: 'Knows the tactical layout of the surrounding ruins and warns of ambush choke points.',
    },
    {
      name: 'Lyra the Minstrel',
      role: 'Traveling Chronicler & Arcane Balladeer',
      description: 'A quick-witted traveling bard tuning her silver-strung lute beside the warm stone hearth.',
      disposition: 'friendly',
      dialogue: 'The patrons here ask for songs of chivalrous knights, but all the couriers from the eastern pass speak of strange runes glowing in the night. If your blades are sharp and your wits intact, there is coin and glory in untangling that riddle.',
      lore: 'Possesses an ancient fragment of a ballad describing the seal\'s original binding verses.',
    },
  ],
  village: [
    {
      name: 'Captain Orson',
      role: 'Captain of the Frontier Watch',
      description: 'A stern, battle-tested watch captain in polished chainmail leaning over a patrol map.',
      disposition: 'friendly',
      dialogue: 'Steady on. If you\'ve just come in through the gates, tell me true: did you see any signs of the morning supply train? Three couriers rode out toward the frontier two sunrises ago, and not a feather has returned.',
      lore: 'Suspects a coordinated threat organizing just beyond the boundary markers.',
    },
    {
      name: 'Merchant Dania',
      role: 'Caravan Trader & Relic Appraiser',
      description: 'An energetic trader tending a colorful wagon laden with travel provisions, silver trinkets, and oiled leathers.',
      disposition: 'neutral',
      dialogue: 'Steel, rations, enchanted tallow—everything you need for a venture into the wild. Word of advice: cold iron won\'t bite whatever\'s creeping in the mist; you\'ll want silver or fire if you\'re venturing past the perimeter.',
      lore: 'Trades in odd curiosities recovered from ancient ruins and buys discovered artifacts.',
    },
    {
      name: 'Elder Maren',
      role: 'Village Seer & Lorekeeper',
      description: 'A white-haired village elder holding an intricately carved oaken walking staff adorned with ancient ribbons.',
      disposition: 'friendly',
      dialogue: 'The roots of the old ward-tree are weeping black sap. The last time the soil soured like this was eighty winters ago, before the cataclysm was bound beneath the earth. Walk with your eyes open, travelers.',
      lore: 'Remembers the old rites used to placate the spirits and seal the breach.',
    },
  ],
  forest: [
    {
      name: 'Ranger Kimberly',
      role: 'Border Scout & Woodland Tracker',
      description: 'A lean, sharp-eyed scout clad in dappled green leathers, crouched and examining fresh claw marks on the bark.',
      disposition: 'friendly',
      dialogue: 'Step softly. You\'re walking near fresh tracks—and whatever left them had claws that tore through living pine bark three feet off the ground. The corrupted grove lies north. Are you hunting, or being hunted?',
      lore: 'Knows hidden deer paths that bypass enemy ambushes in the woods.',
    },
    {
      name: 'Traveling Pilgrim',
      role: 'Devotee of the Sunken Shrines',
      description: 'A weary wayfarer resting along the wooded trail with a carved ash staff and heavy canvas pack.',
      disposition: 'neutral',
      dialogue: 'I walk the old pilgrimage road to cleanse the way-shrines, but the water in the sacred stone basins has turned to brackish bile. An ancient shadow has taken root at the heart of the woods.',
      lore: 'Carries consecrated water that can purify cursed environmental tiles.',
    },
  ],
  cavern: [
    {
      name: 'Prospector Harek',
      role: 'Deep-Vein Dwarf Miner',
      description: 'A soot-streaked dwarven miner clutching a notched pickaxe and an oiled brass lantern.',
      disposition: 'friendly',
      dialogue: 'Douse that lantern glare, will ye?! The crystal formations in this shaft resonate with sound. You strike a pick too loud and the chittering stalkers in the lower crevices crawl up through the floorboards!',
      lore: 'Knows where rich gem veins and weak rock walls can be collapsed on enemies.',
    },
  ],
  temple: [
    {
      name: 'Acolyte Theon',
      role: 'Guardian of the Sacred Sunstone',
      description: 'A young acolyte in white linen vestments reciting prayers before the radiant golden dais.',
      disposition: 'friendly',
      dialogue: 'The holy braziers refuse to ignite this dawn. For seven generations, the divine flame held the umbral blight at bay, but something sinister has desecrated the lower crypts.',
      lore: 'Knows the liturgy required to reactivate the temple\'s radiant warding circle.',
    },
    {
      name: 'Archivist Thorne',
      role: 'Curator of Ancient Heresies',
      description: 'A quiet lore-keeper studying ancient illuminated manuscripts with a magnifying lens.',
      disposition: 'neutral',
      dialogue: 'These tablets... they weren\'t written by our forebears. They are instructions for an unmaking. Whatever artifact was hidden behind the inner sanctum was never meant to be awakened.',
      lore: 'Translates forgotten dialects and reveals weaknesses of ancient sentinels.',
    },
  ],
  crypt: [
    {
      name: 'Trapped Treasure-Hunter',
      role: 'Wounded Delver & Lock-Breaker',
      description: 'A wounded grave-robber pinned under fallen stonework, his torch sputtering beside him.',
      disposition: 'neutral',
      dialogue: 'Gah—help me shift this slab! My partner triggered a pressure rune and the ceiling came down. Whatever you do, don\'t touch the brass sarcophagus in the center—the dead in there don\'t sleep!',
      lore: 'Knows the mechanism to disarm the crypt\'s dart and poison gas traps.',
    },
  ],
  swamp: [
    {
      name: 'Fen-Witch Morwen',
      role: 'Keeper of the Sunken Fen',
      description: 'A solitary marsh-dweller gathering bitter nightshade among the reeds, veiled in emerald mist.',
      disposition: 'neutral',
      dialogue: 'The mire bubbles with old anger today. You smell that sweet rot? The marsh serpents are nesting early because the black water is heating from below. Speak your purpose before the fog thickens.',
      lore: 'Can brew antidotes against virulent bog poisons and identifies illusionary willow-wisps.',
    },
  ],
  ruins: [
    {
      name: 'Valerie the Cartographer',
      role: 'Waygate Scholar & Antiquarian',
      description: 'A hooded explorer sketching the collapsed architecture and humming waygate runes onto vellum.',
      disposition: 'friendly',
      dialogue: 'Incredible... the stone masonry here matches the celestial arches of the High Arcanum. But look at these impact fractures: the waygate didn\'t collapse from siege. It was shattered from the inside to keep something out.',
      lore: 'Can align broken waygate stones to open fast-travel portals across realms.',
    },
  ],
  volcano: [
    {
      name: 'Ignis Smith',
      role: 'Basalt Forge-Master',
      description: 'A fire-scarred dwarf hammering glowing ore over an open magma vent, his apron stained with soot and slag.',
      disposition: 'friendly',
      dialogue: 'Shield your face from the updraft! The magma lake\'s churning higher by the hour. The infernal lord in the deep caldera has stirred, and normal iron melts like wax in that heat. You need enchanted temper.',
      lore: 'Upgrades weapons with fire resistance and volcanic damage.',
    },
  ],
  glacier: [
    {
      name: 'Frostbitten Hermit',
      role: 'Rime-Warden Survivor',
      description: 'A fur-wrapped hermit with icicles hanging from his thick beard, clutching a staff of carved mammoth bone.',
      disposition: 'neutral',
      dialogue: 'The wind carries voices across the ice... not men, but frozen echoes. The glacier isn\'t just ice—it\'s a frozen cage. And every season, the permafrost thins.',
      lore: 'Knows paths over treacherous crevasses and safe ice caverns for short rests.',
    },
  ],
  astral: [
    {
      name: 'Celestial Observer',
      role: 'Planar Stargazer',
      description: 'A luminous, ethereal figure whose skin glitters with distant constellations and cosmic light.',
      disposition: 'neutral',
      dialogue: 'You walk upon the membrane of the planes, mortal. The fracture you seek is expanding; echoes of shattered stars drift toward the rift like moths to a celestial pyre.',
      lore: 'Reveals dimensional shifts and hidden planar rifts.',
    },
  ],
  sky: [
    {
      name: 'Zephyr Cleric Althea',
      role: 'Sky-Spire Vigil',
      description: 'A winged celestial watcher tending the luminous flora of the floating sky sanctuary.',
      disposition: 'friendly',
      dialogue: 'Walk light upon the alabaster stone; the gravity runes that anchor these terraces to the clouds are faltering. The tempest dragon roams the storm wall just below our flightline.',
      lore: 'Maintains the wind bridges connecting floating islands.',
    },
  ],
  abyssal: [
    {
      name: 'Bound Chainsmith',
      role: 'Penitent Nether-Hunter',
      description: 'A chained fiend-hunter surviving amidst sulfurous vents and netherfire soul forges.',
      disposition: 'neutral',
      dialogue: 'Keep your holy wards tight. In the Nether-Rifts, your blood is currency and your despair is fuel. If you came seeking redemption or ruin, you\'ve found the forge for both.',
      lore: 'Knows the true names of lower fiends to weaken their infernal damage.',
    },
  ],
  space: [
    {
      name: 'Captain Zeph',
      role: 'Starship Commander & Void Navigator',
      description: 'A seasoned starship captain in a pressurized flight coat and gilded visor helm, monitoring holographic star charts on the command bridge.',
      disposition: 'friendly',
      dialogue: 'Hold steady on the bridge! Our hyperdrive core is drawing void-entities out of the nebula drift, and boarding pods have latched onto the forward hull. Keep your plasma cells charged and seal the airlocks!',
      lore: 'Charts safe warp corridors through singularity fields and knows the weak points of astral dreadnoughts.',
    },
    {
      name: 'Chief Engineer Vael',
      role: 'Warp Core Artificer & Turret Gunner',
      description: 'A sharp-eyed artificer in magnetized deck boots calibrating the starship’s broadside plasma turrets and power conduits.',
      disposition: 'neutral',
      dialogue: 'Watch the power conduits along the main deck! If the void-raiders breach the primary warp core containment, this whole star-cruiser will scatter across the cosmos. Keep them off the reactor!',
      lore: 'Maintains the starship’s deflector shields, broadside laser batteries, and cryo-stasis bays.',
    },
  ],
  celestial: [
    {
      name: 'Archon Aurelius',
      role: 'Solar Herald & Empyrean Arbiter',
      description: 'A radiant angelic envoy clad in polished gold and platinum plate, crowned in a halo of living solar flame.',
      disposition: 'friendly',
      dialogue: 'Mortal souls, you stand beneath the eternal sun of the Empyrean Court. Darkness stirs in the deep rifts, but here, the righteous flame never wavers. State your covenant.',
      lore: 'Bestows solar blessings and guides worthy souls across celestial sanctums.',
    },
  ],
  ocean: [
    {
      name: 'Captain Vane',
      role: 'Privateer Captain & Horizon Scout',
      description: 'A weathered sea captain in an embroidered tricorne hat and salt-stained coat, eyeing the swells with a brass telescope.',
      disposition: 'friendly',
      dialogue: 'Steady on the helm! The deep swells are churning with ancient fury today. Sahuagin raiding parties have been tailing our wake since the reef pass, and the lookout swears the depths are glowing bioluminescent blue. Keep your powder dry!',
      lore: 'Knows navigable oceanic channels and warns of kraken feeding grounds in the deep oceanic trenches.',
    },
    {
      name: 'Quartermaster Tilly',
      role: 'Rigging Master & Harpooner',
      description: 'A nimble half-elf sailor balancing barefoot on the gunwale, expertly splicing heavy hemp rigging cordage.',
      disposition: 'neutral',
      dialogue: 'Check your lines and lash the cannons! When a squall hits these uncharted waters, the waves bite harder than boarding cutlasses. If we take on water, the siren songs from the lee shore will lure the crew into the breakers.',
      lore: 'Expert in securing shipboard cargo and crafting harpoons capable of piercing leviathan scales.',
    },
  ],
  island: [
    {
      name: 'Koa the Tide-Caller',
      role: 'Island Shaman & Reef Custodian',
      description: 'A sun-bronzed elder adorned with mother-of-pearl ornaments, holding a carved driftwood staff crowned with a spiraling conch.',
      disposition: 'friendly',
      dialogue: 'Aloha, wayfarers. The tide brings many things to our shores—driftwood, silver shells, and now travelers from across the veil. But the Great Reef is restless. An ancient serpent of the abyss stirs in the drowned trenches.',
      lore: 'Understands the seasonal tide shifts and the cleansing magic of freshwater lagoon springs.',
    },
    {
      name: 'Castaway Barnaby',
      role: 'Shipwrecked Cartographer',
      description: 'A sunburnt scholar clad in patchwork canvas rags, feverishly tracing island coastlines into the wet sand with a quill.',
      disposition: 'neutral',
      dialogue: 'Three seasons I have been stranded upon this atoll! Do not venture into the interior palm groves when the moon rises; the sea hags sing in the mangrove shadows and turn men\'s blood to saltwater.',
      lore: 'Possesses a hand-drawn map of secret pirate caches buried beneath coconut groves.',
    },
  ],
  city: [
    {
      name: 'Detective Vance',
      role: 'Precinct Investigator & Street Tactician',
      description: 'A sharp-eyed metropolitan detective in a weathered trench coat standing beneath a flickering streetlight with a tactical radio.',
      disposition: 'friendly',
      dialogue: 'Stay behind the concrete barriers. The entire downtown grid went into lockdown twenty minutes ago—traffic signals are jammed, the subway tunnels are sealed, and something unnatural is prowling between the high-rises.',
      lore: 'Knows the municipal service tunnels, rooftop sniper sightlines, and emergency precinct armory codes.',
    },
    {
      name: 'Maya Chen',
      role: 'Metro Transit Engineer & Grid Specialist',
      description: 'A resourceful urban engineer in a high-visibility utility vest carrying a diagnostic tablet wired to the street junction box.',
      disposition: 'neutral',
      dialogue: 'The power substations under 5th Avenue are surging way past capacity! If you need to cross the boulevard, watch the downed lines and use the parked cars and bus shelters for hard cover.',
      lore: 'Can override electronic transit gates and reroute municipal power to illuminate dark city blocks.',
    },
  ],
  cyberpunk: [
    {
      name: 'Nyx "Zero-Day" Kaelen',
      role: 'Netrunner Fixer & Syndicate Broker',
      description: 'A chrome-augmented netrunner in a glowing neon-collar synth-leather jacket, neural-jacked into a floating holographic deck.',
      disposition: 'friendly',
      dialogue: 'Check your optics—Megacorp security drones just locked down the upper skyway! Their Enforcer Mechs are sweeping the mag-lev plaza for rogue signatures. Stick to the energy barriers if you don\'t want to get flatlined.',
      lore: 'Holds backdoor ice-breaker keys to the Arcology mainframe and knows blind spots in the city\'s drone grid.',
    },
    {
      name: 'Viktor "Chrome" Solis',
      role: 'Street Ripperdoc & Cyberware Tech',
      description: 'A veteran cyber-medic with articulated titanium prosthetic arms calibrating a portable plasma field generator.',
      disposition: 'neutral',
      dialogue: 'Another blackout in Sector 9? That\'s no grid failure—the Syndicate\'s AI core is siphoning power straight from the fusion pylons. Keep away from overloaded plasma generators unless you want your synapses fried!',
      lore: 'Repairs damaged cybernetics, patches bio-monitors, and knows how to short-circuit corporate security automatons.',
    },
  ],
  steampunk: [
    {
      name: 'Chief Artificer Barnaby Cogsworth',
      role: 'Grand Guild Clockmaker & Boiler Master',
      description: 'A brass-goggled Victorian inventor in a soot-stained leather waistcoat, adjusting a ticking chronometer gauntlet while steam hisses from his backpack boiler.',
      disposition: 'friendly',
      dialogue: 'Mind the pressure gauges, travelers! The Grand Foundry\'s primary aether-boilers have been over-pressurized, and the Guild\'s brass automatons have gone haywire across the cobbles! Keep clear of the venting steam pipes!',
      lore: 'Knows the master valve sequences to vent superheated steam and the gear-train weak spots of rogue clockwork colossi.',
    },
    {
      name: 'Captain Evelyn Sterling',
      role: 'Aether-Dirigible Sky-Captain',
      description: 'A dashing airship captain in a brass-buttoned greatcoat and aviator goggles, leaning against the mooring mast with a flintlock aether-pistol.',
      disposition: 'neutral',
      dialogue: 'Coal-smog\'s thicker than pea soup tonight, and the Iron Syndicate has blockaded the upper airship docks. If you\'re looking to reach the Clocktower Spire, you\'ll have to fight through their brass sentinels first.',
      lore: 'Commands a fast steampunk dirigible at the upper mooring tower and trades in rare aether-capacitors.',
    },
  ],
  sanguine: [
    {
      name: 'Lady Carmilla von Drak',
      role: 'Sanguine Noble & Blood Court Matron',
      description: 'A poised noblewoman with pale porcelain skin, crimson lips, and elegant high-collared velvet robes, holding an ornate golden blood chalice.',
      disposition: 'neutral',
      dialogue: 'Welcome to the Crimson Spires. Mind your manners, mortals—blood is currency within these halls, and hospitality has its price. The elder vampire lord slumbers lightly in the master crypt.',
      lore: 'Knows the dark history of the vampire dynasty and the secret passages behind the gothic mirrors.',
    },
    {
      name: 'Valerius the Dhampir',
      role: 'Exiled Vampire Hunter & Blade',
      description: 'A dark-cloaked dhampir warrior clutching a silver-edged rapier, his eyes reflecting a predatory crimson sheen.',
      disposition: 'friendly',
      dialogue: 'Keep your silver close and don\'t look into their eyes. The thralls here have lost their minds to the thirst, and the blood fountains flow with dark magic.',
      lore: 'Expert in vampire weaknesses, wooden stakes, and silver holy wards.',
    },
  ],
  castle: [
    {
      name: 'Sir Gareth of the High Guard',
      role: 'Castellan of the Royal Fortress',
      description: 'An imposing knight in polished plate armor carrying a heraldic tower shield and a steel broadsword.',
      disposition: 'friendly',
      dialogue: 'Halt! Identify yourselves before the Royal Keep. The garrison is on high alert after treasonous scouts were spotted near the ramparts. Keep clear of the drawbridge chains!',
      lore: 'Commands the fortress watch and knows the defensive siege secrets of the battlements.',
    },
    {
      name: 'Lady Eleanor the Herald',
      role: 'Royal Chronicler & Court Arbiter',
      description: 'A stately court official in royal crimson-and-gold livery, carrying an embossed proclamation scroll.',
      disposition: 'friendly',
      dialogue: 'The High King\'s court has summoned all brave champions. If your swords are loyal to the realm, there is high honor and royal boons to be won.',
      lore: 'Possesses royal seals and knows the lineage of the high fortress kings.',
    },
  ],
  sewer: [
    {
      name: 'Skitter the Ratcatcher',
      role: 'Under-Sewer Guide & Scavenger',
      description: 'A wiry, quick-footed scout wearing waterproof oilcloth leathers and a belt of glowing alchemical lanterns.',
      disposition: 'friendly',
      dialogue: 'Watch your step on that slime, friends! One slip and you\'re downstream in the hydra\'s nest. Keep your lanterns dry and watch out for the toxic sludge barrels!',
      lore: 'Navigates the labyrinthine sewer conduits and bypasses locked drainage sluice gates.',
    },
    {
      name: 'Muck-Tooth Grib',
      role: 'Subterranean Slime Alchemist',
      description: 'A hunched goblin scavenger with thick rubber gloves collecting glowing green slime in glass vials.',
      disposition: 'neutral',
      dialogue: 'Don\'t touch the runoff! The alchemists up top dumped an entire batch of mutagen into the conduits three days ago. Now the sludge is crawling on its own legs!',
      lore: 'Can neutralize caustic sewer acids and crafts poison-resistant poultices.',
    },
  ],
  mountain: [
    {
      name: 'Torben Stonecloud',
      role: 'Alpine Mountain Wayfinder',
      description: 'A weathered mountain guide with thick caribou furs, climbing crampons, and a notched steel ice axe.',
      disposition: 'friendly',
      dialogue: 'The northern pass is choked with snow and the storm griffons are hunting low. If you\'re climbing the high peak, tread light across the rope bridges and heed the cairns!',
      lore: 'Knows the safe routes through sheer granite cliffs and how to survive sudden avalanches.',
    },
    {
      name: 'Sister Helga of the Peak',
      role: 'Hermit Monk of the Wind Shrine',
      description: 'A serene ascetic sitting cross-legged atop a windswept boulder, meditating amidst falling snow and prayer flags.',
      disposition: 'friendly',
      dialogue: 'Breathe the cold air, travelers. The mountain tests both flesh and spirit. Listen closely—the storm winds speak of ancient titans slumbering within the crags.',
      lore: 'Maintains the mountain shrines and rings the sacred prayer bell to ward off freezing blizzards.',
    },
  ],
  plains: [
    {
      name: 'Miller Barnaby',
      role: 'Prairie Grainmaster & Elder',
      description: 'A hearty farmer with flour-dusted clothes and a warm smile beside the rotating sails of the windmill.',
      disposition: 'friendly',
      dialogue: 'Good day to you, travelers! The prairie winds are fair today, but keep an eye out for gnoll warbands skirting the eastern hayfields. Our silo stores must be protected!',
      lore: 'Provides shelter in the farmstead and warns of roaming prairie raiders.',
    },
    {
      name: 'Rowan the Horse-Whisperer',
      role: 'Nomadic Prairie Scout',
      description: 'A sun-tanned rider in fringed buckskin leather holding a braided lasso beside a wooden prairie cart.',
      disposition: 'friendly',
      dialogue: 'The golden grasses stretch as far as the eye can see. If you follow the split-rail fence south, you\'ll find the old river ford, but beware the direwolves hunting in the tall prairie.',
      lore: 'Tracks beasts across open grasslands and knows the fastest trails between frontier settlements.',
    },
  ],
  dessert: [
    {
      name: 'Baron von Bonbon',
      role: 'Sugar Confection Chancellor',
      description: 'A whimsical gentleman in a candy-striped coat and marzipan top hat holding a polished candy cane staff.',
      disposition: 'friendly',
      dialogue: 'Delightful greetings! Welcome to the Sweet Kingdom. Mind you don\'t nibble the architecture—the gingerbread walls are load-bearing, and the frosting fountains are quite sticky!',
      lore: 'Guides travelers across the sugar plains and knows the secret recipe to pacify sugar mimics.',
    },
    {
      name: 'Penny Peppermint',
      role: 'Gumdrop Knight & Pastry Guard',
      description: 'A brave miniature defender in hardened sugar-glass armor brandishing a sharpened wafer lance.',
      disposition: 'friendly',
      dialogue: 'Halt, sweet-toothed wanderers! Giant sour-worm beasts have invaded the frosting orchards! Aid us in defending the Cupcake Citadel and royal bonbons shall be yours!',
      lore: 'Leads confection patrols and knows the layout of the royal gingerbread fortress.',
    },
  ],
  desert: [
    {
      name: 'Tariq Al-Zahir',
      role: 'Dune Caravan Navigator',
      description: 'A nomadic Bedouin scout wrapped in indigo desert robes with sharp, observant dark eyes and a curved scimitar.',
      disposition: 'friendly',
      dialogue: 'Peace be upon you, wanderers. The shifting dunes conceal ancient tombs and sudden sandstorms alike. Water is life in this waste—never stray far from the oasis wells.',
      lore: 'Leads expeditions through howling sandstorms and knows the locations of buried sandstone pyramids.',
    },
    {
      name: 'Layla the Oasis Herb-Wife',
      role: 'Desert Healer & Date Farmer',
      description: 'A gentle desert apothecary tending lush date palms and flowering aloe by the oasis limestone well.',
      disposition: 'friendly',
      dialogue: 'Drink freely of the living waters, friends of the road. The desert sun burns hot by day and freezes by night. Take this soothing aloe balm for your trek.',
      lore: 'Brews refreshing cooling draughts from desert succulents and knows how to cure scorpion venom.',
    },
  ],
}

export function defaultLayout(theme: Theme, seed = ''): SceneSpec['layout'] {
  const lower = seed.toLowerCase()
  if (NATURAL_OUTDOOR_BIOMES.includes(theme) && BUILDING_SCENE_REGEX.test(lower)) {
    return outdoorBuildingFallbackLayout(theme)
  }
  if (/\b(boulevard|avenue|street|highway|road|promenade|freeway|strip)\b/.test(lower)) {
    return 'boulevard'
  }
  if (/\b(back\s*alley|alleyway|alley|narrow\s*lane|side\s*street)\b/.test(lower)) {
    return 'alleyway'
  }
  if (/\b(cisterns?|sump|reservoirs?|pump\s*room)\b/.test(lower) && theme !== 'ocean' && theme !== 'space') {
    return 'cistern_hub'
  }
  if (/\b(aqueducts?|tiered\s*canal|sluiceways?)\b/.test(lower) && theme !== 'ocean' && theme !== 'space') {
    return 'tiered_aqueduct'
  }
  if (/\b(docks?|wharfs?|wharves|piers?|harbors?|harbours?|boardwalks?|quays?|jetties|marina)\b/.test(lower) && theme !== 'space') {
    return 'dockside_pier'
  }
  if (/\b(sewer\s*canals?|culverts?|sewer\s*tunnels?|effluent|storm\s*drains?|sewer\s*channels?)\b/.test(lower) && ['sewer', 'crypt', 'city', 'cavern', 'ruins'].includes(theme)) {
    return 'sewer_canal'
  }
  if (/\b(multi.?room|warren|dungeon\s*wings|guardhouse|prison\s*cells|barracks|interconnected\s*rooms)\b/.test(lower) && theme !== 'ocean' && theme !== 'space' && theme !== 'sky') {
    return 'multi_room_dungeon'
  }
  if (/\b(sunken\s*arena|fighting\s*pit|colosseum|gladiatorial|pit\s*arena)\b/.test(lower) && theme !== 'ocean' && theme !== 'space') {
    return 'sunken_arena'
  }
  if (/\b(bridge|crossing|causeway|viaduct|overpass)\b/.test(lower) && theme !== 'ocean' && theme !== 'space') {
    return 'bridge_crossing'
  }
  if (/\b(canal|lock|sluice)\b/.test(lower) && theme !== 'ocean' && theme !== 'space') {
    return ['sewer', 'crypt', 'city', 'ruins', 'cavern'].includes(theme) ? 'sewer_canal' : 'bridge_crossing'
  }
  if (/\b(crescent|cove|bay|amphitheater|semi-circle|arc)\b/.test(lower) && theme !== 'ocean' && theme !== 'space') {
    return 'crescent'
  }
  if (/\b(compound|encampment|walled\s*yard|stockade)\b/.test(lower)) {
    return 'compound'
  }
  if (/\b(homestead|farmstead|farmhouse|ranch|pasture|barn|windmill|prairie\s*house|cottage|cabin)\b/.test(lower) && OUTDOOR_THEMES.includes(theme)) {
    return 'homestead'
  }
  if (/\b(dungeon|crypt|tomb|catacomb|sepulcher|mausoleum|barrow|vault|ruined\s*keep|watchtower|outpost|fortress|bunker|sanctum)\b/.test(lower) && ['forest', 'swamp', 'mountain', 'plains', 'glacier', 'island'].includes(theme)) {
    return 'dungeon_outpost'
  }
  if (/\b(village|town\s*square|market\s*square|hamlet|settlement|commons|plaza)\b/.test(lower) && ['village', 'plains', 'city', 'steampunk', 'dessert'].includes(theme)) {
    return 'village_square'
  }
  if (/\b(oasis|sandstone\s*temple|pyramid|ziggurat|mirage|desert\s*shrine|lagoon\s*temple)\b/.test(lower) && ['desert', 'island'].includes(theme)) {
    return 'oasis_sanctum'
  }
  if (/\b(rotunda|circle|ring|arena|dome|observatory|colosseum|round)\b/.test(lower)) return 'rotunda'
  if (/\b(island|bastion|moat|platform|sanctuary|citadel|spire|crater|caldera)\b/.test(lower) && theme !== 'ocean' && theme !== 'space') return 'island_bastion'
  if (/\b(canyon|ravine|gorge|pass|winding|serpentine|trail|narrows|trench)\b/.test(lower)) return 'winding_canyon'
  if (/\b(ziggurat|terrace|tiered|amphitheater|steps|stair|ascension|overlook|cliff)\b/.test(lower)) return 'split_level'
  if (/\b(junction|transept|cross|intersection|wings|t-junction)\b/.test(lower)) return 't_junction'
  if (/\b(bend|corner|dogleg|l-shape|corridor|wing)\b/.test(lower)) return 'l_shape'

  const rng = mulberry32(hashString(seed + theme + '_layout_variation'))
  const r = rng()
  if (theme === 'plains') return r < 0.55 ? 'homestead' : r < 0.78 ? 'open' : r < 0.90 ? 'crossroads' : 'bridge_crossing'
  if (theme === 'village') return r < 0.52 ? 'village_square' : r < 0.76 ? 'boulevard' : r < 0.90 ? 'homestead' : 'compound'
  if (theme === 'forest') return r < 0.42 ? 'dungeon_outpost' : r < 0.68 ? 'open' : r < 0.82 ? 'winding_canyon' : r < 0.92 ? 'bridge_crossing' : 'crescent'
  if (theme === 'swamp') return r < 0.30 ? 'dungeon_outpost' : r < 0.48 ? 'dockside_pier' : r < 0.66 ? 'island_bastion' : r < 0.84 ? 'bridge_crossing' : 'crescent'
  if (theme === 'mountain') return r < 0.32 ? 'dungeon_outpost' : r < 0.58 ? 'winding_canyon' : r < 0.78 ? 'split_level' : r < 0.90 ? 'bridge_crossing' : 'chasm'
  if (theme === 'desert') return r < 0.48 ? 'oasis_sanctum' : r < 0.72 ? 'open' : r < 0.88 ? 'crescent' : 'winding_canyon'
  if (theme === 'island') return r < 0.30 ? 'oasis_sanctum' : r < 0.54 ? 'dockside_pier' : r < 0.76 ? 'crescent' : 'island_bastion'
  if (theme === 'castle') return r < 0.24 ? 'hall' : r < 0.44 ? 'multi_room_dungeon' : r < 0.60 ? 'cathedral' : r < 0.74 ? 'compound' : r < 0.88 ? 'sunken_arena' : 'courtyard'
  if (theme === 'sanguine') return r < 0.30 ? 'cathedral' : r < 0.52 ? 'rotunda' : r < 0.72 ? 'multi_room_dungeon' : r < 0.88 ? 'sunken_arena' : 'chamber_complex'
  if (theme === 'sewer') {
    return r < 0.24
      ? 'sewer_canal'
      : r < 0.42
        ? 'cistern_hub'
        : r < 0.58
          ? 'tiered_aqueduct'
          : r < 0.72
            ? 'multi_room_dungeon'
            : r < 0.84
              ? 't_junction'
              : r < 0.93
                ? 'l_shape'
                : 'sunken_arena'
  }
  if (theme === 'dessert') return r < 0.42 ? 'village_square' : r < 0.72 ? 'rotunda' : 'crescent'
  if (theme === 'crypt') return r < 0.20 ? 'multi_room_dungeon' : r < 0.36 ? 'chamber_complex' : r < 0.52 ? 'cathedral' : r < 0.66 ? 'sunken_arena' : r < 0.78 ? 'l_shape' : r < 0.90 ? 't_junction' : 'rotunda'
  if (theme === 'temple') return r < 0.26 ? 'cathedral' : r < 0.46 ? 'rotunda' : r < 0.66 ? 'split_level' : r < 0.82 ? 'tiered_aqueduct' : r < 0.92 ? 't_junction' : 'compound'
  if (theme === 'cavern') return r < 0.24 ? 'cave' : r < 0.44 ? 'winding_canyon' : r < 0.60 ? 'chasm' : r < 0.74 ? 'cistern_hub' : r < 0.88 ? 'multi_room_dungeon' : 'crescent'
  if (theme === 'ruins') return r < 0.26 ? 'dungeon_outpost' : r < 0.42 ? 'multi_room_dungeon' : r < 0.56 ? 'tiered_aqueduct' : r < 0.70 ? 'sunken_arena' : r < 0.84 ? 'compound' : 'crescent'
  if (theme === 'tavern') return r < 0.42 ? 'l_shape' : r < 0.74 ? 'room' : 'chamber_complex'
  if (theme === 'volcano') return r < 0.32 ? 'island_bastion' : r < 0.56 ? 'winding_canyon' : r < 0.78 ? 'bridge_crossing' : 'split_level'
  if (theme === 'glacier') return r < 0.30 ? 'dungeon_outpost' : r < 0.56 ? 'winding_canyon' : r < 0.78 ? 'split_level' : 'bridge_crossing'
  if (theme === 'astral') return r < 0.36 ? 'rotunda' : r < 0.68 ? 'island_bastion' : r < 0.88 ? 'crescent' : 'split_level'
  if (theme === 'sky') return r < 0.40 ? 'island_bastion' : r < 0.72 ? 'bridge_crossing' : 'rotunda'
  if (theme === 'abyssal') return r < 0.32 ? 'island_bastion' : r < 0.60 ? 'bridge_crossing' : r < 0.82 ? 'split_level' : 'rotunda'
  if (theme === 'space') return r < 0.55 ? 'open' : r < 0.85 ? 'hall' : 'cathedral'
  if (theme === 'celestial') return r < 0.38 ? 'rotunda' : r < 0.72 ? 'split_level' : 'crescent'
  if (theme === 'ocean') return r < 0.60 ? 'open' : 'crossroads'
  if (theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk') {
    return r < 0.32 ? 'boulevard' : r < 0.50 ? 'crossroads' : r < 0.66 ? 'alleyway' : r < 0.78 ? 'dockside_pier' : r < 0.90 ? 'bridge_crossing' : 'compound'
  }
  return r < 0.35 ? 'rotunda' : r < 0.68 ? 'open' : 'crossroads'
}

/**
 * Determines context-appropriate walkable multi-tile buildings or embedded stone dungeons
 * for an outdoor/hybrid scene based on the story prompt, scene name, layout, and theme.
 */
export function inferStructuresForScene(
  theme: Theme,
  layout: SceneLayout,
  name: string,
  description: string,
  rng: Rng = Math.random,
  skipFallbackDefaults = false
): SceneStructureSpec[] {
  // Pure indoor room/dungeon themes or vehicle decks are already full structures themselves
  if (['crypt', 'tavern', 'temple', 'cavern', 'sewer', 'sanguine', 'astral', 'abyssal', 'volcano', 'ocean', 'space', 'sky', 'celestial'].includes(theme)) {
    return []
  }
  if (
    layout === 'courtyard' ||
    layout === 'rotunda' ||
    layout === 'island_bastion' ||
    layout === 'split_level' ||
    layout === 'l_shape' ||
    layout === 't_junction' ||
    layout === 'winding_canyon' ||
    layout === 'chasm' ||
    layout === 'cave' ||
    layout === 'room' ||
    layout === 'hall' ||
    layout === 'cathedral' ||
    layout === 'chamber_complex' ||
    layout === 'boulevard' ||
    layout === 'alleyway' ||
    layout === 'crescent' ||
    layout === 'bridge_crossing' ||
    layout === 'sewer_canal' ||
    layout === 'cistern_hub' ||
    layout === 'multi_room_dungeon' ||
    layout === 'tiered_aqueduct' ||
    layout === 'dockside_pier' ||
    layout === 'sunken_arena'
  ) {
    return []
  }

  const combined = `${name} ${description}`.toLowerCase()

  // 1. Explicit story-prompt / description structure detection
  if (/\b(wizard\s*tower|arcane\s*tower|mage\s*tower|alchem(y|ist)\s*(lab|tower|workshop)|sorcerer['’]?s?\s*sanctum)\b/.test(combined)) {
    return [{ kind: 'wizard_tower', name: 'Arcane Wizard Tower', placement: 'north', width: 10, depth: 8 }]
  }
  if (/\b(villa|estate|manor|mansion|palace|chateau|backroom|parlor|study|office|quarters|safehouse|hideout|headquarters)\b/.test(combined)) {
    const structKind: StructureKind =
      theme === 'island' || theme === 'desert'
        ? 'temple_sanctum'
        : theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk'
          ? 'tech_bunker'
          : theme === 'mountain' || theme === 'swamp'
            ? 'ruined_keep'
            : 'tavern_inn'
    return [{ kind: structKind, name: theme === 'island' ? 'Coastal Villa Manor' : 'Estate Manor House', placement: 'north', width: 12, depth: 9 }]
  }
  if (/\b(watchtower|lookout\s*post|border\s*post|gatehouse|guard\s*post)\b/.test(combined)) {
    return [{ kind: 'watchtower_post', name: 'Fortified Watchtower Post', placement: 'north', width: 9, depth: 8 }]
  }
  if (/\b(bazaar|market\s*hall|trading\s*post|merchant\s*hall|guildhall)\b/.test(combined)) {
    return [{ kind: 'market_bazaar', name: 'Grand Merchant Bazaar', placement: 'north', width: 10, depth: 8 }]
  }
  if (/\b(dungeon|crypt|tomb|catacomb|sepulcher|mausoleum|barrow|vault|cellar|subterranean|lair|ruined\s*sanctum)\b/.test(combined)) {
    return [{ kind: 'stone_dungeon', name: 'Ancient Stone Dungeon', placement: 'north', width: 11, depth: 9 }]
  }
  if (/\b(keep|fortress|bastion|stronghold|outpost|garrison|bunker)\b/.test(combined)) {
    return [
      {
        kind: theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk' ? 'tech_bunker' : 'ruined_keep',
        name: 'Fortified Outpost Keep',
        placement: 'north',
        width: 11,
        depth: 8,
      },
    ]
  }
  if (/\b(temple|shrine|sanctum|chapel|monastery|abbey|pyramid|ziggurat)\b/.test(combined)) {
    return [{ kind: 'temple_sanctum', name: 'Sacred Stone Sanctum', placement: 'north', width: 10, depth: 8 }]
  }
  if (/\b(tavern|inn|alehouse|taproom|pub|lodge|roadhouse)\b/.test(combined)) {
    if (theme === 'village') {
      return [
        { kind: 'tavern_inn', name: 'Wayside Tavern Inn', placement: 'northwest', width: 9, depth: 8 },
        { kind: 'smithy_shop', name: 'Village Smithy', placement: 'east', width: 7, depth: 6 },
      ]
    }
    return [{ kind: 'tavern_inn', name: 'Wayside Tavern', placement: 'northwest', width: 10, depth: 8 }]
  }
  if (/\b(smithy|forge|blacksmith|armory|workshop)\b/.test(combined)) {
    return [{ kind: 'smithy_shop', name: 'Blacksmith Workshop', placement: 'northeast', width: 9, depth: 8 }]
  }
  if (/\b(house|homestead|cottage|cabin|farmhouse|hut|barn|farm|mill|ranch|cabana|bungalow|chamber)\b/.test(combined)) {
    if (theme === 'plains' || theme === 'village') {
      return [{ kind: 'cottage', name: 'Timber Farmhouse', placement: 'northwest', width: 10, depth: 8 }]
    }
    return [{ kind: 'cottage', name: theme === 'island' ? 'Coastal Villa Cabana' : 'Woodland Cottage', placement: 'north', width: 10, depth: 8 }]
  }

  // If the DM intentionally authored this scene's props/layout without asking for domestic buildings, don't inject unrequested structures
  if (skipFallbackDefaults && !VILLA_DOMESTIC_REGEX.test(combined)) {
    return []
  }

  // 2. Layout & Theme defaults so outdoor maps feature believable walkable buildings or dungeons
  if (layout === 'compound') {
    if (theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk') {
      return [{ kind: 'tech_bunker', name: 'Compound Command', placement: 'northeast', width: 8, depth: 6 }]
    }
    if (theme === 'temple' || theme === 'celestial' || theme === 'desert') {
      return [{ kind: 'temple_sanctum', name: 'Sanctum Citadel', placement: 'northeast', width: 8, depth: 6 }]
    }
    if (['ruins', 'crypt', 'cavern', 'volcano', 'abyssal', 'glacier', 'sanguine', 'sewer'].includes(theme)) {
      return [{ kind: 'ruined_keep', name: 'Fortified Bastion', placement: 'northeast', width: 8, depth: 6 }]
    }
    return [{ kind: 'guard_barracks', name: 'Compound Command', placement: 'northeast', width: 8, depth: 6 }]
  }
  if (layout === 'homestead' || theme === 'plains') {
    return [{ kind: 'cottage', name: 'Prairie Homestead House', placement: 'northwest', width: 8, depth: 7 }]
  }
  if (layout === 'dungeon_outpost') {
    if (theme === 'mountain' || theme === 'glacier') {
      return [{ kind: 'ruined_keep', name: 'Alpine Stone Keep', placement: 'north', width: 8, depth: 7 }]
    }
    return [{ kind: 'stone_dungeon', name: 'Sunken Stone Dungeon', placement: 'north', width: 9, depth: 8 }]
  }
  if (layout === 'village_square' || theme === 'village') {
    return [
      { kind: 'tavern_inn', name: 'Village Wayside Inn', placement: 'northwest', width: 8, depth: 7 },
      { kind: 'cottage', name: 'Merchant Homestead', placement: 'east', width: 7, depth: 6 },
    ]
  }
  if (layout === 'oasis_sanctum' || theme === 'desert') {
    return [{ kind: 'temple_sanctum', name: 'Sandstone Oasis Sanctum', placement: 'north', width: 8, depth: 7 }]
  }
  if (theme === 'forest' && (layout === 'open' || layout === 'crossroads')) {
    return rng() < 0.65
      ? [{ kind: 'stone_dungeon', name: 'Overgrown Forest Dungeon', placement: 'north', width: 8, depth: 7 }]
      : [{ kind: 'cottage', name: 'Ranger Woodland Cabin', placement: 'northwest', width: 7, depth: 6 }]
  }
  if (theme === 'swamp' && (layout === 'open' || layout === 'crossroads')) {
    return [{ kind: 'stone_dungeon', name: 'Sunken Fen Crypt', placement: 'north', width: 8, depth: 7 }]
  }
  if (theme === 'mountain' && (layout === 'open' || layout === 'crossroads')) {
    return [{ kind: 'ruined_keep', name: 'High Pass Watchtower', placement: 'north', width: 8, depth: 7 }]
  }
  if (theme === 'island' && (layout === 'open' || layout === 'crossroads')) {
    return [{ kind: 'cottage', name: 'Lagoon Timber Cabana', placement: 'northwest', width: 7, depth: 6 }]
  }
  if ((theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk') && (layout === 'crossroads' || layout === 'open')) {
    return [{ kind: 'tech_bunker', name: 'Sector Command Depot', placement: 'northwest', width: 7, depth: 6 }]
  }

  return []
}

export type Difficulty = 'none' | 'light' | 'medium' | 'hard' | 'boss'

/** Picks randomly among the 3 candidates whose (scaled) XP is closest to the ideal value (log-space). */
function pickClosest(rng: Rng, cands: EnemyTemplateId[], ideal: number, xpOf: (id: EnemyTemplateId) => number): EnemyTemplateId {
  const ranked = cands
    .map((t) => ({ t, d: Math.abs(Math.log(Math.max(1, xpOf(t))) - Math.log(Math.max(1, ideal))) }))
    .sort((x, y) => x.d - y.d)
  const top = ranked.slice(0, Math.min(3, ranked.length))
  return top[Math.floor(rng() * top.length)].t
}

export function buildEncounter(theme: Theme, difficulty: Difficulty, partyLevel: number, rng: Rng, sceneContext?: string): SceneSpec['enemies'] {
  if (difficulty === 'none') return []
  const lvl = Math.max(1, partyLevel)
  // Budget using party-level-scaled XP so encounter difficulty paces with progression
  const sx = (id: EnemyTemplateId) => getScaledEnemyStats(ENEMY_TEMPLATES[id], lvl).xp
  const fullPool = THEME_ENEMIES[theme] ?? ENEMY_TEMPLATE_IDS
  const counts = new Map<EnemyTemplateId, number>()
  const ctx = (sceneContext || '').toLowerCase()
  const isDragonContext = /\b(dragon|drake|wyrm)\b/i.test(ctx)

  if (difficulty === 'boss') {
    // ── Boss Encounter ──
    // Determine the thematic story boss
    let bossId = THEME_BOSS[theme] || fullPool.find((t) => ENEMY_TEMPLATES[t]?.isBoss) || fullPool.slice().sort((a, b) => ENEMY_TEMPLATES[b].xp - ENEMY_TEMPLATES[a].xp)[0]

    // Context-aware boss override: if the scene context specifically describes a dragon/drake/wyrm (e.g. "Dragon's Maw", "Drake Nest"), spawn a true dragon boss
    if (isDragonContext) {
      if (theme === 'sky') {
        bossId = 'cloud_dragon'
      } else if (theme === 'abyssal') {
        bossId = 'abyssal_dragon'
      } else if (theme === 'glacier') {
        bossId = 'rime_drake'
      } else {
        bossId = 'ancient_dragon'
      }
    }
    counts.set(bossId, 1)

    // Boss fights: boss + escorts tuned so the whole fight lands in the party's Deadly band
    const nonBossPool = fullPool.filter((t) => !ENEMY_TEMPLATES[t]?.isBoss)
    const effectiveMinionPool = nonBossPool.length ? nonBossPool : fullPool
    const maxEscort = lvl <= 2 ? 1 : lvl <= 5 ? 2 : 3
    const bossTh = getPartyThresholds(Array.from({ length: 4 }, () => ({ level: lvl })))
    const bossTarget = bossTh.deadly * 1.15
    const bossCap = bossTh.deadly * 1.6
    const picked: EnemyTemplateId[] = [bossId]
    const adjOf = (list: EnemyTemplateId[]) => list.reduce((acc, id) => acc + sx(id), 0) * getEncounterMultiplier(list.length, 4)
    let guard = 0
    while (picked.length < 1 + maxEscort && adjOf(picked) < bossTarget && guard++ < 10) {
      const remainingRaw = bossTarget / getEncounterMultiplier(picked.length + 1, 4) - picked.reduce((a2, id) => a2 + sx(id), 0)
      const cands = effectiveMinionPool.filter((t) => adjOf([...picked, t]) <= bossCap)
      if (!cands.length) break
      const t = pickClosest(rng, cands, Math.max(25, remainingRaw), sx)
      picked.push(t)
    }
    for (const t of picked.slice(1)) counts.set(t, (counts.get(t) ?? 0) + 1)
    return [...counts.entries()].map(([template, count]) => ({ template, name: ENEMY_TEMPLATES[template].name, count }))
  }

  // ── Standard Encounters (light / medium / hard) ──
  // Target the D&D 5e adjusted-XP band for a party of 4 at this level, using party-scaled monster XP
  const th = getPartyThresholds(Array.from({ length: 4 }, () => ({ level: lvl })))
  const [bandLo, bandHi] =
    difficulty === 'light' ? [th.easy, th.medium] : difficulty === 'medium' ? [th.medium, th.hard] : [th.hard, th.deadly]
  const target = (bandLo + bandHi) / 2
  const minCount = difficulty === 'light' ? 1 : difficulty === 'medium' ? 2 : lvl <= 2 ? 2 : 3
  const maxCount = difficulty === 'light' ? 3 : difficulty === 'medium' ? 4 : 5
  const plannedCount = minCount + Math.floor(rng() * (maxCount - minCount + 1))

  const availableNonBoss = fullPool.filter((t) => !ENEMY_TEMPLATES[t]?.isBoss)
  // Keep thematically appropriate foes: very low-level parties shouldn't meet level 5+ templates
  let tierPool = lvl <= 2 ? availableNonBoss.filter((t) => ENEMY_TEMPLATES[t].level <= 3) : lvl <= 4 ? availableNonBoss.filter((t) => ENEMY_TEMPLATES[t].level <= 5) : availableNonBoss
  if (!tierPool.length) tierPool = availableNonBoss

  const picked: EnemyTemplateId[] = []
  const rawOf = (list: EnemyTemplateId[]) => list.reduce((acc, id) => acc + sx(id), 0)
  const adjOf = (list: EnemyTemplateId[]) => rawOf(list) * getEncounterMultiplier(list.length, 4)

  // Medium / hard encounters at level 3+ get an elite leader (worth ~1.5 shares of the budget)
  if (difficulty !== 'light' && lvl >= 3) {
    const elites = tierPool.filter((t) => (ENEMY_TEMPLATES[t].tier === 'elite' || ENEMY_TEMPLATES[t].level >= 3) && adjOf([t]) <= bandHi)
    if (elites.length) {
      const share = (target / getEncounterMultiplier(plannedCount, 4) / plannedCount) * 1.5
      picked.push(pickClosest(rng, elites, share, sx))
    }
  }

  let guard = 0
  while (picked.length < plannedCount && guard++ < 20) {
    const slotsLeft = plannedCount - picked.length
    const remainingRaw = target / getEncounterMultiplier(plannedCount, 4) - rawOf(picked)
    const cands = tierPool.filter((t) => adjOf([...picked, t]) <= bandHi * 1.05)
    if (!cands.length) break
    picked.push(pickClosest(rng, cands, Math.max(10, remainingRaw / slotsLeft), sx))
  }
  // Top up if still under the band floor (e.g. when the planned count was too small)
  guard = 0
  while (adjOf(picked) < bandLo && picked.length < maxCount && guard++ < 10) {
    const cands = tierPool.filter((t) => adjOf([...picked, t]) <= bandHi * 1.05)
    if (!cands.length) break
    picked.push(pickClosest(rng, cands, Math.max(10, (bandLo / getEncounterMultiplier(picked.length + 1, 4)) - rawOf(picked)), sx))
  }
  for (const t of picked) counts.set(t, (counts.get(t) ?? 0) + 1)

  // Safety fallback: Ensure at least one enemy if budget permitted
  if (counts.size === 0 && tierPool.length) {
    const fallback = pick(rng, tierPool)
    counts.set(fallback, 1)
  }

  return [...counts.entries()].map(([template, count]) => ({ template, name: ENEMY_TEMPLATES[template].name, count }))
}

/** A complete fallback spec for a theme (used offline and to fill gaps in AI output). */
export function defaultSpec(
  theme: Theme,
  name: string,
  description: string,
  difficulty: Difficulty,
  partyLevel: number,
  seed = name,
  overrides?: Partial<Pick<SceneSpec, 'layout' | 'waterway' | 'verticality' | 'roomStructure' | 'coverDensity' | 'size'>>
): SceneSpec {
  const rng = mulberry32(hashString(seed))
  const layout = overrides?.layout ?? defaultLayout(theme, `${name} ${description} ${seed}`)
  const structures = inferStructuresForScene(theme, layout, name, description, rng)
  const peaceful = isPeacefulTheme(theme) || (theme === 'forest' && difficulty === 'none')

  // Starting hubs / peaceful themes have 0 enemies and friendly NPCs
  const enemies = peaceful || difficulty === 'none' ? [] : buildEncounter(theme, difficulty, partyLevel, rng, `${name} ${description}`)
  const npcs = THEME_DEFAULT_NPCS[theme]?.map((n) => ({ ...n })) ?? []
  const mood = theme === 'tavern' ? 'warm' : theme === 'forest' || theme === 'village' || theme === 'plains' ? 'bright' : INTERIOR_THEMES.includes(theme) || theme === 'cavern' ? 'dim' : 'bright'

  const isSpaceShip = theme === 'space' || /\b(spaceship|space\s*ship|starship|cruiser|dreadnought|voidship|star\s*vessel)\b/i.test(`${name} ${description}`)
  const isNauticalShip = !isSpaceShip && (theme === 'ocean' || /\b(ship|galleon|deck|vessel|flagship|frigate|caravel|sloop|corsair|brigantine)\b/i.test(`${name} ${description}`))
  const isSkyShip = !isSpaceShip && !isNauticalShip && (theme === 'sky' || /\b(skyship|sky\s*ship|airship|dirigible|cloud\s*cruiser|aether\s*ship|flying\s*ship)\b/i.test(`${name} ${description}`))
  let props: SceneSpec['props'] = THEME_PROPS[theme].map((p) => ({ ...p }))
  if (isSpaceShip && theme === 'space') {
    props = [
      { type: 'warp_core', count: 1, placement: 'high_ground' },
      { type: 'sci_fi_console', count: 2, placement: 'edge' },
      { type: 'cryo_pod', count: 2, placement: 'edge' },
      { type: 'conduit_pipe', count: 4, placement: 'edge' },
      { type: 'stasis_obelisk', count: 2, placement: 'flanking' },
      { type: 'airlock_door', count: 2, placement: 'edge' },
    ]
  } else if (isNauticalShip) {
    props = [
      { type: 'ship_mast', count: 2, placement: 'center' },
      { type: 'ship_wheel', count: 1, placement: 'high_ground' },
      { type: 'cargo_net', count: 3, placement: 'edge' },
      { type: 'ship_anchor', count: 1, placement: 'edge' },
      { type: 'barrel', count: 4, placement: 'clustered' },
      { type: 'crate', count: 4, placement: 'clustered' },
    ]
  } else if (isSkyShip && theme === 'sky') {
    props = [
      { type: 'celestial_orrery', count: 1, placement: 'high_ground' },
      { type: 'wind_turbine_aeolian', count: 2, placement: 'flanking' },
      { type: 'winged_reliquary', count: 1, placement: 'north' },
      { type: 'cargo_net', count: 3, placement: 'edge' },
      { type: 'barrel', count: 4, placement: 'clustered' },
      { type: 'crate', count: 4, placement: 'clustered' },
    ]
  }

  const size: SceneSpec['size'] =
    overrides?.size ??
    (structures.length >= 2
      ? 'large'
      : structures.length === 1 || ['plains', 'forest', 'village', 'desert', 'mountain', 'swamp', 'island', 'city', 'cyberpunk', 'steampunk'].includes(theme)
        ? 'large'
        : 'medium')

  const spec: SceneSpec = {
    name,
    description,
    theme,
    layout,
    size,
    mood,
    ...(overrides?.waterway && overrides.waterway !== 'none' ? { waterway: overrides.waterway } : {}),
    ...(overrides?.verticality ? { verticality: overrides.verticality } : {}),
    ...(overrides?.roomStructure ? { roomStructure: overrides.roomStructure } : {}),
    ...(overrides?.coverDensity ? { coverDensity: overrides.coverDensity } : {}),
    props,
    structures,
    interactables: THEME_INTERACTABLES[theme].map((i) => ({ ...i })),
    enemies,
    npcs,
    exits: [
      { label: 'The way you came', leadsTo: 'back the way the party came', side: 'south' },
      { label: 'Onward', leadsTo: 'deeper into the unknown', side: 'north' },
    ],
  }
  enrichSpecFromStoryContext(spec)
  return spec
}

const PROP_TYPE_ALIASES: Record<string, ObstacleType> = {
  wagon: 'merchant_wagon',
  cart: 'merchant_wagon',
  caravan: 'merchant_wagon',
  anvil: 'blacksmith_anvil',
  forge_anvil: 'blacksmith_anvil',
  candelabra: 'gothic_candelabra',
  holo_table: 'holo_command_table',
  hologram_table: 'holo_command_table',
  server_rack: 'server_mainframe',
  mainframe: 'server_mainframe',
  data_rack: 'server_mainframe',
  cryo_tube: 'cryo_pod',
  stasis_pod: 'cryo_pod',
  plasma_conduit: 'conduit_pipe',
  power_conduit: 'conduit_pipe',
  neon_pylon: 'cyber_street_light',
  vending_kiosk: 'neon_kiosk',
  trash_dumpster: 'dumpster',
  treasure_pile: 'treasure_hoard',
  gold_pile: 'treasure_hoard',
  loot_pile: 'treasure_hoard',
  coral_outcrop: 'coral_reef',
  sun_dial: 'celestial_orrery',
  sundial: 'celestial_orrery',
  cloud_pillar: 'pillar',
  demonic_cage: 'gibbet_cage',
  hanging_cage: 'gibbet_cage',
  skeleton_cage: 'gibbet_cage',
  ice_pillar: 'frozen_relic',
  frozen_statue: 'frozen_relic',
  fallen_log: 'hollow_log',
  log: 'hollow_log',
  chair: 'pew_bench',
  bench: 'pew_bench',
  pew: 'pew_bench',
  benches: 'pew_bench',
  stool: 'table',
  dining_table: 'table',
  bar: 'bar_counter',
  taproom_bar: 'bar_counter',
  tavern_bar: 'bar_counter',
  counter: 'bar_counter',
  bunk: 'bed',
  bunk_bed: 'bed',
  cot: 'bed',
  cabinet: 'wardrobe',
  armoire: 'wardrobe',
  cupboard: 'wardrobe',
  closet: 'wardrobe',
  desk: 'study_desk',
  writing_desk: 'study_desk',
  lectern: 'altar_lectern',
  podium: 'altar_lectern',
  potion_shelf: 'potion_rack',
  alchemy_shelf: 'potion_rack',
  apothecary_shelf: 'potion_rack',
  wine_cask: 'wine_rack',
  wine_cellar: 'wine_rack',
  bottle_rack: 'wine_rack',
  war_table: 'planning_map_table',
  map_table: 'planning_map_table',
  strategy_table: 'planning_map_table',
  dummy: 'training_dummy',
  sparring_dummy: 'training_dummy',
  practice_dummy: 'training_dummy',
  cell_bars: 'prison_bars',
  jail_bars: 'prison_bars',
  iron_bars: 'prison_bars',
  beam: 'timber_post',
  support_beam: 'timber_post',
  wooden_post: 'timber_post',
  wood_pillar: 'timber_post',
  catapult: 'siege_catapult',
  trebuchet: 'siege_catapult',
  ballista: 'ballista_turret',
  turret: 'ballista_turret',
  watchtower: 'wooden_watchtower',
  lookout_tower: 'wooden_watchtower',
  pavilion: 'camp_tent_pavilion',
  command_tent: 'camp_tent_pavilion',
  crane: 'crane_gantry',
  hoist: 'crane_gantry',
  gargoyle: 'statue_gargoyle_perch',
  banner: 'banner_war_standard',
  war_banner: 'banner_war_standard',
}

/** Normalizes loose AI prop aliases (e.g. 'bar', 'lectern', 'beam') to canonical ObstacleType IDs. */
export function normalizeObstacleType(raw: string): ObstacleType {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
  return PROP_TYPE_ALIASES[key] ?? (key as ObstacleType)
}

/** Synthesizes story-appropriate terrain features, intentional prop setpieces, and tactical enemy placements from narrative context. */
export function enrichSpecFromStoryContext(spec: SceneSpec): void {
  const storyText = `${spec.name || ''} ${spec.description || ''}`.toLowerCase()
  const theme = spec.theme
  const allowed = new Set<ObstacleType>(THEME_ALLOWED_OBSTACLES[theme] ?? [])
  const canUse = (t: ObstacleType) => allowed.size === 0 || allowed.has(t)
  const isNavalShip =
    theme === 'ocean' ||
    theme === 'sky' ||
    theme === 'space' ||
    /\b(ship|galleon|vessel|airship|starship|cruiser|frigate|sloop)\b/.test(storyText)
  const isTavernInterior = theme === 'tavern'

  // 1. Inject story-driven terrain features when none were explicitly specified
  if (!isNavalShip && !isTavernInterior && (!spec.terrainFeatures || spec.terrainFeatures.length === 0)) {
    const inferredFeatures: SceneTerrainFeatureSpec[] = []
    if (/\b(caravan|convoy|wagon|highway|road|ambush|escort)\b/.test(storyText)) {
      inferredFeatures.push({ kind: 'road', position: 'center' })
      inferredFeatures.push({ kind: 'ambush_balcony', position: 'flanks' })
    } else if (/\b(siege|breach|battlement|rampart|fortress|citadel|assault|garrison)\b/.test(storyText)) {
      inferredFeatures.push({ kind: 'collapsed_breach', position: 'center' })
      inferredFeatures.push({ kind: 'sniper_nest', position: 'north' })
    } else if (/\b(ritual|cult|summon|sacrific|sanctum|coven|necroman|altar)\b/.test(storyText)) {
      inferredFeatures.push({ kind: 'ritual_dais', position: 'center' })
    } else if (/\b(camp|encampment|bivouac|outpost|warband|raider)\b/.test(storyText)) {
      inferredFeatures.push({ kind: 'camp_perimeter', position: 'center' })
    } else if (
      !['bridge_crossing', 'sewer_canal', 'cistern_hub', 'tiered_aqueduct', 'dockside_pier'].includes(spec.layout) &&
      /\b(dock|wharf|canal|cistern|aqueduct|harbor|pier|sump)\b/.test(storyText)
    ) {
      inferredFeatures.push({ kind: 'canal', position: 'center', orientation: 'ew', surface: 'water', width: 2 })
      inferredFeatures.push({ kind: 'bridge', position: 'center', orientation: 'ns' })
    }
    if (inferredFeatures.length > 0) {
      spec.terrainFeatures = inferredFeatures
    }
  }

  // 2. Inject intentional story setpiece formations when props are sparse or generic
  if (!isNavalShip && !isTavernInterior && (!spec.intentionalProps || spec.props.length <= 2)) {
    const additions: SceneSpec['props'] = []
    if (/\b(caravan|convoy|wagon|ambush|escort)\b/.test(storyText)) {
      if (canUse('merchant_wagon')) additions.push({ type: 'merchant_wagon', count: 3, placement: 'convoy' })
      if (canUse('barricade')) additions.push({ type: 'barricade', count: 3, placement: 'ambush_corridor' })
      if (canUse('barrel')) additions.push({ type: 'barrel', count: 3, placement: 'clustered' })
    } else if (/\b(siege|breach|battlement|rampart|fortress|citadel|assault)\b/.test(storyText)) {
      if (canUse('siege_catapult')) additions.push({ type: 'siege_catapult', count: 2, placement: 'siege_line' })
      if (canUse('ballista_turret')) additions.push({ type: 'ballista_turret', count: 2, placement: 'high_ground' })
      if (canUse('banner_war_standard')) additions.push({ type: 'banner_war_standard', count: 2, placement: 'flanking' })
      if (canUse('barricade')) additions.push({ type: 'barricade', count: 4, placement: 'barricade_line' })
    } else if (/\b(ritual|cult|summon|sacrific|coven|necroman)\b/.test(storyText)) {
      if (canUse('arcane_circle')) additions.push({ type: 'arcane_circle', count: 1, placement: 'center' })
      if (canUse('brazier_pedestal')) additions.push({ type: 'brazier_pedestal', count: 4, placement: 'ritual_circle' })
      if (canUse('gibbet_cage')) additions.push({ type: 'gibbet_cage', count: 2, placement: 'corner' })
    } else if (/\b(alchem(y|ist)|laboratory|plague|potion|apothecary|brew)\b/.test(storyText)) {
      if (canUse('alchemist_workbench')) additions.push({ type: 'alchemist_workbench', count: 2, placement: 'colonnade' })
      if (canUse('arcane_circle')) additions.push({ type: 'arcane_circle', count: 1, placement: 'center' })
      if (canUse('barrel')) additions.push({ type: 'barrel', count: 3, placement: 'clustered' })
    } else if (/\b(dock|wharf|crane|cargo|smuggl|warehouse|shipyard)\b/.test(storyText)) {
      if (canUse('crane_gantry')) additions.push({ type: 'crane_gantry', count: 2, placement: 'north' })
      if (canUse('crate')) additions.push({ type: 'crate', count: 4, placement: 'clustered' })
      if (canUse('barrel')) additions.push({ type: 'barrel', count: 3, placement: 'edge' })
    } else if (/\b(hoard|treasury|dragon|vault|loot|plunder)\b/.test(storyText)) {
      if (canUse('treasure_hoard')) additions.push({ type: 'treasure_hoard', count: 3, placement: 'high_ground' })
      if (canUse('collapse_trap')) additions.push({ type: 'collapse_trap', count: 2, placement: 'ambush_corridor' })
    } else if (/\b(mainframe|server|data\s*center|hack|cyber\s*vault|corporate\s*lab|command\s*center)\b/.test(storyText)) {
      if (canUse('holo_command_table')) additions.push({ type: 'holo_command_table', count: 1, placement: 'center' })
      if (canUse('server_mainframe')) additions.push({ type: 'server_mainframe', count: 4, placement: 'colonnade' })
    } else if (/\b(camp|encampment|bivouac|outpost|warband)\b/.test(storyText)) {
      if (canUse('camp_tent_pavilion')) additions.push({ type: 'camp_tent_pavilion', count: 1, placement: 'north' })
      if (canUse('wooden_watchtower')) additions.push({ type: 'wooden_watchtower', count: 2, placement: 'corner' })
      if (canUse('banner_war_standard')) additions.push({ type: 'banner_war_standard', count: 2, placement: 'encampment_ring' })
    }

    if (/\b(villa|backroom|estate|manor|mansion|palace|study|office|hideout|safehouse|parlor|cabana|salon)\b/.test(storyText)) {
      if (NATURAL_OUTDOOR_BIOMES.includes(theme)) {
        if (!spec.structures || spec.structures.length === 0) {
          const structKind: StructureKind =
            theme === 'island' || theme === 'desert'
              ? 'temple_sanctum'
              : theme === 'mountain' || theme === 'swamp'
                ? 'ruined_keep'
                : theme === 'forest'
                  ? 'cottage'
                  : 'tavern_inn'
          spec.structures = [{
            kind: structKind,
            name: theme === 'island' ? 'Coastal Villa Manor' : theme === 'desert' ? 'Desert Villa Manor' : 'Estate Manor',
            placement: 'north',
            width: 12,
            depth: 9,
          }]
        }
        // Only add exterior biome-appropriate props outside the building; multi-room interior
        // furnishing is built cleanly inside spec.structures with architectural floors & partitions.
        if (theme === 'island') {
          if (canUse('palm_tree')) additions.push({ type: 'palm_tree', count: 4, placement: 'edge' })
          if (canUse('tiki_torch')) additions.push({ type: 'tiki_torch', count: 4, placement: 'avenue_flank' })
          if (canUse('coral_reef')) additions.push({ type: 'coral_reef', count: 2, placement: 'south' })
          if (canUse('barrel')) additions.push({ type: 'barrel', count: 2, placement: 'clustered' })
          if (canUse('crate')) additions.push({ type: 'crate', count: 2, placement: 'clustered' })
        } else if (theme === 'desert') {
          if (canUse('palm_tree')) additions.push({ type: 'palm_tree', count: 3, placement: 'edge' })
          if (canUse('brazier_pedestal')) additions.push({ type: 'brazier_pedestal', count: 4, placement: 'avenue_flank' })
          if (canUse('barrel')) additions.push({ type: 'barrel', count: 2, placement: 'clustered' })
          if (canUse('crate')) additions.push({ type: 'crate', count: 2, placement: 'clustered' })
        } else {
          if (canUse('tree')) additions.push({ type: 'tree', count: 3, placement: 'edge' })
          if (canUse('brazier_pedestal')) additions.push({ type: 'brazier_pedestal', count: 4, placement: 'avenue_flank' })
          if (canUse('barrel')) additions.push({ type: 'barrel', count: 2, placement: 'clustered' })
          if (canUse('crate')) additions.push({ type: 'crate', count: 2, placement: 'clustered' })
        }
      } else {
        if (canUse('table')) additions.push({ type: 'table', count: 2, placement: 'clustered' })
        if (canUse('bookshelf')) additions.push({ type: 'bookshelf', count: 2, placement: 'edge' })
        if (canUse('brazier_pedestal')) additions.push({ type: 'brazier_pedestal', count: 2, placement: 'flanking' })
        if (canUse('weapon_rack')) additions.push({ type: 'weapon_rack', count: 1, placement: 'edge' })
        if (canUse('treasure_hoard')) additions.push({ type: 'treasure_hoard', count: 1, placement: 'north' })
      }
    }

    if (additions.length > 0) {
      const existingTypes = new Set(spec.props.map((p) => p.type))
      const merged = [...spec.props]
      for (const add of additions) {
        if (!existingTypes.has(add.type)) {
          merged.push(add)
          existingTypes.add(add.type)
        }
      }
      spec.props = merged.slice(0, 24)
      spec.intentionalProps = true
    }
  }

  // 3. Assign tactical enemy placements from enemy archetypes when omitted or generic
  for (const enemy of spec.enemies) {
    if (enemy.placement && enemy.placement !== 'random') continue
    const eText = `${enemy.name || ''} ${enemy.template || ''}`
    if (/\b(archer|sniper|crossbow|ranger|gunner|artiller|mage|wizard|sorcerer|warlock|shaman|necromancer|priest|acolyte|turret|eye)\b/i.test(eText)) {
      enemy.placement = 'high_ground'
    } else if (
      enemy.isBoss ||
      /\b(boss|lord|king|queen|chief|captain|general|commander|high\s+priest|archmage|dragon|tyrant|overseer)\b/i.test(eText)
    ) {
      enemy.placement = 'center'
    } else if (/\b(guard|shield|brute|golem|knight|enforcer|berserker|warrior|sentinel|paladin)\b/i.test(eText)) {
      enemy.placement = 'chokepoint'
    }
  }
}

/** Coerces arbitrary (AI-produced) JSON into a valid SceneSpec. */
export function sanitizeSpec(raw: any, fallbackTheme: Theme = 'ruins'): SceneSpec {
  const rawThemeStr = typeof raw?.theme === 'string' ? raw.theme.toLowerCase().trim() : ''
  const normalizedTheme =
    rawThemeStr === 'futuristic_city' || rawThemeStr === 'future_city' || rawThemeStr === 'futuristic' || rawThemeStr === 'neon_city'
      ? 'cyberpunk'
      : rawThemeStr === 'modern_city' || rawThemeStr === 'urban' || rawThemeStr === 'metropolis'
        ? 'city'
        : rawThemeStr === 'clockwork' || rawThemeStr === 'brass_city' || rawThemeStr === 'steam_city' || rawThemeStr === 'victorian'
          ? 'steampunk'
          : rawThemeStr
  const theme: Theme = THEMES.includes(normalizedTheme as Theme) ? (normalizedTheme as Theme) : fallbackTheme
  const layouts: SceneLayout[] = [
    'room',
    'hall',
    'cave',
    'open',
    'crossroads',
    'chasm',
    'cathedral',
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
  ]
  const mapShapes: MapShape[] = [
    'standard',
    'wide_boulevard',
    'deep_corridor',
    'l_bend',
    't_junction',
    'crescent',
    'hourglass',
    'diagonal_pass',
  ]
  const terrainFeatureKinds: TerrainFeatureKind[] = [
    'road',
    'highway',
    'alley',
    'river',
    'canal',
    'bridge',
    'plaza',
    'elevated_terrace',
    'sunken_pit',
    'chasm_cut',
    'hazard_zone',
    'cliff_ledge',
    'island_platform',
    'ritual_dais',
    'ambush_balcony',
    'secret_alcove',
    'sniper_nest',
    'collapsed_breach',
    'camp_perimeter',
  ]
  const featureOrientations = ['ns', 'ew', 'diagonal'] as const
  const featurePositions = ['center', 'north', 'south', 'east', 'west', 'flanks'] as const
  const surfaceAndFloorKinds = new Set<string>([
    'water',
    'fire',
    'ice',
    'poison',
    'mud',
    'blessed',
    'lava',
    'abyss_void',
    'wood',
    'stone',
    'cobble',
    'marble',
    'carpet',
    'metal',
    'sandstone',
    'checker',
  ])
  const sizes: SceneSpec['size'][] = ['small', 'medium', 'large', 'huge']
  const moods: SceneSpec['mood'][] = ['bright', 'dim', 'dark', 'eerie', 'warm', 'misty']
  const obstacleTypes = Object.keys(OBSTACLE_HEIGHT) as ObstacleType[]
  const interactableTypes: InteractableType[] = [
    'chest',
    'door',
    'lever',
    'altar',
    'brazier',
    'bookstand',
    'corpse',
    'campfire',
    'portal',
    'well',
    'sign',
    'pressure_plate',
    'push_block',
    'rune_pillar',
    'crystal_beacon',
    'mirror_prism',
    'cracked_wall',
    'drawbridge',
    'chime_bell',
    'sluice_valve',
    'keyhole_pedestal',
  ]
  const placements: PlacementZone[] = [
    'center',
    'edge',
    'corner',
    'random',
    'north',
    'south',
    'east',
    'west',
    'flanking',
    'high_ground',
    'chokepoint',
    'clustered',
    'ring',
    'row_north',
    'row_south',
    'row_east',
    'row_west',
    'avenue_flank',
    'line_ns',
    'line_ew',
    'curbside',
    'convoy',
    'sidewalk_row',
    'market_row',
    'colonnade',
    'barricade_line',
    'encampment_ring',
    'ambush_corridor',
    'ritual_circle',
    'siege_line',
  ]
  const structureKinds: StructureKind[] = [
    'cottage',
    'tavern_inn',
    'barn',
    'stone_dungeon',
    'ruined_keep',
    'temple_sanctum',
    'smithy_shop',
    'guard_barracks',
    'tech_bunker',
    'wizard_tower',
    'watchtower_post',
    'market_bazaar',
  ]
  const structurePlacements = ['north', 'northwest', 'northeast', 'center', 'west', 'east', 'southwest', 'southeast', 'south'] as const
  const sides = ['north', 'south', 'east', 'west'] as const
  const str = (v: any, d: string, max = 400) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : d)
  const arr = (v: any) => (Array.isArray(v) ? v : [])

  let npcs: SceneSpec['npcs'] = arr(raw?.npcs)
    .slice(0, 4)
    .map((n: any) => ({
      name: str(n?.name, 'Stranger', 40),
      description: str(n?.description, 'A wary stranger.', 240),
      disposition: ['friendly', 'neutral', 'hostile'].includes(n?.disposition) ? n.disposition : 'neutral',
      role: n?.role ? str(n?.role, 'Wanderer', 80) : undefined,
      dialogue: n?.dialogue ? str(n?.dialogue, '', 500) : undefined,
      lore: n?.lore ? str(n?.lore, '', 500) : undefined,
      placement: placements.includes(n?.placement) ? (n.placement as PlacementZone) : undefined,
      x: typeof n?.x === 'number' && Number.isFinite(n.x) ? Math.round(n.x) : undefined,
      z: typeof n?.z === 'number' && Number.isFinite(n.z) ? Math.round(n.z) : undefined,
      ...(n?.gender === 'female' || n?.gender === 'male' || n?.gender === 'nonbinary' ? { gender: n.gender } : {}),
      ...(n?.bodyFrame === 'feminine' || n?.bodyFrame === 'masculine' || n?.bodyFrame === 'androgynous' ? { bodyFrame: n.bodyFrame } : {}),
      ...(typeof n?.race === 'string' ? { race: n.race as RaceId } : {}),
      ...(typeof n?.hairStyle === 'string' ? { hairStyle: n.hairStyle as HairStyle } : {}),
    }))

  // If peaceful theme (or forest camp) and AI didn't provide NPCs, inject default NPCs
  if (!npcs.length && THEME_DEFAULT_NPCS[theme]) {
    npcs = THEME_DEFAULT_NPCS[theme].map((n) => ({ ...n }))
  }

  // Filter props so themes don't get incongruous obstacles (e.g. sarcophagi in a tavern)
  const allowedTypes = new Set<ObstacleType>([
    ...(THEME_ALLOWED_OBSTACLES[theme] || []),
    ...THEME_PROPS[theme].map((p) => p.type),
    'wall',
  ])
  let props: SceneSpec['props'] = arr(raw?.props)
    .map((p: any) => {
      const rawTypeStr = typeof p?.type === 'string' ? p.type.toLowerCase().trim() : ''
      const normalizedType = PROP_TYPE_ALIASES[rawTypeStr] ?? rawTypeStr
      return { ...p, type: normalizedType }
    })
    .filter((p: any) => obstacleTypes.includes(p?.type))
    .slice(0, 24)
    .map((p: any) => {
      const safeType = allowedTypes.has(p.type) ? (p.type as ObstacleType) : toThematicObstacle(theme, p.type as ObstacleType)
      const rawPlacement = placements.includes(p.placement) ? (p.placement as PlacementZone) : undefined
      return {
        type: safeType,
        count: Math.max(1, Math.min(16, Math.round(Number(p.count) || 1))),
        placement: rawPlacement === 'random' ? undefined : rawPlacement,
        x: typeof p.x === 'number' && Number.isFinite(p.x) ? Math.round(p.x) : undefined,
        z: typeof p.z === 'number' && Number.isFinite(p.z) ? Math.round(p.z) : undefined,
        endX: typeof p.endX === 'number' && Number.isFinite(p.endX) ? Math.round(p.endX) : undefined,
        endZ: typeof p.endZ === 'number' && Number.isFinite(p.endZ) ? Math.round(p.endZ) : undefined,
        spacing: typeof p.spacing === 'number' && Number.isFinite(p.spacing) ? Math.max(1, Math.min(6, Math.round(p.spacing))) : undefined,
        rot: typeof p.rot === 'number' && Number.isFinite(p.rot) ? Math.round(p.rot) : undefined,
      }
    })

  const resolvedName = str(raw?.name, 'Uncharted Place', 60)
  const resolvedDesc = str(raw?.description, 'An unfamiliar place.')
  const rawStoryText = `${resolvedName} ${resolvedDesc}`
  const isOutdoorBuildingScene = NATURAL_OUTDOOR_BIOMES.includes(theme) && BUILDING_SCENE_REGEX.test(rawStoryText)
  let resolvedLayout: SceneLayout = layouts.includes(raw?.layout) ? raw.layout : defaultLayout(theme, rawStoryText)
  const convertedWalledOutdoorLayout =
    NATURAL_OUTDOOR_BIOMES.includes(theme) && WALLED_INDOOR_LAYOUTS.includes(resolvedLayout)
  if (convertedWalledOutdoorLayout) {
    // Never trap a sandy beach, forest, plains, or desert map inside a full-perimeter stone box;
    // instead generate open natural grounds + a multi-room walkable structure.
    resolvedLayout = outdoorBuildingFallbackLayout(theme)
  } else if (isOutdoorBuildingScene && !['homestead', 'oasis_sanctum', 'dungeon_outpost', 'village_square', 'open', 'crossroads'].includes(resolvedLayout)) {
    resolvedLayout = outdoorBuildingFallbackLayout(theme)
  }

  const rawDmPropCount = props.length
  const hasDmProps = Array.isArray(raw?.props) && rawDmPropCount > 0
  if (!props.length && raw?.intentionalProps !== true) {
    props = THEME_PROPS[theme].map((p) => ({ ...p }))
  }

  const terrainFeatures: SceneTerrainFeatureSpec[] = arr(raw?.terrainFeatures)
    .filter((f: any) => terrainFeatureKinds.includes(f?.kind))
    .slice(0, 8)
    .map((f: any) => ({
      kind: f.kind as TerrainFeatureKind,
      orientation: featureOrientations.includes(f?.orientation) ? f.orientation : undefined,
      position: featurePositions.includes(f?.position) ? f.position : undefined,
      surface: typeof f?.surface === 'string' && surfaceAndFloorKinds.has(f.surface) ? (f.surface as SurfaceType | FloorMaterialKind) : undefined,
      width: typeof f?.width === 'number' && Number.isFinite(f.width) ? Math.max(1, Math.min(8, Math.round(f.width))) : undefined,
    }))
  const hasExplicitTerrainFeatures = terrainFeatures.length > 0
  if (
    !hasExplicitTerrainFeatures &&
    !['bridge_crossing', 'sewer_canal', 'cistern_hub', 'tiered_aqueduct', 'dockside_pier'].includes(resolvedLayout) &&
    theme !== 'ocean' &&
    theme !== 'space' &&
    /\b(canal|cistern|sump|aqueduct|waterway|sewer\s*channel)\b/i.test(`${resolvedName} ${resolvedDesc}`)
  ) {
    terrainFeatures.push({ kind: 'canal', orientation: 'ew', surface: 'water', width: 2 })
  }

  const formationZones = new Set<PlacementZone>([
    'row_north',
    'row_south',
    'row_east',
    'row_west',
    'avenue_flank',
    'line_ns',
    'line_ew',
    'curbside',
    'convoy',
    'sidewalk_row',
    'market_row',
    'colonnade',
    'barricade_line',
    'encampment_ring',
    'ambush_corridor',
    'ritual_circle',
    'siege_line',
  ])
  const hasFormationOrCoords = props.some(
    (p) => (p.placement && formationZones.has(p.placement)) || typeof p.x === 'number'
  )
  if (rawDmPropCount > 0 && rawDmPropCount < 4 && !hasFormationOrCoords && raw?.intentionalProps !== true) {
    const existingTypes = new Set(props.map((p) => p.type))
    for (const defProp of THEME_PROPS[theme]) {
      if (!existingTypes.has(defProp.type)) {
        props.push({ ...defProp })
      }
    }
  }

  const mapShape: MapShape | undefined = mapShapes.includes(raw?.mapShape) ? (raw.mapShape as MapShape) : undefined
  const intentionalProps =
    raw?.intentionalProps === true ||
    hasExplicitTerrainFeatures ||
    (hasDmProps && (hasFormationOrCoords || rawDmPropCount >= 4))

  const structRng = mulberry32(hashString(`${resolvedName}|${resolvedDesc}|${theme}`))

  let structures: SceneStructureSpec[] = arr(raw?.structures)
    .filter((s: any) => structureKinds.includes(s?.kind))
    .slice(0, 3)
    .map((s: any) => ({
      kind: s.kind as StructureKind,
      name: s?.name ? str(s.name, s.kind, 50) : undefined,
      placement: structurePlacements.includes(s?.placement) ? s.placement : 'north',
      width: typeof s?.width === 'number' && Number.isFinite(s.width) ? Math.max(5, Math.min(12, Math.round(s.width))) : undefined,
      depth: typeof s?.depth === 'number' && Number.isFinite(s.depth) ? Math.max(5, Math.min(11, Math.round(s.depth))) : undefined,
      doorSide: sides.includes(s?.doorSide) ? s.doorSide : undefined,
    }))

  if (!structures.length && (convertedWalledOutdoorLayout || isOutdoorBuildingScene || !Array.isArray(raw?.structures))) {
    structures = inferStructuresForScene(
      theme,
      resolvedLayout,
      resolvedName,
      resolvedDesc,
      structRng,
      convertedWalledOutdoorLayout || isOutdoorBuildingScene ? false : intentionalProps
    )
  }
  if ((convertedWalledOutdoorLayout || isOutdoorBuildingScene) && structures.length === 1) {
    structures = [
      {
        ...structures[0],
        width: Math.max(11, structures[0].width ?? 11),
        depth: Math.max(9, structures[0].depth ?? 9),
      },
    ]
  }

  const defaultSizeForScene: SceneSpec['size'] =
    structures.length > 0 || ['plains', 'forest', 'village', 'desert', 'mountain', 'swamp', 'island', 'city', 'cyberpunk', 'steampunk'].includes(theme)
      ? 'large'
      : 'medium'
  const resolvedSize: SceneSpec['size'] = sizes.includes(raw?.size)
    ? (structures.length > 0 && raw.size === 'small' ? 'medium' : raw.size)
    : defaultSizeForScene

  const skyPreset: SkyPreset | undefined =
    typeof raw?.skyPreset === 'string' && SKY_PRESETS.includes(raw.skyPreset as SkyPreset)
      ? (raw.skyPreset as SkyPreset)
      : undefined
  const weather: WeatherType | undefined =
    typeof raw?.weather === 'string' && WEATHER_TYPES.includes(raw.weather as WeatherType)
      ? (raw.weather as WeatherType)
      : undefined
  const landmarkVista: LandmarkVista | undefined =
    typeof raw?.landmarkVista === 'string' && LANDMARK_VISTAS.includes(raw.landmarkVista as LandmarkVista)
      ? (raw.landmarkVista as LandmarkVista)
      : undefined
  const focalPoint: SceneSpec['focalPoint'] =
    raw?.focalPoint === 'north' || raw?.focalPoint === 'center' || raw?.focalPoint === 'high_ground'
      ? raw.focalPoint
      : raw?.focalPoint && typeof raw.focalPoint.x === 'number' && typeof raw.focalPoint.z === 'number'
        ? { x: Math.round(raw.focalPoint.x), z: Math.round(raw.focalPoint.z) }
        : undefined

  const validWaterways = ['none', 'straight_canal', 'winding_canal', 'forked_canal', 'flooded_basin'] as const
  const validVerticalities = ['flat', 'raised_catwalks', 'tiered_terraces', 'sunken_center'] as const
  const validRoomStructures = ['open', 'partitioned_rooms', 'alcove_galleries', 'cistern_hub'] as const
  const validCoverDensities = ['sparse', 'moderate', 'dense'] as const
  const waterway = validWaterways.includes(raw?.waterway) ? (raw.waterway as SceneSpec['waterway']) : undefined
  const verticality = validVerticalities.includes(raw?.verticality) ? (raw.verticality as SceneSpec['verticality']) : undefined
  const roomStructure = validRoomStructures.includes(raw?.roomStructure) ? (raw.roomStructure as SceneSpec['roomStructure']) : undefined
  const coverDensity = validCoverDensities.includes(raw?.coverDensity) ? (raw.coverDensity as SceneSpec['coverDensity']) : undefined

  const spec: SceneSpec = {
    name: resolvedName,
    description: resolvedDesc,
    theme,
    layout: resolvedLayout,
    size: resolvedSize,
    mood: moods.includes(raw?.mood) ? raw.mood : (theme === 'tavern' ? 'warm' : theme === 'plains' || theme === 'village' || theme === 'forest' ? 'bright' : 'dim'),
    ...(skyPreset ? { skyPreset } : {}),
    ...(weather ? { weather } : {}),
    ...(landmarkVista ? { landmarkVista } : {}),
    ...(focalPoint ? { focalPoint } : {}),
    ...(waterway ? { waterway } : {}),
    ...(verticality ? { verticality } : {}),
    ...(roomStructure ? { roomStructure } : {}),
    ...(coverDensity ? { coverDensity } : {}),
    mapShape,
    terrainFeatures: terrainFeatures.length ? terrainFeatures : undefined,
    intentionalProps,
    props,
    structures,
    interactables: arr(raw?.interactables)
      .filter((i: any) => interactableTypes.includes(i?.type))
      .slice(0, 12)
      .map((i: any) => ({
        type: i.type,
        name: str(i.name, i.type, 50),
        description: str(i.description, `A ${i.type}.`, 240),
        placement: placements.includes(i.placement) ? (i.placement as PlacementZone) : 'random',
        x: typeof i.x === 'number' && Number.isFinite(i.x) ? Math.round(i.x) : undefined,
        z: typeof i.z === 'number' && Number.isFinite(i.z) ? Math.round(i.z) : undefined,
        state: typeof i.state === 'string' ? (i.state as any) : undefined,
        hidden: !!i.hidden,
        rot: typeof i.rot === 'number' && Number.isFinite(i.rot) ? ((((Math.round(i.rot / 90) * 90) % 360) + 360) % 360) as 0 | 90 | 180 | 270 : undefined,
        value: typeof i.value === 'string' || typeof i.value === 'number' ? (typeof i.value === 'string' ? str(i.value, '', 40) : i.value) : undefined,
        targetValue: typeof i.targetValue === 'string' || typeof i.targetValue === 'number' ? i.targetValue : undefined,
        puzzleId: typeof i.puzzleId === 'string' ? str(i.puzzleId, '', 40) : undefined,
        element: typeof i.element === 'string' ? (i.element as any) : undefined,
        blocksMovement: typeof i.blocksMovement === 'boolean' ? i.blocksMovement : undefined,
        inspectDC: typeof i.inspectDC === 'number' && Number.isFinite(i.inspectDC) ? i.inspectDC : undefined,
        skillHint: typeof i.skillHint === 'string' ? (i.skillHint as any) : undefined,
        span: i.span && typeof i.span.w === 'number' && typeof i.span.d === 'number' ? { w: Math.round(i.span.w), d: Math.round(i.span.d) } : undefined,
        secretNote: typeof i.secretNote === 'string' ? str(i.secretNote, '', 240) : undefined,
      })),
    enemies: arr(raw?.enemies)
      .filter((e: any) => ENEMY_TEMPLATE_IDS.includes(e?.template))
      .slice(0, 4)
      .map((e: any) => ({
        template: e.template,
        name: str(e.name, ENEMY_TEMPLATES[e.template as EnemyTemplateId].name, 40),
        count: Math.max(1, Math.min(4, Math.round(Number(e.count) || 1))),
        placement: placements.includes(e?.placement) ? (e.placement as PlacementZone) : undefined,
        x: typeof e?.x === 'number' && Number.isFinite(e.x) ? Math.round(e.x) : undefined,
        z: typeof e?.z === 'number' && Number.isFinite(e.z) ? Math.round(e.z) : undefined,
        isBoss: typeof e?.isBoss === 'boolean' ? e.isBoss : undefined,
      })),
    npcs,
    exits: arr(raw?.exits)
      .slice(0, 4)
      .map((x: any) => ({
        label: str(x?.label, 'Path', 40),
        leadsTo: str(x?.leadsTo, 'somewhere unknown', 120),
        side: sides.includes(x?.side) ? x.side : 'north',
        locked: typeof x?.locked === 'boolean' ? x.locked : undefined,
        lockReason: typeof x?.lockReason === 'string' ? str(x.lockReason, '', 160) : undefined,
        unlockedByPuzzleId: typeof x?.unlockedByPuzzleId === 'string' ? str(x.unlockedByPuzzleId, '', 40) : undefined,
      })),
    puzzle: raw?.puzzle && typeof raw.puzzle === 'object'
      ? {
        enabled: typeof raw.puzzle.enabled === 'boolean' ? raw.puzzle.enabled : true,
        archetype: (
          ['auto', 'weight_plates', 'light_beam', 'elemental_braziers', 'symbol_sequence', 'water_sluice', 'chime_melody', 'secret_breach', 'ranged_drawbridge'].includes(raw.puzzle.archetype)
            ? raw.puzzle.archetype
            : 'auto'
        ) as PuzzleArchetype | 'auto',
        difficulty: ['easy', 'medium', 'hard'].includes(raw.puzzle.difficulty) ? raw.puzzle.difficulty : 'medium',
        themeHook: typeof raw.puzzle.themeHook === 'string' ? str(raw.puzzle.themeHook, '', 80) : undefined,
        lockPrimaryExit: typeof raw.puzzle.lockPrimaryExit === 'boolean' ? raw.puzzle.lockPrimaryExit : undefined,
      }
      : undefined,
  }
  if (!spec.exits.length) spec.exits = [{ label: 'Onward', leadsTo: 'deeper into the unknown', side: 'north' }]
  if (!spec.interactables.length) spec.interactables = THEME_INTERACTABLES[theme].map((i) => ({ ...i }))
  spec.interactables = spec.interactables.map((it) => sanitizeModernWellInteractable(sanitizeCampfireInteractable(it, theme, resolvedLayout), theme))
  if (!spec.interactables.some((i) => i.hidden) && spec.interactables.length < 8) {
    const secretSpec: SceneSpec['interactables'][number] =
      theme === 'steampunk'
        ? {
          type: 'chest',
          name: 'Concealed Brass Valve Cache',
          description: 'A hidden maintenance compartment tucked behind pressurized copper piping.',
          placement: 'corner',
          state: 'locked',
          hidden: true,
        }
        : theme === 'cyberpunk'
          ? {
            type: 'chest',
            name: 'Encrypted Sub-Grid Dead Drop',
            description: 'A shielded data-and-cred locker concealed beneath a loose deck plate.',
            placement: 'corner',
            state: 'locked',
            hidden: true,
          }
          : theme === 'city'
            ? {
              type: 'chest',
              name: 'Precinct Evidence Lockbox',
              description: 'A concealed steel dead-drop tucked behind the brickwork.',
              placement: 'corner',
              state: 'locked',
              hidden: true,
            }
            : theme === 'crypt' || theme === 'sanguine' || theme === 'ruins' || theme === 'castle' || theme === 'temple'
              ? {
                type: 'chest',
                name: 'Concealed Reliquary Hollow',
                description: 'A secret stone compartment hidden behind a loose mason block.',
                placement: 'corner',
                state: 'locked',
                hidden: true,
              }
              : {
                type: 'chest',
                name: 'Hidden Adventurer Cache',
                description: 'A well-concealed stash tucked out of plain sight.',
                placement: 'corner',
                state: 'closed',
                hidden: true,
              }
    spec.interactables.push(secretSpec)
  }

  // For peaceful starting themes, do NOT force enemies if not explicitly requested
  if (isPeacefulTheme(theme) && !raw?.enemies?.length) {
    spec.enemies = []
  } else if (!spec.enemies.length && raw?.difficulty && raw.difficulty !== 'none') {
    const partyLvl = Number(raw?.partyLevel) || 1
    const diffRng = mulberry32(hashString(spec.name + theme + String(raw.difficulty)))
    spec.enemies = buildEncounter(theme, raw.difficulty as Difficulty, partyLvl, diffRng, `${spec.name} ${spec.description}`)
  }

  // Cap total enemies at 6
  let total = 0
  spec.enemies = spec.enemies.filter((e) => {
    if (total >= 6) return false
    e.count = Math.min(e.count, 6 - total)
    total += e.count
    return true
  })
  enrichSpecFromStoryContext(spec)
  return spec
}

// ─────────────────────────────────────────── Builder

interface Ctx {
  w: number
  d: number
  rng: Rng
  obstacles: Obstacle[]
  /** 0 free, 1 obstacle, 2 reserved (keep clear) */
  cells: Uint8Array
  interactables: Interactable[]
}

function occupy(ctx: Ctx, o: Obstacle): boolean {
  const ow = o.w ?? 1
  const od = o.d ?? 1
  for (let x = o.x; x < o.x + ow; x++)
    for (let z = o.z; z < o.z + od; z++) {
      if (!inBounds(ctx, x, z)) return false
      const cell = ctx.cells[idx(ctx, x, z)]
      const isWalkablePassage = o.type === 'stairs' || o.type === 'archway' || o.type === 'ancient_root_arch' || o.type === 'rope_bridge'
      if (cell !== 0 && (cell !== 2 || !isWalkablePassage)) return false
    }
  for (let x = o.x; x < o.x + ow; x++) for (let z = o.z; z < o.z + od; z++) ctx.cells[idx(ctx, x, z)] = 1
  ctx.obstacles.push(o)
  return true
}

function reserve(ctx: Ctx, x: number, z: number, r = 0) {
  for (let dx = -r; dx <= r; dx++)
    for (let dz = -r; dz <= r; dz++) {
      if (inBounds(ctx, x + dx, z + dz) && ctx.cells[idx(ctx, x + dx, z + dz)] === 0) ctx.cells[idx(ctx, x + dx, z + dz)] = 2
    }
}

function freeCells(ctx: Ctx, filter?: (x: number, z: number) => boolean): GridPoint[] {
  const out: GridPoint[] = []
  for (let z = 1; z < ctx.d - 1; z++)
    for (let x = 1; x < ctx.w - 1; x++) if (ctx.cells[idx(ctx, x, z)] === 0 && (!filter || filter(x, z))) out.push({ x, z })
  return out
}

function nearWall(ctx: Ctx, x: number, z: number): boolean {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx
    const nz = z + dz
    if (!inBounds(ctx, nx, nz)) return true
    if (ctx.cells[idx(ctx, nx, nz)] === 1) return true
  }
  return false
}

/** Merge a set of boundary cells into straight wall runs. */
function addWallRuns(ctx: Ctx, allCells: GridPoint[], type: ObstacleType, h?: number) {
  const cells = allCells.filter((c) => inBounds(ctx, c.x, c.z) && ctx.cells[idx(ctx, c.x, c.z)] === 0)
  const set = new Set(cells.map((c) => `${c.x},${c.z}`))
  const used = new Set<string>()
  for (const c of cells) {
    const k = `${c.x},${c.z}`
    if (used.has(k)) continue
    // horizontal run
    let len = 1
    while (set.has(`${c.x + len},${c.z}`) && !used.has(`${c.x + len},${c.z}`)) len++
    if (len > 1) {
      for (let i = 0; i < len; i++) used.add(`${c.x + i},${c.z}`)
      occupy(ctx, { type, x: c.x, z: c.z, w: len, d: 1, h })
      continue
    }
    let dl = 1
    while (set.has(`${c.x},${c.z + dl}`) && !used.has(`${c.x},${c.z + dl}`)) dl++
    for (let i = 0; i < dl; i++) used.add(`${c.x},${c.z + i}`)
    occupy(ctx, { type, x: c.x, z: c.z, w: 1, d: dl, h })
  }
}

function exitCell(w: number, d: number, side: SceneSpec['exits'][number]['side'], slot: number, slots: number): GridPoint {
  const frac = (slot + 1) / (slots + 1)
  switch (side) {
    case 'north':
      return { x: Math.round(1 + frac * (w - 3)), z: 0 }
    case 'south':
      return { x: Math.round(1 + frac * (w - 3)), z: d - 1 }
    case 'west':
      return { x: 0, z: Math.round(1 + frac * (d - 3)) }
    case 'east':
      return { x: w - 1, z: Math.round(1 + frac * (d - 3)) }
  }
}

function blob(ctx: Ctx, cx: number, cz: number, r: number, type: ObstacleType) {
  for (let dx = -r; dx <= r; dx++)
    for (let dz = -r; dz <= r; dz++) {
      if (dx * dx + dz * dz > r * r + ctx.rng() * 2) continue
      occupy(ctx, { type, x: cx + dx, z: cz + dz })
    }
}

/** Remove (or split) every obstacle covering a cell so it becomes walkable. */
function clearCell(ctx: Ctx, x: number, z: number) {
  const next: Obstacle[] = []
  for (const o of ctx.obstacles) {
    if (o.type === 'stairs' || o.type === 'rope_bridge' || o.type === 'archway' || o.type === 'ancient_root_arch') {
      next.push(o)
      continue
    }
    const ow = o.w ?? 1
    const od = o.d ?? 1
    if (x < o.x || x >= o.x + ow || z < o.z || z >= o.z + od) {
      next.push(o)
      continue
    }
    // split into left / right / top / bottom remainders
    if (x > o.x) next.push({ ...o, x: o.x, z: o.z, w: x - o.x, d: od })
    if (x < o.x + ow - 1) next.push({ ...o, x: x + 1, z: o.z, w: o.x + ow - 1 - x, d: od })
    if (z > o.z) next.push({ ...o, x, z: o.z, w: 1, d: z - o.z })
    if (z < o.z + od - 1) next.push({ ...o, x, z: z + 1, w: 1, d: o.z + od - 1 - z })
  }
  ctx.obstacles = next
  ctx.cells[idx(ctx, x, z)] = 2
}

const CARDINAL_STAIR_DIRS: ReadonlyArray<{ rot: number; dx: number; dz: number }> = [
  { rot: 0, dx: 0, dz: -1 },
  { rot: 180, dx: 0, dz: 1 },
  { rot: 90, dx: -1, dz: 0 },
  { rot: 270, dx: 1, dz: 0 },
]

function isCellBlockedOrDifferentTier(ctx: Ctx, heights: number[], x: number, z: number, tier: number): boolean {
  if (!inBounds(ctx, x, z)) return true
  const i = idx(ctx, x, z)
  return ctx.cells[i] === 1 || heights[i] !== tier
}

/**
 * True if (x, z) sits inside a 1-tile-wide corridor/ledge or a 3-walled dead-end pocket
 * (< 2 open same-tier cardinal neighbors). Prevents freestanding props from trapping units or wedging into alcoves.
 */
function isNarrowPassageOrPocket(ctx: Ctx, heights: number[], x: number, z: number): boolean {
  if (!inBounds(ctx, x, z)) return true
  const tier = heights[idx(ctx, x, z)]
  if (tier < 0) return true
  const nBlocked = isCellBlockedOrDifferentTier(ctx, heights, x, z - 1, tier)
  const sBlocked = isCellBlockedOrDifferentTier(ctx, heights, x, z + 1, tier)
  const wBlocked = isCellBlockedOrDifferentTier(ctx, heights, x - 1, z, tier)
  const eBlocked = isCellBlockedOrDifferentTier(ctx, heights, x + 1, z, tier)
  if ((nBlocked && sBlocked) || (wBlocked && eBlocked)) return true
  const openCount = (nBlocked ? 0 : 1) + (sBlocked ? 0 : 1) + (wBlocked ? 0 : 1) + (eBlocked ? 0 : 1)
  return openCount < 2
}

/**
 * Validates and repairs every staircase in the scene so that:
 * - its `rot` points toward its higher adjacent elevation tier,
 * - its footprint sits at the lower tier height, and
 * - both its low approach and high landing tiles (plus an exit off the high landing) are clear and walkable.
 */
function sanitizeStairsAndLandings(ctx: Ctx, heights: number[], surfaces?: SurfaceTile[]): void {
  const { w } = ctx
  const toRemove = new Set<Obstacle>()
  const fixedObs = [...ctx.obstacles]
  const hasHazardousLiquid = (lx: number, lz: number) =>
    !!surfaces?.some((s) => s.x === lx && s.z === lz && (s.type === 'water' || s.type === 'fire'))
  const clearLiquidAt = (lx: number, lz: number) => {
    if (!surfaces) return
    for (let si = surfaces.length - 1; si >= 0; si--) {
      if (surfaces[si].x === lx && surfaces[si].z === lz && (surfaces[si].type === 'water' || surfaces[si].type === 'fire')) {
        surfaces.splice(si, 1)
      }
    }
  }
  const clearLanding = (lx: number, lz: number) => {
    clearCell(ctx, lx, lz)
    clearLiquidAt(lx, lz)
  }

  for (const o of fixedObs) {
    if (o.type !== 'stairs') continue
    const ow = o.w ?? 1
    const od = o.d ?? 1
    const stairH = heights[o.z * w + o.x] ?? 0

    let bestDir: { rot: number; dx: number; dz: number; lowH: number; highH: number } | null = null
    let bestScore = -999

    for (const dir of CARDINAL_STAIR_DIRS) {
      let maxFrontH = -99
      let minBackH = 99
      let validFront = 0
      let validBack = 0

      if (dir.dx !== 0) {
        const fx = dir.dx > 0 ? o.x + ow : o.x - 1
        const bx = dir.dx > 0 ? o.x - 1 : o.x + ow
        for (let z = o.z; z < o.z + od; z++) {
          if (inBounds(ctx, fx, z) && heights[z * w + fx] >= 0) {
            maxFrontH = Math.max(maxFrontH, heights[z * w + fx])
            validFront++
          }
          if (inBounds(ctx, bx, z) && heights[z * w + bx] >= 0) {
            minBackH = Math.min(minBackH, heights[z * w + bx])
            validBack++
          }
        }
      } else {
        const fz = dir.dz > 0 ? o.z + od : o.z - 1
        const bz = dir.dz > 0 ? o.z - 1 : o.z + od
        for (let x = o.x; x < o.x + ow; x++) {
          if (inBounds(ctx, x, fz) && heights[fz * w + x] >= 0) {
            maxFrontH = Math.max(maxFrontH, heights[fz * w + x])
            validFront++
          }
          if (inBounds(ctx, x, bz) && heights[bz * w + x] >= 0) {
            minBackH = Math.min(minBackH, heights[bz * w + x])
            validBack++
          }
        }
      }

      if (validFront === 0 || validBack === 0) continue
      // Only a genuine step-up works as an ascending stair direction
      const risesFromBack = maxFrontH > minBackH
      if (!risesFromBack) continue

      let score = (maxFrontH - minBackH) * 10
      if (maxFrontH > stairH && minBackH <= stairH) score += 20
      if (o.rot === dir.rot) score += 5
      // Prefer open (unblocked, dry) landing and approach cells
      const checkFront = (lx: number, lz: number) =>
        inBounds(ctx, lx, lz) && ctx.cells[idx(ctx, lx, lz)] !== 1 && !hasHazardousLiquid(lx, lz)
      if (dir.dx !== 0) {
        const fx = dir.dx > 0 ? o.x + ow : o.x - 1
        if (checkFront(fx, o.z)) score += 3
      } else {
        const fz = dir.dz > 0 ? o.z + od : o.z - 1
        if (checkFront(o.x, fz)) score += 3
      }

      if (score > bestScore) {
        bestScore = score
        bestDir = { ...dir, lowH: minBackH, highH: maxFrontH }
      }
    }

    if (!bestDir) {
      toRemove.add(o)
      continue
    }

    o.rot = bestDir.rot
    // Ensure stair tiles match the lower tier height so buildGrid climbs low -> stair -> high cleanly
    for (let x = o.x; x < o.x + ow; x++) {
      for (let z = o.z; z < o.z + od; z++) {
        if (inBounds(ctx, x, z)) {
          heights[z * w + x] = Math.min(bestDir.lowH, bestDir.highH - 1)
          ctx.cells[idx(ctx, x, z)] = 1
          clearLiquidAt(x, z)
        }
      }
    }

    // Clear and reserve both the low approach and high landing cells along the climb axis,
    // and guarantee the high landing (and low approach) can exit onto adjacent same-tier floor (never a 1x1 trap).
    const landingCells: Array<{ lx: number; lz: number; sx: number; sz: number; tier: number }> = []
    if (bestDir.dx !== 0) {
      const fx = bestDir.dx > 0 ? o.x + ow : o.x - 1
      const bx = bestDir.dx > 0 ? o.x - 1 : o.x + ow
      const sx = bestDir.dx > 0 ? o.x + ow - 1 : o.x
      const bsx = bestDir.dx > 0 ? o.x : o.x + ow - 1
      for (let z = o.z; z < o.z + od; z++) {
        if (inBounds(ctx, fx, z)) {
          clearLanding(fx, z)
          landingCells.push({ lx: fx, lz: z, sx, sz: z, tier: bestDir.highH })
        }
        if (inBounds(ctx, bx, z)) {
          clearLanding(bx, z)
          landingCells.push({ lx: bx, lz: z, sx: bsx, sz: z, tier: bestDir.lowH })
        }
      }
    } else {
      const fz = bestDir.dz > 0 ? o.z + od : o.z - 1
      const bz = bestDir.dz > 0 ? o.z - 1 : o.z + od
      const sz = bestDir.dz > 0 ? o.z + od - 1 : o.z
      const bsz = bestDir.dz > 0 ? o.z : o.z + od - 1
      for (let x = o.x; x < o.x + ow; x++) {
        if (inBounds(ctx, x, fz)) {
          clearLanding(x, fz)
          landingCells.push({ lx: x, lz: fz, sx: x, sz, tier: bestDir.highH })
        }
        if (inBounds(ctx, x, bz)) {
          clearLanding(x, bz)
          landingCells.push({ lx: x, lz: bz, sx: x, sz: bsz, tier: bestDir.lowH })
        }
      }
    }

    const hasSameTierExit = (lx: number, lz: number, sx: number, sz: number, tier: number) =>
      CARDINAL_STAIR_DIRS.some((d) => {
        const nx = lx + d.dx
        const nz = lz + d.dz
        if (nx === sx && nz === sz) return false
        return (
          inBounds(ctx, nx, nz) &&
          heights[nz * w + nx] === tier &&
          ctx.cells[idx(ctx, nx, nz)] !== 1 &&
          !hasHazardousLiquid(nx, nz) &&
          !ctx.interactables.some((it) => it.x === nx && it.z === nz)
        )
      })

    for (const lc of landingCells) {
      if (heights[lc.lz * w + lc.lx] !== lc.tier) continue
      if (hasSameTierExit(lc.lx, lc.lz, lc.sx, lc.sz, lc.tier)) continue
      // Find an interior same-tier neighbor occupied by a removable prop/inner wall (not outer perimeter/stair/interactable)
      for (const d of CARDINAL_STAIR_DIRS) {
        const nx = lc.lx + d.dx
        const nz = lc.lz + d.dz
        if (nx === lc.sx && nz === lc.sz) continue
        if (nx <= 0 || nx >= w - 1 || nz <= 0 || nz >= ctx.d - 1) continue
        if (heights[nz * w + nx] !== lc.tier) continue
        if (ctx.interactables.some((it) => it.x === nx && it.z === nz)) continue
        if (ctx.obstacles.some((ob) => ob.type === 'stairs' && nx >= ob.x && nx < ob.x + (ob.w ?? 1) && nz >= ob.z && nz < ob.z + (ob.d ?? 1))) {
          continue
        }
        clearLanding(nx, nz)
        break
      }
    }
  }

  if (toRemove.size > 0) {
    ctx.obstacles = ctx.obstacles.filter((obs) => !toRemove.has(obs))
    for (const r of toRemove) {
      const rw = r.w ?? 1
      const rd = r.d ?? 1
      for (let x = r.x; x < r.x + rw; x++) {
        for (let z = r.z; z < r.z + rd; z++) {
          if (inBounds(ctx, x, z) && ctx.cells[idx(ctx, x, z)] === 1) {
            ctx.cells[idx(ctx, x, z)] = 0
          }
        }
      }
    }
  }
}

export function buildBlueprint(spec: SceneSpec, id: string): SceneBlueprint {
  const rng = mulberry32(hashString(id + spec.name))
  const resolvedStructures: SceneStructureSpec[] =
    Array.isArray(spec.structures)
      ? spec.structures
      : inferStructuresForScene(
        spec.theme,
        spec.layout,
        spec.name,
        spec.description,
        mulberry32(hashString(`${spec.name}|${spec.description}|${spec.theme}`)),
        Boolean(spec.intentionalProps)
      )

  let [w, d] = SIZE_DIMS[spec.size] ?? SIZE_DIMS.medium
  if (spec.layout === 'boulevard') {
    w = Math.max(22, w + 4)
    d = Math.max(15, d - 2)
  } else if (spec.layout === 'alleyway' || spec.layout === 'bridge_crossing') {
    w = Math.max(14, w - 2)
    d = Math.max(20, d + 4)
  } else if (spec.layout === 'crescent' || spec.layout === 'compound') {
    const s = Math.max(18, Math.max(w, d))
    w = s
    d = s
  } else if (spec.layout === 'hall' || spec.layout === 'cathedral' || spec.layout === 'split_level') {
    w = Math.max(14, w - 2)
    d = d + 4
  } else if (spec.layout === 'chasm' || spec.layout === 'winding_canyon') {
    w = w + 4
    d = Math.max(18, d)
  } else if (spec.layout === 'chamber_complex' || spec.layout === 't_junction' || spec.layout === 'l_shape') {
    w = Math.max(18, w)
    d = Math.max(18, d + 2)
  } else if (spec.layout === 'courtyard' || spec.layout === 'rotunda' || spec.layout === 'island_bastion' || spec.layout === 'cistern_hub' || spec.layout === 'sunken_arena') {
    const s = Math.max(20, Math.max(w, d))
    w = s
    d = s
  } else if (spec.layout === 'sewer_canal' || spec.layout === 'tiered_aqueduct' || spec.layout === 'multi_room_dungeon') {
    w = Math.max(20, w + 2)
    d = Math.max(20, d + 2)
  } else if (spec.layout === 'dockside_pier') {
    w = Math.max(18, w)
    d = Math.max(22, d + 4)
  } else if (spec.layout === 'homestead' || spec.layout === 'dungeon_outpost' || spec.layout === 'village_square' || spec.layout === 'oasis_sanctum' || resolvedStructures.length > 0) {
    const minW = resolvedStructures.length >= 2 ? 26 : 22
    const minD = resolvedStructures.length >= 2 ? 26 : 24
    w = Math.max(minW, w)
    d = Math.max(minD, d)
  }

  // Optional mapShape aspect-ratio modifier (e.g. wide_boulevard / deep_corridor)
  if (spec.mapShape === 'wide_boulevard') {
    w = Math.max(24, w + 4)
    d = Math.max(14, Math.min(d, 18))
  } else if (spec.mapShape === 'deep_corridor') {
    w = Math.max(14, Math.min(w, 16))
    d = Math.max(22, d + 4)
  }

  // Keep vessel hulls and taverns compact & well-proportioned so decks and taprooms feel rich rather than cavernous
  if (spec.theme === 'ocean' || spec.theme === 'sky' || spec.theme === 'space') {
    w = Math.min(20, Math.max(16, w))
    d = Math.min(24, Math.max(20, d))
  } else if (spec.theme === 'tavern' && resolvedStructures.length === 0) {
    w = Math.min(20, Math.max(16, w))
    d = Math.min(20, Math.max(16, d))
  }

  const ctx: Ctx = { w, d, rng, obstacles: [], cells: new Uint8Array(w * d), interactables: [] }
  const heights = new Array<number>(w * d).fill(0)
  const surfaces: SurfaceTile[] = []
  const floorOverrides: FloorTileOverride[] = []
  const protectedWallCells = new Set<number>()
  const structureInteriorCells: GridPoint[] = []
  const structureLights: SceneLight[] = []
  const theme = spec.theme
  const interior = INTERIOR_THEMES.includes(theme)

  /** Carve a cell out of the playable map silhouette (exterior void / solid earth). */
  const carveExteriorVoid = (x: number, z: number) => {
    if (!inBounds(ctx, x, z)) return
    heights[z * w + x] = -2
    ctx.cells[z * w + x] = 1
  }

  /** Apply optional non-rectangular mapShape exterior cutouts while keeping spawns clear. */
  const applyMapShapeCutout = (shape: MapShape | undefined, spawns: GridPoint[]) => {
    if (!shape || shape === 'standard' || shape === 'wide_boulevard' || shape === 'deep_corridor') return
    if (theme === 'ocean' || theme === 'space' || theme === 'sky') return
    const nearSpawn = (x: number, z: number) => spawns.some((p) => Math.abs(p.x - x) <= 2 && Math.abs(p.z - z) <= 2)
    if (shape === 'l_bend') {
      const cutW = Math.max(4, Math.floor(w * 0.36))
      const cutD = Math.max(4, Math.floor(d * 0.38))
      for (let z = 0; z < cutD; z++) {
        for (let x = w - cutW; x < w; x++) {
          if (!nearSpawn(x, z)) carveExteriorVoid(x, z)
        }
      }
    } else if (shape === 't_junction') {
      const stemHalf = Math.max(3, Math.floor(w * 0.22))
      const midX = Math.floor(w / 2)
      const wingZEnd = Math.floor(d * 0.45)
      for (let z = wingZEnd + 1; z < d; z++) {
        for (let x = 0; x < midX - stemHalf; x++) if (!nearSpawn(x, z)) carveExteriorVoid(x, z)
        for (let x = midX + stemHalf + 1; x < w; x++) if (!nearSpawn(x, z)) carveExteriorVoid(x, z)
      }
    } else if (shape === 'crescent') {
      const cx = w / 2
      const cz = d * 0.62
      const rOuter = Math.max(w, d) * 0.56
      const rInner = Math.min(w, d) * 0.24
      for (let z = 0; z < d; z++) {
        for (let x = 0; x < w; x++) {
          if (nearSpawn(x, z)) continue
          const dist = Math.hypot(x - cx, z - cz)
          if (dist > rOuter || (z > d * 0.55 && dist < rInner)) {
            carveExteriorVoid(x, z)
          }
        }
      }
    } else if (shape === 'hourglass') {
      const waistZ = d / 2
      const midX = w / 2
      for (let z = 0; z < d; z++) {
        const waistFactor = Math.exp(-Math.pow((z - waistZ) / Math.max(3, d * 0.22), 2))
        const halfAllowed = Math.max(3, w * (0.48 - 0.24 * waistFactor))
        for (let x = 0; x < w; x++) {
          if (!nearSpawn(x, z) && Math.abs(x - midX) > halfAllowed) carveExteriorVoid(x, z)
        }
      }
    } else if (shape === 'diagonal_pass') {
      for (let z = 0; z < d; z++) {
        const t = z / Math.max(1, d - 1)
        const spineX = Math.round(w * (0.28 + 0.44 * t))
        const halfW = Math.max(3.5, w * 0.28)
        for (let x = 0; x < w; x++) {
          if (!nearSpawn(x, z) && Math.abs(x - spineX) > halfW) carveExteriorVoid(x, z)
        }
      }
    }
  }

  /** Ensure any exit that landed in a carved-out exterior void is relocated onto the nearest sculpted playable boundary. */
  const relocateExitsToPlayableBoundary = (exitsArr: Exit[]) => {
    for (const ex of exitsArr) {
      if (heights[ex.z * w + ex.x] === -2) {
        let best: GridPoint | null = null
        let bestDist = Infinity
        for (let z = 1; z < d - 1; z++) {
          for (let x = 1; x < w - 1; x++) {
            if (heights[z * w + x] >= 0) {
              const dist = Math.hypot(x - ex.x, z - ex.z)
              if (dist < bestDist) {
                bestDist = dist
                best = { x, z }
              }
            }
          }
        }
        if (best) {
          ex.x = best.x
          ex.z = best.z
          clearCell(ctx, best.x, best.z)
          reserve(ctx, best.x, best.z, 1)
        }
      }
    }
  }

  // 1. Exits
  const exits: Exit[] = []
  const bySide = new Map<string, number>()
  for (const e of spec.exits) bySide.set(e.side, (bySide.get(e.side) ?? 0) + 1)
  const slotUsed = new Map<string, number>()
  spec.exits.forEach((e, i) => {
    const slot = slotUsed.get(e.side) ?? 0
    slotUsed.set(e.side, slot + 1)
    const p = exitCell(w, d, e.side, slot, bySide.get(e.side)!)
    exits.push({ id: `${id}_x${i}`, x: p.x, z: p.z, label: e.label, leadsTo: e.leadsTo })
    reserve(ctx, p.x, p.z, 1)
  })

  // 2. Party entry (south middle)
  const entryX = Math.floor(w / 2)
  const partySpawns: GridPoint[] = [
    { x: entryX, z: d - 3 },
    { x: entryX - 1, z: d - 3 },
    { x: entryX + 1, z: d - 3 },
    { x: entryX, z: d - 4 },
  ]
  for (const p of partySpawns) reserve(ctx, p.x, p.z, 1)

  // 3. Layout structure
  const perimeter: GridPoint[] = []
  for (let x = 0; x < w; x++) perimeter.push({ x, z: 0 }, { x, z: d - 1 })
  for (let z = 1; z < d - 1; z++) perimeter.push({ x: 0, z }, { x: w - 1, z })
  const exitSet = new Set(exits.map((e) => `${e.x},${e.z}`))
  const perimeterNoExits = perimeter.filter((c) => !exitSet.has(`${c.x},${c.z}`))

  const buildVesselDeckArchitecture = (kind: 'ocean' | 'sky') => {
    // ── Shared 3-Zone Multi-Tier Tall Ship & Skyship Hull Architecture ──
    // Raised Bow Forecastle (Tier 2) + Main Waist Deck with Cargo Hatch (Tier 1) + Raised Stern Quarterdeck (Tier 2).
    ctx.obstacles.length = 0
    ctx.cells.fill(0)

    const isSkyVessel = kind === 'sky'
    const midX = Math.floor(w / 2)
    const shipMinZ = 2
    const shipMaxZ = d - 3
    const halfBeam = Math.min(5, Math.floor(w / 2) - 2)
    const foreDeckZEnd = shipMinZ + 3
    const quarterdeckZStart = Math.max(foreDeckZEnd + 6, shipMaxZ - 4)
    const midDeckZ = Math.floor((foreDeckZEnd + 1 + quarterdeckZStart - 1) / 2)

    const isShipCell = (x: number, z: number): boolean => {
      if (z < shipMinZ || z > shipMaxZ) return false
      const dx = Math.abs(x - midX)
      if (z === shipMinZ) return dx <= 1
      if (z === shipMinZ + 1) return dx <= Math.min(2, halfBeam)
      if (z === shipMinZ + 2) return dx <= Math.min(3, halfBeam)
      if (z === shipMinZ + 3) return dx <= Math.min(4, halfBeam)
      if (z === shipMaxZ) return dx <= Math.max(3, halfBeam - 1)
      return dx <= halfBeam
    }

    // A. Exterior Sea Water or Open Sky Void outside the vessel hull
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (!isShipCell(x, z)) {
          if (isSkyVessel) {
            carveExteriorVoid(x, z)
            ctx.obstacles.push({ type: 'space_void', x, z, preserveType: true })
          } else {
            heights[z * w + x] = 0
            ctx.cells[z * w + x] = 1
            ctx.obstacles.push({ type: 'water', x, z, preserveType: true })
            surfaces.push({ x, z, type: 'water' })
          }
        }
      }
    }

    // B. 3-Zone Deck Elevations + Inlaid Floor Detailing
    const hatchMat: FloorMaterialKind = isSkyVessel ? 'metal' : 'cobble'
    const qtrMat: FloorMaterialKind = isSkyVessel ? 'marble' : 'carpet'
    const foreMat: FloorMaterialKind = isSkyVessel ? 'stone' : 'wood'
    for (let z = shipMinZ; z <= shipMaxZ; z++) {
      for (let x = 0; x < w; x++) {
        if (!isShipCell(x, z)) continue
        const onFore = z <= foreDeckZEnd
        const onQtr = z >= quarterdeckZStart
        heights[z * w + x] = onFore || onQtr ? 2 : 1
        if (onFore && Math.abs(x - midX) <= 1 && z > shipMinZ) {
          floorOverrides.push({ x, z, kind: foreMat })
        } else if (onQtr && z < shipMaxZ && Math.abs(x - midX) <= 1 && z > quarterdeckZStart) {
          floorOverrides.push({ x, z, kind: qtrMat })
        } else if (!onFore && !onQtr && Math.abs(x - midX) <= 1 && Math.abs(z - midDeckZ) <= 1) {
          floorOverrides.push({ x, z, kind: hatchMat })
        }
      }
    }

    // C. Companionway Stairs & Inner Parapet Balustrades
    for (const sx of [midX - 1, midX + 1]) {
      if (isShipCell(sx, foreDeckZEnd)) {
        occupy(ctx, { type: 'stairs', x: sx, z: foreDeckZEnd, rot: 0, preserveType: true })
        heights[foreDeckZEnd * w + sx] = 1
        reserve(ctx, sx, foreDeckZEnd - 1, 0)
        reserve(ctx, sx, foreDeckZEnd + 1, 0)
      }
    }
    if (isShipCell(midX, foreDeckZEnd)) {
      occupy(ctx, { type: 'ship_railing', x: midX, z: foreDeckZEnd, rot: 0, preserveType: true })
    }

    const qStairLeftX = Math.max(midX - halfBeam + 1, midX - 2)
    const qStairRightX = Math.min(midX + halfBeam - 1, midX + 2)
    for (const sx of [qStairLeftX, qStairRightX]) {
      if (isShipCell(sx, quarterdeckZStart)) {
        occupy(ctx, { type: 'stairs', x: sx, z: quarterdeckZStart, rot: 180, preserveType: true })
        heights[quarterdeckZStart * w + sx] = 1
        reserve(ctx, sx, quarterdeckZStart - 1, 0)
        reserve(ctx, sx, quarterdeckZStart + 1, 0)
      }
    }
    for (const bx of [midX - 1, midX, midX + 1]) {
      if (isShipCell(bx, quarterdeckZStart) && ctx.cells[quarterdeckZStart * w + bx] === 0) {
        occupy(ctx, { type: 'ship_railing', x: bx, z: quarterdeckZStart, rot: 180, preserveType: true })
      }
    }

    // D. Ship Boarding Gangways, Prow & Stern Dinghy Hoist Exits
    const gangwayPort = { x: midX - halfBeam, z: midDeckZ }
    const gangwayStbd = { x: midX + halfBeam, z: midDeckZ }
    const prowExit = { x: midX, z: shipMinZ + 1 }
    const sternExit = { x: Math.min(w - 2, midX + 1), z: shipMaxZ }

    exits.length = 0
    if (spec.exits && spec.exits.length > 0) {
      spec.exits.forEach((e, i) => {
        const pt =
          e.side === 'north'
            ? prowExit
            : e.side === 'south'
              ? sternExit
              : e.side === 'west'
                ? gangwayPort
                : gangwayStbd
        exits.push({ id: `${id}_x${i}`, x: pt.x, z: pt.z, label: e.label, leadsTo: e.leadsTo })
        reserve(ctx, pt.x, pt.z, 0)
      })
    } else if (isSkyVessel) {
      exits.push({ id: `${id}_x0`, x: prowExit.x, z: prowExit.z, label: 'Sky-Dock Mooring Gantry', leadsTo: 'sky_realm' })
      reserve(ctx, prowExit.x, prowExit.z, 0)
    }

    // E. Party Spawns on the Raised Quarterdeck (leaving stern helm tile unobstructed)
    partySpawns.length = 0
    const spawnZ = shipMaxZ - 2
    const shipSpawns: GridPoint[] = [
      { x: midX, z: spawnZ },
      { x: midX - 1, z: spawnZ },
      { x: midX + 1, z: spawnZ },
      { x: midX, z: Math.max(quarterdeckZStart + 1, spawnZ - 1) },
    ]
    for (const p of shipSpawns) {
      if (isShipCell(p.x, p.z)) {
        partySpawns.push(p)
        reserve(ctx, p.x, p.z, 0)
      }
    }
    reserve(ctx, midX + 1, shipMaxZ - 1, 0)
    if (partySpawns.length === 0) {
      partySpawns.push({ x: midX, z: midDeckZ })
      reserve(ctx, midX, midDeckZ, 0)
    }

    const exitCoordSet = new Set(exits.map((e) => `${e.x},${e.z}`))

    // F. Centerline Prow Landmark, Single Quarterdeck Helm & Aligned Masts (rot = 0)
    if (!exitCoordSet.has(`${midX},${shipMinZ}`)) {
      occupy(ctx, {
        type: isSkyVessel ? 'winged_reliquary' : 'ship_anchor',
        x: midX,
        z: shipMinZ,
        rot: 0,
        preserveType: true,
      })
    }
    if (isSkyVessel && isShipCell(midX, foreDeckZEnd - 1) && !exitCoordSet.has(`${midX},${foreDeckZEnd - 1}`) && ctx.cells[(foreDeckZEnd - 1) * w + midX] === 0) {
      occupy(ctx, { type: 'celestial_orrery', x: midX, z: foreDeckZEnd - 1, rot: 0, preserveType: true })
    }

    const helmZ = shipMaxZ - 1
    if (isShipCell(midX, helmZ) && !exitCoordSet.has(`${midX},${helmZ}`) && ctx.cells[helmZ * w + midX] === 0) {
      occupy(ctx, { type: 'ship_wheel', x: midX, z: helmZ, rot: 0, preserveType: true })
    }

    const foreMastZ = foreDeckZEnd + 2
    const mainMastZ = Math.floor((foreDeckZEnd + quarterdeckZStart) / 2) + 1
    if (isShipCell(midX, foreMastZ) && ctx.cells[foreMastZ * w + midX] === 0) {
      occupy(ctx, { type: 'ship_mast', x: midX, z: foreMastZ, rot: 0, preserveType: true })
    }
    if (isShipCell(midX, mainMastZ) && ctx.cells[mainMastZ * w + midX] === 0) {
      occupy(ctx, { type: 'ship_mast', x: midX, z: mainMastZ, rot: 0, preserveType: true })
    }

    // Reserve clean 2-tile-wide port/starboard waist thoroughfares at midX +- 2
    for (let cz = foreDeckZEnd + 1; cz < quarterdeckZStart; cz++) {
      reserve(ctx, midX - 2, cz, 0)
      reserve(ctx, midX + 2, cz, 0)
    }

    // G. Perimeter Gunwales: Railings & Broadside Batteries
    const getVesselPerimeterRot = (x: number, z: number): number => {
      const voidW = !isShipCell(x - 1, z)
      const voidE = !isShipCell(x + 1, z)
      const voidN = !isShipCell(x, z - 1)
      const voidS = !isShipCell(x, z + 1)
      if (voidW && !voidE && !voidN && !voidS) return 90
      if (voidE && !voidW && !voidN && !voidS) return 270
      if (voidN && !voidS && !voidW && !voidE) return 0
      if (voidS && !voidN && !voidW && !voidE) return 180
      if (voidS) return 180
      if (z === shipMinZ) return 0
      if (voidW && !isShipCell(x - 1, z + 1)) return 90
      if (voidE && !isShipCell(x + 1, z + 1)) return 270
      if (voidW) return 90
      if (voidE) return 270
      return 0
    }

    const isStairTile = (x: number, z: number) =>
      (z === foreDeckZEnd && (x === midX - 1 || x === midX + 1)) ||
      (z === quarterdeckZStart && (x === qStairLeftX || x === qStairRightX))

    for (let z = shipMinZ; z <= shipMaxZ; z++) {
      for (let x = 0; x < w; x++) {
        if (!isShipCell(x, z)) continue
        if (exitCoordSet.has(`${x},${z}`) || isStairTile(x, z)) continue
        if (x === midX && z === shipMinZ) continue

        const isPerimeter =
          !isShipCell(x - 1, z) ||
          !isShipCell(x + 1, z) ||
          !isShipCell(x, z - 1) ||
          !isShipCell(x, z + 1)

        if (isPerimeter && ctx.cells[z * w + x] === 0) {
          const railRot = getVesselPerimeterRot(x, z)
          const inWaistBattery = z >= foreDeckZEnd + 1 && z <= quarterdeckZStart - 1
          if (!isShipCell(x - 1, z) && isShipCell(x + 1, z) && inWaistBattery && z % 2 === 0) {
            const wType: ObstacleType = isSkyVessel && z % 4 === 0 ? 'harpoon_ballista' : 'cannon'
            occupy(ctx, { type: wType, x, z, rot: 270, preserveType: true })
          } else if (!isShipCell(x + 1, z) && isShipCell(x - 1, z) && inWaistBattery && z % 2 === 0) {
            const wType: ObstacleType = isSkyVessel && z % 4 === 0 ? 'harpoon_ballista' : 'cannon'
            occupy(ctx, { type: wType, x, z, rot: 90, preserveType: true })
          } else {
            occupy(ctx, { type: 'ship_railing', x, z, rot: railRot, preserveType: true })
          }
        }
      }
    }

    // H. Rich Outfitting: Forecastle Casks, Fife-Rail Rigging Cargo, Gun-Crew Stations & Quarterdeck Chart Table
    if (isSkyVessel) {
      const turbZ = Math.max(foreDeckZEnd + 2, midDeckZ - 2)
      for (const tx of [midX - halfBeam + 1, midX + halfBeam - 1]) {
        if (isShipCell(tx, turbZ) && ctx.cells[turbZ * w + tx] === 0 && !exitCoordSet.has(`${tx},${turbZ}`)) {
          occupy(ctx, { type: 'wind_turbine_aeolian', x: tx, z: turbZ, rot: 0, preserveType: true })
        }
      }
    }

    // Quarterdeck Captain's Chart Table (port side, clear of stair landing at qStairLeftX = midX - 2)
    const chartTableX = midX - 4
    const chartTableZ = quarterdeckZStart + 1
    if (
      isShipCell(chartTableX, chartTableZ) &&
      isShipCell(chartTableX + 1, chartTableZ) &&
      ctx.cells[chartTableZ * w + chartTableX] === 0 &&
      ctx.cells[chartTableZ * w + (chartTableX + 1)] === 0
    ) {
      occupy(ctx, { type: 'table', x: chartTableX, z: chartTableZ, w: 2, d: 1, rot: 0, preserveType: true })
    }

    // Inboard Gun-Deck Cover & Crew Stations at midX +- (halfBeam - 2)
    const gunXOff = Math.max(3, halfBeam - 2)
    const crewZ1 = foreMastZ + 1
    const crewZ2 = Math.min(quarterdeckZStart - 2, mainMastZ + 1)
    const inboardStations: Array<{ type: ObstacleType; x: number; z: number }> = [
      { type: 'barrel', x: midX - 2, z: shipMinZ + 2 },
      { type: 'crate', x: midX + 2, z: shipMinZ + 2 },
      { type: 'cargo_net', x: midX - 1, z: mainMastZ },
      { type: 'barrel', x: midX + 1, z: mainMastZ },
      { type: 'crate', x: midX - 1, z: foreMastZ },
      { type: 'cargo_net', x: midX + 1, z: foreMastZ },
      { type: 'barrel', x: midX - gunXOff, z: crewZ1 },
      { type: 'crate', x: midX + gunXOff, z: crewZ1 },
      ...(crewZ2 > crewZ1
        ? [
          { type: 'crate' as ObstacleType, x: midX - gunXOff, z: crewZ2 },
          { type: 'table' as ObstacleType, x: midX + gunXOff, z: crewZ2 },
        ]
        : []),
      { type: 'barrel', x: midX + 3, z: quarterdeckZStart + 1 },
      { type: 'crate', x: midX + 4, z: quarterdeckZStart + 1 },
      { type: 'barrel', x: midX - 3, z: shipMaxZ - 1 },
      { type: 'crate', x: midX + 3, z: shipMaxZ - 1 },
    ]
    for (const st of inboardStations) {
      if (isShipCell(st.x, st.z) && ctx.cells[st.z * w + st.x] === 0 && !exitCoordSet.has(`${st.x},${st.z}`)) {
        occupy(ctx, { type: st.type, x: st.x, z: st.z, rot: 0, preserveType: true })
      }
    }
  }

  if (theme === 'ocean') {
    buildVesselDeckArchitecture('ocean')
  } else if (theme === 'space') {
    // Dedicated Space Starship / Astral Cruiser Architecture in Deep Space:
    // Clear generic rectangular perimeter walls so we can sculpt an authentic starship hull floating in the cosmic void
    ctx.obstacles.length = 0
    ctx.cells.fill(0)

    const midX = Math.floor(w / 2)
    const shipMinZ = 2
    const shipMaxZ = d - 3
    const halfBeam = Math.min(5, Math.floor(w / 2) - 2) // ship half-width (typically 5 -> 11 tiles wide)

    const isShipCell = (x: number, z: number): boolean => {
      if (z < shipMinZ || z > shipMaxZ) return false
      const dx = Math.abs(x - midX)
      if (z === shipMinZ) return dx <= 1 // pointed bow prow sensor nose
      if (z === shipMinZ + 1) return dx <= Math.min(2, halfBeam)
      if (z === shipMinZ + 2) return dx <= Math.min(4, halfBeam)
      return dx <= halfBeam
    }

    // 1. Fill deep space void outside the starship hull
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (!isShipCell(x, z)) {
          heights[z * w + x] = 0
          ctx.cells[z * w + x] = 1
          ctx.obstacles.push({ type: 'space_void', x, z })
        }
      }
    }

    // 2. Starship Deck Elevation: Main Battle Deck (tier 1) and Raised Aft Command Bridge (tier 2)
    const bridgeZStart = Math.max(shipMinZ + 4, shipMaxZ - 4)
    for (let z = shipMinZ; z <= shipMaxZ; z++) {
      for (let x = 0; x < w; x++) {
        if (isShipCell(x, z)) {
          heights[z * w + x] = z >= bridgeZStart ? 2 : 1
        }
      }
    }

    // Companionway stairs connecting Main Starship Deck (tier 1) to Raised Command Bridge (tier 2)
    const stairLeftX = Math.max(midX - halfBeam + 1, midX - 2)
    const stairRightX = Math.min(midX + halfBeam - 1, midX + 2)
    heights[bridgeZStart * w + stairLeftX] = 1
    heights[bridgeZStart * w + stairRightX] = 1
    ctx.obstacles.push({ type: 'stairs', x: stairLeftX, z: bridgeZStart, rot: 180 })
    ctx.obstacles.push({ type: 'stairs', x: stairRightX, z: bridgeZStart, rot: 180 })

    // Realign exits onto the starship's port/starboard boarding airlocks and bow/stern docking hatches
    const midDeckZ = Math.floor((shipMinZ + 3 + bridgeZStart - 1) / 2)
    const gangwayPort = { x: midX - halfBeam, z: midDeckZ }
    const gangwayStbd = { x: midX + halfBeam, z: midDeckZ }
    const prowExit = { x: midX, z: shipMinZ + 1 }
    const sternExit = { x: midX, z: shipMaxZ }

    exits.length = 0
    if (spec.exits && spec.exits.length > 0) {
      for (let i = 0; i < spec.exits.length; i++) {
        const ex = spec.exits[i]
        const pt =
          ex.side === 'west'
            ? gangwayPort
            : ex.side === 'east'
              ? gangwayStbd
              : ex.side === 'south'
                ? sternExit
                : prowExit
        exits.push({ id: `${id}_x${i}`, ...pt, leadsTo: ex.leadsTo, label: ex.label })
      }
    } else {
      exits.push({ id: `${id}_x0`, ...prowExit, leadsTo: 'unknown', label: 'Boarding Airlock' })
    }

    // Realign party spawns onto the aft Command Bridge
    const spawnZ = Math.min(shipMaxZ - 1, Math.max(bridgeZStart + 1, shipMaxZ - 2))
    partySpawns.length = 0
    partySpawns.push(
      { x: midX, z: spawnZ },
      { x: midX - 1, z: spawnZ },
      { x: midX + 1, z: spawnZ },
      { x: midX, z: Math.max(bridgeZStart + 1, spawnZ - 1) }
    )
    for (const p of [...partySpawns, ...exits]) {
      reserve(ctx, p.x, p.z)
    }

    // 3. Centerline Starship Fixtures: Monumental Main Drive Warp Core, Command Bridge Helm Console, and Bow Sensor Array
    const mainCoreZ = Math.floor((shipMinZ + 3 + bridgeZStart - 1) / 2)
    const helmZ = shipMaxZ - 1

    // Forward Bow Prow Sensor Array (facing south toward bridge/operator)
    occupy(ctx, { type: 'sci_fi_console', x: midX, z: shipMinZ, rot: 180 })

    // Command Bridge Astrogation Helm Console (facing north toward battle deck & forward space)
    if (ctx.cells[helmZ * w + midX] === 0) {
      occupy(ctx, { type: 'sci_fi_console', x: midX, z: helmZ, rot: 0 })
    } else {
      occupy(ctx, { type: 'sci_fi_console', x: midX, z: Math.max(bridgeZStart + 1, helmZ - 1), rot: 0 })
    }

    // Tactical Stasis Obelisks tucked neatly into the aft corners of the raised Command Bridge
    const bridgeLeftCornerX = Math.max(midX - halfBeam + 1, midX - 2)
    const bridgeRightCornerX = Math.min(midX + halfBeam - 1, midX + 2)
    if (ctx.cells[helmZ * w + bridgeLeftCornerX] === 0) {
      occupy(ctx, { type: 'stasis_obelisk', x: bridgeLeftCornerX, z: helmZ, rot: 90 })
    }
    if (ctx.cells[helmZ * w + bridgeRightCornerX] === 0) {
      occupy(ctx, { type: 'stasis_obelisk', x: bridgeRightCornerX, z: helmZ, rot: 270 })
    }

    // Centerline Single Monumental Drive Core Reactor (Engineering Core)
    occupy(ctx, { type: 'warp_core', x: midX, z: mainCoreZ })

    // Keep the main thoroughfare walkway from prow to bridge clear of any random obstacles
    for (let cz = shipMinZ + 1; cz <= bridgeZStart; cz++) {
      if (cz !== mainCoreZ) reserve(ctx, midX, cz)
    }

    // 4. Perimeter Hull Bulwarks & Broadside Dual-Barrel Plasma Turrets
    // (Turrets sit strictly on port/starboard outer gunwales, pointing OUT into space!)
    const isExitTile = (x: number, z: number) => exits.some((e) => Math.abs(e.x - x) <= 0 && Math.abs(e.z - z) <= 0)
    const isStairTile = (x: number, z: number) =>
      (x === stairLeftX && z === bridgeZStart) || (x === stairRightX && z === bridgeZStart)

    // Helper to orient starship outer hull bulwarks flush with hull edges, facing inboard onto the deck
    const getStarshipPerimeterRot = (x: number, z: number): number => {
      const voidW = !isShipCell(x - 1, z)
      const voidE = !isShipCell(x + 1, z)
      const voidN = !isShipCell(x, z - 1)
      const voidS = !isShipCell(x, z + 1)
      if (voidW && !voidE && !voidN && !voidS) return 90 // Port: runs along Z, faces inboard East
      if (voidE && !voidW && !voidN && !voidS) return 270 // Starboard: runs along Z, faces inboard West
      if (voidN && !voidS && !voidW && !voidE) return 0 // Bow: runs along X, faces inboard South
      if (voidS && !voidN && !voidW && !voidE) return 180 // Stern: runs along X, faces inboard North
      if (voidS) return 180
      if (z === shipMinZ) return 0
      if (voidW && !isShipCell(x - 1, z + 1)) return 90
      if (voidE && !isShipCell(x + 1, z + 1)) return 270
      if (voidW) return 90
      if (voidE) return 270
      return 0
    }

    for (let z = shipMinZ; z <= shipMaxZ; z++) {
      for (let x = 0; x < w; x++) {
        if (!isShipCell(x, z)) continue
        const isPerimeter =
          !isShipCell(x - 1, z) ||
          !isShipCell(x + 1, z) ||
          !isShipCell(x, z - 1) ||
          !isShipCell(x, z + 1)

        if (!isPerimeter) continue
        if (isExitTile(x, z) || isStairTile(x, z)) continue
        if (x === midX && z === shipMinZ) continue // forward sensor array spot

        if (ctx.cells[z * w + x] === 0) {
          const railRot = getStarshipPerimeterRot(x, z)
          // Port broadside battery (dual-barrel turrets pointing WEST into space at rot 270)
          if (!isShipCell(x - 1, z) && isShipCell(x + 1, z) && z >= shipMinZ + 3 && z <= bridgeZStart - 1) {
            if (z % 2 === 0) {
              occupy(ctx, { type: 'turret_emplacement', x, z, rot: 270 })
            } else {
              occupy(ctx, { type: 'ship_railing', x, z, rot: railRot })
            }
          }
          // Starboard broadside battery (dual-barrel turrets pointing EAST into space at rot 90)
          else if (!isShipCell(x + 1, z) && isShipCell(x - 1, z) && z >= shipMinZ + 3 && z <= bridgeZStart - 1) {
            if (z % 2 === 0) {
              occupy(ctx, { type: 'turret_emplacement', x, z, rot: 90 })
            } else {
              occupy(ctx, { type: 'ship_railing', x, z, rot: railRot })
            }
          }
          // Bow, Stern, and Command Bridge hull bulwarks (railings along the perimeter drop)
          else {
            occupy(ctx, { type: 'ship_railing', x, z, rot: railRot })
          }
        }
      }
    }

    // 5. Cryo-stasis pods and plasma conduit pipes mounted against outer side bulkheads
    const bayCandidates = [
      { x: midX - 2, z: mainCoreZ, rot: 90 },
      { x: midX + 2, z: mainCoreZ, rot: 270 },
      { x: midX - 2, z: mainCoreZ - 2, rot: 90 },
      { x: midX + 2, z: mainCoreZ - 2, rot: 270 },
    ]
    for (const c of bayCandidates) {
      if (isShipCell(c.x, c.z) && ctx.cells[c.z * w + c.x] === 0) {
        const pType: ObstacleType = rng() < 0.5 ? 'cryo_pod' : 'conduit_pipe'
        occupy(ctx, { type: pType, x: c.x, z: c.z, rot: c.rot })
      }
    }
  } else if (theme === 'sky') {
    buildVesselDeckArchitecture('sky')
  } else if (spec.layout === 'cathedral') {
    // Cruciform / Vaulted Apse Cathedral: carve out northern exterior corners so the sanctum forms a narrow vaulted apse
    const apseZ = 4
    const apseIndent = Math.max(2, Math.floor(w * 0.18))
    for (let z = 0; z <= apseZ; z++) {
      for (let x = 0; x < apseIndent; x++) carveExteriorVoid(x, z)
      for (let x = w - apseIndent; x < w; x++) carveExteriorVoid(x, z)
    }
    relocateExitsToPlayableBoundary(exits)
    const exitSetCathedral = new Set(exits.map((e) => `${e.x},${e.z}`))

    // Build perimeter walls around the cruciform silhouette
    const cathedralWalls: GridPoint[] = []
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (heights[z * w + x] === -2) continue
        const isEdge =
          x === 0 ||
          x === w - 1 ||
          z === 0 ||
          z === d - 1 ||
          heights[z * w + (x - 1)] === -2 ||
          heights[z * w + (x + 1)] === -2 ||
          (z > 0 && heights[(z - 1) * w + x] === -2) ||
          (z < d - 1 && heights[(z + 1) * w + x] === -2)
        if (isEdge && !exitSetCathedral.has(`${x},${z}`)) {
          cathedralWalls.push({ x, z })
        }
      }
    }
    addWallRuns(ctx, cathedralWalls, 'wall')

    const colLeft = Math.max(apseIndent + 1, 3)
    const colRight = Math.min(w - apseIndent - 2, w - 4)
    for (let z = apseZ + 1; z < d - 4; z += 3) {
      occupy(ctx, { type: 'pillar', x: colLeft, z })
      occupy(ctx, { type: 'pillar', x: colRight, z })
    }
    // Northern Sanctum Dais (Elevated 2.5D tier inside the vaulted apse)
    const daisX1 = Math.max(apseIndent + 1, Math.floor(w / 2) - 2)
    const daisX2 = Math.min(w - apseIndent - 2, Math.floor(w / 2) + 2)
    for (let z = 1; z <= apseZ; z++) {
      for (let x = daisX1; x <= daisX2; x++) {
        if (heights[z * w + x] !== -2) heights[z * w + x] = 1
      }
    }
    // Walkable sanctum dais staircase
    const midX = Math.floor(w / 2)
    occupy(ctx, { type: 'stairs', x: midX - 1, z: apseZ + 1, w: 2, d: 1, rot: 0 })
    heights[(apseZ + 1) * w + (midX - 1)] = 0
    heights[(apseZ + 1) * w + midX] = 0

    // Side chapel pilasters forming tactical nooks along the nave
    for (let z = apseZ + 2; z < d - 5; z += 4) {
      if (ctx.cells[z * w + 1] === 0) occupy(ctx, { type: 'wall', x: 1, z, h: 2.2 })
      if (ctx.cells[z * w + (w - 2)] === 0) occupy(ctx, { type: 'wall', x: w - 2, z, h: 2.2 })
    }

    surfaces.push(
      { x: Math.floor(w / 2), z: 3, type: 'blessed' },
      { x: Math.floor(w / 2) - 1, z: 3, type: 'blessed' },
      { x: Math.floor(w / 2) + 1, z: 3, type: 'blessed' }
    )
    occupy(ctx, { type: 'sarcophagus', x: Math.floor(w / 2) - 1, z: 2, w: 2, d: 1 })
    // Side alcove statues and bookshelves in the wide transept wings
    occupy(ctx, { type: 'statue', x: 1, z: Math.floor(d * 0.48), rot: 90 })
    occupy(ctx, { type: 'statue', x: w - 2, z: Math.floor(d * 0.48), rot: 270 })
    occupy(ctx, { type: 'bookshelf', x: 1, z: Math.floor(d * 0.68), rot: 90 })
    occupy(ctx, { type: 'bookshelf', x: w - 2, z: Math.floor(d * 0.68), rot: 270 })
  } else if (spec.layout === 'l_shape') {
    // ── Non-Rectangular L-Shaped Wing / Dogleg Corner Layout ──
    const cutRight = rng() < 0.5
    const cutW = Math.max(5, Math.floor(w * 0.42))
    const cutD = Math.max(5, Math.floor(d * 0.44))
    for (let z = 0; z < cutD; z++) {
      for (let x = cutRight ? w - cutW : 0; x < (cutRight ? w : cutW); x++) {
        carveExteriorVoid(x, z)
      }
    }
    relocateExitsToPlayableBoundary(exits)
    const lExitSet = new Set(exits.map((e) => `${e.x},${e.z}`))

    const boundaryCells: GridPoint[] = []
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (heights[z * w + x] === -2) continue
        const isEdge =
          x === 0 ||
          x === w - 1 ||
          z === 0 ||
          z === d - 1 ||
          heights[z * w + (x - 1)] === -2 ||
          heights[z * w + (x + 1)] === -2 ||
          (z > 0 && heights[(z - 1) * w + x] === -2) ||
          (z < d - 1 && heights[(z + 1) * w + x] === -2)
        if (isEdge && !lExitSet.has(`${x},${z}`)) {
          boundaryCells.push({ x, z })
        }
      }
    }
    const isUrbanL = theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk'
    const isArchBoundaryL =
      interior || isUrbanL || theme === 'cavern' || theme === 'ruins' || theme === 'castle' || theme === 'temple' || theme === 'sanguine' || theme === 'sewer'
    if (isArchBoundaryL) {
      addWallRuns(ctx, boundaryCells, 'wall')
    } else {
      const bType = toThematicObstacle(theme, 'tree', rng)
      for (const c of boundaryCells) {
        if (rng() < 0.8) occupy(ctx, { type: bType, x: c.x, z: c.z })
      }
    }

    // Elevate the northern wing alcove (tier 1) with walkable stairs at the dogleg bend
    const wingX1 = cutRight ? 1 : cutW + 1
    const wingX2 = cutRight ? w - cutW - 2 : w - 2
    for (let z = 1; z < cutD - 1; z++) {
      for (let x = wingX1; x <= wingX2; x++) {
        if (heights[z * w + x] !== -2) heights[z * w + x] = 1
      }
    }
    const stairX = Math.floor((wingX1 + wingX2) / 2)
    const stairZ = cutD - 1
    if (inBounds(ctx, stairX, stairZ)) {
      clearCell(ctx, stairX, stairZ)
      occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, w: 2, d: 1, rot: 0 })
      heights[stairZ * w + stairX] = 0
      if (inBounds(ctx, stairX + 1, stairZ)) heights[stairZ * w + (stairX + 1)] = 0
    }

    if (isUrbanL) {
      const roadMatL: FloorMaterialKind = theme === 'cyberpunk' ? 'metal' : theme === 'city' ? 'stone' : 'cobble'
      const barMidZ = Math.floor((cutD + d - 2) / 2)
      for (let z = cutD; z < d - 1; z++) {
        for (let x = Math.max(1, stairX - 1); x <= Math.min(w - 2, stairX + 2); x++) {
          if (heights[z * w + x] !== -2) floorOverrides.push({ x, z, kind: roadMatL })
        }
      }
      for (let x = 1; x < w - 1; x++) {
        for (let z = Math.max(cutD, barMidZ - 1); z <= Math.min(d - 2, barMidZ + 1); z++) {
          if (heights[z * w + x] !== -2) floorOverrides.push({ x, z, kind: roadMatL })
        }
      }
      if (!spec.intentionalProps) {
        const wingFixtures: ObstacleType[] =
          theme === 'steampunk'
            ? ['steam_boiler', 'steam_pipe', 'clockwork_gear']
            : theme === 'cyberpunk'
              ? ['arcology_spire', 'plasma_generator', 'cyber_kiosk']
              : ['skyscraper', 'neon_kiosk', 'traffic_light']
        const lampTypeL: ObstacleType = theme === 'steampunk' ? 'gas_lamp' : theme === 'cyberpunk' ? 'cyber_street_light' : 'street_light'
        const wingSpots = [
          { x: wingX1 + 1, z: 2 },
          { x: wingX2 - 1, z: 2 },
          { x: stairX, z: 2 },
        ]
        wingSpots.forEach((sp, i) => {
          if (inBounds(ctx, sp.x, sp.z) && heights[sp.z * w + sp.x] === 1 && ctx.cells[sp.z * w + sp.x] === 0 && !exits.some((e) => Math.abs(e.x - sp.x) <= 1 && Math.abs(e.z - sp.z) <= 1)) {
            occupy(ctx, { type: wingFixtures[i % wingFixtures.length], x: sp.x, z: sp.z, preserveType: true })
          }
        })
        const lampCornersL = [
          { x: Math.max(2, stairX - 2), z: cutD + 1 },
          { x: Math.min(w - 3, stairX + 3), z: cutD + 1 },
          { x: Math.max(2, stairX - 2), z: Math.min(d - 4, barMidZ + 2) },
          { x: Math.min(w - 3, stairX + 3), z: Math.min(d - 4, barMidZ + 2) },
        ]
        for (const lc of lampCornersL) {
          const sx =
            theme === 'city' && heights[lc.z * w + lc.x] === 0 && !floorOverrides.some((f) => f.x === lc.x && f.z === lc.z) && !isCitySidewalkX(lc.x, w)
              ? (getCitySidewalkColumns(w, 2, w - 3).find((c) => Math.abs(c - lc.x) <= 2 && heights[lc.z * w + c] === 0) ?? lc.x)
              : lc.x
          if (
            inBounds(ctx, sx, lc.z) &&
            heights[lc.z * w + sx] >= 0 &&
            ctx.cells[lc.z * w + sx] === 0 &&
            !(theme === 'city' && heights[lc.z * w + sx] === 0 && !floorOverrides.some((f) => f.x === sx && f.z === lc.z) && isCityRoadLaneX(sx, w)) &&
            !exits.some((e) => Math.abs(e.x - sx) <= 1 && Math.abs(e.z - lc.z) <= 1)
          ) {
            const rot = theme === 'city' && isCitySidewalkX(sx, w) ? citySidewalkFacingRot(lampTypeL, sx, w, 0) : 0
            occupy(ctx, { type: lampTypeL, x: sx, z: lc.z, rot, preserveType: true })
          }
        }
      }
    }

    // Corner focal pillar / statue at the dogleg turn
    const rawCornerX = cutRight ? w - cutW - 2 : cutW + 1
    const cornerZ = cutD + 1
    const cornerX =
      theme === 'city' && !isCitySidewalkX(rawCornerX, w)
        ? (getCitySidewalkColumns(w, 2, w - 3).find((c) => Math.abs(c - rawCornerX) <= 3 && heights[cornerZ * w + c] === 0) ?? rawCornerX)
        : rawCornerX
    if (inBounds(ctx, cornerX, cornerZ) && ctx.cells[cornerZ * w + cornerX] === 0) {
      const cornerType: ObstacleType = theme === 'city' ? 'traffic_light' : toThematicObstacle(theme, 'pillar', rng)
      if (!(theme === 'city' && heights[cornerZ * w + cornerX] === 0 && isCityRoadLaneX(cornerX, w))) {
        occupy(ctx, { type: cornerType, x: cornerX, z: cornerZ })
      }
    }

    // Sewer / waterway variant for L-shape: carve a sunken 2-tile elbow channel hugging the inner turn with stone plank bridges
    if (theme === 'sewer' || (spec.waterway && spec.waterway !== 'none')) {
      const chX = cutRight ? Math.max(2, wingX1 + 2) : Math.min(w - 4, wingX2 - 3)
      const chZ = Math.min(d - 4, cutD + 2)
      const chMat: FloorMaterialKind = 'cobble'
      for (let z = 2; z <= chZ; z++) {
        for (const px of [chX, chX + 1]) {
          if (!inBounds(ctx, px, z) || heights[z * w + px] === -2) continue
          if (exits.some((e) => Math.abs(e.x - px) <= 1 && Math.abs(e.z - z) <= 1)) continue
          if (partySpawns.some((sp) => Math.abs(sp.x - px) <= 1 && Math.abs(sp.z - z) <= 1)) continue
          if (z === Math.floor(cutD * 0.55) || z === chZ) {
            heights[z * w + px] = 0
            floorOverrides.push({ x: px, z, kind: 'wood' })
          } else {
            clearCell(ctx, px, z)
            heights[z * w + px] = -1
            surfaces.push({ x: px, z, type: 'water' })
            if (rng() < 0.35) occupy(ctx, { type: 'water', x: px, z, preserveType: true })
          }
        }
      }
      const xStart = Math.min(chX, cutRight ? w - 3 : 2)
      const xEnd = Math.max(chX + 1, cutRight ? w - 3 : 2)
      for (let x = xStart; x <= xEnd; x++) {
        if (!inBounds(ctx, x, chZ) || heights[chZ * w + x] === -2) continue
        if (exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - chZ) <= 1)) continue
        if (partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - chZ) <= 1)) continue
        if (Math.abs(x - Math.floor((xStart + xEnd) / 2)) <= 0) {
          heights[chZ * w + x] = 0
          floorOverrides.push({ x, z: chZ, kind: chMat })
        } else {
          clearCell(ctx, x, chZ)
          heights[chZ * w + x] = -1
          surfaces.push({ x, z: chZ, type: 'water' })
        }
      }
    }
  } else if (spec.layout === 't_junction') {
    // ── Non-Rectangular T-Shaped Grand Junction / Transept Layout ──
    const stemHalf = Math.max(3, Math.floor(w * 0.22))
    const midX = Math.floor(w / 2)
    const stemX1 = midX - stemHalf
    const stemX2 = midX + stemHalf
    const wingZEnd = Math.floor(d * 0.48)

    // Carve out SW and SE exterior quadrants so the southern half is a narrow central approach stem
    for (let z = wingZEnd + 1; z < d; z++) {
      for (let x = 0; x < stemX1; x++) carveExteriorVoid(x, z)
      for (let x = stemX2 + 1; x < w; x++) carveExteriorVoid(x, z)
    }
    relocateExitsToPlayableBoundary(exits)
    const tExitSet = new Set(exits.map((e) => `${e.x},${e.z}`))

    const boundaryCells: GridPoint[] = []
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (heights[z * w + x] === -2) continue
        const isEdge =
          x === 0 ||
          x === w - 1 ||
          z === 0 ||
          z === d - 1 ||
          heights[z * w + (x - 1)] === -2 ||
          heights[z * w + (x + 1)] === -2 ||
          (z > 0 && heights[(z - 1) * w + x] === -2) ||
          (z < d - 1 && heights[(z + 1) * w + x] === -2)
        if (isEdge && !tExitSet.has(`${x},${z}`)) {
          boundaryCells.push({ x, z })
        }
      }
    }
    const isUrbanT = theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk'
    const isArchBoundaryT =
      interior || isUrbanT || theme === 'cavern' || theme === 'ruins' || theme === 'castle' || theme === 'temple' || theme === 'sanguine' || theme === 'sewer'
    if (isArchBoundaryT) {
      addWallRuns(ctx, boundaryCells, 'wall')
    } else {
      const bType = toThematicObstacle(theme, 'tree', rng)
      for (const c of boundaryCells) {
        if (rng() < 0.8) occupy(ctx, { type: bType, x: c.x, z: c.z })
      }
    }

    // Elevate the West and East transept wings (tier 1) with stairs facing the central junction
    for (let z = 1; z < wingZEnd; z++) {
      for (let x = 1; x < stemX1 - 1; x++) if (heights[z * w + x] !== -2) heights[z * w + x] = 1
      for (let x = stemX2 + 2; x < w - 1; x++) if (heights[z * w + x] !== -2) heights[z * w + x] = 1
    }
    const wingMidZ = Math.floor(wingZEnd / 2)
    if (inBounds(ctx, stemX1 - 1, wingMidZ)) {
      clearCell(ctx, stemX1 - 1, wingMidZ)
      occupy(ctx, { type: 'stairs', x: stemX1 - 1, z: wingMidZ, rot: 90 })
      heights[wingMidZ * w + (stemX1 - 1)] = 0
      if (inBounds(ctx, stemX1 - 2, wingMidZ)) clearCell(ctx, stemX1 - 2, wingMidZ)
      if (inBounds(ctx, stemX1, wingMidZ)) clearCell(ctx, stemX1, wingMidZ)
    }
    if (inBounds(ctx, stemX2 + 1, wingMidZ)) {
      clearCell(ctx, stemX2 + 1, wingMidZ)
      occupy(ctx, { type: 'stairs', x: stemX2 + 1, z: wingMidZ, rot: 270 })
      heights[wingMidZ * w + (stemX2 + 1)] = 0
      if (inBounds(ctx, stemX2 + 2, wingMidZ)) clearCell(ctx, stemX2 + 2, wingMidZ)
      if (inBounds(ctx, stemX2, wingMidZ)) clearCell(ctx, stemX2, wingMidZ)
    }

    if (isUrbanT || interior) {
      const corridorMat: FloorMaterialKind = theme === 'cyberpunk' ? 'metal' : theme === 'city' ? 'stone' : 'cobble'
      for (let z = 1; z < d - 1; z++) {
        for (let x = stemX1 + 1; x <= stemX2 - 1; x++) {
          if (heights[z * w + x] === 0) floorOverrides.push({ x, z, kind: corridorMat })
        }
      }
      for (let z = Math.max(1, wingZEnd - 1); z <= Math.min(d - 2, wingZEnd + 1); z++) {
        for (let x = 1; x < w - 1; x++) {
          if (heights[z * w + x] === 0) floorOverrides.push({ x, z, kind: corridorMat })
        }
      }
      if (isUrbanT && !spec.intentionalProps) {
        const wingFixtures: ObstacleType[] =
          theme === 'steampunk'
            ? ['steam_boiler', 'clockwork_gear', 'steam_pipe', 'clockwork_kiosk']
            : theme === 'cyberpunk'
              ? ['arcology_spire', 'plasma_generator', 'cyber_kiosk', 'holo_billboard']
              : ['skyscraper', 'neon_kiosk', 'traffic_light', 'bus_stop']
        const lampTypeT: ObstacleType = theme === 'steampunk' ? 'gas_lamp' : theme === 'cyberpunk' ? 'cyber_street_light' : 'street_light'
        const wingCandidates = [
          { x: 2, z: 2 },
          { x: w - 3, z: 2 },
          { x: Math.max(2, stemX1 - 3), z: Math.max(2, wingZEnd - 2) },
          { x: Math.min(w - 3, stemX2 + 3), z: Math.max(2, wingZEnd - 2) },
        ]
        wingCandidates.forEach((wc, i) => {
          if (
            inBounds(ctx, wc.x, wc.z) &&
            Math.abs(wc.z - wingMidZ) >= 1 &&
            heights[wc.z * w + wc.x] === 1 &&
            ctx.cells[wc.z * w + wc.x] === 0 &&
            !exits.some((e) => Math.abs(e.x - wc.x) <= 1 && Math.abs(e.z - wc.z) <= 1)
          ) {
            occupy(ctx, { type: wingFixtures[i % wingFixtures.length], x: wc.x, z: wc.z, preserveType: true })
          }
        })
        const lampCornersT = [
          { x: stemX1 + 1, z: Math.min(d - 4, wingZEnd + 2) },
          { x: stemX2 - 1, z: Math.min(d - 4, wingZEnd + 2) },
          { x: stemX1 + 1, z: Math.max(wingZEnd + 4, d - 5) },
          { x: stemX2 - 1, z: Math.max(wingZEnd + 4, d - 5) },
        ]
        for (const lc of lampCornersT) {
          if (
            inBounds(ctx, lc.x, lc.z) &&
            heights[lc.z * w + lc.x] >= 0 &&
            ctx.cells[lc.z * w + lc.x] === 0 &&
            !partySpawns.some((sp) => Math.abs(sp.x - lc.x) <= 1 && Math.abs(sp.z - lc.z) <= 1) &&
            !exits.some((e) => Math.abs(e.x - lc.x) <= 1 && Math.abs(e.z - lc.z) <= 1)
          ) {
            occupy(ctx, { type: lampTypeT, x: lc.x, z: lc.z, preserveType: true })
          }
        }
      }
    }

    // Flanking pillars at the T-intersection threshold
    occupy(ctx, { type: toThematicObstacle(theme, 'pillar', rng), x: stemX1 + 1, z: wingZEnd })
    occupy(ctx, { type: toThematicObstacle(theme, 'pillar', rng), x: stemX2 - 1, z: wingZEnd })

    // Sewer / waterway variant for T-junction: carve recessed drainage canal along central approach + cross-arm with masonry walkways
    if (theme === 'sewer' || (spec.waterway && spec.waterway !== 'none')) {
      const canalX1 = midX - 1
      const canalX2 = midX
      const crossCanalZ = Math.max(2, wingMidZ)
      const bridgeZs = new Set([Math.max(3, wingZEnd + 2), Math.min(d - 4, wingZEnd + 5)])
      for (let z = 1; z < d - 1; z++) {
        for (let cx = canalX1; cx <= canalX2; cx++) {
          if (heights[z * w + cx] === -2) continue
          if (exits.some((e) => Math.abs(e.x - cx) <= 1 && Math.abs(e.z - z) <= 1)) continue
          if (partySpawns.some((sp) => Math.abs(sp.x - cx) <= 1 && Math.abs(sp.z - z) <= 1)) continue
          clearCell(ctx, cx, z)
          if (bridgeZs.has(z) || Math.abs(z - crossCanalZ) <= 1) {
            heights[z * w + cx] = 0
            floorOverrides.push({ x: cx, z, kind: 'cobble' })
          } else {
            heights[z * w + cx] = -1
            surfaces.push({ x: cx, z, type: 'water' })
            if (rng() < 0.35) occupy(ctx, { type: 'water', x: cx, z, preserveType: true })
          }
        }
      }
      // Flanking wall alcoves along east/west stem edges
      if (THEME_ALLOWED_OBSTACLES[theme]?.includes('sewer_pipe_junction')) {
        for (const alcZ of [Math.max(2, crossCanalZ - 1), Math.min(d - 4, wingZEnd + 3)]) {
          if (ctx.cells[alcZ * w + (stemX1 + 1)] === 0) occupy(ctx, { type: 'sewer_pipe_junction', x: stemX1 + 1, z: alcZ, preserveType: true })
          if (ctx.cells[alcZ * w + (stemX2 - 1)] === 0) occupy(ctx, { type: 'drainage_culvert', x: stemX2 - 1, z: alcZ, preserveType: true })
        }
      }
    }
  } else if (spec.layout === 'rotunda') {
    // ── Circular / Octagonal Rotunda / Ritual Arena Layout ──
    const cx = (w - 1) / 2
    const cz = (d - 1) / 2
    const maxR = Math.min(w, d) * 0.47
    const isInsideOctagon = (x: number, z: number) => {
      const dx = Math.abs(x - cx)
      const dz = Math.abs(z - cz)
      return dx <= maxR && dz <= maxR && dx + dz <= maxR * 1.38
    }

    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (!isInsideOctagon(x, z)) {
          carveExteriorVoid(x, z)
        }
      }
    }
    relocateExitsToPlayableBoundary(exits)
    const rExitSet = new Set(exits.map((e) => `${e.x},${e.z}`))

    const isArchBoundaryR =
      interior || theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk' || theme === 'castle' || theme === 'temple' || theme === 'sanguine' || theme === 'sewer' || theme === 'cavern' || theme === 'ruins'
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (heights[z * w + x] === -2) continue
        const isEdge =
          x === 0 ||
          x === w - 1 ||
          z === 0 ||
          z === d - 1 ||
          !isInsideOctagon(x - 1, z) ||
          !isInsideOctagon(x + 1, z) ||
          !isInsideOctagon(x, z - 1) ||
          !isInsideOctagon(x, z + 1)
        if (isEdge && !rExitSet.has(`${x},${z}`)) {
          const bType = isArchBoundaryR ? 'wall' : toThematicObstacle(theme, 'tree', rng)
          if (isArchBoundaryR || rng() < 0.78) {
            occupy(ctx, { type: bType, x, z })
          }
        }
      }
    }

    // Central raised circular dais (radius 2.2) with 4 cardinal staircases
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) + Math.abs(dz) <= 3 && inBounds(ctx, midX + dx, midZ + dz)) {
          heights[(midZ + dz) * w + (midX + dx)] = 1
        }
      }
    }
    surfaces.push({ x: midX, z: midZ, type: theme === 'volcano' || theme === 'abyssal' ? 'fire' : 'blessed' })
    const cardinalStairs = [
      { x: midX, z: midZ - 2, rot: 180 },
      { x: midX, z: midZ + 2, rot: 0 },
      { x: midX - 2, z: midZ, rot: 270 },
      { x: midX + 2, z: midZ, rot: 90 },
    ]
    for (const st of cardinalStairs) {
      if (inBounds(ctx, st.x, st.z)) {
        occupy(ctx, { type: 'stairs', x: st.x, z: st.z, rot: st.rot })
        heights[st.z * w + st.x] = 0
      }
    }

    // Concentric ring of 8 colonnade pillars / monoliths around the central dais
    const ringRadius = Math.max(4, Math.floor(maxR * 0.62))
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4 + Math.PI / 8
      const px = Math.round(cx + Math.cos(ang) * ringRadius)
      const pz = Math.round(cz + Math.sin(ang) * ringRadius)
      if (inBounds(ctx, px, pz) && heights[pz * w + px] >= 0 && ctx.cells[pz * w + px] === 0) {
        occupy(ctx, { type: toThematicObstacle(theme, a % 2 === 0 ? 'pillar' : 'statue', rng), x: px, z: pz })
      }
    }
  } else if (spec.layout === 'island_bastion') {
    // ── Moat-Ringed Island Bastion / Floating Citadel Platform Connected by Causeway Bridges ──
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const moatHazard: ObstacleType =
      theme === 'volcano' || theme === 'abyssal'
        ? 'lava'
        : theme === 'astral'
          ? 'space_void'
          : theme === 'glacier'
            ? 'ice_crevasse'
            : theme === 'crypt'
              ? 'pit'
              : 'water'
    const moatSurface: SurfaceType | null =
      moatHazard === 'lava' ? 'fire' : moatHazard === 'water' ? 'water' : moatHazard === 'ice_crevasse' ? 'ice' : null

    // Chamfer outer corners for an octagonal arena frame
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if ((x + z < 3) || (w - 1 - x + z < 3) || (x + (d - 1 - z) < 3) || ((w - 1 - x) + (d - 1 - z) < 3)) {
          carveExteriorVoid(x, z)
        }
      }
    }
    relocateExitsToPlayableBoundary(exits)

    // Carve a 2-tile-wide moat ring at distance 4..5 from center, bridged on South, North, and East/West
    for (let z = 2; z < d - 2; z++) {
      for (let x = 2; x < w - 2; x++) {
        if (heights[z * w + x] === -2) continue
        const dist = Math.max(Math.abs(x - midX), Math.abs(z - midZ))
        const isSouthBridge = Math.abs(x - midX) <= 1 && z >= midZ
        const isNorthBridge = Math.abs(x - midX) <= 1 && z <= midZ
        const isWestBridge = Math.abs(z - midZ) <= 0 && x < midX
        const isEastBridge = Math.abs(z - midZ) <= 0 && x > midX
        if ((dist === 4 || dist === 5) && !isSouthBridge && !isNorthBridge && !isWestBridge && !isEastBridge) {
          occupy(ctx, { type: moatHazard, x, z })
          heights[z * w + x] = -1
          if (moatSurface) surfaces.push({ x, z, type: moatSurface })
        } else if (dist <= 3) {
          // Central island bastion elevated to tier 1
          heights[z * w + x] = 1
        }
      }
    }

    // Bridgehead stairs ascending onto the central island bastion
    const bridgeStairs = [
      { x: midX, z: midZ + 3, rot: 0 },
      { x: midX, z: midZ - 3, rot: 180 },
      { x: midX - 3, z: midZ, rot: 270 },
      { x: midX + 3, z: midZ, rot: 90 },
    ]
    for (const bs of bridgeStairs) {
      if (inBounds(ctx, bs.x, bs.z)) {
        clearCell(ctx, bs.x, bs.z)
        occupy(ctx, { type: 'stairs', x: bs.x, z: bs.z, rot: bs.rot })
        heights[bs.z * w + bs.x] = 0
      }
    }
    // Corner bastion pillars on the island
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
      if (inBounds(ctx, midX + dx, midZ + dz) && ctx.cells[(midZ + dz) * w + (midX + dx)] === 0) {
        occupy(ctx, { type: toThematicObstacle(theme, 'pillar', rng), x: midX + dx, z: midZ + dz })
      }
    }
  } else if (spec.layout === 'winding_canyon') {
    // ── Serpentine S-Curve Canyon / Winding Ravine Pass Layout ──
    const midX = w / 2
    const amp = Math.max(2.5, w * 0.22)
    const pathHalfWidth = 3.2

    for (let z = 0; z < d; z++) {
      const t = z / Math.max(1, d - 1)
      const spineX = midX + Math.sin(t * Math.PI * 2) * amp
      for (let x = 0; x < w; x++) {
        const dist = Math.abs(x - spineX)
        if (dist > pathHalfWidth + 2.8) {
          carveExteriorVoid(x, z)
        } else if (dist > pathHalfWidth + 1.4) {
          // High canyon rim wall / cliff trees
          const wallType = interior ? 'wall' : toThematicObstacle(theme, 'rock', rng)
          occupy(ctx, { type: wallType, x, z, h: 1.6 + rng() * 1.4 })
        } else if (dist > pathHalfWidth && z > 2 && z < d - 3) {
          // Elevated flanking sniper ledges (tier 1) overlooking the winding canyon floor
          heights[z * w + x] = 1
        }
      }
    }
    relocateExitsToPlayableBoundary(exits)
    for (const ex of exits) {
      clearCell(ctx, ex.x, ex.z)
      heights[ex.z * w + ex.x] = 0
    }
    // Place rock stairs up to the canyon ledges near the middle bends
    const bend1Z = Math.floor(d * 0.35)
    const bend2Z = Math.floor(d * 0.65)
    for (const bz of [bend1Z, bend2Z]) {
      for (let x = 2; x < w - 2; x++) {
        if (heights[bz * w + x] === 1 && heights[bz * w + (x + 1)] === 0 && ctx.cells[bz * w + x] === 0) {
          occupy(ctx, { type: 'stairs', x, z: bz, rot: 90 })
          heights[bz * w + x] = 0
          break
        }
      }
    }
  } else if (spec.layout === 'split_level') {
    // ── Multi-Tiered Stepped Ziggurat / Terraced Amphitheater (Tiers 0 -> 1 -> 2) ──
    const indent = Math.max(2, Math.floor(w * 0.16))
    const tier1Z = Math.floor(d * 0.66)
    const tier2Z = Math.floor(d * 0.34)
    // Chamfer northern sanctum corners into a stepped ziggurat silhouette
    for (let z = 0; z < tier2Z; z++) {
      for (let x = 0; x < indent; x++) carveExteriorVoid(x, z)
      for (let x = w - indent; x < w; x++) carveExteriorVoid(x, z)
    }
    relocateExitsToPlayableBoundary(exits)
    const sExitSet = new Set(exits.map((e) => `${e.x},${e.z}`))

    const boundaryCells: GridPoint[] = []
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (heights[z * w + x] === -2) continue
        const isEdge =
          x === 0 ||
          x === w - 1 ||
          z === 0 ||
          z === d - 1 ||
          heights[z * w + (x - 1)] === -2 ||
          heights[z * w + (x + 1)] === -2 ||
          (z > 0 && heights[(z - 1) * w + x] === -2) ||
          (z < d - 1 && heights[(z + 1) * w + x] === -2)
        if (isEdge && !sExitSet.has(`${x},${z}`)) boundaryCells.push({ x, z })
      }
    }
    if (interior || theme === 'temple' || theme === 'ruins') {
      addWallRuns(ctx, boundaryCells, 'wall')
    } else {
      const bType = toThematicObstacle(theme, 'rock', rng)
      for (const c of boundaryCells) if (rng() < 0.75) occupy(ctx, { type: bType, x: c.x, z: c.z })
    }

    // Assign elevation tiers: South Foyer = 0, Mid Terrace = 1, High Northern Apex = 2
    for (let z = 1; z < d - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        if (heights[z * w + x] === -2) continue
        if (z <= tier2Z) heights[z * w + x] = 2
        else if (z <= tier1Z) heights[z * w + x] = 1
      }
    }
    const midX = Math.floor(w / 2)
    // Twin flanking staircases from Tier 0 (South Foyer) to Tier 1 (Mid Terrace)
    const stair1Left = Math.max(2, midX - 3)
    const stair1Right = Math.min(w - 3, midX + 3)
    for (const sx of [stair1Left, stair1Right]) {
      clearCell(ctx, sx, tier1Z)
      occupy(ctx, { type: 'stairs', x: sx, z: tier1Z, rot: 0 })
      heights[tier1Z * w + sx] = 0
    }
    // Grand central staircase from Tier 1 (Mid Terrace) to Tier 2 (High Northern Sanctum)
    clearCell(ctx, midX - 1, tier2Z)
    clearCell(ctx, midX, tier2Z)
    occupy(ctx, { type: 'stairs', x: midX - 1, z: tier2Z, w: 2, d: 1, rot: 0 })
    heights[tier2Z * w + (midX - 1)] = 1
    heights[tier2Z * w + midX] = 1

    // Ensure northern exit is reachable if on tier 2
    for (const ex of exits) {
      if (ex.z <= tier2Z && heights[ex.z * w + ex.x] >= 0) {
        heights[ex.z * w + ex.x] = 2
      }
    }

    // Balustrade pillars / braziers along the terrace ledges
    for (const bx of [midX - 2, midX + 2]) {
      if (inBounds(ctx, bx, tier2Z) && ctx.cells[tier2Z * w + bx] === 0) {
        occupy(ctx, { type: toThematicObstacle(theme, 'pillar', rng), x: bx, z: tier2Z })
      }
    }
  } else if (spec.layout === 'chasm') {
    // A treacherous gorge or underground river divides the map, connected by a defended stone bridge
    if (interior || theme === 'cavern') addWallRuns(ctx, perimeterNoExits, 'wall')
    else {
      for (const c of perimeterNoExits) {
        if (rng() < 0.65) {
          const bType = toThematicObstacle(theme, 'tree', rng)
          occupy(ctx, { type: bType, x: c.x, z: c.z })
        }
      }
    }
    const chasmZ1 = Math.floor(d * 0.44)
    const chasmZ2 = Math.floor(d * 0.54)
    const bridgeX1 = Math.floor(w / 2) - 1
    const bridgeX2 = Math.floor(w / 2) + 1
    const chasmHazard: ObstacleType =
      theme === 'volcano' || theme === 'abyssal'
        ? 'lava'
        : theme === 'astral'
          ? 'space_void'
          : theme === 'swamp' || theme === 'forest'
            ? 'water'
            : 'pit'
    for (let cz = chasmZ1; cz <= chasmZ2; cz++) {
      for (let cx = 1; cx < w - 1; cx++) {
        if (cx >= bridgeX1 && cx <= bridgeX2) {
          reserve(ctx, cx, cz, 1) // Keep bridge open
          heights[cz * w + cx] = 0 // Bridge at ground level
        } else {
          occupy(ctx, { type: chasmHazard, x: cx, z: cz })
          heights[cz * w + cx] = -1 // Sunken chasm
          const sType: SurfaceType = theme === 'volcano' ? 'fire' : theme === 'glacier' ? 'ice' : theme === 'swamp' ? 'poison' : 'water'
          surfaces.push({ x: cx, z: cz, type: sType })
        }
      }
    }
    // Raised overlook terrace on the north bluff with stone stairs
    const bluffZ = Math.max(1, chasmZ1 - 3)
    for (let z = 1; z <= bluffZ; z++) {
      for (let x = 1; x <= Math.min(w - 2, 4); x++) {
        heights[z * w + x] = 1
      }
    }
    const stairZ = bluffZ + 1
    if (inBounds(ctx, 2, stairZ) && ctx.cells[stairZ * w + 2] === 0) {
      occupy(ctx, { type: 'stairs', x: 2, z: stairZ, w: 2, d: 1, rot: 0 })
      heights[stairZ * w + 2] = 0
      if (inBounds(ctx, 3, stairZ)) heights[stairZ * w + 3] = 0
    }

    // Bridgehead archways
    occupy(ctx, { type: 'archway', x: bridgeX1, z: chasmZ1 - 1, w: 2, d: 1 })
    occupy(ctx, { type: 'archway', x: bridgeX1, z: chasmZ2 + 1, w: 2, d: 1 })
  } else if (spec.layout === 'chamber_complex') {
    // Two connected chambers: antechamber (south) and inner sanctum (north) with central portal
    addWallRuns(ctx, perimeterNoExits, 'wall')
    const midZ = Math.floor(d * 0.48)
    const gateX1 = Math.floor(w / 2) - 1
    const gateX2 = Math.floor(w / 2)
    const wallCells: GridPoint[] = []
    for (let x = 1; x < w - 1; x++) {
      if (x !== gateX1 && x !== gateX2) wallCells.push({ x, z: midZ })
    }
    addWallRuns(ctx, wallCells, 'wall')

    // Direct walled chamber_complex on an outdoor theme still represents an interior structure:
    // lay full architectural flooring instead of exposing raw beach sand or meadow grass inside walls.
    if (!INTERIOR_THEMES.includes(theme)) {
      const innerFloor: FloorMaterialKind =
        theme === 'desert' ? 'sandstone' : theme === 'island' ? 'marble' : theme === 'village' || theme === 'forest' ? 'wood' : 'stone'
      for (let z = 1; z < d - 1; z++) {
        for (let x = 1; x < w - 1; x++) {
          if (z === midZ && x !== gateX1 && x !== gateX2) continue
          const isNaveRunner = (x === gateX1 || x === gateX2) && z >= 2 && z <= d - 3
          const isDaisCarpet = z >= 3 && z <= midZ - 2 && x >= Math.max(3, gateX1 - 2) && x <= Math.min(w - 4, gateX2 + 2)
          floorOverrides.push({ x, z, kind: isNaveRunner || isDaisCarpet ? 'carpet' : innerFloor })
        }
      }
    }

    // North inner sanctum dais (or sewer catchment + split side catwalks)
    if (theme === 'sewer') {
      // Split-wing catwalks along E/W sides + sunken central sluice channel running N-S through gate
      for (let z = 2; z < midZ - 1; z++) {
        for (let x = 2; x <= 4; x++) heights[z * w + x] = 1
        for (let x = w - 5; x <= w - 3; x++) heights[z * w + x] = 1
      }
      occupy(ctx, { type: 'stairs', x: 3, z: midZ - 1, rot: 0 })
      heights[(midZ - 1) * w + 3] = 0
      occupy(ctx, { type: 'stairs', x: w - 4, z: midZ - 1, rot: 0 })
      heights[(midZ - 1) * w + (w - 4)] = 0
      // Recessed catchment channel down the center with plank crossings
      const bridgeMidZ = Math.min(d - 4, midZ + 3)
      for (let z = 2; z < d - 2; z++) {
        if (z === midZ || z === bridgeMidZ || z === 2 || z === d - 3) {
          for (let cx = gateX1; cx <= gateX2; cx++) floorOverrides.push({ x: cx, z, kind: 'wood' })
        } else {
          for (let cx = gateX1; cx <= gateX2; cx++) {
            if (!partySpawns.some((sp) => Math.abs(sp.x - cx) <= 1 && Math.abs(sp.z - z) <= 1)) {
              heights[z * w + cx] = -1
              surfaces.push({ x: cx, z, type: 'water' })
            }
          }
        }
      }
    } else {
      for (let z = 2; z < midZ - 1; z++) {
        for (let x = 3; x < w - 3; x++) {
          heights[z * w + x] = 1
        }
      }
      // Sanctum ceremonial staircase connecting antechamber to raised inner sanctum
      occupy(ctx, { type: 'stairs', x: gateX1, z: midZ - 1, w: 2, d: 1, rot: 0 })
      heights[(midZ - 1) * w + gateX1] = 0
      heights[(midZ - 1) * w + (gateX1 + 1)] = 0
    }
    // Flanking west/east dais stairs connect raised sanctum to outer aisles so northern access stays open
    const sideStairZ = Math.max(4, Math.floor(midZ * 0.5))
    if (sideStairZ < midZ - 1 && w >= 12) {
      occupy(ctx, { type: 'stairs', x: 2, z: sideStairZ, w: 1, d: 1, rot: 270 })
      heights[sideStairZ * w + 2] = 0
      reserve(ctx, 2, sideStairZ, 1)
      occupy(ctx, { type: 'stairs', x: w - 3, z: sideStairZ, w: 1, d: 1, rot: 90 })
      heights[sideStairZ * w + (w - 3)] = 0
      reserve(ctx, w - 3, sideStairZ, 1)
    }

    // Side alcoves & guard crannies in antechamber
    if (ctx.cells[(midZ + 2) * w + 1] === 0) occupy(ctx, { type: 'wall', x: 1, z: midZ + 2, h: 2.0 })
    if (ctx.cells[(midZ + 2) * w + (w - 2)] === 0) occupy(ctx, { type: 'wall', x: w - 2, z: midZ + 2, h: 2.0 })

    if (theme === 'crypt' || theme === 'ruins') {
      surfaces.push({ x: Math.floor(w / 2), z: 3, type: 'poison' })
    } else if (theme === 'temple' || theme === 'astral') {
      surfaces.push({ x: Math.floor(w / 2), z: 3, type: 'blessed' })
    } else if (theme === 'volcano') {
      surfaces.push({ x: Math.floor(w / 2), z: 3, type: 'fire' })
    }

    if (theme === 'tavern') {
      // Tavern Chamber Complex: South is Common Taproom, North is Innkeeper's Wine Cellar & Storeroom
      occupy(ctx, { type: 'barrel', x: gateX1 - 1, z: midZ })
      occupy(ctx, { type: 'barrel', x: gateX2 + 1, z: midZ })
      // North cellar: casks, crates, and pantry shelves
      occupy(ctx, { type: 'barrel', x: Math.floor(w / 2) - 1, z: 2 })
      occupy(ctx, { type: 'crate', x: 2, z: 2 })
      occupy(ctx, { type: 'crate', x: w - 3, z: 2 })
      occupy(ctx, { type: 'bookshelf', x: 1, z: 3 })
      // South taproom: sturdy tavern tables
      occupy(ctx, { type: 'table', x: Math.floor(w * 0.3), z: midZ + 3, w: 2, d: 1 })
      occupy(ctx, { type: 'table', x: Math.ceil(w * 0.7) - 2, z: midZ + 3, w: 2, d: 1 })
    } else if (theme === 'cavern') {
      // Cavern Chambers: Natural crystal formations and rock barriers
      occupy(ctx, { type: 'rock', x: gateX1 - 1, z: midZ })
      occupy(ctx, { type: 'rock', x: gateX2 + 1, z: midZ })
      occupy(ctx, { type: 'crystal', x: Math.floor(w / 2) - 1, z: 3 })
      occupy(ctx, { type: 'crystal', x: 2, z: 3 })
      occupy(ctx, { type: 'rock', x: w - 3, z: 3 })
    } else {
      // Crypt / Temple / Villa / Ancient Ruins: Two distinct interior wing variations (no 4-pillar square)
      const isDomesticOrVilla = theme === 'island' || theme === 'village' || theme === 'plains' || theme === 'forest'
      const safeCC = (desired: ObstacleType, px: number, pz: number, pw = 1, pd = 1) => {
        const resolved = resolveThemeSafeObstacle(theme, desired, rng)
        if (!resolved) return
        const effW = resolved === 'table' || resolved === 'sarcophagus' ? pw : 1
        occupy(ctx, { type: resolved, x: px, z: pz, w: effW, d: pd, preserveType: true })
      }
      const ccVariant = Math.floor(rng() * 2)
      if (ccVariant === 0) {
        // Variant A: North Dais Centerpiece + Flank Lighting & Reading/Supply Furnishing
        safeCC(isDomesticOrVilla ? 'table' : toThematicObstacle(theme, 'sarcophagus', rng), Math.floor(w / 2) - 1, 3, 2, 1)
        safeCC(isDomesticOrVilla ? 'brazier_pedestal' : toThematicObstacle(theme, 'statue', rng), 2, 3)
        safeCC(isDomesticOrVilla ? 'brazier_pedestal' : toThematicObstacle(theme, 'statue', rng), w - 3, 3)
        safeCC('bookshelf', 2, 2)
        safeCC('weapon_rack', w - 3, 2)
        safeCC('table', 2, midZ + 2, 2, 1)
        safeCC('barrel', w - 3, midZ + 2)
        safeCC('crate', w - 4, midZ + 2)
        if (!isDomesticOrVilla) {
          occupy(ctx, { type: toThematicObstacle(theme, 'rubble', rng), x: Math.floor(w * 0.3), z: midZ + 3, h: 0.6 })
        }
      } else {
        // Variant B: North Archive & Hearth + South Gathering Table / Defensive Cover
        // Keep multi-tile dais table strictly inside flat raised dais (x >= 3) so it never straddles height edges
        const daisTableX = heights[3 * w + 3] === heights[3 * w + 4] ? 3 : 2
        const daisTableW = heights[3 * w + daisTableX] === heights[3 * w + daisTableX + 1] ? 2 : 1
        safeCC('table', daisTableX, 3, daisTableW, 1)
        safeCC('bookshelf', w - 3, 2)
        safeCC('weapon_rack', w - 3, 4)
        safeCC('brazier_pedestal', 2, Math.max(2, midZ - 2))
        safeCC('barrel', w - 3, midZ + 2)
        safeCC('crate', w - 3, midZ + 3)
        safeCC('table', Math.max(2, Math.floor(w * 0.28)), midZ + 2, 2, 1)
        if (!isDomesticOrVilla) {
          const barZ = Math.min(d - 3, midZ + 3)
          for (let bx = Math.floor(w * 0.45); bx <= Math.floor(w * 0.72); bx++) {
            if (ctx.cells[barZ * w + bx] === 0) {
              occupy(ctx, { type: toThematicObstacle(theme, 'rubble', rng), x: bx, z: barZ, h: 0.65 })
            }
          }
        }
      }
    }
  } else if (spec.layout === 'courtyard') {
    // ── Fortified / Ruined Tactical Courtyard Arena ──
    // 1. Fortified outer perimeter with crenellations and tactical breaches
    for (const c of perimeterNoExits) {
      if (rng() < 0.88) {
        occupy(ctx, { type: 'wall', x: c.x, z: c.z, h: 1.8 + rng() * 0.5 })
      } else {
        const breachType = theme === 'city' ? 'concrete_barrier' : toThematicObstacle(theme, 'rubble', rng)
        occupy(ctx, { type: breachType, x: c.x, z: c.z, h: 0.4 })
      }
    }

    const northExit = exits.find((e) => e.z === 0)
    const northGateX = northExit ? northExit.x : Math.floor(w / 2)

    // 2. Northern Battlement Rampart Walkway (Tier 1: Continuous High-Ground Parapet overlooking the courtyard)
    const rampartZEnd = 2
    for (let z = 1; z <= rampartZEnd; z++) {
      for (let x = 1; x < w - 1; x++) {
        // If north exit gatehouse passage, leave at ground level (Tier 0)
        if (northExit && Math.abs(x - northGateX) <= 1) {
          heights[z * w + x] = 0
        } else {
          heights[z * w + x] = 1
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
    }
    // Outer north perimeter crenellations live on z = 0 (perimeterNoExits) so z = 1..2 stays a clear,
    // unbroken 2-tile-deep battlement walkway linking the NW/NE corner bastions and stair landings.
    if (northExit) {
      occupy(ctx, { type: 'archway', x: northGateX - 1, z: 1, w: 2, d: 1 })
    }

    // Twin Walkable Stone Stairs ascending onto the northern rampart (outside NW/NE 3x3 bastions & gatehouse)
    const rampStair1X = Math.max(5, Math.min(northExit ? northGateX - 3 : Math.floor(w * 0.3), Math.floor(w * 0.28)))
    const rampStair2X = Math.min(w - 6, Math.max(northExit ? northGateX + 3 : Math.ceil(w * 0.7), Math.floor(w * 0.74)))
    for (const rx of [rampStair1X, rampStair2X]) {
      const sz = rampartZEnd + 1
      if (inBounds(ctx, rx, sz)) {
        clearCell(ctx, rx, sz)
        if (inBounds(ctx, rx, rampartZEnd)) clearCell(ctx, rx, rampartZEnd)
        if (inBounds(ctx, rx, rampartZEnd - 1)) clearCell(ctx, rx, rampartZEnd - 1)
        if (inBounds(ctx, rx, sz + 1)) clearCell(ctx, rx, sz + 1)
        occupy(ctx, { type: 'stairs', x: rx, z: sz, rot: 0 })
        heights[sz * w + rx] = 0
        if (inBounds(ctx, rx, rampartZEnd)) heights[rampartZEnd * w + rx] = 1
      }
    }

    // 3. Four Walkable Corner Bastions / Watchtowers (3x3 platforms at Tier 1)
    const bastionSize = 3
    const bastions = [
      { name: 'NW', x1: 1, x2: bastionSize, z1: 1, z2: bastionSize, stairX: 2, stairZ: bastionSize + 1, entryX: 2, entryZ: bastionSize, stairRot: 0 },
      { name: 'NE', x1: w - 1 - bastionSize, x2: w - 2, z1: 1, z2: bastionSize, stairX: w - bastionSize, stairZ: bastionSize + 1, entryX: w - bastionSize, entryZ: bastionSize, stairRot: 0 },
      { name: 'SW', x1: 1, x2: bastionSize, z1: d - 1 - bastionSize, z2: d - 2, stairX: 2, stairZ: d - 2 - bastionSize, entryX: 2, entryZ: d - 1 - bastionSize, stairRot: 180 },
      { name: 'SE', x1: w - 1 - bastionSize, x2: w - 2, z1: d - 1 - bastionSize, z2: d - 2, stairX: w - bastionSize, stairZ: d - 2 - bastionSize, entryX: w - bastionSize, entryZ: d - 1 - bastionSize, stairRot: 180 },
    ]
    for (const b of bastions) {
      for (let z = b.z1; z <= b.z2; z++) {
        for (let x = b.x1; x <= b.x2; x++) {
          heights[z * w + x] = 1
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
      // Outer perimeter walls (0, w-1, d-1) already enclose the courtyard, so place a single turret
      // corner pillar at the extreme outer corner and keep all 3x3 platform walkways & stair entries open.
      const outerCornerX = b.name.includes('W') ? b.x1 : b.x2
      const outerCornerZ = b.name.includes('N') ? b.z1 : b.z2
      if ((outerCornerX !== b.entryX || outerCornerZ !== b.entryZ) && ctx.cells[outerCornerZ * w + outerCornerX] === 0) {
        occupy(ctx, { type: toThematicObstacle(theme, 'pillar', rng), x: outerCornerX, z: outerCornerZ })
      }
      // Keep entry tile and bottom stair approach strictly clear so stair ascent onto bastion is never blocked
      clearCell(ctx, b.entryX, b.entryZ)
      const approachZ = b.stairZ + (b.stairRot === 0 ? 1 : -1)
      if (inBounds(ctx, b.stairX, approachZ)) clearCell(ctx, b.stairX, approachZ)
      // Walkable access stairs from the courtyard floor up onto each bastion
      if (inBounds(ctx, b.stairX, b.stairZ)) {
        clearCell(ctx, b.stairX, b.stairZ)
        occupy(ctx, { type: 'stairs', x: b.stairX, z: b.stairZ, rot: b.stairRot })
        heights[b.stairZ * w + b.stairX] = 0
      }
    }

    // 4. Courtyard Interior Variation (replaces repetitive central dais + 4 pillars + archway)
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const courtyardStyle = Math.floor(rng() * 3)
    const rubbleObs = toThematicObstacle(theme, 'rubble', rng)
    const pillarObs = toThematicObstacle(theme, 'pillar', rng)

    if (courtyardStyle === 0) {
      // Sub-archetype A: Open Flagstone Arena with paved crosspaths and a single asymmetric gallery wing
      for (let x = 2; x < w - 2; x++) {
        if (heights[midZ * w + x] === 0) floorOverrides.push({ x, z: midZ, kind: 'cobble' })
      }
      for (let z = rampartZEnd + 1; z < d - 2; z++) {
        if (heights[z * w + midX] === 0) floorOverrides.push({ x: midX, z, kind: 'cobble' })
      }
      // Single offset gallery wall along West wing (not centered, no archway)
      const wingX = Math.max(bastionSize + 2, Math.floor(w * 0.28))
      const wingZ1 = rampartZEnd + 3
      const wingZ2 = Math.min(d - 5, Math.floor(d * 0.72))
      const wingGap = Math.floor((wingZ1 + wingZ2) / 2)
      for (let z = wingZ1; z <= wingZ2; z++) {
        if (Math.abs(z - wingGap) <= 1) continue
        if (ctx.cells[z * w + wingX] === 0) occupy(ctx, { type: 'wall', x: wingX, z, h: 1.4 })
      }
    } else if (courtyardStyle === 1) {
      // Sub-archetype B: Split Cloister Parapets with diagonal cover & clear center avenue
      const westParapetX = Math.max(bastionSize + 2, Math.floor(w * 0.3))
      const eastParapetX = Math.min(w - 1 - bastionSize - 2, Math.ceil(w * 0.7))
      for (let z = rampartZEnd + 2; z <= Math.min(midZ, d - 5); z++) {
        if (z % 2 === 0 && ctx.cells[z * w + westParapetX] === 0) {
          occupy(ctx, { type: 'wall', x: westParapetX, z, h: 1.1 })
        }
      }
      for (let z = Math.max(midZ, rampartZEnd + 3); z <= d - bastionSize - 2; z++) {
        if (z % 2 === 0 && ctx.cells[z * w + eastParapetX] === 0) {
          occupy(ctx, { type: 'wall', x: eastParapetX, z, h: 1.1 })
        }
      }
      const cloisterDecoX =
        theme === 'city'
          ? (getCitySidewalkColumns(w, bastionSize + 1, w - bastionSize - 2).find((sx) => Math.abs(sx - (midX + 3)) <= 2) ?? eastParapetX)
          : midX + 3
      if (inBounds(ctx, cloisterDecoX, midZ - 2) && ctx.cells[(midZ - 2) * w + cloisterDecoX] === 0) {
        const decoType = theme === 'city' && !isCitySidewalkX(cloisterDecoX, w) ? 'concrete_barrier' : rubbleObs
        occupy(ctx, { type: decoType, x: cloisterDecoX, z: midZ - 2, h: 0.55 })
      }
    } else {
      // Sub-archetype C: Paved Stone Plaza with asymmetric East colonnade line
      for (let z = midZ - 2; z <= midZ + 2; z++) {
        for (let x = midX - 2; x <= midX + 2; x++) {
          if (inBounds(ctx, x, z) && heights[z * w + x] === 0) {
            floorOverrides.push({ x, z, kind: 'stone' })
          }
        }
      }
      const rawEastColX = Math.min(w - bastionSize - 2, Math.ceil(w * 0.72))
      const eastColX =
        theme === 'city'
          ? (getCitySidewalkColumns(w, bastionSize + 1, w - bastionSize - 2)
            .slice()
            .sort((a, b) => Math.abs(a - rawEastColX) - Math.abs(b - rawEastColX))[0] ?? rawEastColX)
          : rawEastColX
      const eastColType = theme === 'city' ? 'street_light' : pillarObs
      const eastColRot = theme === 'city' ? citySidewalkFacingRot('street_light', eastColX, w) : 0
      for (let z = rampartZEnd + 2; z <= d - bastionSize - 2; z += 3) {
        if (ctx.cells[z * w + eastColX] === 0 && heights[z * w + eastColX] === 0) {
          occupy(ctx, { type: eastColType, x: eastColX, z, rot: eastColRot })
        }
      }
      const plazaDecoX =
        theme === 'city'
          ? (getCitySidewalkColumns(w, bastionSize + 1, w - bastionSize - 2).find((sx) => Math.abs(sx - (midX - 3)) <= 2) ?? midX - 2)
          : midX - 3
      if (inBounds(ctx, plazaDecoX, midZ + 2) && ctx.cells[(midZ + 2) * w + plazaDecoX] === 0) {
        occupy(ctx, { type: rubbleObs, x: plazaDecoX, z: midZ + 2, h: 0.55 })
      }
    }
  } else if (spec.layout === 'room' || spec.layout === 'hall') {
    addWallRuns(ctx, perimeterNoExits, 'wall')
    // Lay architectural interior flooring when room/hall is built in an outdoor theme
    if (!INTERIOR_THEMES.includes(theme)) {
      const innerFloor: FloorMaterialKind =
        theme === 'desert' ? 'sandstone' : theme === 'island' ? 'marble' : theme === 'village' || theme === 'forest' ? 'wood' : 'stone'
      const rugMinX = Math.max(3, Math.floor(w * 0.32))
      const rugMaxX = Math.min(w - 4, Math.floor(w * 0.68))
      const rugMinZ = Math.max(3, Math.floor(d * 0.25))
      const rugMaxZ = Math.min(d - 4, Math.floor(d * 0.75))
      for (let z = 1; z < d - 1; z++) {
        for (let x = 1; x < w - 1; x++) {
          if (heights[z * w + x] < 0) continue
          const isRug = x >= rugMinX && x <= rugMaxX && z >= rugMinZ && z <= rugMaxZ
          floorOverrides.push({ x, z, kind: isRug ? 'carpet' : innerFloor })
        }
      }
    }
    if (spec.layout === 'hall') {
      // Raised High Lord's Dais at north end of the hall
      const daisZEnd = Math.min(d - 6, 4)
      for (let z = 1; z <= daisZEnd; z++) {
        for (let x = 3; x <= w - 4; x++) {
          heights[z * w + x] = 1
        }
      }
      // Walkable dais access stairs
      const midX = Math.floor(w / 2)
      occupy(ctx, { type: 'stairs', x: midX - 1, z: daisZEnd + 1, w: 2, d: 1, rot: 0 })
      heights[(daisZEnd + 1) * w + (midX - 1)] = 0
      heights[(daisZEnd + 1) * w + midX] = 0

      // Side dining nooks & pilaster buttresses along the long hall
      for (let z = daisZEnd + 3; z < d - 4; z += 3) {
        if (ctx.cells[z * w + 1] === 0) occupy(ctx, { type: 'wall', x: 1, z, h: 2.2 })
        if (ctx.cells[z * w + (w - 2)] === 0) occupy(ctx, { type: 'wall', x: w - 2, z, h: 2.2 })
      }

      if (theme === 'tavern') {
        // Tavern dining hall: Flanking wooden banquet tables and ale barrels inside dining nooks
        for (let z = daisZEnd + 3; z < d - 4; z += 3) {
          occupy(ctx, { type: 'table', x: 2, z, w: 2, d: 1 })
          occupy(ctx, { type: 'barrel', x: w - 3, z })
        }
      } else {
        for (let z = daisZEnd + 3; z < d - 4; z += 3) {
          occupy(ctx, { type: 'pillar', x: 2, z })
          occupy(ctx, { type: 'pillar', x: w - 3, z })
        }
      }
    } else {
      // ── Room Layout: Non-Rectangular L-Shapes, Nooks & Elevated Terraces ──
      // 1. Non-rectangular L-shape / T-shape variation
      const tryLShape = w >= 14 && d >= 14 && rng() < 0.45
      if (tryLShape) {
        const cutW = Math.floor(w * 0.35)
        const cutD = Math.floor(d * 0.38)
        const cutX = w - cutW
        const cutZ = cutD
        const exitHit = exits.some((e) => e.x >= cutX && e.z <= cutZ)
        const spawnHit = partySpawns.some((p) => p.x >= cutX && p.z <= cutZ)
        if (!exitHit && !spawnHit) {
          for (let cz = 0; cz <= cutZ; cz++) {
            for (let cx = cutX; cx < w; cx++) {
              carveExteriorVoid(cx, cz)
            }
          }
          const innerWalls: GridPoint[] = []
          for (let cz = 0; cz <= cutZ; cz++) innerWalls.push({ x: cutX - 1, z: cz })
          for (let cx = cutX - 1; cx < w; cx++) innerWalls.push({ x: cx, z: cutZ + 1 })
          addWallRuns(ctx, innerWalls, 'wall')
        }
      }

      // 2. Elevated Overlook Terrace with Walkable Stairs (Northwest Corner)
      const terraceW = Math.min(w - 4, 5)
      const terraceD = Math.min(d - 6, 4)
      const exitInTerrace = exits.some((e) => e.x <= terraceW + 1 && e.z <= terraceD + 1)
      let canPlaceTerrace = !exitInTerrace
      if (canPlaceTerrace) {
        for (let tz = 1; tz <= terraceD; tz++) {
          for (let tx = 1; tx <= terraceW; tx++) {
            if (ctx.cells[tz * w + tx] === 1) canPlaceTerrace = false
          }
        }
      }
      if (canPlaceTerrace) {
        for (let tz = 1; tz <= terraceD; tz++) {
          for (let tx = 1; tx <= terraceW; tx++) {
            heights[tz * w + tx] = 1
          }
        }
        const stairX = Math.min(w - 3, 3)
        const stairZ = terraceD + 1
        if (inBounds(ctx, stairX, stairZ) && ctx.cells[stairZ * w + stairX] === 0) {
          occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, w: 2, d: 1, rot: 0 })
          heights[stairZ * w + stairX] = 0
          if (inBounds(ctx, stairX + 1, stairZ)) heights[stairZ * w + stairX + 1] = 0
        }
      }

      // 3. Tactical Wall Pilasters & Crannies along perimeter (placed outside terrace)
      for (let pz = 4; pz < d - 4; pz += 4) {
        if (pz > terraceD && ctx.cells[pz * w + 1] === 0) occupy(ctx, { type: 'wall', x: 1, z: pz, h: 2.0 })
        if (ctx.cells[pz * w + (w - 2)] === 0) occupy(ctx, { type: 'wall', x: w - 2, z: pz, h: 2.0 })
      }

      if (w >= 14) {
        if (theme === 'crypt' || theme === 'temple' || theme === 'ruins' || theme === 'castle' || theme === 'sanguine' || theme === 'cavern' || theme === 'abyssal') {
          const roomStyle = Math.floor(rng() * 2)
          if (roomStyle === 0) {
            // Single-side colonnade aisle + asymmetric east spur wall (avoids 4-pillar center grid)
            const aisleX = Math.floor(w * 0.68)
            const pObs = toThematicObstacle(theme, 'pillar', rng)
            for (let pzCol = Math.max(terraceD + 2, 4); pzCol <= d - 4; pzCol += 3) {
              if (ctx.cells[pzCol * w + aisleX] === 0 && !partySpawns.some((s) => Math.abs(s.x - aisleX) <= 1 && Math.abs(s.z - pzCol) <= 1)) {
                occupy(ctx, { type: pObs, x: aisleX, z: pzCol })
              }
            }
            const spurZ = Math.floor(d * 0.55)
            for (let sx = w - 4; sx < w - 1; sx++) {
              if (ctx.cells[spurZ * w + sx] === 0) occupy(ctx, { type: 'wall', x: sx, z: spurZ, h: 1.9 })
            }
          } else if (d >= 14 && !tryLShape) {
            // Asymmetric side partition projecting from East wall (open West passage, no central archway)
            const wz = Math.floor(d * 0.5)
            const hasSpawnNearWz = partySpawns.some((p) => Math.abs(p.z - wz) <= 1)
            const hasExitNearWz = exits.some((e) => Math.abs(e.z - wz) <= 1)
            if (!hasSpawnNearWz && !hasExitNearWz) {
              const partWalls: GridPoint[] = []
              for (let x = Math.floor(w * 0.45); x < w - 2; x++) {
                if (x !== w - 4 && ctx.cells[wz * w + x] === 0) {
                  partWalls.push({ x, z: wz })
                }
              }
              addWallRuns(ctx, partWalls, 'wall', 2.0)
            }
          }
        } else if (theme === 'tavern') {
          // Tavern Room: Sturdy wooden bar counter separating barkeep service station!
          const barZ = Math.max(2, Math.floor(d * 0.3))
          const barEnd = Math.min(w - 3, 5)
          for (let bx = 2; bx <= barEnd; bx++) {
            if (ctx.cells[barZ * w + bx] === 0) occupy(ctx, { type: 'table', x: bx, z: barZ })
          }
          if (ctx.cells[barZ * w + barEnd + 1] === 0) occupy(ctx, { type: 'barrel', x: barEnd + 1, z: barZ })
          if (ctx.cells[(barZ - 1) * w + barEnd + 1] === 0) occupy(ctx, { type: 'barrel', x: barEnd + 1, z: barZ - 1 })
          // Front patron tables in cozy nooks
          if (ctx.cells[Math.floor(d * 0.45) * w + Math.floor(w * 0.65)] === 0) {
            occupy(ctx, { type: 'table', x: Math.floor(w * 0.65), z: Math.floor(d * 0.45), w: 2, d: 1 })
          }
          if (ctx.cells[Math.floor(d * 0.65) * w + Math.floor(w * 0.45)] === 0) {
            occupy(ctx, { type: 'table', x: Math.floor(w * 0.45), z: Math.floor(d * 0.65), w: 2, d: 1 })
          }
        } else if (theme === 'village') {
          // Village Hall or Cottage: Central table and storage
          if (ctx.cells[Math.floor(d * 0.45) * w + Math.floor(w * 0.5) - 1] === 0) {
            occupy(ctx, { type: 'table', x: Math.floor(w * 0.5) - 1, z: Math.floor(d * 0.45), w: 2, d: 1 })
          }
          if (ctx.cells[2 * w + 2] === 0) occupy(ctx, { type: 'crate', x: 2, z: 2 })
          if (ctx.cells[2 * w + (w - 3)] === 0) occupy(ctx, { type: 'barrel', x: w - 3, z: 2 })
        }
      }
    }
  } else if (spec.layout === 'cave') {
    // Cellular automata
    let grid = new Uint8Array(w * d)
    for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) grid[z * w + x] = x === 0 || z === 0 || x === w - 1 || z === d - 1 || rng() < 0.4 ? 1 : 0
    for (let it = 0; it < 4; it++) {
      const next = new Uint8Array(w * d)
      for (let z = 0; z < d; z++)
        for (let x = 0; x < w; x++) {
          let n = 0
          for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) n += !inBounds(ctx, x + dx, z + dz) ? 1 : grid[(z + dz) * w + x + dx]
          next[z * w + x] = x === 0 || z === 0 || x === w - 1 || z === d - 1 ? 1 : n >= 5 ? 1 : 0
        }
      grid = next
    }
    for (let z = 0; z < d; z++)
      for (let x = 0; x < w; x++) if (grid[z * w + x] && ctx.cells[z * w + x] === 0) occupy(ctx, { type: 'rock', x, z, h: 0.9 + rng() * 1.6 })

    // Elevated cavern shelf overlook with rock stairs
    const caveShelfW = Math.min(w - 4, 5)
    const caveShelfD = Math.min(d - 5, 4)
    for (let z = 2; z <= caveShelfD; z++) {
      for (let x = 2; x <= caveShelfW; x++) {
        if (grid[z * w + x] === 0) heights[z * w + x] = 1
      }
    }
    const caveStairZ = caveShelfD + 1
    if (inBounds(ctx, 3, caveStairZ) && ctx.cells[caveStairZ * w + 3] === 0) {
      occupy(ctx, { type: 'stairs', x: 3, z: caveStairZ, rot: 0 })
      heights[caveStairZ * w + 3] = 0
    }
  } else if (spec.layout === 'boulevard') {
    // ── Wide Thoroughfare Boulevard / Ceremonial Avenue ──
    const isUrban = theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk'
    const isCyber = theme === 'cyberpunk'
    const isSteam = theme === 'steampunk'
    const roadMat: FloorMaterialKind = isCyber ? 'metal' : theme === 'desert' ? 'sandstone' : 'stone'
    const curbMat: FloorMaterialKind = isCyber ? 'checker' : theme === 'tavern' ? 'wood' : 'cobble'
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const isEW = w >= d + 5

    // Do NOT reserve() road tiles so DM convoy/car/barricade formations can occupy roadway lanes cleanly
    if (isEW) {
      for (let x = 1; x < w - 1; x++) {
        for (let z = Math.max(1, midZ - 2); z <= Math.min(d - 2, midZ + 2); z++) {
          floorOverrides.push({ x, z, kind: roadMat })
        }
        if (midZ - 3 >= 1) floorOverrides.push({ x, z: midZ - 3, kind: curbMat })
        if (midZ + 3 <= d - 2) floorOverrides.push({ x, z: midZ + 3, kind: curbMat })
      }
    } else {
      for (let z = 1; z < d - 1; z++) {
        for (let x = Math.max(1, midX - 2); x <= Math.min(w - 2, midX + 2); x++) {
          floorOverrides.push({ x, z, kind: roadMat })
        }
        if (midX - 3 >= 1) floorOverrides.push({ x: midX - 3, z, kind: curbMat })
        if (midX + 3 <= w - 2) floorOverrides.push({ x: midX + 3, z, kind: curbMat })
      }
    }

    if (!spec.intentionalProps) {
      if (isUrban) {
        const towerType: ObstacleType = isSteam ? 'steam_boiler' : isCyber ? 'arcology_spire' : 'skyscraper'
        const lampType: ObstacleType = isSteam ? 'gas_lamp' : isCyber ? 'cyber_street_light' : 'street_light'
        const vehicleType: ObstacleType = isSteam ? 'coal_cart' : isCyber ? 'hover_car' : 'city_car'
        const towerSize = isSteam ? 1 : 2
        if (isEW) {
          for (let tx = 2; tx <= w - 4; tx += 4) {
            if (midZ - 6 >= 1) occupy(ctx, { type: towerType, x: tx, z: 1, w: towerSize, d: towerSize, h: isCyber ? 4.5 : 4.1 })
            if (midZ + 5 <= d - 3) occupy(ctx, { type: towerType, x: tx, z: d - 3, w: towerSize, d: towerSize, h: isCyber ? 4.4 : 4.0 })
            if (((tx - 2) / 4) % 2 === 0) {
              if (ctx.cells[(midZ - 3) * w + tx] === 0) occupy(ctx, { type: lampType, x: tx, z: midZ - 3, rot: 180 })
              if (ctx.cells[(midZ + 3) * w + tx] === 0) occupy(ctx, { type: lampType, x: tx, z: midZ + 3, rot: 0 })
            }
          }
          for (let vx = 4; vx <= w - 5; vx += 5) {
            if (ctx.cells[(midZ - 1) * w + vx] === 0) occupy(ctx, { type: vehicleType, x: vx, z: midZ - 1, rot: 90 })
          }
        } else {
          const nsSidewalks = theme === 'city' ? getCitySidewalkColumns(w, 2, w - 3) : []
          const lampXLeft = theme === 'city' && nsSidewalks.length >= 1 ? nsSidewalks[0] : Math.max(2, midX - 3)
          const lampXRight = theme === 'city' && nsSidewalks.length >= 2 ? nsSidewalks[1] : Math.min(w - 3, midX + 3)
          const lampRotLeft = theme === 'city' ? citySidewalkFacingRot(lampType, lampXLeft, w, 0) : 90
          const lampRotRight = theme === 'city' ? citySidewalkFacingRot(lampType, lampXRight, w, 180) : 270
          const nsLanes = theme === 'city' ? getCityDrivingLaneColumns(w, 2, w - 3) : []
          const carX = theme === 'city' && nsLanes.length >= 1 ? nsLanes[0] : Math.max(2, midX - 1)
          for (let tz = 2; tz <= d - 5; tz += 4) {
            if (midX - 6 >= 1) occupy(ctx, { type: towerType, x: 1, z: tz, w: towerSize, d: towerSize, h: isCyber ? 4.5 : 4.1 })
            if (midX + 5 <= w - 3) occupy(ctx, { type: towerType, x: w - 3, z: tz, w: towerSize, d: towerSize, h: isCyber ? 4.4 : 4.0 })
            if (((tz - 2) / 4) % 2 === 0) {
              if (ctx.cells[tz * w + lampXLeft] === 0) occupy(ctx, { type: lampType, x: lampXLeft, z: tz, rot: lampRotLeft })
              if (ctx.cells[tz * w + lampXRight] === 0) occupy(ctx, { type: lampType, x: lampXRight, z: tz, rot: lampRotRight })
            }
          }
          for (let vz = 4; vz <= d - 5; vz += 5) {
            const adjVz = theme === 'city' && isCityCrosswalkZ(vz, d) && vz + 1 <= d - 4 ? vz + 1 : vz
            if (ctx.cells[adjVz * w + carX] === 0) occupy(ctx, { type: vehicleType, x: carX, z: adjVz, rot: 0 })
          }
        }
      } else {
        const curbObs = toThematicObstacle(theme, 'pillar', rng)
        const flankX1 = Math.max(2, midX - 3)
        const flankX2 = Math.min(w - 3, midX + 3)
        for (let z = 3; z < d - 3; z += 4) {
          if (ctx.cells[z * w + flankX1] === 0) occupy(ctx, { type: curbObs, x: flankX1, z })
          if (ctx.cells[z * w + flankX2] === 0) occupy(ctx, { type: curbObs, x: flankX2, z })
        }
      }
    }
  } else if (spec.layout === 'alleyway') {
    // ── Dogleg Backstreet / Canyon Corridor with Recessed Alcoves & Elevated Balcony ──
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const alleyFloor: FloorMaterialKind = theme === 'cyberpunk' ? 'metal' : theme === 'desert' ? 'sandstone' : 'cobble'
    const flankObs: ObstacleType =
      theme === 'forest' || theme === 'cavern' || theme === 'mountain' || theme === 'glacier' || theme === 'volcano'
        ? toThematicObstacle(theme, 'rock', rng)
        : 'wall'

    const spineForZ = (z: number): number => {
      if (z < midZ - 2) return Math.max(4, midX - 2)
      if (z > midZ + 2) return Math.min(w - 5, midX + 2)
      const t = (z - (midZ - 2)) / 4
      return Math.round((midX - 2) * (1 - t) + (midX + 2) * t)
    }

    const alcoveBoxes = [
      { x1: Math.max(2, midX - 5), x2: Math.max(3, midX - 3), z1: Math.max(3, Math.floor(d * 0.25)), z2: Math.max(5, Math.floor(d * 0.25) + 2) },
      { x1: Math.min(w - 4, midX + 3), x2: Math.min(w - 3, midX + 5), z1: Math.min(d - 6, Math.floor(d * 0.68)), z2: Math.min(d - 4, Math.floor(d * 0.68) + 2) },
    ]
    const inAlcove = (x: number, z: number) => alcoveBoxes.some((a) => x >= a.x1 && x <= a.x2 && z >= a.z1 && z <= a.z2)

    for (let z = 1; z < d - 1; z++) {
      const spineX = spineForZ(z)
      for (let x = 1; x < w - 1; x++) {
        const dist = Math.abs(x - spineX)
        if (dist <= 2 || inAlcove(x, z)) {
          floorOverrides.push({ x, z, kind: alleyFloor })
        } else if (
          !partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1) &&
          !exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1) &&
          ctx.cells[z * w + x] === 0
        ) {
          occupy(ctx, { type: flankObs, x, z, h: flankObs === 'wall' ? 2.8 : 1.8 })
        }
      }
    }

    const bal = alcoveBoxes[0]
    if (bal.z2 - bal.z1 >= 2 && bal.x2 - bal.x1 >= 1) {
      for (let bz = bal.z1; bz <= bal.z2; bz++) {
        for (let bx = bal.x1; bx <= bal.x2; bx++) {
          clearCell(ctx, bx, bz)
          heights[bz * w + bx] = 1
          floorOverrides.push({ x: bx, z: bz, kind: 'wood' })
        }
      }
      const stairX = bal.x2 + 1
      const stairZ = bal.z1 + 1
      if (inBounds(ctx, stairX, stairZ) && heights[stairZ * w + stairX] === 0) {
        clearCell(ctx, stairX, stairZ)
        occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, rot: 270 })
        heights[stairZ * w + stairX] = 0
      }
    }

    if (!spec.intentionalProps) {
      const coverObs = toThematicObstacle(theme, 'crate', rng)
      const secondAlc = alcoveBoxes[1]
      if (inBounds(ctx, secondAlc.x2, secondAlc.z1) && ctx.cells[secondAlc.z1 * w + secondAlc.x2] === 0) {
        occupy(ctx, { type: coverObs, x: secondAlc.x2, z: secondAlc.z1 })
      }
    }
  } else if (spec.layout === 'crescent') {
    // ── Curved Crescent Amphitheater / Harbor Rim ──
    applyMapShapeCutout('crescent', partySpawns)
    relocateExitsToPlayableBoundary(exits)
    const cx = w / 2
    const cz = d * 0.62
    const tierR = Math.min(w, d) * 0.36
    const rimMat: FloorMaterialKind = theme === 'temple' ? 'marble' : theme === 'desert' ? 'sandstone' : 'cobble'

    for (let z = 1; z < d - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        if (heights[z * w + x] === -2) continue
        const dist = Math.hypot(x - cx, z - cz)
        if (dist > tierR && z < Math.floor(d * 0.72) && !exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1) && !partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)) {
          heights[z * w + x] = 1
          floorOverrides.push({ x, z, kind: 'stone' })
        } else {
          floorOverrides.push({ x, z, kind: rimMat })
        }
      }
    }

    let stairsPlaced = 0
    for (let x = 3; x < w - 3 && stairsPlaced < 2; x += Math.max(3, Math.floor(w * 0.28))) {
      for (let z = 3; z < d - 4; z++) {
        if (
          heights[z * w + x] === 0 &&
          heights[(z - 1) * w + x] === 1 &&
          heights[(z - 2) * w + x] === 1 &&
          heights[(z + 1) * w + x] === 0 &&
          ctx.cells[z * w + x] === 0
        ) {
          clearCell(ctx, x, z)
          occupy(ctx, { type: 'stairs', x, z, rot: 0 })
          heights[z * w + x] = 0
          stairsPlaced++
          break
        }
      }
    }

    if (interior) {
      const cresWalls: GridPoint[] = []
      const exitKeys = new Set(exits.map((e) => `${e.x},${e.z}`))
      for (let z = 0; z < d; z++) {
        for (let x = 0; x < w; x++) {
          if (heights[z * w + x] < 0) continue
          const edge =
            x === 0 || x === w - 1 || z === 0 || z === d - 1 ||
            heights[z * w + (x - 1)] === -2 || heights[z * w + (x + 1)] === -2 ||
            heights[(z - 1) * w + x] === -2 || heights[(z + 1) * w + x] === -2
          if (edge && !exitKeys.has(`${x},${z}`) && !partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)) {
            cresWalls.push({ x, z })
          }
        }
      }
      addWallRuns(ctx, cresWalls, 'wall')
    }
  } else if (spec.layout === 'bridge_crossing') {
    // ── Dual-Crossing Span over Bisecting River / Lava Gorge / Chasm ──
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const mainBridgeMinX = Math.max(3, midX - 2)
    const mainBridgeMaxX = Math.min(w - 4, midX + 1)
    const sideBridgeMinX = Math.max(2, Math.floor(w * 0.18))
    const sideBridgeMaxX = Math.min(mainBridgeMinX - 2, sideBridgeMinX + 1)
    const hasSideBridge = sideBridgeMaxX >= sideBridgeMinX
    const deckMat: FloorMaterialKind = theme === 'forest' || theme === 'plains' || theme === 'village' ? 'wood' : 'cobble'
    const useLava = theme === 'volcano' || theme === 'abyssal'
    const useVoidChasm = interior || theme === 'ruins' || theme === 'crypt' || (!useLava && !THEME_ALLOWED_OBSTACLES[theme]?.includes('water'))

    for (let z = midZ - 1; z <= midZ + 1; z++) {
      for (let x = 0; x < w; x++) {
        const onMain = x >= mainBridgeMinX && x <= mainBridgeMaxX
        const onSide = hasSideBridge && x >= sideBridgeMinX && x <= sideBridgeMaxX
        if (onMain || onSide) {
          heights[z * w + x] = 0
          clearCell(ctx, x, z)
          floorOverrides.push({ x, z, kind: deckMat })
        } else if (useVoidChasm) {
          carveExteriorVoid(x, z)
        } else if (x > 0 && x < w - 1) {
          surfaces.push({ x, z, type: useLava ? 'fire' : 'water' })
          occupy(ctx, { type: useLava ? 'lava' : 'water', x, z, preserveType: true })
        }
      }
    }

    for (let z = Math.max(1, midZ - 4); z <= Math.min(d - 2, midZ + 4); z++) {
      for (let x = mainBridgeMinX; x <= mainBridgeMaxX; x++) {
        if (heights[z * w + x] >= 0) floorOverrides.push({ x, z, kind: deckMat })
      }
    }
    if (!spec.intentionalProps) {
      const postObs = toThematicObstacle(theme, 'pillar', rng)
      for (const px of [mainBridgeMinX - 1, mainBridgeMaxX + 1]) {
        for (const pz of [midZ - 2, midZ + 2]) {
          if (inBounds(ctx, px, pz) && heights[pz * w + px] >= 0 && ctx.cells[pz * w + px] === 0) {
            occupy(ctx, { type: postObs, x: px, z: pz })
          }
        }
      }
    }
  } else if (spec.layout === 'compound') {
    // ── Multi-Zone Gated Compound / Fortress Apron & Security Platform ──
    const isNaturalOutdoor = NATURAL_OUTDOOR_BIOMES.includes(theme)
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    if (isNaturalOutdoor) {
      // Natural outdoor biomes keep open beaches/meadows at the outer perimeter while enclosing only
      // a northern bastion compound footprint with walls and architectural stone/cobble flooring.
      const bastionMinX = Math.max(3, Math.floor(w * 0.22))
      const bastionMaxX = Math.min(w - 4, Math.floor(w * 0.78))
      const bastionMinZ = 2
      const bastionMaxZ = Math.max(7, Math.floor(d * 0.56))
      const doorX1 = midX - 1
      const doorX2 = midX
      const bastionWallCells: GridPoint[] = []
      for (let x = bastionMinX; x <= bastionMaxX; x++) {
        bastionWallCells.push({ x, z: bastionMinZ })
        if (x !== doorX1 && x !== doorX2) bastionWallCells.push({ x, z: bastionMaxZ })
      }
      for (let z = bastionMinZ + 1; z < bastionMaxZ; z++) {
        bastionWallCells.push({ x: bastionMinX, z }, { x: bastionMaxX, z })
      }
      addWallRuns(ctx, bastionWallCells, 'wall')
      occupy(ctx, { type: 'archway', x: doorX1, z: bastionMaxZ, w: 2, d: 1, preserveType: true })
      reserve(ctx, doorX1, bastionMaxZ, 1)
      reserve(ctx, doorX2, bastionMaxZ, 1)
      const innerMat: FloorMaterialKind = theme === 'desert' ? 'sandstone' : theme === 'island' ? 'marble' : 'wood'
      for (let z = bastionMinZ + 1; z < bastionMaxZ; z++) {
        for (let x = bastionMinX + 1; x < bastionMaxX; x++) {
          floorOverrides.push({ x, z, kind: innerMat })
        }
      }
      // Natural biome framing along outer corners instead of full perimeter stone walls
      const edgeProp: ObstacleType = theme === 'island' ? 'palm_tree' : theme === 'desert' ? 'palm_tree' : theme === 'mountain' ? 'rock' : 'tree'
      for (const pt of [
        { x: 1, z: 1 }, { x: w - 2, z: 1 }, { x: 1, z: d - 2 }, { x: w - 2, z: d - 2 },
        { x: 1, z: Math.floor(d * 0.65) }, { x: w - 2, z: Math.floor(d * 0.65) },
      ]) {
        occupy(ctx, { type: edgeProp, x: pt.x, z: pt.z })
      }
    } else {
      addWallRuns(ctx, perimeterNoExits, 'wall')
    }
    const yardMat: FloorMaterialKind = theme === 'cyberpunk' ? 'metal' : isNaturalOutdoor && theme === 'island' ? 'stone' : 'cobble'

    for (let z = Math.max(3, midZ - 3); z <= Math.min(d - 4, midZ + 3); z++) {
      for (let x = Math.max(3, midX - 4); x <= Math.min(w - 4, midX + 4); x++) {
        floorOverrides.push({ x, z, kind: yardMat })
      }
    }

    const terrX1 = Math.max(Math.floor(w * 0.58), w - 6)
    const terrX2 = w - 2
    const terrZ1 = 1
    const terrZ2 = Math.min(4, Math.floor(d * 0.32))
    const neConflict = exits.some((e) => e.x >= terrX1 - 1 && e.z <= terrZ2 + 1) || partySpawns.some((sp) => sp.x >= terrX1 - 1 && sp.z <= terrZ2 + 1)
    if (!neConflict) {
      for (let z = terrZ1; z <= terrZ2; z++) {
        for (let x = terrX1; x <= terrX2; x++) {
          heights[z * w + x] = 1
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
      const stairX = terrX1 + 1
      const stairZ = terrZ2 + 1
      if (inBounds(ctx, stairX, stairZ) && ctx.cells[stairZ * w + stairX] === 0) {
        clearCell(ctx, stairX, stairZ)
        occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, rot: 0 })
        heights[stairZ * w + stairX] = 0
      }
    }

    const partZ = Math.min(d - 5, midZ + 2)
    const partWalls: GridPoint[] = []
    for (let x = 2; x <= Math.floor(w * 0.48); x++) {
      if (x !== 4 && ctx.cells[partZ * w + x] === 0) partWalls.push({ x, z: partZ })
    }
    addWallRuns(ctx, partWalls, 'wall', 1.8)

    if (!spec.intentionalProps) {
      const supplyObs = toThematicObstacle(theme, 'crate', rng)
      for (let sz = 3; sz <= Math.min(d - 6, midZ); sz += 2) {
        if (ctx.cells[sz * w + 2] === 0) occupy(ctx, { type: supplyObs, x: 2, z: sz })
      }
    }
  } else if (spec.layout === 'sewer_canal') {
    // ── Multi-Variant Subterranean Canal, Winding Culvert & Forked Sluice Layout ──
    addWallRuns(ctx, perimeterNoExits, 'wall')
    const canalVariant = Math.floor(rng() * 3) // 0: serpentine culvert, 1: Y-forked twin confluence, 2: main EW canal + side aqueduct spur
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const isProtectedCanal = (x: number, z: number) =>
      x <= 1 ||
      x >= w - 2 ||
      z <= 1 ||
      z >= d - 2 ||
      exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1) ||
      partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)

    const canalTiles = new Set<string>()
    if (canalVariant === 0) {
      // Serpentine N-S canal winding through vault with twin raised inspection catwalks on outer flanks
      for (let z = 2; z < d - 2; z++) {
        const wave = Math.round(Math.sin((z / Math.max(1, d - 3)) * Math.PI * 2) * Math.min(3, Math.floor(w * 0.14)))
        const cx = Math.max(4, Math.min(w - 5, midX + wave))
        canalTiles.add(`${cx - 1},${z}`)
        canalTiles.add(`${cx},${z}`)
      }
    } else if (canalVariant === 1) {
      // Y-confluence: NW & NE feeder channels converging into a wide central trunk flowing south
      for (let z = 2; z < d - 2; z++) {
        if (z < midZ) {
          const t = z / Math.max(1, midZ)
          const westX = Math.round(3 + t * Math.max(2, midX - 4))
          const eastX = Math.round(w - 4 - t * Math.max(2, w - 5 - midX))
          canalTiles.add(`${westX},${z}`)
          canalTiles.add(`${westX + 1},${z}`)
          canalTiles.add(`${eastX - 1},${z}`)
          canalTiles.add(`${eastX},${z}`)
        } else {
          canalTiles.add(`${midX - 1},${z}`)
          canalTiles.add(`${midX},${z}`)
          canalTiles.add(`${midX + 1},${z}`)
        }
      }
    } else {
      // Main E-W canal + northern feeder sump + raised stone inspection catwalk along north & south walls
      for (let x = 2; x < w - 2; x++) {
        const wave = Math.round(Math.sin((x / Math.max(1, w - 3)) * Math.PI) * 1.4)
        const cz = Math.max(4, Math.min(d - 5, midZ + wave))
        canalTiles.add(`${x},${cz}`)
        canalTiles.add(`${x},${cz + 1}`)
      }
      for (let z = 2; z <= midZ; z++) {
        canalTiles.add(`${midX - 1},${z}`)
        canalTiles.add(`${midX},${z}`)
      }
    }

    // Raised inspection catwalks along opposite flanks (not just 2 giant rectangular boxes!)
    const walkZ1 = 2
    const walkZ2 = d - 3
    for (let x = 2; x < w - 2; x++) {
      if (!canalTiles.has(`${x},${walkZ1}`) && !isProtectedCanal(x, walkZ1)) {
        floorOverrides.push({ x, z: walkZ1, kind: 'cobble' })
      }
      if (!canalTiles.has(`${x},${walkZ2}`) && !isProtectedCanal(x, walkZ2)) {
        floorOverrides.push({ x, z: walkZ2, kind: 'cobble' })
      }
    }
    // Single modest raised maintenance balcony in NW or NE corner with stair
    const platOnEast = rng() < 0.5
    const px1 = platOnEast ? Math.max(w - 6, midX + 3) : 2
    const px2 = platOnEast ? w - 3 : Math.min(5, midX - 3)
    const pz1 = 2
    const pz2 = 5
    const platConflict =
      exits.some((e) => e.x >= px1 - 1 && e.x <= px2 + 1 && e.z >= pz1 - 1 && e.z <= pz2 + 1) ||
      partySpawns.some((sp) => sp.x >= px1 - 1 && sp.x <= px2 + 1 && sp.z >= pz1 - 1 && sp.z <= pz2 + 1)
    if (!platConflict && px2 > px1 + 1) {
      for (let z = pz1; z <= pz2; z++) {
        for (let x = px1; x <= px2; x++) {
          canalTiles.delete(`${x},${z}`)
          heights[z * w + x] = 1
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
      const stX = platOnEast ? px1 - 1 : px2 + 1
      const stZ = 4
      if (inBounds(ctx, stX, stZ)) {
        canalTiles.delete(`${stX},${stZ}`)
        clearCell(ctx, stX, stZ)
        occupy(ctx, { type: 'stairs', x: stX, z: stZ, rot: platOnEast ? 90 : 270 })
      }
    }

    // Place recessed canal water (-1 height) with deliberate bridges & grates across crossings
    const bridgeRows = canalVariant === 2 ? [] : [Math.max(4, Math.floor(d * 0.32)), Math.min(d - 5, Math.floor(d * 0.68))]
    const bridgeCols = canalVariant === 2 ? [Math.max(4, Math.floor(w * 0.28)), Math.min(w - 5, Math.floor(w * 0.72))] : []
    for (const key of canalTiles) {
      const [sxStr, szStr] = key.split(',')
      const cx = Number(sxStr)
      const cz = Number(szStr)
      if (isProtectedCanal(cx, cz)) continue
      const isBridge = bridgeRows.includes(cz) || bridgeCols.includes(cx)
      if (isBridge) {
        heights[cz * w + cx] = 0
        floorOverrides.push({ x: cx, z: cz, kind: 'wood' })
        continue
      }
      heights[cz * w + cx] = -1
      surfaces.push({ x: cx, z: cz, type: rng() < 0.16 && theme === 'sewer' ? 'poison' : 'water' })
      // Make outer canal margins deep/blocked slightly more sparsely so waders & flank routes work
      if (rng() < 0.42) {
        occupy(ctx, { type: 'water', x: cx, z: cz, preserveType: true })
      }
    }

    // Architectural masonry piers, sewer pipe junctions & alcoves along the banks
    if (!spec.intentionalProps) {
      const pipeType = toThematicObstacle(theme, 'pillar', rng)
      const grateType = THEME_ALLOWED_OBSTACLES[theme]?.includes('sewer_grate') ? 'sewer_grate' : toThematicObstacle(theme, 'rubble', rng)
      for (const spot of [
        { x: 2, z: midZ - 1 },
        { x: w - 3, z: midZ + 1 },
        { x: midX - 3, z: 3 },
        { x: midX + 3, z: d - 4 },
      ]) {
        if (inBounds(ctx, spot.x, spot.z) && heights[spot.z * w + spot.x] >= 0 && ctx.cells[spot.z * w + spot.x] === 0 && !isProtectedCanal(spot.x, spot.z)) {
          occupy(ctx, { type: rng() < 0.55 ? pipeType : grateType, x: spot.x, z: spot.z, preserveType: true })
        }
      }
    }
  } else if (spec.layout === 'cistern_hub') {
    // ── Chamfered Cistern Rotunda with Flooded Basin Ring & Radial Stone Causeways ──
    const cx = (w - 1) / 2
    const cz = (d - 1) / 2
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const maxR = Math.min(w, d) * 0.48
    const isInsideCistern = (x: number, z: number) => {
      const dx = Math.abs(x - cx)
      const dz = Math.abs(z - cz)
      return dx <= maxR && dz <= maxR && dx + dz <= maxR * 1.44
    }
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (!isInsideCistern(x, z)) carveExteriorVoid(x, z)
      }
    }
    relocateExitsToPlayableBoundary(exits)
    const cExitSet = new Set(exits.map((e) => `${e.x},${e.z}`))
    const cisternWallCells: GridPoint[] = []
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (heights[z * w + x] === -2) continue
        const isEdge =
          x === 0 || x === w - 1 || z === 0 || z === d - 1 ||
          !isInsideCistern(x - 1, z) || !isInsideCistern(x + 1, z) || !isInsideCistern(x, z - 1) || !isInsideCistern(x, z + 1)
        if (isEdge && !cExitSet.has(`${x},${z}`)) cisternWallCells.push({ x, z })
      }
    }
    addWallRuns(ctx, cisternWallCells, 'wall')

    const basinInnerR = 2.6
    const basinOuterR = Math.max(4.6, Math.min(w, d) * 0.31)
    for (let z = 1; z < d - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        if (heights[z * w + x] === -2 || ctx.cells[z * w + x] === 1) continue
        if (exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1)) continue
        const dist = Math.hypot(x - cx, z - cz)
        const onCauseway = Math.abs(x - midX) <= 1 || Math.abs(z - midZ) <= 1
        if (dist <= basinInnerR) {
          // Dry central cistern dais
          heights[z * w + x] = 1
          floorOverrides.push({ x, z, kind: 'stone' })
        } else if (dist <= basinOuterR && !onCauseway) {
          // Wadeable sunken cistern water ring
          heights[z * w + x] = -1
          surfaces.push({ x, z, type: 'water' })
          floorOverrides.push({ x, z, kind: 'cobble' })
        } else if (onCauseway) {
          heights[z * w + x] = 0
          floorOverrides.push({ x, z, kind: 'cobble' })
        } else {
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
    }
    // Stairs connecting 4 cardinal causeways up onto the central cistern dais
    for (const st of [
      { x: midX, z: Math.max(2, midZ - 3), rot: 180 },
      { x: midX, z: Math.min(d - 3, midZ + 3), rot: 0 },
      { x: Math.max(2, midX - 3), z: midZ, rot: 270 },
      { x: Math.min(w - 3, midX + 3), z: midZ, rot: 90 },
    ]) {
      if (inBounds(ctx, st.x, st.z) && heights[st.z * w + st.x] !== -2) {
        clearCell(ctx, st.x, st.z)
        heights[st.z * w + st.x] = 0
        occupy(ctx, { type: 'stairs', x: st.x, z: st.z, rot: st.rot })
      }
    }
    // Central cistern font or obelisk centerpiece
    if (inBounds(ctx, midX, midZ) && ctx.cells[midZ * w + midX] === 0) {
      occupy(ctx, { type: THEME_ALLOWED_OBSTACLES[theme]?.includes('holy_font') ? 'holy_font' : toThematicObstacle(theme, 'pillar', rng), x: midX, z: midZ })
    }
  } else if (spec.layout === 'multi_room_dungeon') {
    // ── Interconnected Multi-Room Dungeon Warren (4-5 Partitioned Chambers + Hallways) ──
    addWallRuns(ctx, perimeterNoExits, 'wall')
    const splitX = Math.max(6, Math.min(w - 7, Math.floor(w * (0.44 + rng() * 0.12))))
    const splitZ = Math.max(6, Math.min(d - 7, Math.floor(d * (0.44 + rng() * 0.12))))
    const midCorridorHalf = 1
    // Doorways joining all 4 quadrants + central loop vestibule
    const nsDoors = new Set([Math.max(3, Math.floor(splitZ * 0.5)), Math.min(d - 4, Math.floor((splitZ + d - 1) * 0.5))])
    const ewDoors = new Set([Math.max(3, Math.floor(splitX * 0.5)), Math.min(w - 4, Math.floor((splitX + w - 1) * 0.5))])
    const partitionWalls: GridPoint[] = []
    for (let z = 1; z < d - 1; z++) {
      const isCentralHub = Math.abs(z - splitZ) <= midCorridorHalf
      if (!isCentralHub && !nsDoors.has(z) && !nsDoors.has(z - 1) && !exits.some((e) => Math.abs(e.x - splitX) <= 1 && Math.abs(e.z - z) <= 1)) {
        partitionWalls.push({ x: splitX, z })
      }
    }
    for (let x = 1; x < w - 1; x++) {
      const isCentralHub = Math.abs(x - splitX) <= midCorridorHalf
      if (!isCentralHub && !ewDoors.has(x) && !ewDoors.has(x - 1) && !exits.some((e) => Math.abs(e.z - splitZ) <= 1 && Math.abs(e.x - x) <= 1)) {
        partitionWalls.push({ x, z: splitZ })
      }
    }
    addWallRuns(ctx, partitionWalls, 'wall')

    // Distinct room treatments across quadrants
    const bossWing = rng() < 0.5 ? 'nw' : 'ne'
    for (let z = 1; z < d - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        if (ctx.cells[z * w + x] === 1) continue
        const inNorth = z < splitZ
        const inWest = x < splitX
        const isBoss = (inNorth && bossWing === 'nw' && inWest) || (inNorth && bossWing === 'ne' && !inWest)
        if (Math.abs(x - splitX) <= 1 && Math.abs(z - splitZ) <= 1) {
          floorOverrides.push({ x, z, kind: 'checker' })
        } else if (isBoss) {
          // Sanctum / boss wing gets carpet/marble + slight raised corner dais if interior tiles permit
          floorOverrides.push({ x, z, kind: 'carpet' })
          if (z <= splitZ - 3 && (bossWing === 'nw' ? x <= splitX - 3 : x >= splitX + 3) && !exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1)) {
            heights[z * w + x] = 1
          }
        } else if (!inNorth && !inWest) {
          floorOverrides.push({ x, z, kind: 'cobble' })
        } else {
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
    }
    // Ensure stair access onto elevated boss corner
    const stairBossX = bossWing === 'nw' ? Math.max(3, splitX - 3) : Math.min(w - 4, splitX + 3)
    const stairBossZ = Math.max(3, splitZ - 2)
    if (inBounds(ctx, stairBossX, stairBossZ) && ctx.cells[stairBossZ * w + stairBossX] === 0) {
      heights[stairBossZ * w + stairBossX] = 0
      occupy(ctx, { type: 'stairs', x: stairBossX, z: stairBossZ, rot: 0 })
    }
    // Optional flooded sump pit in one southern room for sewer/crypt multi-room maps
    if (theme === 'sewer' || theme === 'crypt') {
      const sumpX1 = 3
      const sumpX2 = Math.max(4, Math.min(splitX - 3, 5))
      const sumpZ1 = Math.min(d - 5, splitZ + 3)
      const sumpZ2 = Math.min(d - 3, sumpZ1 + 2)
      for (let z = sumpZ1; z <= sumpZ2; z++) {
        for (let x = sumpX1; x <= sumpX2; x++) {
          if (heights[z * w + x] >= 0 && !partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)) {
            heights[z * w + x] = -1
            surfaces.push({ x, z, type: theme === 'sewer' ? 'water' : 'poison' })
          }
        }
      }
    }
    // Room-specific dressings inside quadrants
    if (!spec.intentionalProps) {
      const roomItems: Array<{ obs: ObstacleType; x: number; z: number }> = [
        { obs: toThematicObstacle(theme, 'table', rng), x: Math.max(2, Math.floor(splitX * 0.5)), z: Math.max(2, Math.floor(splitZ * 0.5)) },
        { obs: toThematicObstacle(theme, 'bookshelf', rng), x: Math.min(w - 3, Math.floor((splitX + w) * 0.5)), z: 2 },
        { obs: toThematicObstacle(theme, 'weapon_rack', rng), x: w - 3, z: Math.min(d - 4, splitZ + 2) },
        { obs: toThematicObstacle(theme, 'crate', rng), x: 2, z: d - 4 },
      ]
      for (const item of roomItems) {
        if (inBounds(ctx, item.x, item.z) && ctx.cells[item.z * w + item.x] === 0 && !exits.some((e) => Math.abs(e.x - item.x) <= 1 && Math.abs(e.z - item.z) <= 1)) {
          occupy(ctx, { type: item.obs, x: item.x, z: item.z, preserveType: true })
        }
      }
    }
  } else if (spec.layout === 'tiered_aqueduct') {
    // ── Multi-Tier Stone Aqueduct Promenade Over Recessed Sunken Conduit Canal ──
    addWallRuns(ctx, perimeterNoExits, 'wall')
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    // Tier 1 flanking galleries on West (x: 1..4) and East (x: w-5..w-2), Tier 2 overlook alcoves at North
    for (let z = 2; z < d - 3; z++) {
      for (let x = 1; x <= Math.min(4, midX - 4); x++) {
        if (!exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1) && !partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)) {
          heights[z * w + x] = z <= 5 ? 2 : 1
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
      for (let x = Math.max(w - 5, midX + 4); x < w - 1; x++) {
        if (!exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1) && !partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)) {
          heights[z * w + x] = z <= 5 ? 2 : 1
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
    }
    // Twin stairs descending from side galleries down to main aqueduct deck
    const stMidZ = midZ
    if (inBounds(ctx, 5, stMidZ)) {
      clearCell(ctx, 5, stMidZ)
      occupy(ctx, { type: 'stairs', x: 5, z: stMidZ, rot: 270 })
    }
    if (inBounds(ctx, w - 6, stMidZ)) {
      clearCell(ctx, w - 6, stMidZ)
      occupy(ctx, { type: 'stairs', x: w - 6, z: stMidZ, rot: 90 })
    }
    // Steps from tier 1 -> tier 2 near north end
    if (inBounds(ctx, 2, 6)) occupy(ctx, { type: 'stairs', x: 2, z: 6, rot: 0 })
    if (inBounds(ctx, w - 3, 6)) occupy(ctx, { type: 'stairs', x: w - 3, z: 6, rot: 0 })

    // Recessed central aqueduct sluice channel (-1) bridged by 2 arched crossings
    const crossZs = new Set([Math.max(4, Math.floor(d * 0.28)), Math.min(d - 5, Math.floor(d * 0.70))])
    for (let z = 2; z < d - 2; z++) {
      for (const cx of [midX - 1, midX]) {
        if (exits.some((e) => Math.abs(e.x - cx) <= 1 && Math.abs(e.z - z) <= 1)) continue
        if (partySpawns.some((sp) => Math.abs(sp.x - cx) <= 1 && Math.abs(sp.z - z) <= 1)) continue
        if (crossZs.has(z)) {
          heights[z * w + cx] = 0
          floorOverrides.push({ x: cx, z, kind: 'cobble' })
        } else {
          heights[z * w + cx] = -1
          surfaces.push({ x: cx, z, type: 'water' })
          if (rng() < 0.3) occupy(ctx, { type: 'water', x: cx, z, preserveType: true })
        }
      }
    }
    // Balustrade pillars framing the aqueduct promenades
    for (const pz of [Math.floor(d * 0.25), Math.floor(d * 0.75)]) {
      for (const px of [Math.max(4, midX - 3), Math.min(w - 5, midX + 2)]) {
        if (inBounds(ctx, px, pz) && ctx.cells[pz * w + px] === 0 && !crossZs.has(pz)) {
          occupy(ctx, { type: toThematicObstacle(theme, 'pillar', rng), x: px, z: pz })
        }
      }
    }
  } else if (spec.layout === 'dockside_pier') {
    // ── Coastal / Subterranean Harbor Boardwalk & Protruding Wooden Finger Piers ──
    const quayEndZ = Math.max(5, Math.floor(d * 0.34))
    const midX = Math.floor(w / 2)
    // Solid stone/timber harbor quay along north shore (tier 1 overlooks the harbor)
    for (let z = 0; z <= quayEndZ; z++) {
      for (let x = 0; x < w; x++) {
        heights[z * w + x] = z < quayEndZ - 1 ? 1 : 0
        floorOverrides.push({ x, z, kind: z < quayEndZ - 1 ? 'cobble' : 'wood' })
      }
    }
    // Harbor stairs from quay apron to boardwalk
    for (const sx of [Math.max(3, midX - 4), Math.min(w - 4, midX + 4)]) {
      if (inBounds(ctx, sx, quayEndZ - 1)) {
        clearCell(ctx, sx, quayEndZ - 1)
        occupy(ctx, { type: 'stairs', x: sx, z: quayEndZ - 1, rot: 180 })
      }
    }
    // Two protruding wooden finger piers + southern cross-jetty so exits stay accessible
    const westPierX1 = Math.max(3, Math.floor(w * 0.22))
    const westPierX2 = westPierX1 + 2
    const eastPierX1 = Math.min(w - 6, Math.floor(w * 0.66))
    const eastPierX2 = eastPierX1 + 2
    const crossJettyZ = Math.floor((quayEndZ + d - 2) * 0.55)
    for (let z = quayEndZ + 1; z < d; z++) {
      for (let x = 0; x < w; x++) {
        const onWestPier = x >= westPierX1 && x <= westPierX2 && z <= d - 2
        const onEastPier = x >= eastPierX1 && x <= eastPierX2 && z <= d - 2
        const onCrosswalk = Math.abs(z - crossJettyZ) <= 1 && x >= westPierX1 && x <= eastPierX2
        const isSouthBank = z >= d - 3
        const nearExitOrSpawn =
          exits.some((e) => Math.abs(e.x - x) <= 2 && Math.abs(e.z - z) <= 2) ||
          partySpawns.some((sp) => Math.abs(sp.x - x) <= 2 && Math.abs(sp.z - z) <= 2)
        if (onWestPier || onEastPier || onCrosswalk || isSouthBank || nearExitOrSpawn) {
          heights[z * w + x] = 0
          floorOverrides.push({ x, z, kind: isSouthBank && !onWestPier && !onEastPier ? 'cobble' : 'wood' })
        } else {
          heights[z * w + x] = -1
          surfaces.push({ x, z, type: 'water' })
          if (x > 0 && x < w - 1 && z < d - 1) {
            occupy(ctx, { type: 'water', x, z, preserveType: true })
          }
        }
      }
    }
    // Dockside moorings, cargo crates, and pier posts
    if (!spec.intentionalProps) {
      const cargoObs = toThematicObstacle(theme, 'crate', rng)
      const barrelObs = toThematicObstacle(theme, 'barrel', rng)
      for (const pt of [
        { x: westPierX1, z: quayEndZ + 2, t: cargoObs },
        { x: eastPierX2, z: quayEndZ + 2, t: barrelObs },
        { x: midX, z: 2, t: barrelObs },
        { x: Math.max(2, midX - 2), z: 2, t: cargoObs },
      ]) {
        if (inBounds(ctx, pt.x, pt.z) && ctx.cells[pt.z * w + pt.x] === 0 && heights[pt.z * w + pt.x] >= 0) {
          occupy(ctx, { type: pt.t, x: pt.x, z: pt.z })
        }
      }
    }
  } else if (spec.layout === 'sunken_arena') {
    // ── Terraced Amphitheater Rim Over Sunken Gladiatorial Pit Floor ──
    const cx = (w - 1) / 2
    const cz = (d - 1) / 2
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const outerR = Math.min(w, d) * 0.48
    const pitR = Math.max(3.6, Math.min(w, d) * 0.25)
    const isInsideArena = (x: number, z: number) => {
      const dx = Math.abs(x - cx)
      const dz = Math.abs(z - cz)
      return dx <= outerR && dz <= outerR && dx + dz <= outerR * 1.44
    }
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (!isInsideArena(x, z)) carveExteriorVoid(x, z)
      }
    }
    relocateExitsToPlayableBoundary(exits)
    const aExitSet = new Set(exits.map((e) => `${e.x},${e.z}`))
    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (heights[z * w + x] === -2) continue
        const isEdge =
          x === 0 || x === w - 1 || z === 0 || z === d - 1 ||
          !isInsideArena(x - 1, z) || !isInsideArena(x + 1, z) || !isInsideArena(x, z - 1) || !isInsideArena(x, z + 1)
        if (isEdge && !aExitSet.has(`${x},${z}`)) occupy(ctx, { type: 'wall', x, z })
      }
    }
    for (let z = 1; z < d - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        if (heights[z * w + x] === -2 || ctx.cells[z * w + x] === 1) continue
        const isCardinalLane = Math.abs(x - midX) <= 1 || Math.abs(z - midZ) <= 1
        const nearExit = exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1)
        const dist = Math.hypot(x - cx, z - cz)
        if (dist <= pitR) {
          // Gladiatorial pit floor at base elevation 0, sunk beneath the surrounding tier-1 amphitheater bleachers
          heights[z * w + x] = 0
          floorOverrides.push({ x, z, kind: theme === 'desert' ? 'sandstone' : 'cobble' })
        } else if (isCardinalLane || nearExit) {
          heights[z * w + x] = 0
          floorOverrides.push({ x, z, kind: 'stone' })
        } else {
          heights[z * w + x] = 1
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
    }
    // Amphitheater staircases bridging the cardinal pit-level lanes (h=0) onto all 4 raised quadrant bleachers (h=1)
    const stairOff = Math.min(Math.floor(Math.min(w, d) * 0.34), Math.max(4, Math.round(pitR) + 1))
    const terraceStairs = [
      { x: Math.max(2, midX - 2), z: Math.max(3, midZ - stairOff), rot: 270 },
      { x: Math.min(w - 3, midX + 2), z: Math.max(3, midZ - stairOff), rot: 90 },
      { x: Math.max(2, midX - 2), z: Math.min(d - 4, midZ + stairOff), rot: 270 },
      { x: Math.min(w - 3, midX + 2), z: Math.min(d - 4, midZ + stairOff), rot: 90 },
      { x: Math.max(3, midX - stairOff), z: Math.max(2, midZ - 2), rot: 0 },
      { x: Math.max(3, midX - stairOff), z: Math.min(d - 3, midZ + 2), rot: 180 },
      { x: Math.min(w - 4, midX + stairOff), z: Math.max(2, midZ - 2), rot: 0 },
      { x: Math.min(w - 4, midX + stairOff), z: Math.min(d - 3, midZ + 2), rot: 180 },
    ]
    for (const st of terraceStairs) {
      if (inBounds(ctx, st.x, st.z) && heights[st.z * w + st.x] >= 0) {
        clearCell(ctx, st.x, st.z)
        heights[st.z * w + st.x] = 0
        occupy(ctx, { type: 'stairs', x: st.x, z: st.z, rot: st.rot })
      }
    }
    // Tactical cover & arena braziers inside pit perimeter
    if (!spec.intentionalProps) {
      const pilType = toThematicObstacle(theme, 'pillar', rng)
      for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
        const px = midX + dx
        const pz = midZ + dz
        if (inBounds(ctx, px, pz) && heights[pz * w + px] >= 0 && ctx.cells[pz * w + px] === 0) {
          occupy(ctx, { type: pilType, x: px, z: pz })
        }
      }
    }
  } else {
    // open / crossroads / homestead / dungeon_outpost / village_square / oasis_sanctum — natural border & organic wilderness topography
    const isWilderness = theme === 'forest' || theme === 'swamp' || theme === 'glacier' || theme === 'volcano' || theme === 'island' || theme === 'mountain' || theme === 'desert'
    const isPastoral = theme === 'plains' || theme === 'village'
    const isUrbanBorder = theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk'

    // Architectural interior realms (vampire courts, castles, crypts, temples, sewers, taverns) have no "natural" edge:
    // frame them with a continuous masonry wall plus a rhythmic, theme-matched accent instead of a random scatter of
    // pillars/portcullises/statues standing in for trees.
    const isArchitecturalBorder = ARCHITECTURAL_BORDER_THEMES.includes(theme)
    if (isArchitecturalBorder) {
      addWallRuns(ctx, perimeterNoExits, 'wall')
      const accent = ARCHITECTURAL_BORDER_ACCENT[theme]
      const nearProtected = (x: number, z: number) =>
        exits.some((e) => Math.abs(e.x - x) <= 2 && Math.abs(e.z - z) <= 2) ||
        partySpawns.some((sp) => Math.abs(sp.x - x) <= 2 && Math.abs(sp.z - z) <= 2)
      if (accent && !spec.intentionalProps) {
        const spacing = 5
        const accentSpots: GridPoint[] = []
        for (let x = 3; x <= w - 4; x += spacing) accentSpots.push({ x, z: 1 }, { x, z: d - 2 })
        for (let z = 3 + Math.floor(spacing / 2); z <= d - 4; z += spacing) accentSpots.push({ x: 1, z }, { x: w - 2, z })
        for (const p of accentSpots) {
          if (inBounds(ctx, p.x, p.z) && ctx.cells[idx(ctx, p.x, p.z)] === 0 && heights[p.z * w + p.x] >= 0 && !nearProtected(p.x, p.z)) {
            occupy(ctx, { type: accent, x: p.x, z: p.z, preserveType: true })
          }
        }
      }
    }

    // 1. Natural, Believable Environment Border with Organic Variation (skip forest perimeter ring on urban streetscapes)
    if (!isUrbanBorder && !isArchitecturalBorder) {
      for (const c of perimeterNoExits) {
        const isEastWestEdge = c.x === 0 || c.x === w - 1
        if (isPastoral) {
          const roll = rng()
          if (roll < 0.34) {
            // Natural boundary trees & shrubs framing the meadow/village
            const vegType: ObstacleType = rng() < 0.45 ? 'tree' : rng() < 0.85 ? 'bush' : 'rock'
            occupy(ctx, {
              type: vegType,
              x: c.x,
              z: c.z,
              preserveType: true,
              h: vegType === 'tree' ? 2.8 + rng() * 1.4 : vegType === 'rock' ? 0.7 + rng() * 0.5 : undefined,
            })
          } else if (roll < 0.62) {
            // Low horizontal split-rail pasture fence properly aligned with the map edge
            occupy(ctx, {
              type: 'split_rail_fence',
              x: c.x,
              z: c.z,
              rot: isEastWestEdge ? 90 : 0,
              h: 0.75,
              preserveType: true,
            })
          }
        } else if (theme === 'mountain') {
          if (rng() < 0.78) {
            const mType: ObstacleType = rng() < 0.38 ? 'alpine_pine' : rng() < 0.72 ? 'mountain_peak_crag' : 'snow_boulder'
            occupy(ctx, {
              type: mType,
              x: c.x,
              z: c.z,
              preserveType: true,
              h: mType === 'alpine_pine' ? 3.0 + rng() * 1.5 : 1.3 + rng() * 1.1,
            })
          }
        } else if (theme === 'desert') {
          if (rng() < 0.68) {
            const dType: ObstacleType = rng() < 0.42 ? 'saguaro_cactus' : rng() < 0.78 ? 'rock' : 'sandstone_pillar'
            occupy(ctx, {
              type: dType,
              x: c.x,
              z: c.z,
              preserveType: true,
              h: dType === 'saguaro_cactus' ? 2.1 + rng() * 0.9 : 1.0 + rng() * 0.9,
            })
          }
        } else {
          const borderType: ObstacleType =
            theme === 'ruins' ? 'rubble' :
              theme === 'island' ? 'palm_tree' :
                theme === 'forest' || theme === 'swamp' ? 'tree' :
                  toThematicObstacle(theme, 'tree', rng)

          if (rng() < (borderType === 'tree' || borderType === 'palm_tree' ? 0.82 : 0.6)) {
            let obsType: ObstacleType = borderType
            if (borderType === 'tree') {
              obsType = rng() < 0.15 ? 'rock' : rng() < 0.28 ? 'bush' : 'tree'
            } else if (borderType === 'palm_tree') {
              obsType = rng() < 0.2 ? 'driftwood' : rng() < 0.35 ? 'coral_reef' : 'palm_tree'
            } else if (borderType === 'rock') {
              obsType = rng() < 0.35 ? 'rubble' : 'rock'
            }
            obsType = toThematicObstacle(theme, obsType, rng)
            occupy(ctx, {
              type: obsType,
              x: c.x,
              z: c.z,
              h: obsType === 'tree' || obsType === 'palm_tree' ? 2.8 + rng() * 1.8 : obsType === 'rock' ? 0.8 + rng() * 0.8 : obsType === 'crystal' ? 1.4 + rng() * 1.0 : undefined,
            })
          }
        }
      }
    }

    // 2. Corner foliage / crag clustering for organic glade boundaries
    if (isWilderness || isPastoral) {
      const cornerOffsets = [
        [1, 1], [1, 2], [2, 1],
        [w - 2, 1], [w - 2, 2], [w - 3, 1],
        [1, d - 2], [1, d - 3], [2, d - 2],
        [w - 2, d - 2], [w - 2, d - 3], [w - 3, d - 2],
      ]
      for (const [cx, cz] of cornerOffsets) {
        if (inBounds(ctx, cx, cz) && ctx.cells[idx(ctx, cx, cz)] === 0 && rng() < (isPastoral ? 0.45 : 0.65)) {
          if (isPastoral) {
            const pObs: ObstacleType = rng() < 0.55 ? 'tree' : 'bush'
            occupy(ctx, { type: pObs, x: cx, z: cz, preserveType: true, h: pObs === 'tree' ? 2.9 + rng() * 1.2 : undefined })
          } else {
            const rawObs: ObstacleType = theme === 'volcano' ? (rng() < 0.65 ? 'rock' : 'rubble') : (rng() < 0.6 ? 'tree' : rng() < 0.8 ? 'bush' : 'rock')
            const obsType: ObstacleType = toThematicObstacle(theme, rawObs, rng)
            occupy(ctx, {
              type: obsType,
              x: cx,
              z: cz,
              h: obsType === 'tree' ? 3.0 + rng() * 1.5 : obsType === 'rock' ? 1.0 + rng() * 0.8 : obsType === 'crystal' ? 1.2 + rng() * 0.8 : undefined,
            })
          }
        }
      }
    }

    // 3. Crossroads & Village Square Trail Reservations
    if (spec.layout === 'crossroads' || spec.layout === 'village_square') {
      const midX = Math.floor(w / 2)
      const midZ = Math.floor(d / 2)
      for (let x = 1; x < w - 1; x++) {
        reserve(ctx, x, midZ - 1)
        reserve(ctx, x, midZ)
        reserve(ctx, x, midZ + 1)
        if (spec.layout === 'village_square') {
          floorOverrides.push({ x, z: midZ, kind: 'cobble' })
        } else if (isWilderness && rng() < 0.25) {
          surfaces.push({ x, z: midZ, type: 'mud' })
        }
      }
      for (let z = 1; z < d - 1; z++) {
        reserve(ctx, midX - 1, z)
        reserve(ctx, midX, z)
        reserve(ctx, midX + 1, z)
        if (spec.layout === 'village_square') {
          floorOverrides.push({ x: midX, z, kind: 'cobble' })
        } else if (isWilderness && rng() < 0.25) {
          surfaces.push({ x: midX, z, type: 'mud' })
        }
      }
      // Central crossroads landmark (stone waypost or weathered rock)
      if (isWilderness && spec.layout === 'crossroads') {
        occupy(ctx, { type: 'rock', x: midX + 2, z: midZ + 2 })
      }
    }

    // 4. Oasis Sanctum Spring Pool (south/east of the northern temple sanctum)
    if (spec.layout === 'oasis_sanctum' && theme === 'desert') {
      const poolX = Math.max(3, Math.floor(w * 0.25))
      const poolZ = Math.floor(d * 0.62)
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (Math.abs(dx) + Math.abs(dz) <= 1 && inBounds(ctx, poolX + dx, poolZ + dz)) {
            occupy(ctx, { type: 'water', x: poolX + dx, z: poolZ + dz, preserveType: true })
            surfaces.push({ x: poolX + dx, z: poolZ + dz, type: 'water' })
          }
        }
      }
      if (inBounds(ctx, poolX - 2, poolZ)) occupy(ctx, { type: 'palm_tree', x: poolX - 2, z: poolZ, preserveType: true, h: 3.4 })
      if (inBounds(ctx, poolX + 2, poolZ - 1)) occupy(ctx, { type: 'palm_tree', x: poolX + 2, z: poolZ - 1, preserveType: true, h: 3.2 })
    }

    // 5. Ancient Ruins crumbling walls & collapsed terrace mounds
    if (theme === 'ruins') {
      const ruinMidX = Math.floor(w * 0.55)
      const ruinMidZ = Math.floor(d * 0.45)
      const enclosureW = Math.min(6, Math.floor(w * 0.35))
      const enclosureD = Math.min(5, Math.floor(d * 0.32))

      // 1. Collapsed upper-floor stone terrace mound (Tier 1) with walkable stairs
      const terrX1 = Math.max(2, Math.floor(w * 0.2))
      const terrZ1 = Math.max(2, Math.floor(d * 0.25))
      const terrW = Math.min(4, Math.floor(w * 0.22))
      const terrD = Math.min(3, Math.floor(d * 0.2))
      for (let z = terrZ1; z < terrZ1 + terrD; z++) {
        for (let x = terrX1; x < terrX1 + terrW; x++) {
          heights[z * w + x] = 1
          floorOverrides.push({ x, z, kind: 'stone' })
        }
      }
      const rStairZ = terrZ1 + terrD
      if (inBounds(ctx, terrX1 + 1, rStairZ) && ctx.cells[rStairZ * w + (terrX1 + 1)] === 0) {
        clearCell(ctx, terrX1 + 1, rStairZ)
        occupy(ctx, { type: 'stairs', x: terrX1 + 1, z: rStairZ, rot: 0 })
        heights[rStairZ * w + (terrX1 + 1)] = 0
      }

      // 2. Ruined foundation walls forming an ancient collapsed hall
      const rwX1 = ruinMidX - Math.floor(enclosureW / 2)
      const rwZ1 = ruinMidZ - Math.floor(enclosureD / 2)
      for (let x = rwX1; x < rwX1 + enclosureW; x++) {
        if (inBounds(ctx, x, rwZ1) && ctx.cells[rwZ1 * w + x] === 0) {
          occupy(ctx, { type: 'wall', x, z: rwZ1, h: 0.9 + rng() * 0.7 })
        }
      }
      for (let z = rwZ1; z < rwZ1 + enclosureD; z++) {
        if (inBounds(ctx, rwX1, z) && ctx.cells[z * w + rwX1] === 0) {
          if (z === rwZ1 + Math.floor(enclosureD / 2)) {
            occupy(ctx, { type: 'archway', x: rwX1, z, rot: 90 })
          } else {
            occupy(ctx, { type: 'wall', x: rwX1, z, h: 0.9 + rng() * 0.7 })
          }
        }
        if (inBounds(ctx, rwX1 + enclosureW - 1, z) && ctx.cells[z * w + (rwX1 + enclosureW - 1)] === 0) {
          occupy(ctx, { type: 'wall', x: rwX1 + enclosureW - 1, z, h: 0.8 + rng() * 0.6 })
        }
      }

      // 3. Scattered crumbling pillars and rubble around the ruins
      for (let i = 0; i < 4; i++) {
        const rx = randInt(rng, 2, w - 3)
        const rz = randInt(rng, 2, d - 3)
        if (ctx.cells[rz * w + rx] === 0) {
          occupy(ctx, { type: rng() < 0.5 ? 'rubble' : 'pillar', x: rx, z: rz, h: 0.6 + rng() * 0.8 })
        }
      }
    }

    // 5b. Modern City, Futuristic Cyber-Metropolis & Steampunk Brass Metropolis Urban Blocks, Sidewalk Terraces & Avenues
    if (theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk') {
      const isCyber = theme === 'cyberpunk'
      const isSteam = theme === 'steampunk'
      const towerType: ObstacleType = isSteam ? 'steam_boiler' : isCyber ? 'arcology_spire' : 'skyscraper'
      const lampType: ObstacleType = isSteam ? 'gas_lamp' : isCyber ? 'cyber_street_light' : 'street_light'
      const vehicleType: ObstacleType = isSteam ? 'coal_cart' : isCyber ? 'hover_car' : 'city_car'
      const signalType: ObstacleType = isSteam ? 'clockwork_gear' : isCyber ? 'holo_billboard' : 'traffic_light'
      const shelterType: ObstacleType = isSteam ? 'clockwork_kiosk' : isCyber ? 'cyber_kiosk' : 'bus_stop'

      const midX = Math.floor(w / 2)
      const midZ = Math.floor(d / 2)
      const roadFloor: FloorMaterialKind = isCyber ? 'metal' : 'stone'
      const sidewalkFloor: FloorMaterialKind = isCyber ? 'checker' : 'cobble'

      // Paint base intersection roads & sidewalks only when DM didn't specify custom terrainFeatures
      if (!(spec.terrainFeatures && spec.terrainFeatures.length > 0)) {
        for (let z = 1; z < d - 1; z++) {
          for (let x = 1; x < w - 1; x++) {
            const inNSRoad = Math.abs(x - midX) <= 2
            const inEWRoad = Math.abs(z - midZ) <= 1
            if (inNSRoad || inEWRoad) {
              floorOverrides.push({ x, z, kind: roadFloor })
            } else if (Math.abs(x - midX) === 3 || Math.abs(z - midZ) === 2) {
              floorOverrides.push({ x, z, kind: sidewalkFloor })
            }
          }
        }
      }

      // Skip hardcoded corner blocks, towers, lights, and vehicles when the DM specifies intentional composition
      if (!spec.intentionalProps) {
        const urbanStyle = Math.floor(rng() * 2)
        const blockW = Math.min(4, Math.floor(w * 0.24))
        const blockD = Math.min(4, Math.floor(d * 0.22))

        // Raised sidewalk plaza block on one quadrant (varied instead of identical twin north blocks)
        const raisedBlock =
          urbanStyle === 0
            ? { x1: 1, x2: blockW, z1: 1, z2: blockD, stairX: blockW, stairZ: blockD + 1, rot: 0 }
            : { x1: w - 1 - blockW, x2: w - 2, z1: 1, z2: blockD, stairX: w - 1 - blockW, stairZ: blockD + 1, rot: 0 }
        for (let z = raisedBlock.z1; z <= raisedBlock.z2; z++) {
          for (let x = raisedBlock.x1; x <= raisedBlock.x2; x++) {
            heights[z * w + x] = 1
            floorOverrides.push({ x, z, kind: sidewalkFloor })
          }
        }
        if (inBounds(ctx, raisedBlock.stairX, raisedBlock.stairZ) && ctx.cells[raisedBlock.stairZ * w + raisedBlock.stairX] === 0) {
          occupy(ctx, { type: 'stairs', x: raisedBlock.stairX, z: raisedBlock.stairZ, rot: raisedBlock.rot })
          heights[raisedBlock.stairZ * w + raisedBlock.stairX] = 0
        }

        const towerSize = isSteam ? 1 : 2
        if (urbanStyle === 0) {
          // Skyline row of aligned towers along West frontage overlooking the street
          for (let tz = 2; tz <= d - 5; tz += 4) {
            if (inBounds(ctx, 1, tz)) {
              occupy(ctx, { type: towerType, x: 1, z: tz, w: towerSize, d: towerSize, h: isSteam ? 3.2 : isCyber ? 4.6 : 4.2 })
            }
          }
        } else {
          // Skyline row along Northern block flanking the avenue intersection
          for (let tx = 2; tx <= w - 4; tx += 4) {
            if (Math.abs(tx - midX) <= 3) continue
            if (inBounds(ctx, tx, 1)) {
              occupy(ctx, { type: towerType, x: tx, z: 1, w: towerSize, d: towerSize, h: isSteam ? 3.4 : isCyber ? 4.7 : 4.3 })
            }
          }
        }

        const westCurbX = Math.max(2, midX - 3)
        const eastCurbX = Math.min(w - 3, midX + 3)

        // Curbside signals, transit kiosk, and aligned streetlights
        occupy(ctx, { type: signalType, x: westCurbX, z: Math.max(2, midZ - 2), rot: 90 })
        occupy(ctx, { type: signalType, x: eastCurbX, z: Math.min(d - 4, midZ + 2), rot: 270 })
        occupy(ctx, { type: shelterType, x: westCurbX, z: Math.min(d - 4, midZ + 2), rot: 90 })
        occupy(ctx, { type: lampType, x: westCurbX, z: Math.min(d - 4, midZ + 4), rot: 90 })
        occupy(ctx, { type: lampType, x: eastCurbX, z: Math.max(2, midZ - 4), rot: 270 })

        // Aligned convoy of vehicles along a traffic lane
        occupy(ctx, { type: vehicleType, x: Math.max(2, midX - 1), z: Math.max(3, midZ - 4), rot: 0 })
        occupy(ctx, { type: vehicleType, x: Math.min(w - 3, midX + 1), z: Math.min(d - 5, midZ + 3), rot: 180 })
      }
    }

    // 6. Dedicated Procedural Wilderness Topography Archetypes (Forest / Swamp / Glacier / Volcano / Mountain / Desert)
    // When walkable structures are present, avoid placing full-width rivers or northern bluffs that collide with buildings;
    // instead frame the exterior wilderness with organic grove/crag clusters.
    if (isWilderness) {
      if (theme === 'mountain' && resolvedStructures.length === 0) {
        // ── Dedicated Mountain Realm: Stepped Alpine Rock Ridges, Cliff Shelves & Crag Defiles ──
        const shelfZ1 = 2
        const shelfZ2 = Math.min(d - 6, Math.max(4, Math.floor(d * 0.44)))
        const shelfX1 = 2
        const shelfX2 = w - 3
        const rampX = Math.floor((shelfX1 + shelfX2) / 2)

        // Tier 1 Primary Alpine Shelf
        for (let z = shelfZ1; z <= shelfZ2; z++) {
          for (let x = shelfX1; x <= shelfX2; x++) {
            heights[z * w + x] = 1
            floorOverrides.push({ x, z, kind: 'stone' })
          }
        }
        // Walkable rock stair ascent from ground (Tier 0) up onto the shelf (Tier 1)
        const stairZ = shelfZ2 + 1
        if (inBounds(ctx, rampX, stairZ) && ctx.cells[stairZ * w + rampX] === 0) {
          clearCell(ctx, rampX - 1, stairZ)
          clearCell(ctx, rampX, stairZ)
          occupy(ctx, { type: 'stairs', x: rampX - 1, z: stairZ, w: 2, d: 1, rot: 0 })
          heights[stairZ * w + (rampX - 1)] = 0
          heights[stairZ * w + rampX] = 0
        }

        // Tier 2 High Mountain Crest / Peak Shelf
        const apexZEnd = Math.max(1, Math.floor(shelfZ2 * 0.5))
        const apexX1 = Math.floor(w * 0.28)
        const apexX2 = Math.ceil(w * 0.72)
        for (let z = shelfZ1; z <= apexZEnd; z++) {
          for (let x = apexX1; x <= apexX2; x++) {
            heights[z * w + x] = 2
          }
        }
        // Second tier stairs from Shelf (Tier 1) to High Peak (Tier 2)
        const apexStairX = rampX
        const apexStairZ = apexZEnd + 1
        if (inBounds(ctx, apexStairX, apexStairZ) && ctx.cells[apexStairZ * w + apexStairX] === 0) {
          clearCell(ctx, apexStairX - 1, apexStairZ)
          clearCell(ctx, apexStairX, apexStairZ)
          occupy(ctx, { type: 'stairs', x: apexStairX - 1, z: apexStairZ, w: 2, d: 1, rot: 0 })
          heights[apexStairZ * w + (apexStairX - 1)] = 1
          heights[apexStairZ * w + apexStairX] = 1
        }

        // Crag pillars, alpine pines, and snow boulders along the ridge edge
        for (let x = shelfX1; x <= shelfX2; x += 2) {
          if (Math.abs(x - rampX) > 1 && rng() < 0.6) {
            occupy(ctx, { type: rng() < 0.5 ? 'mountain_peak_crag' : 'snow_boulder', x, z: shelfZ2, h: 0.8 + rng() * 0.8 })
          }
        }
        // Mountain cairn on the high apex
        occupy(ctx, { type: 'mountain_cairn', x: Math.floor(w / 2), z: shelfZ1 })
        surfaces.push({ x: rampX, z: Math.floor((shelfZ1 + shelfZ2) / 2), type: 'blessed' })

      } else if (theme === 'mountain' && resolvedStructures.length > 0) {
        // ── Mountain Realm with Embedded Structure: Flanking Stepped Rock Ridge & Lookout Shelf ──
        const flankLeft = rng() < 0.5
        const fx1 = flankLeft ? 2 : w - 6
        const fx2 = flankLeft ? 5 : w - 3
        const fz1 = Math.floor(d * 0.45)
        const fz2 = Math.min(d - 4, Math.floor(d * 0.75))
        for (let z = fz1; z <= fz2; z++) {
          for (let x = fx1; x <= fx2; x++) {
            heights[z * w + x] = 1
            floorOverrides.push({ x, z, kind: 'stone' })
          }
        }
        const stairX = flankLeft ? fx2 : fx1
        const stairZ = fz1 - 1
        if (inBounds(ctx, stairX, stairZ) && ctx.cells[stairZ * w + stairX] === 0) {
          clearCell(ctx, stairX, stairZ)
          occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, rot: 180 })
          heights[stairZ * w + stairX] = 0
        }
        occupy(ctx, { type: 'mountain_peak_crag', x: flankLeft ? fx1 : fx2, z: fz2 })

      } else if (theme === 'desert' && resolvedStructures.length === 0) {
        // ── Dedicated Desert Realm: Elevated Sandstone Mesa Cliffs & Dune Defiles ──
        const mesaW = Math.min(w - 6, 7)
        const mesaD = Math.min(d - 6, 6)
        const mesaX1 = Math.floor((w - mesaW) / 2)
        const mesaZ1 = 3
        const mesaZ2 = mesaZ1 + mesaD - 1
        const mesaX2 = mesaX1 + mesaW - 1

        for (let z = mesaZ1; z <= mesaZ2; z++) {
          for (let x = mesaX1; x <= mesaX2; x++) {
            heights[z * w + x] = 1
            floorOverrides.push({ x, z, kind: 'stone' })
          }
        }
        // Carved stone stairs ascending onto the sandstone mesa from the south
        const stairX = Math.floor((mesaX1 + mesaX2) / 2)
        const stairZ = mesaZ2 + 1
        if (inBounds(ctx, stairX, stairZ) && ctx.cells[stairZ * w + stairX] === 0) {
          clearCell(ctx, stairX, stairZ)
          occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, rot: 0 })
          heights[stairZ * w + stairX] = 0
        }
        // Single asymmetric weathered sandstone outcrop on one edge of the mesa
        if (rng() < 0.7 && ctx.cells[mesaZ1 * w + mesaX1] === 0) {
          occupy(ctx, { type: 'sandstone_pillar', x: mesaX1, z: mesaZ1, h: 2.0 })
        }

        // Saguaro cacti and half-buried sandstone walls in the lower dunes
        const wallZ = Math.min(d - 4, mesaZ2 + 3)
        for (let x = 3; x < w - 3; x++) {
          if (Math.abs(x - stairX) > 1 && rng() < 0.55 && ctx.cells[wallZ * w + x] === 0) {
            occupy(ctx, { type: 'wall', x, z: wallZ, h: 0.75 + rng() * 0.5 })
          }
        }

      } else {
        const archetypeRoll = resolvedStructures.length > 0 ? 0.72 : rng()

        if (archetypeRoll < 0.32) {
          // ── Archetype 1: Tactical High-Ground Bluff & Rocky Ridge ──
          const bluffNorth = rng() < 0.65
          const bz1 = bluffNorth ? 2 : Math.floor(d * 0.35)
          const bz2 = bluffNorth ? Math.max(3, Math.floor(d * 0.38)) : d - 5
          const bx1 = bluffNorth ? randInt(rng, 2, 4) : 2
          const bx2 = bluffNorth ? randInt(rng, w - 5, w - 3) : Math.floor(w * 0.45)
          const rampX = Math.floor((bx1 + bx2) / 2)

          for (let z = bz1; z <= bz2; z++) {
            for (let x = bx1; x <= bx2; x++) {
              heights[z * w + x] = 1
            }
          }

          // Walkable rock stair ascent onto the bluff
          const stairZ = bluffNorth ? bz2 : bz1
          if (inBounds(ctx, rampX - 1, stairZ) && inBounds(ctx, rampX, stairZ)) {
            clearCell(ctx, rampX - 1, stairZ)
            clearCell(ctx, rampX, stairZ)
            occupy(ctx, { type: 'stairs', x: rampX - 1, z: stairZ, w: 2, d: 1, rot: bluffNorth ? 0 : 180 })
            heights[stairZ * w + (rampX - 1)] = 0
            heights[stairZ * w + rampX] = 0
            if (inBounds(ctx, rampX - 1, stairZ - 1)) clearCell(ctx, rampX - 1, stairZ - 1)
            if (inBounds(ctx, rampX, stairZ - 1)) clearCell(ctx, rampX, stairZ - 1)
            if (inBounds(ctx, rampX - 1, stairZ + 1)) clearCell(ctx, rampX - 1, stairZ + 1)
            if (inBounds(ctx, rampX, stairZ + 1)) clearCell(ctx, rampX, stairZ + 1)
          }
          if (bluffNorth && bz1 >= 3 && inBounds(ctx, rampX - 1, bz1 - 1) && inBounds(ctx, rampX, bz1 - 1)) {
            clearCell(ctx, rampX - 1, bz1 - 1)
            clearCell(ctx, rampX, bz1 - 1)
            occupy(ctx, { type: 'stairs', x: rampX - 1, z: bz1 - 1, w: 2, d: 1, rot: 180 })
            heights[(bz1 - 1) * w + (rampX - 1)] = 0
            heights[(bz1 - 1) * w + rampX] = 0
            if (inBounds(ctx, rampX - 1, bz1 - 2)) clearCell(ctx, rampX - 1, bz1 - 2)
            if (inBounds(ctx, rampX, bz1 - 2)) clearCell(ctx, rampX, bz1 - 2)
            if (inBounds(ctx, rampX - 1, bz1)) clearCell(ctx, rampX - 1, bz1)
            if (inBounds(ctx, rampX, bz1)) clearCell(ctx, rampX, bz1)
          }

          for (let x = bx1; x <= bx2; x += 2) {
            if (Math.abs(x - rampX) > 1 && rng() < 0.55) {
              occupy(ctx, { type: toThematicObstacle(theme, 'rock', rng), x, z: bz2, h: 0.7 + rng() * 0.6 })
            }
          }
          for (let z = bz1; z <= bz2; z += 2) {
            if (rng() < 0.45) {
              occupy(ctx, { type: toThematicObstacle(theme, 'bush', rng), x: bx1, z })
            }
          }
          surfaces.push({ x: rampX, z: Math.floor((bz1 + bz2) / 2), type: theme === 'volcano' ? 'fire' : rng() < 0.5 ? 'blessed' : 'mud' })

        } else if (archetypeRoll < 0.62) {
          // ── Archetype 2: Meandering Stream / River / Lava Fissure Crossing ──
          const midZ = Math.floor(d * 0.48)
          const fordX1 = Math.max(3, Math.floor(w * 0.3))
          const fordX2 = Math.min(w - 4, Math.floor(w * 0.7))
          const streamAmp = randInt(rng, 1, 2)

          for (let x = 1; x < w - 1; x++) {
            const wave = Math.sin((x / (w - 1)) * Math.PI * 2) * streamAmp
            const sz = Math.min(d - 3, Math.max(2, Math.round(midZ + wave)))

            if (x === fordX1 || x === fordX1 + 1 || x === fordX2) {
              reserve(ctx, x, sz, 1)
              if (rng() < 0.4) occupy(ctx, { type: 'rock', x, z: sz, h: 0.35 })
            } else {
              const channelType: SurfaceType = theme === 'volcano' ? 'fire' : theme === 'swamp' ? 'poison' : 'water'
              const channelObs: ObstacleType = theme === 'volcano' ? 'lava' : 'water'
              surfaces.push({ x, z: sz, type: channelType })
              occupy(ctx, { type: channelObs, x, z: sz })
              if (rng() < 0.55 && sz + 1 < d - 2) {
                surfaces.push({ x, z: sz + 1, type: channelType })
                occupy(ctx, { type: channelObs, x, z: sz + 1 })
              }
              if (rng() < 0.45 && sz - 1 > 1) {
                surfaces.push({ x, z: sz - 1, type: theme === 'volcano' ? 'fire' : 'mud' })
              }
            }
          }

          for (let i = 0; i < 3; i++) {
            const rx = randInt(rng, 2, w - 3)
            if (Math.abs(rx - fordX1) > 1 && Math.abs(rx - fordX2) > 1) {
              const rawBType: ObstacleType = theme === 'volcano' ? 'rock' : 'tree'
              const bType = toThematicObstacle(theme, rawBType, rng)
              occupy(ctx, { type: bType, x: rx, z: Math.max(1, midZ - 2), h: bType === 'tree' ? 3.2 + rng() * 1.4 : bType === 'crystal' ? 1.4 + rng() * 0.8 : 1.2 + rng() * 0.8 })
              const bushType = toThematicObstacle(theme, theme !== 'volcano' ? 'bush' : 'rubble', rng)
              occupy(ctx, { type: bushType, x: rx + (rng() < 0.5 ? 1 : -1), z: Math.min(d - 2, midZ + 2) })
            }
          }

        } else if (archetypeRoll < 0.85) {
          // ── Archetype 3: Clustered Thicket Glade / Volcanic Outcroppings ──
          const groveCenters = [
            { x: Math.floor(w * 0.22), z: Math.floor(d * 0.58) },
            { x: Math.floor(w * 0.78), z: Math.floor(d * 0.58) },
            { x: Math.floor(w * 0.2), z: Math.floor(d * 0.28) },
            { x: Math.floor(w * 0.8), z: Math.floor(d * 0.28) },
          ]
          for (const gc of groveCenters) {
            if (rng() < 0.85) {
              const rawGType: ObstacleType = theme === 'volcano' ? (rng() < 0.65 ? 'rock' : 'rubble') : (rng() < 0.5 ? 'tree' : 'rock')
              const gType: ObstacleType = toThematicObstacle(theme, rawGType, rng)
              occupy(ctx, { type: gType, x: gc.x, z: gc.z, h: gType === 'tree' ? 3.4 + rng() * 1.5 : gType === 'crystal' ? 1.6 + rng() * 0.8 : 1.0 + rng() * 0.8 })
              const bushSub = toThematicObstacle(theme, theme !== 'volcano' ? 'bush' : 'rubble', rng)
              occupy(ctx, { type: bushSub, x: gc.x + (rng() < 0.5 ? 1 : -1), z: gc.z })
              occupy(ctx, { type: bushSub, x: gc.x, z: gc.z + (rng() < 0.5 ? 1 : -1) })
            }
          }
        } else {
          // ── Archetype 4: Ancient Overgrown Megalith / Cairn Circle / Caldera Vent ──
          const cx = Math.floor(w / 2)
          const cz = Math.floor(d * 0.42)
          for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              heights[(cz + dz) * w + (cx + dx)] = 1
            }
          }
          surfaces.push({ x: cx, z: cz, type: theme === 'volcano' ? 'fire' : 'blessed' })
          const moundStairZ = cz + 2
          if (inBounds(ctx, cx, moundStairZ) && ctx.cells[moundStairZ * w + cx] === 0) {
            occupy(ctx, { type: 'stairs', x: cx, z: moundStairZ, rot: 0 })
            heights[moundStairZ * w + cx] = 0
          }
          const stoneOffsets = [
            { dx: -2, dz: -2 },
            { dx: 2, dz: -2 },
            { dx: -3, dz: 0 },
            { dx: 3, dz: 0 },
            { dx: -2, dz: 2 },
            { dx: 2, dz: 2 },
          ]
          for (const off of stoneOffsets) {
            if (inBounds(ctx, cx + off.dx, cz + off.dz)) {
              occupy(ctx, { type: rng() < 0.5 ? 'pillar' : 'rock', x: cx + off.dx, z: cz + off.dz, h: 1.6 + rng() * 1.2 })
            }
          }
        }
      }
    }
  }

  // ── 3a. Non-Rectangular mapShape Silhouettes & Intentional DM Terrain Features ──
  const preSculptedLayouts = ['skyship', 'cathedral', 'l_shape', 't_junction', 'rotunda', 'island_bastion', 'winding_canyon', 'crescent', 'cistern_hub', 'sunken_arena', 'dockside_pier']
  if (spec.mapShape && !preSculptedLayouts.includes(spec.layout)) {
    applyMapShapeCutout(spec.mapShape, partySpawns)
    for (let i = ctx.obstacles.length - 1; i >= 0; i--) {
      const o = ctx.obstacles[i]
      if (inBounds(ctx, o.x, o.z) && heights[o.z * w + o.x] === -2) {
        ctx.obstacles.splice(i, 1)
      }
    }
    for (let i = surfaces.length - 1; i >= 0; i--) {
      const s = surfaces[i]
      if (inBounds(ctx, s.x, s.z) && heights[s.z * w + s.x] === -2) {
        surfaces.splice(i, 1)
      }
    }
    relocateExitsToPlayableBoundary(exits)
    if (interior) {
      const edgeWallCells: GridPoint[] = []
      const exitCoordSet = new Set(exits.map((e) => `${e.x},${e.z}`))
      for (let z = 0; z < d; z++) {
        for (let x = 0; x < w; x++) {
          if (heights[z * w + x] < 0) continue
          const touchesVoid =
            (x > 0 && heights[z * w + (x - 1)] === -2) ||
            (x < w - 1 && heights[z * w + (x + 1)] === -2) ||
            (z > 0 && heights[(z - 1) * w + x] === -2) ||
            (z < d - 1 && heights[(z + 1) * w + x] === -2)
          if (
            touchesVoid &&
            ctx.cells[idx(ctx, x, z)] === 0 &&
            !exitCoordSet.has(`${x},${z}`) &&
            !partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)
          ) {
            edgeWallCells.push({ x, z })
          }
        }
      }
      addWallRuns(ctx, edgeWallCells, 'wall')
    }
  }

  const floorOverrideMap = new Map<string, FloorMaterialKind>()
  for (const fo of floorOverrides) floorOverrideMap.set(`${fo.x},${fo.z}`, fo.kind)
  const setFloorTile = (x: number, z: number, kind: FloorMaterialKind) => {
    if (inBounds(ctx, x, z) && heights[z * w + x] !== -2) floorOverrideMap.set(`${x},${z}`, kind)
  }
  const secretAlcoveCells: GridPoint[] = []

  if (spec.terrainFeatures && spec.terrainFeatures.length > 0 && theme !== 'ocean' && theme !== 'space' && theme !== 'sky') {
    const validFloors: FloorMaterialKind[] = ['wood', 'stone', 'cobble', 'marble', 'carpet', 'metal', 'sandstone', 'checker']
    const validSurfaces: SurfaceType[] = ['fire', 'ice', 'poison', 'water', 'blessed', 'mud']
    const asFloorKind = (raw: unknown, fallback: FloorMaterialKind): FloorMaterialKind =>
      typeof raw === 'string' && validFloors.includes(raw as FloorMaterialKind) ? (raw as FloorMaterialKind) : fallback
    const asSurfaceKind = (raw: unknown, fallback: SurfaceType): SurfaceType =>
      typeof raw === 'string' && validSurfaces.includes(raw as SurfaceType) ? (raw as SurfaceType) : fallback

    const isProtectedTile = (x: number, z: number) =>
      exits.some((e) => e.x === x && e.z === z) || partySpawns.some((sp) => sp.x === x && sp.z === z)

    const hasExplicitBridge = spec.terrainFeatures.some((f) => f.kind === 'bridge')
    const anchorCoordX = (pos?: string) =>
      pos === 'west' ? Math.max(3, Math.floor(w * 0.28)) : pos === 'east' ? Math.min(w - 4, Math.floor(w * 0.72)) : Math.floor(w / 2)
    const anchorCoordZ = (pos?: string) =>
      pos === 'north' ? Math.max(3, Math.floor(d * 0.28)) : pos === 'south' ? Math.min(d - 4, Math.floor(d * 0.72)) : Math.floor(d / 2)

    for (const feat of spec.terrainFeatures) {
      const orient = feat.orientation ?? (feat.kind === 'river' || feat.kind === 'canal' || feat.kind === 'chasm_cut' ? 'ew' : 'ns')
      if (feat.kind === 'road' || feat.kind === 'highway' || feat.kind === 'alley') {
        const bw = Math.max(1, Math.min(6, feat.width ?? (feat.kind === 'highway' ? 4 : feat.kind === 'alley' ? 2 : 3)))
        const roadMat = asFloorKind(
          feat.surface,
          theme === 'cyberpunk' ? 'metal' : theme === 'desert' ? 'sandstone' : feat.kind === 'alley' ? 'cobble' : 'stone'
        )
        const curbMat: FloorMaterialKind = theme === 'cyberpunk' ? 'checker' : theme === 'desert' ? 'stone' : 'cobble'
        const lo = -Math.floor(bw / 2)
        const hi = Math.ceil(bw / 2) - 1
        if (orient === 'ew') {
          const cz = anchorCoordZ(feat.position)
          for (let x = 1; x < w - 1; x++) {
            for (let dz = lo; dz <= hi; dz++) {
              const rz = cz + dz
              if (!inBounds(ctx, x, rz) || heights[rz * w + x] === -2) continue
              if (!isProtectedTile(x, rz) && ctx.cells[idx(ctx, x, rz)] === 1) clearCell(ctx, x, rz)
              heights[rz * w + x] = 0
              setFloorTile(x, rz, roadMat)
            }
            if (feat.kind !== 'alley') {
              for (const czSide of [cz + lo - 1, cz + hi + 1]) {
                if (inBounds(ctx, x, czSide) && heights[czSide * w + x] !== -2) setFloorTile(x, czSide, curbMat)
              }
            }
          }
        } else if (orient === 'diagonal') {
          for (let z = 1; z < d - 1; z++) {
            const spineX = Math.round(2 + (z / Math.max(1, d - 2)) * Math.max(1, w - 5))
            for (let dx = lo; dx <= hi; dx++) {
              const rx = spineX + dx
              if (!inBounds(ctx, rx, z) || heights[z * w + rx] === -2) continue
              if (!isProtectedTile(rx, z) && ctx.cells[idx(ctx, rx, z)] === 1) clearCell(ctx, rx, z)
              heights[z * w + rx] = 0
              setFloorTile(rx, z, roadMat)
            }
          }
        } else {
          const cx = anchorCoordX(feat.position)
          for (let z = 1; z < d - 1; z++) {
            for (let dx = lo; dx <= hi; dx++) {
              const rx = cx + dx
              if (!inBounds(ctx, rx, z) || heights[z * w + rx] === -2) continue
              if (!isProtectedTile(rx, z) && ctx.cells[idx(ctx, rx, z)] === 1) clearCell(ctx, rx, z)
              heights[z * w + rx] = 0
              setFloorTile(rx, z, roadMat)
            }
            if (feat.kind !== 'alley') {
              for (const cxSide of [cx + lo - 1, cx + hi + 1]) {
                if (inBounds(ctx, cxSide, z) && heights[z * w + cxSide] !== -2) setFloorTile(cxSide, z, curbMat)
              }
            }
          }
        }
      } else if (feat.kind === 'river' || feat.kind === 'canal') {
        const bw = Math.max(1, Math.min(5, feat.width ?? (feat.kind === 'canal' ? 2 : 3)))
        const lo = -Math.floor(bw / 2)
        const hi = Math.ceil(bw / 2) - 1
        const isLava = theme === 'volcano' || feat.surface === 'fire'
        const surfType: SurfaceType = isLava ? 'fire' : 'water'
        const obsType: ObstacleType = isLava ? 'lava' : 'water'
        const canUseLiquidObs = THEME_ALLOWED_OBSTACLES[theme]?.includes(obsType) ?? true
        const isChamberComplex = spec.layout === 'chamber_complex'
        const ccMidZ = Math.floor(d * 0.48)
        const ccGateX1 = Math.floor(w / 2) - 1
        const ccGateX2 = Math.floor(w / 2)
        const isProtectedStairOrDoor = (tx: number, tz: number) =>
          ctx.obstacles.some((o) => {
            if (o.type !== 'stairs') return false
            const ow = o.w ?? 1
            const od = o.d ?? 1
            const dxDist = tx < o.x ? o.x - tx : tx >= o.x + ow ? tx - (o.x + ow - 1) : 0
            const dzDist = tz < o.z ? o.z - tz : tz >= o.z + od ? tz - (o.z + od - 1) : 0
            return dxDist + dzDist <= 1
          }) ||
          (isChamberComplex && tx >= ccGateX1 && tx <= ccGateX2 && tz >= ccMidZ - 2 && tz <= ccMidZ + 1) ||
          exits.some((e) => Math.abs(e.x - tx) + Math.abs(e.z - tz) <= 1)

        if (orient === 'ns') {
          const cx = anchorCoordX(feat.position)
          const fordZs = hasExplicitBridge
            ? []
            : d >= 18 || isChamberComplex
              ? [Math.max(2, Math.floor(d * 0.25)), Math.min(d - 3, Math.floor(d * 0.72))]
              : [Math.floor(d / 2)]
          for (let z = 1; z < d - 1; z++) {
            const wave = feat.kind === 'river' ? Math.round(Math.sin((z / Math.max(1, d - 1)) * Math.PI * 2)) : 0
            const isFordRow = fordZs.some((fz) => z === fz || z === fz + 1)
            for (let dx = lo; dx <= hi; dx++) {
              const rx = cx + wave + dx
              if (rx <= 0 || rx >= w - 1 || !inBounds(ctx, rx, z) || heights[z * w + rx] === -2) continue
              if (isProtectedTile(rx, z)) continue
              if (isFordRow || isProtectedStairOrDoor(rx, z)) {
                setFloorTile(rx, z, 'cobble')
                continue
              }
              if (ctx.cells[idx(ctx, rx, z)] === 1) continue
              if (canUseLiquidObs) {
                surfaces.push({ x: rx, z, type: surfType })
                occupy(ctx, { type: obsType, x: rx, z, preserveType: true })
              } else {
                carveExteriorVoid(rx, z)
              }
            }
            if (feat.kind === 'canal') {
              for (const bankX of [cx + lo - 1, cx + hi + 1]) {
                if (inBounds(ctx, bankX, z) && heights[z * w + bankX] !== -2) setFloorTile(bankX, z, 'cobble')
              }
            }
          }
        } else {
          const defaultCz = isChamberComplex ? Math.min(d - 4, ccMidZ + 4) : Math.floor(d / 2)
          const cz = feat.position ? anchorCoordZ(feat.position) : defaultCz
          const fordXs = hasExplicitBridge
            ? []
            : w >= 20
              ? [Math.floor(w * 0.35), Math.floor(w * 0.65)]
              : [Math.floor(w / 2)]
          for (let x = 1; x < w - 1; x++) {
            const wave = feat.kind === 'river' ? Math.round(Math.sin((x / Math.max(1, w - 1)) * Math.PI * 2)) : 0
            const isFordCol = fordXs.some((fx) => x === fx || x === fx + 1)
            for (let dz = lo; dz <= hi; dz++) {
              const rz = cz + wave + dz
              if (rz <= 0 || rz >= d - 1 || !inBounds(ctx, x, rz) || heights[rz * w + x] === -2) continue
              if (isProtectedTile(x, rz)) continue
              if (isFordCol || isProtectedStairOrDoor(x, rz)) {
                setFloorTile(x, rz, 'cobble')
                continue
              }
              if (ctx.cells[idx(ctx, x, rz)] === 1) continue
              if (canUseLiquidObs) {
                surfaces.push({ x, z: rz, type: surfType })
                occupy(ctx, { type: obsType, x, z: rz, preserveType: true })
              } else {
                carveExteriorVoid(x, rz)
              }
            }
            if (feat.kind === 'canal') {
              for (const bankZ of [cz + lo - 1, cz + hi + 1]) {
                if (inBounds(ctx, x, bankZ) && heights[bankZ * w + x] !== -2) setFloorTile(x, bankZ, 'cobble')
              }
            }
          }
        }
      } else if (feat.kind === 'bridge') {
        const bw = Math.max(2, Math.min(5, feat.width ?? 3))
        const deckMat = asFloorKind(
          feat.surface,
          theme === 'forest' || theme === 'plains' || theme === 'village' ? 'wood' : 'cobble'
        )
        const lo = -Math.floor(bw / 2)
        const hi = Math.ceil(bw / 2) - 1
        if (orient === 'ew') {
          const cz = anchorCoordZ(feat.position)
          for (let x = 2; x < w - 2; x++) {
            for (let dz = lo; dz <= hi; dz++) {
              const bz = cz + dz
              if (!inBounds(ctx, x, bz)) continue
              heights[bz * w + x] = 0
              clearCell(ctx, x, bz)
              for (let si = surfaces.length - 1; si >= 0; si--) {
                if (surfaces[si].x === x && surfaces[si].z === bz) surfaces.splice(si, 1)
              }
              setFloorTile(x, bz, deckMat)
            }
          }
        } else {
          const cx = anchorCoordX(feat.position)
          for (let z = 2; z < d - 2; z++) {
            for (let dx = lo; dx <= hi; dx++) {
              const bx = cx + dx
              if (!inBounds(ctx, bx, z)) continue
              heights[z * w + bx] = 0
              clearCell(ctx, bx, z)
              for (let si = surfaces.length - 1; si >= 0; si--) {
                if (surfaces[si].x === bx && surfaces[si].z === z) surfaces.splice(si, 1)
              }
              setFloorTile(bx, z, deckMat)
            }
          }
        }
      } else if (feat.kind === 'plaza') {
        const pw = Math.max(3, Math.min(Math.floor(w * 0.6), feat.width ?? 6))
        const pd = Math.max(3, Math.min(Math.floor(d * 0.6), feat.width ?? 6))
        const cx = anchorCoordX(feat.position)
        const cz = anchorCoordZ(feat.position)
        const plazaMat = asFloorKind(
          feat.surface,
          theme === 'temple' ? 'marble' : theme === 'desert' ? 'sandstone' : 'cobble'
        )
        for (let z = cz - Math.floor(pd / 2); z <= cz + Math.ceil(pd / 2) - 1; z++) {
          for (let x = cx - Math.floor(pw / 2); x <= cx + Math.ceil(pw / 2) - 1; x++) {
            if (!inBounds(ctx, x, z) || heights[z * w + x] === -2) continue
            if (!isProtectedTile(x, z) && ctx.cells[idx(ctx, x, z)] === 1 && heights[z * w + x] === 0) clearCell(ctx, x, z)
            setFloorTile(x, z, plazaMat)
          }
        }
      } else if (feat.kind === 'elevated_terrace') {
        const tw = Math.max(3, Math.min(w - 6, feat.width ?? 5))
        const td = Math.max(3, Math.min(d - 6, 4))
        const tx1 = Math.max(2, Math.min(w - tw - 2, anchorCoordX(feat.position) - Math.floor(tw / 2)))
        const tz1 = Math.max(2, Math.min(d - td - 3, anchorCoordZ(feat.position ?? 'north') - Math.floor(td / 2)))
        const conflict = exits.some((e) => e.x >= tx1 - 1 && e.x <= tx1 + tw && e.z >= tz1 - 1 && e.z <= tz1 + td)
          || partySpawns.some((sp) => sp.x >= tx1 - 1 && sp.x <= tx1 + tw && sp.z >= tz1 - 1 && sp.z <= tz1 + td)
        if (!conflict) {
          const terrMat = asFloorKind(feat.surface, 'stone')
          for (let z = tz1; z < tz1 + td; z++) {
            for (let x = tx1; x < tx1 + tw; x++) {
              if (heights[z * w + x] === -2) continue
              clearCell(ctx, x, z)
              heights[z * w + x] = 1
              setFloorTile(x, z, terrMat)
            }
          }
          const stairX = tx1 + Math.floor(tw / 2)
          const stairZ = tz1 + td
          if (inBounds(ctx, stairX, stairZ) && heights[stairZ * w + stairX] === 0) {
            clearCell(ctx, stairX, stairZ)
            occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, rot: 0 })
            heights[stairZ * w + stairX] = 0
          }
        }
      } else if (feat.kind === 'sunken_pit') {
        const pw = Math.max(3, Math.min(w - 6, feat.width ?? 4))
        const pd = Math.max(3, Math.min(d - 6, feat.width ?? 4))
        const px1 = Math.max(2, Math.min(w - pw - 2, anchorCoordX(feat.position) - Math.floor(pw / 2)))
        const pz1 = Math.max(2, Math.min(d - pd - 2, anchorCoordZ(feat.position) - Math.floor(pd / 2)))
        const pitMat = asFloorKind(feat.surface, 'cobble')
        for (let z = pz1; z < pz1 + pd; z++) {
          for (let x = px1; x < px1 + pw; x++) {
            if (!inBounds(ctx, x, z) || heights[z * w + x] === -2 || isProtectedTile(x, z)) continue
            clearCell(ctx, x, z)
            heights[z * w + x] = -1
            setFloorTile(x, z, pitMat)
          }
        }
      } else if (feat.kind === 'chasm_cut') {
        const bw = Math.max(1, Math.min(3, feat.width ?? 2))
        const lo = -Math.floor(bw / 2)
        const hi = Math.ceil(bw / 2) - 1
        if (orient === 'ns') {
          const cx = anchorCoordX(feat.position)
          const gapZ = Math.floor(d / 2)
          for (let z = 1; z < d - 1; z++) {
            if (Math.abs(z - gapZ) <= 1) continue
            for (let dx = lo; dx <= hi; dx++) {
              const rx = cx + dx
              if (inBounds(ctx, rx, z) && !isProtectedTile(rx, z)) carveExteriorVoid(rx, z)
            }
          }
        } else {
          const cz = anchorCoordZ(feat.position)
          const gapX = Math.floor(w / 2)
          for (let x = 1; x < w - 1; x++) {
            if (Math.abs(x - gapX) <= 1) continue
            for (let dz = lo; dz <= hi; dz++) {
              const rz = cz + dz
              if (inBounds(ctx, x, rz) && !isProtectedTile(x, rz)) carveExteriorVoid(x, rz)
            }
          }
        }
        for (let i = ctx.obstacles.length - 1; i >= 0; i--) {
          const o = ctx.obstacles[i]
          if (inBounds(ctx, o.x, o.z) && heights[o.z * w + o.x] === -2) ctx.obstacles.splice(i, 1)
        }
      } else if (feat.kind === 'hazard_zone') {
        const zw = Math.max(2, Math.min(5, feat.width ?? 3))
        const cx = anchorCoordX(feat.position)
        const cz = anchorCoordZ(feat.position)
        const hzType = asSurfaceKind(
          feat.surface,
          theme === 'volcano' ? 'fire' : theme === 'swamp' ? 'poison' : theme === 'glacier' ? 'ice' : 'mud'
        )
        for (let z = cz - Math.floor(zw / 2); z <= cz + Math.ceil(zw / 2) - 1; z++) {
          for (let x = cx - Math.floor(zw / 2); x <= cx + Math.ceil(zw / 2) - 1; x++) {
            if (inBounds(ctx, x, z) && heights[z * w + x] >= 0 && !isProtectedTile(x, z)) {
              surfaces.push({ x, z, type: hzType })
            }
          }
        }
      } else if (feat.kind === 'cliff_ledge') {
        const pos = feat.position === 'south' || feat.position === 'east' || feat.position === 'west' ? feat.position : 'north'
        const span = Math.max(3, Math.min(Math.floor((pos === 'east' || pos === 'west' ? w : d) * 0.36), feat.width ?? 4))
        const ledgeMat = asFloorKind(feat.surface, theme === 'desert' ? 'sandstone' : 'stone')
        const lx1 = pos === 'east' ? w - 2 - span : 2
        const lx2 = pos === 'west' ? 2 + span - 1 : w - 3
        const lz1 = pos === 'south' ? d - 2 - span : 2
        const lz2 = pos === 'north' ? 2 + span - 1 : d - 3
        const overlapsProtected =
          exits.some((e) => e.x >= lx1 - 1 && e.x <= lx2 + 1 && e.z >= lz1 - 1 && e.z <= lz2 + 1) ||
          partySpawns.some((sp) => sp.x >= lx1 - 1 && sp.x <= lx2 + 1 && sp.z >= lz1 - 1 && sp.z <= lz2 + 1)
        if (!overlapsProtected && lx2 > lx1 && lz2 > lz1) {
          for (let z = lz1; z <= lz2; z++) {
            for (let x = lx1; x <= lx2; x++) {
              if (!inBounds(ctx, x, z) || heights[z * w + x] === -2) continue
              clearCell(ctx, x, z)
              ctx.cells[idx(ctx, x, z)] = 0
              heights[z * w + x] = 1
              setFloorTile(x, z, ledgeMat)
            }
          }
          const midLx = Math.floor((lx1 + lx2) / 2)
          const midLz = Math.floor((lz1 + lz2) / 2)
          const stairSpot =
            pos === 'north'
              ? { x: midLx, z: lz2 + 1, rot: 0 }
              : pos === 'south'
                ? { x: midLx, z: lz1 - 1, rot: 180 }
                : pos === 'west'
                  ? { x: lx2 + 1, z: midLz, rot: 90 }
                  : { x: lx1 - 1, z: midLz, rot: 270 }
          if (inBounds(ctx, stairSpot.x, stairSpot.z) && heights[stairSpot.z * w + stairSpot.x] !== -2) {
            clearCell(ctx, stairSpot.x, stairSpot.z)
            heights[stairSpot.z * w + stairSpot.x] = 0
            occupy(ctx, { type: 'stairs', x: stairSpot.x, z: stairSpot.z, rot: stairSpot.rot })
          }
        }
      } else if (feat.kind === 'island_platform') {
        const iw = Math.max(4, Math.min(w - 8, feat.width ?? 5))
        const x1 = Math.max(3, Math.min(w - iw - 3, anchorCoordX(feat.position) - Math.floor(iw / 2)))
        const z1 = Math.max(3, Math.min(d - iw - 3, anchorCoordZ(feat.position) - Math.floor(iw / 2)))
        const x2 = x1 + iw - 1
        const z2 = z1 + iw - 1
        const deckMat = asFloorKind(
          feat.surface,
          theme === 'temple' || theme === 'celestial' ? 'marble' : theme === 'forest' || theme === 'village' ? 'wood' : 'stone'
        )
        const midIx = x1 + Math.floor(iw / 2)
        const midIz = z1 + Math.floor(iw / 2)
        const moatSurf: SurfaceType =
          theme === 'volcano' || theme === 'abyssal' ? 'fire' : theme === 'swamp' || theme === 'sewer' ? 'poison' : 'water'
        const moatObs: ObstacleType = moatSurf === 'fire' ? 'lava' : 'water'
        const canUseMoatObs = THEME_ALLOWED_OBSTACLES[theme]?.includes(moatObs) ?? false
        const clearSurfaceAt = (sx: number, sz: number) => {
          for (let si = surfaces.length - 1; si >= 0; si--) {
            if (surfaces[si].x === sx && surfaces[si].z === sz) surfaces.splice(si, 1)
          }
        }
        for (let z = z1 - 1; z <= z2 + 1; z++) {
          for (let x = x1 - 1; x <= x2 + 1; x++) {
            if (!inBounds(ctx, x, z) || heights[z * w + x] === -2) continue
            const insideIsland = x >= x1 && x <= x2 && z >= z1 && z <= z2
            const onBridgeCauseway =
              ((z === z1 - 1 || z === z2 + 1) && (x === midIx || x === midIx - 1)) ||
              ((x === x1 - 1 || x === x2 + 1) && (z === midIz || z === midIz - 1))
            if (insideIsland || onBridgeCauseway) {
              clearCell(ctx, x, z)
              ctx.cells[idx(ctx, x, z)] = insideIsland ? 0 : 2
              heights[z * w + x] = 0
              clearSurfaceAt(x, z)
              setFloorTile(x, z, insideIsland ? deckMat : 'cobble')
            } else if (!isProtectedTile(x, z)) {
              clearCell(ctx, x, z)
              heights[z * w + x] = -1
              clearSurfaceAt(x, z)
              surfaces.push({ x, z, type: moatSurf })
              if (canUseMoatObs) occupy(ctx, { type: moatObs, x, z, preserveType: true })
            }
          }
        }
      } else if (feat.kind === 'ritual_dais') {
        const dw = 5
        const dd = 5
        const x1 = Math.max(2, Math.min(w - dw - 2, anchorCoordX(feat.position) - 2))
        const z1 = Math.max(2, Math.min(d - dd - 3, anchorCoordZ(feat.position ?? 'north') - 2))
        const conflict =
          exits.some((e) => e.x >= x1 - 1 && e.x <= x1 + dw && e.z >= z1 - 1 && e.z <= z1 + dd) ||
          partySpawns.some((sp) => sp.x >= x1 - 1 && sp.x <= x1 + dw && sp.z >= z1 - 1 && sp.z <= z1 + dd)
        if (!conflict) {
          const daisMat = asFloorKind(feat.surface, theme === 'desert' ? 'sandstone' : 'marble')
          for (let z = z1; z < z1 + dd; z++) {
            for (let x = x1; x < x1 + dw; x++) {
              if (heights[z * w + x] === -2) continue
              clearCell(ctx, x, z)
              ctx.cells[idx(ctx, x, z)] = 0
              heights[z * w + x] = 1
              setFloorTile(x, z, x === x1 + 2 && z === z1 + 2 ? 'checker' : daisMat)
            }
          }
          const stairX = x1 + 2
          const stairZ = z1 + dd
          if (inBounds(ctx, stairX, stairZ) && heights[stairZ * w + stairX] !== -2) {
            clearCell(ctx, stairX, stairZ)
            heights[stairZ * w + stairX] = 0
            occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, rot: 0 })
          }
          const runeSurf: SurfaceType =
            theme === 'volcano' || theme === 'abyssal' || theme === 'sanguine' ? 'fire' : 'blessed'
          for (const [rx, rz] of [
            [x1, z1],
            [x1 + dw - 1, z1],
            [x1, z1 + dd - 1],
            [x1 + dw - 1, z1 + dd - 1],
          ]) {
            if (inBounds(ctx, rx, rz) && heights[rz * w + rx] >= 0) surfaces.push({ x: rx, z: rz, type: runeSurf })
          }
        }
      } else if (feat.kind === 'ambush_balcony') {
        const balMat = asFloorKind(
          feat.surface,
          theme === 'forest' || theme === 'tavern' || theme === 'village'
            ? 'wood'
            : theme === 'steampunk' || theme === 'cyberpunk'
              ? 'metal'
              : 'stone'
        )
        const bz1 = Math.max(3, Math.floor(d * 0.3))
        const bz2 = Math.min(d - 5, bz1 + 5)
        const stairZ = Math.floor((bz1 + bz2) / 2)
        const balconies = [
          { x1: 2, x2: 4, sx: 5, sRot: 90 },
          { x1: Math.max(6, w - 5), x2: w - 3, sx: Math.max(5, w - 6), sRot: 270 },
        ]
        for (const b of balconies) {
          if (b.x2 <= b.x1) continue
          const conflict =
            exits.some((e) => e.x >= b.x1 - 1 && e.x <= b.x2 + 1 && e.z >= bz1 - 1 && e.z <= bz2 + 1) ||
            partySpawns.some((sp) => sp.x >= b.x1 - 1 && sp.x <= b.x2 + 1 && sp.z >= bz1 - 1 && sp.z <= bz2 + 1)
          if (conflict) continue
          for (let z = bz1; z <= bz2; z++) {
            for (let x = b.x1; x <= b.x2; x++) {
              if (!inBounds(ctx, x, z) || heights[z * w + x] === -2) continue
              clearCell(ctx, x, z)
              ctx.cells[idx(ctx, x, z)] = 0
              heights[z * w + x] = 1
              setFloorTile(x, z, balMat)
            }
          }
          if (inBounds(ctx, b.sx, stairZ) && heights[stairZ * w + b.sx] !== -2) {
            clearCell(ctx, b.sx, stairZ)
            heights[stairZ * w + b.sx] = 0
            occupy(ctx, { type: 'stairs', x: b.sx, z: stairZ, rot: b.sRot })
          }
        }
      } else if (feat.kind === 'secret_alcove') {
        const pos = feat.position ?? 'east'
        const ax1 = pos === 'west' ? 2 : pos === 'north' ? Math.max(3, Math.floor(w / 2) - 2) : Math.max(3, w - 6)
        const az1 = pos === 'north' ? 2 : Math.max(3, Math.floor(d / 2) - 2)
        const ax2 = Math.min(w - 3, ax1 + 3)
        const az2 = Math.min(d - 4, az1 + 3)
        const conflict =
          exits.some((e) => e.x >= ax1 - 1 && e.x <= ax2 + 1 && e.z >= az1 - 1 && e.z <= az2 + 1) ||
          partySpawns.some((sp) => sp.x >= ax1 - 1 && sp.x <= ax2 + 1 && sp.z >= az1 - 1 && sp.z <= az2 + 1)
        if (!conflict && ax2 - ax1 >= 2 && az2 - az1 >= 2) {
          const wallObs: ObstacleType = THEME_ALLOWED_OBSTACLES[theme]?.includes('wall')
            ? 'wall'
            : toThematicObstacle(theme, 'rock', rng)
          const doorTile =
            pos === 'north'
              ? { x: ax1 + 1, z: az2 }
              : pos === 'west'
                ? { x: ax2, z: az1 + 1 }
                : { x: ax1, z: az1 + 1 }
          for (let z = az1; z <= az2; z++) {
            for (let x = ax1; x <= ax2; x++) {
              if (!inBounds(ctx, x, z) || heights[z * w + x] === -2) continue
              clearCell(ctx, x, z)
              heights[z * w + x] = 0
              const isPerimeter = x === ax1 || x === ax2 || z === az1 || z === az2
              if (x === doorTile.x && z === doorTile.z) {
                ctx.cells[idx(ctx, x, z)] = 2
                setFloorTile(x, z, 'cobble')
              } else if (isPerimeter) {
                occupy(ctx, { type: wallObs, x, z, preserveType: true })
              } else {
                ctx.cells[idx(ctx, x, z)] = 0
                setFloorTile(x, z, 'checker')
                secretAlcoveCells.push({ x, z })
              }
            }
          }
        }
      } else if (feat.kind === 'sniper_nest') {
        const sw = Math.max(3, Math.min(4, feat.width ?? 3))
        const sd = 3
        const sx1 = Math.max(2, Math.min(w - sw - 2, anchorCoordX(feat.position) - Math.floor(sw / 2)))
        const sz1 = Math.max(2, Math.min(d - sd - 3, anchorCoordZ(feat.position ?? 'north') - 1))
        const conflict =
          exits.some((e) => e.x >= sx1 - 1 && e.x <= sx1 + sw && e.z >= sz1 - 1 && e.z <= sz1 + sd) ||
          partySpawns.some((sp) => sp.x >= sx1 - 1 && sp.x <= sx1 + sw && sp.z >= sz1 - 1 && sp.z <= sz1 + sd)
        if (!conflict) {
          const nestMat = asFloorKind(feat.surface, theme === 'forest' || theme === 'village' ? 'wood' : 'stone')
          for (let z = sz1; z < sz1 + sd; z++) {
            for (let x = sx1; x < sx1 + sw; x++) {
              if (heights[z * w + x] === -2) continue
              clearCell(ctx, x, z)
              heights[z * w + x] = 2
              setFloorTile(x, z, nestMat)
            }
          }
          const stairX = sx1 + Math.floor(sw / 2)
          const stairZ = sz1 - 1
          if (inBounds(ctx, stairX, stairZ) && heights[stairZ * w + stairX] !== -2) {
            clearCell(ctx, stairX, stairZ)
            heights[stairZ * w + stairX] = 1
            occupy(ctx, { type: 'stairs', x: stairX, z: stairZ, rot: 0, preserveType: true })
          }
          const stepDownZ = sz1 - 2
          if (inBounds(ctx, stairX, stepDownZ) && heights[stepDownZ * w + stairX] !== -2) {
            clearCell(ctx, stairX, stepDownZ)
            heights[stepDownZ * w + stairX] = 0
            occupy(ctx, { type: 'stairs', x: stairX, z: stepDownZ, rot: 0, preserveType: true })
          }
          // Keep South approach stair option too so AI/players can climb from south
          const southStairZ = sz1 + sd
          if (inBounds(ctx, stairX, southStairZ) && heights[southStairZ * w + stairX] !== -2) {
            clearCell(ctx, stairX, southStairZ)
            heights[southStairZ * w + stairX] = 1
            occupy(ctx, { type: 'stairs', x: stairX, z: southStairZ, rot: 0, preserveType: true })
          }
          const southBaseZ = sz1 + sd + 1
          if (inBounds(ctx, stairX, southBaseZ) && heights[southBaseZ * w + stairX] !== -2) {
            clearCell(ctx, stairX, southBaseZ)
            heights[southBaseZ * w + stairX] = 0
            occupy(ctx, { type: 'stairs', x: stairX, z: southBaseZ, rot: 0, preserveType: true })
          }
          // Front parapet cover along the corners of the southern lip leaving stair lane clear
          const coverObs: ObstacleType =
            theme === 'cyberpunk' ? 'energy_barrier' : theme === 'city' ? 'concrete_barrier' : 'barricade'
          if (sw >= 3) {
            for (const cxCover of [sx1, sx1 + sw - 1]) {
              if (cxCover !== stairX && ctx.cells[idx(ctx, cxCover, sz1 + sd - 1)] === 0) {
                occupy(ctx, { type: coverObs, x: cxCover, z: sz1 + sd - 1, rot: 0, preserveType: true })
              }
            }
          }
        }
      } else if (feat.kind === 'collapsed_breach') {
        const bz = Math.max(3, Math.min(d - 4, anchorCoordZ(feat.position ?? 'center')))
        const midX = Math.floor(w / 2)
        const wallObs: ObstacleType = THEME_ALLOWED_OBSTACLES[theme]?.includes('wall')
          ? 'wall'
          : toThematicObstacle(theme, 'rock', rng)
        for (let x = 2; x < w - 2; x++) {
          if (heights[bz * w + x] < 0 || isProtectedTile(x, bz)) continue
          const distCenter = Math.abs(x - midX)
          if (distCenter <= 1) {
            // Breached central chokepoint strewn with rubble difficult terrain
            clearCell(ctx, x, bz)
            setFloorTile(x, bz, 'cobble')
            if (distCenter === 1 && !partySpawns.some((sp) => Math.hypot(sp.x - x, sp.z - bz) <= 2)) {
              occupy(ctx, { type: 'rubble', x, z: bz, preserveType: true })
            }
          } else if (distCenter >= 2 && distCenter <= 5) {
            if (ctx.cells[idx(ctx, x, bz)] === 0 && !exits.some((e) => Math.hypot(e.x - x, e.z - bz) <= 1)) {
              occupy(ctx, { type: distCenter === 2 ? 'barricade' : wallObs, x, z: bz, rot: 0, preserveType: true })
            }
          }
        }
      } else if (feat.kind === 'camp_perimeter') {
        const midX = anchorCoordX(feat.position ?? 'center')
        const midZ = anchorCoordZ(feat.position ?? 'center')
        const campMat = asFloorKind(feat.surface, 'cobble')
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            const x = midX + dx
            const z = midZ + dz
            if (!inBounds(ctx, x, z) || heights[z * w + x] < 0) continue
            if (Math.hypot(dx, dz) <= 3.2) {
              clearCell(ctx, x, z)
              ctx.cells[idx(ctx, x, z)] = 0
              heights[z * w + x] = 0
              setFloorTile(x, z, campMat)
            }
          }
        }
        if (inBounds(ctx, midX, midZ) && !isProtectedTile(midX, midZ)) {
          occupy(ctx, { type: 'brazier_pedestal', x: midX, z: midZ, preserveType: true })
        }
        const tentObs: ObstacleType = THEME_ALLOWED_OBSTACLES[theme]?.includes('camp_tent_pavilion')
          ? 'camp_tent_pavilion'
          : THEME_ALLOWED_OBSTACLES[theme]?.includes('tent')
            ? 'tent'
            : 'barricade'
        for (const [ox, oz, rot] of [
          [-3, -2, 90],
          [3, -2, 270],
          [0, -3, 0],
        ] as Array<[number, number, number]>) {
          const tx = midX + ox
          const tz = midZ + oz
          if (inBounds(ctx, tx, tz) && heights[tz * w + tx] >= 0 && ctx.cells[idx(ctx, tx, tz)] === 0 && !isProtectedTile(tx, tz)) {
            occupy(ctx, { type: ox === 0 ? tentObs : 'barricade', x: tx, z: tz, rot, preserveType: true })
          }
        }
      }
    }
  }

  // ── 3a2. Architectural Composer Directives (spec.waterway & spec.verticality) ──
  const primaryWaterLayouts = ['sewer_canal', 'cistern_hub', 'tiered_aqueduct', 'dockside_pier', 'bridge_crossing']
  if (spec.waterway && spec.waterway !== 'none' && !primaryWaterLayouts.includes(spec.layout) && theme !== 'ocean' && theme !== 'space' && theme !== 'sky') {
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const isProtectedDir = (x: number, z: number) =>
      x <= 1 || x >= w - 2 || z <= 1 || z >= d - 2 ||
      exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1) ||
      partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)
    if (spec.waterway === 'flooded_basin') {
      for (let z = Math.max(3, midZ - 2); z <= Math.min(d - 4, midZ + 2); z++) {
        for (let x = Math.max(3, midX - 3); x <= Math.min(w - 4, midX + 3); x++) {
          if (heights[z * w + x] >= 0 && !isProtectedDir(x, z) && ctx.cells[z * w + x] === 0 && Math.abs(x - midX) + Math.abs(z - midZ) <= 4) {
            heights[z * w + x] = -1
            surfaces.push({ x, z, type: 'water' })
          }
        }
      }
    } else {
      const bridgeRow1 = Math.max(3, Math.floor(d * 0.34))
      const bridgeRow2 = Math.min(d - 4, Math.floor(d * 0.68))
      for (let z = 2; z < d - 2; z++) {
        const offset = spec.waterway === 'winding_canal' ? Math.round(Math.sin((z / Math.max(1, d - 3)) * Math.PI * 2) * 2) : 0
        const cols = spec.waterway === 'forked_canal' && z < midZ ? [Math.max(3, midX - 3), Math.min(w - 4, midX + 3)] : [midX + offset - 1, midX + offset]
        for (const cx of cols) {
          if (!inBounds(ctx, cx, z) || heights[z * w + cx] === -2 || isProtectedDir(cx, z)) continue
          if (z === bridgeRow1 || z === bridgeRow2) {
            heights[z * w + cx] = 0
            clearCell(ctx, cx, z)
            setFloorTile(cx, z, 'wood')
          } else {
            clearCell(ctx, cx, z)
            heights[z * w + cx] = -1
            surfaces.push({ x: cx, z, type: 'water' })
          }
        }
      }
    }
  }
  if (spec.verticality && spec.verticality !== 'flat' && !['cistern_hub', 'sunken_arena', 'tiered_aqueduct', 'split_level', 'dockside_pier'].includes(spec.layout) && theme !== 'ocean' && theme !== 'space' && theme !== 'sky') {
    const midX = Math.floor(w / 2)
    const midZ = Math.floor(d / 2)
    const isProtectedVert = (x: number, z: number) =>
      x <= 1 || x >= w - 2 || z <= 1 || z >= d - 2 ||
      exits.some((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.z - z) <= 1) ||
      partySpawns.some((sp) => Math.abs(sp.x - x) <= 1 && Math.abs(sp.z - z) <= 1)
    if (spec.verticality === 'raised_catwalks') {
      for (let z = 3; z < d - 3; z++) {
        for (const cx of [2, 3, w - 4, w - 3]) {
          if (inBounds(ctx, cx, z) && heights[z * w + cx] === 0 && !isProtectedVert(cx, z) && ctx.cells[z * w + cx] === 0) {
            heights[z * w + cx] = 1
          }
        }
      }
      if (inBounds(ctx, 4, midZ) && ctx.cells[midZ * w + 4] === 0) occupy(ctx, { type: 'stairs', x: 4, z: midZ, rot: 270 })
      if (inBounds(ctx, w - 5, midZ) && ctx.cells[midZ * w + (w - 5)] === 0) occupy(ctx, { type: 'stairs', x: w - 5, z: midZ, rot: 90 })
    } else if (spec.verticality === 'tiered_terraces') {
      const cutZ = Math.max(3, Math.floor(d * 0.28))
      for (let z = 2; z <= cutZ; z++) {
        for (let x = 2; x < w - 2; x++) {
          if (heights[z * w + x] === 0 && !isProtectedVert(x, z) && ctx.cells[z * w + x] === 0) heights[z * w + x] = 1
        }
      }
      if (inBounds(ctx, midX, cutZ + 1) && ctx.cells[(cutZ + 1) * w + midX] === 0) occupy(ctx, { type: 'stairs', x: midX, z: cutZ + 1, rot: 0 })
    } else if (spec.verticality === 'sunken_center') {
      for (let z = Math.max(3, midZ - 2); z <= Math.min(d - 4, midZ + 2); z++) {
        for (let x = Math.max(3, midX - 2); x <= Math.min(w - 4, midX + 2); x++) {
          if (heights[z * w + x] === 0 && !isProtectedVert(x, z) && ctx.cells[z * w + x] === 0) heights[z * w + x] = -1
        }
      }
    }
  }

  // ── 3b. Walkable Multi-Tile Structures Inside Environments ("Building-in-Map" / "Dungeon-in-Forest") ──
  // Players can walk all around the exterior terrain AND step through open archways onto distinct interior floors.
  const canBuildWalkableStructures =
    theme !== 'ocean' &&
    theme !== 'space' &&
    theme !== 'sky' &&
    !interior &&
    resolvedStructures.length > 0 &&
    ['open', 'crossroads', 'homestead', 'dungeon_outpost', 'village_square', 'oasis_sanctum', 'boulevard', 'compound', 'bridge_crossing'].includes(spec.layout)

  if (canBuildWalkableStructures) {
    const placedRects: Array<{ x1: number; z1: number; x2: number; z2: number }> = []
    const exitAndSpawnCheck = (x1: number, z1: number, x2: number, z2: number): boolean => {
      for (const p of [...exits, ...partySpawns]) {
        if (p.x >= x1 - 1 && p.x <= x2 + 1 && p.z >= z1 - 1 && p.z <= z2 + 1) return false
      }
      for (const r of placedRects) {
        if (x1 <= r.x2 + 2 && x2 >= r.x1 - 2 && z1 <= r.z2 + 2 && z2 >= r.z1 - 2) return false
      }
      return true
    }

    for (let sIdx = 0; sIdx < Math.min(3, resolvedStructures.length); sIdx++) {
      const struct = resolvedStructures[sIdx]
      const isSingleLarge = resolvedStructures.length === 1 && w >= 22 && d >= 22
      const isGrandKind =
        struct.kind === 'stone_dungeon' ||
        struct.kind === 'tavern_inn' ||
        struct.kind === 'temple_sanctum' ||
        struct.kind === 'ruined_keep'
      const defaultW = isGrandKind ? (isSingleLarge ? 11 : 8) : (isSingleLarge ? 10 : 7)
      const defaultD = isGrandKind ? (isSingleLarge ? 9 : 7) : (isSingleLarge ? 9 : 6)
      const sw = Math.max(6, Math.min(Math.floor(w * (isSingleLarge ? 0.54 : 0.45)), struct.width ?? defaultW))
      const sd = Math.max(6, Math.min(Math.floor(d * (isSingleLarge ? 0.44 : 0.42)), struct.depth ?? defaultD))

      const prefOrder: Array<NonNullable<SceneStructureSpec['placement']>> = [
        struct.placement ?? 'north',
        'northwest',
        'northeast',
        'north',
        'west',
        'east',
        'center',
        'southwest',
        'southeast',
      ]
      let chosenPos: { sx: number; sz: number; placement: NonNullable<SceneStructureSpec['placement']> } | null = null
      for (const pl of prefOrder) {
        let sx = Math.floor((w - sw) / 2)
        let sz = 2
        if (pl === 'northwest') {
          sx = 2
          sz = 2
        } else if (pl === 'northeast') {
          sx = w - sw - 2
          sz = 2
        } else if (pl === 'north') {
          sx = Math.floor((w - sw) / 2)
          sz = 2
        } else if (pl === 'west') {
          sx = 2
          sz = Math.max(2, Math.floor((d - sd) * 0.36))
        } else if (pl === 'east') {
          sx = w - sw - 2
          sz = Math.max(2, Math.floor((d - sd) * 0.36))
        } else if (pl === 'center') {
          sx = Math.floor((w - sw) / 2)
          sz = Math.max(3, Math.floor((d - sd) * 0.32))
        } else if (pl === 'southwest') {
          sx = 2
          sz = Math.max(3, d - sd - 6)
        } else if (pl === 'southeast') {
          sx = w - sw - 2
          sz = Math.max(3, d - sd - 6)
        } else if (pl === 'south') {
          sx = Math.floor((w - sw) / 2)
          sz = Math.max(3, d - sd - 6)
        }
        sx = Math.max(2, Math.min(w - sw - 2, sx))
        sz = Math.max(2, Math.min(d - sd - 5, sz))
        if (exitAndSpawnCheck(sx, sz, sx + sw - 1, sz + sd - 1)) {
          chosenPos = { sx, sz, placement: pl }
          break
        }
      }
      if (!chosenPos) continue

      const { sx, sz } = chosenPos
      placedRects.push({ x1: sx, z1: sz, x2: sx + sw - 1, z2: sz + sd - 1 })

      // 1. Clear obstacles & flatten terrain across building footprint + 1-tile walkable exterior apron
      for (let z = Math.max(1, sz - 1); z <= Math.min(d - 2, sz + sd); z++) {
        for (let x = Math.max(1, sx - 1); x <= Math.min(w - 2, sx + sw); x++) {
          clearCell(ctx, x, z)
          const isApron = x === sx - 1 || x === sx + sw || z === sz - 1 || z === sz + sd
          ctx.cells[idx(ctx, x, z)] = isApron ? 2 : 0
          heights[z * w + x] = 0
          for (let si = surfaces.length - 1; si >= 0; si--) {
            if (surfaces[si].x === x && surfaces[si].z === z) surfaces.splice(si, 1)
          }
        }
      }

      // 2. Determine doorway side facing the center / party
      const doorSide: 'north' | 'south' | 'east' | 'west' =
        struct.doorSide ??
        (sx + sw <= Math.floor(w * 0.42) && sz >= 5
          ? 'east'
          : sx >= Math.ceil(w * 0.58) && sz >= 5
            ? 'west'
            : 'south')

      const doorCells: GridPoint[] = []
      const porchCells: GridPoint[] = []
      if (doorSide === 'south') {
        const dx = sx + Math.floor((sw - 2) / 2)
        doorCells.push({ x: dx, z: sz + sd - 1 }, { x: dx + 1, z: sz + sd - 1 })
        porchCells.push({ x: dx, z: sz + sd }, { x: dx + 1, z: sz + sd }, { x: dx, z: sz + sd + 1 }, { x: dx + 1, z: sz + sd + 1 })
      } else if (doorSide === 'north') {
        const dx = sx + Math.floor((sw - 2) / 2)
        doorCells.push({ x: dx, z: sz }, { x: dx + 1, z: sz })
        porchCells.push({ x: dx, z: sz - 1 }, { x: dx + 1, z: sz - 1 })
      } else if (doorSide === 'east') {
        const dz = sz + Math.floor((sd - 2) / 2)
        doorCells.push({ x: sx + sw - 1, z: dz }, { x: sx + sw - 1, z: dz + 1 })
        porchCells.push({ x: sx + sw, z: dz }, { x: sx + sw, z: dz + 1 }, { x: sx + sw + 1, z: dz }, { x: sx + sw + 1, z: dz + 1 })
      } else {
        const dz = sz + Math.floor((sd - 2) / 2)
        doorCells.push({ x: sx, z: dz }, { x: sx, z: dz + 1 })
        porchCells.push({ x: sx - 1, z: dz }, { x: sx - 1, z: dz + 1 }, { x: sx - 2, z: dz }, { x: sx - 2, z: dz + 1 })
      }
      const doorKeySet = new Set(doorCells.map((c) => `${c.x},${c.z}`))

      // 3. Determine architectural wall style & interior floor materials
      let wallStyle: WallStyle = 'timber'
      let baseFloor: FloorMaterialKind = 'wood'
      let innerFloor: FloorMaterialKind = 'carpet'
      let porchFloor: FloorMaterialKind = 'cobble'

      switch (struct.kind) {
        case 'cottage':
        case 'tavern_inn':
          wallStyle = 'timber'
          baseFloor = 'wood'
          innerFloor = 'carpet'
          porchFloor = 'cobble'
          break
        case 'barn':
          wallStyle = 'timber'
          baseFloor = 'wood'
          innerFloor = 'cobble'
          porchFloor = 'cobble'
          break
        case 'smithy_shop':
          wallStyle = 'brick'
          baseFloor = 'cobble'
          innerFloor = 'stone'
          porchFloor = 'cobble'
          break
        case 'guard_barracks':
          wallStyle = 'stone'
          baseFloor = 'stone'
          innerFloor = 'wood'
          porchFloor = 'cobble'
          break
        case 'stone_dungeon':
          wallStyle = theme === 'volcano' || theme === 'abyssal' ? 'obsidian' : 'stone'
          baseFloor = 'stone'
          innerFloor = 'checker'
          porchFloor = 'stone'
          break
        case 'ruined_keep':
          wallStyle = 'stone'
          baseFloor = 'cobble'
          innerFloor = 'stone'
          porchFloor = 'cobble'
          break
        case 'temple_sanctum':
          wallStyle = theme === 'desert' ? 'sandstone' : 'marble'
          baseFloor = theme === 'desert' ? 'sandstone' : 'marble'
          innerFloor = 'checker'
          porchFloor = theme === 'desert' ? 'sandstone' : 'marble'
          break
        case 'tech_bunker':
          wallStyle = 'metal'
          baseFloor = 'metal'
          innerFloor = 'checker'
          porchFloor = 'metal'
          break
        case 'wizard_tower':
          wallStyle = 'stone'
          baseFloor = 'stone'
          innerFloor = 'checker'
          porchFloor = 'cobble'
          break
        case 'watchtower_post':
          wallStyle = 'stone'
          baseFloor = 'cobble'
          innerFloor = 'wood'
          porchFloor = 'cobble'
          break
        case 'market_bazaar':
          wallStyle = 'timber'
          baseFloor = 'cobble'
          innerFloor = 'carpet'
          porchFloor = 'cobble'
          break
      }

      // 4. Lay 100% architectural interior floor tiles, two distinct room carpets/inlays, & exterior porch stepping stones
      const hasMultiRoom = sw >= 8 && sd >= 8
      const splitHorizontal = doorSide === 'south' || doorSide === 'north'
      const divZ = hasMultiRoom && splitHorizontal ? sz + Math.floor(sd * 0.46) : -1
      const divX = hasMultiRoom && !splitHorizontal ? sx + Math.floor(sw * 0.48) : -1
      const backRoomFloor: FloorMaterialKind = innerFloor
      const frontRoomFloor: FloorMaterialKind =
        struct.kind === 'temple_sanctum' || struct.kind === 'cottage' || struct.kind === 'tavern_inn' ? 'carpet' : innerFloor

      for (let z = sz; z < sz + sd; z++) {
        for (let x = sx; x < sx + sw; x++) {
          if (hasMultiRoom && splitHorizontal) {
            const inBackRug =
              x >= sx + 2 && x <= sx + sw - 3 && z >= sz + 2 && z <= divZ - 1
            const inFrontRug =
              x >= sx + 2 && x <= sx + sw - 3 && z >= divZ + 1 && z <= sz + sd - 3
            setFloorTile(x, z, inBackRug ? backRoomFloor : inFrontRug ? frontRoomFloor : baseFloor)
          } else if (hasMultiRoom && !splitHorizontal) {
            const inBackRug =
              x >= sx + 2 && x <= divX - 1 && z >= sz + 2 && z <= sz + sd - 3
            const inFrontRug =
              x >= divX + 1 && x <= sx + sw - 3 && z >= sz + 2 && z <= sz + sd - 3
            setFloorTile(x, z, inBackRug ? backRoomFloor : inFrontRug ? frontRoomFloor : baseFloor)
          } else {
            const isCenterRug = x >= sx + 2 && x <= sx + sw - 3 && z >= sz + 2 && z <= sz + sd - 3
            setFloorTile(x, z, isCenterRug ? innerFloor : baseFloor)
          }
        }
      }
      for (const pc of porchCells) {
        if (inBounds(ctx, pc.x, pc.z)) {
          clearCell(ctx, pc.x, pc.z)
          ctx.cells[idx(ctx, pc.x, pc.z)] = 2
          heights[pc.z * w + pc.x] = 0
          setFloorTile(pc.x, pc.z, porchFloor)
        }
      }

      // 5. Build structure perimeter walls + optional interior room partition wall with doorway archways
      const structWallCells: GridPoint[] = []
      for (let x = sx; x < sx + sw; x++) {
        if (!doorKeySet.has(`${x},${sz}`)) structWallCells.push({ x, z: sz })
        if (!doorKeySet.has(`${x},${sz + sd - 1}`)) structWallCells.push({ x, z: sz + sd - 1 })
      }
      for (let z = sz + 1; z < sz + sd - 1; z++) {
        if (!doorKeySet.has(`${sx},${z}`)) structWallCells.push({ x: sx, z })
        if (!doorKeySet.has(`${sx + sw - 1},${z}`)) structWallCells.push({ x: sx + sw - 1, z })
      }

      const innerDoorCells: GridPoint[] = []
      if (hasMultiRoom && splitHorizontal && divZ > sz + 1 && divZ < sz + sd - 2) {
        const innerDoorX1 = sx + Math.floor((sw - 2) / 2)
        const innerDoorX2 = innerDoorX1 + 1
        innerDoorCells.push({ x: innerDoorX1, z: divZ }, { x: innerDoorX2, z: divZ })
        for (let x = sx + 1; x < sx + sw - 1; x++) {
          if (x !== innerDoorX1 && x !== innerDoorX2) {
            structWallCells.push({ x, z: divZ })
          }
        }
      } else if (hasMultiRoom && !splitHorizontal && divX > sx + 1 && divX < sx + sw - 2) {
        const innerDoorZ1 = sz + Math.floor((sd - 2) / 2)
        const innerDoorZ2 = innerDoorZ1 + 1
        innerDoorCells.push({ x: divX, z: innerDoorZ1 }, { x: divX, z: innerDoorZ2 })
        for (let z = sz + 1; z < sz + sd - 1; z++) {
          if (z !== innerDoorZ1 && z !== innerDoorZ2) {
            structWallCells.push({ x: divX, z })
          }
        }
      }

      // Merge straight wall runs for this structure while preserving wallStyle & preserveType
      const wallSet = new Set(structWallCells.map((c) => `${c.x},${c.z}`))
      const usedWall = new Set<string>()
      for (const c of structWallCells) {
        const k = `${c.x},${c.z}`
        if (usedWall.has(k)) continue
        let len = 1
        while (wallSet.has(`${c.x + len},${c.z}`) && !usedWall.has(`${c.x + len},${c.z}`)) len++
        if (len > 1) {
          for (let i = 0; i < len; i++) {
            usedWall.add(`${c.x + i},${c.z}`)
            protectedWallCells.add(idx(ctx, c.x + i, c.z))
          }
          occupy(ctx, { type: 'wall', x: c.x, z: c.z, w: len, d: 1, h: 1.55, wallStyle, preserveType: true })
          continue
        }
        let dl = 1
        while (wallSet.has(`${c.x},${c.z + dl}`) && !usedWall.has(`${c.x},${c.z + dl}`)) dl++
        for (let i = 0; i < dl; i++) {
          usedWall.add(`${c.x},${c.z + i}`)
          protectedWallCells.add(idx(ctx, c.x, c.z + i))
        }
        occupy(ctx, { type: 'wall', x: c.x, z: c.z, w: 1, d: dl, h: 1.55, wallStyle, preserveType: true })
      }

      // Place walkable doorway archways for exterior entrance and interior room partition (matching wall height for seamless doorways)
      if (doorSide === 'south' || doorSide === 'north') {
        ctx.obstacles.push({
          type: 'archway',
          x: doorCells[0].x,
          z: doorCells[0].z,
          w: 2,
          d: 1,
          h: 1.55,
          rot: 0,
          wallStyle,
          preserveType: true,
        })
      } else {
        ctx.obstacles.push({
          type: 'archway',
          x: doorCells[0].x,
          z: doorCells[0].z,
          w: 1,
          d: 2,
          h: 1.55,
          rot: 90,
          wallStyle,
          preserveType: true,
        })
      }
      if (innerDoorCells.length === 2) {
        if (splitHorizontal) {
          ctx.obstacles.push({
            type: 'archway',
            x: innerDoorCells[0].x,
            z: innerDoorCells[0].z,
            w: 2,
            d: 1,
            h: 1.55,
            rot: 0,
            wallStyle,
            preserveType: true,
          })
        } else {
          ctx.obstacles.push({
            type: 'archway',
            x: innerDoorCells[0].x,
            z: innerDoorCells[0].z,
            w: 1,
            d: 2,
            h: 1.55,
            rot: 90,
            wallStyle,
            preserveType: true,
          })
        }
      }
      for (const dc of [...doorCells, ...innerDoorCells]) {
        ctx.cells[idx(ctx, dc.x, dc.z)] = 2
        // Reserve interior threshold tiles right next to doorways so furniture never blocks movement between rooms
        for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          const nx = dc.x + dx
          const nz = dc.z + dz
          if (nx > sx && nx < sx + sw - 1 && nz > sz && nz < sz + sd - 1 && ctx.cells[idx(ctx, nx, nz)] === 0) {
            ctx.cells[idx(ctx, nx, nz)] = 2
          }
        }
      }

      // 6. Furnish interior with curated multi-room thematic furniture & warm interior lighting
      const WIDE_FURNITURE = new Set<ObstacleType>([
        'table',
        'sarcophagus',
        'bar_counter',
        'bed',
        'planning_map_table',
        'pew_bench',
        'prison_bars',
      ])
      const placeInteriorProp = (desiredType: ObstacleType, px: number, pz: number, pw = 1, pd = 1, rot = 0) => {
        if (px <= sx || px + pw - 1 >= sx + sw - 1 || pz <= sz || pz + pd - 1 >= sz + sd - 1) return false
        const adjustedDesired: ObstacleType =
          desiredType === 'pillar' && wallStyle === 'timber' ? 'timber_post' : desiredType
        const resolved = resolveThemeSafeObstacle(theme, adjustedDesired, rng)
        if (!resolved) return false
        const effW = WIDE_FURNITURE.has(resolved) ? pw : 1
        const effD = WIDE_FURNITURE.has(resolved) ? pd : 1
        const propH =
          resolved === 'pillar' || resolved === 'timber_post'
            ? 1.55
            : resolved === 'banner_war_standard' || resolved === 'heraldic_banner'
              ? 1.48
              : undefined
        return occupy(ctx, {
          type: resolved,
          x: px,
          z: pz,
          w: effW,
          d: effD,
          rot,
          h: propH,
          wallStyle: resolved === 'pillar' || resolved === 'timber_post' ? wallStyle : undefined,
          preserveType: true,
        })
      }

      const midStructX = sx + Math.floor(sw / 2)
      if (hasMultiRoom && splitHorizontal && divZ > sz + 1) {
        const backZTop = doorSide === 'north' ? divZ + 1 : sz + 1
        const backZBot = doorSide === 'north' ? sz + sd - 2 : divZ - 1
        const frontZTop = doorSide === 'north' ? sz + 1 : divZ + 1
        const frontZBot = doorSide === 'north' ? divZ - 1 : sz + sd - 2
        const backMidZ = Math.floor((backZTop + backZBot) / 2)
        const frontMidZ = Math.floor((frontZTop + frontZBot) / 2)

        if (struct.kind === 'temple_sanctum') {
          // Coastal Villa / Sanctum Backroom (Study & Ledger Desk) + Front Reception Hall
          placeInteriorProp('bookshelf', sx + 1, backZTop, 1, 1, 90)
          placeInteriorProp('bookshelf', sx + 2, backZTop, 1, 1, 0)
          placeInteriorProp('royal_throne', midStructX, backZTop, 1, 1, doorSide === 'north' ? 180 : 0)
          placeInteriorProp('bookshelf', sx + sw - 2, backZTop, 1, 1, 270)
          placeInteriorProp('study_desk', sx + 1, backMidZ, 1, 1, 90)
          placeInteriorProp('potion_rack', sx + sw - 3, backZTop, 1, 1, 0)
          placeInteriorProp('alchemist_workbench', sx + sw - 2, backMidZ, 1, 1, 270)
          placeInteriorProp('treasure_hoard', sx + sw - 2, backZBot, 1, 1, 0)
          placeInteriorProp('brazier_pedestal', sx + 1, backZBot)

          // Front Hall
          placeInteriorProp('pillar', sx + 1, frontZTop)
          placeInteriorProp('pillar', sx + sw - 2, frontZTop)
          placeInteriorProp('table', sx + 1, frontMidZ, 2, 1, 0)
          placeInteriorProp('pew_bench', midStructX, frontMidZ, 2, 1, 0)
          placeInteriorProp('weapon_rack', sx + sw - 2, frontMidZ, 1, 1, 270)
          placeInteriorProp('brazier_pedestal', sx + 1, frontZBot)
          placeInteriorProp('barrel', sx + sw - 3, frontZBot)
          placeInteriorProp('crate', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.85, color: '#fde047', intensity: 6.5, kind: 'fire' },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.85, color: '#ff9e44', intensity: 6.5, kind: 'fire' }
          )
        } else if (struct.kind === 'cottage') {
          // Back Bedroom & Private Study + Front Hearth Living Hall
          placeInteriorProp('bed', sx + 1, backZTop, 2, 1, 0)
          placeInteriorProp('wardrobe', sx + sw - 2, backZTop, 1, 1, 0)
          placeInteriorProp('study_desk', sx + 1, backMidZ, 1, 1, 90)
          placeInteriorProp('potion_rack', sx + sw - 2, backMidZ, 1, 1, 270)
          placeInteriorProp('bookshelf', sx + 2, backZBot, 1, 1, 0)
          placeInteriorProp('treasure_hoard', sx + sw - 2, backZBot)

          placeInteriorProp('hearth_oven', sx + 1, frontZTop, 1, 1, 0)
          placeInteriorProp('timber_post', sx + sw - 2, frontZTop)
          placeInteriorProp('table', sx + 1, frontMidZ, 2, 1, 0)
          placeInteriorProp('pew_bench', sx + sw - 3, frontMidZ, 2, 1, 0)
          placeInteriorProp('barrel', sx + 1, frontZBot)
          placeInteriorProp('crate', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.75, color: '#ff9a3c', intensity: 7, kind: 'fire' },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.75, color: '#ff9e44', intensity: 6.5, kind: 'fire' }
          )
        } else if (struct.kind === 'tavern_inn') {
          // Back Wine Cellar & Innkeeper Quarters + Front Taproom with Bar Counter
          placeInteriorProp('wine_rack', sx + 1, backZTop, 1, 1, 0)
          placeInteriorProp('wine_rack', sx + 2, backZTop, 1, 1, 0)
          placeInteriorProp('bed', sx + sw - 3, backZTop, 2, 1, 0)
          placeInteriorProp('study_desk', sx + 1, backMidZ, 1, 1, 90)
          placeInteriorProp('barrel', sx + 1, backZBot)
          placeInteriorProp('treasure_hoard', sx + sw - 2, backZBot)

          placeInteriorProp('hearth_oven', sx + 1, frontZTop, 1, 1, 0)
          placeInteriorProp('bar_counter', midStructX, frontZTop, 2, 1, 0)
          placeInteriorProp('weapon_rack', sx + sw - 2, frontZTop, 1, 1, 270)
          placeInteriorProp('table', sx + 1, frontMidZ, 2, 1, 0)
          placeInteriorProp('pew_bench', sx + sw - 3, frontMidZ, 2, 1, 0)
          placeInteriorProp('barrel', sx + 1, frontZBot)
          placeInteriorProp('crate', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.75, color: '#ff9a3c', intensity: 7, kind: 'fire' },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.75, color: '#ff9e44', intensity: 6.5, kind: 'fire' }
          )
        } else if (struct.kind === 'stone_dungeon' || struct.kind === 'ruined_keep') {
          placeInteriorProp('pillar', sx + 1, backZTop)
          placeInteriorProp('pillar', sx + sw - 2, backZTop)
          placeInteriorProp(theme === 'glacier' ? 'ice_throne' : theme === 'volcano' || theme === 'abyssal' ? 'obsidian_spire' : 'sarcophagus', midStructX - (theme === 'glacier' || theme === 'volcano' || theme === 'abyssal' ? 0 : 1), backZTop, theme === 'glacier' || theme === 'volcano' || theme === 'abyssal' ? 1 : 2, 1, 0)
          placeInteriorProp('bookshelf', sx + 1, backMidZ, 1, 1, 90)
          placeInteriorProp('prison_bars', sx + sw - 2, backMidZ, 1, 1, 270)
          placeInteriorProp('gothic_candelabra', sx + sw - 2, backZBot)
          placeInteriorProp('planning_map_table', sx + 1, frontMidZ, 2, 1, 0)
          placeInteriorProp('suit_of_armor', sx + 1, frontZTop, 1, 1, 0)
          placeInteriorProp('weapon_rack', sx + sw - 2, frontZTop, 1, 1, 270)
          placeInteriorProp('brazier_pedestal', sx + 1, frontZBot)
          placeInteriorProp('crate', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.8, color: theme === 'volcano' || theme === 'abyssal' ? '#f97316' : '#60a5fa', intensity: 6.5, kind: 'magic', pulse: true },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.75, color: '#ff9a3c', intensity: 6, kind: 'fire' }
          )
        } else if (struct.kind === 'wizard_tower') {
          placeInteriorProp('arcane_circle', midStructX, backMidZ, 1, 1, 0)
          placeInteriorProp('alchemist_workbench', sx + 1, backZTop, 1, 1, 0)
          placeInteriorProp('potion_rack', sx + 2, backZTop, 1, 1, 0)
          placeInteriorProp('bookshelf', sx + sw - 2, backZTop, 1, 1, 270)
          placeInteriorProp('bookshelf', sx + 1, backZBot, 1, 1, 90)
          placeInteriorProp('altar_lectern', sx + sw - 2, backMidZ, 1, 1, 270)
          placeInteriorProp('crystal', sx + sw - 2, backZBot)
          placeInteriorProp('study_desk', sx + 1, frontMidZ, 1, 1, 90)
          placeInteriorProp('wine_rack', sx + sw - 2, frontMidZ, 1, 1, 270)
          placeInteriorProp('brazier_pedestal', sx + sw - 2, frontZTop)
          placeInteriorProp('crate', sx + 1, frontZBot)
          placeInteriorProp('barrel', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.9, color: '#a855f7', intensity: 7, kind: 'magic', pulse: true },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.75, color: '#f59e0b', intensity: 5.5, kind: 'torch' }
          )
        } else if (struct.kind === 'tech_bunker') {
          placeInteriorProp('holo_command_table', midStructX, backMidZ, 1, 1, 0)
          placeInteriorProp('sci_fi_console', sx + 1, backZTop, 1, 1, 0)
          placeInteriorProp('server_mainframe', sx + sw - 2, backZTop, 1, 1, 270)
          placeInteriorProp('med_pod', sx + 1, backZBot)
          placeInteriorProp('cyber_kiosk', sx + sw - 2, backZBot)
          placeInteriorProp('conduit_pipe', sx + 1, frontMidZ)
          placeInteriorProp('crate', sx + sw - 2, frontMidZ)
          placeInteriorProp('conduit_pipe', sx + 1, frontZBot)
          placeInteriorProp('barrel', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.7, color: '#38bdf8', intensity: 6.5, kind: 'magic', pulse: true },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.7, color: '#22d3ee', intensity: 5.5, kind: 'magic' }
          )
        } else if (struct.kind === 'smithy_shop') {
          placeInteriorProp('hearth_oven', sx + 1, backZTop, 1, 1, 0)
          placeInteriorProp('blacksmith_anvil', midStructX, backMidZ, 1, 1, 0)
          placeInteriorProp('weapon_rack', sx + sw - 2, backZTop, 1, 1, 270)
          placeInteriorProp('table', sx + 1, backMidZ, 2, 1, 0)
          placeInteriorProp('bookshelf', sx + sw - 2, backZBot, 1, 1, 270)
          placeInteriorProp('suit_of_armor', sx + 1, frontZTop, 1, 1, 0)
          placeInteriorProp('table', sx + sw - 3, frontMidZ, 2, 1, 0)
          placeInteriorProp('barrel', sx + 1, frontZBot)
          placeInteriorProp('crate', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.7, color: '#fb923c', intensity: 6.5, kind: 'fire' },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.7, color: '#f59e0b', intensity: 6, kind: 'torch' }
          )
        } else if (struct.kind === 'guard_barracks' || struct.kind === 'watchtower_post') {
          placeInteriorProp(struct.kind === 'watchtower_post' ? 'ballista_turret' : 'bed', sx + 1, backZTop, struct.kind === 'watchtower_post' ? 1 : 2, 1, 0)
          placeInteriorProp('weapon_rack', sx + sw - 2, backZTop, 1, 1, 270)
          placeInteriorProp('banner_war_standard', midStructX, backZTop, 1, 1, 0)
          placeInteriorProp('planning_map_table', sx + 1, backMidZ, 2, 1, 0)
          placeInteriorProp('wardrobe', sx + sw - 2, backZBot, 1, 1, 270)
          placeInteriorProp('training_dummy', sx + 1, frontZTop, 1, 1, 0)
          placeInteriorProp('prison_bars', sx + sw - 2, frontZTop, 1, 1, 270)
          placeInteriorProp('table', sx + sw - 3, frontMidZ, 2, 1, 0)
          placeInteriorProp('barrel', sx + 1, frontZBot)
          placeInteriorProp('crate', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.7, color: '#fb923c', intensity: 6.5, kind: 'fire' },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.7, color: '#f59e0b', intensity: 6, kind: 'torch' }
          )
        } else {
          // Barn / Market Bazaar multi-room layout
          placeInteriorProp(struct.kind === 'market_bazaar' ? 'market_stall' : 'hay_bale', sx + 1, backZTop, 1, 1, 90)
          placeInteriorProp(struct.kind === 'market_bazaar' ? 'treasure_hoard' : 'water_trough', midStructX, backZTop, 1, 1, 0)
          placeInteriorProp(struct.kind === 'market_bazaar' ? 'wine_rack' : 'hay_bale', sx + sw - 2, backZTop, 1, 1, 270)
          placeInteriorProp(struct.kind === 'market_bazaar' ? 'bar_counter' : 'table', sx + 1, backMidZ, 2, 1, 0)
          placeInteriorProp('bookshelf', sx + sw - 2, backZBot, 1, 1, 270)
          placeInteriorProp('table', sx + sw - 3, frontMidZ, 2, 1, 0)
          placeInteriorProp('barrel', sx + 1, frontZBot)
          placeInteriorProp('crate', sx + sw - 2, frontZBot)
          structureLights.push(
            { x: sx + sw / 2, z: (backZTop + backZBot) / 2, y: 1.75, color: '#fbbf24', intensity: 6.5, kind: 'torch' },
            { x: sx + sw / 2, z: (frontZTop + frontZBot) / 2, y: 1.75, color: '#ff9e44', intensity: 6, kind: 'fire' }
          )
        }
      } else if (struct.kind === 'cottage') {
        placeInteriorProp('hearth_oven', sx + 1, sz + 1, 1, 1, 0)
        placeInteriorProp('bed', sx + sw - 3, sz + 1, 2, 1, 0)
        placeInteriorProp('table', sx + Math.floor(sw / 2) - 1, sz + Math.floor(sd / 2) - 1, 2, 1, 0)
        placeInteriorProp('study_desk', sx + 1, sz + sd - 2, 1, 1, 90)
        placeInteriorProp('wardrobe', sx + sw - 2, sz + sd - 2, 1, 1, 270)
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.65, color: '#ff9e44', intensity: 6.5, kind: 'fire' })
      } else if (struct.kind === 'tavern_inn') {
        placeInteriorProp('hearth_oven', sx + 1, sz + 1, 1, 1, 0)
        placeInteriorProp('bar_counter', sx + sw - 3, sz + 1, 2, 1, 0)
        placeInteriorProp('wine_rack', sx + 1, sz + 2, 1, 1, 90)
        placeInteriorProp('barrel', sx + sw - 2, sz + 2)
        placeInteriorProp('table', sx + 1, sz + sd - 2, 2, 1, 0)
        placeInteriorProp('pew_bench', sx + sw - 3, sz + sd - 2, 2, 1, 0)
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.75, color: '#ff9a3c', intensity: 7, kind: 'fire' })
      } else if (struct.kind === 'barn') {
        placeInteriorProp('hay_bale', sx + 1, sz + 1)
        placeInteriorProp('timber_post', sx + 2, sz + 1)
        placeInteriorProp('water_trough', sx + sw - 2, sz + 1)
        placeInteriorProp('barrel', sx + 1, sz + sd - 2)
        placeInteriorProp('crate', sx + sw - 2, sz + sd - 2)
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.65, color: '#fbbf24', intensity: 5.5, kind: 'torch' })
      } else if (struct.kind === 'stone_dungeon' || struct.kind === 'ruined_keep') {
        placeInteriorProp('pillar', sx + 1, sz + 1)
        placeInteriorProp('pillar', sx + sw - 2, sz + 1)
        if (theme === 'glacier') {
          placeInteriorProp('ice_throne', sx + Math.floor(sw / 2), sz + 1)
          placeInteriorProp('frozen_relic', sx + 1, sz + sd - 2)
          placeInteriorProp('frozen_relic', sx + sw - 2, sz + sd - 2)
        } else if (theme === 'volcano' || theme === 'abyssal') {
          placeInteriorProp('obsidian_spire', sx + Math.floor(sw / 2), sz + 1)
          placeInteriorProp('hellfire_pillar', sx + 1, sz + sd - 2)
          placeInteriorProp('hellfire_pillar', sx + sw - 2, sz + sd - 2)
        } else {
          placeInteriorProp('sarcophagus', sx + Math.floor(sw / 2) - 1, sz + 1, 2, 1, 0)
          placeInteriorProp('brazier_pedestal', sx + 1, sz + sd - 2)
          placeInteriorProp('gothic_candelabra', sx + sw - 2, sz + sd - 2)
        }
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.8, color: theme === 'volcano' || theme === 'abyssal' ? '#f97316' : '#60a5fa', intensity: 6.5, kind: 'magic', pulse: true })
        // Exterior dungeon entrance sentinel pillars/braziers
        const sentinelProp: ObstacleType = theme === 'glacier' ? 'frozen_relic' : theme === 'volcano' || theme === 'abyssal' ? 'hellfire_pillar' : 'brazier_pedestal'
        if (doorSide === 'south' && inBounds(ctx, doorCells[0].x - 1, sz + sd)) {
          occupy(ctx, { type: sentinelProp, x: doorCells[0].x - 1, z: sz + sd, preserveType: true })
        }
        if (doorSide === 'south' && inBounds(ctx, doorCells[1].x + 1, sz + sd)) {
          occupy(ctx, { type: sentinelProp, x: doorCells[1].x + 1, z: sz + sd, preserveType: true })
        }
      } else if (struct.kind === 'temple_sanctum') {
        placeInteriorProp('pillar', sx + 1, sz + 1)
        placeInteriorProp('pillar', sx + sw - 2, sz + 1)
        placeInteriorProp('holy_font', sx + Math.floor(sw / 2), sz + 1)
        placeInteriorProp('altar_lectern', sx + 1, sz + sd - 2, 1, 1, 0)
        placeInteriorProp('brazier_pedestal', sx + sw - 2, sz + sd - 2)
        surfaces.push({ x: sx + Math.floor(sw / 2), z: sz + Math.floor(sd / 2), type: 'blessed' })
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.8, color: '#fde047', intensity: 6.5, kind: 'magic' })
      } else if (struct.kind === 'smithy_shop' || struct.kind === 'guard_barracks') {
        placeInteriorProp(struct.kind === 'smithy_shop' ? 'hearth_oven' : 'planning_map_table', sx + 1, sz + 1, 1, 1, 0)
        placeInteriorProp(struct.kind === 'smithy_shop' ? 'blacksmith_anvil' : 'training_dummy', sx + Math.floor(sw / 2), sz + 1, 1, 1, 0)
        placeInteriorProp('weapon_rack', sx + sw - 2, sz + 1, 1, 1, 0)
        placeInteriorProp('table', sx + 1, sz + sd - 2, 2, 1, 0)
        placeInteriorProp('crate', sx + sw - 2, sz + sd - 2)
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.65, color: '#fb923c', intensity: 6, kind: 'fire' })
      } else if (struct.kind === 'tech_bunker') {
        placeInteriorProp('sci_fi_console', sx + Math.floor(sw / 2), sz + 1, 1, 1, 0)
        placeInteriorProp('cyber_kiosk', sx + 1, sz + 1)
        placeInteriorProp('med_pod', sx + sw - 2, sz + 1)
        placeInteriorProp('conduit_pipe', sx + 1, sz + sd - 2)
        placeInteriorProp('conduit_pipe', sx + sw - 2, sz + sd - 2)
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.7, color: '#38bdf8', intensity: 6, kind: 'magic', pulse: true })
      } else if (struct.kind === 'wizard_tower') {
        placeInteriorProp('arcane_circle', sx + Math.floor(sw / 2), sz + Math.floor(sd / 2), 1, 1, 0)
        placeInteriorProp('alchemist_workbench', sx + 1, sz + 1, 1, 1, 0)
        placeInteriorProp('potion_rack', sx + sw - 2, sz + 1, 1, 1, 0)
        placeInteriorProp('study_desk', sx + 1, sz + sd - 2, 1, 1, 90)
        placeInteriorProp('brazier_pedestal', sx + sw - 2, sz + sd - 2)
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.9, color: '#a855f7', intensity: 7, kind: 'magic', pulse: true })
      } else if (struct.kind === 'watchtower_post') {
        placeInteriorProp('ballista_turret', sx + Math.floor(sw / 2), sz + 1, 1, 1, 0)
        placeInteriorProp('weapon_rack', sx + 1, sz + 1, 1, 1, 0)
        placeInteriorProp('banner_war_standard', sx + sw - 2, sz + 1, 1, 1, 0)
        placeInteriorProp('planning_map_table', sx + 1, sz + sd - 2, 2, 1, 0)
        placeInteriorProp('barrel', sx + sw - 2, sz + sd - 2)
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.75, color: '#f59e0b', intensity: 6.5, kind: 'torch' })
      } else if (struct.kind === 'market_bazaar') {
        placeInteriorProp('market_stall', sx + 1, sz + 1, 1, 1, 90)
        placeInteriorProp('treasure_hoard', sx + Math.floor(sw / 2), sz + 1, 1, 1, 0)
        placeInteriorProp('wine_rack', sx + sw - 2, sz + 1, 1, 1, 270)
        placeInteriorProp('barrel', sx + 1, sz + sd - 2)
        placeInteriorProp('crate', sx + sw - 2, sz + sd - 2)
        structureLights.push({ x: sx + sw / 2, z: sz + sd / 2, y: 1.8, color: '#fbbf24', intensity: 6.5, kind: 'torch' })
      }

      // 7. Pastoral Homestead Exterior Yard Details (for plains/village cottages & barns)
      if ((theme === 'plains' || theme === 'village') && sIdx === 0) {
        const siloX = sx + sw + 1 < w - 2 ? sx + sw + 1 : sx - 2
        if (inBounds(ctx, siloX, sz + 1) && ctx.cells[idx(ctx, siloX, sz + 1)] === 0) {
          occupy(ctx, { type: 'grain_silo', x: siloX, z: sz + 1, preserveType: true })
        }
        const millX = sx - 2 >= 2 ? sx - 2 : sx + sw + 1
        if (inBounds(ctx, millX, sz + 2) && ctx.cells[idx(ctx, millX, sz + 2)] === 0) {
          occupy(ctx, { type: 'windmill', x: millX, z: sz + 2, preserveType: true })
        }
        // Low split-rail pasture yard enclosure flanking the homestead front approach
        const fenceZ = sz + sd + 1
        if (fenceZ < d - 4) {
          for (let fx = Math.max(2, sx); fx <= Math.min(w - 3, sx + sw - 1); fx++) {
            if (Math.abs(fx - doorCells[0].x) > 1 && Math.abs(fx - doorCells[1].x) > 1 && ctx.cells[idx(ctx, fx, fenceZ)] === 0) {
              occupy(ctx, { type: 'split_rail_fence', x: fx, z: fenceZ, rot: 0, h: 0.75, preserveType: true })
            }
          }
        }
      }

      // Record all remaining walkable interior tiles of this structure for interactable/enemy/NPC placement
      for (let z = sz + 1; z < sz + sd - 1; z++) {
        for (let x = sx + 1; x < sx + sw - 1; x++) {
          if (ctx.cells[idx(ctx, x, z)] === 0) {
            structureInteriorCells.push({ x, z })
          }
        }
      }
    }
  }

  // ── 3c. Purposeful Outdoor Environmental Vignettes (Plains Harvest Field, Village Market Square, Island Cove, Desert Oasis) ──
  // Skipped when the DM explicitly curates the scene (intentionalProps) so unrequested clutter/farmsteads don't override story composition.
  if (!spec.intentionalProps) {
    if (theme === 'plains' && !interior) {
      // 1. Ensure Windmill + Grain Silo + Water Trough form a cohesive farmstead cluster if not already placed beside a cottage
      if (!ctx.obstacles.some((o) => o.type === 'windmill')) {
        const millX = Math.max(2, Math.floor(w * 0.25))
        const millZ = 3
        if (inBounds(ctx, millX, millZ) && ctx.cells[idx(ctx, millX, millZ)] === 0) {
          occupy(ctx, { type: 'windmill', x: millX, z: millZ, preserveType: true })
        }
        if (inBounds(ctx, millX + 2, millZ) && ctx.cells[idx(ctx, millX + 2, millZ)] === 0) {
          occupy(ctx, { type: 'grain_silo', x: millX + 2, z: millZ, preserveType: true })
        }
      }
      // 2. Cohesive Harvest Crop Field Patch: Scarecrow standing watch over neatly spaced Haystacks, Prairie Cart, and connected pasture fence
      const fieldOnEast = ctx.obstacles.some((o) => o.x < w / 2 && o.z < d / 2 && o.type === 'wall')
      const fx = fieldOnEast ? Math.min(w - 5, Math.floor(w * 0.74)) : Math.max(4, Math.floor(w * 0.26))
      const fz = Math.min(d - 6, Math.max(5, Math.floor(d * 0.56)))
      if (inBounds(ctx, fx, fz) && ctx.cells[idx(ctx, fx, fz)] === 0 && !floorOverrideMap.has(`${fx},${fz}`)) {
        occupy(ctx, { type: 'scarecrow', x: fx, z: fz, rot: 0, preserveType: true })
      }
      const hayOffsets = [
        [-2, -1],
        [2, -1],
        [-1, 2],
      ]
      for (const [dx, dz] of hayOffsets) {
        const hx = fx + dx
        const hz = fz + dz
        if (inBounds(ctx, hx, hz) && ctx.cells[idx(ctx, hx, hz)] === 0 && !floorOverrideMap.has(`${hx},${hz}`)) {
          occupy(ctx, { type: 'haystack', x: hx, z: hz, preserveType: true })
        }
      }
      // Park Prairie Cart at the roadward edge of the harvest field
      const cartX = fieldOnEast ? fx - 3 : fx + 3
      const cartZ = fz + 1
      if (inBounds(ctx, cartX, cartZ) && ctx.cells[idx(ctx, cartX, cartZ)] === 0 && !floorOverrideMap.has(`${cartX},${cartZ}`)) {
        occupy(ctx, { type: 'prairie_cart', x: cartX, z: cartZ, rot: 0, preserveType: true })
      }
      // Connected L-shaped split-rail pasture fence bordering the outer edge of the harvest field
      const fenceZ = Math.min(d - 3, fz + 3)
      const fenceStartX = fieldOnEast ? Math.max(2, fx - 1) : Math.max(2, fx - 2)
      for (let s = 0; s < 3; s++) {
        const tx = fenceStartX + s
        if (inBounds(ctx, tx, fenceZ) && ctx.cells[idx(ctx, tx, fenceZ)] === 0 && !floorOverrideMap.has(`${tx},${fenceZ}`)) {
          occupy(ctx, { type: 'split_rail_fence', x: tx, z: fenceZ, rot: 0, h: 0.75, preserveType: true })
        }
      }
    } else if (theme === 'village' && !interior) {
      // Cohesive Village Market Plaza: Market stalls lining the central square facing the road, each with companion barrels/crates & corner lanterns
      const midX = Math.floor(w / 2)
      const midZ = Math.floor(d / 2)
      const stallSpots: Array<{ x: number; z: number; rot: number; supplyDx: number; supplyDz: number }> = [
        { x: Math.max(2, midX - 3), z: Math.max(3, midZ - 2), rot: 90, supplyDx: 0, supplyDz: -1 },
        { x: Math.min(w - 3, midX + 3), z: Math.max(3, midZ - 2), rot: 270, supplyDx: 0, supplyDz: -1 },
      ]
      for (const st of stallSpots) {
        if (inBounds(ctx, st.x, st.z) && ctx.cells[idx(ctx, st.x, st.z)] === 0 && !floorOverrideMap.has(`${st.x},${st.z}`)) {
          if (occupy(ctx, { type: 'market_stall', x: st.x, z: st.z, rot: st.rot, preserveType: true })) {
            const sx = st.x + st.supplyDx
            const sz = st.z + st.supplyDz
            if (inBounds(ctx, sx, sz) && ctx.cells[idx(ctx, sx, sz)] === 0 && !floorOverrideMap.has(`${sx},${sz}`)) {
              occupy(ctx, { type: rng() < 0.5 ? 'barrel' : 'crate', x: sx, z: sz, preserveType: true })
            }
          }
        }
      }
      const lanternCorners = [
        { x: Math.max(2, midX - 2), z: Math.max(2, midZ - 2) },
        { x: Math.min(w - 3, midX + 2), z: Math.max(2, midZ - 2) },
        { x: Math.max(2, midX - 2), z: Math.min(d - 4, midZ + 2) },
        { x: Math.min(w - 3, midX + 2), z: Math.min(d - 4, midZ + 2) },
      ]
      for (const lc of lanternCorners) {
        if (inBounds(ctx, lc.x, lc.z) && ctx.cells[idx(ctx, lc.x, lc.z)] === 0) {
          occupy(ctx, { type: 'street_lantern', x: lc.x, z: lc.z, preserveType: true })
        }
      }
    } else if (theme === 'island' && !interior) {
      // Cohesive Tropical Lagoon Shoreline & Castaway Cove: Water shoal in NE/NW cove with shipwreck, coral reefs, tide pools & driftwood along the water's edge
      const coveX = Math.min(w - 4, Math.max(3, Math.floor(w * 0.72)))
      const coveZ = Math.max(2, Math.floor(d * 0.24))
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0]]) {
        const wx = coveX + dx
        const wz = coveZ + dz
        if (inBounds(ctx, wx, wz) && ctx.cells[idx(ctx, wx, wz)] === 0 && !floorOverrideMap.has(`${wx},${wz}`)) {
          occupy(ctx, { type: 'water', x: wx, z: wz, preserveType: true })
          surfaces.push({ x: wx, z: wz, type: 'water' })
        }
      }
      if (inBounds(ctx, coveX - 1, coveZ + 1) && ctx.cells[idx(ctx, coveX - 1, coveZ + 1)] === 0) {
        occupy(ctx, { type: 'shipwreck', x: coveX - 1, z: coveZ + 1, rot: 90, preserveType: true })
      }
      if (inBounds(ctx, coveX + 2, coveZ) && ctx.cells[idx(ctx, coveX + 2, coveZ)] === 0) {
        occupy(ctx, { type: 'coral_reef', x: coveX + 2, z: coveZ, preserveType: true })
      }
      if (inBounds(ctx, coveX, coveZ + 2) && ctx.cells[idx(ctx, coveX, coveZ + 2)] === 0) {
        occupy(ctx, { type: 'tide_pool_rock', x: coveX, z: coveZ + 2, preserveType: true })
      }
      if (inBounds(ctx, coveX - 2, coveZ + 2) && ctx.cells[idx(ctx, coveX - 2, coveZ + 2)] === 0) {
        occupy(ctx, { type: 'driftwood', x: coveX - 2, z: coveZ + 2, rot: 90, preserveType: true })
      }
      // Castaway Beach Shack on dry ground overlooking the lagoon
      const shackX = Math.max(3, Math.floor(w * 0.28))
      const shackZ = Math.max(3, Math.floor(d * 0.26))
      if (!ctx.obstacles.some((o) => o.type === 'beach_shack') && inBounds(ctx, shackX, shackZ) && ctx.cells[idx(ctx, shackX, shackZ)] === 0 && !floorOverrideMap.has(`${shackX},${shackZ}`)) {
        occupy(ctx, { type: 'beach_shack', x: shackX, z: shackZ, rot: 0, preserveType: true })
        if (inBounds(ctx, shackX - 1, shackZ + 1) && ctx.cells[idx(ctx, shackX - 1, shackZ + 1)] === 0) {
          occupy(ctx, { type: 'tiki_torch', x: shackX - 1, z: shackZ + 1, preserveType: true })
        }
        if (inBounds(ctx, shackX + 1, shackZ + 1) && ctx.cells[idx(ctx, shackX + 1, shackZ + 1)] === 0) {
          occupy(ctx, { type: 'tiki_torch', x: shackX + 1, z: shackZ + 1, preserveType: true })
        }
      }
    } else if (theme === 'desert' && !interior) {
      // Cohesive Desert Oasis Well & Nomad Encampment
      const oasisX = Math.max(3, Math.floor(w * 0.3))
      const oasisZ = Math.min(d - 5, Math.max(4, Math.floor(d * 0.56)))
      if (!ctx.obstacles.some((o) => o.type === 'desert_oasis_well') && inBounds(ctx, oasisX, oasisZ) && ctx.cells[idx(ctx, oasisX, oasisZ)] === 0 && !floorOverrideMap.has(`${oasisX},${oasisZ}`)) {
        occupy(ctx, { type: 'desert_oasis_well', x: oasisX, z: oasisZ, preserveType: true })
      }
      if (inBounds(ctx, oasisX + 2, oasisZ - 1) && ctx.cells[idx(ctx, oasisX + 2, oasisZ - 1)] === 0 && !floorOverrideMap.has(`${oasisX + 2},${oasisZ - 1}`)) {
        occupy(ctx, { type: 'desert_tent', x: oasisX + 2, z: oasisZ - 1, rot: 270, preserveType: true })
      }
      if (inBounds(ctx, oasisX + 2, oasisZ + 1) && ctx.cells[idx(ctx, oasisX + 2, oasisZ + 1)] === 0 && !floorOverrideMap.has(`${oasisX + 2},${oasisZ + 1}`)) {
        occupy(ctx, { type: 'desert_tent', x: oasisX + 2, z: oasisZ + 1, rot: 270, preserveType: true })
      }
    }
  } // end if (!spec.intentionalProps)

  // ── 3d. Standalone Tavern Taproom Outfitting (hearth, carpet lounge, oak bar + kegs, 2x1 banquet tables) ──
  // Runs across all non-structure tavern layouts (room, l_shape, chamber_complex, hall, etc.) so taprooms are compact & richly furnished.
  if (theme === 'tavern' && !canBuildWalkableStructures) {
    const isNearProtected = (px: number, pz: number, margin = 1): boolean => {
      if (exits.some((e) => Math.abs(px - e.x) <= margin && Math.abs(pz - e.z) <= margin)) return true
      if (partySpawns.some((p) => Math.abs(px - p.x) <= margin && Math.abs(pz - p.z) <= margin)) return true
      return ctx.obstacles.some(
        (ob) =>
          (ob.type === 'stairs' || ob.type === 'archway') &&
          px >= ob.x - margin &&
          px < ob.x + (ob.w ?? 1) + margin &&
          pz >= ob.z - margin &&
          pz < ob.z + (ob.d ?? 1) + margin
      )
    }

    const canPlaceSingleTile = (px: number, pz: number, protectMargin = 1): boolean => {
      if (!inBounds(ctx, px, pz)) return false
      const i = idx(ctx, px, pz)
      if (ctx.cells[i] !== 0 || heights[i] < 0) return false
      return !isNearProtected(px, pz, protectMargin)
    }

    // 1. Lay warm tavern carpet across the central taproom floor (preserving stairs, cobble, water, and non-wood overrides)
    for (let z = 3; z <= d - 4; z++) {
      for (let x = 3; x <= w - 4; x++) {
        if (!inBounds(ctx, x, z)) continue
        const i = idx(ctx, x, z)
        if (heights[i] < 0) continue
        const existing = floorOverrideMap.get(`${x},${z}`)
        if (!existing || existing === 'wood') {
          setFloorTile(x, z, 'carpet')
        }
      }
    }

    // 2. Ensure a roaring hearth fireplace along an upper/north interior wall with a hearthside rug
    if (!ctx.obstacles.some((o) => o.type === 'hearth_oven')) {
      const midX = Math.floor(w / 2)
      const xOrder = Array.from({ length: Math.max(0, w - 4) }, (_, k) => 2 + k).sort(
        (a, b) => Math.abs(a - midX) - Math.abs(b - midX)
      )
      let placedHearth = false
      for (let z = 1; z <= Math.min(4, d - 4) && !placedHearth; z++) {
        for (const x of xOrder) {
          if (!canPlaceSingleTile(x, z, 1)) continue
          const northBlocked = !inBounds(ctx, x, z - 1) || ctx.cells[idx(ctx, x, z - 1)] === 1 || heights[idx(ctx, x, z - 1)] > heights[idx(ctx, x, z)]
          if (!northBlocked && z > 1) continue
          if (occupy(ctx, { type: 'hearth_oven', x, z, rot: 0, preserveType: true })) {
            for (let rz = z + 1; rz <= Math.min(d - 2, z + 2); rz++) {
              for (let rx = Math.max(1, x - 1); rx <= Math.min(w - 2, x + 1); rx++) {
                if (heights[idx(ctx, rx, rz)] >= 0) {
                  const cur = floorOverrideMap.get(`${rx},${rz}`)
                  if (!cur || cur === 'wood') setFloorTile(rx, rz, 'carpet')
                }
              }
            }
            placedHearth = true
            break
          }
        }
      }
    }

    // 3. Ensure tavern wall bookshelf & weapon rack along side/back walls
    if (!ctx.obstacles.some((o) => o.type === 'bookshelf')) {
      outerShelf: for (const [sx, rot] of [[1, 90], [w - 2, 270]] as Array<[number, number]>) {
        for (let sz = 2; sz <= d - 3; sz++) {
          if (canPlaceSingleTile(sx, sz, 1) && occupy(ctx, { type: 'bookshelf', x: sx, z: sz, rot, preserveType: true })) {
            break outerShelf
          }
        }
      }
    }
    if (!ctx.obstacles.some((o) => o.type === 'weapon_rack')) {
      outerRack: for (const [rx, rot] of [[w - 2, 270], [1, 90]] as Array<[number, number]>) {
        for (let rz = 2; rz <= d - 3; rz++) {
          if (canPlaceSingleTile(rx, rz, 1) && occupy(ctx, { type: 'weapon_rack', x: rx, z: rz, rot, preserveType: true })) {
            break outerRack
          }
        }
      }
    }

    // 4. Craft a 3-tile oak bar counter + stocked ale barrels & crates behind it
    let barPlaced = false
    const barZMax = Math.min(d - 4, Math.max(3, Math.floor(d / 2)))
    for (let bz = 3; bz <= barZMax && !barPlaced; bz++) {
      const candidateXs = [2, w - 5, 3, w - 6, Math.max(2, Math.floor(w / 2) - 1)]
      for (const bx of candidateXs) {
        if (bx < 1 || bx + 2 > w - 2) continue
        const counterClear = [0, 1, 2].every((dx) => canPlaceSingleTile(bx + dx, bz, 1))
        if (!counterClear) continue
        const hBar = heights[idx(ctx, bx, bz)]
        if (heights[idx(ctx, bx + 1, bz)] !== hBar || heights[idx(ctx, bx + 2, bz)] !== hBar) continue
        const customerAisleOk = [0, 1, 2].every(
          (dx) => inBounds(ctx, bx + dx, bz + 1) && ctx.cells[idx(ctx, bx + dx, bz + 1)] === 0 && heights[idx(ctx, bx + dx, bz + 1)] === hBar
        )
        const behindBarOpen = [0, 1, 2].some((dx) => canPlaceSingleTile(bx + dx, bz - 1, 0))
        if (!customerAisleOk || !behindBarOpen) continue

        let placedCount = 0
        for (let dx = 0; dx < 3; dx++) {
          if (occupy(ctx, { type: 'table', x: bx + dx, z: bz, w: 1, d: 1, rot: 0, preserveType: true })) {
            placedCount++
          }
        }
        if (placedCount >= 2) {
          barPlaced = true
          // Tuck barrels & supply crate right behind the bar counter
          const backProps: ObstacleType[] = ['barrel', 'crate', 'barrel']
          for (let dx = 0; dx < 3; dx++) {
            if (canPlaceSingleTile(bx + dx, bz - 1, 0) && heights[idx(ctx, bx + dx, bz - 1)] === hBar) {
              occupy(ctx, { type: backProps[dx], x: bx + dx, z: bz - 1, preserveType: true })
            }
          }
          break
        }
      }
    }

    // Ensure at least 2 ale barrels even if bar back-row was tight
    if (ctx.obstacles.filter((o) => o.type === 'barrel').length < 2) {
      for (const [kx, kz] of [[1, 1], [w - 2, 1], [1, d - 2], [w - 2, d - 2], [2, 2], [w - 3, 2]]) {
        if (ctx.obstacles.filter((o) => o.type === 'barrel').length >= 2) break
        if (canPlaceSingleTile(kx, kz, 1)) {
          occupy(ctx, { type: 'barrel', x: kx, z: kz, preserveType: true })
        }
      }
    }

    // 5. Place 4-6 well-spaced full-sized 2x1 banquet tables across the taproom seating area
    const countMultiTables = () => ctx.obstacles.filter((o) => o.type === 'table' && ((o.w ?? 1) >= 2 || (o.d ?? 1) >= 2)).length
    const canPlaceBanquetTable = (tx: number, tz: number, margin: number): boolean => {
      if (!canPlaceSingleTile(tx, tz, 1) || !canPlaceSingleTile(tx + 1, tz, 1)) return false
      const h0 = heights[idx(ctx, tx, tz)]
      if (heights[idx(ctx, tx + 1, tz)] !== h0) return false
      // Require bench/walkway clearance on at least one long side so miniatures can flank/seat around the table
      const northClear =
        inBounds(ctx, tx, tz - 1) &&
        inBounds(ctx, tx + 1, tz - 1) &&
        ctx.cells[idx(ctx, tx, tz - 1)] === 0 &&
        ctx.cells[idx(ctx, tx + 1, tz - 1)] === 0 &&
        heights[idx(ctx, tx, tz - 1)] === h0 &&
        heights[idx(ctx, tx + 1, tz - 1)] === h0
      const southClear =
        inBounds(ctx, tx, tz + 1) &&
        inBounds(ctx, tx + 1, tz + 1) &&
        ctx.cells[idx(ctx, tx, tz + 1)] === 0 &&
        ctx.cells[idx(ctx, tx + 1, tz + 1)] === 0 &&
        heights[idx(ctx, tx, tz + 1)] === h0 &&
        heights[idx(ctx, tx + 1, tz + 1)] === h0
      if (!northClear && !southClear) return false

      return !ctx.obstacles.some((ob) => {
        if (ob.type !== 'table' && ob.type !== 'hearth_oven' && ob.type !== 'pillar' && ob.type !== 'wall') return false
        const ox1 = ob.x
        const oz1 = ob.z
        const ox2 = ob.x + (ob.w ?? 1) - 1
        const oz2 = ob.z + (ob.d ?? 1) - 1
        const m = ob.type === 'table' || ob.type === 'hearth_oven' ? margin : 0
        return tx + 1 >= ox1 - m && tx <= ox2 + m && tz >= oz1 - m && tz <= oz2 + m
      })
    }

    // Pass 1: spacious tavern dining layout (2-tile aisles between tables)
    for (let z = 3; z <= d - 4 && countMultiTables() < 6; z += 3) {
      for (let x = 2; x <= w - 4 && countMultiTables() < 6; x++) {
        if (canPlaceBanquetTable(x, z, 2)) {
          occupy(ctx, { type: 'table', x, z, w: 2, d: 1, rot: 0, preserveType: true })
          x += 2
        }
      }
    }
    // Pass 2: tighter 1-tile aisle scan for irregular layouts (l_shape / chamber_complex) until >= 4 banquet tables
    if (countMultiTables() < 4) {
      for (let z = 2; z <= d - 3 && countMultiTables() < 4; z++) {
        for (let x = 1; x <= w - 3 && countMultiTables() < 4; x++) {
          if (canPlaceBanquetTable(x, z, 1)) {
            occupy(ctx, { type: 'table', x, z, w: 2, d: 1, rot: 0, preserveType: true })
            x += 1
          }
        }
      }
    }
  }

  // Sync floorOverrideMap back into floorOverrides array
  floorOverrides.length = 0
  for (const [coord, kind] of floorOverrideMap.entries()) {
    const [fx, fz] = coord.split(',').map(Number)
    floorOverrides.push({ x: fx, z: fz, kind })
  }

  // Reserve landing & approach tiles on all cardinal sides of staircases so random props never block stairs
  for (const o of ctx.obstacles) {
    if (o.type === 'stairs') {
      const ow = o.w ?? 1
      const od = o.d ?? 1
      for (let sx = o.x; sx < o.x + ow; sx++) {
        for (let sz = o.z - 1; sz <= o.z + od; sz++) {
          if (inBounds(ctx, sx, sz) && ctx.cells[idx(ctx, sx, sz)] === 0) {
            ctx.cells[idx(ctx, sx, sz)] = 2
          }
        }
      }
      for (let sz = o.z; sz < o.z + od; sz++) {
        for (let sx = o.x - 1; sx <= o.x + ow; sx++) {
          if (inBounds(ctx, sx, sz) && ctx.cells[idx(ctx, sx, sz)] === 0) {
            ctx.cells[idx(ctx, sx, sz)] = 2
          }
        }
      }
    }
  }

  const structureInteriorKeySet = new Set(structureInteriorCells.map((c) => `${c.x},${c.z}`))

  /** Helper: filter free playable cells according to a semantic PlacementZone or explicit (tx, tz). */
  const candidatesForZone = (zone?: PlacementZone, tx?: number, tz?: number, extraFilter?: (x: number, z: number) => boolean): GridPoint[] => {
    const baseFilter = (x: number, z: number) => heights[z * w + x] >= 0 && (!extraFilter || extraFilter(x, z))
    if (typeof tx === 'number' && typeof tz === 'number') {
      const all = freeCells(ctx, baseFilter)
      all.sort((a, b) => Math.hypot(a.x - tx, a.z - tz) - Math.hypot(b.x - tx, b.z - tz))
      return all.slice(0, 4)
    }
    const cx = w / 2
    const cz = d / 2
    switch (zone) {
      case 'north':
      case 'row_north':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && z >= 1 && z <= Math.max(4, Math.floor(d * 0.32)))
      case 'south':
      case 'row_south':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && z >= Math.floor(d * 0.65) && z < d - 2)
      case 'east':
      case 'row_east':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && x >= Math.floor(w * 0.65) && x < w - 1)
      case 'west':
      case 'row_west':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && x >= 1 && x <= Math.floor(w * 0.35))
      case 'high_ground': {
        const elevated = freeCells(ctx, (x, z) => baseFilter(x, z) && heights[z * w + x] >= 1)
        if (elevated.length) return elevated
        const insideStruct = freeCells(ctx, (x, z) => baseFilter(x, z) && structureInteriorKeySet.has(`${x},${z}`))
        if (insideStruct.length) return insideStruct
        return freeCells(ctx, (x, z) => baseFilter(x, z) && z <= Math.floor(d * 0.38))
      }
      case 'chokepoint':
      case 'barricade_line':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && Math.abs(x - cx) <= 3 && Math.abs(z - cz) <= 3)
      case 'flanking':
      case 'avenue_flank':
      case 'curbside':
      case 'sidewalk_row':
      case 'colonnade':
      case 'ambush_corridor':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && (Math.abs(x - (cx - 3)) <= 1.5 || Math.abs(x - (cx + 3)) <= 1.5))
      case 'siege_line':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && Math.abs(z - Math.floor(d * 0.28)) <= 2)
      case 'center':
      case 'line_ns':
      case 'line_ew':
      case 'convoy':
      case 'market_row':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && Math.abs(x - cx) < w * 0.25 && Math.abs(z - cz) < d * 0.25)
      case 'ring':
      case 'encampment_ring':
      case 'ritual_circle':
        return freeCells(ctx, (x, z) => {
          const r = Math.hypot(x - cx, z - cz)
          return baseFilter(x, z) && r >= 2.5 && r <= 5.5
        })
      case 'edge':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && nearWall(ctx, x, z))
      case 'corner':
        return freeCells(ctx, (x, z) => baseFilter(x, z) && (x < 4 || x > w - 5) && (z < 4 || z > d - 5))
      default:
        return freeCells(ctx, baseFilter)
    }
  }

  /** Compute natural rotation so wall-mounted furniture faces into the room away from the adjacent wall. */
  const wallFacingRot = (x: number, z: number): number => {
    if (!inBounds(ctx, x, z - 1) || ctx.cells[idx(ctx, x, z - 1)] === 1) return 0
    if (!inBounds(ctx, x, z + 1) || ctx.cells[idx(ctx, x, z + 1)] === 1) return 180
    if (!inBounds(ctx, x - 1, z) || ctx.cells[idx(ctx, x - 1, z)] === 1) return 90
    if (!inBounds(ctx, x + 1, z) || ctx.cells[idx(ctx, x + 1, z)] === 1) return 270
    return [0, 90, 180, 270][randInt(rng, 0, 3)]
  }

  // 4. Story interactables (placed before props so they get prime architectural spots, including inside secret alcoves or walkable structures)
  let placedInsideStructureCount = 0
  const isIndoorFloorTile = (x: number, z: number) =>
    structureInteriorKeySet.has(`${x},${z}`) || ARCHITECTURAL_FLOOR_KINDS.has(floorOverrideMap.get(`${x},${z}`) as FloorMaterialKind)

  spec.interactables.forEach((rawIt, i) => {
    let it = sanitizeModernWellInteractable(sanitizeCampfireInteractable(rawIt, theme, spec.layout), theme)
    const wantsSecretAlcove = it.hidden && secretAlcoveCells.length > 0 && typeof it.x !== 'number'
    const wantsInterior =
      structureInteriorCells.length > 0 &&
      placedInsideStructureCount < 2 &&
      typeof it.x !== 'number' &&
      ['chest', 'altar', 'bookstand', 'portal', 'lever'].includes(it.type)
    const urbanInteractableFilter = (x: number, z: number): boolean => {
      if (it.type === 'campfire' && isIndoorFloorTile(x, z)) return false
      // On raw asphalt city streets, keep municipal terminals/gates/vaults on sidewalks or paved plazas instead of car lanes
      if (theme === 'city' && heights[z * w + x] === 0 && !floorOverrideMap.has(`${x},${z}`)) {
        return isCitySidewalkX(x, w)
      }
      return true
    }
    const hasFilter = it.type === 'campfire' || theme === 'city'
    const outdoorFilter = hasFilter ? urbanInteractableFilter : undefined
    let candidates: GridPoint[] = []
    if (wantsSecretAlcove) {
      candidates = secretAlcoveCells.filter((c) => heights[c.z * w + c.x] >= 0 && ctx.cells[idx(ctx, c.x, c.z)] === 0 && (!outdoorFilter || outdoorFilter(c.x, c.z)))
    }
    if (!candidates.length && wantsInterior) {
      candidates = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && structureInteriorKeySet.has(`${x},${z}`))
      if (candidates.length) placedInsideStructureCount++
    }
    if (!candidates.length) {
      const effectiveZone: PlacementZone =
        it.placement === 'random' && (it.type === 'altar' || it.type === 'portal')
          ? 'high_ground'
          : it.placement === 'random' && (it.type === 'chest' || it.type === 'bookstand')
            ? 'edge'
            : it.placement
      candidates = candidatesForZone(effectiveZone, it.x, it.z, outdoorFilter)
    }
    if (!candidates.length && outdoorFilter) {
      candidates = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && outdoorFilter(x, z))
    }
    if (!candidates.length && it.type === 'campfire') {
      // No open outdoor ground remains on this map; convert to an indoor ember brazier instead of dropping a campfire on building floors
      it = sanitizeCampfireInteractable(it, theme, spec.layout, true)
    }
    if (!candidates.length) candidates = freeCells(ctx, (x, z) => heights[z * w + x] >= 0)
    if (!candidates.length) return
    const p = typeof it.x === 'number' && typeof it.z === 'number' ? candidates[0] : pick(rng, candidates)
    ctx.cells[idx(ctx, p.x, p.z)] = 1
    ctx.interactables.push({
      id: `${id}_i${i}`,
      type: it.type,
      x: p.x,
      z: p.z,
      name: it.name,
      description: it.description,
      state: (it.state as any) ?? defaultState(it.type),
      hidden: it.hidden,
      rot: it.rot,
      value: it.value,
      targetValue: it.targetValue,
      puzzleId: it.puzzleId,
      element: it.element,
      blocksMovement: it.blocksMovement,
      inspectDC: it.inspectDC,
      skillHint: it.skillHint,
      span: it.span,
      secretNote: it.secretNote,
    })
    // keep one neighbour clear for access
    const nb = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dz]) => ({ x: p.x + dx, z: p.z + dz })).find((q) => inBounds(ctx, q.x, q.z) && ctx.cells[idx(ctx, q.x, q.z)] === 0)
    if (nb) reserve(ctx, nb.x, nb.z)
  })

  // 5. Enemies (honor DM tactical placement zones/coords, or spawn in north half / inside a dungeon structure)
  const enemies: SceneBlueprint['enemies'] = []
  const groupCenter =
    structureInteriorCells.length > 0
      ? structureInteriorCells[Math.floor(structureInteriorCells.length / 2)]
      : { x: Math.floor(w / 2) + randInt(rng, -2, 2), z: Math.max(2, Math.floor(d * 0.25)) }
  let en = 0
  // Sort enemy specs so bosses are placed first right in the group center (e.g., inside the dungeon sanctum)
  const sortedEnemySpecs = spec.enemies.slice().sort((a, b) => {
    const aBoss = (a.isBoss ?? ENEMY_TEMPLATES[a.template]?.isBoss) ? 1 : 0
    const bBoss = (b.isBoss ?? ENEMY_TEMPLATES[b.template]?.isBoss) ? 1 : 0
    return bBoss - aBoss
  })
  for (const e of sortedEnemySpecs) {
    const isBoss = e.isBoss ?? (ENEMY_TEMPLATES[e.template]?.isBoss || false)
    for (let k = 0; k < e.count; k++) {
      let cands: GridPoint[] = []
      if (e.placement || (typeof e.x === 'number' && typeof e.z === 'number')) {
        cands = candidatesForZone(
          e.placement,
          e.x,
          e.z,
          (x, z) => z < d - 3 && !partySpawns.some((sp) => Math.hypot(sp.x - x, sp.z - z) < 3)
        )
      }
      if (!cands.length) {
        cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && z < d * 0.62).sort((a, b) => {
          const distA = Math.hypot(a.x - groupCenter.x, a.z - groupCenter.z)
          const distB = Math.hypot(b.x - groupCenter.x, b.z - groupCenter.z)
          return isBoss ? distA - distB : distA - distB + (rng() - 0.5) * 4
        })
      }
      const p =
        (e.placement || typeof e.x === 'number') && typeof e.x !== 'number' && cands.length > 1 && e.count > 1
          ? cands[Math.min(cands.length - 1, Math.floor(((k + 0.5) * cands.length) / e.count))]
          : cands[0]
      if (!p) break
      reserve(ctx, p.x, p.z)
      ctx.cells[idx(ctx, p.x, p.z)] = 3 as any
      enemies.push({ id: `${id}_e${en}`, name: e.count > 1 ? `${e.name} ${String.fromCharCode(65 + k)}` : e.name, template: e.template, x: p.x, z: p.z, isBoss })
      en++
    }
  }

  // 6. NPCs (honor DM placement zones/coords, or inside cottages/taverns/shops and middle band)
  const npcs: SceneBlueprint['npcs'] = []
  spec.npcs.forEach((n, i) => {
    const isBarkeep = n.name.toLowerCase().includes('barkeep') || n.name.toLowerCase().includes('innkeeper')
    let cands: GridPoint[] = []
    if (n.placement || (typeof n.x === 'number' && typeof n.z === 'number')) {
      cands = candidatesForZone(n.placement, n.x, n.z)
    }
    if (!cands.length && theme === 'tavern' && isBarkeep) {
      cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && z <= Math.max(2, Math.floor(d * 0.3)) && x <= 6)
    } else if (!cands.length && structureInteriorCells.length > 0 && i === 0 && enemies.length === 0) {
      cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && structureInteriorKeySet.has(`${x},${z}`))
    }
    if (!cands.length) {
      cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && z > d * 0.25 && z < d * 0.75)
    }
    if (!cands.length) cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0)
    if (!cands.length) return
    const p = typeof n.x === 'number' && typeof n.z === 'number' ? cands[0] : pick(rng, cands)
    reserve(ctx, p.x, p.z)
    ctx.cells[idx(ctx, p.x, p.z)] = 3 as any
    npcs.push({
      id: `${id}_n${i}`,
      name: n.name,
      x: p.x,
      z: p.z,
      description: n.description,
      disposition: n.disposition,
      role: n.role,
      dialogue: n.dialogue,
      lore: n.lore,
      ...(n.gender ? { gender: n.gender } : {}),
      ...(n.bodyFrame ? { bodyFrame: n.bodyFrame } : {}),
      ...(n.race ? { race: n.race } : {}),
      ...(n.hairStyle ? { hairStyle: n.hairStyle } : {}),
      color: pick(rng, ['#d4a373', '#a3b18a', '#cdb4db', '#90a955', '#e9c46a']),
    })
  })

  // 7. Smart, Architecturally & Ecologically Coherent Props Placement
  const isVoidCell = (x: number, z: number): boolean => {
    if (!inBounds(ctx, x, z)) return true
    if (heights[z * w + x] === -2) return true
    return ctx.obstacles.some((o) => o.x === x && o.z === z && ['space_void', 'water', 'pit', 'lava', 'ice_crevasse'].includes(o.type))
  }

  const isDropEdge = (x: number, z: number): boolean => {
    if (!inBounds(ctx, x, z) || heights[z * w + x] < 0) return false
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (isVoidCell(x + dx, z + dz)) return true
    }
    return false
  }

  const outwardPerimeterRot = (x: number, z: number): number => {
    if (isVoidCell(x - 1, z)) return 270 // West into void/sea
    if (isVoidCell(x + 1, z)) return 90  // East into void/sea
    if (isVoidCell(x, z - 1)) return 180 // North into void/sea
    if (isVoidCell(x, z + 1)) return 0   // South into void/sea
    return [0, 90, 180, 270][randInt(rng, 0, 3)]
  }

  const isCenterAisle = (x: number, z: number): boolean => {
    const midX = Math.floor(w / 2)
    return Math.abs(x - midX) <= 1 && z >= 2 && z <= d - 3
  }

  /** True only if (wx, wz) is an actual structural wall, pillar, building block, or interior room boundary—never a bush or table. */
  const isStructuralWallTile = (wx: number, wz: number): boolean => {
    if (!inBounds(ctx, wx, wz) || heights[wz * w + wx] === -2) return interior
    if (wx === 0 || wx === w - 1 || wz === 0 || wz === d - 1) return true
    return ctx.obstacles.some((o) => {
      const ow = o.w ?? 1
      const od = o.d ?? 1
      if (wx < o.x || wx >= o.x + ow || wz < o.z || wz >= o.z + od) return false
      return ['wall', 'pillar', 'skyscraper', 'arcology_spire', 'steam_boiler', 'airship_dock', 'ship_railing'].includes(o.type)
    })
  }

  const nearStructuralWall = (x: number, z: number): boolean => {
    for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      if (isStructuralWallTile(x + dx, z + dz)) return true
    }
    return false
  }

  const structuralWallFacingRot = (x: number, z: number): number => {
    if (isStructuralWallTile(x, z - 1)) return 0
    if (isStructuralWallTile(x, z + 1)) return 180
    if (isStructuralWallTile(x - 1, z)) return 90
    if (isStructuralWallTile(x + 1, z)) return 270
    return wallFacingRot(x, z)
  }

  /** True if (x, z) is within `maxDist` of an existing water tile (for coastal/shoreline props). */
  const nearWaterTile = (x: number, z: number, maxDist = 2): boolean => {
    return ctx.obstacles.some((o) => o.type === 'water' && Math.abs(o.x - x) <= maxDist && Math.abs(o.z - z) <= maxDist)
  }

  /** True if (x, z) is within 2 tiles of a canopy tree, boulder, stalagmite, or water bank (for ecological underbrush clustering). */
  const nearNaturalAnchor = (x: number, z: number): boolean => {
    return ctx.obstacles.some((o) => {
      const dist = Math.hypot(o.x - x, o.z - z)
      if (dist < 1 || dist > 2.3) return false
      return [
        'tree',
        'palm_tree',
        'alpine_pine',
        'saguaro_cactus',
        'lollipop_tree',
        'rock',
        'snow_boulder',
        'mountain_peak_crag',
        'stalagmite',
        'sandstone_pillar',
        'water',
        'wall',
        'pillar',
      ].includes(o.type)
    })
  }

  /** Minimum distance from (x, z) to any already-placed obstacle of the same type. */
  const minDistToSameType = (x: number, z: number, type: ObstacleType): number => {
    let minD = Infinity
    for (const o of ctx.obstacles) {
      if (o.type === type) {
        const d0 = Math.hypot(o.x - x, o.z - z)
        if (d0 < minD) minD = d0
      }
    }
    return minD
  }

  for (let prop of spec.props) {
    // Convert flat-ground rope_bridge to mountain_cairn if there is no chasm on the map
    if (prop.type === 'rope_bridge' && spec.layout !== 'chasm') {
      prop = { ...prop, type: theme === 'mountain' ? 'mountain_cairn' : 'rock' }
    }

    const isHeavyDefense = ['turret_emplacement', 'cannon', 'harpoon_ballista'].includes(prop.type)
    const isSecurityTurret = prop.type === 'security_turret'
    const isPerimeterFence = ['ship_railing', 'fence'].includes(prop.type)
    const isConnectedFence = ['split_rail_fence', 'gingerbread_wall', 'fence'].includes(prop.type)
    const isWallFurniture = [
      'bookshelf',
      'wardrobe',
      'potion_rack',
      'wine_rack',
      'bar_counter',
      'prison_bars',
      'iron_maiden',
      'cryo_pod',
      'cryo_tube',
      'airlock_door',
      'server_rack',
      'sci_fi_console',
      'weapon_rack',
      'hearth_oven',
      'vending_kiosk',
      'vending_automat',
      'med_pod',
      'metro_entrance',
      'newsstand',
      'phone_booth',
      'clockwork_kiosk',
      'cyber_kiosk',
      'neon_kiosk',
      'bus_stop',
      'dumpster',
      'trash_dumpster',
      'conduit_pipe',
      'steam_pipe',
      'plasma_conduit',
      'candelabra',
      'gothic_mirror',
      'heraldic_banner',
      'sewer_pipe_junction',
      'sewer_valve',
      'drainage_culvert',
      'iron_ladder',
      'drawbridge_winch',
      'plasma_generator',
      'clockwork_gear',
    ].includes(prop.type)
    const isIndoorOnlyFurnishing = [
      'bookshelf',
      'hearth_oven',
      'weapon_rack',
      'table',
      'bar_counter',
      'bed',
      'wardrobe',
      'study_desk',
      'potion_rack',
      'wine_rack',
      'pew_bench',
      'planning_map_table',
      'altar_lectern',
      'prison_bars',
      'timber_post',
      'iron_maiden',
      'gothic_mirror',
      'grand_chandelier',
      'chandelier_fallen',
      'cryo_pod',
      'med_pod',
      'sci_fi_console',
      'sarcophagus',
      'coffin',
      'holy_font',
      'royal_throne',
      'vampire_throne',
    ].includes(prop.type)
    const isWaterCoastalProp = ['shipwreck', 'coral_reef', 'tide_pool_rock', 'driftwood'].includes(prop.type)
    const isEcologicalUnderbrush = [
      'bush',
      'mushroom',
      'glowing_spore_pod',
      'thorn_briar',
      'hollow_log',
      'bone_pile',
      'rubble',
      'sun_bleached_skull',
      'jellybean_cluster',
    ].includes(prop.type)
    const isGatewayArch = ['archway', 'ancient_root_arch', 'castle_portcullis', 'iron_portcullis'].includes(prop.type)
    const isMajorBuildingTower = ['skyscraper', 'arcology_spire', 'steam_boiler', 'airship_dock', 'beach_shack', 'windmill', 'grain_silo'].includes(prop.type)
    const isSupplyCluster = ['barrel', 'crate', 'cargo_net', 'coal_cart', 'sludge_barrel', 'hay_bale', 'haystack', 'treasure_hoard'].includes(prop.type)
    const isSymmetricalMonument = [
      'pillar',
      'statue',
      'obelisk',
      'stasis_obelisk',
      'runic_monolith',
      'totem_pole',
      'ancient_menhir',
      'hellfire_pillar',
      'winged_reliquary',
      'incense_burner',
      'wind_turbine_aeolian',
      'obsidian_spire',
      'ice_spire',
      'cloud_pillar',
      'brazier_pedestal',
      'gargoyle',
      'street_light',
      'cyber_street_light',
      'gas_lamp',
      'street_lantern',
      'tiki_torch',
      'suit_of_armor',
      'gothic_candelabra',
      'blood_chalice_pedestal',
      'grand_chandelier',
      'candy_cane',
      'giant_cupcake',
      'sandstone_pillar',
      'mountain_cairn',
      'sewer_grate',
      'statue_gargoyle_perch',
      'banner_war_standard',
      'gibbet_cage',
      'wooden_watchtower',
    ].includes(prop.type)
    const isCoverBarrier = ['barricade', 'concrete_barrier', 'energy_barrier', 'sand_dune_crest', 'collapse_trap'].includes(prop.type)
    const isFocalCenterpiece = [
      'royal_throne',
      'vampire_throne',
      'ice_throne',
      'celestial_orrery',
      'warp_core',
      'holy_font',
      'blood_fountain',
      'frosting_fountain',
      'witch_cauldron',
      'mountain_shrine',
      'desert_oasis_well',
      'sarcophagus',
      'frozen_relic',
      'arcane_circle',
      'holo_command_table',
      'treasure_hoard',
      'camp_tent_pavilion',
    ].includes(prop.type)
    const isStreetCurbside = ['market_stall', 'water_trough', 'prairie_cart', 'merchant_wagon', 'fire_hydrant', 'traffic_light', 'holo_billboard', 'city_car', 'hover_car'].includes(prop.type)
    const isOutdoorOnlyProp = [
      'tree',
      'palm_tree',
      'alpine_pine',
      'weeping_willow',
      'baobab_tree',
      'bamboo_thicket',
      'saguaro_cactus',
      'lollipop_tree',
      'bush',
      'rock',
      'snow_boulder',
      'mountain_peak_crag',
      'windmill',
      'grain_silo',
      'hay_bale',
      'haystack',
      'scarecrow',
      'split_rail_fence',
      'prairie_cart',
      'merchant_wagon',
      'siege_catapult',
      'wooden_watchtower',
      'camp_tent_pavilion',
      'crane_gantry',
    ].includes(prop.type)

    // 1. Deduplicate props already placed by layouts, walkable structures, ship hulls, or environmental vignettes
    // Note: Do NOT skip buildings/skyscrapers or subtract alreadyPlacedCount when DM intentionally composes the map (intentionalProps).
    const FORMATION_ZONES: PlacementZone[] = [
      'row_north',
      'row_south',
      'row_east',
      'row_west',
      'avenue_flank',
      'line_ns',
      'line_ew',
      'curbside',
      'convoy',
      'sidewalk_row',
      'market_row',
      'colonnade',
      'barricade_line',
      'encampment_ring',
      'ambush_corridor',
      'ritual_circle',
      'siege_line',
    ]
    const isExplicitLine =
      typeof prop.x === 'number' && typeof prop.z === 'number' && typeof prop.endX === 'number' && typeof prop.endZ === 'number'
    const isFormationZone = Boolean(prop.placement && FORMATION_ZONES.includes(prop.placement))
    const alreadyPlacedCount = ctx.obstacles.filter((o) => o.type === prop.type).length

    if (canBuildWalkableStructures && isIndoorOnlyFurnishing && typeof prop.x !== 'number' && !spec.intentionalProps) {
      // Walkable structures are already furnished inside; never spill indoor furniture onto outdoor lawns/forests automatically
      continue
    }
    if ((theme === 'ocean' || theme === 'sky') && (prop.type === 'ship_mast' || prop.type === 'ship_wheel')) {
      // Vessel hulls already mount canonical centerline masts and quarterdeck helm; never add extra or off-center masts/wheels
      continue
    }
    if ((theme === 'space' || theme === 'ocean' || theme === 'sky') && (isHeavyDefense || isPerimeterFence || ['warp_core', 'ship_mast', 'ship_wheel', 'ship_anchor', 'winged_reliquary', 'celestial_orrery', 'wind_turbine_aeolian', 'cannon', 'harpoon_ballista', 'turret_emplacement', 'ship_railing'].includes(prop.type)) && typeof prop.x !== 'number') {
      continue
    }

    const rawCount =
      spec.intentionalProps || isExplicitLine || isFormationZone || typeof prop.x === 'number'
        ? prop.count
        : Math.max(0, prop.count - alreadyPlacedCount)
    const targetCount =
      !spec.intentionalProps && typeof prop.x !== 'number' && !isFormationZone
        ? spec.coverDensity === 'sparse'
          ? Math.max(0, Math.round(rawCount * 0.5))
          : spec.coverDensity === 'dense'
            ? Math.min(16, Math.round(rawCount * 1.45))
            : rawCount
        : rawCount
    if (targetCount <= 0) continue

    // 2. Special Case: Connected Fence Runs (only when no explicit line or formation zone was requested)
    if (isConnectedFence && typeof prop.x !== 'number' && !isFormationZone) {
      const runLen = Math.min(4, Math.max(2, targetCount))
      for (let attempt = 0; attempt < 18; attempt++) {
        const horiz = rng() < 0.65
        const rx = horiz ? randInt(rng, 2, Math.max(2, w - runLen - 2)) : (rng() < 0.5 ? 2 : w - 3)
        const rz = horiz ? (rng() < 0.5 ? 2 : d - 4) : randInt(rng, 2, Math.max(2, d - runLen - 3))
        let canPlaceRun = true
        for (let s = 0; s < runLen; s++) {
          const tx = horiz ? rx + s : rx
          const tz = horiz ? rz : rz + s
          if (!inBounds(ctx, tx, tz) || heights[tz * w + tx] < 0 || ctx.cells[tz * w + tx] !== 0 || isCenterAisle(tx, tz) || floorOverrideMap.has(`${tx},${tz}`)) {
            canPlaceRun = false
            break
          }
        }
        if (canPlaceRun) {
          for (let s = 0; s < runLen; s++) {
            const tx = horiz ? rx + s : rx
            const tz = horiz ? rz : rz + s
            occupy(ctx, { type: prop.type, x: tx, z: tz, rot: horiz ? 0 : 90, h: prop.type === 'split_rail_fence' ? 0.75 : undefined, preserveType: true })
          }
          break
        }
      }
      continue
    }

    // 3. Special Case: Gateway Arches & Portcullises (center only when no explicit coordinates or placement zone specified)
    if (isGatewayArch && !prop.placement && typeof prop.x !== 'number') {
      const midX = Math.floor(w / 2)
      const archZCandidates = [Math.floor(d * 0.36), Math.floor(d * 0.62), Math.floor(d * 0.48)]
      for (const az of archZCandidates) {
        if (
          inBounds(ctx, midX - 1, az) &&
          inBounds(ctx, midX, az) &&
          ctx.cells[az * w + (midX - 1)] === 0 &&
          ctx.cells[az * w + midX] === 0 &&
          minDistToSameType(midX - 1, az, prop.type) >= 4
        ) {
          occupy(ctx, { type: prop.type, x: midX - 1, z: az, w: 2, d: 1, rot: 0 })
          break
        }
      }
      continue
    }

    // 4. Special Case: Single Sanctum / Throne / Fountain Focal Centerpiece on the Northern Dais
    if (isFocalCenterpiece && targetCount === 1 && !prop.placement && typeof prop.x !== 'number') {
      const midX = Math.floor(w / 2)
      let placedCenterpiece = false
      for (const cz of [2, 3, 4, Math.floor(d * 0.28)]) {
        for (const cx of [midX, midX - 1, midX + 1]) {
          if (inBounds(ctx, cx, cz) && heights[cz * w + cx] >= 0 && ctx.cells[cz * w + cx] === 0 && (!isOutdoorOnlyProp || !floorOverrideMap.has(`${cx},${cz}`))) {
            if (prop.type === 'sarcophagus') {
              placedCenterpiece = occupy(ctx, { type: prop.type, x: cx, z: cz, w: 2, d: 1, rot: 0 }) || occupy(ctx, { type: prop.type, x: cx, z: cz, rot: 0 })
            } else {
              placedCenterpiece = occupy(ctx, { type: prop.type, x: cx, z: cz, rot: 0 })
            }
            if (placedCenterpiece) break
          }
        }
        if (placedCenterpiece) break
      }
      if (placedCenterpiece) continue
    }

    // Determine effective placement strategy when not explicitly set by the DM
    const effectiveZone: PlacementZone | undefined =
      (prop.placement && prop.placement !== 'random' ? prop.placement : undefined) ??
      (isPerimeterFence || isHeavyDefense || isWallFurniture || isStreetCurbside || isWaterCoastalProp
        ? 'edge'
        : isSecurityTurret
          ? 'corner'
          : isSupplyCluster || isEcologicalUnderbrush
            ? 'clustered'
            : isFocalCenterpiece
              ? 'high_ground'
              : isSymmetricalMonument && targetCount >= 2
                ? 'flanking'
                : isCoverBarrier
                  ? 'chokepoint'
                  : undefined)

    const forbidElevatedFurnitureHere =
      (prop.type === 'table' || prop.type === 'bookshelf' || prop.type === 'hearth_oven' || prop.type === 'weapon_rack') &&
      !canBuildWalkableStructures &&
      (spec.layout === 'courtyard' || spec.layout === 'winding_canyon' || spec.layout === 'chasm' || spec.layout === 'open')
    const isCityVehicleProp = theme === 'city' && ['city_car', 'hover_car'].includes(prop.type)
    const isCitySidewalkOnlyProp =
      theme === 'city' &&
      [
        'street_light',
        'traffic_light',
        'fire_hydrant',
        'newsstand',
        'phone_booth',
        'bus_stop',
        'neon_kiosk',
        'metro_entrance',
        'market_stall',
        'dumpster',
        'pillar',
        'statue',
        'obelisk',
      ].includes(prop.type)
    const isValidCitySurfaceForProp = (px: number, pz: number, allowCrosswalk = true): boolean => {
      if (theme !== 'city') return true
      // Paved courtyard/plaza/boulevard overrides & elevated platforms already cover the street texture
      if (heights[pz * w + px] !== 0 || floorOverrideMap.has(`${px},${pz}`)) return true
      if (isCitySidewalkOnlyProp) return isCitySidewalkX(px, w)
      if (isCityVehicleProp) return isCityRoadLaneX(px, w) && (allowCrosswalk || !isCityCrosswalkZ(pz, d))
      return true
    }
    const canPlacePropAt = (px: number, pz: number) =>
      inBounds(ctx, px, pz) &&
      heights[pz * w + px] >= 0 &&
      ctx.cells[pz * w + px] === 0 &&
      !isNarrowPassageOrPocket(ctx, heights, px, pz) &&
      (!forbidElevatedFurnitureHere || heights[pz * w + px] === 0) &&
      (!isOutdoorOnlyProp || !floorOverrideMap.has(`${px},${pz}`)) &&
      (!canBuildWalkableStructures || !structureInteriorKeySet.has(`${px},${pz}`)) &&
      isValidCitySurfaceForProp(px, pz)

    // Helper for structured multi-tile / single-tile formation placement
    const isTowerFootprint = prop.type === 'skyscraper' || prop.type === 'arcology_spire'
    const canFitFormationAt = (px: number, pz: number, fw = 1, fd = 1): boolean => {
      for (let dz = 0; dz < fd; dz++) {
        for (let dx = 0; dx < fw; dx++) {
          const tx = px + dx
          const tz = pz + dz
          if (
            !inBounds(ctx, tx, tz) ||
            heights[tz * w + tx] < 0 ||
            ctx.cells[tz * w + tx] !== 0 ||
            partySpawns.some((sp) => sp.x === tx && sp.z === tz) ||
            exits.some((e) => e.x === tx && e.z === tz) ||
            (forbidElevatedFurnitureHere && heights[tz * w + tx] !== 0) ||
            (isOutdoorOnlyProp && floorOverrideMap.has(`${tx},${tz}`))
          ) {
            return false
          }
        }
      }
      return true
    }

    const occupyFormationProp = (px: number, pz: number, rot: number, preferW = 1, preferD = 1): boolean => {
      if (isTowerFootprint) {
        if (canFitFormationAt(px, pz, 2, 2)) {
          return occupy(ctx, { type: prop.type, x: px, z: pz, w: 2, d: 2, rot, h: prop.type === 'arcology_spire' ? 4.6 : 4.2 })
        }
        if (canFitFormationAt(px, pz, 1, 1)) {
          return occupy(ctx, { type: prop.type, x: px, z: pz, rot, h: prop.type === 'arcology_spire' ? 4.4 : 4.0 })
        }
        return false
      }
      if (preferW > 1 || preferD > 1) {
        if (canFitFormationAt(px, pz, preferW, preferD)) {
          return occupy(ctx, { type: prop.type, x: px, z: pz, w: preferW, d: preferD, rot })
        }
      }
      const isTwoByOneFurn = ['table', 'bar_counter', 'bed', 'planning_map_table', 'pew_bench'].includes(prop.type)
      if (isTwoByOneFurn && preferW === 1 && preferD === 1 && canFitFormationAt(px, pz, 2, 1)) {
        return occupy(ctx, { type: prop.type, x: px, z: pz, w: 2, d: 1, rot })
      }
      if (!canFitFormationAt(px, pz, 1, 1)) return false
      return occupy(ctx, {
        type: prop.type,
        x: px,
        z: pz,
        rot,
        h:
          prop.type === 'tree' || prop.type === 'palm_tree' || prop.type === 'alpine_pine'
            ? 3.2
            : prop.type === 'split_rail_fence'
              ? 0.75
              : undefined,
      })
    }

    // 4a. Explicit Line Formation: (prop.x, prop.z) -> (prop.endX, prop.endZ)
    if (isExplicitLine) {
      const x1 = Math.max(1, Math.min(w - 2, prop.x!))
      const z1 = Math.max(1, Math.min(d - 2, prop.z!))
      const x2 = Math.max(1, Math.min(w - 2, prop.endX!))
      const z2 = Math.max(1, Math.min(d - 2, prop.endZ!))
      const lineRot = prop.rot ?? (Math.abs(x2 - x1) >= Math.abs(z2 - z1) ? 90 : 0)
      for (let k = 0; k < targetCount; k++) {
        const t = targetCount === 1 ? 0 : k / (targetCount - 1)
        const px = Math.round(x1 + (x2 - x1) * t)
        const pz = Math.round(z1 + (z2 - z1) * t)
        if (!occupyFormationProp(px, pz, lineRot)) {
          // Try +-1 perpendicular nudge if an exit/stair sits directly on the interpolated tile
          const perp = Math.abs(x2 - x1) >= Math.abs(z2 - z1) ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]
          for (const [dx, dz] of perp) {
            if (occupyFormationProp(px + dx, pz + dz, lineRot)) break
          }
        }
      }
      continue
    }

    // 4b. Directional Rows, Avenue Flanks, Lines, Convoys, Sidewalks, Market Rows, Colonnades & Barricades
    if (isFormationZone) {
      const midX = Math.floor(w / 2)
      const midZ = Math.floor(d / 2)
      const isVehicle = ['city_car', 'hover_car', 'coal_cart', 'merchant_wagon', 'prairie_cart', 'siege_catapult'].includes(prop.type)
      const fw = isTowerFootprint ? 2 : 1
      const fd = isTowerFootprint ? 2 : 1

      // Detect whether map street runs predominantly E-W vs N-S (city floor texture always runs N-S unless explicit E-W stone boulevard exists)
      let nsRoadHits = 0
      let ewRoadHits = 0
      for (let z = 2; z < d - 2; z++) {
        if (['stone', 'metal', 'sandstone'].includes(floorOverrideMap.get(`${midX},${z}`) ?? '')) nsRoadHits++
      }
      for (let x = 2; x < w - 2; x++) {
        if (['stone', 'metal', 'sandstone'].includes(floorOverrideMap.get(`${x},${midZ}`) ?? '')) ewRoadHits++
      }
      const roadIsEW =
        theme === 'city'
          ? ewRoadHits > nsRoadHits + 2 || (spec.layout === 'boulevard' && w >= d + 5)
          : w >= d + 4 || ewRoadHits > nsRoadHits + 2
      const citySidewalkXs = theme === 'city' ? getCitySidewalkColumns(w, 2, w - 3) : []
      const cityLaneXs = theme === 'city' ? getCityDrivingLaneColumns(w, 2, w - 3) : []

      const citySidewalkRotFor = (rx: number, fallbackRot: number): number =>
        theme === 'city' && !roadIsEW && isCitySidewalkX(rx, w) ? citySidewalkFacingRot(prop.type, rx, w, fallbackRot) : fallbackRot

      const placeRowX = (rowZs: number[], rot: number, defaultStep: number, marginX = 2) => {
        const minX = marginX
        const maxX = Math.max(minX, w - marginX - fw)
        const span = Math.max(1, maxX - minX)
        const step = Math.max(fw, prop.spacing ?? Math.max(defaultStep, Math.floor(span / Math.max(1, targetCount))))
        const totalSpan = Math.min(span, (targetCount - 1) * step)
        const startX = Math.max(minX, Math.floor((w - fw - totalSpan) / 2))
        let placed = 0
        for (let i = 0; i < targetCount; i++) {
          const basePx = Math.min(maxX, startX + i * step)
          let rowPlaced = false
          for (const dx of [0, -1, 1, -2, 2]) {
            const px = Math.max(minX, Math.min(maxX, basePx + dx))
            for (const rz of rowZs) {
              if (isValidCitySurfaceForProp(px, rz) && occupyFormationProp(px, rz, rot)) {
                placed++
                rowPlaced = true
                break
              }
            }
            if (rowPlaced) break
          }
        }
        return placed
      }

      const placeRowZ = (rowXs: number[], rot: number, defaultStep: number, marginZ = 2, autoSidewalkRot = false) => {
        const minZ = marginZ
        const maxZ = Math.max(minZ, d - marginZ - fd)
        const span = Math.max(1, maxZ - minZ)
        const step = Math.max(fd, prop.spacing ?? Math.max(defaultStep, Math.floor(span / Math.max(1, targetCount))))
        const totalSpan = Math.min(span, (targetCount - 1) * step)
        const startZ = Math.max(minZ, Math.floor((d - fd - totalSpan) / 2))
        let placed = 0
        for (let i = 0; i < targetCount; i++) {
          let pz = Math.min(maxZ, startZ + i * step)
          if (isCityVehicleProp && isCityCrosswalkZ(pz, d)) {
            if (pz + 1 <= maxZ && !isCityCrosswalkZ(pz + 1, d)) pz += 1
            else if (pz - 1 >= minZ && !isCityCrosswalkZ(pz - 1, d)) pz -= 1
          }
          for (const rx of rowXs) {
            const effRot = autoSidewalkRot && prop.rot === undefined ? citySidewalkRotFor(rx, rot) : rot
            if (isValidCitySurfaceForProp(rx, pz) && occupyFormationProp(rx, pz, effRot)) {
              placed++
              break
            }
          }
        }
        return placed
      }

      if (prop.placement === 'row_north') {
        placeRowX([1, 2, 3], prop.rot ?? 0, isTowerFootprint ? 4 : 3, 1)
        continue
      }
      if (prop.placement === 'row_south') {
        placeRowX([Math.max(2, d - 2 - fd), Math.max(2, d - 3 - fd), Math.max(2, d - 4 - fd)], prop.rot ?? 180, isTowerFootprint ? 4 : 3, 1)
        continue
      }
      if (prop.placement === 'row_west') {
        placeRowZ([1, 2, 3], prop.rot ?? 90, isTowerFootprint ? 4 : 3, 2)
        continue
      }
      if (prop.placement === 'row_east') {
        placeRowZ([Math.max(2, w - 1 - fw), Math.max(2, w - 2 - fw), Math.max(2, w - 3 - fw)], prop.rot ?? 270, isTowerFootprint ? 4 : 3, 2)
        continue
      }
      if (prop.placement === 'avenue_flank') {
        const perSide = Math.ceil(targetCount / 2)
        const step = Math.max(fw + 1, prop.spacing ?? (isTowerFootprint ? 4 : 3))
        if (roadIsEW) {
          const span = Math.max(1, w - 4 - fw)
          const st = prop.spacing ? step : Math.max(fw + 1, Math.floor(span / Math.max(1, perSide)))
          const startX = Math.max(2, Math.floor((w - fw - (perSide - 1) * st) / 2))
          const ewNorthZs = spec.layout === 'boulevard' ? [Math.max(1, midZ - 3)] : [1, 2]
          const ewSouthZs = spec.layout === 'boulevard' ? [Math.min(d - 2 - fd, midZ + 3)] : [Math.max(2, d - 1 - fd), Math.max(2, d - 2 - fd)]
          const ewNorthRot = prop.rot ?? (prop.type === 'street_light' ? 270 : 0)
          const ewSouthRot = prop.rot ?? (prop.type === 'street_light' ? 90 : 180)
          let placed = 0
          for (let i = 0; i < perSide && placed < targetCount; i++) {
            const px = Math.min(w - 2 - fw, startX + i * st)
            if (ewNorthZs.some((nz) => occupyFormationProp(px, nz, ewNorthRot))) placed++
            if (placed < targetCount && ewSouthZs.some((sz) => occupyFormationProp(px, sz, ewSouthRot))) placed++
          }
        } else {
          const span = Math.max(1, d - 5 - fd)
          const st = prop.spacing ? step : Math.max(fd + 1, Math.floor(span / Math.max(1, perSide)))
          const startZ = Math.max(2, Math.floor((d - fd - (perSide - 1) * st) / 2))
          const leftSidewalkX = theme === 'city' && citySidewalkXs.length >= 1 ? citySidewalkXs[0] : 1
          const leftAltX = theme === 'city' && citySidewalkXs.length >= 3 ? citySidewalkXs[2] : 2
          const rightSidewalkX = theme === 'city' && citySidewalkXs.length >= 2 ? citySidewalkXs[1] : Math.max(2, w - 1 - fw)
          const rightAltX = theme === 'city' && citySidewalkXs.length >= 4 ? citySidewalkXs[3] : Math.max(2, w - 2 - fw)
          const trySidewalkPair = (x1: number, x2: number, pz: number, fallbackRot: number): boolean => {
            for (const cx of [x1, x2]) {
              if (
                isValidCitySurfaceForProp(cx, pz) &&
                occupyFormationProp(cx, pz, prop.rot ?? citySidewalkRotFor(cx, fallbackRot))
              ) {
                return true
              }
            }
            return false
          }
          let placed = 0
          for (let i = 0; i < perSide && placed < targetCount; i++) {
            const pz = Math.min(d - 3 - fd, startZ + i * st)
            if (trySidewalkPair(leftSidewalkX, leftAltX, pz, 90)) placed++
            if (placed < targetCount && trySidewalkPair(rightSidewalkX, rightAltX, pz, 270)) placed++
          }
        }
        continue
      }
      if (prop.placement === 'line_ns') {
        const laneXs =
          theme === 'city' && (isVehicle || isCitySidewalkOnlyProp)
            ? isVehicle
              ? (cityLaneXs.length ? cityLaneXs : [midX])
              : (citySidewalkXs.length ? citySidewalkXs : [midX])
            : [typeof prop.x === 'number' ? Math.max(1, Math.min(w - 2, prop.x)) : isVehicle ? Math.max(2, midX - 1) : midX]
        const primary = laneXs[0]
        placeRowZ(theme === 'city' ? laneXs : [primary, primary + 1, primary - 1], prop.rot ?? 0, prop.spacing ?? 3, 2, theme === 'city' && isCitySidewalkOnlyProp)
        continue
      }
      if (prop.placement === 'line_ew') {
        const laneZ = typeof prop.z === 'number' ? Math.max(1, Math.min(d - 2, prop.z)) : isVehicle ? midZ : Math.max(3, Math.floor(d * 0.44))
        placeRowX([laneZ, laneZ - 1, laneZ + 1], prop.rot ?? 90, prop.spacing ?? 3, 2)
        continue
      }
      if (prop.placement === 'convoy') {
        if (roadIsEW) {
          const laneZ = typeof prop.z === 'number' ? Math.max(2, Math.min(d - 3, prop.z)) : Math.max(2, midZ - 1)
          placeRowX([laneZ, laneZ + 2, laneZ + 1], prop.rot ?? 90, prop.spacing ?? 3, 2)
        } else if (theme === 'city' && cityLaneXs.length > 0) {
          placeRowZ(cityLaneXs, prop.rot ?? 0, prop.spacing ?? 3, 2)
        } else {
          const laneX = typeof prop.x === 'number' ? Math.max(2, Math.min(w - 3, prop.x)) : Math.max(2, midX - 1)
          placeRowZ([laneX, laneX + 2, laneX + 1], prop.rot ?? 0, prop.spacing ?? 3, 2)
        }
        continue
      }
      if (prop.placement === 'curbside') {
        if (roadIsEW) {
          const rowZs = isVehicle ? [Math.max(2, midZ - 2), Math.min(d - 3, midZ + 2)] : [Math.max(2, midZ - 3), Math.min(d - 3, midZ + 3)]
          placeRowX(rowZs, prop.rot ?? 90, prop.spacing ?? 3, 2)
        } else if (theme === 'city') {
          const rowXs = isVehicle
            ? (cityLaneXs.length ? cityLaneXs : [Math.max(2, midX - 2), Math.min(w - 3, midX + 2)])
            : (citySidewalkXs.length ? citySidewalkXs : [Math.max(2, midX - 3), Math.min(w - 3, midX + 3)])
          placeRowZ(rowXs, prop.rot ?? 0, prop.spacing ?? 3, 2, !isVehicle)
        } else {
          const rowXs = isVehicle ? [Math.max(2, midX - 2), Math.min(w - 3, midX + 2)] : [Math.max(2, midX - 3), Math.min(w - 3, midX + 3)]
          placeRowZ(rowXs, prop.rot ?? 0, prop.spacing ?? 3, 2)
        }
        continue
      }
      if (prop.placement === 'sidewalk_row') {
        if (roadIsEW) {
          placeRowX([Math.max(2, midZ - 3), Math.max(2, midZ - 4)], prop.rot ?? 0, prop.spacing ?? 3, 2)
        } else if (theme === 'city' && citySidewalkXs.length > 0) {
          placeRowZ(citySidewalkXs, prop.rot ?? 90, prop.spacing ?? 3, 2, true)
        } else {
          placeRowZ([Math.max(2, midX - 3), Math.max(2, midX - 4), Math.min(w - 3, midX + 3)], prop.rot ?? 90, prop.spacing ?? 3, 2)
        }
        continue
      }
      if (prop.placement === 'market_row') {
        const rowZ = typeof prop.z === 'number' ? Math.max(2, Math.min(d - 3, prop.z)) : Math.max(3, Math.floor(d * 0.36))
        if (theme === 'city' && !roadIsEW && citySidewalkXs.length > 0) {
          placeRowZ(citySidewalkXs, prop.rot ?? 90, prop.spacing ?? 3, 2, true)
        } else {
          placeRowX([rowZ, Math.min(d - 3, rowZ + 3)], prop.rot ?? 0, prop.spacing ?? 3, 2)
        }
        continue
      }
      if (prop.placement === 'colonnade') {
        const pairs = Math.ceil(targetCount / 2)
        const span = Math.max(1, d - 6)
        const step = Math.max(2, prop.spacing ?? Math.max(2, Math.floor(span / Math.max(1, pairs))))
        const startZ = Math.max(2, Math.floor((d - (pairs - 1) * step) / 2))
        const leftX = theme === 'city' && citySidewalkXs.length >= 1 ? citySidewalkXs[0] : Math.max(2, midX - 3)
        const rightX = theme === 'city' && citySidewalkXs.length >= 2 ? citySidewalkXs[1] : Math.min(w - 3, midX + 3)
        let placed = 0
        for (let i = 0; i < pairs && placed < targetCount; i++) {
          const pz = Math.min(d - 3, startZ + i * step)
          if (isValidCitySurfaceForProp(leftX, pz) && occupyFormationProp(leftX, pz, prop.rot ?? citySidewalkRotFor(leftX, 90))) placed++
          if (placed < targetCount && isValidCitySurfaceForProp(rightX, pz) && occupyFormationProp(rightX, pz, prop.rot ?? citySidewalkRotFor(rightX, 270))) placed++
        }
        continue
      }
      if (prop.placement === 'barricade_line') {
        let bz = typeof prop.z === 'number' ? Math.max(2, Math.min(d - 3, prop.z)) : Math.max(3, Math.floor(d * 0.45))
        if (theme === 'city' && isCityCrosswalkZ(bz, d) && bz + 1 < d - 3) bz += 1
        placeRowX([bz, bz + 1, bz - 1], prop.rot ?? 0, prop.spacing ?? 1, 3)
        continue
      }
      if (prop.placement === 'encampment_ring') {
        const rad = Math.max(3, Math.min(6, Math.round(Math.min(w, d) * 0.28)))
        for (let i = 0; i < targetCount; i++) {
          const ang = (i * Math.PI * 2) / Math.max(1, targetCount) + Math.PI / 6
          const px = Math.round(midX + Math.cos(ang) * rad)
          const pz = Math.round(midZ + Math.sin(ang) * rad)
          const rot = (Math.round(((ang * 180) / Math.PI + 180) / 90) * 90) % 360
          occupyFormationProp(px, pz, prop.rot ?? rot)
        }
        continue
      }
      if (prop.placement === 'ambush_corridor') {
        const pairs = Math.ceil(targetCount / 2)
        const span = Math.max(2, d - 6)
        const step = Math.max(2, prop.spacing ?? Math.max(2, Math.floor(span / Math.max(1, pairs))))
        const startZ = Math.max(3, Math.floor((d - (pairs - 1) * step) / 2))
        let placed = 0
        for (let i = 0; i < pairs && placed < targetCount; i++) {
          const pz = Math.min(d - 3, startZ + i * step)
          const lx = Math.max(2, midX - 3 + (i % 2 === 0 ? 0 : -1))
          const rx = Math.min(w - 3, midX + 3 + (i % 2 === 0 ? 1 : 0))
          if (occupyFormationProp(lx, pz, prop.rot ?? 90)) placed++
          if (placed < targetCount && occupyFormationProp(rx, pz, prop.rot ?? 270)) placed++
        }
        continue
      }
      if (prop.placement === 'ritual_circle') {
        if (targetCount === 1) {
          occupyFormationProp(midX, midZ, prop.rot ?? 0)
          continue
        }
        const rad = 3
        for (let i = 0; i < targetCount; i++) {
          const ang = (i * Math.PI * 2) / targetCount
          const px = Math.round(midX + Math.cos(ang) * rad)
          const pz = Math.round(midZ + Math.sin(ang) * rad)
          const rot = (Math.round(((ang * 180) / Math.PI + 90) / 90) * 90) % 360
          occupyFormationProp(px, pz, prop.rot ?? rot)
        }
        continue
      }
      if (prop.placement === 'siege_line') {
        const sz = typeof prop.z === 'number' ? Math.max(2, Math.min(d - 4, prop.z)) : Math.max(2, Math.floor(d * 0.28))
        placeRowX([sz, sz + 1, Math.max(2, sz - 1)], prop.rot ?? 180, prop.spacing ?? 3, 2)
        continue
      }
    }

    // 5. Special Case: Symmetrical Flanking Colonnades / Streetlights / Statues / Suits of Armor / Banquet Tables
    if (effectiveZone === 'flanking' && targetCount >= 2 && prop.x === undefined) {
      const midX = Math.floor(w / 2)
      const isUrban = theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk'
      const spanX = isUrban && ['city_car', 'hover_car'].includes(prop.type)
        ? 1
        : isUrban
          ? 3
          : Math.max(2, Math.min(4, Math.floor(w * 0.22)))
      const placeFlankTable = (tx: number, tz: number) => {
        const tier = heights[tz * w + tx]
        if (
          inBounds(ctx, tx + 1, tz) &&
          heights[tz * w + tx + 1] === tier &&
          !isNarrowPassageOrPocket(ctx, heights, tx + 1, tz) &&
          (!forbidElevatedFurnitureHere || tier === 0) &&
          occupy(ctx, { type: 'table', x: tx, z: tz, w: 2, d: 1, rot: 0 })
        ) {
          return true
        }
        if (
          inBounds(ctx, tx - 1, tz) &&
          heights[tz * w + tx - 1] === tier &&
          !isNarrowPassageOrPocket(ctx, heights, tx - 1, tz) &&
          (!forbidElevatedFurnitureHere || tier === 0) &&
          occupy(ctx, { type: 'table', x: tx - 1, z: tz, w: 2, d: 1, rot: 0 })
        ) {
          return true
        }
        return occupy(ctx, { type: 'table', x: tx, z: tz, rot: 0 })
      }
      const pairs = Math.floor(targetCount / 2)
      const citySidewalkPair = theme === 'city' ? getCitySidewalkColumns(w, 2, w - 3) : []
      const cityLanePair = theme === 'city' ? getCityDrivingLaneColumns(w, 2, w - 3) : []
      for (let pairIdx = 0; pairIdx < pairs; pairIdx++) {
        let tz = Math.min(d - 4, Math.max(3, Math.floor(d * (0.26 + (pairIdx * 0.44) / Math.max(1, pairs)))))
        if (isCityVehicleProp && isCityCrosswalkZ(tz, d) && tz + 1 < d - 3) tz += 1
        let leftX = midX - spanX
        let rightX = midX + spanX
        if (theme === 'city') {
          if (['city_car', 'hover_car'].includes(prop.type) && cityLanePair.length >= 2) {
            leftX = cityLanePair[0]
            rightX = cityLanePair[1]
          } else if (citySidewalkPair.length >= 2) {
            leftX = citySidewalkPair[0]
            rightX = citySidewalkPair[1]
          }
        }
        const leftRot = ['city_car', 'hover_car'].includes(prop.type)
          ? 0
          : prop.type === 'table'
            ? 0
            : theme === 'city' && isCitySidewalkX(leftX, w)
              ? citySidewalkFacingRot(prop.type, leftX, w, 90)
              : 90
        const rightRot = ['city_car', 'hover_car'].includes(prop.type)
          ? 180
          : prop.type === 'table'
            ? 0
            : theme === 'city' && isCitySidewalkX(rightX, w)
              ? citySidewalkFacingRot(prop.type, rightX, w, 270)
              : 270
        if (canPlacePropAt(leftX, tz)) {
          if (prop.type === 'table') {
            placeFlankTable(leftX, tz)
          } else {
            occupy(ctx, { type: prop.type, x: leftX, z: tz, rot: leftRot })
          }
        }
        if (canPlacePropAt(rightX, tz)) {
          if (prop.type === 'table') {
            placeFlankTable(rightX, tz)
          } else {
            occupy(ctx, { type: prop.type, x: rightX, z: tz, rot: rightRot })
          }
        }
      }
      if (targetCount % 2 === 0) continue
    }

    // 6. Special Case: Ritual Ring / Circle Formation
    if (effectiveZone === 'ring' && targetCount >= 3 && prop.x === undefined) {
      const cx = (w - 1) / 2
      const cz = (d - 1) / 2
      const rad = Math.max(3, Math.min(5, Math.min(w, d) * 0.26))
      for (let k = 0; k < targetCount; k++) {
        const ang = (k * Math.PI * 2) / targetCount
        const rx = Math.round(cx + Math.cos(ang) * rad)
        const rz = Math.round(cz + Math.sin(ang) * rad)
        if (canPlacePropAt(rx, rz)) {
          occupy(ctx, { type: prop.type, x: rx, z: rz, rot: (Math.round(((ang * 180) / Math.PI + 90) / 90) * 90) % 360 })
        }
      }
      continue
    }

    let clusterAnchor: GridPoint | null = null
    for (let k = 0; k < targetCount; k++) {
      let cands: GridPoint[] = []
      const allowCell = (x: number, z: number) => !isCenterAisle(x, z) && canPlacePropAt(x, z)

      if (isHeavyDefense) {
        cands = freeCells(ctx, (x, z) => isDropEdge(x, z) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2)
        if (!cands.length) break
      } else if (isPerimeterFence) {
        cands = freeCells(ctx, (x, z) => isDropEdge(x, z))
        if (!cands.length) break
      } else if (isWaterCoastalProp) {
        cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && nearWaterTile(x, z, 2) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2)
        if (!cands.length) {
          cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && (x <= 2 || x >= w - 3 || z <= 2) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2)
        }
        if (!cands.length) break
      } else if (isSecurityTurret) {
        cands = candidatesForZone('corner', prop.x, prop.z, (x, z) => nearStructuralWall(x, z) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 4)
        if (!cands.length) break
      } else if (isWallFurniture) {
        cands = candidatesForZone('edge', prop.x, prop.z, (x, z) => nearStructuralWall(x, z) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2.5)
        if (!cands.length) {
          cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && nearStructuralWall(x, z) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2.5)
        }
        if (!cands.length) break
      } else if (isStreetCurbside) {
        const midX = Math.floor(w / 2)
        const isUrban = theme === 'city' || theme === 'cyberpunk' || theme === 'steampunk'
        if (isUrban) {
          const isVehicle = ['city_car', 'hover_car'].includes(prop.type)
          cands = freeCells(
            ctx,
            (x, z) =>
              heights[z * w + x] === 0 &&
              allowCell(x, z) &&
              minDistToSameType(x, z, prop.type) >= 3 &&
              (theme === 'city'
                ? isVehicle
                  ? isCityRoadLaneX(x, w) && !isCityCrosswalkZ(z, d)
                  : isCitySidewalkX(x, w)
                : isVehicle
                  ? Math.abs(x - midX) === 1 || Math.abs(x - midX) === 2
                  : Math.abs(x - midX) === 3 || nearStructuralWall(x, z))
          )
        } else {
          cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && nearStructuralWall(x, z) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2.5)
        }
        if (!cands.length) break
      } else if (isEcologicalUnderbrush) {
        cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && nearNaturalAnchor(x, z) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2)
        if (!cands.length) {
          cands = candidatesForZone('edge', prop.x, prop.z, (x, z) => allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2)
        }
        if (!cands.length) break
      } else if (isSupplyCluster) {
        if (clusterAnchor && k > 0 && k % 3 !== 0) {
          cands = freeCells(
            ctx,
            (x, z) =>
              heights[z * w + x] >= 0 &&
              Math.abs(x - clusterAnchor!.x) <= 1 &&
              Math.abs(z - clusterAnchor!.z) <= 1 &&
              allowCell(x, z)
          )
        }
        if (!cands.length) {
          cands = freeCells(ctx, (x, z) => heights[z * w + x] >= 0 && nearStructuralWall(x, z) && allowCell(x, z) && minDistToSameType(x, z, prop.type) >= 2)
        }
        if (!cands.length) break
      } else {
        const minSpacing = ['tree', 'palm_tree', 'alpine_pine', 'saguaro_cactus', 'lollipop_tree', 'table'].includes(prop.type) ? 3 : 2.2
        cands = candidatesForZone(effectiveZone, prop.x, prop.z, (x, z) => allowCell(x, z) && minDistToSameType(x, z, prop.type) >= minSpacing)
        if (!cands.length && typeof prop.x === 'number' && typeof prop.z === 'number') {
          cands = candidatesForZone(undefined, prop.x, prop.z, (x, z) => allowCell(x, z))
        }
        if (!cands.length) break
      }

      // Deterministic even distribution within candidate set instead of random scatter
      const detIdx =
        typeof prop.x === 'number' && typeof prop.z === 'number'
          ? 0
          : Math.min(cands.length - 1, Math.floor(((k + 0.5) * cands.length) / Math.max(1, targetCount)))
      const p = cands[detIdx]
      if (!clusterAnchor || k % 3 === 0) clusterAnchor = p

      const chosenRot =
        prop.rot !== undefined
          ? prop.rot
          : isHeavyDefense
            ? isDropEdge(p.x, p.z)
              ? outwardPerimeterRot(p.x, p.z)
              : structuralWallFacingRot(p.x, p.z)
            : isPerimeterFence
              ? isVoidCell(p.x - 1, p.z)
                ? 90
                : isVoidCell(p.x + 1, p.z)
                  ? 270
                  : isVoidCell(p.x, p.z + 1)
                    ? 180
                    : 0
              : isWallFurniture || isSecurityTurret
                ? structuralWallFacingRot(p.x, p.z)
                : isStreetCurbside && ['city_car', 'hover_car'].includes(prop.type)
                  ? theme === 'city'
                    ? cityTileU(p.x, w) < 0.5 ? 180 : 0
                    : p.x < w / 2 ? 0 : 180
                  : theme === 'city' && isCitySidewalkOnlyProp && heights[p.z * w + p.x] === 0 && !floorOverrideMap.has(`${p.x},${p.z}`) && isCitySidewalkX(p.x, w)
                    ? citySidewalkFacingRot(prop.type, p.x, w, 0)
                    : isCoverBarrier || prop.type === 'table' || isFocalCenterpiece
                      ? 0
                      : nearStructuralWall(p.x, p.z)
                        ? structuralWallFacingRot(p.x, p.z)
                        : 0

      if (prop.type === 'water' || prop.type === 'pit') {
        if (prop.type === 'water') blob(ctx, p.x, p.z, 1, 'water')
        else occupy(ctx, { type: 'pit', x: p.x, z: p.z, w: 1, d: 1 })
      } else if (prop.type === 'table') {
        const tier = heights[p.z * w + p.x]
        const canFitWideTable =
          inBounds(ctx, p.x + 1, p.z) &&
          heights[p.z * w + p.x + 1] === tier &&
          !isNarrowPassageOrPocket(ctx, heights, p.x + 1, p.z) &&
          (!isOutdoorOnlyProp || !floorOverrideMap.has(`${p.x + 1},${p.z}`)) &&
          (!canBuildWalkableStructures || !structureInteriorKeySet.has(`${p.x + 1},${p.z}`))
          ; (canFitWideTable && occupy(ctx, { type: 'table', x: p.x, z: p.z, w: 2, d: 1, rot: chosenRot })) ||
            occupy(ctx, { type: 'table', x: p.x, z: p.z, rot: chosenRot })
      } else if (prop.type === 'sarcophagus') {
        occupy(ctx, { type: 'sarcophagus', x: p.x, z: p.z, w: 2, d: 1, rot: prop.rot ?? 0 }) || occupy(ctx, { type: 'sarcophagus', x: p.x, z: p.z, rot: prop.rot ?? 0 })
      } else if (prop.type === 'archway') {
        occupy(ctx, { type: 'archway', x: p.x, z: p.z, w: 2, d: 1, rot: prop.rot ?? 0 })
      } else if (prop.type === 'crystal') {
        occupy(ctx, { type: 'crystal', x: p.x, z: p.z, h: 1.4 })
      } else if (prop.type === 'split_rail_fence') {
        occupy(ctx, { type: 'split_rail_fence', x: p.x, z: p.z, rot: chosenRot, h: 0.75, preserveType: true })
      } else if (isTowerFootprint) {
        occupyFormationProp(p.x, p.z, chosenRot, 2, 2)
      } else {
        occupy(ctx, {
          type: prop.type,
          x: p.x,
          z: p.z,
          rot: chosenRot,
          h: prop.type === 'tree' || prop.type === 'palm_tree' || prop.type === 'alpine_pine' ? 3.4 : prop.type === 'rock' ? 0.9 : undefined,
        })
      }
    }
  }

  // Validate and repair all stairs, approaches, and landings before connectivity runs
  sanitizeStairsAndLandings(ctx, heights, surfaces)

  // 8. Connectivity: carve until every exit / enemy / npc / interactable is reachable from the entry
  const partialScene = (): SceneBlueprint => ({ ...baseScene(), obstacles: ctx.obstacles, interactables: ctx.interactables, surfaces, heights })
  const baseScene = (): SceneBlueprint => ({
    id,
    name: spec.name,
    description: spec.description,
    theme,
    layout: spec.layout,
    width: w,
    depth: d,
    floorColor: THEME_AMBIENT[theme].floor,
    ambient: ambientFor(theme, spec.mood, spec),
    obstacles: [],
    interactables: [],
    lights: [],
    partySpawns,
    enemies,
    npcs,
    exits,
  })
  const targets: GridPoint[] = [...exits, ...enemies, ...npcs]
  for (let pass = 0; pass < 40; pass++) {
    const g = buildGrid(partialScene())
    const field = flood(g, partySpawns[0])
    const reachable = (p: GridPoint) => Number.isFinite(field.dist[idx(g, p.x, p.z)])
    const accessReachable = (it: Interactable) => [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dz]) => inBounds(g, it.x + dx, it.z + dz) && reachable({ x: it.x + dx, z: it.z + dz }))
    const bad = targets.find((t) => !reachable(t)) ?? ctx.interactables.find((it) => !it.hidden && !accessReachable(it))
    if (!bad) break
    // Ensure the target tile itself is cleared of obstacles and on ground height
    if (ctx.cells[idx(ctx, bad.x, bad.z)] === 1 && !ctx.interactables.some((it) => it.x === bad.x && it.z === bad.z)) {
      clearCell(ctx, bad.x, bad.z)
    }
    if (theme !== 'ocean' && theme !== 'space' && theme !== 'sky') {
      heights[idx(ctx, bad.x, bad.z)] = 0
    }
    // Carve a corridor from the unreachable target toward the entry, preferring to route around protected structure walls
    let x = bad.x
    let z = bad.z
    const tx = partySpawns[0].x
    const tz = partySpawns[0].z
    let steps = 0
    while ((x !== tx || z !== tz) && steps++ < 80) {
      const prevX = x
      const prevZ = z
      const prevH = heights[idx(ctx, x, z)]
      const dx = Math.sign(tx - x)
      const dz = Math.sign(tz - z)
      if (dx !== 0 && dz !== 0) {
        const nextXIdx = idx(ctx, x + dx, z)
        const nextZIdx = idx(ctx, x, z + dz)
        if (protectedWallCells.has(nextXIdx) && !protectedWallCells.has(nextZIdx)) {
          z += dz
        } else if (protectedWallCells.has(nextZIdx) && !protectedWallCells.has(nextXIdx)) {
          x += dx
        } else if (Math.abs(tx - x) > Math.abs(tz - z)) {
          x += dx
        } else {
          z += dz
        }
      } else if (Math.abs(tx - x) > Math.abs(tz - z)) {
        x += dx
      } else {
        z += dz
      }
      const ci = idx(ctx, x, z)
      const hasInteractable = ctx.interactables.some((it) => it.x === x && it.z === z)
      if (ctx.cells[ci] === 1 && !hasInteractable && (!protectedWallCells.has(ci) || pass >= 15)) clearCell(ctx, x, z)
      const wasGround = heights[ci] === 0
      if (theme !== 'ocean' && theme !== 'space' && theme !== 'sky' && heights[ci] !== 0) heights[ci] = 0
      if ((theme === 'ocean' || theme === 'space' || theme === 'sky') && heights[ci] >= 1 && prevH >= 1 && heights[ci] !== prevH) {
        const sx = heights[ci] < prevH ? x : prevX
        const sz = heights[ci] < prevH ? z : prevZ
        const hx = heights[ci] < prevH ? prevX : x
        const hz = heights[ci] < prevH ? prevZ : z
        if (
          !ctx.interactables.some((it) => it.x === sx && it.z === sz) &&
          !ctx.obstacles.some((o) => o.type === 'stairs' && o.x === sx && o.z === sz)
        ) {
          const rot = hx > sx ? 270 : hx < sx ? 90 : hz > sz ? 180 : 0
          clearCell(ctx, sx, sz)
          occupy(ctx, { type: 'stairs', x: sx, z: sz, rot })
        }
      }
      if (hasInteractable) {
        // Carve a full 3-tile orthogonal bypass lane around a blocking interactable
        const movedAlongZ = z !== prevZ
        for (const off of [1, -1]) {
          const bx = movedAlongZ ? x + off : x
          const bz = movedAlongZ ? z : z + off
          if (!inBounds(ctx, bx, bz)) continue
          const centerIdx = idx(ctx, bx, bz)
          if (heights[centerIdx] === -2 || protectedWallCells.has(centerIdx) || ctx.interactables.some((it) => it.x === bx && it.z === bz)) continue
          const bypassTiles: [number, number][] = movedAlongZ
            ? [[bx, z - 1], [bx, z], [bx, z + 1]]
            : [[x - 1, bz], [x, bz], [x + 1, bz]]
          for (const [px, pz] of bypassTiles) {
            if (!inBounds(ctx, px, pz)) continue
            const pIdx = idx(ctx, px, pz)
            if (heights[pIdx] === -2) continue
            if (ctx.cells[pIdx] === 1 && !ctx.interactables.some((it) => it.x === px && it.z === pz) && (!protectedWallCells.has(pIdx) || pass >= 15)) {
              clearCell(ctx, px, pz)
            }
            if (theme !== 'ocean' && theme !== 'space' && theme !== 'sky') heights[pIdx] = 0
          }
          break
        }
      }
      if ((wasGround || ((theme === 'ocean' || theme === 'space' || theme === 'sky') && heights[ci] >= 1)) && !hasInteractable && reachable({ x, z })) break
    }
  }

  sanitizeStairsAndLandings(ctx, heights, surfaces)

  // 8b. Region repair: every walkable floor tile must be reachable from the party, not just exits/enemies/NPCs.
  // Fixes stranded dais halves (add stairs on a 1-tier edge) and rooms cut off by water channels (lay a plank bridge).
  {
    const N = w * d
    const isProtectedRepairTile = (x: number, z: number) =>
      exits.some((e) => e.x === x && e.z === z) ||
      partySpawns.some((sp) => sp.x === x && sp.z === z) ||
      ctx.interactables.some((it) => it.x === x && it.z === z)
    const liquidAt = new Set<number>()
    const refreshLiquid = () => {
      liquidAt.clear()
      for (const s of surfaces) if (s.type === 'water' || (s.type === 'fire' && (theme === 'volcano' || theme === 'abyssal'))) liquidAt.add(s.z * w + s.x)
      for (const o of ctx.obstacles) if (o.type === 'water' || o.type === 'lava') {
        for (let x = o.x; x < o.x + (o.w ?? 1); x++) for (let z = o.z; z < o.z + (o.d ?? 1); z++) if (inBounds(ctx, x, z)) liquidAt.add(z * w + x)
      }
    }
    const CARD: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    let repairs = 0
    for (let rp = 0; rp < 30; rp++) {
      refreshLiquid()
      const g = buildGrid(partialScene())
      const field = flood(g, partySpawns[0])
      const reach = (i: number) => Number.isFinite(field.dist[i])
      const walk = (i: number) => Number.isFinite(g.cost[i])
      // Largest stranded walkable region
      const seen = new Uint8Array(N)
      let region: number[] = []
      for (let i = 0; i < N; i++) {
        if (seen[i] || !walk(i) || reach(i)) continue
        const comp: number[] = []
        const q = [i]
        seen[i] = 1
        while (q.length) {
          const c = q.pop()!
          comp.push(c)
          const cx = c % w
          const cz = (c / w) | 0
          for (const [dx, dz] of CARD) {
            const nx = cx + dx
            const nz = cz + dz
            if (!inBounds(ctx, nx, nz)) continue
            const ni = nz * w + nx
            if (seen[ni] || !walk(ni) || reach(ni)) continue
            if ((heights[ni] ?? 0) !== (heights[c] ?? 0) && !g.stairs?.has(ni) && !g.stairs?.has(c)) continue
            seen[ni] = 1
            q.push(ni)
          }
        }
        if (comp.length > region.length) region = comp
      }
      if (region.length < 2) break

      // A. Stairs across a single-tier edge between the stranded region and the reachable map
      let fixed = false
      for (const allowBackClear of [false, true]) {
        if (fixed) break
        for (const i of region) {
          if (fixed) break
          const ix = i % w
          const iz = (i / w) | 0
          for (const [dx, dz] of CARD) {
            const nx = ix + dx
            const nz = iz + dz
            if (!inBounds(ctx, nx, nz)) continue
            const ni = nz * w + nx
            if (!reach(ni) || !walk(ni)) continue
            const hi = heights[i] ?? 0
            const hn = heights[ni] ?? 0
            if (Math.abs(hi - hn) !== 1) continue
            const low = hi < hn ? i : ni
            const high = hi < hn ? ni : i
            const lx = low % w
            const lz = (low / w) | 0
            const hx = high % w
            const hz = (high / w) | 0
            const bx = lx - (hx - lx)
            const bz = lz - (hz - lz)
            if (!inBounds(ctx, bx, bz)) continue
            const backIdx = bz * w + bx
            const lowH = heights[low] ?? 0
            if (
              ctx.cells[low] !== 0 ||
              isProtectedRepairTile(lx, lz) ||
              isProtectedRepairTile(hx, hz) ||
              isProtectedRepairTile(bx, bz) ||
              g.stairs?.has(low) ||
              g.stairs?.has(high) ||
              g.stairs?.has(backIdx) ||
              liquidAt.has(low) ||
              liquidAt.has(high) ||
              liquidAt.has(backIdx) ||
              heights[backIdx] !== lowH
            ) {
              continue
            }
            if (!walk(backIdx)) {
              if (!allowBackClear || protectedWallCells.has(backIdx) || ctx.interactables.some((it) => it.x === bx && it.z === bz)) continue
              clearCell(ctx, bx, bz)
            }
            const rot = hx > lx ? 270 : hx < lx ? 90 : hz > lz ? 180 : 0
            if (occupy(ctx, { type: 'stairs', x: lx, z: lz, rot, preserveType: true })) {
              sanitizeStairsAndLandings(ctx, heights, surfaces)
              fixed = true
              break
            }
          }
        }
      }

      // B. Plank bridge over the shortest run of liquid separating the stranded region from the reachable map
      if (!fixed) {
        const prev = new Int32Array(N).fill(-2)
        const q: number[] = []
        for (const i of region) {
          prev[i] = -1
          q.push(i)
        }
        let goal = -1
        for (let qi = 0; qi < q.length && goal < 0; qi++) {
          const c = q[qi]
          const cx = c % w
          const cz = (c / w) | 0
          for (const [dx, dz] of CARD) {
            const nx = cx + dx
            const nz = cz + dz
            if (!inBounds(ctx, nx, nz)) continue
            const ni = nz * w + nx
            if (prev[ni] !== -2) continue
            if (liquidAt.has(ni) && heights[ni] > -2 && !protectedWallCells.has(ni) && !isProtectedRepairTile(nx, nz)) {
              prev[ni] = c
              q.push(ni)
            } else if (liquidAt.has(c) && walk(ni) && reach(ni)) {
              prev[ni] = c
              goal = ni
              break
            }
          }
        }
        if (goal >= 0) {
          const bridgeCells: number[] = []
          let c = prev[goal]
          while (c >= 0 && liquidAt.has(c)) {
            bridgeCells.push(c)
            c = prev[c]
          }
          if (bridgeCells.length > 0) {
            const goalH = Math.max(0, heights[goal] ?? 0)
            const startH = c >= 0 ? Math.max(0, heights[c] ?? 0) : goalH
            const bridgeH = Math.min(goalH, startH)
            const clearBridgeTile = (tx: number, tz: number) => {
              const ti = tz * w + tx
              if (!inBounds(ctx, tx, tz) || heights[ti] <= -2) return
              if (protectedWallCells.has(ti) || isProtectedRepairTile(tx, tz)) return
              clearCell(ctx, tx, tz)
              for (let si = surfaces.length - 1; si >= 0; si--) {
                if (surfaces[si].x === tx && surfaces[si].z === tz) surfaces.splice(si, 1)
              }
              heights[ti] = bridgeH
              floorOverrides.push({ x: tx, z: tz, kind: 'wood' })
            }
            const first = bridgeCells[0]
            const last = bridgeCells[bridgeCells.length - 1]
            const spanX = Math.abs((first % w) - (last % w))
            const spanZ = Math.abs(((first / w) | 0) - ((last / w) | 0))
            const perpDirs: [number, number][] =
              bridgeCells.length === 1
                ? [[0, 1], [0, -1], [1, 0], [-1, 0]]
                : spanX >= spanZ
                  ? [[0, 1], [0, -1]]
                  : [[1, 0], [-1, 0]]
            let chosenPerp: [number, number] | null = null
            for (const [pdx, pdz] of perpDirs) {
              const hasLiquidNeighbor = bridgeCells.some((bc) => {
                const nx = (bc % w) + pdx
                const nz = ((bc / w) | 0) + pdz
                const ni = nz * w + nx
                return inBounds(ctx, nx, nz) && liquidAt.has(ni) && !protectedWallCells.has(ni) && !isProtectedRepairTile(nx, nz)
              })
              if (hasLiquidNeighbor) {
                chosenPerp = [pdx, pdz]
                break
              }
            }
            for (const bc of bridgeCells) {
              const bx = bc % w
              const bz = (bc / w) | 0
              clearBridgeTile(bx, bz)
              if (chosenPerp) {
                const wx = bx + chosenPerp[0]
                const wz = bz + chosenPerp[1]
                const wi = wz * w + wx
                if (inBounds(ctx, wx, wz) && liquidAt.has(wi)) clearBridgeTile(wx, wz)
              }
            }
            fixed = true
          }
        }
      }

      // C. If still stranded, clear the shortest blockage of removable non-wall props corking an aisle/alcove
      if (!fixed) {
        const isWallOrInteractable = (tx: number, tz: number) =>
          ctx.interactables.some((it) => it.x === tx && it.z === tz) ||
          ctx.obstacles.some(
            (o) =>
              (o.type === 'wall' || o.type === 'archway' || o.type === 'stairs') &&
              tx >= o.x &&
              tx < o.x + (o.w ?? 1) &&
              tz >= o.z &&
              tz < o.z + (o.d ?? 1)
          )
        const prev = new Int32Array(N).fill(-2)
        const distObs = new Int32Array(N).fill(999999)
        const layers: number[][] = [[], [], [], [], []]
        for (const i of region) {
          prev[i] = -1
          distObs[i] = 0
          layers[0].push(i)
        }
        let goal = -1
        for (let cost = 0; cost <= 4 && goal < 0; cost++) {
          const bucket = layers[cost]
          for (let qi = 0; qi < bucket.length && goal < 0; qi++) {
            const c = bucket[qi]
            if (distObs[c] !== cost) continue
            const cx = c % w
            const cz = (c / w) | 0
            const ch = heights[c] ?? 0
            for (const [dx, dz] of CARD) {
              const nx = cx + dx
              const nz = cz + dz
              if (nx <= 0 || nx >= w - 1 || nz <= 0 || nz >= d - 1) continue
              const ni = nz * w + nx
              if (heights[ni] < 0 || liquidAt.has(ni)) continue
              if ((heights[ni] ?? 0) !== ch && !g.stairs?.has(ni) && !g.stairs?.has(c)) continue
              if (walk(ni) && reach(ni)) {
                if (cost > 0) {
                  goal = c
                  break
                }
                continue
              }
              if (protectedWallCells.has(ni) || isProtectedRepairTile(nx, nz) || isWallOrInteractable(nx, nz)) continue
              const nCost = cost + (walk(ni) ? 0 : 1)
              if (nCost <= 4 && nCost < distObs[ni]) {
                distObs[ni] = nCost
                prev[ni] = c
                layers[nCost].push(ni)
              }
            }
          }
        }
        if (goal >= 0) {
          let c = goal
          while (c >= 0 && prev[c] !== -1) {
            if (!walk(c)) clearCell(ctx, c % w, (c / w) | 0)
            c = prev[c]
          }
          fixed = true
        }
      }
      if (!fixed) break
      repairs++
    }
    if (repairs > 0) sanitizeStairsAndLandings(ctx, heights, surfaces)
  }

  // 9. Lights
  const lights: SceneLight[] = [...structureLights]
  const torchColor = theme === 'temple' ? '#ffd27a' : theme === 'crypt' ? '#7fb0ff' : '#ff9a3c'
  if (interior || theme === 'cavern' || spec.mood === 'dark' || spec.mood === 'eerie') {
    const step = Math.max(4, Math.floor((w + d) / 5))
    let k = 0
    for (const c of perimeterNoExits) {
      if ((c.x + c.z) % step !== 0) continue
      if (k++ > 7) break
      const ix = Math.min(w - 1.5, Math.max(1, c.x + (c.x === 0 ? 0.9 : c.x === w - 1 ? -0.4 : 0.25)))
      const iz = Math.min(d - 1.5, Math.max(1, c.z + (c.z === 0 ? 0.9 : c.z === d - 1 ? -0.4 : 0.25)))
      lights.push({ x: ix, z: iz, y: 1.9, color: theme === 'cavern' ? '#9b7bff' : torchColor, intensity: 6, kind: theme === 'cavern' ? 'magic' : 'torch' })
    }
  }
  for (const it of ctx.interactables) {
    if (it.type === 'brazier' || it.type === 'campfire') lights.push({ x: it.x + 0.5, z: it.z + 0.5, y: 1.2, color: '#ff8a2a', intensity: 8, kind: 'fire' })
    if (it.type === 'portal' || it.type === 'altar') lights.push({ x: it.x + 0.5, z: it.z + 0.5, y: 1.4, color: it.type === 'portal' ? '#b06bff' : '#ffd27a', intensity: 4, kind: 'magic' })
  }
  for (const obs of ctx.obstacles) {
    if (obs.type === 'crystal' && lights.length < 11) {
      lights.push({ x: obs.x + 0.5, z: obs.z + 0.5, y: 1.4, color: theme === 'cavern' ? '#a855f7' : '#38bdf8', intensity: 3.5, kind: 'magic', pulse: true })
    } else if ((obs.type === 'street_light' || obs.type === 'neon_kiosk') && lights.length < 12) {
      lights.push({
        x: obs.x + 0.5,
        z: obs.z + 0.5,
        y: obs.type === 'street_light' ? 2.5 : 1.6,
        color: obs.type === 'street_light' ? '#fde68a' : '#38bdf8',
        intensity: obs.type === 'street_light' ? 4.5 : 3.5,
        kind: obs.type === 'street_light' ? 'torch' : 'magic',
      })
    } else if ((obs.type === 'cyber_street_light' || obs.type === 'holo_billboard' || obs.type === 'plasma_generator') && lights.length < 12) {
      lights.push({
        x: obs.x + 0.5,
        z: obs.z + 0.5,
        y: obs.type === 'holo_billboard' ? 2.4 : 2.2,
        color: obs.type === 'holo_billboard' ? '#f43f5e' : obs.type === 'plasma_generator' ? '#a855f7' : '#06b6d4',
        intensity: 4.5,
        kind: 'magic',
        pulse: obs.type !== 'cyber_street_light',
      })
    } else if ((obs.type === 'gas_lamp' || obs.type === 'aether_coil' || obs.type === 'steam_boiler' || obs.type === 'tiki_torch' || obs.type === 'street_lantern') && lights.length < 12) {
      lights.push({
        x: obs.x + 0.5,
        z: obs.z + 0.5,
        y: obs.type === 'aether_coil' ? 2.3 : 2.0,
        color: obs.type === 'aether_coil' ? '#38bdf8' : '#fbbf24',
        intensity: 4.2,
        kind: obs.type === 'aether_coil' ? 'magic' : 'torch',
        pulse: true,
      })
    } else if ((obs.type === 'arcane_circle' || obs.type === 'holo_command_table' || obs.type === 'alchemist_workbench') && lights.length < 12) {
      lights.push({
        x: obs.x + 0.5,
        z: obs.z + 0.5,
        y: obs.type === 'arcane_circle' ? 0.8 : 1.4,
        color: obs.type === 'arcane_circle' ? '#a855f7' : obs.type === 'holo_command_table' ? '#22d3ee' : '#22c55e',
        intensity: 4.0,
        kind: 'magic',
        pulse: true,
      })
    }
  }

  // Remove random single-tile surface scatter clutter; ensure volcano battles still retain a cohesive magma vent patch and rock formations
  const canPlaceCohesiveSurface = (sx: number, sz: number, allowFloorOverride = false) =>
    inBounds(ctx, sx, sz) &&
    heights[sz * w + sx] >= 0 &&
    (allowFloorOverride || !floorOverrideMap.has(`${sx},${sz}`)) &&
    !partySpawns.some((sp) => Math.abs(sp.x - sx) <= 1 && Math.abs(sp.z - sz) <= 1) &&
    !exits.some((e) => Math.abs(e.x - sx) <= 1 && Math.abs(e.z - sz) <= 1)

  const ensureCohesiveSurfacePatch = (targetSurface: SurfaceType, anchorTypes: ObstacleType[]) => {
    if (surfaces.some((s) => s.type === targetSurface)) return
    const ventAnchor =
      ctx.obstacles.find((o) => anchorTypes.includes(o.type) && canPlaceCohesiveSurface(o.x + 1, o.z, true)) ??
      freeCells(ctx, (x, z) => canPlaceCohesiveSurface(x, z, true))[0] ??
      { x: Math.max(2, Math.floor(w * 0.35)), z: Math.max(2, Math.floor(d * 0.45)) }
    for (const [dx, dz] of [[0, 0], [1, 0], [0, 1]]) {
      const vx = ventAnchor.x + dx
      const vz = ventAnchor.z + dz
      if (canPlaceCohesiveSurface(vx, vz, true)) {
        surfaces.push({ x: vx, z: vz, type: targetSurface })
      }
    }
    if (!surfaces.some((s) => s.type === targetSurface)) {
      for (let z = 2; z < d - 2 && surfaces.filter((s) => s.type === targetSurface).length < 3; z++) {
        for (let x = 2; x < w - 2 && surfaces.filter((s) => s.type === targetSurface).length < 3; x++) {
          if (canPlaceCohesiveSurface(x, z, true)) {
            surfaces.push({ x, z, type: targetSurface })
          }
        }
      }
    }
  }

  if (theme === 'volcano') {
    ensureCohesiveSurfacePatch('fire', ['lava', 'rock', 'rubble'])
  } else if (theme === 'glacier') {
    ensureCohesiveSurfacePatch('ice', ['ice_crevasse', 'rock', 'stalagmite', 'crystal'])
  }

  // Guarantee volcano scenes always keep at least 2 volcanic rocks (preserveType so rock normalization doesn't erase all rocks)
  if (theme === 'volcano') {
    const existingRocks = ctx.obstacles.filter((o) => o.type === 'rock' || o.type === 'rubble').length
    if (existingRocks < 2) {
      const rockCands = freeCells(
        ctx,
        (x, z) =>
          heights[z * w + x] >= 0 &&
          !partySpawns.some((sp) => Math.abs(sp.x - x) <= 2 && Math.abs(sp.z - z) <= 2) &&
          !exits.some((e) => Math.abs(e.x - x) <= 2 && Math.abs(e.z - z) <= 2) &&
          !isNarrowPassageOrPocket(ctx, heights, x, z)
      )
      for (let r = 0; r < 2 - existingRocks && r < rockCands.length; r++) {
        const pt = rockCands[Math.floor(((r + 1) * rockCands.length) / 3)] ?? rockCands[r]
        occupy(ctx, { type: 'rock', x: pt.x, z: pt.z, preserveType: true })
      }
    }
  }

  // Final obstacle sanitization pass: strictly guarantee theme obstacle fidelity while preserving architectural structure obstacles
  for (const obs of ctx.obstacles) {
    if (!obs.preserveType) {
      obs.type = toThematicObstacle(theme, obs.type, rng)
    }
  }

  // Ensure nothing is spawned on top of an obstacle after carving
  const final: SceneBlueprint = {
    ...baseScene(),
    obstacles: ctx.obstacles,
    interactables: ctx.interactables,
    lights: lights.slice(0, 12),
    heights,
    surfaces,
    floorOverrides: floorOverrides.length ? floorOverrides : undefined,
  }

  // Phase-2 Puzzle Construction: embed deterministic Zelda/BG3/D&D puzzles after terrain & Pass-8 connectivity
  const puzzleNarrativeCue = /\b(puzzle|riddle|trial|vault|sanctum|cipher|mechanism|catacomb|shrine|tomb|secret\s+chamber|ancient\s+seal|locked\s+gate)\b/i.test(`${spec.name} ${spec.description}`)
  const explicitLockCue = /\b(ancient\s+seal|locked\s+gate|sealed\s+gate|sealed\s+door|sealed\s+threshold|barred\s+exit|trial\s+chamber|puzzle\s+vault)\b/i.test(`${spec.name} ${spec.description}`)
  const puzzleRealm = ['crypt', 'temple', 'ruins', 'cavern', 'sewer', 'astral'].includes(theme)
  const shouldBuildPuzzle =
    spec.puzzle?.enabled !== false &&
    (spec.puzzle?.enabled === true ||
      Boolean(spec.puzzle?.archetype && spec.puzzle.archetype !== 'auto') ||
      puzzleNarrativeCue ||
      (puzzleRealm && w >= 10 && d >= 10 && !isPeacefulTheme(theme)))
  if (shouldBuildPuzzle) {
    const pSpec: ScenePuzzleSpec = {
      enabled: true,
      archetype: spec.puzzle?.archetype ?? 'auto',
      difficulty: spec.puzzle?.difficulty ?? 'medium',
      themeHook: spec.puzzle?.themeHook,
      // Ambient dungeon puzzles guard a Sealed Relic Coffer; primary exits only lock when explicitly requested
      lockPrimaryExit: spec.puzzle?.lockPrimaryExit ?? Boolean(spec.puzzle?.enabled === true || explicitLockCue),
    }
    generateScenePuzzle(final, pSpec, id)
    ensurePuzzleConnectivity(final)
  }

  injectTacticalSetpieces(final, rng)

  // Compute establishing camera focal point (high ground in northern half or scenic focal tile)
  if (spec.focalPoint && typeof spec.focalPoint === 'object') {
    final.focalPoint = {
      x: Math.max(0, Math.min(w - 1, spec.focalPoint.x)),
      z: Math.max(0, Math.min(d - 1, spec.focalPoint.z)),
    }
  } else if (spec.focalPoint === 'center') {
    final.focalPoint = { x: Math.floor(w / 2), z: Math.floor(d / 2) }
  } else {
    let bestPt: GridPoint = { x: Math.floor(w / 2), z: Math.max(2, Math.floor(d * 0.25)) }
    let bestScore = -Infinity
    for (let z = 1; z < d - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        const h = heights[z * w + x] ?? 0
        if (h <= 0) continue
        const northBonus = (d - z) * 0.08
        const centerDist = Math.abs(x - w / 2) * 0.04
        const score = h * 4 + northBonus - centerDist
        if (score > bestScore) {
          bestScore = score
          bestPt = { x, z }
        }
      }
    }
    final.focalPoint = bestPt
  }

  return final
}

function injectTacticalSetpieces(bp: SceneBlueprint, rng: () => number): void {
  if (bp.isCamp || isPeacefulTheme(bp.theme) || bp.enemies.length === 0 || bp.width < 10 || bp.depth < 10) {
    return
  }
  const g = buildGrid(bp, { entities: [] })
  const origin = bp.partySpawns[0]
  if (!origin || !Number.isFinite(g.cost[idx(g, origin.x, origin.z)])) return
  const field = flood(g, origin)

  const candidates: GridPoint[] = []
  for (let z = 2; z < bp.depth - 2; z++) {
    for (let x = 2; x < bp.width - 2; x++) {
      const ci = idx(g, x, z)
      if (!Number.isFinite(field.dist[ci])) continue
      if (bp.partySpawns.some((s) => Math.max(Math.abs(s.x - x), Math.abs(s.z - z)) <= 1)) continue
      if (bp.exits.some((e) => Math.max(Math.abs(e.x - x), Math.abs(e.z - z)) <= 1)) continue
      if (bp.enemies.some((e) => e.x === x && e.z === z)) continue
      if (bp.npcs.some((n) => n.x === x && n.z === z)) continue
      if (bp.interactables.some((i) => i.x === x && i.z === z)) continue
      if ((bp.surfaces || []).some((s) => s.x === x && s.z === z)) continue
      candidates.push({ x, z })
    }
  }
  if (candidates.length === 0) return

  const isPassableNearDoorOrStair = (x: number, z: number) =>
    bp.obstacles.some(
      (o) =>
        (o.type === 'archway' || o.type === 'ancient_root_arch' || o.type === 'stairs') &&
        Math.max(Math.abs(o.x - x), Math.abs(o.z - z)) <= 1
    ) ||
    bp.interactables.some(
      (i) => (i.type === 'door' || i.type === 'drawbridge') && Math.max(Math.abs(i.x - x), Math.abs(i.z - z)) <= 1
    )

  const nearEnemy = candidates.find(
    (c) => !isPassableNearDoorOrStair(c.x, c.z) && bp.enemies.some((e) => Math.max(Math.abs(e.x - c.x), Math.abs(e.z - c.z)) <= 2)
  )
  const pickFree = () => candidates.find((c) => !isPassableNearDoorOrStair(c.x, c.z))

  // 1. Place an oil_barrel or water_barrel safely where it preserves 100% map connectivity (exits, enemies, NPCs, interactables)
  const allowed = THEME_ALLOWED_OBSTACLES[bp.theme]
  const barrelType: ObstacleType | null = allowed?.includes('oil_barrel')
    ? 'oil_barrel'
    : allowed?.includes('water_barrel')
      ? 'water_barrel'
      : null
  if (barrelType && !bp.obstacles.some((o) => o.type === 'oil_barrel' || o.type === 'water_barrel')) {
    const bSpot = nearEnemy || pickFree()
    if (bSpot) {
      let beforeReach = 0
      for (let i = 0; i < field.dist.length; i++) if (Number.isFinite(field.dist[i])) beforeReach++
      const testBp: SceneBlueprint = {
        ...bp,
        obstacles: [...bp.obstacles, { type: barrelType, x: bSpot.x, z: bSpot.z, preserveType: true }],
      }
      const gAfter = buildGrid(testBp)
      const fAfter = flood(gAfter, origin)
      let afterReach = 0
      for (let i = 0; i < fAfter.dist.length; i++) if (Number.isFinite(fAfter.dist[i])) afterReach++
      const canReachPtOrAdj = (x: number, z: number) =>
        Number.isFinite(fAfter.dist[idx(gAfter, x, z)]) ||
        [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => {
          const nx = x + dx
          const nz = z + dz
          return inBounds(gAfter, nx, nz) && Number.isFinite(fAfter.dist[idx(gAfter, nx, nz)])
        })
      const allExitsOk = bp.exits.every((ex) => Number.isFinite(fAfter.dist[idx(gAfter, ex.x, ex.z)]))
      const allEntitiesOk =
        bp.enemies.every((en) => Number.isFinite(fAfter.dist[idx(gAfter, en.x, en.z)])) &&
        bp.npcs.every((np) => Number.isFinite(fAfter.dist[idx(gAfter, np.x, np.z)]))
      const allInteractablesOk = bp.interactables.every((it) => it.hidden || canReachPtOrAdj(it.x, it.z))
      if (allExitsOk && allEntitiesOk && allInteractablesOk && afterReach >= beforeReach - 2) {
        bp.obstacles.push({ type: barrelType, x: bSpot.x, z: bSpot.z, preserveType: true })
      }
    }
  }

  // 2. Indoor architectural themes: 1 overhanging chandelier over enemy-adjacent/central tile (passable underneath)
  const indoorChandelierThemes: Theme[] = ['crypt', 'castle', 'tavern', 'temple', 'ruins', 'sanguine']
  if (
    indoorChandelierThemes.includes(bp.theme) &&
    !bp.interactables.some((i) => i.type === 'hanging_chandelier')
  ) {
    const cSpot = nearEnemy || candidates[Math.floor(candidates.length / 2)]
    if (cSpot && !bp.obstacles.some((o) => o.x === cSpot.x && o.z === cSpot.z)) {
      bp.interactables.push({
        id: `${bp.id}_chandelier_1`,
        type: 'hanging_chandelier',
        x: cSpot.x,
        z: cSpot.z,
        name: 'Suspended Iron Chandelier',
        description: 'An ornate iron chandelier swaying above the floor. Sever its chain with a ranged shot to bring it crashing down!',
        state: 'lit',
        blocksMovement: false,
      })
    }
  }

  // 3. Concealed tactical trap on a flank tile away from party spawns
  const midTrapSpot = candidates.find(
    (c) =>
      !bp.obstacles.some((o) => o.x === c.x && o.z === c.z) &&
      !bp.interactables.some((i) => i.x === c.x && i.z === c.z) &&
      bp.partySpawns.every((sp) => Math.max(Math.abs(sp.x - c.x), Math.abs(sp.z - c.z)) >= 3)
  )
  if (midTrapSpot && !bp.interactables.some((i) => i.type === 'bear_trap' || i.type === 'tripwire' || i.type === 'arcane_mine')) {
    const trapTypes: InteractableType[] =
      bp.theme === 'temple' || bp.theme === 'astral' || bp.theme === 'ruins'
        ? ['arcane_mine', 'tripwire']
        : ['bear_trap', 'tripwire']
    const trapType = trapTypes[Math.floor(rng() * trapTypes.length) % trapTypes.length]
    const trapName =
      trapType === 'arcane_mine'
        ? 'Rune-Etched Proximity Mine'
        : trapType === 'tripwire'
          ? 'Taut Brass Tripwire'
          : 'Serrated Iron Bear Trap'
    bp.interactables.push({
      id: `${bp.id}_trap_1`,
      type: trapType,
      x: midTrapSpot.x,
      z: midTrapSpot.z,
      name: trapName,
      description: 'A concealed ambush trap set across the approach.',
      state: 'active',
      hidden: true,
      perceptionDC: 12,
      trapDC: 12,
      blocksMovement: false,
    })
  }
}

function ensurePuzzleConnectivity(bp: SceneBlueprint): void {
  if (!bp.partySpawns.length) return
  const origin = bp.partySpawns[0]
  const accessCheck = (g: ReturnType<typeof buildGrid>, dist: ArrayLike<number>, x: number, z: number) =>
    [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(
      ([dx, dz]) => inBounds(g, x + dx, z + dz) && Number.isFinite(dist[idx(g, x + dx, z + dz)])
    )
  for (let pass = 0; pass < 8; pass++) {
    const g = buildGrid(bp)
    const field = flood(g, origin)
    const exitBad = bp.exits.find((ex) => !Number.isFinite(field.dist[idx(g, ex.x, ex.z)]))
    const nodeBad = bp.interactables.find(
      (it) => it.puzzleId && !it.hidden && !accessCheck(g, field.dist, it.x, it.z)
    )
    const bad = exitBad || nodeBad
    if (!bad) break
    // Try nudging a blocking push_block/cracked_wall out of a 1-wide bottleneck so paths stay navigable
    const blockerIdx = bp.interactables.findIndex(
      (it) => it.blocksMovement && (it.type === 'cracked_wall' || it.type === 'push_block' || it.type === 'drawbridge') && it.puzzleId
    )
    if (blockerIdx >= 0) {
      const b = bp.interactables[blockerIdx]
      const openSpots: GridPoint[] = []
      for (let z = 2; z < bp.depth - 2; z++) {
        for (let x = 2; x < bp.width - 2; x++) {
          if (x === b.x && z === b.z) continue
          const cellIdx = idx(g, x, z)
          if (!Number.isFinite(field.dist[cellIdx])) continue
          if (bp.partySpawns.some((s) => s.x === x && s.z === z) || bp.exits.some((e) => e.x === x && e.z === z)) continue
          if (bp.interactables.some((o) => o.x === x && o.z === z)) continue
          openSpots.push({ x, z })
        }
      }
      if (openSpots.length > 0 && b.type === 'cracked_wall') {
        const alt = openSpots[openSpots.length - 1]
        b.x = alt.x
        b.z = alt.z
        continue
      }
      b.blocksMovement = false
    } else {
      break
    }
  }
}

function defaultState(t: InteractableType): Interactable['state'] {
  switch (t) {
    case 'chest':
    case 'door':
    case 'cracked_wall':
    case 'drawbridge':
    case 'sluice_valve':
    case 'keyhole_pedestal':
      return 'closed'
    case 'brazier':
    case 'campfire':
      return 'lit'
    case 'portal':
    case 'lever':
    case 'chime_bell':
    case 'rune_pillar':
    case 'crystal_beacon':
    case 'pressure_plate':
      return 'inactive'
    default:
      return undefined
  }
}

const THEME_DEFAULT_ATMOS: Record<
  Theme,
  {
    skyPreset: Exclude<SkyPreset, 'auto'>
    weather: WeatherType
    landmarkVista: Exclude<LandmarkVista, 'auto'>
    hasGodRays: boolean
  }
> = {
  crypt: { skyPreset: 'abyssal_void', weather: 'spores', landmarkVista: 'none', hasGodRays: true },
  temple: { skyPreset: 'cathedral_shafts', weather: 'arcane_motes', landmarkVista: 'cathedral_spires', hasGodRays: true },
  tavern: { skyPreset: 'moonlit_night', weather: 'ash_embers', landmarkVista: 'none', hasGodRays: false },
  cavern: { skyPreset: 'abyssal_void', weather: 'spores', landmarkVista: 'none', hasGodRays: true },
  forest: { skyPreset: 'sunlit_day', weather: 'fireflies', landmarkVista: 'world_tree', hasGodRays: true },
  village: { skyPreset: 'golden_sunset', weather: 'petals', landmarkVista: 'distant_citadel', hasGodRays: true },
  swamp: { skyPreset: 'storm_tempest', weather: 'spores', landmarkVista: 'none', hasGodRays: false },
  ruins: { skyPreset: 'golden_sunset', weather: 'petals', landmarkVista: 'colossal_statue', hasGodRays: true },
  volcano: { skyPreset: 'ash_sky', weather: 'ash_embers', landmarkVista: 'erupting_caldera', hasGodRays: false },
  glacier: { skyPreset: 'aurora_borealis', weather: 'snow', landmarkVista: 'mountain_range', hasGodRays: false },
  astral: { skyPreset: 'starry_nebula', weather: 'arcane_motes', landmarkVista: 'floating_monoliths', hasGodRays: false },
  sky: { skyPreset: 'sunlit_day', weather: 'arcane_motes', landmarkVista: 'floating_monoliths', hasGodRays: true },
  abyssal: { skyPreset: 'crimson_eclipse', weather: 'ash_embers', landmarkVista: 'erupting_caldera', hasGodRays: false },
  space: { skyPreset: 'starry_nebula', weather: 'arcane_motes', landmarkVista: 'floating_monoliths', hasGodRays: false },
  celestial: { skyPreset: 'cathedral_shafts', weather: 'arcane_motes', landmarkVista: 'cathedral_spires', hasGodRays: true },
  ocean: { skyPreset: 'golden_sunset', weather: 'sea_spray', landmarkVista: 'sunken_shipwreck_bay', hasGodRays: true },
  island: { skyPreset: 'golden_sunset', weather: 'sea_spray', landmarkVista: 'sunken_shipwreck_bay', hasGodRays: true },
  city: { skyPreset: 'moonlit_night', weather: 'rain', landmarkVista: 'megacity_skyline', hasGodRays: false },
  cyberpunk: { skyPreset: 'neon_smog', weather: 'rain', landmarkVista: 'megacity_skyline', hasGodRays: false },
  steampunk: { skyPreset: 'golden_sunset', weather: 'ash_embers', landmarkVista: 'distant_citadel', hasGodRays: true },
  sanguine: { skyPreset: 'blood_moon', weather: 'ash_embers', landmarkVista: 'distant_citadel', hasGodRays: true },
  castle: { skyPreset: 'golden_sunset', weather: 'none', landmarkVista: 'distant_citadel', hasGodRays: true },
  sewer: { skyPreset: 'abyssal_void', weather: 'spores', landmarkVista: 'none', hasGodRays: false },
  mountain: { skyPreset: 'aurora_borealis', weather: 'snow', landmarkVista: 'waterfall_cliff', hasGodRays: true },
  plains: { skyPreset: 'sunlit_day', weather: 'petals', landmarkVista: 'mountain_range', hasGodRays: true },
  dessert: { skyPreset: 'sunlit_day', weather: 'petals', landmarkVista: 'distant_citadel', hasGodRays: false },
  desert: { skyPreset: 'golden_sunset', weather: 'sandstorm', landmarkVista: 'colossal_statue', hasGodRays: true },
}

export function resolveDefaultAtmosphere(
  theme: Theme,
  mood?: SceneSpec['mood'],
  hintText?: string
): {
  skyPreset: Exclude<SkyPreset, 'auto'>
  weather: WeatherType
  landmarkVista: Exclude<LandmarkVista, 'auto'>
  hasGodRays: boolean
} {
  const base = { ...(THEME_DEFAULT_ATMOS[theme] || THEME_DEFAULT_ATMOS.ruins) }

  if (mood === 'dark' || mood === 'eerie') {
    if (base.skyPreset === 'sunlit_day' || base.skyPreset === 'golden_sunset') {
      base.skyPreset = mood === 'eerie' ? 'crimson_eclipse' : 'moonlit_night'
    }
    if (base.weather === 'petals') base.weather = 'fireflies'
  } else if (mood === 'misty') {
    if (base.skyPreset === 'sunlit_day') base.skyPreset = 'storm_tempest'
    if (base.weather === 'none') base.weather = 'rain'
  } else if (mood === 'bright') {
    if (base.skyPreset === 'moonlit_night') base.skyPreset = 'sunlit_day'
    if (base.weather === 'rain' || base.weather === 'heavy_storm') base.weather = 'none'
  }

  const text = (hintText || '').toLowerCase()
  if (text) {
    if (/\bblood\s*moon\b|\bcrimson\s+moon\b/.test(text)) base.skyPreset = 'blood_moon'
    else if (/\beclipse\b/.test(text)) base.skyPreset = 'crimson_eclipse'
    else if (/\baurora\b|\bnorthern\s+lights\b/.test(text)) base.skyPreset = 'aurora_borealis'
    else if (/\bnebula\b|\bstarlight\b|\bcosmos\b|\bstarry\b/.test(text)) base.skyPreset = 'starry_nebula'
    else if (/\b(?:thunder|tempest|lightning|hurricane|maelstrom)\b/.test(text)) {
      base.skyPreset = 'storm_tempest'
      base.weather = 'heavy_storm'
    } else if (/\b(?:downpour|rainfall|rainy|drizzle)\b/.test(text)) {
      base.weather = 'rain'
    } else if (/\b(?:blizzard|snowfall|snowstorm|flurry)\b/.test(text)) {
      base.weather = 'snow'
    } else if (/\bsandstorm\b|\bdust\s+storm\b/.test(text)) {
      base.weather = 'sandstorm'
    }

    if (/\bwaterfall\b|\bcascade\b|\bcascading\b/.test(text)) base.landmarkVista = 'waterfall_cliff'
    else if (/\bcaldera\b|\berupting\b|\bvolcano\b/.test(text)) base.landmarkVista = 'erupting_caldera'
    else if (/\bcitadel\b|\bkeep\b|\bfortress\b|\bcastle\b/.test(text)) base.landmarkVista = 'distant_citadel'
    else if (/\bcathedral\b|\babbey\b|\bspire\b/.test(text)) base.landmarkVista = 'cathedral_spires'
    else if (/\bcolossus\b|\bstatue\b|\bmonument\b/.test(text)) base.landmarkVista = 'colossal_statue'
    else if (/\bworld\s*tree\b|\belder\s*tree\b|\bheart-tree\b/.test(text)) base.landmarkVista = 'world_tree'
    else if (/\bshipwreck\b|\blighthouse\b|\bharbor\b/.test(text)) base.landmarkVista = 'sunken_shipwreck_bay'
    else if (/\bskyline\b|\bneon\b|\barcology\b/.test(text)) base.landmarkVista = 'megacity_skyline'
  }

  return base
}

function ambientFor(theme: Theme, mood: SceneSpec['mood'], spec?: Pick<SceneSpec, 'name' | 'description' | 'skyPreset' | 'weather' | 'landmarkVista'>): SceneAmbient {
  const base = { ...THEME_AMBIENT[theme] }
  const { floor: _floor, ...amb } = base
  const out: SceneAmbient = { ...amb }
  if (mood === 'dark') {
    out.sunIntensity = Math.max(0.85, out.sunIntensity * 0.8)
    out.fogDensity = Math.min(0.015, out.fogDensity * 1.15)
    out.fogLevel = 'dense'
  } else if (mood === 'eerie') {
    out.sunColor = '#b8a6ff'
    out.fogColor = '#322846'
    out.fogDensity = Math.min(0.014, out.fogDensity * 1.15)
    out.sunIntensity = Math.max(0.85, out.sunIntensity * 0.85)
    out.fogLevel = 'spectral'
  } else if (mood === 'bright') {
    out.sunIntensity *= 1.15
    out.fogDensity *= 0.8
    out.fogLevel = 'clear'
  } else if (mood === 'warm') {
    out.sunColor = '#ffc285'
    out.fogLevel = 'clear'
  } else if (mood === 'misty') {
    out.sunIntensity = Math.max(0.9, out.sunIntensity * 0.9)
    out.fogDensity = Math.min(0.016, out.fogDensity * 1.35)
    out.fogLevel = 'misty'
    out.fogColor = theme === 'forest' ? '#a2c49d' : theme === 'swamp' ? '#5e6e52' : '#c5e2f5'
  }

  const resolvedAtmos = resolveDefaultAtmosphere(
    theme,
    mood,
    spec ? `${spec.name || ''} ${spec.description || ''}` : undefined
  )
  out.skyPreset = spec?.skyPreset && spec.skyPreset !== 'auto' ? spec.skyPreset : resolvedAtmos.skyPreset
  out.weather = spec?.weather ?? resolvedAtmos.weather
  out.landmarkVista = spec?.landmarkVista && spec.landmarkVista !== 'auto' ? spec.landmarkVista : resolvedAtmos.landmarkVista
  out.hasGodRays = resolvedAtmos.hasGodRays

  return out
}

export function generateScene(spec: SceneSpec, id?: string): SceneBlueprint {
  const sid = id ?? `scene_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4).toString(36)}`
  return buildBlueprint(spec, sid)
}

export interface CampThemeConfig {
  name: string
  description: string
  hearthName: string
  hearthDesc: string
  hearthType: 'campfire' | 'brazier'
  stashName: string
  stashDesc: string
  bedrollsName: string
  bedrollsDesc: string
  fireColor: string
  magicColor: string
}

export const CAMP_THEME_CONFIGS: Record<Theme, CampThemeConfig> = {
  space: {
    name: 'Star-Cruiser Bridge Sanctuary',
    description:
      'A pressurized crew sanctuary aboard the command deck of a sovereign starship cruising silently through the cosmic void. An astral resonator beacon hums with life-support energy beside cryo-bivouac pods and the shipboard Camp Stash.',
    hearthName: 'Starship Reactor Hearth',
    hearthDesc:
      'A shimmering auxiliary warp-containment hearth humming with restorative cosmic frequencies and life-support wards. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Shipboard Cargo Locker)',
    stashDesc:
      "An airtight starmetal deck locker preserving your party's stored relics, weapons, and cosmic expedition gear.",
    bedrollsName: 'Crew Quarters Cryo-Bunks',
    bedrollsDesc:
      'Pressurized starship crew bunks insulated against the deep space void. A safe haven to rest between adventures.',
    fireColor: '#38bdf8',
    magicColor: '#818cf8',
  },
  astral: {
    name: 'Astral Void Sanctuary',
    description:
      'A tranquil platform anchored amidst swirling ribbons of violet starlight and cosmic ether. A gentle spectral hearth crackles with serene planar energy.',
    hearthName: 'Spectral Ether Hearth',
    hearthDesc:
      'A crystalline void-hearth pulsing with gentle violet ether and soothing planar harmony. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment.",
    bedrollsName: 'Astral Ether Divans',
    bedrollsDesc: 'Floating silken resting pads tethered to the spectral platform beneath the ethereal expanse.',
    fireColor: '#c084fc',
    magicColor: '#60a5fa',
  },
  celestial: {
    name: 'Empyrean Solarium Haven',
    description:
      'A sacred terrace perched high in the golden heavens. Radiant solar braziers bathe the marble colonnades and resting divans in warm, divine light.',
    hearthName: 'Solar Sanctuary Brazier',
    hearthDesc:
      'A radiant golden sun-brazier channeling the pure light of the heavens. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Gilded Reliquary)',
    stashDesc: "A radiant gilded reliquary chest safeguarding your party's weapons, relics, and provisions.",
    bedrollsName: 'Gilded Sun-Canopies',
    bedrollsDesc: 'Linen-draped resting pavilions warmed by celestial radiance and soothing choral chants.',
    fireColor: '#fbbf24',
    magicColor: '#fef08a',
  },
  sky: {
    name: 'Aether-Skyship Flagship Haven',
    description:
      'A sheltered observation quarterdeck aboard a sovereign cloud-cruiser soaring gracefully between floating aeroliths. Brass lanterns and a wind-shielded brazier illuminate the pilot helm, aeolian rigging, and secure skyship cargo chest.',
    hearthName: 'Zephyr Skyship Brazier',
    hearthDesc:
      'A brass-plated brazier glowing with soothing zephyr embers, warded against cloud winds and high-altitude gales. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Skyship Flight Locker)',
    stashDesc: "A varnished cedar-and-brass nautical trunk protecting your party's stored relics, weapons, and expedition gear from cloud moisture.",
    bedrollsName: 'Sailcloth Hammocks & Bunks',
    bedrollsDesc: 'Sheltered canvas hammocks lashed securely between the upper deck beams beneath silken cloud canopies.',
    fireColor: '#38bdf8',
    magicColor: '#fef08a',
  },
  abyssal: {
    name: 'Abyssal Nether-Ridge Haven',
    description:
      'A fortified redoubt established on a high basalt shelf overlooking the burning rift. A warded obsidian brazier casts protective embers, keeping the nether shadows at bay.',
    hearthName: 'Nether-Flame Brazier',
    hearthDesc:
      'An obsidian fire-basin crackling with protective soul-embers that ward against the dark abyss. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Ironbound Chest)',
    stashDesc: "A scorched, iron-reinforced chest keeping your party's stored relics safe from brimstone soot.",
    bedrollsName: 'Warded Woolen Pavilions',
    bedrollsDesc: 'Heavy wool bedrolls warded with protective chalk runes against sulfur drafts and roaming fiends.',
    fireColor: '#ef4444',
    magicColor: '#f97316',
  },
  volcano: {
    name: 'Obsidian Caldera Haven',
    description:
      'A protected encampment carved into a cooled basalt alcove safely above the molten rivers. Warm thermal vents provide cozy shelter from the ash fall.',
    hearthName: 'Basalt Caldera Hearth',
    hearthDesc:
      'A natural thermal hearth safely channeled through cooled volcanic basalt. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment.",
    bedrollsName: 'Ashen Canvas Bivouac',
    bedrollsDesc: 'Fire-treated canvas pavilions pitched on warm volcanic stone.',
    fireColor: '#ea580c',
    magicColor: '#ffaa33',
  },
  glacier: {
    name: 'Glacial Rime-Shelf Haven',
    description:
      'A secluded camp nestled behind a massive azure ice wall that shields the party from the howling polar winds. A crackling fire pit warms frostbitten boots and fur bedrolls.',
    hearthName: 'Frost-Warded Campfire',
    hearthDesc:
      'A crackling fire pit sheltered by carved rune-stones, keeping the polar frost at bay. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment.",
    bedrollsName: 'Thermal Fur Bedrolls',
    bedrollsDesc: 'Thick yeti pelts and layered woolen blankets laid out over insulating rime-stones.',
    fireColor: '#ff9944',
    magicColor: '#38bdf8',
  },
  crypt: {
    name: 'Consecrated Crypt Haven',
    description:
      'A sanctified stone antechamber blessed with protective wards and glowing braziers, offering peaceful respite amidst the ancient catacombs.',
    hearthName: 'Catacomb Sanctuary Hearth',
    hearthDesc:
      'A consecrated stone brazier dispelling tomb chill with flickering holy light. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment.",
    bedrollsName: 'Sanctified Stone Bivouac',
    bedrollsDesc: 'Woolen blankets laid across clean stone flags bordered by protective warding circles.',
    fireColor: '#f59e0b',
    magicColor: '#a855f7',
  },
  temple: {
    name: 'Sunstone Cloister Haven',
    description:
      'A quiet cloister behind the great temple altar. Bronze incense braziers cast serene golden light across peaceful prayer mats.',
    hearthName: 'Sanctuary Altar Brazier',
    hearthDesc:
      'A sacred bronze brazier burning with sweet myrrh and restorative temple incense. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Temple Reliquary)',
    stashDesc: "A sacred carved chest keeping your party's stored relics and weapons safe.",
    bedrollsName: 'Silk & Woolen Divans',
    bedrollsDesc: 'Comfortable monastic bedrolls and woven mats arranged between polished stone columns.',
    fireColor: '#fbbf24',
    magicColor: '#f59e0b',
  },
  cavern: {
    name: 'Luminous Grotto Haven',
    description:
      'A sheltered cavern alcove surrounded by tranquil glowing crystals and dry stone floor. A crackling campfire echoes softly against the stalactites.',
    hearthName: 'Grotto Waypost Campfire',
    hearthDesc:
      'A cozy campfire tucked into a dry natural alcove among shimmering mineral crystals. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment.",
    bedrollsName: 'Bedrolls & Canvas Tents',
    bedrollsDesc: 'Sturdy bedrolls arranged near the fire, shielded from damp cavern drafts.',
    fireColor: '#ffaa33',
    magicColor: '#60a5fa',
  },
  forest: {
    name: 'The Campfire Haven',
    description:
      'A tranquil sanctuary nestled in a secluded wilderness grove. A warm campfire crackles between ancient hearthstones, illuminating canvas tents, bedrolls, and the sturdy Camp Stash beneath the starlit sky.',
    hearthName: 'Roaring Campfire',
    hearthDesc:
      'Warm embers crackle merrily. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc:
      "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment. Interact to manage your party inventory.",
    bedrollsName: 'Bedrolls & Canvas Tents',
    bedrollsDesc:
      'Cozy woolen blankets and bedrolls arranged beneath the starlit canopy. A safe haven to rest between adventures.',
    fireColor: '#ff6611',
    magicColor: '#4a6fa5',
  },
  village: {
    name: 'Village Orchard Encampment',
    description:
      'A quiet, secure campsite pitched in an orchard beside the village edge. A gentle fire burns within a stone circle under quiet eaves.',
    hearthName: 'Roaring Campfire',
    hearthDesc:
      'Warm embers crackle merrily. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment.",
    bedrollsName: 'Bedrolls & Canvas Tents',
    bedrollsDesc: 'Cozy woolen blankets and canvas pavilions resting on soft grass.',
    fireColor: '#ff6611',
    magicColor: '#4a6fa5',
  },
  swamp: {
    name: 'Mire Mound Sanctuary',
    description:
      'A dry, elevated knoll rising above the toxic bog mists. A brisk fire dispels the damp air while aromatic cedar smoke wards off insects.',
    hearthName: 'Roaring Campfire',
    hearthDesc:
      'A high-heat cedar fire dispelling marsh damp and insects. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: 'A sturdy iron-reinforced trunk elevated on dry planks above the wetland soil.',
    bedrollsName: 'Raised Canvas Bivouac',
    bedrollsDesc: 'Tightly lashed canvas tents raised on timber platforms above the mire.',
    fireColor: '#ff7722',
    magicColor: '#84cc16',
  },
  ruins: {
    name: 'Archon Waygate Haven',
    description:
      'A sheltered peristyle terrace amid crumbling ancient ruins. Weather-worn stone archways block the winds while a warm fire illuminates ancient engravings.',
    hearthName: 'Roaring Campfire',
    hearthDesc:
      'Warm embers crackle merrily against ancient masonry. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment.",
    bedrollsName: 'Bedrolls & Canvas Tents',
    bedrollsDesc: 'Bedrolls nestled between fallen columns and windbreaks.',
    fireColor: '#ff6611',
    magicColor: '#a855f7',
  },
  tavern: {
    name: 'Hearthside Traveler Haven',
    description:
      'A cozy corner loft in the travelers courtyard. A cheerful ember brazier radiates welcome and quiet comfort after the taproom quiets.',
    hearthName: 'Hearthside Ember Brazier',
    hearthDesc:
      'A wrought-iron brass brazier glowing with seasoned beech embers. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: "Camp Stash (Traveler's Chest)",
    stashDesc: "A sturdy iron-reinforced trunk containing your party's stored gear, relics, and equipment.",
    bedrollsName: 'Quilted Feather Bedrolls',
    bedrollsDesc: 'Clean, warm quilts and bedrolls laid out in a quiet travelers nook.',
    fireColor: '#ff6611',
    magicColor: '#ffaa33',
  },
  ocean: {
    name: 'Seafarer Flagship Haven',
    description:
      'A fortified nautical sanctuary established upon the sheltered quarterdeck of a seafaring galleon. Brass lanterns illuminate the rigging, ship wheel, and secure cargo stash as gentle ocean swells rock the hull under starlit skies.',
    hearthName: 'Quarterdeck Galley Brazier',
    hearthDesc:
      'A storm-shielded copper deck brazier burning aromatic driftwood and sea coal. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Sea Chest)',
    stashDesc: "A heavy, pitch-sealed nautical trunk protecting your party's stored relics, weapons, and coastal supplies from saltwater.",
    bedrollsName: 'Sailcloth Hammocks & Bunks',
    bedrollsDesc: 'Sheltered canvas hammocks lashed securely between the main deck beams, swaying peacefully with the rolling waves.',
    fireColor: '#38bdf8',
    magicColor: '#0284c7',
  },
  island: {
    name: 'Sunlit Lagoon Beach Camp',
    description:
      'A serene tropical encampment nestled along the powdery white sands of a secluded coastal lagoon. Coconut palms sway gently in the warm trade winds around a crackling driftwood campfire.',
    hearthName: 'Driftwood Palm Campfire',
    hearthDesc:
      'A comforting campfire built from sun-bleached driftwood and dry coconut husks. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: 'Camp Stash (Castaway Trunk)',
    stashDesc: "A weathered teak wood chest lined with oilcloth to safeguard your party's gear and relics from island humidity.",
    bedrollsName: 'Palm-Frond Thatched Pavilions',
    bedrollsDesc: 'Raised bamboo pallets covered in soft woven mats and shaded by arched palm fronds.',
    fireColor: '#f59e0b',
    magicColor: '#06b6d4',
  },
  city: {
    name: 'Downtown Rooftop Penthouse Haven',
    description:
      'A secure rooftop terrace sanctuary perched high above the glittering metropolitan skyline. Warm streetlamp braziers illuminate concrete planters, urban bivouac lounges, and your party’s armored supply locker.',
    hearthName: 'Rooftop Brazier Firepit',
    hearthDesc:
      'A modern architectural steel firepit radiating comforting warmth above the city streets. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Armored Transit Footlocker)',
    stashDesc: "A reinforced steel tactical footlocker securing your party's weapons, supplies, and urban gear.",
    bedrollsName: 'Rooftop Loft Loungers & Tents',
    bedrollsDesc: 'Weatherproof urban rooftop cots sheltered beneath a glass-and-steel pergola overlooking the avenue lights.',
    fireColor: '#f59e0b',
    magicColor: '#38bdf8',
  },
  cyberpunk: {
    name: 'Neon Arcology Sky-Deck Haven',
    description:
      'A high-altitude netrunner safehouse perched on a rain-slicked arcology sky-deck overlooking holographic megastructures. A plasma containment hearth hums with restorative neon warmth.',
    hearthName: 'Plasma Thermal Core Hearth',
    hearthDesc:
      'A stabilized neon plasma core radiating soothing bio-thermal energy and anti-surveillance shielding. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Biometric Cyber-Vault)',
    stashDesc: "A quantum-locked carbon-titanium stash container safeguarding your party's cyberware, weapons, and gear.",
    bedrollsName: 'Synth-Weave Stasis Pods',
    bedrollsDesc: 'Ergonomic neural-rest capsules shielded beneath glowing cyan and magenta holographic canopies.',
    fireColor: '#06b6d4',
    magicColor: '#ec4899',
  },
  steampunk: {
    name: 'Brass Airship Foundry Haven',
    description:
      'A warm, gaslit Victorian sky-dock sanctuary nestled beside a moored brass dirigible and gently ticking clockwork gears. A pressurized copper boiler-hearth radiates comforting warmth across leather divans and artificer workbenches.',
    hearthName: 'Copper Boiler Firebox Hearth',
    hearthDesc:
      'A riveted brass-and-copper furnace hearth glowing with amber coal embers and soothing steam warmth. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Clockwork Brass Safe)',
    stashDesc: "A heavy bronze-geared strongbox safeguarding your party's inventions, weapons, and expedition gear.",
    bedrollsName: 'Victorian Leather & Velvet Berths',
    bedrollsDesc: 'Plush tufted leather airship berths and quilted wool blankets warmed by copper steam-radiator pipes.',
    fireColor: '#f59e0b',
    magicColor: '#38bdf8',
  },
  sanguine: {
    name: 'Sanguine Velvet Crypt Haven',
    description:
      'A secluded gothic sanctum draped in rich crimson velvet and illuminated by flickering iron candelabras. A warm bloodstone brazier hums quietly beside dark satin resting divans.',
    hearthName: 'Bloodstone Sanctuary Brazier',
    hearthDesc:
      'A gothic iron brazier glowing with warm crimson embers and soothing warding magic. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Silver-Trimmed Velvet Coffer)',
    stashDesc: "A heavy silver-bound gothic coffer safeguarding your party's weapons, relics, and treasures.",
    bedrollsName: 'Crimson Velvet Divans',
    bedrollsDesc: 'Luxurious high-backed divans and plush satin bedding insulated within the sheltered gothic crypt.',
    fireColor: '#f43f5e',
    magicColor: '#be123c',
  },
  castle: {
    name: 'High Fortress Keep Haven',
    description:
      'A secure royal chamber within the thick granite walls of the fortress keep. A wrought-iron ember brazier warms polished heraldic shields, armor racks, and comfortable royal resting pallets.',
    hearthName: 'Grand Keep Brazier',
    hearthDesc:
      'An iron-bound royal brazier crackling with stout oak embers and comforting warmth. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Royal Armory Ironchest)',
    stashDesc: "A reinforced steel-banded chest bearing the fortress crest, preserving your party's gear and munitions.",
    bedrollsName: 'Quilted Knights\' Pallets',
    bedrollsDesc: 'Warm woolen blankets and straw-stuffed leather mattresses arranged safely behind arrowslit battlements.',
    fireColor: '#f59e0b',
    magicColor: '#fbbf24',
  },
  sewer: {
    name: 'Dry Aqueduct Vault Sanctuary',
    description:
      'A vaulted brick chamber situated high above the sewer waterlines, dry and fortified against subterranean pests. A sheltered alchemical brazier warms the brickwork.',
    hearthName: 'Sealed Alchemical Brazier',
    hearthDesc:
      'An airtight bronze brazier burning clean, odorless charcoal and aromatic herbs to mask dampness. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'brazier',
    stashName: 'Camp Stash (Waterproof Smuggler Trunk)',
    stashDesc: "A tar-sealed watertight chest keeping your party's supplies completely dry from ambient humidity.",
    bedrollsName: 'Suspended Canvas Hammocks',
    bedrollsDesc: 'Heavy canvas hammocks strung well above the stone floor on forged iron pitons.',
    fireColor: '#22c55e',
    magicColor: '#10b981',
  },
  mountain: {
    name: 'Alpine Wind-Shelter Haven',
    description:
      'A sheltered stone alcove nestled beneath an overhanging granite cliff, shielded from blizzard winds. A crackling pine-log campfire illuminates the mountain cairn and alpine bivouacs.',
    hearthName: 'Alpine Pine-Log Campfire',
    hearthDesc:
      'A stone-ringed campfire fed with seasoned mountain pine and aromatic cedar. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: 'Camp Stash (Weatherproof Alpine Pack)',
    stashDesc: "An oilskin-wrapped heavy pack anchored to granite bedrock, storing your party's provisions and climbing gear.",
    bedrollsName: 'Caribou Fur Bivouacs',
    bedrollsDesc: 'Thick fur-lined alpine sleeping robes insulated against freezing mountain drafts.',
    fireColor: '#f97316',
    magicColor: '#93c5fd',
  },
  plains: {
    name: 'Prairie Windmill Homestead Haven',
    description:
      'A tranquil campsite beneath the turning timber sails of the prairie windmill, flanked by sweet-scented hay bales and rustic split-rail fences.',
    hearthName: 'Homestead Prairie Hearth',
    hearthDesc:
      'A stone fire pit crackling with hickory wood and prairie brush. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: 'Camp Stash (Cedar Farmstead Trunk)',
    stashDesc: "A stout cedar trunk protecting your party's rations, weapons, and seed corn from prairie weather.",
    bedrollsName: 'Fresh Straw & Wool Bedrolls',
    bedrollsDesc: 'Deep piles of sweet mountain clover and clean woolen blankets nestled beneath the wagon shelter.',
    fireColor: '#eab308',
    magicColor: '#fef08a',
  },
  dessert: {
    name: 'Sugar Palace Confection Haven',
    description:
      'A delightfully whimsical sanctuary walled in gingerbread and wafer lattice, illuminated by gentle pastel sugar-glow and toasted marshmallow braziers.',
    hearthName: 'Toasted Marshmallow Hearth',
    hearthDesc:
      'A warm campfire ringed with caramelized sugar stones and toasted marshmallow pillows. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: 'Camp Stash (Spun-Sugar Reliquary)',
    stashDesc: "A hardened crystal-sugar chest lined with peppermint bark, preserving your party's wondrous relics.",
    bedrollsName: 'Cotton Candy Divans',
    bedrollsDesc: 'Soft cloud-spun sugar mattresses and wafer cushions providing the sweetest rest in the realm.',
    fireColor: '#fb7185',
    magicColor: '#f472b6',
  },
  desert: {
    name: 'Dune Oasis Palm Haven',
    description:
      'A tranquil desert sanctuary clustered around a cool, clear limestone well beneath the whispering shade of date palms and striped Bedouin silk pavilions.',
    hearthName: 'Oasis Desert Campfire',
    hearthDesc:
      'A desert hearth burning dry acacia wood and aromatic desert sage beneath the starry night sky. Rest here to take a full 8-hour Long Rest, restore all hit points, and replenish your spell slots.',
    hearthType: 'campfire',
    stashName: 'Camp Stash (Iron-Banded Palm-Wood Chest)',
    stashDesc: "A sealed desert chest keeping your party's food, water skins, and artifacts safe from blowing sands.",
    bedrollsName: 'Bedouin Silk & Wool Pallets',
    bedrollsDesc: 'Woven desert wool kilims and silk cushions laid out beneath the cool canopy of date palms.',
    fireColor: '#f59e0b',
    magicColor: '#38bdf8',
  },
}

/**
 * Constructs a dedicated Baldur's Gate 3-style 3D Camp Haven.
 * A tranquil sanctuary dynamically tailored to the realm environment you left from
 * (e.g. Space Camp, Abyssal Nether-Ridge Camp, Glacial Rime Camp, Celestial Solarium, Woodland Campfire).
 */
export function buildCampBlueprint(originTheme: Theme = 'forest'): SceneBlueprint {
  const w = 14
  const d = 14
  const obstacles: Obstacle[] = []

  const themeConfig = CAMP_THEME_CONFIGS[originTheme] || CAMP_THEME_CONFIGS.forest
  const baseAmb = THEME_AMBIENT[originTheme] || THEME_AMBIENT.forest

  // Thematically appropriate border obstacle types (no pine trees in space or abyss!)
  const borderObs1 = toThematicObstacle(originTheme, 'tree')
  const borderObs2 = toThematicObstacle(
    originTheme,
    originTheme === 'ocean' || originTheme === 'space'
      ? 'ship_railing'
      : originTheme === 'city'
        ? 'concrete_barrier'
        : originTheme === 'cyberpunk'
          ? 'energy_barrier'
          : originTheme === 'steampunk'
            ? 'steam_pipe'
            : originTheme === 'island'
              ? 'driftwood'
              : originTheme === 'astral'
                ? 'crystal'
                : originTheme === 'celestial' || originTheme === 'temple' || originTheme === 'sky'
                  ? 'pillar'
                  : originTheme === 'abyssal' || originTheme === 'volcano' || originTheme === 'cavern' || originTheme === 'glacier'
                    ? 'stalagmite'
                    : 'rock'
  )

  // Perimeter border & camp deck props
  let heights: number[] | undefined
  if (originTheme === 'sky') {
    // Tapered Skyship Camp Haven floating cleanly in open air (zero outer tank or floating void stones)
    heights = new Array<number>(w * d).fill(-2)
    const isSkyCampDeck = (x: number, z: number): boolean => {
      if (z === 1) return x >= 6 && x <= 7
      if (z === 2) return x >= 4 && x <= 9
      return z >= 3 && z <= 12 && x >= 2 && x <= 11
    }
    const isReservedCampTile = (x: number, z: number): boolean =>
      (x === 7 && z === 12) || // stern exit gangway
      (x === 7 && z === 6) || // hearth
      (x === 4 && z === 4) || // camp stash
      (x === 10 && z === 4) || // bedrolls
      (x === 7 && z === 8) ||
      (x === 5 && z === 6) ||
      (x === 9 && z === 6) ||
      (x === 6 && z === 8)

    for (let z = 0; z < d; z++) {
      for (let x = 0; x < w; x++) {
        if (isSkyCampDeck(x, z)) {
          heights[z * w + x] = 1
        } else {
          obstacles.push({ type: 'space_void', x, z })
        }
      }
    }

    // Airship prow figurehead & stern helm wheel
    obstacles.push({ type: 'winged_reliquary', x: 6, z: 1, rot: 0 })
    obstacles.push({ type: 'ship_wheel', x: 5, z: 12, rot: 0 })

    // Perimeter airship gunwale railings & flanking aeolian lift rotors strictly along hull edge
    for (let z = 1; z <= 12; z++) {
      for (let x = 2; x <= 11; x++) {
        if (!isSkyCampDeck(x, z) || isReservedCampTile(x, z)) continue
        if (x === 6 && z === 1) continue
        if (x === 5 && z === 12) continue
        const voidW = !isSkyCampDeck(x - 1, z)
        const voidE = !isSkyCampDeck(x + 1, z)
        const voidN = !isSkyCampDeck(x, z - 1)
        const voidS = !isSkyCampDeck(x, z + 1)
        if (!voidW && !voidE && !voidN && !voidS) continue
        if ((x === 2 || x === 11) && z === 7) {
          obstacles.push({ type: 'wind_turbine_aeolian', x, z, rot: x === 2 ? 90 : 270 })
          continue
        }
        const railRot = voidW && !voidE ? 90 : voidE && !voidW ? 270 : voidS && !voidN ? 180 : 0
        obstacles.push({ type: 'ship_railing', x, z, rot: railRot })
      }
    }

    // Crystal seating beside camp hearth
    obstacles.push({ type: 'crystal', x: 5, z: 7 })
    obstacles.push({ type: 'crystal', x: 9, z: 7 })
  } else {
    // Perimeter border with opening at south exit (x: 6-8, z: d-1)
    for (let x = 0; x < w; x++) {
      const obsType = x % 3 === 0 ? borderObs2 : borderObs1
      obstacles.push({ type: obsType, x, z: 0, rot: 0 })
      if (x < 6 || x > 8) {
        obstacles.push({ type: obsType, x, z: d - 1, rot: 180 })
      }
    }
    for (let z = 1; z < d - 1; z++) {
      const obsType = z % 3 === 0 ? borderObs2 : borderObs1
      obstacles.push({ type: obsType, x: 0, z, rot: 90 })
      obstacles.push({ type: obsType, x: w - 1, z, rot: 270 })
    }

    // Thematic campfire seating (hewn logs in forest, stone/obsidian slabs or crystals in other realms)
    const seatType = toThematicObstacle(originTheme, 'rubble')
    obstacles.push({ type: seatType, x: 5, z: 7 })
    obstacles.push({ type: seatType, x: 9, z: 7 })

    // Thematic corner accent decor
    const decorAccent1 = toThematicObstacle(originTheme, 'bush')
    const decorAccent2 = toThematicObstacle(originTheme, 'rock')
    obstacles.push({ type: decorAccent1, x: 2, z: 2 })
    obstacles.push({ type: decorAccent1, x: 11, z: 2 })
    obstacles.push({ type: decorAccent2, x: 3, z: 8 })
    obstacles.push({ type: decorAccent2, x: 10, z: 8 })

    if (originTheme === 'ocean' || originTheme === 'space') {
      heights = new Array<number>(w * d).fill(0)
      for (let z = 2; z <= 12; z++) {
        for (let x = 3; x <= 10; x++) {
          heights[z * w + x] = 1
        }
      }
      // Water or deep space void outside the ship deck
      const surroundType: ObstacleType = originTheme === 'space' ? 'space_void' : 'water'
      for (let z = 0; z < d; z++) {
        for (let x = 0; x < w; x++) {
          if (x < 3 || x > 10 || z < 2 || z > 12) {
            obstacles.push({ type: surroundType, x, z })
          }
        }
      }
    }
  }

  // Final thematic obstacle sanitization pass: guarantee zero illegal assets in non-vegetative realms
  for (const obs of obstacles) {
    obs.type = toThematicObstacle(originTheme, obs.type)
  }

  return {
    id: 'camp_sanctuary',
    name: themeConfig.name,
    description: themeConfig.description,
    theme: originTheme,
    layout: 'open',
    width: w,
    depth: d,
    floorColor: baseAmb.floor,
    heights,
    ambient: {
      groundColor: baseAmb.groundColor,
      skyColor: baseAmb.skyColor,
      sunColor: originTheme === 'celestial' ? '#fbbf24' : originTheme === 'space' ? '#38bdf8' : originTheme === 'abyssal' ? '#ef4444' : '#ff9944',
      sunIntensity: originTheme === 'celestial' || originTheme === 'sky' ? 1.3 : 0.75,
      fogColor: baseAmb.fogColor,
      fogDensity: baseAmb.fogDensity,
      timeOfDay: originTheme === 'celestial' || originTheme === 'sky' ? 'day' : 'night',
      fogLevel: baseAmb.fogLevel || 'clear',
    },
    obstacles,
    interactables: [
      {
        id: 'camp_campfire',
        type: themeConfig.hearthType,
        name: themeConfig.hearthName,
        description: themeConfig.hearthDesc,
        x: 7,
        z: 6,
        state: 'lit',
      },
      {
        id: 'camp_stash',
        type: 'chest',
        name: themeConfig.stashName,
        description: themeConfig.stashDesc,
        x: 4,
        z: 4,
        state: 'closed',
      },
      {
        id: 'camp_bedrolls',
        type: 'bookstand',
        name: themeConfig.bedrollsName,
        description: themeConfig.bedrollsDesc,
        x: 10,
        z: 4,
      },
    ],
    lights: [
      { x: 7.5, z: 6.5, y: 1.5, color: themeConfig.fireColor, intensity: 3.8, kind: 'fire', pulse: true },
      { x: 4.5, z: 4.5, y: 1.2, color: themeConfig.fireColor, intensity: 1.8, kind: 'torch' },
      { x: 10.5, z: 4.5, y: 1.2, color: themeConfig.fireColor, intensity: 1.8, kind: 'torch' },
      { x: 7.0, z: 7.0, y: 4.5, color: themeConfig.magicColor, intensity: 1.2, kind: 'magic' },
    ],
    partySpawns: [
      { x: 7, z: 8 },
      { x: 5, z: 6 },
      { x: 9, z: 6 },
      { x: 6, z: 8 },
    ],
    enemies: [],
    npcs: [],
    exits: [
      {
        id: 'camp_exit',
        x: 7,
        z: 12,
        label: 'Leave Camp & Return',
        leadsTo: 'previous_location',
      },
    ],
    isCamp: true,
  }
}
