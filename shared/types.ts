/**
 * Infinity World — shared type contract.
 *
 * This file is the single source of truth shared by:
 *   - the browser client (Three.js renderer + React UI)
 *   - the Node game server (AI Dungeon Master + scene architect)
 *   - the Blender scene compiler (blender_pipeline/scene_compiler.py mirrors SceneBlueprint)
 *
 * WORLD CONVENTIONS
 *   - The map is a grid of `width` (x axis) by `depth` (z axis) cells.
 *   - 1 cell = 1 world unit (narratively "1.5 metres"). Heights are in the same units.
 *   - Cell (x, z) has its centre at Three.js world position (x + 0.5, 0, z + 0.5).
 *   - Three.js is Y-up. Blender is Z-up: Blender (X, Y, Z) = (x + 0.5, -(z + 0.5), y).
 *     The glTF exporter converts Blender Z-up back to glTF Y-up automatically.
 *   - Distances are Chebyshev (diagonals cost the same as orthogonal steps).
 */

// ─────────────────────────────────────────── Rules primitives

export type Attribute = 'might' | 'agility' | 'resilience' | 'intellect' | 'awareness' | 'presence'
export type Attributes = Record<Attribute, number>

export const ATTRIBUTES: Attribute[] = ['might', 'agility', 'resilience', 'intellect', 'awareness', 'presence']

export type Faction = 'party' | 'enemy' | 'npc'
export type Disposition = 'friendly' | 'neutral' | 'hostile'

export type ArchetypeId =
  | 'vanguard'
  | 'shadowblade'
  | 'arcanist'
  | 'warden'
  | 'ranger'
  | 'bard'
  | 'warlock'
  | 'monk'

export type RaceId =
  | 'human'
  | 'elf'
  | 'dwarf'
  | 'halfling'
  | 'tiefling'
  | 'dragonborn'
  | 'orc'
  | 'gnome'

export interface RacePhysicalProfile {
  sizeCategory: 'small' | 'medium'
  typicalHeight: string
  buildDescription: string
  scale: {
    height: number
    width: number
    depth: number
    headRatio?: number
  }
  features?: {
    pointedEars?: boolean
    earsType?: 'elf' | 'gnome'
    beard?: boolean
    tusks?: boolean
    horns?: boolean
    snout?: boolean
    goggles?: boolean
  }
}

export interface Race {
  id: RaceId
  name: string
  icon: string
  tagline: string
  description: string
  statBonuses: Partial<Record<Attribute, number>>
  speedBonus: number
  hpBonus: number
  defenseBonus: number
  passiveTrait: string
  passiveDescription: string
  lore: string
  suggestedClasses: ArchetypeId[]
  physical: RacePhysicalProfile
}

export interface Trait {
  id: string
  name: string
  icon: string
  category: 'class' | 'race' | 'universal'
  allowedClasses?: ArchetypeId[]
  allowedRaces?: RaceId[]
  description: string
  effectSummary: string
  mechanicalBonus?: {
    statBoost?: Partial<Record<Attribute, number>>
    defense?: number
    speed?: number
    maxHp?: number
    initiative?: number
  }
}
export type EnemyTemplateId =
  | 'gnarlkin_raider'
  | 'gnarlkin_archer'
  | 'ash_ghoul'
  | 'hollow_cultist'
  | 'rune_knight'
  | 'void_stalker'
  | 'bog_wretch'
  | 'chrono_golem'
  // Tier 1 & 2: D&D 5e & BG3 Iconic Creatures & Minions
  | 'skeleton_warrior'
  | 'skeleton_archer'
  | 'intellect_devourer'
  | 'gnoll_hunter'
  | 'mimic'
  | 'gelatinous_cube'
  | 'harpy'
  // Tier 2: Tougher Veterans & Elites (Levels 3-4)
  | 'crypt_wight'
  | 'fire_drake'
  | 'frost_wight'
  | 'cavern_troll'
  | 'mire_hag'
  | 'shadow_direwolf'
  | 'owlbear'
  | 'displacer_beast'
  | 'basilisk'
  | 'hobgoblin_warlord'
  // Tier 3: High-Threat Champions & Guardians (Levels 5-6)
  | 'astral_reaver'
  | 'sunstone_sentinel'
  | 'ancient_treant'
  | 'volcanic_behemoth'
  | 'rime_drake'
  | 'dread_bear'
  | 'phase_spider'
  | 'sky_gryphon'
  | 'void_star_spawn'
  | 'spectator'
  | 'mind_flayer'
  | 'cloud_dragon'
  | 'abyssal_demon'
  | 'abyssal_imp'
  | 'githyanki_warrior'
  | 'vampire_spawn'
  // Aquatic & Coastal Enemies (Ocean & Island)
  | 'sahuagin_raider'
  | 'merfolk_skirmisher'
  | 'sea_hag'
  | 'siren_songstress'
  | 'tide_elemental'
  // Tier 4: Thematic Story Bosses (Levels 7-9+)
  | 'sepulcher_lich'
  | 'infernal_pyrolord'
  | 'rime_colossus'
  | 'void_archon'
  | 'crystal_gargant'
  | 'high_inquisitor'
  | 'swamp_hydra'
  | 'fey_shadow_lord'
  | 'ancient_dragon'
  | 'beholder'
  | 'ulitharid'
  | 'storm_sovereign'
  | 'abyssal_dragon'
  | 'pit_lord'
  | 'astral_dread_leviathan'
  | 'solar_seraph'
  | 'deep_sea_kraken'
  | 'leviathan_sea_dragon'

export type ConditionId =
  | 'prone'
  | 'burning'
  | 'poisoned'
  | 'hidden'
  | 'warded'
  | 'stunned'
  | 'blessed'
  | 'frozen'
  | 'surprised'
  | 'disengaged'
  | 'blinded'
  | 'marked'
  | 'death_marked'
  | 'hexed'
  | 'holy_branded'
  | 'viciously_mocked'
  | 'hasted'
  | 'slowed'
  | 'rooted'
  | 'raged'
  | 'dipped'
  | 'iron_bulwark'
  | 'shadow_clone'
  | 'sanctified'
  | 'call_of_the_wild'

export interface Condition {
  id: ConditionId
  name: string
  /** Remaining turns. -1 = until removed. */
  turns: number
}

export type AbilityCost = 'action' | 'bonus' | 'reaction'
export type AbilityKind = 'attack' | 'save' | 'heal' | 'buff' | 'utility'
export type AbilityTarget = 'enemy' | 'ally' | 'self' | 'any' | 'tile'

export interface Ability {
  id: string
  name: string
  icon: string
  cost: AbilityCost
  kind: AbilityKind
  target: AbilityTarget
  /** Range in cells. 1 = adjacent (melee). */
  range: number
  /** Attribute used for the attack roll / healing modifier / save DC. */
  attribute: Attribute
  /** Dice expression, e.g. "1d8", "2d6+1". Attribute modifier is added for attacks & heals. */
  dice?: string
  damageType?: string
  /** For 'save' abilities: which attribute the target saves with. */
  saveAttribute?: Attribute
  /** Area radius in cells around the target (0/undefined = single target). */
  radius?: number
  /** Condition applied on hit / failed save / to self (buff). */
  applies?: Condition
  /** Limited uses per rest (undefined = unlimited). */
  uses?: number
  /** D&D 5e recharge rate. 'short_rest' = recharges on 1h short rest or long rest; 'long_rest' = recharges on 8h long rest. */
  recharge?: 'short_rest' | 'long_rest' | 'turn'
  description: string
}

export interface DeathSaves {
  successes: number
  failures: number
  stabilized?: boolean
  dead?: boolean
}

export interface Entity {
  id: string
  name: string
  faction: Faction
  archetype?: ArchetypeId
  template?: EnemyTemplateId
  x: number
  z: number
  hp: number
  maxHp: number
  /** Temporary hit points (absorbs incoming damage first; non-stacking highest wins). */
  tempHp?: number
  defense: number
  /** Movement per turn in cells. */
  speed: number
  attributes: Attributes
  abilities: string[]
  conditions: Condition[]
  level: number
  xp: number
  /** Token colour (hex). */
  color: string
  description?: string
  disposition?: Disposition
  /** Whether this entity is an NPC (civilian, barkeep, merchant, guard, etc.) whose model stays humanoid even when hostile */
  isNpc?: boolean
  /** The human player's own character. */
  isPlayer?: boolean
  /** Cells within which an idle enemy notices the party and triggers initiative. */
  aggroRadius?: number
  /** Remaining limited uses, keyed by ability id. */
  abilityUses?: Record<string, number>
  /** XP rewarded when this (enemy) is defeated. */
  xpValue?: number
  /** D&D Challenge Rating (e.g. 0.25 for CR 1/4, 2 for CR 2). */
  cr?: number
  /** Miniature colours chosen in character creation. */
  appearance?: Appearance
  /** Origin id (see shared/origins.ts) */
  origin?: string
  /** Free-text backstory / personality, fed to the Game Master. */
  bio?: string
  pronouns?: string
  /** Chosen race */
  race?: RaceId
  raceName?: string
  /** Chosen class & racial traits */
  traits?: string[]
  /** Chosen class specialization (subclass), unlocked at Level 2. */
  subclass?: string
  subclassName?: string
  /** Feats chosen at level-up milestones. */
  feats?: string[]
  /** Active class and subclass passives. */
  passives?: string[]
  /** NPC world role / occupation (e.g. 'Town Alchemist', 'Veteran Scout'). */
  role?: string
  /** Initial in-character opening speech or rumor. */
  dialogue?: string
  /** World lore, faction secret, or regional rumor this entity holds. */
  lore?: string
  /** 5e Death Saving Throws when reduced to 0 HP */
  deathSaves?: DeathSaves
  /** Equipped items in active gear slots (mainHand, offHand, armor, head, accessory) */
  equipment?: EquippedGear
  /** Boss flag for climactic story bosses with legendary presence */
  isBoss?: boolean
  /** Epic boss title displayed in combat (e.g. "Sovereign of Ash and Flame") */
  bossTitle?: string
  /** Enemy threat classification */
  tier?: 'minion' | 'standard' | 'elite' | 'boss'
}

export interface Feat {
  id: string
  name: string
  icon: string
  description: string
  effectSummary: string
}

export interface Subclass {
  id: string
  name: string
  archetypeId: ArchetypeId
  icon: string
  tagline: string
  passiveName: string
  passiveDesc: string
  unlocksByLevel: Record<number, { abilityId: string; title: string; description: string }>
}

export type BodyType = 'muscular' | 'slender' | 'robed' | 'average' | 'bulky'
export type BodyFrame = 'feminine' | 'masculine' | 'androgynous'
export type FacialHairStyle = 'none' | 'stubble' | 'short_beard' | 'full_beard' | 'braided_beard' | 'goatee'
export type ArmorTheme = 'medieval' | 'wilderness' | 'celestial' | 'steampunk' | 'scifi'
export type BackStyle = 'auto' | 'none' | 'cape' | 'backpack' | 'wings' | 'thruster'
export type HeadgearType =
  | 'none'
  | 'hood'
  | 'helm'
  | 'winged_helm'
  | 'horned_helm'
  | 'scifi_visor'
  | 'brass_goggles'
  | 'circlet'
  | 'wizard_hat'
  | 'antler_crown'
  | 'horns'
  | 'feather_beret'
  | 'tricorn'
  | 'halo'
export type HairStyle =
  | 'short'
  | 'long'
  | 'topknot'
  | 'braided'
  | 'wavy'
  | 'ponytail'
  | 'bob'
  | 'twin_braids'
  | 'mohawk'
  | 'bald'
  | 'swept'
  | 'curls'
export type WeaponStyle = 'sword_shield' | 'dual_daggers' | 'staff' | 'bow' | 'greatsword' | 'unarmed' | 'wand_orb' | 'scales_ledger' | 'hammer_tongs' | 'chalice_staff' | 'grimoire_wand' | 'lute' | 'spyglass_cutlass'

export interface Appearance {
  skin: string
  hair: string
  cloth: string
  accent: string
  /** 0 = none, 1 = hood, 2 = helm, 3 = wizard hat, 4 = antler crown, 5 = horns, or string key */
  headgear: number | HeadgearType
  bodyType?: BodyType
  bodyFrame?: BodyFrame
  hairStyle?: HairStyle
  facialHair?: FacialHairStyle
  eyeColor?: string
  faceMark?: 'none' | 'scar' | 'war_paint' | 'freckles' | 'runes'
  weaponStyle?: WeaponStyle
  /** 5 cosmetic armor & wearable themes matched to campaign starting zones */
  armorTheme?: ArmorTheme
  /** Optional back/cloak wearable cosmetic */
  backStyle?: BackStyle
}

export type EquipmentSlot = 'mainHand' | 'offHand' | 'armor' | 'head' | 'accessory'

export interface ItemBonus {
  defense?: number
  speed?: number
  maxHp?: number
  might?: number
  agility?: number
  resilience?: number
  intellect?: number
  awareness?: number
  presence?: number
}

export type EquippedGear = Partial<Record<EquipmentSlot, Item>>

export interface Item {
  id?: string
  name: string
  quantity: number
  kind: 'potion' | 'weapon' | 'armor' | 'key' | 'treasure' | 'scroll' | 'misc'
  description?: string
  slot?: EquipmentSlot
  bonuses?: ItemBonus
  rarity?: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'
  weaponStyle?: WeaponStyle
  headgearType?: HeadgearType
}

export interface QuestHistoryEntry {
  text: string
  status?: 'active' | 'done' | 'failed'
  timestamp?: number
}

export interface Quest {
  id?: string
  title: string
  status: 'active' | 'done' | 'failed'
  note: string
  description?: string
  category?: 'main' | 'side' | 'companion' | 'bounty' | 'exploration'
  location?: string
  objectives?: Array<{ id?: string; text: string; completed: boolean }>
  history?: QuestHistoryEntry[]
  result?: string
  rewards?: {
    xp?: number
    inspiration?: boolean
    items?: string[]
  }
  startedAt?: number
  completedAt?: number
  updatedAt?: number
}

// ─────────────────────────────────────────── Scene blueprint (rendered by Three.js AND baked by Blender)

export type Theme =
  | 'crypt'
  | 'forest'
  | 'tavern'
  | 'cavern'
  | 'temple'
  | 'village'
  | 'swamp'
  | 'ruins'
  | 'volcano'
  | 'glacier'
  | 'astral'
  | 'sky'
  | 'abyssal'
  | 'space'
  | 'celestial'
  | 'ocean'
  | 'island'
  | 'city'
  | 'cyberpunk'
  | 'steampunk'
  | 'sanguine'
  | 'castle'
  | 'sewer'
  | 'mountain'
  | 'plains'
  | 'dessert'
  | 'desert'

export type SettingThemeChoice = Theme | 'premise_driven'

export type SurfaceType =
  | 'water'
  | 'fire'
  | 'poison'
  | 'ice'
  | 'blessed'
  | 'mud'
  | 'oil'
  | 'electrified_water'
  | 'steam'
  | 'blood'

export interface SurfaceTile {
  x: number
  z: number
  type: SurfaceType
}

export type FogLevel = 'clear' | 'misty' | 'dense' | 'spectral'

export type SkyPreset =
  | 'auto'
  | 'golden_sunset'
  | 'blood_moon'
  | 'storm_tempest'
  | 'aurora_borealis'
  | 'crimson_eclipse'
  | 'starry_nebula'
  | 'sunlit_day'
  | 'moonlit_night'
  | 'ash_sky'
  | 'abyssal_void'
  | 'neon_smog'
  | 'cathedral_shafts'

export type WeatherType =
  | 'none'
  | 'rain'
  | 'heavy_storm'
  | 'snow'
  | 'ash_embers'
  | 'fireflies'
  | 'spores'
  | 'sandstorm'
  | 'arcane_motes'
  | 'sea_spray'
  | 'petals'

export type LandmarkVista =
  | 'auto'
  | 'none'
  | 'distant_citadel'
  | 'erupting_caldera'
  | 'colossal_statue'
  | 'waterfall_cliff'
  | 'floating_monoliths'
  | 'mountain_range'
  | 'megacity_skyline'
  | 'sunken_shipwreck_bay'
  | 'world_tree'
  | 'cathedral_spires'

export type ObstacleType =
  | 'wall'
  | 'pillar'
  | 'rock'
  | 'tree'
  | 'table'
  | 'crate'
  | 'barrel'
  | 'statue'
  | 'bookshelf'
  | 'water'
  | 'lava'
  | 'space_void'
  | 'pit'
  | 'rubble'
  | 'bush'
  | 'crystal'
  | 'sarcophagus'
  | 'archway'
  | 'obelisk'
  | 'stalagmite'
  | 'mushroom'
  | 'barricade'
  | 'bone_pile'
  | 'tent'
  | 'stairs'
  // Sci-Fi & Starship Assets
  | 'sci_fi_console'
  | 'warp_core'
  | 'cryo_pod'
  | 'conduit_pipe'
  | 'airlock_door'
  | 'stasis_obelisk'
  | 'turret_emplacement'
  // Seafaring & Ship Deck Assets
  | 'ship_mast'
  | 'ship_wheel'
  | 'cannon'
  | 'cargo_net'
  | 'ship_anchor'
  | 'ship_railing'
  | 'harpoon_ballista'
  // Volcanic & Subterranean Assets
  | 'magma_vent'
  | 'obsidian_spire'
  | 'lava_geyser'
  | 'hellfire_pillar'
  | 'mine_cart'
  | 'glowing_spore_pod'
  // Glacial & Frost Assets
  | 'ice_crevasse'
  | 'frozen_relic'
  | 'ice_throne'
  | 'mammoth_ribcage'
  // Crypt, Ruins & Dungeon Assets
  | 'iron_maiden'
  | 'gargoyle'
  | 'chandelier_fallen'
  | 'soul_cage'
  | 'collapsed_column'
  | 'runic_monolith'
  // Temple, Celestial & Sky Sacred Assets
  | 'holy_font'
  | 'brazier_pedestal'
  | 'celestial_orrery'
  | 'incense_burner'
  | 'winged_reliquary'
  | 'wind_turbine_aeolian'
  // Wilderness, Forest & Swamp Assets
  | 'hollow_log'
  | 'ancient_menhir'
  | 'totem_pole'
  | 'thorn_briar'
  | 'witch_cauldron'
  | 'ancient_root_arch'
  // Tavern & Village Assets
  | 'weapon_rack'
  | 'hearth_oven'
  | 'market_stall'
  | 'hay_bale'
  | 'street_lantern'
  | 'water_trough'
  // Ocean & Island/Beach Assets
  | 'palm_tree'
  | 'shipwreck'
  | 'driftwood'
  | 'coral_reef'
  | 'beach_shack'
  | 'tiki_torch'
  | 'tide_pool_rock'
  // Modern City & Urban Metropolis Assets
  | 'skyscraper'
  | 'street_light'
  | 'city_car'
  | 'traffic_light'
  | 'dumpster'
  | 'fire_hydrant'
  | 'bus_stop'
  | 'concrete_barrier'
  | 'neon_kiosk'
  | 'metro_entrance'
  | 'newsstand'
  | 'phone_booth'
  // Futuristic City & Cyber-Metropolis Assets
  | 'arcology_spire'
  | 'hover_car'
  | 'holo_billboard'
  | 'cyber_street_light'
  | 'energy_barrier'
  | 'cyber_kiosk'
  | 'drone_pad'
  | 'plasma_generator'
  | 'vending_automat'
  | 'med_pod'
  | 'security_turret'
  // Steampunk Brass & Aetherworks Assets
  | 'steam_boiler'
  | 'clockwork_gear'
  | 'steam_pipe'
  | 'gas_lamp'
  | 'aether_coil'
  | 'airship_dock'
  | 'coal_cart'
  | 'clockwork_kiosk'
  // Sanguine & Gothic Vampire Assets
  | 'coffin'
  | 'blood_fountain'
  | 'vampire_throne'
  | 'gothic_candelabra'
  | 'iron_portcullis'
  | 'gothic_mirror'
  | 'blood_chalice_pedestal'
  // Castle & Royal Fortress Assets
  | 'castle_turret'
  | 'suit_of_armor'
  | 'royal_throne'
  | 'grand_chandelier'
  | 'drawbridge_winch'
  | 'heraldic_banner'
  | 'castle_portcullis'
  // Sewer & Under-Aqueduct Assets
  | 'sewer_pipe_junction'
  | 'sewer_grate'
  | 'sewer_valve'
  | 'sludge_barrel'
  | 'iron_ladder'
  | 'drainage_culvert'
  // Mountain & Alpine Crag Assets
  | 'mountain_peak_crag'
  | 'mountain_cairn'
  | 'rope_bridge'
  | 'alpine_pine'
  | 'snow_boulder'
  | 'mountain_shrine'
  // Plains & Prairie Farmland Assets
  | 'windmill'
  | 'haystack'
  | 'split_rail_fence'
  | 'scarecrow'
  | 'prairie_cart'
  | 'grain_silo'
  // Dessert & Sweet Confection Kingdom Assets
  | 'candy_cane'
  | 'giant_cupcake'
  | 'gingerbread_wall'
  | 'lollipop_tree'
  | 'jellybean_cluster'
  | 'frosting_fountain'
  // Arid Desert & Sunbaked Oasis Assets
  | 'saguaro_cactus'
  | 'sandstone_pillar'
  | 'sand_dune_crest'
  | 'desert_oasis_well'
  | 'desert_tent'
  | 'sun_bleached_skull'
  // Tactical Siege, Caravan, Ritual, Sci-Fi & Story Setpiece Assets
  | 'siege_catapult'
  | 'wooden_watchtower'
  | 'merchant_wagon'
  | 'blacksmith_anvil'
  | 'gibbet_cage'
  | 'arcane_circle'
  | 'ballista_turret'
  | 'collapse_trap'
  | 'alchemist_workbench'
  | 'camp_tent_pavilion'
  | 'crane_gantry'
  | 'statue_gargoyle_perch'
  | 'holo_command_table'
  | 'server_mainframe'
  | 'treasure_hoard'
  | 'banner_war_standard'
  // Interactive Puzzle & Environmental Tactical Props
  | 'explosive_barrel'
  | 'oil_barrel'
  | 'water_barrel'
  | 'frozen_pillar'
  | 'bramble_wall'
  | 'lightning_conduit'
  | 'spike_grate'
  | 'climbable_ladder'
  // Interior Architecture & Structure Furnishings
  | 'timber_post'
  | 'bar_counter'
  | 'bed'
  | 'wardrobe'
  | 'study_desk'
  | 'potion_rack'
  | 'wine_rack'
  | 'pew_bench'
  | 'planning_map_table'
  | 'altar_lectern'
  | 'training_dummy'
  | 'prison_bars'

/** Obstacles that do NOT block movement but cost double movement. Note: hazardous fluids and deep voids (water, lava, space_void, pit) are impassable. */
export const DIFFICULT_TERRAIN: ObstacleType[] = [
  'rubble',
  'bush',
  'mushroom',
  'bone_pile',
  'cargo_net',
  'conduit_pipe',
  'hollow_log',
  'ice_crevasse',
  'driftwood',
  'coral_reef',
  'fire_hydrant',
  'drone_pad',
  'thorn_briar',
  'tide_pool_rock',
  'chandelier_fallen',
  'steam_pipe',
  'sewer_grate',
  'rope_bridge',
  'snow_boulder',
  'split_rail_fence',
  'jellybean_cluster',
  'sand_dune_crest',
  'arcane_circle',
  'collapse_trap',
  'spike_grate',
]

/** Default visual height (world units) per obstacle type. */
export const OBSTACLE_HEIGHT: Record<ObstacleType, number> = {
  wall: 2.4,
  pillar: 2.6,
  rock: 1.0,
  tree: 3.5,
  table: 0.8,
  crate: 0.8,
  barrel: 0.9,
  statue: 2.2,
  bookshelf: 2.0,
  water: 0.05,
  lava: 0.05,
  space_void: 0,
  pit: 0,
  rubble: 0.35,
  bush: 0.7,
  crystal: 1.6,
  sarcophagus: 0.9,
  archway: 2.8,
  obelisk: 2.8,
  stalagmite: 1.8,
  mushroom: 1.2,
  barricade: 1.1,
  bone_pile: 0.45,
  tent: 2.2,
  stairs: 0.45,
  // Sci-Fi & Starship
  sci_fi_console: 1.1,
  warp_core: 2.8,
  cryo_pod: 2.2,
  conduit_pipe: 0.5,
  airlock_door: 2.4,
  stasis_obelisk: 2.6,
  turret_emplacement: 1.4,
  // Seafaring & Ship Deck
  ship_mast: 5.6,
  ship_wheel: 1.3,
  cannon: 1.0,
  cargo_net: 0.65,
  ship_anchor: 1.2,
  ship_railing: 1.0,
  harpoon_ballista: 1.35,
  // Volcanic & Subterranean
  magma_vent: 1.4,
  obsidian_spire: 2.6,
  lava_geyser: 1.8,
  hellfire_pillar: 2.7,
  mine_cart: 1.0,
  glowing_spore_pod: 1.35,
  // Glacial
  ice_crevasse: 0.05,
  frozen_relic: 1.8,
  ice_throne: 2.3,
  mammoth_ribcage: 2.1,
  // Crypt & Ruins
  iron_maiden: 2.3,
  gargoyle: 1.8,
  chandelier_fallen: 0.75,
  soul_cage: 2.4,
  collapsed_column: 1.1,
  runic_monolith: 2.7,
  // Temple, Celestial & Sky
  holy_font: 1.1,
  brazier_pedestal: 1.5,
  celestial_orrery: 2.3,
  incense_burner: 1.9,
  winged_reliquary: 2.4,
  wind_turbine_aeolian: 3.4,
  // Wilderness, Forest & Swamp
  hollow_log: 0.75,
  ancient_menhir: 2.5,
  totem_pole: 2.8,
  thorn_briar: 0.85,
  witch_cauldron: 1.15,
  ancient_root_arch: 2.7,
  // Tavern & Village
  weapon_rack: 1.7,
  hearth_oven: 2.3,
  market_stall: 2.2,
  hay_bale: 0.95,
  street_lantern: 2.4,
  water_trough: 0.8,
  // Ocean & Island
  palm_tree: 3.6,
  shipwreck: 2.2,
  driftwood: 0.7,
  coral_reef: 1.2,
  beach_shack: 2.4,
  tiki_torch: 2.1,
  tide_pool_rock: 0.65,
  // Modern City & Urban Metropolis
  skyscraper: 4.2,
  street_light: 2.8,
  city_car: 1.15,
  traffic_light: 2.6,
  dumpster: 1.1,
  fire_hydrant: 0.85,
  bus_stop: 2.2,
  concrete_barrier: 1.0,
  neon_kiosk: 2.1,
  metro_entrance: 2.2,
  newsstand: 2.1,
  phone_booth: 2.2,
  // Futuristic City & Cyber-Metropolis
  arcology_spire: 4.5,
  hover_car: 1.25,
  holo_billboard: 3.0,
  cyber_street_light: 2.9,
  energy_barrier: 1.15,
  cyber_kiosk: 2.2,
  drone_pad: 0.9,
  plasma_generator: 2.0,
  vending_automat: 2.1,
  med_pod: 2.2,
  security_turret: 1.4,
  // Steampunk Brass & Aetherworks
  steam_boiler: 2.9,
  clockwork_gear: 2.6,
  steam_pipe: 0.85,
  gas_lamp: 2.6,
  aether_coil: 2.8,
  airship_dock: 3.8,
  coal_cart: 1.05,
  clockwork_kiosk: 2.3,
  // Sanguine & Gothic Vampire
  coffin: 0.95,
  blood_fountain: 2.1,
  vampire_throne: 2.7,
  gothic_candelabra: 2.4,
  iron_portcullis: 2.8,
  gothic_mirror: 2.5,
  blood_chalice_pedestal: 1.35,
  // Castle & Royal Fortress
  castle_turret: 3.8,
  suit_of_armor: 2.2,
  royal_throne: 2.8,
  grand_chandelier: 2.6,
  drawbridge_winch: 2.2,
  heraldic_banner: 3.0,
  castle_portcullis: 3.0,
  // Sewer & Under-Aqueduct
  sewer_pipe_junction: 2.2,
  sewer_grate: 0.05,
  sewer_valve: 1.4,
  sludge_barrel: 1.1,
  iron_ladder: 2.8,
  drainage_culvert: 2.4,
  // Mountain & Alpine Crag
  mountain_peak_crag: 3.8,
  mountain_cairn: 1.4,
  rope_bridge: 0.45,
  alpine_pine: 3.6,
  snow_boulder: 1.25,
  mountain_shrine: 2.4,
  // Plains & Prairie Farmland
  windmill: 4.5,
  haystack: 2.1,
  split_rail_fence: 0.8,
  scarecrow: 2.1,
  prairie_cart: 1.3,
  grain_silo: 3.6,
  // Dessert & Sweet Confection Kingdom
  candy_cane: 2.8,
  giant_cupcake: 1.8,
  gingerbread_wall: 2.4,
  lollipop_tree: 3.2,
  jellybean_cluster: 0.85,
  frosting_fountain: 2.1,
  // Arid Desert & Sunbaked Oasis
  saguaro_cactus: 3.4,
  sandstone_pillar: 2.8,
  sand_dune_crest: 0.85,
  desert_oasis_well: 1.25,
  desert_tent: 2.3,
  sun_bleached_skull: 1.4,
  // Tactical Siege, Caravan, Ritual, Sci-Fi & Story Setpiece Assets
  siege_catapult: 2.3,
  wooden_watchtower: 3.6,
  merchant_wagon: 1.9,
  blacksmith_anvil: 1.05,
  gibbet_cage: 2.6,
  arcane_circle: 0.12,
  ballista_turret: 1.45,
  collapse_trap: 0.25,
  alchemist_workbench: 1.35,
  camp_tent_pavilion: 2.6,
  crane_gantry: 3.5,
  statue_gargoyle_perch: 2.5,
  holo_command_table: 1.25,
  server_mainframe: 2.4,
  treasure_hoard: 0.95,
  banner_war_standard: 2.7,
  explosive_barrel: 0.95,
  oil_barrel: 0.92,
  water_barrel: 0.92,
  frozen_pillar: 1.9,
  bramble_wall: 1.35,
  lightning_conduit: 1.95,
  spike_grate: 0.14,
  climbable_ladder: 1.65,
  // Interior Architecture & Structure Furnishings
  timber_post: 1.55,
  bar_counter: 1.02,
  bed: 0.92,
  wardrobe: 1.48,
  study_desk: 0.98,
  potion_rack: 1.42,
  wine_rack: 1.32,
  pew_bench: 0.88,
  planning_map_table: 0.96,
  altar_lectern: 1.24,
  training_dummy: 1.44,
  prison_bars: 1.52,
}

export type WallStyle = 'timber' | 'stone' | 'brick' | 'sandstone' | 'marble' | 'metal' | 'obsidian'

export type FloorMaterialKind = 'wood' | 'stone' | 'cobble' | 'marble' | 'carpet' | 'metal' | 'sandstone' | 'checker'

export interface FloorTileOverride {
  x: number
  z: number
  kind: FloorMaterialKind
}

export type StructureKind =
  | 'cottage'
  | 'tavern_inn'
  | 'barn'
  | 'stone_dungeon'
  | 'ruined_keep'
  | 'temple_sanctum'
  | 'smithy_shop'
  | 'guard_barracks'
  | 'tech_bunker'
  | 'wizard_tower'
  | 'watchtower_post'
  | 'market_bazaar'

export interface SceneStructureSpec {
  kind: StructureKind
  name?: string
  placement?: 'north' | 'south' | 'east' | 'west' | 'northeast' | 'northwest' | 'southeast' | 'southwest' | 'center'
  width?: number
  depth?: number
  doorSide?: 'north' | 'south' | 'east' | 'west'
}

export interface Obstacle {
  type: ObstacleType
  /** Footprint covers cells x .. x+w-1, z .. z+d-1 */
  x: number
  z: number
  w?: number
  d?: number
  /** Height override in world units. */
  h?: number
  /** Rotation in degrees around the vertical axis (0, 90, 180, 270). */
  rot?: number
  /** Architectural wall material override for multi-tile walkable structures inside biomes. */
  wallStyle?: WallStyle
  /** When true, prevents theme obstacle remapping from mutating this obstacle's type. */
  preserveType?: boolean
}

export type InteractableType =
  | 'chest'
  | 'door'
  | 'lever'
  | 'altar'
  | 'brazier'
  | 'bookstand'
  | 'corpse'
  | 'campfire'
  | 'portal'
  | 'well'
  | 'sign'
  | 'pressure_plate'
  | 'push_block'
  | 'rune_pillar'
  | 'crystal_beacon'
  | 'mirror_prism'
  | 'cracked_wall'
  | 'drawbridge'
  | 'chime_bell'
  | 'sluice_valve'
  | 'keyhole_pedestal'
  | 'hanging_chandelier'
  | 'siege_ballista'
  | 'bear_trap'
  | 'tripwire'
  | 'arcane_mine'

export type InteractableState = 'closed' | 'open' | 'locked' | 'used' | 'lit' | 'unlit' | 'active' | 'inactive'

export type PuzzleArchetype =
  | 'weight_plates'
  | 'light_beam'
  | 'elemental_braziers'
  | 'water_sluice'
  | 'symbol_sequence'
  | 'chime_melody'
  | 'secret_breach'
  | 'ranged_drawbridge'

export type PuzzleStatus = 'unsolved' | 'in_progress' | 'solved' | 'failed'

export interface PuzzleClue {
  id: string
  sourceInteractableId?: string
  text: string
  revealed: boolean
  skill?: Attribute
  dc?: number
}

export interface PuzzleReward {
  kind:
  | 'unlock_interactable'
  | 'unlock_exit'
  | 'extend_bridge'
  | 'drain_surface'
  | 'clear_obstacle'
  | 'reveal_interactable'
  | 'award_xp'
  | 'give_gold'
  | 'give_item'
  targetId?: string
  amount?: number
  surface?: SurfaceType
  item?: Item
}

export interface ScenePuzzle {
  id: string
  title: string
  archetype: PuzzleArchetype
  status: PuzzleStatus
  summaryForDM: string
  solutionForDM: string
  hintLadder: [string, string, string]
  hintTierUsed: number
  nodeIds: string[]
  expectedOrder?: string[]
  enteredOrder?: string[]
  clues: PuzzleClue[]
  rewards: PuzzleReward[]
  gatedTargetIds?: string[]
  /** Counter bumped on wrong attempts / reset traps */
  attempts?: number
}

export interface ScenePuzzleSpec {
  enabled?: boolean
  archetype?: PuzzleArchetype | 'auto'
  difficulty?: 'easy' | 'medium' | 'hard'
  themeHook?: string
  lockPrimaryExit?: boolean
}

export interface Interactable {
  id: string
  type: InteractableType
  x: number
  z: number
  name: string
  description: string
  state?: InteractableState
  /** Hidden interactables are not rendered until revealed by the DM. */
  hidden?: boolean
  /** Cardinal facing rotation (0 = North/-Z, 90 = East/+X, 180 = South/+Z, 270 = West/-X). */
  rot?: 0 | 90 | 180 | 270
  /** Current state value (rune symbol, pitch tone, required key item name, etc.). */
  value?: string | number
  /** Expected target value when part of a symbol/sequence/rotation puzzle. */
  targetValue?: string | number
  /** Elemental trigger affinity for magic/hazard reactions. */
  element?: 'fire' | 'cold' | 'radiant' | 'force' | 'bludgeoning'
  /** Explicit grid walkability override (bridges/plates/open walls vs push blocks/closed walls). */
  blocksMovement?: boolean
  /** Multi-tile footprint for drawbridges or cracked walls. */
  span?: { w: number; d: number }
  /** Parent ScenePuzzle ID this fixture participates in. */
  puzzleId?: string
  /** Suggested investigation/perception DC for inspecting clues on this fixture. */
  inspectDC?: number
  skillHint?: Attribute
  /** DM-only secret mechanism/solution note (excluded from player tooltips). */
  secretNote?: string
  /** Pre-populated container loot items / gold for instant tabletop looting. */
  loot?: Item[]
  lootGold?: number
  /** Perception DC to spot concealed traps/secrets passively, and Sleight of Hand DC to disarm. */
  perceptionDC?: number
  trapDC?: number
  /** Set once a trap has been spotted or sprung. */
  spotted?: boolean
  triggered?: boolean
}

export interface SceneLight {
  x: number
  z: number
  /** Height above floor, default 1.8 */
  y?: number
  color: string
  intensity: number
  kind: 'torch' | 'magic' | 'fire'
  pulse?: boolean
}

export interface GridPoint {
  x: number
  z: number
}

export interface EnemySpawn {
  id: string
  name: string
  template: EnemyTemplateId
  x: number
  z: number
  isBoss?: boolean
}

export interface NpcSpawn {
  id: string
  name: string
  x: number
  z: number
  description: string
  disposition: Disposition
  color?: string
  role?: string
  dialogue?: string
  lore?: string
  gender?: 'female' | 'male' | 'nonbinary'
  bodyFrame?: BodyFrame
  race?: RaceId
  hairStyle?: HairStyle
}

export interface Exit {
  id: string
  x: number
  z: number
  label: string
  leadsTo: string
  /** Optional seal gating travel until unlocked by puzzle/key/skill check. */
  locked?: boolean
  lockReason?: string
  unlockedByPuzzleId?: string
}

export interface SceneAmbient {
  skyColor: string
  groundColor: string
  fogColor: string
  /** Exponential fog density, 0 .. 0.08 */
  fogDensity: number
  sunColor: string
  sunIntensity: number
  timeOfDay: 'day' | 'dusk' | 'night' | 'underground'
  fogLevel?: FogLevel
  skyPreset?: SkyPreset
  weather?: WeatherType
  landmarkVista?: LandmarkVista
  hasGodRays?: boolean
}

export interface SceneBlueprint {
  id: string
  name: string
  description: string
  theme: Theme
  layout?: SceneSpec['layout']
  width: number
  depth: number
  /** Floor base colour (hex). */
  floorColor: string
  ambient: SceneAmbient
  obstacles: Obstacle[]
  interactables: Interactable[]
  lights: SceneLight[]
  partySpawns: GridPoint[]
  enemies: EnemySpawn[]
  npcs: NpcSpawn[]
  exits: Exit[]
  /** Set once the Blender compiler has baked this scene into a GLB. */
  bakedModelUrl?: string
  /** 2.5D Stepped elevation tier per cell: 0 = base ground, 1 = raised dais/cliff, -1 = sunken basin/trench */
  heights?: number[]
  /** Tactical hazard surface decals across the battlefield (fire, ice, poison, water, blessed) */
  surfaces?: SurfaceTile[]
  /** Per-tile interior or architectural floor overrides (e.g. wood planks inside a house on plains, stone flagstones inside a forest dungeon) */
  floorOverrides?: FloorTileOverride[]
  /** True if this is the party's safe sanctuary camp (BG3 camp location) */
  isCamp?: boolean
  /** Number of times the party has entered this zone. */
  visitCount?: number
  /** Built-in Zelda/BG3/classic-D&D puzzles & synchronized DM guides for this map. */
  puzzles?: ScenePuzzle[]
  /** Establishing camera focal landmark tile in the scene. */
  focalPoint?: GridPoint
}

export type PlacementZone =
  | 'center'
  | 'edge'
  | 'corner'
  | 'random'
  | 'north'
  | 'south'
  | 'east'
  | 'west'
  | 'flanking'
  | 'high_ground'
  | 'chokepoint'
  | 'clustered'
  | 'ring'
  | 'row_north'
  | 'row_south'
  | 'row_east'
  | 'row_west'
  | 'avenue_flank'
  | 'line_ns'
  | 'line_ew'
  | 'curbside'
  | 'convoy'
  | 'sidewalk_row'
  | 'market_row'
  | 'colonnade'
  | 'barricade_line'
  | 'encampment_ring'
  | 'ambush_corridor'
  | 'ritual_circle'
  | 'siege_line'

export type SceneLayout =
  | 'room'
  | 'hall'
  | 'cave'
  | 'open'
  | 'crossroads'
  | 'chasm'
  | 'cathedral'
  | 'courtyard'
  | 'chamber_complex'
  | 'l_shape'
  | 't_junction'
  | 'rotunda'
  | 'island_bastion'
  | 'winding_canyon'
  | 'split_level'
  | 'homestead'
  | 'dungeon_outpost'
  | 'village_square'
  | 'oasis_sanctum'
  | 'boulevard'
  | 'alleyway'
  | 'crescent'
  | 'bridge_crossing'
  | 'compound'
  | 'sewer_canal'
  | 'cistern_hub'
  | 'multi_room_dungeon'
  | 'tiered_aqueduct'
  | 'dockside_pier'
  | 'sunken_arena'

export type MapShape =
  | 'standard'
  | 'wide_boulevard'
  | 'deep_corridor'
  | 'l_bend'
  | 't_junction'
  | 'crescent'
  | 'hourglass'
  | 'diagonal_pass'

export type TerrainFeatureKind =
  | 'road'
  | 'highway'
  | 'alley'
  | 'river'
  | 'canal'
  | 'bridge'
  | 'plaza'
  | 'elevated_terrace'
  | 'sunken_pit'
  | 'chasm_cut'
  | 'hazard_zone'
  | 'cliff_ledge'
  | 'island_platform'
  | 'ritual_dais'
  | 'ambush_balcony'
  | 'secret_alcove'
  | 'sniper_nest'
  | 'collapsed_breach'
  | 'camp_perimeter'

export interface SceneTerrainFeatureSpec {
  kind: TerrainFeatureKind
  orientation?: 'ns' | 'ew' | 'diagonal'
  position?: 'center' | 'north' | 'south' | 'east' | 'west' | 'flanks'
  surface?: SurfaceType | FloorMaterialKind
  width?: number
}

/**
 * High-level scene description produced by the AI "scene architect".
 * The deterministic scene builder (shared/sceneBuilder.ts) turns this into a playable SceneBlueprint.
 * LLMs are good at *what* is in a place, poor at exact coordinates — so we split the job.
 */
export interface SceneSpec {
  name: string
  description: string
  theme: Theme
  layout: SceneLayout
  size: 'small' | 'medium' | 'large' | 'huge'
  mood: 'bright' | 'dim' | 'dark' | 'eerie' | 'warm' | 'misty'
  skyPreset?: SkyPreset
  weather?: WeatherType
  landmarkVista?: LandmarkVista
  focalPoint?: GridPoint | 'north' | 'center' | 'high_ground'
  mapShape?: MapShape
  /** Architectural waterway guidance for organic channels, forked canals, flooded basins, or subterranean rivers. */
  waterway?: 'none' | 'straight_canal' | 'winding_canal' | 'forked_canal' | 'flooded_basin'
  /** Architectural verticality profile controlling raised catwalks, multi-tier terraces, or sunken trenches. */
  verticality?: 'flat' | 'raised_catwalks' | 'tiered_terraces' | 'sunken_center'
  /** Structural partitioning hint for multi-chamber dungeons, alcoves, or flooded cisterns. */
  roomStructure?: 'open' | 'partitioned_rooms' | 'alcove_galleries' | 'cistern_hub'
  /** Prop and cover density guidance for tactical skirmishes vs wide thoroughfares. */
  coverDensity?: 'sparse' | 'moderate' | 'dense'
  terrainFeatures?: SceneTerrainFeatureSpec[]
  intentionalProps?: boolean
  props: { type: ObstacleType; count: number; placement?: PlacementZone; x?: number; z?: number; endX?: number; endZ?: number; spacing?: number; rot?: number }[]
  interactables: {
    type: InteractableType
    name: string
    description: string
    placement: PlacementZone
    x?: number
    z?: number
    state?: InteractableState
    hidden?: boolean
    rot?: 0 | 90 | 180 | 270
    value?: string | number
    targetValue?: string | number
    element?: Interactable['element']
    blocksMovement?: boolean
    span?: { w: number; d: number }
    puzzleId?: string
    inspectDC?: number
    skillHint?: Attribute
    secretNote?: string
  }[]
  enemies: { template: EnemyTemplateId; name: string; count: number; placement?: PlacementZone; x?: number; z?: number; isBoss?: boolean }[]
  npcs: { name: string; description: string; disposition: Disposition; role?: string; dialogue?: string; lore?: string; placement?: PlacementZone; x?: number; z?: number; gender?: 'female' | 'male' | 'nonbinary'; bodyFrame?: BodyFrame; race?: RaceId; hairStyle?: HairStyle }[]
  exits: { label: string; leadsTo: string; side: 'north' | 'south' | 'east' | 'west'; locked?: boolean; lockReason?: string; unlockedByPuzzleId?: string }[]
  /** Optional multi-tile walkable buildings, houses, inns, or embedded stone dungeons placed inside the map. */
  structures?: SceneStructureSpec[]
  /** Optional AI-authored puzzle intent built deterministically into the scene blueprint. */
  puzzle?: ScenePuzzleSpec
}

// ─────────────────────────────────────────── Game state

export interface CombatantResource {
  actionAvailable: boolean
  extraActionAvailable?: boolean
  bonusAvailable: boolean
  reactionAvailable?: boolean
  movementLeft: number
  turnEnded?: boolean
}

export interface CombatState {
  active: boolean
  round: number
  order: string[]
  turnIndex: number
  /** Resources of the current actor. */
  actionAvailable: boolean
  bonusAvailable: boolean
  reactionAvailable?: boolean
  movementLeft: number
  /** Per-combatant turn resources for BG3-style shared initiative and independent character budgets */
  combatantResources?: Record<string, CombatantResource>
}

export type LogKind = 'dm' | 'player' | 'roll' | 'system' | 'combat'

export interface LogEntry {
  id: string
  kind: LogKind
  text: string
  speaker?: string
  roll?: RollRecord
  /** True when a roll or system notice belongs in the dedicated Combat Log feed. */
  isCombat?: boolean
  /** Marks that any narrative XP reward in this log entry has already been applied to party state */
  xpApplied?: boolean
  /** Zone / scene ID where this log entry occurred. */
  sceneId?: string
  /** Display name of the zone / scene where this log entry occurred. */
  sceneName?: string
  /** Which visit to this zone this log entry belongs to (1, 2, ...). */
  visitNumber?: number
  /** When true, interactive choice buttons in this DM log entry are permanently locked. */
  choicesLocked?: boolean
  ts: number
}

export interface ZoneSummary {
  sceneId: string
  sceneName: string
  theme: Theme
  visitCount: number
  lastVisitedAt: number
  /** Concise 2-4 sentence narrative digest of what happened in this zone. */
  narrativeSummary: string
  /** Key milestones (checks rolled, foes defeated, NPCs met/recruited, interactables used, quests). */
  keyEvents: string[]
  /** Current state snapshot of the zone (hostiles, NPCs, interactables). */
  statusSnapshot: string
}

export interface RollRecord {
  kind: 'check' | 'attack' | 'damage' | 'save' | 'initiative' | 'heal' | 'death_save'
  label: string
  actorName: string
  dice: number[]
  sides: number
  modifier: number
  total: number
  dc?: number
  success?: boolean
  critical?: boolean
}

export interface CampaignBeat {
  id: string
  title: string
  summary: string
  act: 1 | 2 | 3
  status: 'upcoming' | 'active' | 'resolved'
  resolvedNote?: string
}

export interface WorldConsequence {
  id: string
  summary: string
  sceneName?: string
  ts: number
}

export interface CampaignArc {
  act: 1 | 2 | 3
  title: string
  overarchingThreat: string
  antagonistName?: string
  currentTwist?: string
  beats: CampaignBeat[]
  worldConsequences: WorldConsequence[]
}

export type FactionTier = 'Hostile' | 'Unfriendly' | 'Neutral' | 'Friendly' | 'Allied'

export interface FactionStanding {
  id: string
  name: string
  reputation: number
  tier: FactionTier
  notes: string[]
}

export interface RecurringNpcMemory {
  id: string
  name: string
  role?: string
  lastSeenScene?: string
  attitude: 'hostile' | 'wary' | 'neutral' | 'warm' | 'devoted'
  summary: string
  alive: boolean
}

export type ApprovalTier = 'Rival' | 'Cold' | 'Neutral' | 'Warm' | 'Trusted' | 'Devoted'

export interface CompanionApproval {
  entityId: string
  score: number
  tier: ApprovalTier
  recentReason?: string
}

export interface GameState {
  version: number
  campaignTitle: string
  premise: string
  scene: SceneBlueprint | null
  /** Retained archive of all created/visited areas in this adventure, keyed by scene id and normalized name. */
  scenes?: Record<string, SceneBlueprint>
  entities: Record<string, Entity>
  partyIds: string[]
  /** The character currently controlled in exploration. */
  leaderId: string
  combat: CombatState
  inventory: Item[]
  /** Party treasury / gold coins purse (standard currency). */
  gold?: number
  quests: Quest[]
  log: LogEntry[]
  /** Rolling summary of older events across zones (keeps the DM prompt compact). */
  summary: string
  /** Per-zone narrative summaries and key events keyed by scene id and normalized scene name. */
  zoneSummaries?: Record<string, ZoneSummary>
  /** Scenes visited, for continuity. */
  visited: string[]
  /** Saved prior scene ID when traveling to camp (BG3 Camp Mechanic) */
  preCampSceneId?: string
  /** Saved prior coordinates when traveling to camp */
  preCampPositions?: Record<string, { x: number; z: number }>
  /** Slain / deceased NPCs and enemies in this campaign, preserving permanent death across scenes. */
  slain?: string[]
  /** Companions resting at camp (BG3 Camp Roster). Max 8 total combined between active party and camp. */
  campPartyIds?: string[]
  /** Interaction history counts with NPCs (tracks dialogue engagement for recruitment affinity). */
  npcInteractions?: Record<string, number>
  /** BG3-style Heroic Inspiration points shared by the party (used to reroll d20 checks, max 4). */
  inspiration?: number
  /** BG3-style party movement grouping assignments, mapping entityId -> groupId ('group1' | 'group2' | 'solo') */
  partyGroups?: Record<string, string>
  /** Coalesced client-side map/puzzle state changes pending delivery into the next DM prompt. */
  pendingWorldEvents?: string[]
  /** Hidden 3-act narrative campaign spine & world consequences. */
  campaignArc?: CampaignArc
  /** Dynamic faction standings (-100..+100) keyed by normalized faction slug. */
  factions?: Record<string, FactionStanding>
  /** Recurring NPCs & contacts remembered across scenes. */
  recurringNpcs?: Record<string, RecurringNpcMemory>
  /** Companion approval scores & tiers keyed by companion entityId. */
  companionApproval?: Record<string, CompanionApproval>
  /** Player/DM map layout & architectural preferences applied to generated scenes and re-rolls. */
  mapDirectives?: {
    layout?: SceneLayout | 'auto'
    waterway?: SceneSpec['waterway']
    verticality?: SceneSpec['verticality']
  }
}

// ─────────────────────────────────────────── Client ⇄ Server protocol

/** Flat, provider-friendly effect record emitted by the DM. */
export type Effect =
  | { type: 'damage'; targetId: string; amount: number; damageType?: string }
  | { type: 'heal'; targetId: string; amount: number }
  | { type: 'temp_hp'; targetId: string; amount: number }
  | { type: 'condition'; targetId: string; condition: Condition }
  | { type: 'remove_condition'; targetId: string; conditionId: ConditionId }
  | { type: 'move'; targetId: string; x: number; z: number }
  | { type: 'spawn_enemy'; template: EnemyTemplateId; name?: string; x?: number; z?: number; placement?: PlacementZone; id?: string }
  | { type: 'spawn_npc'; name: string; role: string; description: string; disposition?: Disposition; x?: number; z?: number; placement?: PlacementZone; dialogue?: string; id?: string; gender?: 'female' | 'male' | 'nonbinary'; bodyFrame?: BodyFrame; race?: RaceId; hairStyle?: HairStyle }
  | { type: 'recruit_npc'; npcId?: string; npcName?: string; targetDestination?: 'party' | 'camp'; archetype?: ArchetypeId; race?: RaceId; role?: string }
  | { type: 'swap_party_member'; benchId: string; activateId: string }
  | { type: 'send_to_camp'; targetId: string }
  | { type: 'bring_to_party'; targetId: string }
  | { type: 'dismiss_companion'; targetId: string }
  | { type: 'remove_entity'; targetId: string }
  | { type: 'set_disposition'; targetId: string; disposition: Disposition }
  | { type: 'give_item'; item: Item }
  | { type: 'remove_item'; itemName: string; quantity: number }
  | { type: 'award_xp'; amount: number }
  | { type: 'give_gold'; amount: number; reason?: string }
  | { type: 'spend_gold'; amount: number; reason?: string }
  | { type: 'interactable_state'; interactableId: string; state?: InteractableState; hidden?: boolean; rot?: 0 | 90 | 180 | 270; value?: string | number; x?: number; z?: number }
  | { type: 'spawn_surface'; x: number; z: number; surface: SurfaceType; radius?: number }
  | { type: 'spawn_interactable'; name: string; interactableType: InteractableType; x?: number; z?: number; description?: string; state?: InteractableState; hidden?: boolean; id?: string; rot?: 0 | 90 | 180 | 270; value?: string | number; puzzleId?: string }
  | { type: 'spawn_prop'; obstacleType: ObstacleType; count?: number; placement?: PlacementZone; x?: number; z?: number; rot?: number }
  | { type: 'modify_terrain'; action: 'toggle_bridge' | 'drain_surface' | 'flood_surface' | 'set_elevation'; interactableId?: string; x?: number; z?: number; radius?: number; surface?: SurfaceType; height?: number }
  | { type: 'remove_prop'; obstacleType?: ObstacleType; x: number; z: number; spawnRubble?: boolean }
  | { type: 'move_prop'; obstacleType?: ObstacleType; fromX: number; fromZ: number; toX: number; toZ: number }
  | { type: 'puzzle_update'; puzzleId: string; status?: PuzzleStatus; hintTierUsed?: number; revealClueIndex?: number; enteredOrder?: string[]; awardRewards?: boolean; reason?: string }
  | { type: 'unlock_exit'; exitIdOrLabel: string; locked?: boolean; reason?: string }
  | { type: 'inspiration'; delta: number }
  | { type: 'quest'; quest: Quest }
  | { type: 'faction_reputation'; factionName: string; delta: number; reason: string }
  | { type: 'companion_approval'; targetId: string; delta: number; reason: string }
  | {
      type: 'story_beat'
      action: 'advance_act' | 'add_consequence' | 'resolve_beat' | 'set_twist' | 'track_npc'
      title?: string
      summary: string
      npcName?: string
      npcRole?: string
      npcAttitude?: RecurringNpcMemory['attitude']
    }
  | { type: 'start_combat' }
  | { type: 'end_combat' }
  | { type: 'turn_cost'; action: boolean; bonus: boolean }
  | { type: 'reaction_spent'; targetId: string }
  | { type: 'new_scene'; scene: SceneBlueprint }

export type AIProviderId = 'gemini' | 'openai'

export interface DMRequest {
  kind: 'action' | 'interact' | 'travel' | 'narrate' | 'start'
  message: string
  /** The character performing the action. */
  actorId: string
  state: GameState
  provider?: AIProviderId
}

export interface DMResponse {
  narration: string
  effects: Effect[]
  rolls: RollRecord[]
  provider: AIProviderId
  error?: string
}

export interface BakeResponse {
  ok: boolean
  url?: string
  error?: string
  seconds?: number
}

export interface HealthResponse {
  ok: boolean
  providers: Record<AIProviderId, boolean>
  defaultProvider: AIProviderId
  blender: boolean
  ue5ProjectReady?: boolean
  pbrOverridesCount?: number
}
