import type { Appearance, ArchetypeId, ArmorTheme, BodyFrame, BodyType, Entity, FacialHairStyle, HairStyle, HeadgearType, RaceId, WeaponStyle } from './types.js'
import { ARCHETYPES, defaultAppearanceFor, getAvailableTraits, maxHpFor, resolveArmorThemeForScene } from './rules.js'
import { RACES } from './races.js'
import { generateHeroName, getRandomFirstName } from './names.js'
import { createPartyMember } from './rules.js'

// ============================================================================
// COMPANION ROLE & SYNERGY MATRIX
// ============================================================================

export const COMPLEMENTARY_ARCHETYPES: Record<ArchetypeId, ArchetypeId[]> = {
  vanguard: ['shadowblade', 'arcanist', 'warden', 'ranger', 'bard', 'warlock', 'monk'],
  shadowblade: ['vanguard', 'warden', 'arcanist', 'ranger', 'bard', 'monk'],
  arcanist: ['vanguard', 'warden', 'shadowblade', 'monk', 'ranger'],
  warden: ['vanguard', 'shadowblade', 'arcanist', 'warlock', 'monk', 'ranger'],
  ranger: ['vanguard', 'warden', 'shadowblade', 'arcanist', 'bard', 'monk'],
  bard: ['vanguard', 'warden', 'shadowblade', 'monk', 'warlock', 'ranger'],
  warlock: ['vanguard', 'warden', 'shadowblade', 'monk', 'ranger', 'bard'],
  monk: ['arcanist', 'warden', 'warlock', 'ranger', 'bard', 'shadowblade'],
}

const ALL_RACES: RaceId[] = ['human', 'elf', 'dwarf', 'halfling', 'tiefling', 'dragonborn', 'orc', 'gnome']
const ALL_ARCHETYPES: ArchetypeId[] = ['vanguard', 'shadowblade', 'arcanist', 'warden', 'ranger', 'bard', 'warlock', 'monk']

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

// ============================================================================
// COMPANION PERSONALITY, QUIRK & RELATIONSHIP BANK
// ============================================================================

export const COMPANION_TEMPERAMENTS = [
  'Pragmatic and battle-hardened, assessing every choke point and exit',
  'Brilliant and endlessly curious, studying ancient rifts and forbidden glyphs',
  'Gentle and devout oathkeeper carrying a silent vow of penance',
  'Sardonic skirmisher with dry humor, quick daggers, and fierce loyalty',
  'Quiet frontiersman deeply attuned to the rhythm of winds and animal tracks',
  'Sharp-tongued skald recording heroic triumphs with satirical verse',
  'Sombre occultist seeking liberation through strict mental discipline',
  'Serene martial ascetic whose serene poise belies lethal battle precision',
  'Cheerful, eccentric tinkerer fascinated by clockwork mechanisms and gadgets',
  'Proud warrior fighting to uphold clan honor against impossible odds',
  'Vigilant sentinel with an uncanny intuition for impending ambushes',
  'Stoic protector who speaks little but never takes a backward step',
]

export const COMPANION_QUIRKS = [
  'Carefully inspects the masonry for hidden pressure plates before sitting down',
  'Superstitiously taps their weapon pommel three times before crossing any threshold',
  'Carries a pouch of dried mountain lavender to ward off the chill of tombs',
  'Quietly sketches tactical charcoal diagrams of cleared chambers on parchment',
  'Collects smooth river pebbles from every realm as keepsakes of the journey',
  'Hums rhythmic soldier cadences while honing their weapons by the campfire',
  'Subtly tests the drafts with a raised finger whenever entering unknown chambers',
  'Meticulously polishes their armor until it gleams even in dim catacombs',
  'Consults carved bone divination dice before making camping decisions',
  'Chews on sweet wild mint leaves to stay sharp during long night watches',
]

export const COMPANION_RELATIONSHIPS = [
  'Sworn shieldmate who pulled you from a collapsed trench during the Northern Skirmish',
  'Former rival tracker who gained deep respect for your courage during a deadly beast hunt',
  'Old comrade from the frontier borderlands who refused to let you explore the rifts alone',
  'Guild exile who owes you a sacred debt of honor after you spared their life',
  'Seasoned wilderness guide hired at the last outpost, now fiercely devoted to your cause',
  'Childhood ally bound to your side by an oath forged under falling stars',
  'Fellow survivor of an arcane rift collapse, united by shared scars and resolve',
  'Disgraced noble bodyguard seeking redemption by defending your party',
]

// ============================================================================
// DYNAMIC APPEARANCE GENERATION
// ============================================================================

const SKIN_TONES_BY_RACE: Record<RaceId, string[]> = {
  tiefling: ['#831843', '#581c87', '#9f1239', '#701a75', '#881337', '#4a044e'],
  dragonborn: ['#b45309', '#78350f', '#92400e', '#d97706', '#451a03', '#ca8a04'],
  orc: ['#4d7c0f', '#3f6212', '#65a30d', '#365314', '#52525b', '#334155'],
  elf: ['#fef08a', '#fde047', '#f8fafc', '#cbd5e1', '#e2e8f0', '#fed7aa'],
  dwarf: ['#d97706', '#b45309', '#c2410c', '#a16207', '#9a3412', '#e0ac69'],
  gnome: ['#e0ac69', '#fcd34d', '#fed7aa', '#fde047', '#fb923c', '#d97706'],
  halfling: ['#e0ac69', '#fde047', '#fed7aa', '#d97706', '#fbcfe8', '#fcd34d'],
  human: ['#e0ac69', '#c68642', '#8d5524', '#f1c27d', '#ffd1aa', '#6e473b', '#e2e8f0'],
}

const HAIR_COLORS = [
  '#1e293b', // raven black
  '#451a03', // dark chestnut
  '#78350f', // warm brown
  '#d97706', // ginger copper
  '#e2e8f0', // silver white
  '#fbbf24', // golden blond
  '#991b1b', // crimson auburn
  '#7c2d12', // russet
  '#3b0764', // deep violet
]

const CLOTH_PALETTE = [
  '#1e3a8a', // royal blue
  '#065f46', // forest emerald
  '#991b1b', // crimson burgundy
  '#1f2937', // shadow charcoal
  '#581c87', // imperial purple
  '#78350f', // leather sienna
  '#334155', // knight slate
  '#0f766e', // ocean teal
  '#854d0e', // bronze amber
]

const ACCENT_PALETTE = [
  '#d4af37', // antique gold
  '#cbd5e1', // polished silver
  '#b45309', // hammered bronze
  '#06b6d4', // glowing cyan
  '#e11d48', // ruby rose
  '#10b981', // jade emerald
  '#fbbf24', // sunstone gold
]

export function generateRandomCompanionAppearance(
  race: RaceId,
  archetype: ArchetypeId,
  sceneTheme?: string,
  bodyFrame: BodyFrame = 'masculine'
): Appearance {
  const base = defaultAppearanceFor(archetype, sceneTheme)
  const armorTheme: ArmorTheme = base.armorTheme || resolveArmorThemeForScene(sceneTheme)
  const skin = pick(SKIN_TONES_BY_RACE[race] || SKIN_TONES_BY_RACE.human)
  const hair = pick(HAIR_COLORS)
  const cloth = pick(CLOTH_PALETTE)
  const accent = armorTheme === 'scifi' ? '#00d4ff' : armorTheme === 'steampunk' ? '#d97706' : pick(ACCENT_PALETTE)
  const hairPool: HairStyle[] =
    bodyFrame === 'feminine'
      ? ['long', 'wavy', 'braided', 'ponytail', 'bob', 'twin_braids', 'curls', 'swept']
      : bodyFrame === 'androgynous'
        ? ['short', 'wavy', 'bob', 'swept', 'topknot', 'curls', 'braided']
        : ['short', 'swept', 'topknot', 'long', 'braided', 'mohawk', 'bald']
  const hairStyle: HairStyle = pick(hairPool)
  const facialHair: FacialHairStyle =
    bodyFrame !== 'masculine' || race === 'elf'
      ? 'none'
      : race === 'dwarf'
        ? pick(['full_beard', 'braided_beard', 'short_beard'])
        : pick(['none', 'none', 'stubble', 'short_beard', 'goatee'])
  const eyeColor = pick(['#3b82f6', '#10b981', '#d97706', '#6366f1', '#94a3b8', '#b91c1c'])

  let bodyType: BodyType = base.bodyType || 'average'
  if (race === 'dwarf') bodyType = 'bulky'
  else if (race === 'elf') bodyType = 'slender'
  else if (race === 'orc') bodyType = 'muscular'
  else if (archetype === 'arcanist' || archetype === 'warlock') bodyType = 'robed'

  let headgear: HeadgearType = 'none'
  if (armorTheme === 'scifi') {
    headgear = Math.random() < 0.7 ? 'scifi_visor' : Math.random() < 0.5 ? 'circlet' : 'none'
  } else if (armorTheme === 'steampunk') {
    headgear = Math.random() < 0.7 ? 'brass_goggles' : Math.random() < 0.5 ? 'helm' : 'none'
  } else if (race === 'tiefling' || race === 'dragonborn') {
    headgear = Math.random() < 0.5 ? 'horns' : 'none'
  } else if (race === 'gnome') {
    headgear = Math.random() < 0.4 ? 'brass_goggles' : Math.random() < 0.4 ? 'wizard_hat' : 'none'
  } else if (archetype === 'shadowblade') {
    headgear = Math.random() < 0.65 ? 'hood' : 'none'
  } else if (archetype === 'vanguard') {
    headgear = pick(['helm', 'winged_helm', 'horned_helm', 'none'])
  } else if (archetype === 'warden') {
    headgear = pick(['winged_helm', 'antler_crown', 'halo', 'circlet'])
  } else if (archetype === 'ranger') {
    headgear = Math.random() < 0.4 ? 'antler_crown' : Math.random() < 0.45 ? 'hood' : 'none'
  } else if (archetype === 'bard') {
    headgear = Math.random() < 0.6 ? 'feather_beret' : Math.random() < 0.4 ? 'tricorn' : 'none'
  } else if (archetype === 'arcanist') {
    headgear = Math.random() < 0.55 ? 'wizard_hat' : Math.random() < 0.5 ? 'circlet' : 'none'
  }

  let weaponStyle: WeaponStyle = base.weaponStyle || 'sword_shield'
  if (archetype === 'vanguard') weaponStyle = Math.random() < 0.5 ? 'sword_shield' : 'greatsword'
  else if (archetype === 'shadowblade') weaponStyle = 'dual_daggers'
  else if (archetype === 'arcanist' || archetype === 'warden') weaponStyle = 'staff'
  else if (archetype === 'ranger') weaponStyle = 'bow'

  return {
    ...base,
    skin,
    hair,
    hairStyle,
    facialHair,
    eyeColor,
    bodyFrame,
    bodyType,
    headgear,
    weaponStyle,
    cloth,
    accent,
    armorTheme,
  }
}

// ============================================================================
// RANDOM COMPANION GENERATOR
// ============================================================================

export interface CompanionProfile {
  name: string
  archetype: ArchetypeId
  race: RaceId
  appearance: Appearance
  bio: string
  traits: string[]
  pronouns: string
}

/**
 * Generates a completely randomized, vibrant companion profile with tactical synergy,
 * diverse race selection, authentic cultural name, unique personality bio, and custom appearance.
 */
export function generateRandomCompanionProfile(
  playerArchetype?: ArchetypeId,
  playerRace?: RaceId,
  options?: { forcedArchetype?: ArchetypeId; forcedRace?: RaceId; sceneTheme?: string }
): CompanionProfile {
  // 1. Archetype selection: Pick from complementary roles or all archetypes
  let archetype: ArchetypeId
  if (options?.forcedArchetype) {
    archetype = options.forcedArchetype
  } else if (playerArchetype && COMPLEMENTARY_ARCHETYPES[playerArchetype]) {
    const candidates = COMPLEMENTARY_ARCHETYPES[playerArchetype]
    archetype = pick(candidates)
  } else {
    archetype = pick(ALL_ARCHETYPES)
  }

  // 2. Race selection: Pick from all 8 races (diversifying from player when possible)
  let race: RaceId
  if (options?.forcedRace) {
    race = options.forcedRace
  } else {
    // 85% chance to pick a different race than player to showcase party diversity
    const availableRaces = playerRace
      ? ALL_RACES.filter((r) => r !== playerRace)
      : ALL_RACES
    race = Math.random() < 0.85 && availableRaces.length > 0 ? pick(availableRaces) : pick(ALL_RACES)
  }

  const pronouns = pick(['they/them', 'he/him', 'she/her'])
  const bodyFrame: BodyFrame = pronouns === 'she/her' ? 'feminine' : pronouns === 'he/him' ? 'masculine' : 'androgynous'
  const genderFilter: 'female' | 'male' | 'any' = pronouns === 'she/her' ? 'female' : pronouns === 'he/him' ? 'male' : 'any'

  // 3. Name & Surnames matching gender presentation
  const name = generateHeroName(race, archetype, genderFilter)

  // 4. Custom Appearance
  const appearance = generateRandomCompanionAppearance(race, archetype, options?.sceneTheme, bodyFrame)

  // 5. Personality, Quirk & Bio
  const temperament = pick(COMPANION_TEMPERAMENTS)
  const quirk = pick(COMPANION_QUIRKS)
  const relationship = pick(COMPANION_RELATIONSHIPS)
  const raceName = RACES[race]?.name || 'Human'
  const archName = ARCHETYPES[archetype]?.name || 'Warrior'
  const bio = `${name} is a ${temperament.toLowerCase()}. ${quirk}. ${relationship}.`

  // 6. Traits: Pick 1-2 available traits for this race & class
  const availableTraits = getAvailableTraits(race, archetype)
  const shuffledTraits = [...availableTraits].sort(() => Math.random() - 0.5)
  const traits = shuffledTraits.slice(0, 2).map((t) => t.id)

  return {
    name,
    archetype,
    race,
    appearance,
    bio,
    traits,
    pronouns,
  }
}

/**
 * Creates a fully formed companion Entity to join the party.
 */
export function createRandomCompanion(
  playerArchetype?: ArchetypeId,
  playerRace?: RaceId,
  companionId = 'char_companion',
  level = 1,
  sceneTheme?: string
): Entity {
  const profile = generateRandomCompanionProfile(playerArchetype, playerRace, { sceneTheme })

  const entity = createPartyMember(
    profile.archetype,
    profile.name,
    companionId,
    false,
    {
      race: profile.race,
      traits: profile.traits,
      appearance: profile.appearance,
      bio: profile.bio,
      pronouns: profile.pronouns,
      level,
    }
  )

  return entity
}
