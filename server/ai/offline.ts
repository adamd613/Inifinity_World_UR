import type { DMRequest, DMResponse, Effect, RollRecord, Theme, GameState, SceneBlueprint, Attribute, SceneSpec, Entity } from '../../shared/types.js'
import { rollCheck } from '../../shared/rules.js'
import { generateScene, defaultSpec, type Difficulty } from '../../shared/sceneBuilder.js'
import { interactPuzzleNode } from '../../shared/puzzles.js'
import { attrMod } from '../../shared/dice.js'
import { canOfferRecruitment, isRecruitmentPlayerIntent } from '../../shared/recruitment.js'

function capitalize(s: string): string {
  if (!s) return ''
  return s.charAt(0).toUpperCase() + s.slice(1)
}

interface DestinationEntry {
  name: string
  desc: string
  layout: SceneSpec['layout']
  mood: SceneSpec['mood']
  size?: SceneSpec['size']
  mapShape?: SceneSpec['mapShape']
  terrainFeatures?: SceneSpec['terrainFeatures']
  props?: SceneSpec['props']
  intentionalProps?: boolean
}

const FOREST_DESTINATIONS: DestinationEntry[] = [
  { name: 'Mosswood High Ridge', desc: 'An elevated rocky ridge overlooking dense pine canopies, with moss-covered boulders and tactical high ground.', layout: 'open', mood: 'bright', size: 'medium' },
  { name: 'Whispering Brook Crossing', desc: 'A clear woodland stream meandering across the forest floor with timber bridge crossings and weeping willows.', layout: 'bridge_crossing', mood: 'dim', size: 'medium' },
  { name: 'Briarwood Crossroads', desc: 'Ancient overgrown wagon trails intersect beneath giant moss-draped oak trees and weathered directional posts.', layout: 'crossroads', mood: 'dim', size: 'large' },
  { name: 'Sunken Glade of Standing Stones', desc: 'A tranquil curved clearing cradling a crescent amphitheater of weather-worn megaliths humming with faint druidic magic.', layout: 'crescent', mood: 'misty', size: 'medium', mapShape: 'crescent' },
  { name: 'Fallen Timber Ravine', desc: 'A rugged woodland chasm divided by a rushing torrent and crossed by a defended wooden bridge.', layout: 'chasm', mood: 'dark', size: 'large' },
  { name: 'Pinecrest Overlook', desc: 'A wind-swept granite knoll rising above the tree line with commanding tactical views of the wild valley.', layout: 'open', mood: 'bright', size: 'medium' },
  { name: 'Bramblethorn Hollow', desc: 'Dense thickets and mossy boulders form winding natural corridors through the deep virgin forest.', layout: 'alleyway', mood: 'misty', size: 'medium' },
  { name: 'Old Ranger Waypost', desc: 'A quiet forest clearing with an abandoned fortified outpost, log seating, and trails leading deeper into the frontier.', layout: 'compound', mood: 'warm', size: 'medium' },
]

const SWAMP_DESTINATIONS: DestinationEntry[] = [
  { name: 'Mire of Whispers', desc: 'Twisted cypress boles emerge from murky marsh waters veiled in luminous emerald mist.', layout: 'chasm', mood: 'misty', size: 'large' },
  { name: 'Sunken Fen Ridge', desc: 'An elevated muddy ridge surrounded by bubbling sulfur pools and weeping reeds.', layout: 'open', mood: 'dark', size: 'medium' },
  { name: 'Blackwater Crossing', desc: 'A treacherous bog channel traversed by rotted wooden bridges and mossy stepping mounds.', layout: 'bridge_crossing', mood: 'misty', size: 'medium' },
]

const VOLCANO_DESTINATIONS: DestinationEntry[] = [
  { name: 'Obsidian Caldera Rim', desc: 'Razor-sharp volcanic glass ridges overlooking glowing lakes of boiling magma.', layout: 'crescent', mood: 'warm', size: 'medium', mapShape: 'crescent' },
  { name: 'Ashen Fissure Crossing', desc: 'Dense plumes of sulfuric ash drift between smoking cracks bridged over magma in the basalt earth.', layout: 'bridge_crossing', mood: 'dark', size: 'medium' },
  { name: 'Molten Basalt Cavern', desc: 'Subterranean lava tubes glowing with deep crimson luminescence and intense heat.', layout: 'cave', mood: 'warm', size: 'medium' },
  { name: 'Infernal Forge Threshold', desc: 'Ancient dwarven smithy ruins perched precariously above a roaring magma cascade.', layout: 'chamber_complex', mood: 'eerie', size: 'medium' },
  { name: 'Cinder Spire Plateau', desc: 'A jagged volcanic plateau surrounded by smoking pumice mounds and fiery vents.', layout: 'open', mood: 'warm', size: 'large' },
]

const GLACIER_DESTINATIONS: DestinationEntry[] = [
  { name: 'Frostbite Precipice', desc: 'Frigid winds sweep across razor-sharp azure ice platforms overlooking endless snow.', layout: 'chasm', mood: 'misty', size: 'medium' },
  { name: 'Glacial Rime Cavern', desc: 'Translucent blue walls of permafrost echoing with cracking ice and cold drafts.', layout: 'cave', mood: 'dim', size: 'medium' },
  { name: 'Frozen Lake Expanse', desc: 'A vast mirror of treacherous black ice bordered by frozen pinnacles and howling winds.', layout: 'open', mood: 'bright', size: 'large' },
]

const SKY_DESTINATIONS: DestinationEntry[] = [
  { name: 'Sovereign Skyship Flagship', desc: 'The polished mahogany deck and raised pilot quarterdeck of an aether-skyship soaring among sunlit cloud-banks with broadside ballistas and aeolian rotors.', layout: 'boulevard', mood: 'bright', size: 'large' },
  { name: 'Aether-Cruiser Cloud-Deck', desc: 'The flight deck of a grand flying vessel cruising high above the troposphere, flanked by wind turbines and celestial astrolabes.', layout: 'open', mood: 'bright', size: 'large' },
  { name: 'Floating Gardens of Aetheria', desc: 'Weightless marble terraces cradling luminous celestial flora above sweeping ocean clouds.', layout: 'crescent', mood: 'bright', size: 'large' },
  { name: 'Zephyr Spire Outlook', desc: 'A soaring crystalline spire rising through drifting cumulus mists, connected by glowing light bridges.', layout: 'bridge_crossing', mood: 'bright', size: 'medium' },
]

const ABYSSAL_DESTINATIONS: DestinationEntry[] = [
  { name: 'Brimstone Nether-Rift', desc: 'A terrifying chasm of churning hellfire flanked by obsidian spires and jagged blood-iron bridges.', layout: 'bridge_crossing', mood: 'warm', size: 'large' },
  { name: 'Pit Lord Desolation', desc: 'Scorched basalt chambers illuminated by roaring soul-braziers and screaming planar rifts.', layout: 'chamber_complex', mood: 'dark', size: 'medium' },
  { name: 'Demon-Gate Crucible', desc: 'A colossal crescent gate of jagged fiendish bone and cursed runestones pulsing with abyssal power.', layout: 'crescent', mood: 'eerie', size: 'large', mapShape: 'crescent' },
]

const SPACE_DESTINATIONS: DestinationEntry[] = [
  { name: 'Sovereign Star-Cruiser Bridge', desc: 'The armored starmetal battle deck and raised command bridge of a deep-space flagship cruising through swirling nebulae.', layout: 'boulevard', mood: 'dim', size: 'large' },
  { name: 'Derelict Astral Cruiser', desc: 'The battle-scarred hull of a void starship drifting through stellar dust, humming with warp cores and plasma turrets.', layout: 'chamber_complex', mood: 'eerie', size: 'large' },
  { name: 'Vanguard Dreadnought Flight Deck', desc: 'A heavily armed star-dreadnought lined with broadside plasma batteries and glowing forcefield bulwarks.', layout: 'open', mood: 'bright', size: 'large' },
]

const CELESTIAL_DESTINATIONS: DestinationEntry[] = [
  { name: 'Empyrean Solar Terrace', desc: 'Sunlit curved marble terraces bathed in golden dawnlight and guarded by solar seraphs.', layout: 'crescent', mood: 'bright', size: 'large', mapShape: 'crescent' },
  { name: 'Sanctuary of the Sun-Gems', desc: 'A consecrated celestial sanctum pulsing with warm solar currents and radiant font basins.', layout: 'cathedral', mood: 'bright', size: 'medium' },
  { name: 'Dawn-Well Colonnade', desc: 'Majestic alabaster pillars flanking the grand celestial boulevard above the clouds.', layout: 'boulevard', mood: 'bright', size: 'large' },
]

const OCEAN_DESTINATIONS: DestinationEntry[] = [
  { name: 'Sovereign Galleon Quarterdeck', desc: 'The polished timber deck of a mighty seafaring flagship rocking gently against deep azure ocean swells.', layout: 'open', mood: 'bright', size: 'large' },
  { name: 'Maelstrom Trench Overlook', desc: 'A precarious nautical vantage point overlooking a swirling ocean abyss surrounded by jagged coral reefs.', layout: 'chasm', mood: 'dim', size: 'large' },
  { name: 'Sunken Corsair Shallows', desc: 'The barnacle-encrusted ribs of a shattered pirate galleon jutting out of the churning sea spray.', layout: 'open', mood: 'misty', size: 'medium' },
]

const ISLAND_DESTINATIONS: DestinationEntry[] = [
  { name: 'Sunlit Coral Atoll', desc: 'Powdery white sands fringed by swaying coconut palms and turquoise tidal pools teeming with marine life.', layout: 'crescent', mood: 'bright', size: 'large', mapShape: 'crescent' },
  { name: 'Castaway Palm Crossing', desc: 'A secluded tropical lagoon bridged by timber walkways beside sun-bleached driftwood and coastal palms.', layout: 'bridge_crossing', mood: 'bright', size: 'medium' },
  { name: 'Lagoon of the Siren Queen', desc: 'A crystal-clear freshwater lagoon framed by flowering coastal palms and glowing coral formations.', layout: 'open', mood: 'misty', size: 'medium' },
]

const CITY_DESTINATIONS: DestinationEntry[] = [
  {
    name: 'Metro Grand Boulevard',
    desc: 'Towering glass skyscrapers stand in a crisp northern skyline overlooking a busy avenue lined with parked cars, sidewalk vendor stands, and warm streetlights.',
    layout: 'boulevard',
    mood: 'bright',
    size: 'large',
    mapShape: 'wide_boulevard',
    intentionalProps: true,
    props: [
      { type: 'skyscraper', count: 4, placement: 'row_north' },
      { type: 'city_car', count: 4, placement: 'line_ew' },
      { type: 'market_stall', count: 3, placement: 'sidewalk_row' },
      { type: 'street_light', count: 4, placement: 'curbside' },
    ],
  },
  {
    name: 'Neon Market Backstreet',
    desc: 'A narrow dogleg downtown alleyway lined with bustling street food stands, brick storefronts, and amber streetlamps.',
    layout: 'alleyway',
    mood: 'dim',
    size: 'large',
    mapShape: 'deep_corridor',
    intentionalProps: true,
    props: [
      { type: 'market_stall', count: 3, placement: 'market_row' },
      { type: 'street_light', count: 4, placement: 'curbside' },
    ],
  },
  {
    name: 'Transit Hub Compound',
    desc: 'An armored municipal transit compound surrounded by concrete jersey barriers, parked cruisers, and floodlights.',
    layout: 'compound',
    mood: 'misty',
    size: 'medium',
    intentionalProps: true,
    props: [
      { type: 'concrete_barrier', count: 4, placement: 'barricade_line' },
      { type: 'city_car', count: 3, placement: 'convoy' },
    ],
  },
]

const CYBERPUNK_DESTINATIONS: DestinationEntry[] = [
  {
    name: 'Neo-Veridia Megaboulevard',
    desc: 'Colossal corporate arcology spires tower in formation above rain-slicked neon highways, aligned hovercars, and cybernetic street kiosks.',
    layout: 'boulevard',
    mood: 'eerie',
    size: 'large',
    mapShape: 'wide_boulevard',
    intentionalProps: true,
    props: [
      { type: 'arcology_spire', count: 4, placement: 'row_north' },
      { type: 'hover_car', count: 4, placement: 'line_ew' },
      { type: 'market_stall', count: 3, placement: 'sidewalk_row' },
      { type: 'cyber_street_light', count: 4, placement: 'curbside' },
    ],
  },
  {
    name: 'Sector 9 Smuggler Alley',
    desc: 'A cramped neon-lit back alley choked with holographic kiosks, energy barriers, and elevated maintenance catwalks.',
    layout: 'alleyway',
    mood: 'dark',
    size: 'large',
    mapShape: 'deep_corridor',
    intentionalProps: true,
    props: [
      { type: 'energy_barrier', count: 3, placement: 'barricade_line' },
      { type: 'cyber_street_light', count: 4, placement: 'curbside' },
    ],
  },
  {
    name: 'Chroma-Grid Command Mainframe',
    desc: 'High-voltage plasma conduits and monolithic server mainframes surround an elevated holographic command nexus above the neon sectors.',
    layout: 'bridge_crossing',
    mood: 'eerie',
    size: 'large',
    intentionalProps: true,
    props: [
      { type: 'holo_command_table', count: 1, placement: 'center' },
      { type: 'server_mainframe', count: 4, placement: 'colonnade' },
      { type: 'energy_barrier', count: 2, placement: 'barricade_line' },
    ],
  },
]

const STEAMPUNK_DESTINATIONS: DestinationEntry[] = [
  {
    name: 'Clockwork Foundry Promenade',
    desc: 'Hissing copper steam boilers and Victorian gas lamps line a cobblestone avenue crowded with brass coal-carts and market stalls.',
    layout: 'boulevard',
    mood: 'warm',
    size: 'large',
    mapShape: 'wide_boulevard',
    intentionalProps: true,
    props: [
      { type: 'steam_boiler', count: 4, placement: 'row_north' },
      { type: 'coal_cart', count: 3, placement: 'line_ew' },
      { type: 'market_stall', count: 3, placement: 'sidewalk_row' },
      { type: 'gas_lamp', count: 4, placement: 'curbside' },
    ],
  },
  {
    name: 'Grand Airship Sky-Dock Compound',
    desc: 'Moored brass dirigibles bob beside riveted iron gantry cranes, pressurized steam manifolds, and bustling tramways.',
    layout: 'compound',
    mood: 'bright',
    size: 'large',
    intentionalProps: true,
    props: [
      { type: 'crane_gantry', count: 2, placement: 'north' },
      { type: 'airship_dock', count: 2, placement: 'flanking' },
      { type: 'blacksmith_anvil', count: 2, placement: 'edge' },
      { type: 'gas_lamp', count: 4, placement: 'curbside' },
    ],
  },
  {
    name: 'Aether-Canal Lock Bridge',
    desc: 'Twin riveted iron bridges cross a steam-shrouded industrial canal flanked by crackling aether coils.',
    layout: 'bridge_crossing',
    mood: 'warm',
    size: 'medium',
  },
]

const SANGUINE_DESTINATIONS: DestinationEntry[] = [
  {
    name: 'Crimson Masquerade Nave',
    desc: 'Dark gothic colonnades, crouching stone gargoyles, glowing ritual circles, and towering candelabras cast deep ruby shadows along the vampire court.',
    layout: 'hall',
    mood: 'dark',
    size: 'large',
    intentionalProps: true,
    props: [
      { type: 'arcane_circle', count: 1, placement: 'center' },
      { type: 'gothic_candelabra', count: 4, placement: 'colonnade' },
      { type: 'statue_gargoyle_perch', count: 2, placement: 'north' },
      { type: 'vampire_throne', count: 1, placement: 'high_ground' },
    ],
  },
  { name: 'Sanguine Crescent Rotunda', desc: 'Ebony sarcophagi ring an imposing curved crimson amphitheater bathed in eerie mist.', layout: 'crescent', mood: 'eerie', size: 'medium', mapShape: 'crescent' },
]

const CASTLE_DESTINATIONS: DestinationEntry[] = [
  {
    name: 'High Castle Sovereign Ramparts',
    desc: 'Towering stone turrets, ranged ballista emplacements, warlord siege catapults, and crimson war standards defend a multi-zone fortress compound.',
    layout: 'compound',
    mood: 'bright',
    size: 'large',
    terrainFeatures: [{ kind: 'collapsed_breach', position: 'center' }, { kind: 'sniper_nest', position: 'north' }],
    intentionalProps: true,
    props: [
      { type: 'siege_catapult', count: 2, placement: 'siege_line' },
      { type: 'ballista_turret', count: 2, placement: 'high_ground' },
      { type: 'banner_war_standard', count: 2, placement: 'flanking' },
      { type: 'treasure_hoard', count: 1, placement: 'north' },
    ],
  },
  { name: 'Castle Moat & Drawbridge', desc: 'Crenellated stone bridgeheads and heavy portcullises span the deep castle moat.', layout: 'bridge_crossing', mood: 'misty', size: 'medium' },
]

const SEWER_DESTINATIONS: DestinationEntry[] = [
  { name: 'Sunken Cistern of the Under-City', desc: 'Damp mossy brickwork, cast-iron pipe junctions, and rusted stormwater grates line a dark drainage canal crossing.', layout: 'bridge_crossing', mood: 'dark', size: 'large' },
  { name: 'Toxic Sludge Outflow Culvert', desc: 'Overflowing barrels of luminous green sludge line a winding subterranean maintenance alley.', layout: 'alleyway', mood: 'eerie', size: 'medium', mapShape: 'deep_corridor' },
]

const MOUNTAIN_DESTINATIONS: DestinationEntry[] = [
  { name: 'Frost-Crag Alpine Summit', desc: 'Howling mountain winds whip snow flurries past jagged granite peaks, snow-dusted pine trees, and ancient trail cairns.', layout: 'open', mood: 'misty', size: 'large' },
  { name: 'High Chasm Rope-Bridge', desc: 'A precarious timber and hemp suspension bridge sways between sheer mountain crags above a misty abyss.', layout: 'bridge_crossing', mood: 'bright', size: 'medium' },
]

const PLAINS_DESTINATIONS: DestinationEntry[] = [
  { name: 'Golden Windmill Farmlands', desc: 'Endless rolling amber grasslands dotted with creaking timber windmills, rolled haystacks, and rustic split-rail fences.', layout: 'open', mood: 'bright', size: 'large' },
  {
    name: 'King’s Highway Caravan Trail',
    desc: 'Wagon wheel ruts pass weathered grain silos and covered merchant wagons moving in convoy along a wide frontier highway.',
    layout: 'boulevard',
    mood: 'warm',
    size: 'large',
    intentionalProps: true,
    props: [
      { type: 'merchant_wagon', count: 3, placement: 'convoy' },
      { type: 'barricade', count: 2, placement: 'ambush_corridor' },
      { type: 'banner_war_standard', count: 2, placement: 'flanking' },
    ],
  },
]

const DESSERT_DESTINATIONS: DestinationEntry[] = [
  { name: 'Sugar-Plum Boulevard', desc: 'Whimsical waffle cone boulevards lined with giant frosted cupcakes and peppermint candy cane lampposts.', layout: 'boulevard', mood: 'bright', size: 'large' },
  { name: 'Gingerbread Crescent Plaza', desc: 'Cookie ramparts curve gracefully around an amphitheater of rainbow swirl lollipop trees.', layout: 'crescent', mood: 'warm', size: 'medium', mapShape: 'crescent' },
]

const DESERT_DESTINATIONS: DestinationEntry[] = [
  { name: 'Sunbaked Dune Oasis', desc: 'Golden undulating sand dunes and fluted sandstone columns frame a crystal oasis well beneath the desert sun.', layout: 'crescent', mood: 'bright', size: 'large', mapShape: 'crescent' },
  { name: 'Caravan Wadi Crossing', desc: 'A dry canyon ford and oasis bridge watched over by weathered sandstone cliffs and nomad tents.', layout: 'bridge_crossing', mood: 'warm', size: 'medium' },
]

function pickDiverseWildDestination(state: GameState, theme: Theme): DestinationEntry {
  const pool =
    theme === 'swamp'
      ? SWAMP_DESTINATIONS
      : theme === 'volcano'
        ? VOLCANO_DESTINATIONS
        : theme === 'glacier'
          ? GLACIER_DESTINATIONS
          : theme === 'sky'
            ? SKY_DESTINATIONS
            : theme === 'abyssal'
              ? ABYSSAL_DESTINATIONS
              : theme === 'space'
                ? SPACE_DESTINATIONS
                : theme === 'celestial'
                  ? CELESTIAL_DESTINATIONS
                  : theme === 'ocean'
                    ? OCEAN_DESTINATIONS
                    : theme === 'island'
                      ? ISLAND_DESTINATIONS
                      : theme === 'city'
                        ? CITY_DESTINATIONS
                        : theme === 'cyberpunk'
                          ? CYBERPUNK_DESTINATIONS
                          : theme === 'steampunk'
                            ? STEAMPUNK_DESTINATIONS
                            : theme === 'sanguine'
                              ? SANGUINE_DESTINATIONS
                              : theme === 'castle'
                                ? CASTLE_DESTINATIONS
                                : theme === 'sewer'
                                  ? SEWER_DESTINATIONS
                                  : theme === 'mountain'
                                    ? MOUNTAIN_DESTINATIONS
                                    : theme === 'plains'
                                      ? PLAINS_DESTINATIONS
                                      : theme === 'dessert'
                                        ? DESSERT_DESTINATIONS
                                        : theme === 'desert'
                                          ? DESERT_DESTINATIONS
                                          : FOREST_DESTINATIONS
  const visitedNames = new Set([
    ...(state.visited || []).map((v) => v.toLowerCase().trim()),
    ...Object.values(state.scenes || {}).map((s) => s.name.toLowerCase().trim()),
    (state.scene?.name || '').toLowerCase().trim(),
  ])

  const unvisited = pool.filter((d) => !visitedNames.has(d.name.toLowerCase().trim()))
  if (unvisited.length > 0) {
    return unvisited[Math.floor(Math.random() * unvisited.length)]
  }
  // If all visited, pick one and append a unique progression suffix
  const base = pool[Math.floor(Math.random() * pool.length)]
  const suffix = ['Western Reach', 'Deep Interior', 'Upper Trail', 'Eastern Shallows', 'Far Outlook'][
    Math.floor(Math.random() * 5)
  ]
  return {
    ...base,
    name: `${base.name} - ${suffix}`,
  }
}

function findRetainedScene(state: GameState, query: string): SceneBlueprint | undefined {
  if (!state.scenes) return undefined
  const q = query.toLowerCase().trim()
  const curId = state.scene?.id
  const curName = state.scene?.name?.toLowerCase().trim()

  const allScenes: SceneBlueprint[] = Object.values(state.scenes).filter(
    (s): s is SceneBlueprint => !!s && s.id !== curId && s.name.toLowerCase().trim() !== curName
  )
  if (allScenes.length === 0) return undefined

  // 1. Direct key match (e.g. state.scenes[q])
  if (state.scenes[q] && state.scenes[q].id !== curId) {
    return state.scenes[q]
  }

  // 2. Explicit request for starting area / origin
  const wantsStarting = /\b(start|starting|origin|beginning|first)\b/i.test(q)
  if (wantsStarting) {
    const startingName = state.visited?.[0]?.toLowerCase().trim()
    if (startingName) {
      const match = allScenes.find((s) => s.name.toLowerCase().trim() === startingName)
      if (match) return match
    }
    if (allScenes[0]) return allScenes[0]
  }

  // 3. Exact scene name containment
  for (const s of allScenes) {
    const sName = s.name.toLowerCase().trim()
    if (q.includes(sName) || sName.includes(q)) {
      return s
    }
  }

  // 4. Mention of theme or prominent keywords of retained scenes
  // e.g. "tavern", "crypt", "catacombs", "ruins", "forest", "cavern", "temple", "village", "swamp", "volcano", "glacier", "astral"
  for (const s of allScenes) {
    if (s.theme && q.includes(s.theme.toLowerCase())) {
      return s
    }
    const tokens = s.name.toLowerCase().split(/\s+/)
    for (const t of tokens) {
      if (t.length > 3 && q.includes(t)) {
        return s
      }
    }
  }

  // 5. General "go back" / "head back" / "return" with no specific name
  const isGenericBack = /\b(go back|head back|turn back|retreat back|return|back)\b/i.test(q)
  if (isGenericBack) {
    if (state.visited && state.visited.length > 1) {
      const prevName = state.visited[state.visited.length - 2]?.toLowerCase().trim()
      if (prevName) {
        const match = allScenes.find((s) => s.name.toLowerCase().trim() === prevName)
        if (match) return match
      }
    }
    if (allScenes[0]) return allScenes[0]
  }

  return undefined
}

export function askOfflineDM(req: DMRequest): DMResponse {
  const actor = req.state.entities[req.actorId] || Object.values(req.state.entities)[0]
  const effects: Effect[] = []
  const rolls: RollRecord[] = []
  let narration = ''

  const rawMsg = req.message || ''
  const msg = rawMsg.toLowerCase().trim()

  // 1. SCENE START / INITIAL NARRATION
  if (req.kind === 'start') {
    const sceneTheme = req.state.scene?.theme || 'ruins'
    const sceneName = req.state.scene?.name || 'Unknown Vault'

    if (sceneTheme === 'tavern') {
      narration = `Warm firelight flickers across dark oak tables. You and your party stand within the lively atmosphere of **${sceneName}**.\n\n${req.state.premise}\n\nFriendly patrons chat near the roaring hearth, and the barkeep nods toward you from the bar counter. What will you do?`
    } else if (sceneTheme === 'forest') {
      narration = `Dappled sunlight filters down through the whispering pine canopy of **${sceneName}**.\n\n${req.state.premise}\n\nA gentle woodland breeze stirs the fern thickets around your trail camp. What will you do?`
    } else if (sceneTheme === 'village') {
      narration = `The crisp morning air carries the scent of woodsmoke and fresh bread across **${sceneName}**.\n\n${req.state.premise}\n\nTownsfolk and merchants go about their morning business around the central well. What will you do?`
    } else if (sceneTheme === 'crypt') {
      narration = `Cold subterranean air chills you to the bone as you enter **${sceneName}**.\n\n${req.state.premise}\n\nAncient stone sarcophagi and weathered runic seals line the gloomy corridors. What will you do?`
    } else if (sceneTheme === 'cavern') {
      narration = `Luminous azure crystal clusters cast a gentle radiance across the moist stone walls of **${sceneName}**.\n\n${req.state.premise}\n\nWater drips rhythmically into distant subterranean pools. What will you do?`
    } else if (sceneTheme === 'temple') {
      narration = `Towering alabaster pillars rise into vaulted heights within **${sceneName}**.\n\n${req.state.premise}\n\nGolden sunbeams illuminate a sacred dais etched with celestial scripture. What will you do?`
    } else if (sceneTheme === 'swamp') {
      narration = `Thick, luminous mist clings to the murky waters and moss-draped cypress trees of **${sceneName}**.\n\n${req.state.premise}\n\nThe eerie hum of wetlands life echoes through the twilight. What will you do?`
    } else if (sceneTheme === 'volcano') {
      narration = `Heat radiates from jagged obsidian platforms suspended above slow-churning magma within **${sceneName}**.\n\n${req.state.premise}\n\nEmbers drift lazily across the scorched cavern. What will you do?`
    } else if (sceneTheme === 'glacier') {
      narration = `Biting polar winds sweep across the translucent sapphire ice ridges of **${sceneName}**.\n\n${req.state.premise}\n\nSnow crests shimmer under the pale northern lights. What will you do?`
    } else if (sceneTheme === 'astral') {
      narration = `Weightless cosmic monoliths float upon iridescent astral currents within **${sceneName}**.\n\n${req.state.premise}\n\nPlanar rifts and nebulae shimmer silently across the infinite void. What will you do?`
    } else if (sceneTheme === 'sky') {
      narration = `Golden sunlight and brisk tropospheric winds sweep across the floating terraces of **${sceneName}**.\n\n${req.state.premise}\n\nDrifting cloud islands and marble bridges span the infinite azure below. What will you do?`
    } else if (sceneTheme === 'abyssal') {
      narration = `Sulfuric heat and echoes of tormented souls rise from the boiling magma rifts of **${sceneName}**.\n\n${req.state.premise}\n\nObsidian pillars and blood-red runes thrum with chaotic fiendish power. What will you do?`
    } else if (sceneTheme === 'space') {
      narration = `A silent cosmic expanse unfolds before you upon the zero-gravity expanse of **${sceneName}**.\n\n${req.state.premise}\n\nIridescent nebulae and brilliant constellations illuminate the starmetal plating underfoot. What will you do?`
    } else if (sceneTheme === 'city') {
      narration = `Sodium streetlights and high-rise windows gleam above the rain-slicked asphalt of **${sceneName}**.\n\n${req.state.premise}\n\nTraffic signals hum at the intersection while parked vehicles and concrete sidewalks frame the urban plaza. What will you do?`
    } else if (sceneTheme === 'cyberpunk') {
      narration = `Towering holographic billboards and neon arcology spires cast electric cyan and magenta reflections across **${sceneName}**.\n\n${req.state.premise}\n\nAnti-gravity hovercars hum along mag-lev lanes as plasma street pylons illuminate the cybernetic promenade. What will you do?`
    } else if (sceneTheme === 'steampunk') {
      narration = `Billowing plumes of white steam and warm amber gaslight wash over the riveted brass walkways and Victorian cobblestones of **${sceneName}**.\n\n${req.state.premise}\n\nCopper boilers hiss rhythmically beside spinning clockwork gears and crackling aether coils. What will you do?`
    } else if (sceneTheme === 'sanguine') {
      narration = `Crimson mist curls between dark gothic spires and ebony coffins within **${sceneName}**.\n\n${req.state.premise}\n\nBubbling blood fountains and flickering candelabras bathe the vampire court in eerie ruby light. What will you do?`
    } else if (sceneTheme === 'castle') {
      narration = `Towering stone battlements and crenellated turrets frame the sovereign court of **${sceneName}**.\n\n${req.state.premise}\n\nSuits of plate armor and heraldic banners flank the royal throne dais. What will you do?`
    } else if (sceneTheme === 'sewer') {
      narration = `Damp, mossy brickwork and rusted iron valves echo with the gurgle of wastewater in **${sceneName}**.\n\n${req.state.premise}\n\nGreen toxic sludge trickles past drainage grates and service ladders into dark cisterns. What will you do?`
    } else if (sceneTheme === 'mountain') {
      narration = `Howling alpine gales whip snow flurries across the jagged granite crags of **${sceneName}**.\n\n${req.state.premise}\n\nSnow-dusted pine trees and ancient trail cairns guard the swaying rope bridges above the abyss. What will you do?`
    } else if (sceneTheme === 'plains') {
      narration = `Sunlight ripples across the endless golden wheat fields and prairie grasses of **${sceneName}**.\n\n${req.state.premise}\n\nCreaking timber windmills and rustic split-rail fences stand beneath the vast blue sky. What will you do?`
    } else if (sceneTheme === 'dessert') {
      narration = `A delightful sugary wonderland spreads out across **${sceneName}**!\n\n${req.state.premise}\n\nWaffle cone paths, giant cupcakes, and peppermint candy canes sparkle around pink frosting fountains. What will you do?`
    } else if (sceneTheme === 'desert') {
      narration = `Blistering heat shimmers over wind-sculpted sand dunes and sandstone pillars in **${sceneName}**.\n\n${req.state.premise}\n\nTowering saguaro cacti watch over a hidden oasis well and nomadic silk pavilions. What will you do?`
    } else {
      narration = `The torchlight flickers across ancient stonework. Your party stands at the edge of the **${sceneName}**.\n\n${req.state.premise}\n\nBefore you lies the chamber. What will you do?`
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 2. DIRECT INTERACTABLE CLICK / TRIGGER
  if (req.kind === 'interact') {
    // Check if interacting/speaking with an NPC
    const deadNpc = Object.values(req.state.entities).find(
      (e) => (e.faction === 'npc' || (e as any).isNpc) && e.hp <= 0 && msg.includes(e.name.toLowerCase())
    )
    if (deadNpc) {
      narration = `**${actor.name}** looks toward **${deadNpc.name}**, but only their lifeless, blood-stained form lies upon the ground. They are dead, and will speak no more.`
      return { narration, effects, rolls, provider: 'gemini' }
    }

    const livingNpcs = Object.values(req.state.entities).filter((e) => e.faction === 'npc' && e.hp > 0)
    const targetNpc = livingNpcs.find((n) => msg.includes(n.name.toLowerCase()))
    if (targetNpc) {
      const rolePart = targetNpc.role ? ` (${targetNpc.role})` : ''
      const recCheck = canOfferRecruitment(req.state, targetNpc)
      let recruitOpt = ''
      if (recCheck.eligible && recCheck.proactiveOffer) {
        if (recCheck.narrativeTrigger === 'threat_survival') {
          recruitOpt = `\n* **[Recruit Party Member]** *"You don't have to face these horrors alone. Come with us."*`
        } else if (recCheck.narrativeTrigger === 'helped_out') {
          recruitOpt = `\n* **[Recruit Party Member]** *"You've seen what we can do together. Join our company on the road."*`
        } else {
          recruitOpt = `\n* **[Recruit Party Member]** *"Our fellowship could use your blade on the road. Will you join us?"*`
        }
      }
      narration = `**${targetNpc.name}**${rolePart} turns to face **${actor.name}**.\n\n*"${targetNpc.dialogue || 'Keep your wits about you, traveler.'}"*\n\n***\n\n### What do you do?\n* **[Persuasion DC 12]** *"We could use your guidance on the road."*\n* **[Insight DC 11]** *Observe their demeanor and intentions.*${recruitOpt}`
      return { narration, effects, rolls, provider: 'gemini' }
    }
    const it = req.state.scene?.interactables.find((i) => i.id === req.message || i.name.toLowerCase().includes(msg))
    if (it) {
      if (it.type === 'chest' && it.state === 'locked' && it.puzzleId) {
        const lockPuzzle = req.state.scene?.puzzles?.find((p) => p.id === it.puzzleId)
        narration = `🔒 **Sealed Reliquary:** Heavy wards bind the **${it.name}** shut. ${lockPuzzle ? `Unravel **${lockPuzzle.title}** nearby to release the clasp.` : 'The chamber mechanism must be solved first.'}`
      } else if (it.type === 'chest') {
        effects.push({ type: 'interactable_state', interactableId: it.id, state: 'open' })
        effects.push({ type: 'give_item', item: { name: 'Vial of Quick-Silver', quantity: 1, kind: 'potion', description: 'Restores 10 HP and grants +2 Agility.' } })
        effects.push({ type: 'give_gold', amount: 35, reason: 'Chest Loot' })
        effects.push({ type: 'award_xp', amount: 50 })
        narration = `You pry open the **${it.name}**. Inside, nestled on rotted velvet, you find a shimmering potion vial and a pouch of 35 gleaming gold coins! (+50 XP, +35 GP)`
      } else {
        let handledByPuzzle = false
        if (req.state.scene) {
          const origScene = req.state.scene
          const simScene: SceneBlueprint = {
            ...origScene,
            interactables: (origScene.interactables || []).map((x) => ({ ...x })),
            exits: (origScene.exits || []).map((e) => ({ ...e })),
            obstacles: (origScene.obstacles || []).map((o) => ({ ...o })),
            surfaces: (origScene.surfaces || []).map((s) => ({ ...s })),
            puzzles: (origScene.puzzles || []).map((p) => ({
              ...p,
              clues: (p.clues || []).map((c) => ({ ...c })),
              hintLadder: [...(p.hintLadder || ['', '', ''])] as [string, string, string],
              rewards: (p.rewards || []).map((r) => ({ ...r })),
              nodeIds: [...(p.nodeIds || [])],
              expectedOrder: p.expectedOrder ? [...p.expectedOrder] : undefined,
              enteredOrder: p.enteredOrder ? [...p.enteredOrder] : undefined,
            })),
          }
          const puzRes = interactPuzzleNode(simScene, Object.values(req.state.entities), actor, it.id, req.state.inventory)
          if (puzRes.handled) {
            handledByPuzzle = true
            for (const afterIt of simScene.interactables) {
              const beforeIt = origScene.interactables.find((x) => x.id === afterIt.id)
              if (
                !beforeIt ||
                beforeIt.state !== afterIt.state ||
                beforeIt.hidden !== afterIt.hidden ||
                beforeIt.rot !== afterIt.rot ||
                beforeIt.value !== afterIt.value ||
                beforeIt.x !== afterIt.x ||
                beforeIt.z !== afterIt.z
              ) {
                effects.push({
                  type: 'interactable_state',
                  interactableId: afterIt.id,
                  state: afterIt.state,
                  hidden: afterIt.hidden,
                  rot: afterIt.rot,
                  value: afterIt.value,
                  x: afterIt.x,
                  z: afterIt.z,
                })
              }
            }
            if (puzRes.consumedItemName) {
              effects.push({ type: 'remove_item', itemName: puzRes.consumedItemName, quantity: 1 })
            }
            if (it.type === 'sluice_valve' && puzRes.changed) {
              const updatedValve = simScene.interactables.find((x) => x.id === it.id)
              const drained = updatedValve?.state === 'open' || updatedValve?.state === 'active'
              effects.push({
                type: 'modify_terrain',
                action: drained ? 'drain_surface' : 'flood_surface',
                interactableId: it.id,
                x: it.x,
                z: it.z,
                surface: 'water',
                radius: 6,
              })
            }
            for (const afterPuz of simScene.puzzles || []) {
              const beforePuz = (origScene.puzzles || []).find((p) => p.id === afterPuz.id)
              afterPuz.clues.forEach((c, idx) => {
                if (c.revealed && !beforePuz?.clues[idx]?.revealed) {
                  effects.push({ type: 'puzzle_update', puzzleId: afterPuz.id, revealClueIndex: idx })
                }
              })
              const solvedNow = puzRes.evaluation?.solvedIds.includes(afterPuz.id) ?? false
              const orderChanged =
                JSON.stringify(afterPuz.enteredOrder || []) !== JSON.stringify(beforePuz?.enteredOrder || [])
              if (beforePuz && (beforePuz.status !== afterPuz.status || solvedNow || orderChanged)) {
                effects.push({
                  type: 'puzzle_update',
                  puzzleId: afterPuz.id,
                  status: afterPuz.status,
                  enteredOrder: orderChanged ? [...(afterPuz.enteredOrder || [])] : undefined,
                  awardRewards: solvedNow,
                })
              }
            }
            for (const unlockedEx of puzRes.evaluation?.unlockedExits || []) {
              effects.push({ type: 'unlock_exit', exitIdOrLabel: unlockedEx, locked: false })
            }
            const extraSolved = puzRes.evaluation?.messages?.length ? `\n\n${puzRes.evaluation.messages.join('\n')}` : ''
            narration = `${puzRes.message || `**${actor.name}** adjusts **${it.name}**.`}${extraSolved}`
          }
        }
        if (!handledByPuzzle) {
          if (it.type === 'altar') {
            narration = `**${actor.name}** approaches and examines the **${it.name}**.\n\nCold bone-white ash coats the heavy stone surface, dusted over ancient carved sigils. Beneath the font, you spot faint embers glowing with dormant power. A mysterious warmth courses through your veins as you touch the stone, clearing the fog in your thoughts.\n\n***\n\n### What do you do?\n* **[Freeform Action]** *Sift through the ash or search the altar for hidden mechanisms.*\n* **[Arcana / Intellect DC 12]** *Study the dormant runic sigils beneath the ash.*\n* **[Awareness / Perception DC 11]** *Scan the chamber for lurking sentinels.*`
            effects.push({ type: 'heal', targetId: actor.id, amount: 6 })
            effects.push({ type: 'award_xp', amount: 25 })
          } else if (it.type === 'campfire' || it.type === 'brazier') {
            narration = `The burning coals crackle with dry heat, casting dancing shadows against the stone walls.`
          } else {
            narration = `You inspect the **${it.name}**. ${it.description}`
          }
        }
      }
    } else {
      narration = `You carefully examine your surroundings.`
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 1b. Progressive Puzzle Hints & Clue Reading (two-way synchronized DM guidance)
  const scenePuzzles = req.state.scene?.puzzles || []
  if (scenePuzzles.length > 0 && req.kind === 'action') {
    const wantsHint = /\b(hint|clue|riddle|stuck|how\s+do\s+i\s+(?:solve|open|unlock)|help\s+(?:me\s+)?solve)\b/i.test(msg)
    if (wantsHint) {
      const targetPuzzle =
        scenePuzzles.find((p) => msg.includes(p.title.toLowerCase()) && p.status !== 'solved') ||
        scenePuzzles.find((p) => p.status !== 'solved')
      if (!targetPuzzle) {
        return {
          narration: `Every mechanism in this chamber has already been unlocked and resolved. The way onward stands clear!`,
          effects: [],
          rolls: [],
          provider: 'gemini',
        }
      }
      const nextTier = Math.min(3, (targetPuzzle.hintTierUsed || 0) + 1) as 1 | 2 | 3
      const tierLabel = nextTier === 1 ? 'Subtle Tell' : nextTier === 2 ? 'Mechanical Clues' : 'Direct Guidance'
      const hintLine = targetPuzzle.hintLadder[nextTier - 1] || targetPuzzle.summaryForDM
      effects.push({ type: 'puzzle_update', puzzleId: targetPuzzle.id, hintTierUsed: nextTier })
      const unrevealedClueIdx = targetPuzzle.clues.findIndex((c) => !c.revealed)
      if (nextTier >= 2 && unrevealedClueIdx >= 0) {
        effects.push({ type: 'puzzle_update', puzzleId: targetPuzzle.id, revealClueIndex: unrevealedClueIdx })
      }
      const followUp =
        nextTier < 3
          ? `\n\n* **[Arcana / Intellect DC ${10 + nextTier * 2}]** *Examine the fixtures around **${targetPuzzle.title}** closely.*`
          : ''
      return {
        narration: `🧭 **Dungeon Master Guidance — ${targetPuzzle.title}** (*Tier ${nextTier}/3: ${tierLabel}*)\n\n${hintLine}${followUp}`,
        effects,
        rolls,
        provider: 'gemini',
      }
    }

    if (/\b(read|inspect|examine|decipher|study)\b/i.test(msg)) {
      for (const puz of scenePuzzles) {
        const clueIdx = puz.clues.findIndex((c) => {
          const src = c.sourceInteractableId
            ? req.state.scene?.interactables.find((x) => x.id === c.sourceInteractableId)?.name.toLowerCase()
            : undefined
          return (src && msg.includes(src)) || /\b(pedestal|inscription|carving|plaque|clue|etching)\b/i.test(msg)
        })
        if (clueIdx >= 0) {
          const clue = puz.clues[clueIdx]
          if (!clue.revealed) {
            effects.push({ type: 'puzzle_update', puzzleId: puz.id, revealClueIndex: clueIdx })
          }
          return {
            narration: `📜 **Discovered Clue (${puz.title}):**\n\n*"${clue.text}"*`,
            effects,
            rolls,
            provider: 'gemini',
          }
        }
      }
    }
  }

  // 2.5 RECRUITMENT INTENT
  const isRecruitmentIntent = isRecruitmentPlayerIntent(req.message || '')

  if (isRecruitmentIntent) {
    const livingNpcs = Object.values(req.state.entities).filter((e) => e.faction === 'npc' && e.hp > 0)
    const targetNpc =
      livingNpcs.find((n) => {
        const cleanN = n.name.toLowerCase().trim()
        if (msg.includes(cleanN)) return true
        return cleanN
          .split(/\s+/)
          .some((tok) => tok.length >= 3 && new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(msg))
      }) || livingNpcs[0]

    if (targetNpc) {
      const recCheck = canOfferRecruitment(req.state, targetNpc, { playerInitiated: true })
      if (recCheck.eligible) {
        effects.push({
          type: 'recruit_npc',
          npcId: targetNpc.id,
          npcName: targetNpc.name,
        })
        if (req.state.partyIds.length < 4) {
          narration = `**${targetNpc.name}** grasps ${actor.name}'s forearm in a firm warrior's salute! *"My blade and purpose are sworn to your cause. Let us see what lies ahead!"*\n\n🎉 **${targetNpc.name}** has joined your active party! (${req.state.partyIds.length + 1}/4 active heroes)`
        } else {
          narration = `**${targetNpc.name}** nods with deep respect. *"With your frontline currently full, I shall march to your Campfire Haven and tend the embers until you call upon my steel!"*\n\n🏕️ **${targetNpc.name}** has journeyed to your Camp Haven!`
        }
      } else {
        narration = `**${targetNpc.name}** smiles gently and shakes their head. *"I am honored by your offer, ${actor.name}, but I cannot leave: ${recCheck.reason}"*`
      }
      return { narration, effects, rolls, provider: 'gemini' }
    }
  }

  // 3. TRAVEL / LEAVING / SCENE TRANSITION INTENT
  const isSpeech = /\b(speak|talk|converse|ask|say|chat)\b/i.test(msg)
  const isTravelIntent =
    !isSpeech && (
      req.kind === 'travel' ||
      /\b(leave|leaver|leaving|exit|exiting|depart|departing|escape|flee|fleeing|retreat|head out|head to|go to|enter|travel|journey|walk out|walk to|move on|search for|look for|find a|find the|seek|next room|next area|next scene|proceed|pass through|return|go back|head back|walk back|back to|starting area|starting realm|starting hub|venture|deeper|explore|hike|march|onward|cross|continue into)\b/i.test(msg) ||
      msg.includes('leave') ||
      msg.includes('exit') ||
      /\b(return|back)\b/i.test(msg) ||
      ((msg.includes('tavern') || msg.includes('inn') || msg.includes('village') || msg.includes('forest') || msg.includes('camp') || msg.includes('crypt') || msg.includes('ruins') || msg.includes('wild') || msg.includes('wood') || msg.includes('trail') || msg.includes('path') || msg.includes('volcan') || msg.includes('vulcan') || msg.includes('lava') || msg.includes('magma') || msg.includes('glacier') || msg.includes('ice') || msg.includes('swamp') || msg.includes('cave') || msg.includes('cavern') || msg.includes('temple') || msg.includes('sky') || msg.includes('cloud') || msg.includes('floating') || msg.includes('abyss') || msg.includes('demon') || msg.includes('nether') || msg.includes('space') || msg.includes('star') || msg.includes('galaxy') || msg.includes('nebula') || msg.includes('orbit')) &&
        (msg.includes('go') || msg.includes('search') || msg.includes('head') || msg.includes('find') || msg.includes('seek') || msg.includes('to') || msg.includes('back') || msg.includes('venture') || msg.includes('deeper') || msg.includes('into') || msg.includes('explore')))
    )

  if (isTravelIntent) {
    const retainedMatch = findRetainedScene(req.state, rawMsg)

    if (req.state?.combat?.active) {
      // D&D 5e Combat Escape: Agility DC 12 Check with tactical consequences!
      const roll = rollCheck(actor, 'agility', 12, 'Combat Escape Check')
      rolls.push(roll)

      if (roll.success) {
        let destScene: SceneBlueprint
        if (retainedMatch) {
          destScene = retainedMatch
        } else {
          let nextTheme: Theme = 'ruins'
          let destName = 'Subterranean Corridor'
          let destDesc = 'A winding passageway safely beyond the reach of pursuing foes.'
          let destLayout: SceneSpec['layout'] | undefined
          let destMood: SceneSpec['mood'] | undefined
          let destSize: SceneSpec['size'] | undefined
          let destMapShape: SceneSpec['mapShape'] | undefined
          let destProps: SceneSpec['props'] | undefined
          let destIntentionalProps: boolean | undefined
          let destTerrainFeatures: SceneSpec['terrainFeatures'] | undefined
          const pickWild = (t: Theme) => {
            const wildDest = pickDiverseWildDestination(req.state, t)
            nextTheme = t
            destName = wildDest.name
            destDesc = wildDest.desc
            destLayout = wildDest.layout
            destMood = wildDest.mood
            destSize = wildDest.size
            destMapShape = wildDest.mapShape
            destProps = wildDest.props
            destIntentionalProps = wildDest.intentionalProps
            destTerrainFeatures = wildDest.terrainFeatures
          }

          if (msg.includes('tavern') || msg.includes('inn')) {
            nextTheme = 'tavern'
            destName = "The Hearth & Tankard Tavern"
            destDesc = 'A warm roadside sanctuary with a crackling fire and safe shelter.'
          } else if (msg.includes('forest') || msg.includes('woods') || msg.includes('wild')) {
            pickWild('forest')
          } else if (msg.includes('village') || msg.includes('town')) {
            nextTheme = 'village'
            destName = 'Oakhaven Square'
            destDesc = 'A welcoming village commons surrounded by timber cottages.'
          } else if (msg.includes('volcan') || msg.includes('vulcan') || msg.includes('lava') || msg.includes('magma') || msg.includes('caldera')) {
            pickWild('volcano')
          } else if (msg.includes('glacier') || msg.includes('ice') || msg.includes('snow') || msg.includes('frost')) {
            pickWild('glacier')
          } else if (msg.includes('sky') || msg.includes('cloud') || msg.includes('floating')) {
            pickWild('sky')
          } else if (msg.includes('abyss') || msg.includes('demon') || msg.includes('nether') || msg.includes('hell')) {
            pickWild('abyssal')
          } else if (msg.includes('space') || msg.includes('star') || msg.includes('cosmic') || msg.includes('nebula')) {
            pickWild('space')
          } else {
            const curTheme = req.state.scene?.theme || 'ruins'
            if (curTheme === 'crypt') nextTheme = 'ruins'
            else if (curTheme === 'ruins') nextTheme = 'forest'
            else if (curTheme === 'cavern') nextTheme = 'crypt'
            else nextTheme = 'cavern'
            destName = `${capitalize(nextTheme)} Threshold`
            if (nextTheme === 'forest') {
              pickWild('forest')
            }
          }

          const partyEntities = (req.state.partyIds || []).map((pid: string) => req.state.entities?.[pid]).filter((e): e is Entity => Boolean(e))
          const partyLevel = partyEntities.length > 0 ? Math.max(...partyEntities.map((e: Entity) => e.level || 1)) : 1
          const seed = `${destName}_${Date.now()}_${Math.floor(Math.random() * 1e5)}`
          const escapeDiff: Difficulty = partyLevel >= 5 ? 'medium' : 'light'
          const newSpec = defaultSpec(nextTheme, destName, destDesc, escapeDiff, partyLevel, seed)
          if (destLayout) newSpec.layout = destLayout
          if (destMood) newSpec.mood = destMood
          if (destSize) newSpec.size = destSize
          if (destMapShape) newSpec.mapShape = destMapShape
          if (destTerrainFeatures) newSpec.terrainFeatures = destTerrainFeatures
          if (destProps) newSpec.props = destProps
          if (destIntentionalProps !== undefined) newSpec.intentionalProps = destIntentionalProps
          destScene = generateScene(newSpec)
        }

        effects.push({ type: 'end_combat' })
        effects.push({ type: 'new_scene', scene: destScene })
        effects.push({ type: 'award_xp', amount: 35 })
        narration = `🏃 **Daring Combat Escape!** [Agility Check: ${roll.total} vs DC 12 - SUCCESS!]\n\nWith swift reflexes, **${actor.name}** ducks beneath an incoming blow, signals the retreat, and the party breaks through enemy lines into the **${destScene.name}**! You successfully disengage and evade the hostiles. (+35 XP)`
      } else {
        const enemy = Object.values(req.state.entities).find((e) => e.faction === 'enemy' && e.hp > 0)
        const oppDmg = Math.floor(Math.random() * 4) + 3
        const foeName = enemy ? enemy.name : 'A hostile foe'
        effects.push({ type: 'damage', targetId: actor.id, amount: oppDmg, damageType: 'piercing' })
        narration = `🏃 **Escape Blocked!** [Agility Check: ${roll.total} vs DC 12 - FAILED!]\n\n**${actor.name}** scrambles toward the exit, but **${foeName}** anticipates the retreat! The foe lunges into the doorway with an opportunity strike for ${oppDmg} piercing damage, cutting off the escape! Hostiles have you surrounded — you cannot leave while actively engaged in combat!`
      }
    } else {
      // Out of combat: Free exploration travel / departure
      const curTheme = req.state.scene?.theme || 'ruins'
      const curSceneName = req.state.scene?.name || 'the area'

      // Locked Exit Guardrail: block sealed forward exits unless retreating to an unlocked return route
      const sceneExits = req.state.scene?.exits || []
      const explicitExit = sceneExits.find((e) => {
        const lbl = e.label.toLowerCase()
        return msg.includes(lbl) || msg.includes(e.id.toLowerCase()) || msg.includes(e.leadsTo.toLowerCase())
      })
      const isRetreating = /\b(back|came\s+from|retreat|previous|entrance|return|camp)\b/i.test(msg)
      const forwardExits = sceneExits.filter((e) => !/\b(back|came|retreat|previous|entrance|camp)\b/i.test(e.label))
      const candidateExits = forwardExits.length > 0 ? forwardExits : sceneExits
      const blockedExit = explicitExit?.locked
        ? explicitExit
        : !retainedMatch && !isRetreating && candidateExits.length > 0 && candidateExits.every((e) => e.locked)
        ? candidateExits[0]
        : undefined
      if (blockedExit) {
        const linkedPuzzle = blockedExit.unlockedByPuzzleId
          ? req.state.scene?.puzzles?.find((p) => p.id === blockedExit.unlockedByPuzzleId)
          : undefined
        const reason = blockedExit.lockReason || 'An ancient seal binds the threshold shut.'
        const puzzleInfo = linkedPuzzle
          ? `\n\n*Mystery:* **${linkedPuzzle.title}** (*${linkedPuzzle.status}*). Inspect the runes, plates, or fixtures nearby—or ask the DM for a hint.`
          : ''
        return {
          narration: `🔒 **The way forward is sealed!**\n\n${reason} **${blockedExit.label}** will not open until its mechanism is resolved.${puzzleInfo}`,
          effects: [],
          rolls: [],
          provider: 'gemini',
        }
      }

      if (retainedMatch) {
        effects.push({ type: 'new_scene', scene: retainedMatch })
        narration = `🚶 **Returning to Known Grounds...**\n\nTracing your steps back, **${actor.name}** and the party make their way back to **${retainedMatch.name}**! The chamber remains just as you left it.\n\n${retainedMatch.description}\n\nWhat would you like to do?`
      } else {
        let nextTheme: Theme = 'forest'
        let destName = 'Verdant Forest Trail'
        let destDesc = 'A quiet pathway through whispering pines and dappled sunlight.'
        let destLayout: SceneSpec['layout'] | undefined
        let destMood: SceneSpec['mood'] | undefined
        let destSize: SceneSpec['size'] | undefined
        let destMapShape: SceneSpec['mapShape'] | undefined
        let destProps: SceneSpec['props'] | undefined
        let destIntentionalProps: boolean | undefined
        let destTerrainFeatures: SceneSpec['terrainFeatures'] | undefined
        const pickWild = (t: Theme) => {
          const wildDest = pickDiverseWildDestination(req.state, t)
          nextTheme = t
          destName = wildDest.name
          destDesc = wildDest.desc
          destLayout = wildDest.layout
          destMood = wildDest.mood
          destSize = wildDest.size
          destMapShape = wildDest.mapShape
          destProps = wildDest.props
          destIntentionalProps = wildDest.intentionalProps
          destTerrainFeatures = wildDest.terrainFeatures
        }

        if (msg.includes('uncharted realm') || msg.includes('architect')) {
          const realmDesc = rawMsg.replace(/.*(?:uncharted realm|architect)[:\s]*/i, '').trim()
          if (msg.includes('sky') || msg.includes('citadel') || msg.includes('cloud') || msg.includes('floating') || msg.includes('garden')) {
            nextTheme = 'sky'
            destName = realmDesc ? capitalize(realmDesc.slice(0, 36)) : 'Floating Gardens of Aetheria'
            destDesc = realmDesc || 'A celestial sanctuary of alabaster terraces, marble bridges, and blooming cloud flora.'
          } else if (msg.includes('abyss') || msg.includes('demon') || msg.includes('nether') || msg.includes('hell') || msg.includes('fiend')) {
            nextTheme = 'abyssal'
            destName = realmDesc ? capitalize(realmDesc.slice(0, 36)) : 'Abyssal Nether-Chasm'
            destDesc = realmDesc || 'Jagged obsidian spires overlooking endless rifts of boiling hellfire and soul-chains.'
          } else if (msg.includes('celestial') || msg.includes('seraph') || msg.includes('elysium') || msg.includes('solar court') || msg.includes('empyrean')) {
            nextTheme = 'celestial'
            destName = realmDesc ? capitalize(realmDesc.slice(0, 36)) : 'Empyrean Solar Court'
            destDesc = realmDesc || 'A sunlit celestial court of marble colonnades and divine solar fonts.'
          } else if (msg.includes('space') || msg.includes('star') || msg.includes('cosmic') || msg.includes('galaxy') || msg.includes('orbit')) {
            nextTheme = 'space'
            destName = realmDesc ? capitalize(realmDesc.slice(0, 36)) : 'Deep Space Orbital Expanse'
            destDesc = realmDesc || 'A zero-gravity asteroid platform suspended amongst glowing starfields and nebulae.'
          } else if (msg.includes('grotto') || msg.includes('sunken') || msg.includes('sea') || msg.includes('cove')) {
            nextTheme = 'cavern'
            destName = 'Sunken Coral Grotto'
            destDesc = realmDesc || 'An ancient submerged cavern with bioluminescent sea flora and forgotten shipwrecks.'
          } else if (msg.includes('spider') || msg.includes('web') || msg.includes('dread')) {
            nextTheme = 'crypt'
            destName = "Weaver's Dread Lair"
            destDesc = realmDesc || 'Ancient stone halls draped in silken webs and glittering chitinous husks.'
          } else if (msg.includes('arena') || msg.includes('colosseum')) {
            nextTheme = 'ruins'
            destName = 'Sandstone Colosseum Arena'
            destDesc = realmDesc || 'A sun-scorched circular arena bounded by spiked iron grates and crumbling tiers.'
          } else {
            nextTheme = 'ruins'
            destName = realmDesc.slice(0, 30) ? capitalize(realmDesc.slice(0, 30)) : 'Uncharted Frontier'
            destDesc = realmDesc || 'An uncharted realm architected from your party daring exploration.'
          }
        } else if (msg.includes('tavern') || msg.includes('inn') || msg.includes('pub') || msg.includes('ale') || msg.includes('drink')) {
          nextTheme = 'tavern'
          destName = 'The Hearth & Tankard Tavern'
          destDesc = 'A lively timber tavern warm with golden firelight, spiced stew, and road-weary travelers.'
        } else if (msg.includes('steampunk') || msg.includes('clockwork') || msg.includes('brass') || msg.includes('airship') || msg.includes('boiler') || msg.includes('steam')) {
          pickWild('steampunk')
        } else if (msg.includes('sanguine') || msg.includes('vampire') || msg.includes('blood') || msg.includes('dracula') || msg.includes('coffin')) {
          pickWild('sanguine')
        } else if (msg.includes('castle') || msg.includes('fortress') || msg.includes('keep') || msg.includes('palace') || msg.includes('turret') || msg.includes('drawbridge')) {
          pickWild('castle')
        } else if (msg.includes('sewer') || msg.includes('aqueduct') || msg.includes('sludge') || msg.includes('culvert') || msg.includes('cistern') || msg.includes('drainage')) {
          pickWild('sewer')
        } else if (msg.includes('mountain') || msg.includes('peak') || msg.includes('crag') || msg.includes('alpine') || msg.includes('cairn')) {
          pickWild('mountain')
        } else if (msg.includes('plains') || msg.includes('prairie') || msg.includes('grassland') || msg.includes('windmill') || msg.includes('haystack') || msg.includes('pasture')) {
          pickWild('plains')
        } else if (msg.includes('dessert') || msg.includes('candy') || msg.includes('cupcake') || msg.includes('gingerbread') || msg.includes('frosting') || msg.includes('sweets')) {
          pickWild('dessert')
        } else if (msg.includes('desert') || msg.includes('dune') || msg.includes('oasis') || msg.includes('cactus') || msg.includes('sand sea')) {
          pickWild('desert')
        } else if (msg.includes('cyberpunk') || msg.includes('futuristic') || msg.includes('arcology') || msg.includes('hovercar') || msg.includes('neon city') || msg.includes('megacity')) {
          pickWild('cyberpunk')
        } else if (msg.includes('modern city') || msg.includes('metropolis') || msg.includes('downtown') || msg.includes('skyscraper') || msg.includes('city')) {
          pickWild('city')
        } else if (msg.includes('village') || msg.includes('town') || msg.includes('market') || msg.includes('settlement')) {
          nextTheme = 'village'
          destName = 'Oakhaven Village'
          destDesc = 'A peaceful settlement with cobblestone lanes, timber homes, and a bustling well square.'
        } else if (msg.includes('forest') || msg.includes('wood') || msg.includes('tree') || msg.includes('camp') || msg.includes('trail') || msg.includes('wild')) {
          pickWild('forest')
        } else if (msg.includes('cavern') || msg.includes('cave') || msg.includes('mine') || msg.includes('underground')) {
          nextTheme = 'cavern'
          destName = 'Luminous Crystal Caverns'
          destDesc = 'Echoing subterranean grottos illuminated by glowing blue crystal clusters.'
        } else if (msg.includes('crypt') || msg.includes('tomb') || msg.includes('catacomb') || msg.includes('grave')) {
          nextTheme = 'crypt'
          destName = 'Forgotten Catacombs'
          destDesc = 'Ancient stone burial chambers draped in cobwebs and centuries of quietude.'
        } else if (msg.includes('temple') || msg.includes('shrine') || msg.includes('sanctuary') || msg.includes('altar')) {
          nextTheme = 'temple'
          destName = 'Sunstone Sanctum'
          destDesc = 'A majestic vaulted sanctuary featuring carved marble dais and warm holy light.'
        } else if (msg.includes('swamp') || msg.includes('marsh') || msg.includes('bog')) {
          pickWild('swamp')
        } else if (msg.includes('volcan') || msg.includes('vulcan') || msg.includes('lava') || msg.includes('magma') || msg.includes('caldera') || msg.includes('molten') || msg.includes('fire')) {
          pickWild('volcano')
        } else if (msg.includes('glacier') || msg.includes('ice') || msg.includes('snow') || msg.includes('frost') || msg.includes('arctic') || msg.includes('tundra')) {
          pickWild('glacier')
        } else if (msg.includes('sky') || msg.includes('cloud') || msg.includes('floating island') || msg.includes('aether')) {
          pickWild('sky')
        } else if (msg.includes('abyss') || msg.includes('demon') || msg.includes('nether') || msg.includes('hell') || msg.includes('fiend')) {
          pickWild('abyssal')
        } else if (msg.includes('celestial') || msg.includes('seraph') || msg.includes('elysium') || msg.includes('solar court') || msg.includes('empyrean')) {
          pickWild('celestial')
        } else if (msg.includes('space') || msg.includes('orbit') || msg.includes('galaxy') || msg.includes('cosmic') || msg.includes('starlight')) {
          pickWild('space')
        } else if (msg.includes('astral') || msg.includes('void') || msg.includes('rift')) {
          nextTheme = 'astral'
          destName = 'Astral Convergence'
          destDesc = 'Floating runic monoliths suspended amidst swirling nebulae and planar rifts.'
        } else if (msg.includes('ruins') || msg.includes('vault')) {
          nextTheme = 'ruins'
          destName = 'Ancient Stone Ruins'
          destDesc = 'Weathered archways and fallen pillars humming with faint ancient magic.'
        } else {
          // Natural environmental progression
          if (curTheme === 'ruins') {
            pickWild('forest')
          } else if (curTheme === 'crypt') {
            nextTheme = 'ruins'
            destName = 'Upper Vault Ruins'
            destDesc = 'A weathered stone corridor ascending out of the subterranean tombs.'
          } else if (curTheme === 'tavern') {
            nextTheme = 'village'
            destName = 'Oakhaven High Street'
            destDesc = 'Exiting the tavern doors, the fresh outdoor air and town cobblestones greet you.'
          } else if (curTheme === 'village') {
            pickWild('forest')
          } else if (curTheme === 'cavern') {
            nextTheme = 'crypt'
            destName = 'Sunken Crypt Gate'
            destDesc = 'The rocky cavern walls transition into carved masonry and sepulcher doors.'
          } else if (curTheme === 'temple') {
            nextTheme = 'ruins'
            destName = 'Outer Cloister'
            destDesc = 'Fallen pillars and overgrown terraces surrounding the sacred sanctuary.'
          } else {
            pickWild('forest')
          }
        }

        const partyEntities = (req.state.partyIds || []).map((pid: string) => req.state.entities?.[pid]).filter((e): e is Entity => Boolean(e))
        const partyLevel = partyEntities.length > 0 ? Math.max(...partyEntities.map((e: Entity) => e.level || 1)) : 1
        const isBossEncounter = /(boss|overlord|sanctum|throne|lair|ancient guardian|confront|final battle)/i.test(destName + ' ' + req.message)
        const diff: Difficulty = isBossEncounter ? 'boss' : partyLevel >= 5 ? 'hard' : partyLevel >= 3 ? 'medium' : 'light'

        const seed = `${destName}_${Date.now()}_${Math.floor(Math.random() * 1e5)}`
        const newSpec = defaultSpec(nextTheme, destName, destDesc, diff, partyLevel, seed)
        if (destLayout) newSpec.layout = destLayout
        if (destMood) newSpec.mood = destMood
        if (destSize) newSpec.size = destSize
        if (destMapShape) newSpec.mapShape = destMapShape
        if (destTerrainFeatures) newSpec.terrainFeatures = destTerrainFeatures
        if (destProps) newSpec.props = destProps
        if (destIntentionalProps !== undefined) newSpec.intentionalProps = destIntentionalProps
        const newScene = generateScene(newSpec)
        effects.push({ type: 'new_scene', scene: newScene })
        effects.push({ type: 'award_xp', amount: 35 })
        narration = `🚶 **Journeying Forth...**\n\nLeaving **${curSceneName}** behind, **${actor.name}** and the party make their way onward. The surroundings open up as you arrive at **${newScene.name}**!\n\n${newScene.description}\n\nWhat will you do here? (+35 Exploration XP)`
      }
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 4. D&D SKILL ACTION ADJUDICATION ([Persuasion], [Deception], [Intimidation], [Insight], [Perception], [Stealth], [Sleight of Hand], [Athletics], [Acrobatics], [Arcana], [History], [Survival], [Medicine], [Religion])
  // Supports both bracketed choices ([Arcana / Intellect DC 12]) and natural language inputs ("Arcana roll", "I roll arcana", "investigation check", "rolled an 18 arcana")
  const SKILL_NAMES_REGEX = /(?:\[[^\]]*\b)?(persuasion|deception|intimidation|insight|perception|investigation|stealth|sleight of hand|athletics|acrobatics|arcana|history|survival|nature|medicine|religion)(?:[^\]]*\])?/i
  const isSkillRollInput =
    rawMsg.includes('[') ||
    /\b(roll|check|rolled|saving throw|save)\b/i.test(rawMsg) ||
    /^(?:i\s+)?(?:roll\s+)?(persuasion|deception|intimidation|insight|perception|investigation|stealth|sleight of hand|athletics|acrobatics|arcana|history|survival|nature|medicine|religion)(?:\s+roll|\s+check)?$/i.test(rawMsg.trim())

  const skillTagMatch = isSkillRollInput ? rawMsg.match(SKILL_NAMES_REGEX) : null

  if (skillTagMatch) {
    const rawSkill = skillTagMatch[1].trim()
    const skillName = rawSkill.charAt(0).toUpperCase() + rawSkill.slice(1)
    const customPrompt = rawMsg.replace(/\[.*?\]/, '').trim()
    const sLower = rawSkill.toLowerCase()

    let attr: Attribute = 'awareness'
    let dc = 12
    let icon = '🎲'

    if (sLower === 'persuasion') { attr = 'presence'; dc = 12; icon = '💬' }
    else if (sLower === 'deception') { attr = 'presence'; dc = 12; icon = '🎭' }
    else if (sLower === 'intimidation') { attr = 'presence'; dc = 12; icon = '⚔️' }
    else if (sLower === 'insight') { attr = 'awareness'; dc = 11; icon = '👁️' }
    else if (sLower === 'perception') { attr = 'awareness'; dc = 11; icon = '👂' }
    else if (sLower === 'investigation') { attr = 'intellect'; dc = 11; icon = '🔍' }
    else if (sLower === 'stealth') { attr = 'agility'; dc = 12; icon = '👤' }
    else if (sLower === 'sleight of hand') { attr = 'agility'; dc = 13; icon = '🖐️' }
    else if (sLower === 'athletics') { attr = 'might'; dc = 12; icon = '💪' }
    else if (sLower === 'acrobatics') { attr = 'agility'; dc = 12; icon = '🤸' }
    else if (sLower === 'arcana') { attr = 'intellect'; dc = 12; icon = '✨' }
    else if (sLower === 'history') { attr = 'intellect'; dc = 11; icon = '📜' }
    else if (sLower === 'survival' || sLower === 'nature') { attr = 'awareness'; dc = 11; icon = '🌿' }
    else if (sLower === 'medicine') { attr = 'awareness'; dc = 11; icon = '⚕️' }
    else if (sLower === 'religion') { attr = 'intellect'; dc = 11; icon = '🙏' }

    // Parse DC from message if specified (e.g. DC 12)
    const explicitDcMatch = rawMsg.match(/\bDC\s*(\d{1,2})\b/i)
    if (explicitDcMatch) {
      dc = parseInt(explicitDcMatch[1], 10)
    }

    // Check if client already rolled and provided the result (e.g. "rolled an 18", "rolled a 16", "d20: 15")
    const rolledMatch = rawMsg.match(/rolled\s+(?:an?\s+)?(\d{1,2})/i) || rawMsg.match(/total:\s*(\d{1,2})/i)
    let roll: ReturnType<typeof rollCheck>

    if (rolledMatch) {
      const explicitTotal = parseInt(rolledMatch[1], 10)
      const isSuccess = explicitTotal >= dc
      const mod = actor ? attrMod(actor.attributes[attr]) : 0
      roll = {
        kind: 'check',
        actorName: actor?.name || 'Party',
        label: `${skillName} Check`,
        total: explicitTotal,
        dice: [Math.max(1, explicitTotal - mod)],
        sides: 20,
        modifier: mod,
        dc,
        success: isSuccess,
      }
    } else {
      roll = rollCheck(actor, attr, dc, `${skillName} Check`)
    }
    rolls.push(roll)

    if (roll.success) {
      effects.push({ type: 'award_xp', amount: 35 })
      if (sLower === 'stealth') {
        effects.push({ type: 'condition', targetId: actor.id, condition: { id: 'hidden', name: 'HIDDEN', turns: 2 } })
      }

      if (sLower === 'arcana' && (rawMsg.toLowerCase().includes('tear') || rawMsg.toLowerCase().includes('reality') || req.state.scene?.description?.toLowerCase().includes('tear'))) {
        narration = `${icon} **${skillName} Check** [${capitalize(attr)}: ${roll.total} vs DC ${dc} - Success!]\n\n**${actor.name}** focuses their arcane senses directly onto the shimmering reality tear. The planar fabric parts under your deliberate scrutiny: you discern the tear is a controlled dimensional conduit stabilized by starlight needles, leading directly to the **Lower Scriptorium** below. Secrets of ancient dimensional navigation fill your mind! (+35 XP)`
      } else {
        narration = `${icon} **${skillName} Check** [${capitalize(attr)}: ${roll.total} vs DC ${dc} - Success!]\n\n**${actor.name}** executes the check with seasoned skill${customPrompt ? `: *"${customPrompt}"*` : ''}.\n\nYou read the situation with total clarity, winning the upper hand and uncovering valuable tactical insight. (+35 XP)`
      }
    } else {
      if (sLower === 'arcana' && (rawMsg.toLowerCase().includes('tear') || rawMsg.toLowerCase().includes('reality'))) {
        narration = `${icon} **${skillName} Check** [${capitalize(attr)}: ${roll.total} vs DC ${dc} - Challenged]\n\n**${actor.name}** reaches out with their senses toward the reality tear, but the planar static generates sharp psychic resistance. You pull back your consciousness before any distortion harms you, though the deeper mysteries of the rift remain shielded for now.`
      } else {
        narration = `${icon} **${skillName} Check** [${capitalize(attr)}: ${roll.total} vs DC ${dc} - Challenged]\n\n**${actor.name}** attempts the maneuver${customPrompt ? `: *"${customPrompt}"*` : ''}.\n\nConditions prove tricky and your effort meets resistance. You maintain your composure and keep your guard steady as you assess your next move.`
      }
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 5. INVESTIGATION / CHECKING OUT CLUES OR THE ENVIRONMENT
  const isInvestigation =
    (!msg.includes('merchant') && !msg.includes('shop') && !msg.includes('sell') && !msg.includes('buy')) &&
    (/\b(check|inspect|examine|investigate|search|look|study|peer|scrape|mark|marks|mechanism|mechanisms|hum|floor|flag|flags|clue|clues|tracks?|what do i see|what do we see|what now|now what|ok what|what's there|what is there|describe)\b/i.test(msg) ||
      /^(?:so\??|what\??|now what\??|ok\??|what next\??)$/i.test(msg) ||
      msg.includes('check them out') ||
      msg.includes('check it out') ||
      msg.includes('look around') ||
      msg.includes('what do i see'))

  if (isInvestigation) {
    // A. Investigating specific clues (scrape marks, hum, ancient mechanisms)
    if (
      msg.includes('scrape') ||
      msg.includes('mark') ||
      msg.includes('mechanism') ||
      msg.includes('hum') ||
      msg.includes('gear') ||
      msg.includes('them') ||
      msg.includes('tracks')
    ) {
      const roll = rollCheck(actor, 'intellect', 11, 'Investigation Check')
      rolls.push(roll)

      if (roll.success) {
        effects.push({ type: 'award_xp', amount: 40 })
        effects.push({
          type: 'give_item',
          item: {
            name: 'Ancient Clockwork Key',
            quantity: 1,
            kind: 'misc',
            description: 'An intricate brass key etched with planar clockwork runes.',
          },
        })
        narration = `🔍 **Investigation Discovery!** [Intellect Check: ${roll.total} vs DC 11 - Success!]\n\n**${actor.name}** kneels down to examine the scrape marks in the stone flags. Tracing the grooves, you discover they align with a concealed seam in the masonry. Pressing the hidden latch, a stone plate recedes with a soft hiss, revealing a secret alcove!\n\nInside, resting on velvet remnants, you recover an **Ancient Clockwork Key** humming faintly with dormant energy. The distant mechanical rumble in the walls clicks and falls still. (+40 XP, +1 Ancient Clockwork Key)`
      } else {
        narration = `🔍 **Investigation Assessment** [Intellect Check: ${roll.total} vs DC 11 - Partial Clue]\n\n**${actor.name}** leans close to study the scrape marks. They appear heavy and recent—etched by iron-shod wheels or the heavy treads of an ancient clockwork sentinel. The low hum emanates from deep behind the reinforced archway, vibrating the masonry under your palms. Whatever mechanism is turning, it lies deeper beyond the chamber doorway.`
      }
      return { narration, effects, rolls, provider: 'gemini' }
    }

    // B. Direct follow-up inquiry: "ok what do I see/", "so?", "what now?", "what's there?"
    const activeIt = req.state.scene?.interactables?.find((i) =>
      msg.includes(i.name.toLowerCase()) || msg.includes(i.type) || (req.state.scene?.interactables && req.state.scene.interactables.length === 1)
    ) || req.state.scene?.interactables?.[0]

    const isDirectInquiry =
      /\b(what do i see|what do we see|what now|now what|ok what|what's there|what is there|describe)\b/i.test(msg) ||
      /^(?:so\??|what\??|now what\??|ok\??|what next\??)$/i.test(msg)

    if (isDirectInquiry && activeIt) {
      narration = `👁️ **${actor.name}** inspects the **${activeIt.name}** and surrounding area.\n\n${activeIt.description || 'Resting upon the stone dais, the ancient architecture holds quiet vigil.'} Beneath the surface layer of soot and dust, you discern intricate concentric carvings etched deep into the stone. A faint draft stirs the air, and you detect no immediate threats lurking in the shadows.\n\n***\n\n### What do you do?\n* **[Freeform Action]** *Manipulate the ${activeIt.name} or search for a hidden compartment.*\n* **[Arcana / Intellect DC 12]** *Decipher the carved sigils and magical resonance.*\n* **[Awareness / Perception DC 11]** *Scan the deeper shadows of the chamber.*`
      return { narration, effects, rolls, provider: 'gemini' }
    }

    // C. General room / surroundings perception check
    const roll = rollCheck(actor, 'awareness', 10, 'Perception Check')
    rolls.push(roll)

    const interactables = (req.state.scene?.interactables || []).map((i) => `a **${i.name}** (${i.type})`).join(', ')
    const exits = (req.state.scene?.exits || []).map((x) => `**${x.label}** (leading to ${x.leadsTo})`).join(', ')

    if (roll.success) {
      narration = `👁️ **Perception Check** [Awareness Check: ${roll.total} vs DC 10 - Success!]\n\n**${actor.name}** scans the chamber with keen eyes. The masonry is solid, with faint drafts indicating ventilation passages above. ${interactables ? `In the area, you observe ${interactables}. ` : ''}${exits ? `For egress, you note ${exits}. ` : 'An open passage leads onward. '}You detect no immediate ambushes in the shadows.`
    } else {
      narration = `👁️ **Perception Check** [Awareness Check: ${roll.total} vs DC 10 - Guard Up]\n\n**${actor.name}** keeps their guard up while surveying the room. The flickering light casts long shadows against the walls. The area appears quiet for now, but your senses tell you to proceed with care.`
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 6. RESTING SYSTEM (SHORT REST & LONG REST)
  const isResting =
    /\b(short rest|long rest|take a rest|take rest|sleep|make camp|set up camp|camp for the night|rest a bit)\b/i.test(msg) ||
    (/\b(rest|rests|resting)\b/i.test(msg) && !/\b(wrestle|wrestling)\b/i.test(msg))

  if (isResting) {
    if (req.state?.combat?.active) {
      narration = `⚔️ **Cannot Rest in Combat!** The adrenaline of battle surges through you! You cannot rest while actively engaged with hostiles.`
    } else if (msg.includes('long') || msg.includes('sleep') || msg.includes('night')) {
      if (!req.state?.scene?.isCamp) {
        narration = `⛺ **Camp Required for Long Rest!** You cannot settle in for an 8-hour Long Rest out in the perilous wilds or dungeon depths. Retreat to your **Camp Sanctuary** first before sleeping!`
      } else {
        effects.push({ type: 'heal', targetId: actor.id, amount: actor.maxHp })
        narration = `🌙 **Long Rest (8 Hours)**\n\nThe party sets watches, kindles a modest campfire, and rests soundly through the night. All HP, spell slots, and tactical abilities are fully restored!`
      }
    } else {
      const healAmt = Math.min(8, actor.maxHp - actor.hp)
      effects.push({ type: 'heal', targetId: actor.id, amount: 8 })
      narration = `⛺ **Short Rest (1 Hour)**\n\nThe party pauses to bind their wounds, drink fresh water, and sharpen weapons. **${actor.name}** recovers ${healAmt > 0 ? healAmt : 8} HP, and short-rest abilities (such as **Second Wind**) are recharged!`
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 6. COMPANION BANTER / TALKING TO PARTY MEMBERS
  const companions = (req.state.partyIds || [])
    .map((id) => req.state.entities?.[id])
    .filter((e) => e && e.id !== actor.id)

  const companionMentioned = companions.find((c) => c && (msg.includes(c.name.toLowerCase()) || msg.includes(c.name.split(' ')[0].toLowerCase())))

  if (companionMentioned || msg.includes('companion') || msg.includes('party member') || msg.includes('talk to party') || msg.includes('speak with')) {
    const comp = companionMentioned || companions[0]
    if (comp) {
      const bioDialogue = comp.bio
        ? `\n\n*"${comp.bio}"*`
        : `\n\n*"I learned to fight where every shadow carried a knife. You learn fast or you don't survive. Traveling with you, though... it feels like we're fighting for something that actually matters."*`

      if (msg.includes('camp') || msg.includes('fire') || msg.includes('rest')) {
        narration = `**${comp.name}** leans back against a bedroll near the embers, meeting **${actor.name}**'s gaze with thoughtful eyes.\n\n*"Good to catch our breath by the fire. We've walked through blood and ruin today, but each trial steels us. When you're ready to break camp and press onward, I'll be right at your side."*`
      } else if (msg.includes('thought') || msg.includes('quest')) {
        narration = `**${comp.name}** gazes out into the darkness beyond the campfire.\n\n*"Our path isn't simple, but turning back isn't an option. Whatever ancient power stirs in this realm, we will uncover its heart together."*`
      } else if (msg.includes('background') || msg.includes('past') || msg.includes('combat') || msg.includes('who are you') || msg.includes('origin')) {
        narration = `**${comp.name}** examines the edge of their weapon with a thoughtful smile, reflecting on their journey with **${actor.name}**:${bioDialogue}`
      } else {
        narration = `**${comp.name}** adjusts their gear and glances over at **${actor.name}** with a confident nod.\n\n*"I'm right behind you. Keep your wits sharp and watch the flanks. Whatever lies in these shadows won't know what hit them."*`
      }
      return { narration, effects, rolls, provider: 'gemini' }
    }
  }

  // 7. COMBAT ACTIONS (ATTACK / STRIKE / CAST)
  if (msg.includes('attack') || msg.includes('kill') || msg.includes('strike') || msg.includes('cast') || msg.includes('shoot') || msg.includes('stab') || msg.includes('slash')) {
    const enemy = Object.values(req.state.entities).find((e) => e.faction === 'enemy' && e.hp > 0)
    if (enemy) {
      if (!req.state?.combat?.active) effects.push({ type: 'start_combat' })
      const roll = rollCheck(actor, 'might', 12, 'Melee Strike')
      rolls.push(roll)
      if (roll.success) {
        effects.push({ type: 'damage', targetId: enemy.id, amount: 7, damageType: 'slashing' })
        narration = `**${actor.name}** lunges forward with weapon bared! [Might Check: ${roll.total} vs DC 12 - Success!] You strike **${enemy.name}** for 7 slashing damage!`
      } else {
        narration = `**${actor.name}** swings violently at **${enemy.name}**, but the foe dodges aside! [Might Check: ${roll.total} vs DC 12 - Miss]`
      }
    } else {
      // Check for friendly or neutral NPCs in the scene who can be provoked / attacked
      const npcs = Object.values(req.state.entities).filter((e) => e.faction === 'npc' && e.hp > 0)
      const targetNpc = npcs.find((n) => msg.includes(n.name.toLowerCase())) || npcs[0]
      if (targetNpc) {
        effects.push({ type: 'set_disposition', targetId: targetNpc.id, disposition: 'hostile' })
        if (!req.state?.combat?.active) effects.push({ type: 'start_combat' })
        const roll = rollCheck(actor, 'might', 12, 'Surprise Strike')
        rolls.push(roll)
        if (roll.success) {
          effects.push({ type: 'damage', targetId: targetNpc.id, amount: 8, damageType: 'slashing' })
          narration = `⚔️ **Aggression!** **${actor.name}** attacks **${targetNpc.name}**! [Might Check: ${roll.total} vs DC 12 - Hit! 8 Slashing Damage]\n\n**${targetNpc.name}** reels backward from the unexpected strike, clutching their wound! Shock turns to fury: *"You dare draw steel against me?!"* They brandish their weapon and enter combat as a hostile enemy — roll for initiative!`
        } else {
          narration = `⚔️ **Aggression!** **${actor.name}** lashes out at **${targetNpc.name}**! [Might Check: ${roll.total} vs DC 12 - Miss]\n\n**${targetNpc.name}** parries your strike just in time, stepping back with cold fury in their eyes! *"Treacherous cur!"* They draw their blade and enter combat as a hostile enemy — roll for initiative!`
        }
      } else {
        narration = `You ready your weapons and take a defensive stance, but there are no hostile creatures in sight.`
      }
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 8. ENVIRONMENTAL IMPROVISED ACTIONS (BRAZIER / PUSH / KICK / FREEZE / CONSECRATE)
  if (msg.includes('brazier') || msg.includes('fire') || msg.includes('kick') || msg.includes('push') || msg.includes('shove')) {
    const enemy = Object.values(req.state.entities).find((e) => e.faction === 'enemy' && e.hp > 0)
    const roll = rollCheck(actor, 'might', 11, 'Environmental Action')
    rolls.push(roll)
    if (roll.success) {
      const tx = enemy ? enemy.x : actor.x + 1
      const tz = enemy ? enemy.z : actor.z
      effects.push({ type: 'spawn_surface', surface: 'fire', x: tx, z: tz, radius: 1 })
      if (enemy) {
        effects.push({ type: 'damage', targetId: enemy.id, amount: 8, damageType: 'fire' })
        effects.push({ type: 'condition', targetId: enemy.id, condition: { id: 'burning', name: 'BURNING', turns: 2 } })
        narration = `With a mighty kick, **${actor.name}** upends the flaming brazier! Blazing coals and liquid fire spread across the tiles and wash over **${enemy.name}**! [DC 11 - Success! 8 Fire Damage + Burning + Fire Surface]`
      } else {
        narration = `With a mighty kick, **${actor.name}** upends the flaming brazier! Blazing embers scatter across the stones, igniting a **Fire Hazard** on the battlefield! [DC 11 - Success!]`
      }
    } else {
      narration = `You attempt the daring maneuver, but the object is heavy and anchored to the stonework!`
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 9. TALKING TO NPCS / COMMERCE
  if (msg.includes('talk') || msg.includes('speak') || msg.includes('ask') || msg.includes('say') || msg.includes('barkeep') || msg.includes('innkeeper') || msg.includes('ale') || msg.includes('drink') || msg.includes('rumor') || msg.includes('ranger') || msg.includes('merchant') || msg.includes('guard') || msg.includes('sell') || msg.includes('buy') || msg.includes('purchase') || msg.includes('trade') || msg.includes('barter') || msg.includes('shop')) {
    const deadNpc = Object.values(req.state.entities).find((e) => (e.faction === 'npc' || (e as any).isNpc) && e.hp <= 0 && msg.includes(e.name.toLowerCase()))
    if (deadNpc) {
      narration = `**${actor.name}** looks toward **${deadNpc.name}**, but only their lifeless, blood-stained form lies upon the ground. They are dead, and will speak no more.`
      return { narration, effects, rolls, provider: 'gemini' }
    }

    const npcs = Object.values(req.state.entities).filter((e) => e.faction === 'npc' && e.hp > 0)
    const targetNpc = npcs.find((n) => msg.includes(n.name.toLowerCase()) || (msg.includes('barkeep') && n.name.toLowerCase().includes('barkeep')) || (msg.includes('ranger') && n.name.toLowerCase().includes('ranger')) || (msg.includes('merchant') && n.name.toLowerCase().includes('merchant'))) || npcs[0]

    if (targetNpc) {
      if (targetNpc.name.toLowerCase().includes('barkeep') || msg.includes('ale') || msg.includes('drink')) {
        effects.push({ type: 'award_xp', amount: 25 })
        effects.push({ type: 'give_item', item: { name: 'Mug of Spiced Amber Ale', quantity: 1, kind: 'potion', description: 'Restores 4 HP.' } })
        narration = `**${targetNpc.name}** smiles warmly and slides a foaming tankard across the polished timber counter.\n\n*"Welcome, friends! The roads have grown perilous of late — travelers whisper of ancient ruins awakening beyond the trees. Rest your boots by the hearth, warm your bones, and heed the notice board before venturing into the wilds."* (+25 XP, +1 Spiced Amber Ale)`
      } else if (targetNpc.name.toLowerCase().includes('ranger')) {
        effects.push({ type: 'award_xp', amount: 25 })
        narration = `**${targetNpc.name}** leans in closer, pointing toward the canopy.\n\n*"Keep your ears keen on the trail. The old stone waygate northward has been humming at night. Stick to the packed trail and keep your campfire stoked."* (+25 XP)`
      } else if (targetNpc.name.toLowerCase().includes('merchant') || msg.includes('buy') || msg.includes('purchase')) {
        const partyGold = req.state.gold ?? 0
        if (msg.includes('buy') && (msg.includes('potion') || msg.includes('healing') || msg.includes('draught'))) {
          if (partyGold >= 25) {
            effects.push({ type: 'spend_gold', amount: 25, reason: 'Bought Healing Draught' })
            effects.push({ type: 'give_item', item: { name: 'Healing Draught', quantity: 1, kind: 'potion', description: 'Restores 2d4+2 HP.' } })
            narration = `**${targetNpc.name}** nods with a grin and hands over a glass vial filled with glowing crimson elixir.\n\n*"A wise purchase, traveler. A single draught can pull you back from death's doorstep."* (-25 GP, +1 Healing Draught)`
          } else {
            narration = `**${targetNpc.name}** shakes their head apologetically.\n\n*"Times are tough, traveler. A Healing Draught costs 25 gold, and you don't have enough coin in your pouch (only ${partyGold} gp)."*`
          }
        } else if (msg.includes('sell')) {
          effects.push({ type: 'give_gold', amount: 20, reason: 'Sold salvaged goods' })
          narration = `**${targetNpc.name}** inspects your salvage with an appraising squint, weighing it in their hand.\n\n*"Fair craft. I can give you 20 gold pieces for this lot."* (+20 GP)`
        } else {
          narration = `**${targetNpc.name}** gestures cheerfully to their cart.\n\n*"Fine traveling gear and road supplies! Rare curios collected from across the frontier. What catches your eye, traveler?"*\n\n***\n\n### Wares & Trade\n* **[Merchant]** *Buy a Healing Draught (25 GP).*\n* **[Barter]** *Sell salvaged loot and trinkets for gold.*\n* **[Enquire]** *Ask about local rumors and bounties.*`
        }
      } else {
        effects.push({ type: 'award_xp', amount: 20 })
        narration = `**${targetNpc.name}** greets **${actor.name}** with a courteous nod.\n\n*"Greetings, adventurer. It is good to see capable folk in these parts. Watch your step out there — these lands hold deep secrets."* (+20 XP)`
      }
    } else {
      narration = `You call out, but only the quiet echoes of the chamber answer your voice.`
    }
    return { narration, effects, rolls, provider: 'gemini' }
  }

  // 10. DYNAMIC FALLBACK (REACTS TO EXACT PLAYER INPUT, NEVER LOOPS)
  const actionText = rawMsg.replace(/[*_#]/g, '').trim() || 'look around'
  const roll = rollCheck(actor, 'awareness', 10, 'Action Adjudication')
  rolls.push(roll)

  if (roll.success) {
    narration = `**${actor.name}** attempts to *"${actionText}"*. [Awareness Check: ${roll.total} vs DC 10 - Success!]\n\nYou act with careful precision. Taking in the tactical sightlines, you execute your intent steadily without alerting unseen hazards. The chamber remains quiet, and your party stands ready for your next move.`
  } else {
    narration = `**${actor.name}** attempts to *"${actionText}"*. [Awareness Check: ${roll.total} vs DC 10 - Guard Maintained]\n\nYou proceed with your attempt, remaining cautious of potential echoes or hidden dangers. The chamber holds its silence, and you keep your weapon close.`
  }

  return {
    narration,
    effects,
    rolls,
    provider: 'gemini',
  }
}
