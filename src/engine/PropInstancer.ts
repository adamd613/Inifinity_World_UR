import * as THREE from 'three'
import type { Obstacle, SceneBlueprint, Theme } from '../../shared/types'
import type { AssetLoader } from './AssetLoader'
import { disposeObject3D } from './disposeUtils'

export interface BiomePropSpec {
  /** Key in `public/assets/manifest.json` under `packs.props` */
  packKey: string
  /** Named mesh/group inside the .glb pack */
  nodeName: string
  /** Wind sway amplitude in world units (0 = static rigid prop) */
  windAmp: number
  /** Whether to randomize yaw freely when `obs.rot` is unspecified */
  freeYaw: boolean
  /** Slight organic lean tilt magnitude in radians */
  maxLeanRad: number
  /** Expected native height in Blender/GLB units for scale fitting */
  baseHeight: number
  /** Scale local X/Z span to match rectangular multi-tile obstacles like tables, bars, and beds */
  fitFootprint?: boolean
}

interface PrimitiveTemplate {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  localMatrix: THREE.Matrix4
  isFallback: boolean
}

export interface InstancedBatchSummary {
  specKey: string
  packKey: string
  nodeName: string
  count: number
  windAmp: number
}

interface PropPlacement {
  obs: Obstacle
  cx: number
  cy: number
  cz: number
  yaw: number
  leanX: number
  leanZ: number
  scaleX: number
  scaleY: number
  scaleZ: number
  tint: THREE.Color
}

const DARK_OUTDOOR_THEMES = new Set<string>([
  'volcano',
  'volcanic',
  'cavern',
  'crypt',
  'swamp',
  'abyssal',
  'sanguine',
  'sewer',
])

const COASTAL_TROPICAL_THEMES = new Set<string>([
  'island',
  'ocean',
  'desert',
])

const SCIFI_THEMES = new Set<string>([
  'space',
  'cyberpunk',
  'steampunk',
  'astral',
])

const FROST_THEMES = new Set<string>(['glacier', 'mountain'])

const TEMPLE_THEMES = new Set<string>(['temple', 'desert', 'ruins', 'celestial'])

/**
 * Resolve sculpted GLB prop pack + node name for a tile obstacle in a given biome theme.
 * Returns null for bespoke structural spans (`wall`, `stairs`, large multi-tile >2 props, or specialized landmarks)
 * so they keep full per-tile custom construction.
 */
export function resolveBiomePropSpec(obs: Obstacle, theme: Theme | string): BiomePropSpec | null {
  const w = obs.w || 1
  const d = obs.d || 1
  if (w > 2.05 || d > 2.05) return null

  const t = obs.type
  // Structure doorways carry `wallStyle` and render via seamless batched wall geometry instead of ruin arches
  if (t === 'archway' && obs.wallStyle) return null
  if (t === 'palm_tree') {
    return { packKey: 'biome_wilderness', nodeName: 'prop_tree_palm', windAmp: 0.085, freeYaw: true, maxLeanRad: 0.055, baseHeight: 3.38 }
  }
  if (t === 'alpine_pine') {
    return { packKey: 'biome_wilderness', nodeName: 'prop_tree_pine', windAmp: 0.042, freeYaw: true, maxLeanRad: 0.04, baseHeight: 3.16 }
  }
  if (t === 'tree') {
    if (DARK_OUTDOOR_THEMES.has(theme)) {
      return { packKey: 'biome_wilderness', nodeName: 'prop_tree_dead', windAmp: 0.015, freeYaw: true, maxLeanRad: 0.055, baseHeight: 2.20 }
    }
    if (COASTAL_TROPICAL_THEMES.has(theme)) {
      return { packKey: 'biome_wilderness', nodeName: 'prop_tree_palm', windAmp: 0.085, freeYaw: true, maxLeanRad: 0.055, baseHeight: 3.38 }
    }
    if (FROST_THEMES.has(theme)) {
      return { packKey: 'biome_wilderness', nodeName: 'prop_tree_pine', windAmp: 0.042, freeYaw: true, maxLeanRad: 0.04, baseHeight: 3.16 }
    }
    return { packKey: 'biome_wilderness', nodeName: 'prop_tree_oak', windAmp: 0.055, freeYaw: true, maxLeanRad: 0.045, baseHeight: 3.05 }
  }

  if (t === 'pillar') {
    if (obs.wallStyle) {
      if (obs.wallStyle === 'timber') {
        return { packKey: 'biome_interior', nodeName: 'prop_timber_post', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.55 }
      }
      return null
    }
    if (theme === 'tavern') {
      return { packKey: 'biome_interior', nodeName: 'prop_timber_post', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.55 }
    }
    if (SCIFI_THEMES.has(theme)) {
      return { packKey: 'biome_arcane_scifi', nodeName: 'prop_pillar_tech', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 2.0 }
    }
    if (TEMPLE_THEMES.has(theme)) {
      return { packKey: 'biome_dungeon', nodeName: 'prop_pillar_temple', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.98 }
    }
    return { packKey: 'biome_dungeon', nodeName: 'prop_pillar_gothic', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 2.0 }
  }

  if (t === 'rock') {
    if (theme === 'volcano' || theme === 'volcanic' || theme === 'abyssal') {
      return { packKey: 'biome_wilderness', nodeName: 'prop_rock_lava', windAmp: 0, freeYaw: true, maxLeanRad: 0.06, baseHeight: 0.90 }
    }
    if (FROST_THEMES.has(theme)) {
      return { packKey: 'biome_wilderness', nodeName: 'prop_rock_ice', windAmp: 0, freeYaw: true, maxLeanRad: 0.05, baseHeight: 1.09 }
    }
    return { packKey: 'biome_wilderness', nodeName: 'prop_rock_crag', windAmp: 0, freeYaw: true, maxLeanRad: 0.06, baseHeight: 0.63 }
  }

  const DIRECT_MAP: Record<string, BiomePropSpec> = {
    bush: { packKey: 'biome_wilderness', nodeName: 'prop_bush', windAmp: 0.055, freeYaw: true, maxLeanRad: 0.04, baseHeight: 0.64 },
    mushroom: { packKey: 'biome_wilderness', nodeName: 'prop_mushroom', windAmp: 0.024, freeYaw: true, maxLeanRad: 0.05, baseHeight: 0.91 },
    stalagmite: { packKey: 'biome_wilderness', nodeName: 'prop_stalagmite', windAmp: 0, freeYaw: true, maxLeanRad: 0.04, baseHeight: 1.12 },
    saguaro_cactus: { packKey: 'biome_wilderness', nodeName: 'prop_saguaro_cactus', windAmp: 0.018, freeYaw: true, maxLeanRad: 0.03, baseHeight: 1.65 },
    snow_boulder: { packKey: 'biome_wilderness', nodeName: 'prop_snow_boulder', windAmp: 0, freeYaw: true, maxLeanRad: 0.05, baseHeight: 0.65 },
    hollow_log: { packKey: 'biome_wilderness', nodeName: 'prop_hollow_log', windAmp: 0, freeYaw: true, maxLeanRad: 0.035, baseHeight: 0.45 },
    obelisk: { packKey: 'biome_dungeon', nodeName: 'prop_obelisk', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 2.12 },
    sarcophagus: { packKey: 'biome_dungeon', nodeName: 'prop_sarcophagus', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.62 },
    rubble: { packKey: 'biome_dungeon', nodeName: 'prop_rubble', windAmp: 0, freeYaw: true, maxLeanRad: 0.04, baseHeight: 0.42 },
    bone_pile: { packKey: 'biome_dungeon', nodeName: 'prop_bone_pile', windAmp: 0, freeYaw: true, maxLeanRad: 0.03, baseHeight: 0.46 },
    crystal: { packKey: 'biome_dungeon', nodeName: 'prop_crystal', windAmp: 0, freeYaw: true, maxLeanRad: 0.04, baseHeight: 0.96 },
    archway: { packKey: 'biome_dungeon', nodeName: 'prop_archway', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.66 },
    statue: { packKey: 'biome_dungeon', nodeName: 'prop_statue', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.65 },
    barricade: { packKey: 'biome_dungeon', nodeName: 'prop_barricade', windAmp: 0, freeYaw: false, maxLeanRad: 0.02, baseHeight: 0.72 },
    crate: { packKey: 'biome_tavern', nodeName: 'prop_crate', windAmp: 0, freeYaw: false, maxLeanRad: 0.015, baseHeight: 0.64 },
    barrel: { packKey: 'biome_tavern', nodeName: 'prop_barrel', windAmp: 0, freeYaw: true, maxLeanRad: 0.02, baseHeight: 0.72 },
    bookshelf: { packKey: 'biome_tavern', nodeName: 'prop_bookshelf', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.44 },
    banner: { packKey: 'biome_tavern', nodeName: 'prop_banner', windAmp: 0.068, freeYaw: false, maxLeanRad: 0, baseHeight: 1.95 },
    tent: { packKey: 'biome_tavern', nodeName: 'prop_tent', windAmp: 0.016, freeYaw: false, maxLeanRad: 0, baseHeight: 1.06 },
    timber_post: { packKey: 'biome_interior', nodeName: 'prop_timber_post', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.55 },
    bar_counter: { packKey: 'biome_interior', nodeName: 'prop_bar_counter', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.02, fitFootprint: true },
    bed: { packKey: 'biome_interior', nodeName: 'prop_bed', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.92, fitFootprint: true },
    wardrobe: { packKey: 'biome_interior', nodeName: 'prop_wardrobe', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.48 },
    study_desk: { packKey: 'biome_interior', nodeName: 'prop_study_desk', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.98 },
    potion_rack: { packKey: 'biome_interior', nodeName: 'prop_potion_rack', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.42 },
    wine_rack: { packKey: 'biome_interior', nodeName: 'prop_wine_rack', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.32 },
    pew_bench: { packKey: 'biome_interior', nodeName: 'prop_pew_bench', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.88, fitFootprint: true },
    planning_map_table: { packKey: 'biome_interior', nodeName: 'prop_planning_map_table', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.96, fitFootprint: true },
    altar_lectern: { packKey: 'biome_interior', nodeName: 'prop_altar_lectern', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.24 },
    training_dummy: { packKey: 'biome_interior', nodeName: 'prop_training_dummy', windAmp: 0, freeYaw: false, maxLeanRad: 0.02, baseHeight: 1.44 },
    prison_bars: { packKey: 'biome_interior', nodeName: 'prop_prison_bars', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.52, fitFootprint: true },
    weapon_rack: { packKey: 'biome_interior', nodeName: 'prop_weapon_rack', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.40 },
    hearth_oven: { packKey: 'biome_interior', nodeName: 'prop_hearth_oven', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.52 },
    blacksmith_anvil: { packKey: 'biome_interior', nodeName: 'prop_blacksmith_anvil', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.94 },
    royal_throne: { packKey: 'biome_interior', nodeName: 'prop_royal_throne', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.52 },
    suit_of_armor: { packKey: 'biome_interior', nodeName: 'prop_suit_of_armor', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.54 },
    brazier_pedestal: { packKey: 'biome_interior', nodeName: 'prop_brazier_pedestal', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.12 },
    gothic_candelabra: { packKey: 'biome_interior', nodeName: 'prop_gothic_candelabra', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.46 },
    anchor: { packKey: 'biome_nautical', nodeName: 'prop_anchor', windAmp: 0, freeYaw: false, maxLeanRad: 0.03, baseHeight: 0.92 },
    coffin: { packKey: 'biome_nautical', nodeName: 'prop_coffin', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.58 },
    haystack: { packKey: 'biome_nautical', nodeName: 'prop_haystack', windAmp: 0.012, freeYaw: true, maxLeanRad: 0.03, baseHeight: 0.95 },
    tide_pool_rock: { packKey: 'biome_nautical', nodeName: 'prop_tide_pool_rock', windAmp: 0, freeYaw: true, maxLeanRad: 0.03, baseHeight: 0.34 },
    driftwood: { packKey: 'biome_nautical', nodeName: 'prop_driftwood', windAmp: 0, freeYaw: true, maxLeanRad: 0.035, baseHeight: 0.46 },
    coral_reef: { packKey: 'biome_nautical', nodeName: 'prop_coral_reef', windAmp: 0.015, freeYaw: true, maxLeanRad: 0.04, baseHeight: 0.79 },
    shipwreck: { packKey: 'biome_nautical', nodeName: 'prop_shipwreck', windAmp: 0, freeYaw: false, maxLeanRad: 0.04, baseHeight: 1.03 },
    console: { packKey: 'biome_arcane_scifi', nodeName: 'prop_console', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.24 },
    warp_core: { packKey: 'biome_arcane_scifi', nodeName: 'prop_warp_core', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.75 },
    steampunk_gear: { packKey: 'biome_arcane_scifi', nodeName: 'prop_steampunk_gear', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.08 },
    steampunk_pipe: { packKey: 'biome_arcane_scifi', nodeName: 'prop_steampunk_pipe', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.02 },
    sewer_pipe_junction: { packKey: 'biome_arcane_scifi', nodeName: 'prop_steampunk_pipe', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.02 },
    sewer_valve: { packKey: 'biome_arcane_scifi', nodeName: 'prop_steampunk_pipe', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.02 },
    aether_coil: { packKey: 'biome_arcane_scifi', nodeName: 'prop_lightning_conduit', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.86 },
    holo_command_table: { packKey: 'biome_arcane_scifi', nodeName: 'prop_holo_command_table', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.25 },
    server_mainframe: { packKey: 'biome_arcane_scifi', nodeName: 'prop_server_mainframe', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 2.16 },
    lightning_conduit: { packKey: 'biome_arcane_scifi', nodeName: 'prop_lightning_conduit', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.86 },
    arcane_circle: { packKey: 'biome_dungeon', nodeName: 'prop_arcane_circle', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.06 },
    iron_portcullis: { packKey: 'biome_dungeon', nodeName: 'prop_iron_portcullis', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.70 },
    castle_portcullis: { packKey: 'biome_dungeon', nodeName: 'prop_iron_portcullis', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.70 },
    spike_grate: { packKey: 'biome_dungeon', nodeName: 'prop_spike_grate', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.24 },
    climbable_ladder: { packKey: 'biome_dungeon', nodeName: 'prop_climbable_ladder', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.64 },
    gargoyle: { packKey: 'biome_dungeon', nodeName: 'prop_statue_gargoyle', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.80 },
    statue_gargoyle_perch: { packKey: 'biome_dungeon', nodeName: 'prop_statue_gargoyle', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.80 },
    explosive_barrel: { packKey: 'biome_tavern', nodeName: 'prop_explosive_barrel', windAmp: 0, freeYaw: true, maxLeanRad: 0.015, baseHeight: 0.76 },
    treasure_hoard: { packKey: 'biome_tavern', nodeName: 'prop_treasure_hoard', windAmp: 0, freeYaw: true, maxLeanRad: 0.015, baseHeight: 0.45 },
    alchemist_workbench: { packKey: 'biome_tavern', nodeName: 'prop_alchemist_workbench', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.96 },
    frozen_pillar: { packKey: 'biome_wilderness', nodeName: 'prop_frozen_pillar', windAmp: 0, freeYaw: true, maxLeanRad: 0.02, baseHeight: 1.85 },
    bramble_wall: { packKey: 'biome_wilderness', nodeName: 'prop_bramble_wall', windAmp: 0.028, freeYaw: false, maxLeanRad: 0.02, baseHeight: 1.30 },
    thorn_briar: { packKey: 'biome_wilderness', nodeName: 'prop_bramble_wall', windAmp: 0.035, freeYaw: true, maxLeanRad: 0.03, baseHeight: 1.30 },
    // Tactical Setpiece & Barrelmancy Pack (`biome_tactical`)
    oil_barrel: { packKey: 'biome_tactical', nodeName: 'prop_oil_barrel', windAmp: 0, freeYaw: true, maxLeanRad: 0.02, baseHeight: 0.78 },
    water_barrel: { packKey: 'biome_tactical', nodeName: 'prop_water_barrel', windAmp: 0, freeYaw: true, maxLeanRad: 0.02, baseHeight: 0.76 },
    siege_catapult: { packKey: 'biome_tactical', nodeName: 'prop_siege_catapult', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.90, fitFootprint: true },
    ballista_turret: { packKey: 'biome_tactical', nodeName: 'prop_ballista_turret', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.86 },
    merchant_wagon: { packKey: 'biome_tactical', nodeName: 'prop_merchant_wagon', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.12, fitFootprint: true },
    wooden_watchtower: { packKey: 'biome_tactical', nodeName: 'prop_wooden_watchtower', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.72 },
    banner_war_standard: { packKey: 'biome_tactical', nodeName: 'prop_banner_war_standard', windAmp: 0.06, freeYaw: false, maxLeanRad: 0, baseHeight: 2.12 },
    camp_tent_pavilion: { packKey: 'biome_tactical', nodeName: 'prop_camp_tent_pavilion', windAmp: 0.015, freeYaw: false, maxLeanRad: 0, baseHeight: 1.48 },
    gibbet_cage: { packKey: 'biome_tactical', nodeName: 'prop_gibbet_cage', windAmp: 0.02, freeYaw: false, maxLeanRad: 0, baseHeight: 1.86 },
    // Urban, Modern & Cyberpunk Street Pack (`biome_urban_cyber`)
    street_light: { packKey: 'biome_urban_cyber', nodeName: 'prop_street_light', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 2.12 },
    street_lantern: { packKey: 'biome_urban_cyber', nodeName: 'prop_street_light', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 2.12 },
    cyber_street_light: { packKey: 'biome_urban_cyber', nodeName: 'prop_cyber_street_light', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 2.16 },
    city_car: { packKey: 'biome_urban_cyber', nodeName: 'prop_city_car', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.74, fitFootprint: true },
    hover_car: { packKey: 'biome_urban_cyber', nodeName: 'prop_hover_car', windAmp: 0.015, freeYaw: false, maxLeanRad: 0, baseHeight: 0.72, fitFootprint: true },
    market_stall: { packKey: 'biome_urban_cyber', nodeName: 'prop_market_stall', windAmp: 0.012, freeYaw: false, maxLeanRad: 0, baseHeight: 1.46, fitFootprint: true },
    cyber_kiosk: { packKey: 'biome_urban_cyber', nodeName: 'prop_cyber_kiosk', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.72 },
    neon_kiosk: { packKey: 'biome_urban_cyber', nodeName: 'prop_cyber_kiosk', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.72 },
    clockwork_kiosk: { packKey: 'biome_urban_cyber', nodeName: 'prop_cyber_kiosk', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.72 },
    concrete_barrier: { packKey: 'biome_urban_cyber', nodeName: 'prop_concrete_barrier', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.68, fitFootprint: true },
    energy_barrier: { packKey: 'biome_urban_cyber', nodeName: 'prop_energy_barrier', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.86, fitFootprint: true },
    gas_lamp: { packKey: 'biome_urban_cyber', nodeName: 'prop_gas_lamp', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 2.16 },
    // Gothic, Sanguine & Castle Landmarks (`biome_gothic_castle`)
    blood_fountain: { packKey: 'biome_gothic_castle', nodeName: 'prop_blood_fountain', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.36 },
    iron_maiden: { packKey: 'biome_gothic_castle', nodeName: 'prop_iron_maiden', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.66 },
    soul_cage: { packKey: 'biome_gothic_castle', nodeName: 'prop_soul_cage', windAmp: 0.018, freeYaw: false, maxLeanRad: 0, baseHeight: 1.76 },
    holy_font: { packKey: 'biome_gothic_castle', nodeName: 'prop_holy_font', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.14 },
    incense_burner: { packKey: 'biome_gothic_castle', nodeName: 'prop_incense_burner', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.32 },
    celestial_orrery: { packKey: 'biome_gothic_castle', nodeName: 'prop_celestial_orrery', windAmp: 0.014, freeYaw: false, maxLeanRad: 0, baseHeight: 1.24 },
    winged_reliquary: { packKey: 'biome_gothic_castle', nodeName: 'prop_wing_reliquary', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.32 },
    // Wilderness, Prairie, Desert & Tribal Extras (`biome_wilderness_extra`)
    windmill: { packKey: 'biome_wilderness_extra', nodeName: 'prop_windmill', windAmp: 0.015, freeYaw: false, maxLeanRad: 0, baseHeight: 1.98 },
    scarecrow: { packKey: 'biome_wilderness_extra', nodeName: 'prop_scarecrow', windAmp: 0.032, freeYaw: false, maxLeanRad: 0.04, baseHeight: 1.68 },
    split_rail_fence: { packKey: 'biome_wilderness_extra', nodeName: 'prop_split_rail_fence', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.88, fitFootprint: true },
    totem_pole: { packKey: 'biome_wilderness_extra', nodeName: 'prop_totem_pole', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 1.88 },
    ancient_menhir: { packKey: 'biome_wilderness_extra', nodeName: 'prop_ancient_menhir', windAmp: 0, freeYaw: false, maxLeanRad: 0.02, baseHeight: 1.72 },
    witch_cauldron: { packKey: 'biome_wilderness_extra', nodeName: 'prop_witch_cauldron', windAmp: 0, freeYaw: true, maxLeanRad: 0.02, baseHeight: 0.72 },
    desert_tent: { packKey: 'biome_wilderness_extra', nodeName: 'prop_desert_tent', windAmp: 0.018, freeYaw: false, maxLeanRad: 0, baseHeight: 1.24 },
    tiki_torch: { packKey: 'biome_wilderness_extra', nodeName: 'prop_tiki_torch', windAmp: 0.022, freeYaw: true, maxLeanRad: 0.03, baseHeight: 1.84 },
  }

  if (t === 'coffin' && (theme === 'sanguine' || theme === 'crypt' || theme === 'castle')) {
    return { packKey: 'biome_gothic_castle', nodeName: 'prop_coffin_gothic', windAmp: 0, freeYaw: false, maxLeanRad: 0, baseHeight: 0.56 }
  }

  return DIRECT_MAP[t] ?? null
}

function deterministicHash(x: number, z: number, salt: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453123
  return s - Math.floor(s)
}

export function computeInstanceTintColor(theme: Theme | string, obs: Obstacle): THREE.Color {
  const h = deterministicHash(obs.x, obs.z, obs.type.length * 13 + 7)
  const shade = 0.88 + h * 0.22 // [0.88 .. 1.10] subtle micro-variation
  const c = new THREE.Color(shade, shade, shade)
  if (DARK_OUTDOOR_THEMES.has(theme)) {
    c.r *= 0.95
    c.g *= 0.92
    c.b *= 0.98
  } else if (theme === 'forest' || theme === 'swamp') {
    c.r *= 0.94 + h * 0.06
    c.g *= 0.98 + h * 0.08
    c.b *= 0.90
  } else if (theme === 'desert' || theme === 'island' || theme === 'temple') {
    c.r *= 1.04
    c.g *= 0.99
    c.b *= 0.90
  }
  return c
}

export function computePropPlacement(obs: Obstacle, bp: SceneBlueprint, spec: BiomePropSpec): PropPlacement {
  const w = obs.w || 1
  const d = obs.d || 1
  const cx = obs.x + w / 2
  const cz = obs.z + d / 2
  const gx = Math.floor(cx)
  const gz = Math.floor(cz)
  const tier =
    bp.heights && gx >= 0 && gx < bp.width && gz >= 0 && gz < bp.depth
      ? bp.heights[gz * bp.width + gx] || 0
      : 0
  const cy = tier * 0.45

  const h1 = deterministicHash(obs.x, obs.z, 19)
  const h2 = deterministicHash(obs.x, obs.z, 43)
  const h3 = deterministicHash(obs.x, obs.z, 79)

  const hasExplicitRot = obs.rot !== undefined && obs.rot !== null
  const autoRotatedForSpan = !hasExplicitRot && spec.fitFootprint && d > w
  const yaw = hasExplicitRot
    ? (obs.rot! * Math.PI) / 180
    : autoRotatedForSpan
      ? Math.PI * 0.5
      : spec.freeYaw
        ? h1 * Math.PI * 2
        : Math.floor(h1 * 4) * (Math.PI * 0.5)

  const leanX = (h2 - 0.5) * 2 * spec.maxLeanRad
  const leanZ = (h3 - 0.5) * 2 * spec.maxLeanRad

  const footprintScale = Math.min(1.45, Math.max(0.85, Math.min(w, d) * 0.98))
  const organicScale = spec.freeYaw ? 0.92 + h2 * 0.18 : 1.0
  let sx = footprintScale * organicScale
  let sz = footprintScale * organicScale
  if (spec.fitFootprint) {
    const rotDegNorm = hasExplicitRot ? Math.abs(Math.round(obs.rot! / 90)) % 2 === 1 : autoRotatedForSpan
    const spanAlongLocalX = rotDegNorm ? d : w
    const spanAlongLocalZ = rotDegNorm ? w : d
    sx = Math.max(0.9, spanAlongLocalX * 0.98)
    sz = Math.max(0.9, spanAlongLocalZ * 0.98)
  }
  const sy =
    obs.h && spec.baseHeight > 0
      ? Math.max(0.75, Math.min(1.65, obs.h / spec.baseHeight))
      : footprintScale * organicScale

  return {
    obs,
    cx,
    cy,
    cz,
    yaw,
    leanX,
    leanZ,
    scaleX: sx,
    scaleY: sy,
    scaleZ: sz,
    tint: computeInstanceTintColor(bp.theme, obs),
  }
}

/**
 * Synchronous procedural fallback primitives when a .glb pack has not finished streaming
 * or in headless environments without WASM/DRACO decoding.
 */
export function buildFallbackPrimitives(spec: BiomePropSpec): PrimitiveTemplate[] {
  const key = spec.nodeName
  if (key.includes('tree')) {
    const isPalm = key === 'prop_tree_palm'
    const isPine = key === 'prop_tree_pine'
    const trunkH = isPalm ? 2.65 : isPine ? 1.55 : 1.35
    const trunkGeo = new THREE.CylinderGeometry(isPalm ? 0.075 : 0.11, isPalm ? 0.145 : 0.17, trunkH, 8)
    trunkGeo.translate(0, trunkH / 2, 0)
    const trunkMat = new THREE.MeshStandardMaterial({
      color: key === 'prop_tree_dead' ? 0x524c48 : isPalm ? 0x705136 : 0x4b3626,
      roughness: 0.88,
    })

    if (key === 'prop_tree_dead') {
      return [{ geometry: trunkGeo, material: trunkMat, localMatrix: new THREE.Matrix4(), isFallback: true }]
    }
    const crownGeo = isPine
      ? new THREE.ConeGeometry(0.68, 1.85, 7)
      : isPalm
        ? new THREE.ConeGeometry(0.85, 0.48, 7)
        : new THREE.DodecahedronGeometry(0.56, 1)
    crownGeo.translate(0, isPalm ? 2.85 : isPine ? 2.15 : 1.62, 0)
    const crownMat = new THREE.MeshStandardMaterial({
      color: isPalm ? 0x448230 : isPine ? 0x204d28 : 0x2d5e24,
      roughness: 0.74,
    })
    return [
      { geometry: trunkGeo, material: trunkMat, localMatrix: new THREE.Matrix4(), isFallback: true },
      { geometry: crownGeo, material: crownMat, localMatrix: new THREE.Matrix4(), isFallback: true },
    ]
  }

  if (key.includes('pillar') || key === 'prop_obelisk' || key === 'prop_warp_core') {
    const h = spec.baseHeight || 1.9
    const colGeo = new THREE.CylinderGeometry(0.24, 0.29, h, 8)
    colGeo.translate(0, h / 2, 0)
    const isTech = key.includes('tech') || key === 'prop_warp_core'
    const colMat = new THREE.MeshStandardMaterial({
      color: isTech ? 0x3b4859 : key === 'prop_obelisk' ? 0x1c1d24 : 0x62656b,
      roughness: isTech ? 0.36 : 0.82,
      metalness: isTech ? 0.72 : 0.05,
    })
    return [{ geometry: colGeo, material: colMat, localMatrix: new THREE.Matrix4(), isFallback: true }]
  }

  if (
    key === 'prop_rock_lava' ||
    key === 'prop_rock_ice' ||
    key === 'prop_rock_crag' ||
    key === 'prop_rubble' ||
    key === 'prop_snow_boulder' ||
    key === 'prop_tide_pool_rock'
  ) {
    const rockGeo = new THREE.DodecahedronGeometry(key === 'prop_tide_pool_rock' ? 0.34 : 0.36, 0)
    rockGeo.scale(1.0, key === 'prop_tide_pool_rock' ? 0.45 : 0.85, 1.0)
    rockGeo.translate(0, key === 'prop_tide_pool_rock' ? 0.16 : 0.28, 0)
    const rockMat = new THREE.MeshStandardMaterial({
      color:
        key === 'prop_rock_ice'
          ? 0x8ad2f2
          : key === 'prop_snow_boulder'
            ? 0xaebbc9
            : key === 'prop_tide_pool_rock'
              ? 0x5c7c85
              : key === 'prop_rock_lava'
                ? 0x231d1f
                : 0x5c6066,
      roughness: key === 'prop_rock_ice' ? 0.24 : 0.84,
      emissive: key === 'prop_rock_lava' ? new THREE.Color(0xe65100) : new THREE.Color(0x000000),
      emissiveIntensity: key === 'prop_rock_lava' ? 0.65 : 0,
      flatShading: true,
    })
    return [{ geometry: rockGeo, material: rockMat, localMatrix: new THREE.Matrix4(), isFallback: true }]
  }

  if (key === 'prop_driftwood' || key === 'prop_hollow_log') {
    const logGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.86, 8)
    logGeo.rotateZ(Math.PI * 0.5)
    logGeo.translate(0, 0.18, 0)
    const logMat = new THREE.MeshStandardMaterial({
      color: key === 'prop_driftwood' ? 0x9b8c78 : 0x543e2a,
      roughness: 0.9,
      flatShading: true,
    })
    return [{ geometry: logGeo, material: logMat, localMatrix: new THREE.Matrix4(), isFallback: true }]
  }

  if (key === 'prop_coral_reef') {
    const coralGeo = new THREE.DodecahedronGeometry(0.36, 0)
    coralGeo.scale(1.05, 1.15, 0.95)
    coralGeo.translate(0, 0.36, 0)
    const coralMat = new THREE.MeshStandardMaterial({
      color: 0xd95f6e,
      roughness: 0.62,
      flatShading: true,
    })
    return [{ geometry: coralGeo, material: coralMat, localMatrix: new THREE.Matrix4(), isFallback: true }]
  }

  if (key === 'prop_bush' || key === 'prop_haystack') {
    const g = new THREE.DodecahedronGeometry(0.38, 0)
    g.scale(1.0, 0.76, 1.0)
    g.translate(0, 0.25, 0)
    const m = new THREE.MeshStandardMaterial({
      color: key === 'prop_haystack' ? 0xb5913b : 0x2a5624,
      roughness: 0.84,
      flatShading: true,
    })
    return [{ geometry: g, material: m, localMatrix: new THREE.Matrix4(), isFallback: true }]
  }

  if (key === 'prop_crystal' || key === 'prop_stalagmite' || key === 'prop_mushroom') {
    const g = new THREE.ConeGeometry(0.24, spec.baseHeight || 0.9, 6)
    g.translate(0, (spec.baseHeight || 0.9) / 2, 0)
    const isEmissive = key === 'prop_crystal' || key === 'prop_mushroom'
    const m = new THREE.MeshStandardMaterial({
      color: key === 'prop_crystal' ? 0x38bdf8 : key === 'prop_mushroom' ? 0x458be0 : 0x50545a,
      roughness: isEmissive ? 0.24 : 0.86,
      emissive: isEmissive ? new THREE.Color(0x2299dd) : new THREE.Color(0x000000),
      emissiveIntensity: isEmissive ? 0.8 : 0,
    })
    return [{ geometry: g, material: m, localMatrix: new THREE.Matrix4(), isFallback: true }]
  }

  if (key === 'prop_timber_post') {
    const h = spec.baseHeight || 1.55
    const postGeo = new THREE.BoxGeometry(0.24, h, 0.24)
    postGeo.translate(0, h / 2, 0)
    const padGeo = new THREE.BoxGeometry(0.44, 0.18, 0.44)
    padGeo.translate(0, 0.09, 0)
    return [
      { geometry: postGeo, material: new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.78 }), localMatrix: new THREE.Matrix4(), isFallback: true },
      { geometry: padGeo, material: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 }), localMatrix: new THREE.Matrix4(), isFallback: true },
    ]
  }

  const isWoodFurniture =
    key === 'prop_crate' ||
    key === 'prop_barrel' ||
    key === 'prop_table' ||
    key === 'prop_bookshelf' ||
    key === 'prop_shipwreck' ||
    key === 'prop_bar_counter' ||
    key === 'prop_bed' ||
    key === 'prop_wardrobe' ||
    key === 'prop_study_desk' ||
    key === 'prop_potion_rack' ||
    key === 'prop_wine_rack' ||
    key === 'prop_pew_bench' ||
    key === 'prop_planning_map_table' ||
    key === 'prop_altar_lectern' ||
    key === 'prop_training_dummy' ||
    key === 'prop_weapon_rack'

  const h = Math.min(1.55, spec.baseHeight || 0.7)
  const wBox = key === 'prop_bed' || key === 'prop_bar_counter' || key === 'prop_planning_map_table' || key === 'prop_pew_bench' ? 0.86 : 0.66
  const dBox = key === 'prop_wardrobe' || key === 'prop_bookshelf' || key === 'prop_potion_rack' || key === 'prop_wine_rack' || key === 'prop_prison_bars' ? 0.38 : 0.64
  const boxGeo = new THREE.BoxGeometry(wBox, h, dBox)
  boxGeo.translate(0, h / 2, 0)
  const boxMat = new THREE.MeshStandardMaterial({
    color: isWoodFurniture
      ? 0x6b4728
      : key === 'prop_royal_throne'
        ? 0xb45309
        : key === 'prop_suit_of_armor' || key === 'prop_blacksmith_anvil' || key === 'prop_prison_bars'
          ? 0x475569
          : 0x565b63,
    roughness: key === 'prop_suit_of_armor' || key === 'prop_blacksmith_anvil' ? 0.42 : 0.74,
    metalness: key === 'prop_suit_of_armor' || key === 'prop_blacksmith_anvil' ? 0.7 : 0.08,
  })
  return [{ geometry: boxGeo, material: boxMat, localMatrix: new THREE.Matrix4(), isFallback: true }]
}

/**
 * Extract all sub-mesh primitives belonging to `nodeName` inside a loaded GLTF scene,
 * capturing relative matrices and cloning materials so wind shaders/HDR boosts do not mutate cached packs.
 */
function extractPrimitivesFromGlb(root: THREE.Object3D, nodeName: string): PrimitiveTemplate[] | null {
  const target = root.getObjectByName(nodeName)
  if (!target) return null
  target.updateWorldMatrix(true, true)
  const invTargetWorld = new THREE.Matrix4().copy(target.matrixWorld).invert()
  const templates: PrimitiveTemplate[] = []

  target.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const relMatrix = new THREE.Matrix4().multiplyMatrices(invTargetWorld, mesh.matrixWorld)
    const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    const clonedMat = rawMat ? rawMat.clone() : new THREE.MeshStandardMaterial({ color: 0x666666, roughness: 0.75 })
    templates.push({
      geometry: mesh.geometry,
      material: clonedMat,
      localMatrix: relMatrix,
      isFallback: false,
    })
  })

  return templates.length > 0 ? templates : null
}

/**
 * Manages batched GPU `THREE.InstancedMesh` props sourced from offline sculpted `.glb` biome kits,
 * with synchronous zero-pop fallbacks, deterministic per-instance transforms/tints, and GLSL wind sway.
 */
export class PropInstancer {
  private windUniforms = new Set<{ uWindTime: { value: number } }>()
  private gltfCache = new Map<string, THREE.Object3D>()
  private pendingPacks = new Map<string, Promise<THREE.Object3D | null>>()
  private activeGeneration = 0
  private activeMeshes: THREE.InstancedMesh[] = []

  /**
   * Populate `targetGroup` with `THREE.InstancedMesh` batches for all mappable obstacles in `bp`,
   * and return the set of obstacles handled so `WorldRenderer` skips per-mesh legacy builders for them.
   */
  public buildProps(
    bp: SceneBlueprint,
    targetGroup: THREE.Group,
    assetLoader?: AssetLoader | null,
    onAsyncUpgrade?: (group: THREE.Group) => void
  ): { handledObstacles: Set<Obstacle>; summaries: InstancedBatchSummary[] } {
    this.clearCurrentMeshes(targetGroup, assetLoader?.getProtectedResources())
    const generation = ++this.activeGeneration
    const handledObstacles = new Set<Obstacle>()
    const summaries: InstancedBatchSummary[] = []

    const batches = new Map<string, { spec: BiomePropSpec; placements: PropPlacement[] }>()
    for (const obs of bp.obstacles || []) {
      const spec = resolveBiomePropSpec(obs, bp.theme)
      if (!spec) continue
      handledObstacles.add(obs)
      const key = `${spec.packKey}:${spec.nodeName}`
      let bucket = batches.get(key)
      if (!bucket) {
        bucket = { spec, placements: [] }
        batches.set(key, bucket)
      }
      bucket.placements.push(computePropPlacement(obs, bp, spec))
    }

    const packsToFetch = new Set<string>()
    for (const [specKey, bucket] of batches.entries()) {
      const cachedScene = this.gltfCache.get(bucket.spec.packKey)
      const glbTemplates = cachedScene ? extractPrimitivesFromGlb(cachedScene, bucket.spec.nodeName) : null
      const templates = glbTemplates ?? buildFallbackPrimitives(bucket.spec)
      if (!glbTemplates) {
        packsToFetch.add(bucket.spec.packKey)
      }
      this.emitInstancedMeshes(specKey, bucket.spec, bucket.placements, templates, targetGroup)
      summaries.push({
        specKey,
        packKey: bucket.spec.packKey,
        nodeName: bucket.spec.nodeName,
        count: bucket.placements.length,
        windAmp: bucket.spec.windAmp,
      })
    }

    if (packsToFetch.size > 0 && assetLoader && typeof document !== 'undefined') {
      void this.streamAndUpgradePacks(
        Array.from(packsToFetch),
        generation,
        batches,
        targetGroup,
        assetLoader,
        onAsyncUpgrade
      )
    }

    return { handledObstacles, summaries }
  }

  private emitInstancedMeshes(
    specKey: string,
    spec: BiomePropSpec,
    placements: PropPlacement[],
    templates: PrimitiveTemplate[],
    targetGroup: THREE.Group
  ): void {
    const dummyObj = new THREE.Object3D()
    const instanceMatrix = new THREE.Matrix4()

    for (let tIdx = 0; tIdx < templates.length; tIdx++) {
      const tpl = templates[tIdx]
      const mat = this.prepareMaterial(tpl.material, spec.windAmp, tpl.isFallback)
      const inst = new THREE.InstancedMesh(tpl.geometry, mat, placements.length)
      inst.castShadow = true
      inst.receiveShadow = true
      inst.name = `inst_${spec.nodeName}_${tIdx}`
      inst.userData.isInstancedProp = true
      inst.userData.specKey = specKey
      inst.userData.isFallback = tpl.isFallback

      for (let i = 0; i < placements.length; i++) {
        const p = placements[i]
        dummyObj.position.set(p.cx, p.cy, p.cz)
        dummyObj.rotation.set(p.leanX, p.yaw, p.leanZ, 'YXZ')
        dummyObj.scale.set(p.scaleX, p.scaleY, p.scaleZ)
        dummyObj.updateMatrix()
        instanceMatrix.multiplyMatrices(dummyObj.matrix, tpl.localMatrix)
        inst.setMatrixAt(i, instanceMatrix)
        inst.setColorAt(i, p.tint)
      }
      inst.instanceMatrix.needsUpdate = true
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true
      inst.computeBoundingSphere()

      targetGroup.add(inst)
      this.activeMeshes.push(inst)
    }
  }

  private prepareMaterial(baseMat: THREE.Material, windAmp: number, disposeSourceOnClone: boolean): THREE.Material {
    if (windAmp <= 0) return baseMat
    const mat = baseMat.clone()
    if (disposeSourceOnClone) baseMat.dispose()
    const uniformRef = { uWindTime: { value: 0 }, uWindAmp: { value: windAmp } }
    this.windUniforms.add(uniformRef)
    mat.customProgramCacheKey = () => `prop-wind-${windAmp.toFixed(3)}`
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = uniformRef.uWindTime
      shader.uniforms.uWindAmp = uniformRef.uWindAmp
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uWindTime;
uniform float uWindAmp;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
float windMask = smoothstep(0.35, 2.35, position.y);
vec3 instOrigin = vec3(0.0);
#ifdef USE_INSTANCING
  instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#endif
float windPhase = uWindTime * 1.9 + instOrigin.x * 1.25 + instOrigin.z * 0.95 + position.y * 1.1;
transformed.x += sin(windPhase) * uWindAmp * windMask;
transformed.z += cos(windPhase * 0.85 + 0.7) * uWindAmp * 0.75 * windMask;`
        )
    }
    return mat
  }

  private async streamAndUpgradePacks(
    packKeys: string[],
    generation: number,
    batches: Map<string, { spec: BiomePropSpec; placements: PropPlacement[] }>,
    targetGroup: THREE.Group,
    assetLoader: AssetLoader,
    onAsyncUpgrade?: (group: THREE.Group) => void
  ): Promise<void> {
    await Promise.all(
      packKeys.map(async (packKey) => {
        if (this.gltfCache.has(packKey)) return
        let inflight = this.pendingPacks.get(packKey)
        if (!inflight) {
          inflight = (async () => {
            const url = await assetLoader.resolveAssetUrl('props', packKey)
            if (!url) return null
            const gltf = await assetLoader.loadGLB(url)
            this.gltfCache.set(packKey, gltf.scene)
            return gltf.scene
          })().catch(() => null)
          this.pendingPacks.set(packKey, inflight)
        }
        await inflight
      })
    )

    if (generation !== this.activeGeneration) return
    const protectedSet = assetLoader.getProtectedResources()

    let upgradedAny = false
    for (const [specKey, bucket] of batches.entries()) {
      const packScene = this.gltfCache.get(bucket.spec.packKey)
      if (!packScene) continue
      const glbTemplates = extractPrimitivesFromGlb(packScene, bucket.spec.nodeName)
      if (!glbTemplates) continue

      const stale = this.activeMeshes.filter((m) => m.userData.specKey === specKey && m.userData.isFallback)
      if (stale.length === 0) continue

      for (const oldMesh of stale) {
        targetGroup.remove(oldMesh)
        disposeObject3D(oldMesh, protectedSet)
        const idx = this.activeMeshes.indexOf(oldMesh)
        if (idx >= 0) this.activeMeshes.splice(idx, 1)
      }
      this.emitInstancedMeshes(specKey, bucket.spec, bucket.placements, glbTemplates, targetGroup)
      upgradedAny = true
    }

    if (upgradedAny && onAsyncUpgrade) {
      onAsyncUpgrade(targetGroup)
    }
  }

  public update(elapsedSec: number): void {
    for (const u of this.windUniforms) {
      u.uWindTime.value = elapsedSec
    }
  }

  public clearCurrentMeshes(targetGroup: THREE.Group, protectedSet?: ReadonlySet<unknown>): void {
    for (const m of this.activeMeshes) {
      targetGroup.remove(m)
      disposeObject3D(m, protectedSet)
    }
    this.activeMeshes = []
    this.windUniforms.clear()
  }

  public dispose(): void {
    this.activeGeneration++
    this.activeMeshes = []
    this.windUniforms.clear()
    this.gltfCache.clear()
    this.pendingPacks.clear()
  }
}
