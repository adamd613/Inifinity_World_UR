import * as THREE from 'three'
import type {
  Appearance,
  ArmorTheme,
  BackStyle,
  BodyFrame,
  BodyType,
  EnemyTemplateId,
  Entity,
  FacialHairStyle,
  HairStyle,
  HeadgearType,
  Theme,
  WeaponStyle,
} from '../../shared/types'
import { ENEMY_TEMPLATES, getRacePhysicalProfile, inferGenderPresentation, resolveArmorThemeForScene } from '../../shared/rules'
import { AssetLoader } from './AssetLoader'
import { disposeObject3D } from './disposeUtils'
import { getUnitDetailMaps } from './MaterialLibrary'
import { resolveSocketNode, UnitAnimator } from './UnitAnimator'

export type CreatureFamily =
  | 'dragon'
  | 'undead_skeleton'
  | 'quadruped_beast'
  | 'fiend_demon'
  | 'mind_flayer'
  | 'beholder'
  | 'arachnid'
  | 'construct_golem'
  | 'winged_harpy'
  | 'aquatic_leviathan'
  | 'brute_troll'
  | 'mimic_ooze'
  | 'owlbear'
  | 'displacer_beast'
  | 'gelatinous_cube'
  | 'ancient_treant'
  | 'hydra_serpent'
  | 'dire_wolf'
  | 'basilisk_lizard'
  | 'lich_wraith'
  | 'intellect_devourer'
  | 'gnoll_warrior'
  | 'gryphon'
  | 'dread_bear'
  | 'kraken_horror'
  | 'hag_crone'

export type HumanoidVariant =
  | 'humanoid_average'
  | 'humanoid_bulky'
  | 'humanoid_slender'
  | 'humanoid_robed'
  | 'humanoid_fem_average'
  | 'humanoid_fem_bulky'
  | 'humanoid_fem_slender'
  | 'humanoid_fem_robed'
  | 'humanoid_androgynous_average'
  | 'humanoid_androgynous_robed'

export interface UnitVisualSpec {
  kind: 'humanoid' | 'creature'
  packCategory: 'characters' | 'creatures'
  packKey: HumanoidVariant | CreatureFamily
  armorTheme: ArmorTheme
  bodyType: BodyType
  bodyFrame: BodyFrame
  weaponStyle: WeaponStyle | 'none'
  headgear: HeadgearType
  hairStyle: HairStyle
  facialHair: FacialHairStyle
  backStyle: Exclude<BackStyle, 'auto'>
  palette: {
    skin: string
    cloth: string
    accent: string
    hair: string
    glow?: string
    eyeColor?: string
  }
  race?: string
  scaleMultiplier: number
  floatHeight?: number
}

const DEFAULT_THEME_GLOW: Record<ArmorTheme, string> = {
  medieval: '#f59e0b',
  wilderness: '#4ade80',
  celestial: '#fde047',
  steampunk: '#fb923c',
  scifi: '#38bdf8',
}

interface CreatureTemplateDef {
  kind: 'creature' | 'humanoid'
  packKey: CreatureFamily | HumanoidVariant
  accent: string
  glow: string
  cloth?: string
  weaponStyle?: WeaponStyle | 'none'
  headgear?: HeadgearType
  backStyle?: Exclude<BackStyle, 'auto'>
  floatHeight?: number
}

/**
 * Exhaustive visual rig & palette mapping covering ALL 64 canonical `EnemyTemplateId`s.
 */
export const CREATURE_TEMPLATE_MAP: Record<EnemyTemplateId, CreatureTemplateDef> = {
  // Tier 1
  gnarlkin_raider: { kind: 'humanoid', packKey: 'humanoid_slender', cloth: '#365314', accent: '#a16207', glow: '#84cc16', weaponStyle: 'sword_shield', headgear: 'horns' },
  gnarlkin_archer: { kind: 'humanoid', packKey: 'humanoid_slender', cloth: '#14532d', accent: '#78350f', glow: '#84cc16', weaponStyle: 'bow', headgear: 'hood' },
  ash_ghoul: { kind: 'creature', packKey: 'undead_skeleton', cloth: '#374151', accent: '#9ca3af', glow: '#f97316' },
  hollow_cultist: { kind: 'humanoid', packKey: 'humanoid_robed', cloth: '#4c1d95', accent: '#c084fc', glow: '#d946ef', weaponStyle: 'staff', headgear: 'hood' },
  rune_knight: { kind: 'humanoid', packKey: 'humanoid_bulky', cloth: '#1e293b', accent: '#38bdf8', glow: '#0ea5e9', weaponStyle: 'greatsword', headgear: 'helm' },
  void_stalker: { kind: 'creature', packKey: 'fiend_demon', cloth: '#1e1b4b', accent: '#7e22ce', glow: '#c084fc' },
  bog_wretch: { kind: 'creature', packKey: 'brute_troll', cloth: '#365314', accent: '#84cc16', glow: '#a3e635' },
  chrono_golem: { kind: 'creature', packKey: 'construct_golem', accent: '#f59e0b', glow: '#fbbf24' },
  skeleton_warrior: { kind: 'creature', packKey: 'undead_skeleton', cloth: '#475569', accent: '#94a3b8', glow: '#38bdf8' },
  skeleton_archer: { kind: 'creature', packKey: 'undead_skeleton', cloth: '#334155', accent: '#cbd5e1', glow: '#34d399' },
  intellect_devourer: { kind: 'creature', packKey: 'intellect_devourer', cloth: '#831843', accent: '#f472b6', glow: '#e879f9' },
  gnoll_hunter: { kind: 'creature', packKey: 'gnoll_warrior', cloth: '#451a03', accent: '#d97706', glow: '#f59e0b' },
  mimic: { kind: 'creature', packKey: 'mimic_ooze', accent: '#d97706', glow: '#ef4444' },
  gelatinous_cube: { kind: 'creature', packKey: 'gelatinous_cube', cloth: '#10b981', accent: '#34d399', glow: '#6ee7b7' },
  harpy: { kind: 'creature', packKey: 'winged_harpy', cloth: '#57534e', accent: '#d6d3d1', glow: '#f43f5e', floatHeight: 0.14 },

  // Tier 2
  crypt_wight: { kind: 'creature', packKey: 'lich_wraith', cloth: '#1e293b', accent: '#64748b', glow: '#22d3ee', floatHeight: 0.08 },
  fire_drake: { kind: 'creature', packKey: 'dragon', cloth: '#7c2d12', accent: '#f97316', glow: '#ff4500' },
  frost_wight: { kind: 'creature', packKey: 'lich_wraith', cloth: '#0c4a6e', accent: '#bae6fd', glow: '#38bdf8', floatHeight: 0.08 },
  cavern_troll: { kind: 'creature', packKey: 'brute_troll', cloth: '#334155', accent: '#94a3b8', glow: '#84cc16' },
  mire_hag: { kind: 'creature', packKey: 'hag_crone', cloth: '#14532d', accent: '#4ade80', glow: '#a3e635' },
  shadow_direwolf: { kind: 'creature', packKey: 'dire_wolf', cloth: '#18181b', accent: '#475569', glow: '#ef4444' },
  owlbear: { kind: 'creature', packKey: 'owlbear', cloth: '#78350f', accent: '#e7e5e4', glow: '#f59e0b' },
  displacer_beast: { kind: 'creature', packKey: 'displacer_beast', cloth: '#312e81', accent: '#818cf8', glow: '#e879f9' },
  basilisk: { kind: 'creature', packKey: 'basilisk_lizard', cloth: '#3f6212', accent: '#a3e635', glow: '#facc15' },
  hobgoblin_warlord: { kind: 'humanoid', packKey: 'humanoid_bulky', cloth: '#7f1d1d', accent: '#f59e0b', glow: '#f97316', weaponStyle: 'hammer_tongs', headgear: 'horned_helm' },

  // Tier 3
  githyanki_warrior: { kind: 'humanoid', packKey: 'humanoid_slender', cloth: '#581c87', accent: '#eab308', glow: '#c084fc', weaponStyle: 'greatsword', headgear: 'circlet' },
  vampire_spawn: { kind: 'humanoid', packKey: 'humanoid_slender', cloth: '#7f1d1d', accent: '#cbd5e1', glow: '#f43f5e', weaponStyle: 'sword_shield', headgear: 'none', backStyle: 'cape' },
  astral_reaver: { kind: 'humanoid', packKey: 'humanoid_slender', cloth: '#312e81', accent: '#a78bfa', glow: '#38bdf8', weaponStyle: 'greatsword', headgear: 'scifi_visor' },
  sunstone_sentinel: { kind: 'creature', packKey: 'construct_golem', accent: '#fbbf24', glow: '#fde047' },
  ancient_treant: { kind: 'creature', packKey: 'ancient_treant', cloth: '#14532d', accent: '#65a30d', glow: '#f59e0b' },
  volcanic_behemoth: { kind: 'creature', packKey: 'construct_golem', accent: '#ea580c', glow: '#f97316' },
  rime_drake: { kind: 'creature', packKey: 'dragon', cloth: '#0c4a6e', accent: '#e0f2fe', glow: '#38bdf8' },
  dread_bear: { kind: 'creature', packKey: 'dread_bear', cloth: '#27131a', accent: '#991b1b', glow: '#ef4444' },
  phase_spider: { kind: 'creature', packKey: 'arachnid', accent: '#38bdf8', glow: '#67e8f9' },
  sky_gryphon: { kind: 'creature', packKey: 'gryphon', cloth: '#f59e0b', accent: '#fef3c7', glow: '#fbbf24', floatHeight: 0.16 },
  void_star_spawn: { kind: 'creature', packKey: 'mind_flayer', cloth: '#1e1b4b', accent: '#818cf8', glow: '#d946ef', floatHeight: 0.12 },
  spectator: { kind: 'creature', packKey: 'beholder', accent: '#a78bfa', glow: '#f59e0b', floatHeight: 0.42 },
  mind_flayer: { kind: 'creature', packKey: 'mind_flayer', cloth: '#3b0764', accent: '#d8b4fe', glow: '#f472b6' },
  cloud_dragon: { kind: 'creature', packKey: 'dragon', cloth: '#1d4ed8', accent: '#fde047', glow: '#60a5fa' },
  abyssal_demon: { kind: 'creature', packKey: 'fiend_demon', cloth: '#450a0a', accent: '#dc2626', glow: '#f97316' },
  abyssal_imp: { kind: 'creature', packKey: 'fiend_demon', cloth: '#7f1d1d', accent: '#fb923c', glow: '#fde047', floatHeight: 0.16 },

  // Aquatic & Coastal
  sahuagin_raider: { kind: 'creature', packKey: 'aquatic_leviathan', accent: '#2dd4bf', glow: '#5eead4' },
  merfolk_skirmisher: { kind: 'humanoid', packKey: 'humanoid_slender', cloth: '#0f766e', accent: '#67e8f9', glow: '#22d3ee', weaponStyle: 'staff', headgear: 'circlet' },
  sea_hag: { kind: 'creature', packKey: 'hag_crone', cloth: '#134e4a', accent: '#5eead4', glow: '#2dd4bf' },
  siren_songstress: { kind: 'creature', packKey: 'winged_harpy', cloth: '#0891b2', accent: '#cffafe', glow: '#67e8f9', floatHeight: 0.12 },
  tide_elemental: { kind: 'creature', packKey: 'aquatic_leviathan', accent: '#38bdf8', glow: '#bae6fd' },

  // Tier 4 Bosses
  sepulcher_lich: { kind: 'creature', packKey: 'lich_wraith', cloth: '#3b0764', accent: '#22d3ee', glow: '#34d399', floatHeight: 0.12 },
  infernal_pyrolord: { kind: 'creature', packKey: 'fiend_demon', cloth: '#431407', accent: '#f97316', glow: '#fb923c' },
  rime_colossus: { kind: 'creature', packKey: 'construct_golem', accent: '#7dd3fc', glow: '#38bdf8' },
  void_archon: { kind: 'creature', packKey: 'lich_wraith', cloth: '#0f0728', accent: '#c084fc', glow: '#e879f9', floatHeight: 0.18 },
  crystal_gargant: { kind: 'creature', packKey: 'construct_golem', accent: '#c084fc', glow: '#f472b6' },
  high_inquisitor: { kind: 'humanoid', packKey: 'humanoid_bulky', cloth: '#7f1d1d', accent: '#f59e0b', glow: '#fbbf24', weaponStyle: 'greatsword', headgear: 'winged_helm', backStyle: 'cape' },
  swamp_hydra: { kind: 'creature', packKey: 'hydra_serpent', cloth: '#14532d', accent: '#84cc16', glow: '#bef264' },
  fey_shadow_lord: { kind: 'humanoid', packKey: 'humanoid_slender', cloth: '#1e1b4b', accent: '#94a3b8', glow: '#818cf8', weaponStyle: 'greatsword', headgear: 'antler_crown', backStyle: 'cape' },
  ancient_dragon: { kind: 'creature', packKey: 'dragon', cloth: '#7f1d1d', accent: '#f59e0b', glow: '#ff4500' },
  beholder: { kind: 'creature', packKey: 'beholder', accent: '#a855f7', glow: '#facc15', floatHeight: 0.45 },
  ulitharid: { kind: 'creature', packKey: 'mind_flayer', cloth: '#3b0764', accent: '#f59e0b', glow: '#e879f9' },
  storm_sovereign: { kind: 'creature', packKey: 'dragon', cloth: '#1e3a8a', accent: '#38bdf8', glow: '#7dd3fc' },
  abyssal_dragon: { kind: 'creature', packKey: 'dragon', cloth: '#18181b', accent: '#ef4444', glow: '#f97316' },
  pit_lord: { kind: 'creature', packKey: 'fiend_demon', cloth: '#450a0a', accent: '#f59e0b', glow: '#f97316' },
  astral_dread_leviathan: { kind: 'creature', packKey: 'kraken_horror', accent: '#a855f7', glow: '#67e8f9', floatHeight: 0.12 },
  solar_seraph: { kind: 'humanoid', packKey: 'humanoid_bulky', cloth: '#f59e0b', accent: '#fef08a', glow: '#fde047', weaponStyle: 'greatsword', headgear: 'halo', backStyle: 'wings', floatHeight: 0.14 },
  deep_sea_kraken: { kind: 'creature', packKey: 'kraken_horror', accent: '#2dd4bf', glow: '#5eead4' },
  leviathan_sea_dragon: { kind: 'creature', packKey: 'aquatic_leviathan', accent: '#38bdf8', glow: '#7dd3fc' },
}

export function normalizeHeadgearType(raw: number | HeadgearType | undefined, armorTheme: ArmorTheme): HeadgearType {
  let hg: HeadgearType = 'none'
  if (typeof raw === 'number') {
    if (raw === 1) hg = 'hood'
    else if (raw === 2) hg = 'helm'
    else if (raw === 3) hg = 'wizard_hat'
    else if (raw === 4) hg = 'antler_crown'
    else if (raw === 5) hg = 'horns'
  } else if (typeof raw === 'string') {
    hg = raw
  }
  if (hg === 'helm' && armorTheme === 'scifi') return 'scifi_visor'
  return hg
}

export function resolveBodyFrame(entity: Partial<Entity>): BodyFrame {
  if (entity.appearance?.bodyFrame) return entity.appearance.bodyFrame
  return inferGenderPresentation(`${entity.name || ''} ${entity.role || ''} ${entity.description || ''}`, entity.pronouns).bodyFrame
}

function bodyTypeToRigVariant(bodyType: BodyType, bodyFrame: BodyFrame = 'masculine'): HumanoidVariant {
  if (bodyFrame === 'feminine') {
    if (bodyType === 'bulky' || bodyType === 'muscular') return 'humanoid_fem_bulky'
    if (bodyType === 'slender') return 'humanoid_fem_slender'
    if (bodyType === 'robed') return 'humanoid_fem_robed'
    return 'humanoid_fem_average'
  }
  if (bodyFrame === 'androgynous') {
    return bodyType === 'robed' ? 'humanoid_androgynous_robed' : 'humanoid_androgynous_average'
  }
  if (bodyType === 'bulky' || bodyType === 'muscular') return 'humanoid_bulky'
  if (bodyType === 'slender') return 'humanoid_slender'
  if (bodyType === 'robed') return 'humanoid_robed'
  return 'humanoid_average'
}

/**
 * Pure, framework-agnostic resolver converting any `Entity` (player, companion, NPC, or enemy template)
 * into a deterministic GLB pack + attachment + PBR palette spec.
 */
export function resolveUnitVisualSpec(entity: Partial<Entity>, sceneTheme?: Theme): UnitVisualSpec {
  const safeName = (entity.name || '').toLowerCase()
  const isNpc = Boolean(entity.isNpc || entity.faction === 'npc')
  const isParty = entity.faction === 'party'
  const app: Partial<Appearance> = entity.appearance || {}
  const armorTheme: ArmorTheme = app.armorTheme || resolveArmorThemeForScene(sceneTheme)

  // Enemy template branch
  if (entity.faction === 'enemy' && !isNpc) {
    const templateKey: EnemyTemplateId =
      entity.template && entity.template in CREATURE_TEMPLATE_MAP
        ? entity.template
        : 'gnarlkin_raider'
    const tmpl = ENEMY_TEMPLATES[templateKey]
    const mapped = CREATURE_TEMPLATE_MAP[templateKey]
    const baseColor = entity.color || tmpl?.color || '#6b8e23'
    const templateScale = tmpl?.scale ?? (entity.isBoss ? 1.45 : 1.0)

    if (mapped.kind === 'creature') {
      return {
        kind: 'creature',
        packCategory: 'creatures',
        packKey: mapped.packKey,
        armorTheme,
        bodyType: 'average',
        bodyFrame: 'masculine',
        weaponStyle: 'none',
        headgear: 'none',
        hairStyle: 'bald',
        facialHair: 'none',
        backStyle: 'none',
        palette: {
          skin: baseColor,
          cloth: mapped.cloth || baseColor,
          accent: mapped.accent,
          hair: mapped.accent,
          glow: mapped.glow,
        },
        scaleMultiplier: templateScale,
        floatHeight: mapped.floatHeight,
      }
    }

    const bodyType: BodyType =
      mapped.packKey === 'humanoid_bulky'
        ? 'bulky'
        : mapped.packKey === 'humanoid_slender'
          ? 'slender'
          : mapped.packKey === 'humanoid_robed'
            ? 'robed'
            : 'average'
    return {
      kind: 'humanoid',
      packCategory: 'characters',
      packKey: mapped.packKey as HumanoidVariant,
      armorTheme,
      bodyType,
      bodyFrame: 'masculine',
      weaponStyle: mapped.weaponStyle ?? 'sword_shield',
      headgear: mapped.headgear ?? 'none',
      hairStyle: 'short',
      facialHair: 'none',
      backStyle: mapped.backStyle ?? 'none',
      palette: {
        skin: baseColor,
        cloth: mapped.cloth || baseColor,
        accent: mapped.accent,
        hair: '#1f2937',
        glow: mapped.glow,
      },
      scaleMultiplier: templateScale,
      floatHeight: mapped.floatHeight,
    }
  }

  // Player / Companion / NPC Humanoid branch
  const roleStr = `${entity.role || ''} ${safeName} ${entity.description || ''}`.toLowerCase()
  const isNpcMerchant = isNpc && /merchant|trader|appraiser|peddler|shopkeeper|caravan/.test(roleStr)
  const isNpcSmith = isNpc && /smith|forge|armorer|ironmonger/.test(roleStr)
  const isNpcPriest = isNpc && /priest|cleric|healer|seer|vigil|acolyte|abbot/.test(roleStr)
  const isNpcMage = isNpc && /archivist|scholar|mage|wizard|arcane|observer|stargazer|chronicler|librarian/.test(roleStr)
  const isNpcBard = isNpc && /minstrel|bard|balladeer|skald|troubadour|poet/.test(roleStr)
  const isNpcRanger = isNpc && /ranger|scout|tracker|hunter|hermit|warden|delver/.test(roleStr)
  const isNpcKnight = isNpc && /captain|guard|watch|knight|sentinel|soldier|veteran|commander|mercenary|enforcer|raider|brawler|warrior|marauder|gladiator|brute|champion/.test(roleStr)
  const isNpcSailor = isNpc && /sailor|pirate|mariner|navigator|corsair|dockmaster/.test(roleStr)
  const isNpcDruid = isNpc && /witch|druid|shaman|herbalist/.test(roleStr)
  const isNpcRogue = isNpc && /assassin|rogue|thief|cutthroat|bandit|brigand|outlaw|smuggler|thug|syndicate|spy|stalker/.test(roleStr)
  const isNpcCultist = isNpc && /cultist|warlock|necromancer|sorcerer|occultist/.test(roleStr)

  let bodyType: BodyType = app.bodyType ?? 'average'
  if (!app.bodyType) {
    if (isNpcSmith || isNpcKnight || entity.archetype === 'vanguard') bodyType = 'bulky'
    else if (isNpcPriest || isNpcMage || isNpcDruid || isNpcCultist || entity.archetype === 'arcanist' || entity.archetype === 'warlock') bodyType = 'robed'
    else if (isNpcBard || isNpcRanger || isNpcRogue || entity.archetype === 'shadowblade' || entity.archetype === 'monk' || entity.archetype === 'bard' || entity.archetype === 'ranger') bodyType = 'slender'
    else bodyType = 'average'
  }

  const equippedMainStyle = entity.equipment?.mainHand?.weaponStyle
  let weaponStyle: WeaponStyle | 'none' = equippedMainStyle || app.weaponStyle || 'sword_shield'
  if (!equippedMainStyle && !app.weaponStyle) {
    if (isNpc) {
      if (isNpcMerchant) weaponStyle = 'scales_ledger'
      else if (isNpcSmith) weaponStyle = 'hammer_tongs'
      else if (isNpcPriest) weaponStyle = 'chalice_staff'
      else if (isNpcMage) weaponStyle = 'grimoire_wand'
      else if (isNpcCultist) weaponStyle = 'staff'
      else if (isNpcBard) weaponStyle = 'lute'
      else if (isNpcRanger) weaponStyle = 'bow'
      else if (isNpcRogue) weaponStyle = 'dual_daggers'
      else if (isNpcKnight || safeName.includes('guard')) weaponStyle = 'sword_shield'
      else if (isNpcSailor) weaponStyle = 'spyglass_cutlass'
      else if (isNpcDruid) weaponStyle = 'staff'
      else if (entity.disposition === 'hostile' || entity.faction === 'enemy') weaponStyle = 'sword_shield'
      else weaponStyle = 'none'
    } else if (entity.archetype === 'vanguard') weaponStyle = 'sword_shield'
    else if (entity.archetype === 'arcanist' || entity.archetype === 'warlock') weaponStyle = 'staff'
    else if (entity.archetype === 'shadowblade') weaponStyle = 'dual_daggers'
    else if (entity.archetype === 'warden' || entity.archetype === 'ranger') weaponStyle = 'bow'
    else if (entity.archetype === 'bard') weaponStyle = 'lute'
    else if (entity.archetype === 'monk') weaponStyle = 'unarmed'
    else weaponStyle = 'sword_shield'
  }

  let headgear: HeadgearType = normalizeHeadgearType(app.headgear, armorTheme)
  const equippedHead = entity.equipment?.head?.headgearType
  if (equippedHead) {
    headgear = normalizeHeadgearType(equippedHead, armorTheme)
  } else if (app.headgear === undefined || app.headgear === 0) {
    if (isNpc) {
      if (isNpcMerchant || isNpcBard) headgear = 'feather_beret'
      else if (isNpcSailor) headgear = 'tricorn'
      else if (isNpcPriest) headgear = 'halo'
      else if (isNpcMage) headgear = armorTheme === 'steampunk' ? 'brass_goggles' : 'wizard_hat'
      else if (isNpcRanger || isNpcRogue || isNpcCultist || safeName.includes('ranger')) headgear = 'hood'
      else if (isNpcKnight || safeName.includes('guard')) headgear = armorTheme === 'scifi' ? 'scifi_visor' : 'helm'
      else if (isNpcDruid) headgear = 'antler_crown'
      else headgear = 'none'
    } else if (entity.archetype === 'vanguard') {
      headgear = armorTheme === 'scifi' ? 'scifi_visor' : armorTheme === 'celestial' ? 'winged_helm' : armorTheme === 'wilderness' ? 'horned_helm' : 'helm'
    } else if (entity.archetype === 'arcanist') {
      headgear = armorTheme === 'steampunk' ? 'brass_goggles' : armorTheme === 'celestial' ? 'circlet' : 'wizard_hat'
    } else if (entity.archetype === 'warlock') {
      headgear = armorTheme === 'steampunk' ? 'brass_goggles' : 'horns'
    } else if (entity.archetype === 'shadowblade' || entity.archetype === 'ranger') {
      headgear = armorTheme === 'scifi' ? 'scifi_visor' : armorTheme === 'steampunk' ? 'brass_goggles' : 'hood'
    } else if (entity.archetype === 'warden') {
      headgear = 'antler_crown'
    } else if (entity.archetype === 'bard') {
      headgear = 'feather_beret'
    }
  }

  let resolvedBack: Exclude<BackStyle, 'auto'> = 'none'
  if (app.backStyle && app.backStyle !== 'auto') {
    resolvedBack = app.backStyle
  } else {
    if (armorTheme === 'scifi') resolvedBack = 'thruster'
    else if (armorTheme === 'celestial') resolvedBack = 'wings'
    else if (armorTheme === 'wilderness' || isNpcRanger || isNpcMerchant) resolvedBack = 'backpack'
    else if (isParty || isNpcKnight || entity.isBoss) resolvedBack = 'cape'
  }

  let initialCloth = isParty ? '#2e86de' : isNpc ? entity.color || '#d4a373' : '#c0392b'
  if (isNpc && safeName.includes('barkeep')) initialCloth = '#78350f'
  if (isNpc && safeName.includes('ranger')) initialCloth = '#1e3a1e'
  if (isNpc && safeName.includes('merchant')) initialCloth = '#0284c7'

  const bodyFrame = resolveBodyFrame(entity)
  const resolvedFacialHair: FacialHairStyle =
    app.facialHair ?? (entity.race === 'dwarf' && bodyFrame === 'masculine' ? 'full_beard' : 'none')
  const defaultHairForFrame: HairStyle =
    bodyFrame === 'feminine' ? 'wavy' : bodyFrame === 'androgynous' ? 'swept' : 'short'

  return {
    kind: 'humanoid',
    packCategory: 'characters',
    packKey: bodyTypeToRigVariant(bodyType, bodyFrame),
    armorTheme,
    bodyType,
    bodyFrame,
    weaponStyle,
    headgear,
    hairStyle: app.hairStyle ?? defaultHairForFrame,
    facialHair: resolvedFacialHair,
    backStyle: resolvedBack,
    palette: {
      skin: app.skin || '#f5d7b5',
      cloth: app.cloth || initialCloth,
      accent: app.accent || '#d4af37',
      hair: app.hair || '#2c3e50',
      glow: DEFAULT_THEME_GLOW[armorTheme],
      eyeColor: app.eyeColor,
    },
    race: entity.race,
    scaleMultiplier: entity.isBoss ? 1.45 : 1.0,
  }
}

function getWeaponPartNames(weaponStyle: WeaponStyle | 'none'): { right?: string; left?: string } {
  switch (weaponStyle) {
    case 'sword_shield':
      return { right: 'weapon_sword', left: 'weapon_shield' }
    case 'dual_daggers':
      return { right: 'weapon_dagger', left: 'weapon_dagger' }
    case 'staff':
      return { right: 'weapon_staff' }
    case 'bow':
      return { left: 'weapon_bow' }
    case 'greatsword':
      return { right: 'weapon_greatsword' }
    case 'wand_orb':
      return { right: 'weapon_wand', left: 'weapon_orb' }
    case 'scales_ledger':
      return { right: 'weapon_chalice', left: 'weapon_grimoire' }
    case 'hammer_tongs':
      return { right: 'weapon_hammer' }
    case 'chalice_staff':
      return { right: 'weapon_staff', left: 'weapon_chalice' }
    case 'grimoire_wand':
      return { right: 'weapon_wand', left: 'weapon_grimoire' }
    case 'lute':
      return { right: 'weapon_lute' }
    case 'spyglass_cutlass':
      return { right: 'weapon_cutlass' }
    case 'unarmed':
    case 'none':
    default:
      return {}
  }
}

const HAIR_CONCEALING_HEADGEAR = new Set<HeadgearType>([
  'helm',
  'winged_helm',
  'horned_helm',
  'scifi_visor',
  'hood',
  'wizard_hat',
  'brass_goggles',
])

interface ConditionUniforms {
  uWoundRatio: { value: number }
  uGrimeLevel: { value: number }
  uDeadFactor: { value: number }
}

function attachGrimeAndWoundShader(mat: THREE.MeshStandardMaterial, uniforms: ConditionUniforms, grimeBase: number): void {
  const keyTag = `iw_unit_grime_${grimeBase.toFixed(2)}`
  mat.customProgramCacheKey = () => keyTag
  const prevCompile = mat.onBeforeCompile
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer)
    shader.uniforms.uWoundRatio = uniforms.uWoundRatio
    shader.uniforms.uGrimeLevel = uniforms.uGrimeLevel
    shader.uniforms.uDeadFactor = uniforms.uDeadFactor

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vUnitLocalPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vUnitLocalPos = position;`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWoundRatio;
uniform float uGrimeLevel;
uniform float uDeadFactor;
varying vec3 vUnitLocalPos;
float iwHash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float grain = iwHash3(floor(vUnitLocalPos * 26.0));
float grit = mix(0.88, 1.08, grain);
diffuseColor.rgb *= mix(1.0, grit, uGrimeLevel);
float lowerBias = smoothstep(0.9, 0.05, vUnitLocalPos.y);
diffuseColor.rgb *= mix(1.0, 0.78, lowerBias * uGrimeLevel * 0.6);
float woundMask = smoothstep(0.62 - uWoundRatio * 0.55, 0.96 - uWoundRatio * 0.55, grain + sin(vUnitLocalPos.y * 14.0) * 0.18) * uWoundRatio;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.04, 0.05), clamp(woundMask * 0.68, 0.0, 0.72));
float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(luma * 0.65), uDeadFactor * 0.65);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (grain - 0.5) * 0.12 * uGrimeLevel - woundMask * 0.25, 0.08, 0.98);`,
      )
  }
}

function customizeUnitMaterials(
  root: THREE.Object3D,
  spec: UnitVisualSpec,
  uniforms: ConditionUniforms,
): void {
  const theme = spec.armorTheme
  const isMetallicCloth = theme === 'scifi' || theme === 'celestial'
  const grimeLevel = theme === 'celestial' ? 0.14 : theme === 'scifi' ? 0.16 : 0.28

  const skinCol = new THREE.Color(spec.palette.skin)
  const clothCol = new THREE.Color(spec.palette.cloth)
  const accentCol = new THREE.Color(spec.palette.accent)
  const hairCol = new THREE.Color(spec.palette.hair)
  const glowCol = new THREE.Color(spec.palette.glow || DEFAULT_THEME_GLOW[theme])

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true

    const applyMat = (src: THREE.Material): THREE.Material => {
      const m = src.clone() as THREE.MeshStandardMaterial
      const matName = (src.name || '').toLowerCase()
      if (!m.isMeshStandardMaterial) return m

      if (matName.includes('matskin')) {
        m.color.copy(skinCol)
        m.roughness = spec.kind === 'creature' ? 0.62 : 0.68
        m.metalness = spec.kind === 'creature' && spec.packKey === 'construct_golem' ? 0.55 : 0.05
      } else if (matName.includes('matcloth')) {
        m.color.copy(clothCol)
        m.metalness = isMetallicCloth ? 0.35 : 0.08
        m.roughness = isMetallicCloth ? 0.38 : 0.72
      } else if (matName.includes('mataccent')) {
        m.color.copy(accentCol).lerp(new THREE.Color(0x9a7b3c), 0.26)
        m.metalness = 0.78
        m.roughness = 0.36
        m.envMapIntensity = 1.25
      } else if (matName.includes('matsteel') && !matName.includes('dark')) {
        m.color.setHex(theme === 'steampunk' ? 0xc08a3e : theme === 'celestial' ? 0xe8d59b : 0x9aa6b5)
        m.metalness = 0.86
        m.roughness = 0.30
        m.envMapIntensity = 1.35
      } else if (matName.includes('matdarksteel')) {
        m.color.setHex(theme === 'scifi' ? 0x1e293b : 0x2c3442)
        m.metalness = 0.84
        m.roughness = 0.38
        m.envMapIntensity = 1.25
      } else if (matName.includes('matfur')) {
        m.color.copy(hairCol).lerp(new THREE.Color(0x2b2420), 0.55)
        m.roughness = 0.92
        m.metalness = 0.02
      } else if (matName.includes('mathair')) {
        m.color.copy(hairCol)
        m.roughness = 0.82
        m.metalness = 0.04
      } else if (matName.includes('matglow')) {
        m.color.copy(glowCol)
        m.emissive.copy(glowCol)
        m.emissiveIntensity = 1.65
        m.roughness = 0.18
      } else if (matName.includes('matchitin')) {
        m.color.copy(clothCol).lerp(skinCol, 0.35)
        m.roughness = 0.34
        m.metalness = 0.22
      } else if (matName.includes('matfeather')) {
        m.color.copy(clothCol).lerp(accentCol, 0.3)
        m.roughness = 0.78
      } else if (matName.includes('matgelatin')) {
        m.color.copy(clothCol)
        m.emissive.copy(clothCol)
        m.emissiveIntensity = 0.25
        m.roughness = 0.14
        m.metalness = 0.08
        m.transparent = true
        m.opacity = 0.56
        m.depthWrite = false
      } else if (matName.includes('matbone')) {
        m.color.copy(skinCol).lerp(new THREE.Color(0xe2e8f0), spec.kind === 'creature' ? 0.55 : 0.75)
        m.roughness = 0.56
      } else if (matName.includes('mateyepupil')) {
        m.color.set('#07090e')
        m.roughness = 0.08
        m.metalness = 0.05
      } else if (matName.includes('mateyeiris')) {
        const isTiefling = spec.race === 'tiefling'
        const irisHex = isTiefling
          ? (spec.palette.eyeColor || '#f59e0b')
          : (spec.palette.eyeColor || (spec.kind === 'creature' ? spec.palette.glow || '#f59e0b' : '#3b82f6'))
        m.color.set(irisHex)
        if (isTiefling || spec.kind === 'creature') {
          m.emissive.set(irisHex)
          m.emissiveIntensity = 0.32
        }
        m.roughness = 0.12
        m.metalness = 0.08
      } else if (matName.includes('mateyewhite')) {
        // Tieflings feature dark BG3-style smoky/fiendish sclera rather than bright white spheres
        const isTiefling = spec.race === 'tiefling'
        m.color.set(isTiefling ? '#241a22' : '#e8edf2')
        m.roughness = isTiefling ? 0.24 : 0.18
        m.metalness = 0.0
      } else if (matName.includes('matlip')) {
        const lipTarget = new THREE.Color(spec.bodyFrame === 'feminine' ? '#b84b5c' : '#9c5c56')
        m.color.copy(skinCol).lerp(lipTarget, spec.bodyFrame === 'feminine' ? 0.45 : 0.22)
        m.roughness = spec.bodyFrame === 'feminine' ? 0.36 : 0.52
        m.metalness = 0.02
      }

      const detailKind = matName.includes('matskin')
        ? (spec.kind === 'creature' ? 'scales' : 'skin')
        : matName.includes('matfur')
          ? 'fur'
          : matName.includes('matcloth')
            ? 'cloth'
            : matName.includes('matleather')
              ? 'leather'
              : matName.includes('mataccent')
                ? 'filigree'
                : matName.includes('matsteel')
                  ? 'metal'
                  : matName.includes('matchitin')
                    ? 'scales'
                    : null
      if (detailKind) {
        const maps = getUnitDetailMaps(detailKind)
        if (maps) {
          m.bumpMap = maps.bumpMap
          m.bumpScale =
            detailKind === 'skin'
              ? 0.008
              : detailKind === 'filigree' || detailKind === 'scales'
                ? 0.024
                : detailKind === 'metal' || detailKind === 'fur'
                  ? 0.020
                  : 0.015
          m.roughnessMap = maps.roughnessMap
        }
      }

      if (!matName.includes('matglow')) {
        attachGrimeAndWoundShader(m, uniforms, grimeLevel)
      }
      // Prevent Three.js DoubleSide transparent per-frame shader recompiles during Vanish/stealth fades
      if ('forceSinglePass' in m) {
        (m as THREE.MeshStandardMaterial & { forceSinglePass: boolean }).forceSinglePass = true
      }
      return m
    }

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(applyMat)
    } else if (mesh.material) {
      mesh.material = applyMat(mesh.material)
    }
  })
}

function attachOrientedKitPart(
  rigRoot: THREE.Object3D,
  socketName: 'Socket_Hand_R' | 'Socket_Hand_L' | 'Socket_Head' | 'Socket_Back',
  kitScene: THREE.Object3D,
  partName: string,
): THREE.Object3D | null {
  const socketInfo = resolveSocketNode(rigRoot, socketName)
  const srcPart = kitScene.getObjectByName(partName)
  if (!socketInfo || !srcPart) return null

  const clonedPart = srcPart.clone(true)
  // Reset local origin offset from kit scene root so the sculpt aligns with the socket origin
  clonedPart.position.set(0, 0, 0)
  clonedPart.rotation.set(0, 0, 0)
  clonedPart.scale.set(1, 1, 1)

  if (partName === 'weapon_shield') {
    // Shift heater shield outward along +X (outside Hand_L/Forearm_L) and slightly up the forearm
    // so it rests on the outside of the arm rather than clipping through the center of the fist.
    clonedPart.position.set(0.068, 0.08, 0.015)
    clonedPart.rotation.set(0, -0.15, 0)
  }

  rigRoot.updateMatrixWorld(true)
  const worldQuat = socketInfo.node.getWorldQuaternion(new THREE.Quaternion())
  const mount = new THREE.Group()
  mount.name = `mount_${partName}`
  mount.quaternion.copy(worldQuat).invert()
  mount.add(clonedPart)
  socketInfo.node.add(mount)
  return mount
}

export interface AssembledUnitHandle {
  root: THREE.Group
  animations: THREE.AnimationClip[]
  spec: UnitVisualSpec
  uniforms: ConditionUniforms
}

/**
 * Asynchronously builds customized, modularly socketed, rigged 3D characters and
 * biomechanically rigged creatures from pre-built Blender `.glb` packs via `AssetLoader`.
 */
export class CharacterAssembler {
  constructor(private assetLoader: AssetLoader) {}

  private async loadKitScene(kitKey: 'weapons_kit' | 'headgear_kit' | 'back_kit'): Promise<THREE.Object3D | null> {
    const url = await this.assetLoader.resolveAssetUrl('weapons', kitKey)
    if (!url) return null
    try {
      const gltf = await this.assetLoader.loadGLB(url)
      return gltf.scene
    } catch {
      return null
    }
  }

  private async resolveCustomPbrUrl(entity: Entity, spec: UnitVisualSpec): Promise<string | null> {
    if (typeof this.assetLoader.resolveOverrideUrl !== 'function') return null
    const keys: string[] = []
    if (entity.name) {
      const slug = entity.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
      if (slug) keys.push(`hero:${slug}`)
    }
    if (spec.kind === 'humanoid' && (entity.faction === 'party' || entity.isPlayer) && entity.archetype) {
      keys.push(`archetype:${entity.archetype}`)
    }
    if (spec.kind === 'creature') {
      if (entity.template) keys.push(`creatures:${entity.template}`)
      keys.push(`creatures:${spec.packKey}`)
    }
    if (!keys.length) return null
    return this.assetLoader.resolveOverrideUrl(keys)
  }

  private applyCustomPbrMaterials(rigScene: THREE.Object3D, uniforms: ConditionUniforms): void {
    rigScene.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      mesh.receiveShadow = true
      const clonePbr = (src: THREE.Material): THREE.Material => {
        const m = src.clone() as THREE.MeshStandardMaterial
        if (!m.isMeshStandardMaterial) return m
        m.envMapIntensity = 1.18
        attachGrimeAndWoundShader(m, uniforms, 0.08)
        if ('forceSinglePass' in m) {
          (m as THREE.MeshStandardMaterial & { forceSinglePass: boolean }).forceSinglePass = true
        }
        return m
      }
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(clonePbr)
      } else if (mesh.material) {
        mesh.material = clonePbr(mesh.material)
      }
    })
  }

  /**
   * Builds a standalone customized rigged unit `THREE.Group` (useful for tactical tokens,
   * the Character Creator 3D turntable, and the BG3 offscreen bust PortraitStudio).
   */
  public async assembleUnit(
    entity: Entity,
    options: { sceneTheme?: Theme; includePlinthOffset?: boolean; isCancelled?: () => boolean } = {},
  ): Promise<AssembledUnitHandle | null> {
    const spec = resolveUnitVisualSpec(entity, options.sceneTheme)
    const customPbrUrl = await this.resolveCustomPbrUrl(entity, spec)
    const url = customPbrUrl || (await this.assetLoader.resolveAssetUrl(spec.packCategory, spec.packKey))
    if (!url || options.isCancelled?.()) return null
    const isCustomPbrOverride = Boolean(customPbrUrl && url === customPbrUrl)

    let instance: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }
    try {
      instance = await this.assetLoader.instantiateGLB(url)
    } catch {
      return null
    }
    if (options.isCancelled?.()) return null

    const rigScene = instance.scene
    rigScene.name = 'rigScene'

    // Attach modular socketed weapons, headgear, racial features, hair, and back items for procedural humanoids
    if (spec.kind === 'humanoid' && !isCustomPbrOverride) {
      const [weaponsKit, headgearKit, backKit] = await Promise.all([
        this.loadKitScene('weapons_kit'),
        this.loadKitScene('headgear_kit'),
        this.loadKitScene('back_kit'),
      ])
      if (options.isCancelled?.()) return null

      if (weaponsKit) {
        const wParts = getWeaponPartNames(spec.weaponStyle)
        if (wParts.right) attachOrientedKitPart(rigScene, 'Socket_Hand_R', weaponsKit, wParts.right)
        if (wParts.left) attachOrientedKitPart(rigScene, 'Socket_Hand_L', weaponsKit, wParts.left)
      }

      if (headgearKit) {
        // Racial anatomical features (no unconditional dwarf beard on feminine dwarves!)
        if (spec.race === 'elf' || spec.race === 'gnome') {
          attachOrientedKitPart(rigScene, 'Socket_Head', headgearKit, 'race_ears_elf')
        } else if (spec.race === 'orc') {
          attachOrientedKitPart(rigScene, 'Socket_Head', headgearKit, 'race_tusks_orc')
        } else if (spec.race === 'dragonborn') {
          attachOrientedKitPart(rigScene, 'Socket_Head', headgearKit, 'race_snout_dragonborn')
        } else if (spec.race === 'tiefling' && spec.headgear !== 'horns') {
          attachOrientedKitPart(rigScene, 'Socket_Head', headgearKit, 'hg_horns')
        }

        const closedFaceMask = spec.headgear === 'helm' || spec.headgear === 'scifi_visor'
        if (!closedFaceMask && spec.facialHair && spec.facialHair !== 'none') {
          if (spec.race === 'dwarf' && spec.facialHair === 'full_beard') {
            attachOrientedKitPart(rigScene, 'Socket_Head', headgearKit, 'race_beard_dwarf')
          } else {
            attachOrientedKitPart(rigScene, 'Socket_Head', headgearKit, `facial_hair_${spec.facialHair}`)
          }
        }

        // Hair style unless obscured by closed helm/hood/hat
        if (spec.hairStyle !== 'bald' && !HAIR_CONCEALING_HEADGEAR.has(spec.headgear)) {
          attachOrientedKitPart(rigScene, 'Socket_Head', headgearKit, `hair_${spec.hairStyle}`)
        }

        // Primary headgear
        if (spec.headgear && spec.headgear !== 'none') {
          attachOrientedKitPart(rigScene, 'Socket_Head', headgearKit, `hg_${spec.headgear}`)
        }
      }

      if (backKit && spec.backStyle !== 'none') {
        attachOrientedKitPart(rigScene, 'Socket_Back', backKit, `back_${spec.backStyle}`)
      }
    }

    const maxHp = Math.max(1, entity.maxHp || 1)
    const hp = Math.max(0, entity.hp ?? maxHp)
    const uniforms: ConditionUniforms = {
      uWoundRatio: { value: Math.max(0, 1 - hp / maxHp) },
      uGrimeLevel: { value: isCustomPbrOverride ? 0.08 : spec.kind === 'creature' ? 0.34 : 0.24 },
      uDeadFactor: { value: hp <= 0 ? 1 : 0 },
    }
    if (isCustomPbrOverride) {
      this.applyCustomPbrMaterials(rigScene, uniforms)
    } else {
      customizeUnitMaterials(rigScene, spec, uniforms)
    }

    const root = new THREE.Group()
    root.name = 'rigFigureGroup'
    if (isCustomPbrOverride) {
      root.userData.isCustomPbrOverride = true
    }

    const raceScale = !isCustomPbrOverride && spec.kind === 'humanoid' && spec.race
      ? getRacePhysicalProfile(spec.race).scale
      : { width: 1, height: 1, depth: 1 }

    root.scale.set(raceScale.width, raceScale.height, raceScale.depth)
    const plinthY = options.includePlinthOffset ? 0.105 : 0
    root.position.set(0, plinthY + (spec.floatHeight ?? 0), 0)
    root.add(rigScene)

    return {
      root,
      animations: instance.animations,
      spec,
      uniforms,
    }
  }

  /**
   * Non-blocking upgrade for `WorldRenderer` tokens: keeps the fallback miniature visible
   * until the Draco `.glb` bundle decodes, then swaps `figureGroup` in cleanly and registers animations.
   */
  public async upgradeModelRootAsync(
    entity: Entity,
    modelRoot: THREE.Group,
    animator: UnitAnimator,
    options: { sceneTheme?: Theme; isStale?: () => boolean } = {},
  ): Promise<boolean> {
    const upgradeSeq = (Number(modelRoot.userData.upgradeSeq) || 0) + 1
    modelRoot.userData.upgradeSeq = upgradeSeq
    const isCallCancelled = () =>
      modelRoot.userData.upgradeSeq !== upgradeSeq ||
      Boolean(options.isStale?.()) ||
      !modelRoot.parent

    const handle = await this.assembleUnit(entity, {
      sceneTheme: options.sceneTheme,
      includePlinthOffset: true,
      isCancelled: isCallCancelled,
    })
    if (!handle) return false

    const protectedSet = this.assetLoader.getProtectedResources()
    if (isCallCancelled()) {
      disposeObject3D(handle.root, protectedSet, true)
      return false
    }

    const explicitPlinth = modelRoot.userData?.hasExplicitPlinthFlags === true
    for (const child of [...modelRoot.children]) {
      const shouldRemove = explicitPlinth
        ? !child.userData?.isPlinthPart
        : child.name === 'figureGroup' ||
          child.name === 'rigFigureGroup' ||
          child.userData?.isFallbackFigure === true
      if (shouldRemove) {
        disposeObject3D(child, protectedSet, true)
      }
    }
    let leftover = modelRoot.getObjectByName('figureGroup') || modelRoot.getObjectByName('rigFigureGroup')
    while (leftover && leftover !== modelRoot) {
      disposeObject3D(leftover, protectedSet, true)
      leftover = modelRoot.getObjectByName('figureGroup') || modelRoot.getObjectByName('rigFigureGroup')
    }

    modelRoot.userData.hasSkeletalRig = true
    modelRoot.userData.unitUniforms = handle.uniforms
    modelRoot.rotation.set(0, 0, 0)
    modelRoot.position.set(0, 0, 0)

    const isHidden = Boolean(entity.conditions?.some((c) => c.id === 'hidden'))
    if (isHidden) {
      const targetOpacity = entity.faction === 'party' ? 0.35 : 0.0
      handle.root.traverse((child) => {
        const m = (child as THREE.Mesh).material
        if (Array.isArray(m)) {
          m.forEach((mat) => {
            mat.transparent = true
            mat.depthWrite = false
            mat.opacity = targetOpacity
          })
        } else if (m) {
          m.transparent = true
          m.depthWrite = false
          m.opacity = targetOpacity
        }
      })
      if (targetOpacity === 0) {
        modelRoot.visible = false
      }
    }

    modelRoot.add(handle.root)

    const initialState = (entity.hp ?? 1) <= 0 || entity.conditions?.some((c) => c.id === 'prone')
      ? 'downed'
      : 'idle'
    animator.registerUnit(entity.id, handle.root, handle.animations, initialState)
    return true
  }

  /**
   * Updates shader uniforms for dynamic HP wound wear and dead desaturation on upgraded units.
   */
  public static updateUnitCondition(modelRoot: THREE.Object3D, hpRatio: number, isDowned: boolean): void {
    const uniforms = modelRoot.userData?.unitUniforms as ConditionUniforms | undefined
    if (!uniforms) return
    const clamped = Math.max(0, Math.min(1, hpRatio))
    uniforms.uWoundRatio.value = 1 - clamped
    uniforms.uDeadFactor.value = isDowned ? 1 : 0
  }
}
