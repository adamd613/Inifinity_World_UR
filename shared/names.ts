import type { ArchetypeId, RaceId } from './types.js'

// ============================================================================
// Cultural & Thematic Fantasy Name Bank by Race
// ============================================================================

export const RACE_FIRST_NAMES: Record<RaceId, string[]> = {
  human: [
    'Valen', 'Donald', 'Roland', 'Cedric', 'Garrett', 'Roderic', 'Bruce', 'Alden',
    'Gabriel', 'Lucan', 'Arthur', 'Tristan', 'Derek', 'Brandon', 'Edwin', 'Raymond',
    'Lyanna', 'Theresa', 'Vivienne', 'Clara', 'Helena', 'Eleanor', 'Genevieve', 'Morwen',
    'Beatrice', 'Catherine', 'Isolde', 'Marian', 'Rowena', 'Rosalind', 'Evelyn', 'Rowan',
    'Morgan', 'Hadley', 'Avery', 'Kendall', 'Darcy', 'Quinn', 'Cassian', 'Gareth',
  ],
  elf: [
    'Aerin', 'Faelar', 'Kaelen', 'Thelar', 'Lorian', 'Aranis', 'Vaelin', 'Elidor',
    'Thalion', 'Fenris', 'Sylas', 'Caelum', 'Belarin', 'Alatar', 'Ilyra', 'Sylphira',
    'Elessa', 'Naivara', 'Althaea', 'Caelynn', 'Meriele', 'Silaqui', 'Vadania', 'Keyleth',
    'Lyrana', 'Faeriel', 'Danica', 'Vesper', 'Aelion', 'Kiran', 'Corin', 'Zephyr',
    'Solas', 'Phaedra', 'Erana', 'Thendiel', 'Fëanor', 'Mirieth', 'Lúthien', 'Sylvi',
  ],
  dwarf: [
    'Torin', 'Dulgath', 'Morgran', 'Branok', 'Khelgar', 'Grondin', 'Thrumbar', 'Barendd',
    'Brottor', 'Eberk', 'Harbek', 'Kildrak', 'Rurik', 'Taklinn', 'Thoradin', 'Hilda',
    'Valka', 'Belga', 'Dagnal', 'Diesa', 'Gurdis', 'Helja', 'Mardred', 'Riswynn',
    'Torbera', 'Vondra', 'Amber', 'Brynna', 'Orin', 'Balin', 'Daelin', 'Storn',
    'Varik', 'Thrain', 'Gimrok', 'Durnik', 'Korgan', 'Brondur', 'Morwenna', 'Ragnor',
  ],
  halfling: [
    'Milo', 'Pip', 'Finnan', 'Merric', 'Corin', 'Tobalt', 'Alton', 'Cade',
    'Eldon', 'Garret', 'Lyle', 'Osborn', 'Perrin', 'Roscoe', 'Rosie', 'Tilly',
    'Daisy', 'Andry', 'Bree', 'Callie', 'Cora', 'Euphemia', 'Jillian', 'Kithri',
    'Lavinia', 'Lidda', 'Merla', 'Nedda', 'Paela', 'Bramble', 'Robin', 'Clover',
    'Pipkin', 'Jory', 'Wren', 'Fenn', 'Dandelion', 'Boffin', 'Tobby', 'Poppy',
  ],
  tiefling: [
    'Malakor', 'Xanthus', 'Damakos', 'Akmenos', 'Therai', 'Barakas', 'Ekemon', 'Iados',
    'Kairon', 'Leucis', 'Mephist', 'Mordai', 'Pelaios', 'Skamos', 'Zephira', 'Lilith',
    'Kallista', 'Valerie', 'Akta', 'Anakis', 'Criella', 'Damaia', 'Ea', 'Kallirrhoe',
    'Lerissa', 'Makaria', 'Nemeia', 'Orianna', 'Ash', 'Despair', 'Fear', 'Torment',
    'Reverence', 'Sorrow', 'Mercy', 'Temerity', 'Cinder', 'Ignis', 'Pyre', 'Nocturne',
  ],
  dragonborn: [
    'Balasar', 'Rhogar', 'Nadarr', 'Donaar', 'Mehen', 'Sorin', 'Patrin', 'Tarhun',
    'Arjhan', 'Bharash', 'Ghesh', 'Heskan', 'Kriv', 'Medrash', 'Shamash', 'Thava',
    'Kava', 'Akra', 'Biri', 'Daar', 'Harann', 'Havilar', 'Jheri', 'Mishann',
    'Nala', 'Perra', 'Raiann', 'Sora', 'Surina', 'Drakon', 'Vyrnis', 'Pyroth',
    'Skarr', 'Zarith', 'Kraven', 'Voron', 'Ignatius', 'Gorath', 'Baelor', 'Tarkhan',
  ],
  orc: [
    'Grash', 'Korag', 'Thokk', 'Murok', 'Rorik', 'Dench', 'Rogar', 'Shump',
    'Feng', 'Gell', 'Henk', 'Holg', 'Imsh', 'Keth', 'Krusk', 'Ront',
    'Valka', 'Baggi', 'Emen', 'Engong', 'Kansif', 'Myev', 'Neega', 'Ovak',
    'Ownka', 'Shautha', 'Vola', 'Volen', 'Yevelda', 'Zanna', 'Morga', 'Gorzod',
    'Hulkor', 'Murgash', 'Ulfgar', 'Dromuk', 'Brakor', 'Harkon', 'Kargul', 'Throm',
  ],
  gnome: [
    'Boddynock', 'Dimble', 'Zook', 'Wrenn', 'Fonkin', 'Eldon', 'Alston', 'Alvyn',
    'Brocc', 'Burgell', 'Gerbo', 'Gimble', 'Glim', 'Jebeddo', 'Kellen', 'Tana',
    'Orla', 'Bree', 'Breena', 'Caramip', 'Carlin', 'Donella', 'Ella', 'Ellywick',
    'Lilli', 'Mardnab', 'Nissa', 'Sparky', 'Tink', 'Cog', 'Whistle', 'Baffle',
    'Spring', 'Brass', 'Spindle', 'Dynamo', 'Wizlet', 'Pipwick', 'Fizban', 'Nim',
  ],
}

export const RACE_SURNAMES: Record<RaceId, string[]> = {
  human: [
    'Ironheart', 'Ashford', 'Blackwood', 'Morne', 'Vance', 'Starkwood', 'Thorne', 'Valmont',
    'Brightwood', 'Hawklight', 'Winterbourne', 'Stone', 'Cross', 'Rivers', 'Sterling',
    'Highwater', 'Crowley', 'Ward', 'Fletcher', 'Ravenscroft', 'Pendelton', 'Lockwood',
    'Gallows', 'Garrison', 'Redmond', 'Fairchild', 'Blackthorn', 'Kingsley', 'Wycliffe',
  ],
  elf: [
    'Moonwhisper', 'Sunstrider', 'Starweaver', 'Swiftwind', 'Nightbreeze', 'Dawnseeker',
    'Silverbow', 'Dewfall', 'Mistwalker', 'Sunblade', 'Willowglen', 'Starfall',
    'Duskwalker', 'Silvershade', 'Amaranth', 'Whisperwind', 'Galeborn', 'Starlight',
    'Feywarden', 'Autumnvale', 'Silverleaf', 'Shadowleaf', 'Eventide', 'Dawnbloom',
  ],
  dwarf: [
    'Ironbreaker', 'Stonehelm', 'Bronzebeard', 'Deepforge', 'Bouldershoulder', 'Rockseeker',
    'Runesteel', 'Emberfist', 'Anvilfall', 'Coppervein', 'Goldhammer', 'Granitefist',
    'Frostbeard', 'Ironvow', 'Fireforge', 'Stonemantle', 'Steelcrag', 'Drakebane',
    'Grimdelve', 'Hammersmith', 'Broadshield', 'Mountainward', 'Oregrinder', 'Thunderfell',
  ],
  halfling: [
    'Underbough', 'Appleblossom', 'Quickstep', 'Cloverfield', 'Goodbarrel', 'Tealeaf',
    'Greenbottle', 'Sunfoot', 'Puddlefoot', 'Fastfoot', 'Brushgather', 'Warmwater',
    'Copperkettle', 'Buttercup', 'High-hill', 'Brambletoe', 'Featherfoot', 'Honeydew',
    'Sweetwater', 'Merryweather', 'Cobbletoe', 'Barleycorn', 'Pennywhistle', 'Shortreed',
  ],
  tiefling: [
    'Ashvow', 'Hellbane', 'Grimflame', 'Netherfell', 'Voidheart', 'Brimstone',
    'Cinderveil', 'Dreadmourn', 'Bloodbrand', 'Pyreborn', 'Shadowfall', 'Malice',
    'Hellfire', 'Netherstrider', 'Doomgaze', 'Nightfall', 'Sablecrown', 'Voidborne',
    'Gravewhisper', 'Darkstar', 'Blightfire', 'Emberbrand', 'Chainsoul', 'Sinforged',
  ],
  dragonborn: [
    'Fireborn', 'Scaleshield', 'Flamewrought', 'Cinderjaw', 'Emberfang', 'Wyrmguard',
    'Flamebreath', 'Drakenspire', 'Ironscale', 'Stormscale', 'Pyreclaw', 'Sunwyrm',
    'Dragonblood', 'Ashscale', 'Goldcrest', 'Thunderhide', 'Magmabreath', 'Onyxscale',
    'Bloodtalon', 'Dracosteel', 'Clawfang', 'Blazehide', 'Searingcrest', 'Drakehunter',
  ],
  orc: [
    'Thunderfist', 'Bloodtusk', 'Skullsplitter', 'Bonebreaker', 'Grimcleaver', 'Ironjaw',
    'Stormgale', 'Boarhide', 'Warhound', 'Stonecrush', 'Doomfist', 'Shattershield',
    'Redaxe', 'Bouldercrusher', 'Battleborn', 'Gorehowl', 'Tuskbreaker', 'Bloodgorge',
    'Riptusk', 'Ironflesh', 'Dreadmaul', 'Wrathstrike', 'Gravecleaver', 'Scarhide',
  ],
  gnome: [
    'Fizzlebang', 'Clockspark', 'Tinkerwick', 'Cogwhistle', 'Sparkbrass', 'Quickwidget',
    'Gearbinder', 'Brasswhistle', 'Puddlewidget', 'Copperglint', 'Spindlecog', 'Sprocket',
    'Zapfender', 'Nimblefinger', 'Springlock', 'Wrenchwhistle', 'Gizmoguild', 'Boltbender',
    'Whirlygig', 'Pennycog', 'Rustwhistle', 'Steamgear', 'Fiddlecraft', 'Tinspark',
  ],
}

export const ARCHETYPE_EPITHETS: Record<ArchetypeId, string[]> = {
  vanguard: ['the Steadfast', 'the Shield', 'the Valiant', 'the Unbroken', 'the Sentinel', 'Ironwall', 'the Bulwark'],
  shadowblade: ['the Silent', 'the Ghost', 'the Swift', 'Duskblade', 'Nightshade', 'the Shadow', 'Quickstep'],
  arcanist: ['the Wise', 'Spellweaver', 'the Enlightened', 'Runecaster', 'Starseeker', 'Mindbender', 'the Arcane'],
  warden: ['the Faithful', 'Grovekeeper', 'Oakshield', 'the Merciful', 'Dawncaller', 'Sunsworn', 'Lightbringer'],
  ranger: ['the Tracker', 'Strider', 'Windrunner', 'Hawkeye', 'Pathfinder', 'Falconer', 'the Scout'],
  bard: ['the Silver-Tongued', 'Songweaver', 'the Muse', 'Lark', 'Minstrel', 'the Charmer', 'Rhymemaster'],
  warlock: ['the Bound', 'Pactkeeper', 'Voidcaller', 'Hexbinder', 'the Marked', 'Hellweaver', 'Soulreaver'],
  monk: ['the Serene', 'Ironpalm', 'the Patient', 'Windwalker', 'Stonefist', 'Stormstride', 'the Disciplined'],
}

// ============================================================================
// Hero Name Generation Helpers
// ============================================================================

function pick<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)]
}

export const RACE_FEMALE_FIRST_NAMES: Record<RaceId, string[]> = {
  human: ['Lyanna', 'Theresa', 'Vivienne', 'Clara', 'Helena', 'Eleanor', 'Genevieve', 'Morwen', 'Beatrice', 'Catherine', 'Isolde', 'Marian', 'Rowena', 'Rosalind', 'Evelyn', 'Morgan'],
  elf: ['Ilyra', 'Sylphira', 'Elessa', 'Naivara', 'Althaea', 'Caelynn', 'Meriele', 'Silaqui', 'Vadania', 'Keyleth', 'Lyrana', 'Faeriel', 'Danica', 'Phaedra', 'Erana', 'Mirieth', 'Lúthien', 'Sylvi'],
  dwarf: ['Hilda', 'Valka', 'Belga', 'Dagnal', 'Diesa', 'Gurdis', 'Helja', 'Mardred', 'Riswynn', 'Torbera', 'Vondra', 'Amber', 'Brynna', 'Morwenna'],
  halfling: ['Rosie', 'Tilly', 'Daisy', 'Bree', 'Callie', 'Cora', 'Euphemia', 'Jillian', 'Kithri', 'Lavinia', 'Lidda', 'Merla', 'Nedda', 'Paela', 'Clover', 'Wren', 'Poppy'],
  tiefling: ['Zephira', 'Lilith', 'Kallista', 'Valerie', 'Akta', 'Anakis', 'Criella', 'Damaia', 'Ea', 'Kallirrhoe', 'Lerissa', 'Makaria', 'Nemeia', 'Orianna', 'Mercy', 'Nocturne'],
  dragonborn: ['Thava', 'Kava', 'Akra', 'Biri', 'Daar', 'Harann', 'Havilar', 'Jheri', 'Mishann', 'Nala', 'Perra', 'Raiann', 'Sora', 'Surina'],
  orc: ['Valka', 'Baggi', 'Emen', 'Engong', 'Kansif', 'Myev', 'Neega', 'Ovak', 'Ownka', 'Shautha', 'Vola', 'Yevelda', 'Zanna', 'Morga'],
  gnome: ['Wrenn', 'Tana', 'Orla', 'Bree', 'Breena', 'Caramip', 'Carlin', 'Donella', 'Ella', 'Ellywick', 'Lilli', 'Mardnab', 'Nissa'],
}

export const RACE_MALE_FIRST_NAMES: Record<RaceId, string[]> = {
  human: ['Valen', 'Donald', 'Roland', 'Cedric', 'Garrett', 'Roderic', 'Bruce', 'Alden', 'Gabriel', 'Lucan', 'Arthur', 'Tristan', 'Derek', 'Brandon', 'Edwin', 'Raymond', 'Cassian', 'Gareth'],
  elf: ['Aerin', 'Faelar', 'Kaelen', 'Thelar', 'Lorian', 'Aranis', 'Vaelin', 'Elidor', 'Thalion', 'Fenris', 'Sylas', 'Caelum', 'Belarin', 'Alatar', 'Solas', 'Fëanor'],
  dwarf: ['Torin', 'Dulgath', 'Morgran', 'Branok', 'Khelgar', 'Grondin', 'Thrumbar', 'Barendd', 'Brottor', 'Eberk', 'Harbek', 'Kildrak', 'Rurik', 'Taklinn', 'Thoradin', 'Balin', 'Thrain', 'Gimrok'],
  halfling: ['Milo', 'Pip', 'Finnan', 'Merric', 'Corin', 'Tobalt', 'Alton', 'Cade', 'Eldon', 'Garret', 'Lyle', 'Osborn', 'Perrin', 'Roscoe', 'Jory', 'Tobby'],
  tiefling: ['Malakor', 'Xanthus', 'Damakos', 'Akmenos', 'Therai', 'Barakas', 'Ekemon', 'Iados', 'Kairon', 'Leucis', 'Mephist', 'Mordai', 'Pelaios', 'Skamos', 'Cinder', 'Pyre'],
  dragonborn: ['Balasar', 'Rhogar', 'Nadarr', 'Donaar', 'Mehen', 'Sorin', 'Patrin', 'Tarhun', 'Arjhan', 'Bharash', 'Ghesh', 'Heskan', 'Kriv', 'Medrash', 'Shamash', 'Drakon', 'Voron', 'Baelor'],
  orc: ['Grash', 'Korag', 'Thokk', 'Murok', 'Rorik', 'Dench', 'Rogar', 'Shump', 'Feng', 'Gell', 'Henk', 'Holg', 'Imsh', 'Keth', 'Krusk', 'Ront', 'Gorzod', 'Harkon'],
  gnome: ['Boddynock', 'Dimble', 'Zook', 'Fonkin', 'Eldon', 'Alston', 'Alvyn', 'Brocc', 'Burgell', 'Gerbo', 'Gimble', 'Glim', 'Jebeddo', 'Kellen', 'Fizban', 'Nim'],
}

/**
 * Returns a randomized fantasy first name suitable for the chosen race and optional gender presentation.
 */
export function getRandomFirstName(raceId?: RaceId, gender: 'female' | 'male' | 'any' = 'any'): string {
  const key = raceId || 'human'
  const pool =
    gender === 'female'
      ? RACE_FEMALE_FIRST_NAMES[key] || RACE_FEMALE_FIRST_NAMES.human
      : gender === 'male'
        ? RACE_MALE_FIRST_NAMES[key] || RACE_MALE_FIRST_NAMES.human
        : RACE_FIRST_NAMES[key] || RACE_FIRST_NAMES.human
  return pick(pool)
}

/**
 * Returns a randomized fantasy surname or epithet suitable for the chosen race or archetype.
 */
export function getRandomSurname(raceId?: RaceId, archetypeId?: ArchetypeId): string {
  // 15% chance of an archetype-specific epithet (e.g. "Valen the Steadfast")
  if (archetypeId && Math.random() < 0.18) {
    const epithets = ARCHETYPE_EPITHETS[archetypeId]
    if (epithets && epithets.length > 0) {
      return pick(epithets)
    }
  }

  const pool = (raceId && RACE_SURNAMES[raceId]) || RACE_SURNAMES.human
  return pick(pool)
}

/**
 * Generates a full randomized fantasy hero name (e.g. "Boddynock Fizzlebang", "Balasar Fireborn", "Ilyra Starweaver").
 */
export function generateHeroName(raceId?: RaceId, archetypeId?: ArchetypeId, gender: 'female' | 'male' | 'any' = 'any'): string {
  const first = getRandomFirstName(raceId, gender)
  const last = getRandomSurname(raceId, archetypeId)

  // Handle epithets starting with "the" (e.g. "Valen the Shield")
  if (last.startsWith('the ')) {
    return `${first} ${last}`
  }

  return `${first} ${last}`
}

/**
 * Generates a list of distinct, vibrant hero name options (useful for suggestion chips in UI).
 */
export function generateHeroNameSuggestions(count = 3, raceId?: RaceId, archetypeId?: ArchetypeId, gender: 'female' | 'male' | 'any' = 'any'): string[] {
  const names = new Set<string>()
  let attempts = 0
  while (names.size < count && attempts < count * 10) {
    attempts++
    names.add(generateHeroName(raceId, archetypeId, gender))
  }
  return Array.from(names)
}

/**
 * Generates a flavorful companion name.
 */
export function generateCompanionName(raceId?: RaceId, archetypeId?: ArchetypeId, gender: 'female' | 'male' | 'any' = 'any'): string {
  return generateHeroName(raceId, archetypeId, gender)
}

