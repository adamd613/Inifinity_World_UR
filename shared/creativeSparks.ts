/**
 * Diverse creative story sparks, anti-cliché directives, and thematic presets for campaign generation.
 * Prevents repetitive "edge of universe / fracture in reality" tropes and ensures rich narrative variety.
 */
import type { Theme } from './types.js'

export const ANTI_CLICHE_PROMPT_DIRECTIVES = `
STRICT ANTI-CLICHÉ DIRECTIVES (CRITICAL):
- DO NOT use overdone cosmic tropes such as: "the edge of the universe", "the edge of reality", "fracturing in reality", "a tear in the fabric of spacetime/the weave", "an ancient cosmic tear", "a cosmic rift", "the infinite void", or generic "shattered horizons" unless the user explicitly requested a cosmic horror or deep space setting.
- Instead, ground the adventure in tangible conflict, character-driven stakes, regional drama, tangible mystery, and active threats:
  * Political Intrigue & Murder Mysteries (e.g. poisoned monarchs, missing royal heirs, treasonous baronial plots, smuggled contraband)
  * Daring Heists & Infiltration (e.g. robbing an impenetrable vault, retrieving a stolen war relic, breaking out a captured ally)
  * Dangerous Expeditions & Archaeology (e.g. uncharted lost tombs, flooded subterranean canals, forgotten clockwork aqueducts)
  * Curses & Folk Folklore (e.g. an unseasonal blood harvest, strange statues walking the moors at dusk, a phantom bell tolling from sunken bogs)
  * Beast Hunts & Survival (e.g. a legendary chimera terrorizing alpine passes, an avalanche isolating a frontier garrison, an ironclad train under siege)
  * Seafaring & Piracy (e.g. ghost corsairs guarding a drowned city, mutiny on a cursed galleon, an island rising from bioluminescent swells)
  * Steampunk / Urban Turmoil (e.g. rogue automatons running amok in the lower foundries, gaslight alchemical conspiracies, airship sabotage)
- Keep the premise punchy, actionable, and evocative (2-3 sentences), clearly establishing:
  1) The immediate inciting incident or crisis.
  2) The active antagonist, peril, or mystery.
  3) Exactly where the party stands and what immediate decision confronts them.
`

export const CREATIVE_TONES = [
  'Gothic Mystery',
  'Swashbuckling High Seas',
  'Grimdark Survival',
  'High Fantasy Wonder',
  'Political Intrigue',
  'Mythic Folklore',
  'Clockwork Steampunk',
  'Occult Investigation',
  'Frontier Exploration',
  'Heroic Sword & Sorcery',
  'Dark Fairy Tale',
  'Cybernetic Noir',
  'Desert Nomad Myth',
  'Alpine Survival',
  'Eerie & Atmospheric',
]

export const GENERAL_STORY_SPARKS: string[] = [
  'The King\'s high magistrate was discovered turned to pure salt in a locked tower room, clutching a ciphered ledger.',
  'A runaway ironclad locomotive loaded with volatile dragon-fuel is hurtling toward a collapsed mountain bridge.',
  'Every winter solstice the scarecrows along the border face north; this midnight, one carried an iron lantern into the tavern square.',
  'A phantom galleon sailing against the hurricane winds has blockaded the harbor with a wall of emerald ghost-fire.',
  'Miners beneath Mount Sorrow broke into an ancient underground aqueduct where the water flows upward toward an obsidian altar.',
  'The royal treasury was emptied overnight without a lock picked—only a single black raven feather was left in the vault.',
  'An unseasonal scarlet blizzard has buried the frontier pass, causing the pine trees to weep glowing crimson resin.',
  'A disgraced knight has barricaded themselves inside the Sunstone Chapel, claiming the High Priest is a shapeshifting imposter.',
  'A subterranean chimera with armor of river-slate has severed the southern merchant highway, nesting in the toll bridge.',
  'During a harvest festival, the town\'s brass clocktower chimed thirteen times and all the tavern mirrors turned into dark water.',
  'A cursed pirate coin has begun whispering the coordinates to a sunken dreadnought that was scuttled two centuries ago.',
  'The alchemical guilds\' grand crucible inverted in the night, floating the academy\'s upper spire three hundred feet into the storm clouds.',
  'Nomadic dune-riders report that the Great Salt Basin is singing at twilight, and ancient terracotta soldiers are marching out of the dunes.',
  'A wounded frontier scout collapsed at your campfire, handing you an unbroken signet ring and whispering: "The garrison has already fallen."',
  'An eccentric dwarven engineer\'s automated manor has sealed its iron doors, and clockwork hounds are patrolling the hedge maze.',
  'The sacred eternal flame of the cathedral turned violet at midnight, illuminating hidden runic blood-sigils on the altar stone.',
  'A merchant caravan was ambushed not by bandits, but by terracotta gargoyles carrying away only crates of ancient astrological charts.',
  'Deep in the bogs of Grey Hollow, a drowned bell tower has surfaced for the first time in ninety years, tolling for the living.',
  'A disgraced alchemist poisoned the reservoir with truth-serum, threatening to turn the city\'s noble families against each other by dawn.',
  'A legendary roc has stolen the imperial war bell from the fortress ramparts, carrying it to a perilous alpine roost.',
  'Smugglers operating out of the sewer cisterns have uncovered a flooded vault containing slumbering iron golems bearing the emperor\'s seal.',
  'A merchant galleon drifted into port with its crew vanished into thin air, the banquet table still warm and the helm lashed toward the reefs.',
  'A renegade circle of druids has caused colossal thorn brambles to engulf the frontier crossroads, demanding the return of an imprisoned dryad.',
  'A legendary gladiator revolt in an underground fighting pit broke into a forgotten crypt of the First Emperors beneath the arena sands.',
]

export const THEME_SPECIFIC_SPARKS: Record<string, string[]> = {
  crypt: [
    'Tomb robbers breached the sarcophagus of the Ashen Sovereign, waking a legion of blind skeletal sentinels who guard the burial crown.',
    'A cold blue fog is seeping upward from the catacomb ventilation shafts, freezing the town chapel above in razor-sharp rime.',
    'An ancient burial vault\'s stone doors swung open during a thunderstorm, revealing uncorrupted martyrs reciting forgotten prophecies.',
  ],
  forest: [
    'The ancient heart-tree of the Whispering Woods has begun weeping amber sap that turns woodland beasts into berserk horned predators.',
    'A hidden trail marked by glowing foxfire lanterns leads to an overgrown witch\'s cottage where no birds will fly.',
    'Frontier lumberjacks vanished into the misty pine valleys after felling an ancient elder-oak carved with warding iron nails.',
  ],
  tavern: [
    'A cloaked courier collapsed against your table with a poisoned crossbow bolt in their shoulder, shoving a brass puzzle-box into your hands.',
    'The cellar floor of the taproom gave way during a raucous feast, revealing a secret smuggling tunnel connected to the duke\'s manor.',
    'A high-stakes dice game turned lethal when a merchant\'s dice rolled true gold and assassins kicked down the tavern doors.',
  ],
  cavern: [
    'Luminous sapphire crystal pillars throughout the deep grotto began humming at a frequency that drives subterranean drakes into a frenzy.',
    'A flooded underground river suddenly dried up, exposing a paved highway of polished obsidian leading to an uncharted dwarven citadel.',
    'Subterranean prospectors woke a slumbering crystal gargant whose tremors are threatening to collapse the upper valley.',
  ],
  temple: [
    'The sacred alabaster statue of the Sun Goddess wept liquid gold at noon, heralding an eclipse that zealots claim will end the dynasty.',
    'Heretical acolytes have locked the high cathedral gates and begun a ritual sacrifice to summon an avatar of living radiant fury.',
    'The temple\'s central astrolabe started turning counterclockwise, unlocking a subterranean vault beneath the holy dais.',
  ],
  village: [
    'Every lantern in Oakhaven snuffed out simultaneously as hooded riders encircled the wooden palisade, demanding the village smith\'s child.',
    'A traveling carnival arrived at twilight with cages containing uncanny creatures that mirror the faces of deceased townsfolk.',
    'The village well ran dry overnight, replaced by a bottomless spiral staircase carved into the bedrock.',
  ],
  swamp: [
    'The marsh witch of Grey Hollow has sent swarms of bloated bog-leeches and venomous viper-swarms toward the frontier causeway.',
    'A forgotten ironclad gunboat sits half-submerged in the mangrove bogs, its steam engines miraculously running on green swamp-fire.',
    'Phosphorescent corpse-candles dance above the stagnant waters, leading lost travelers toward a sunken mausoleum of ancient marsh kings.',
  ],
  ruins: [
    'Lightning struck the shattered triumphal arch of the Sky-Citadel, bringing ancient marble centurions back to mechanical life.',
    'A band of desert scavengers unearthed the grand library of an empire erased from history, guarded by invisible stalkers.',
    'The collapsed colosseum floor caved in to reveal the buried throne room of a tyrant whose golden crown still burns with cold flame.',
  ],
  volcano: [
    'Basalt pressure valves in the molten caldera are overheating, threatening to unleash a tidal wave of lava upon the settlements below.',
    'Fire cultists have taken over the obsidian bridges across the magma river, chanting to wake a volcanic wyrm coiled in the magma vent.',
    'A legendary blacksmith\'s subterranean magma foundry has gone dark, surrounded by scorched footprints and molten steel slag.',
  ],
  glacier: [
    'A melting ice wall at the head of the glacier has revealed the perfectly preserved war galley of frost giants who drowned ten millennia ago.',
    'Howling katabatic gales have trapped your mountaineering team at an isolated high-camp as white-furred stalkers circle the tents.',
    'An azure ice cavern holds the frozen heart of an ancient frost titan, which has begun to beat with slow, rhythmic thuds.',
  ],
  mountain: [
    'An avalanche severed the only goat trail across the jagged pass, leaving your party stranded near a ruined mountaintop monastery.',
    'Roc raiders have made their eyrie on the High Needle peak, plundering caravan wagons and carrying horses into the clouds.',
    'Ancient granite cairns lining the ridgeline have begun chiming in high alpine winds, warning of a rockfall beast stalking the defiles.',
  ],
  plains: [
    'A prairie grass fire driven by gale-force winds is sweeping across the grasslands toward an isolated homestead holding imperial couriers.',
    'Colossal herd beasts known as Earth-Shakers have deviated from their migration path, heading directly toward the farming frontier.',
    'A solitary windmills blades have been chained shut by bandit highwaymen who have turned the granary into a fortified outpost.',
  ],
  desert: [
    'A violent sandstorm stripped away the dunes to expose the limestone pylons of an oasis sanctum buried for three thousand years.',
    'Nomad water-merchants are being slaughtered along the Silk Route by glass-winged dune stalkers that hunt by sensing heartbeat vibrations.',
    'A miraculous mirage at the heart of the Salt Wastes has turned into real palm groves and marble pools that lure caravans to their doom.',
  ],
  ocean: [
    'A rogue tidal surge drew your vessel into the eye of a perpetual hurricane, where the shattered hulks of fifty lost galleons float trapped together.',
    'Sahuagin boarding parties armed with coral tridents are swarming the gun deck as bioluminescent tentacles emerge from the fathoms.',
    'The ship\'s compass spun wildly as a glowing reef of living sea-glass rose out of the depths directly in your navigation lane.',
  ],
  island: [
    'Shipwrecked on the jagged coral reef of a volcanic atoll, you discover ancient pirate gallows and freshwater caves guarded by siren songs.',
    'The native islanders have fled into the jungle highlands, leaving the beach village deserted save for smoking driftwood effigies.',
    'An overgrown stone staircase climbing the sea cliff leads to a hidden pirate fortress where a legendary corsair\'s gold is still guarded.',
  ],
  city: [
    'A citywide blackout has plunged the high-rise avenues into shadows while rival syndicate crews clash over an armored payroll transport.',
    'The Grand Bank\'s subterranean vaults were breached from below, and the city watch captain was found poisoned with exotic manticore venom.',
    'In the rain-slicked gaslit alleys, clockwork assassins are hunting down members of the High Chancellor\'s secret cabinet.',
  ],
  cyberpunk: [
    'A rogue sub-routine hijacked the security turrets and holographic billboards of Neo-Veridia Plaza, locking corporate civilians inside.',
    'A cybernetic courier carrying an encrypted neural splinter collapsed in your alleyway clinic with black-ops kill teams closing in.',
    'The megacorp\'s atmospheric filtration plant was contaminated with a neuro-toxin, and street clinics are overflowing as neon sirens wail.',
  ],
  steampunk: [
    'Pressurized steam mains along the Great Iron Viaduct have ruptured, flooding the Victorian lower-quarter with scalding vapor and escaped clockwork hounds.',
    'An experimental aether-airship has broken from its mooring tower during a gale, drifting over the city rooftops while its steam boiler overheats.',
    'Luddite saboteurs planted clockwork time-bombs in the central power dynamo, threatening to grind the factory district to a halt.',
  ],
  sanguine: [
    'The vampire lord\'s grand masquerade ball has locked its iron gates, and your party has one hour to find the cure before the crimson feast.',
    'A blood-fountain in the cathedral courtyard began spouting pure holy water, driving the vampiric inquisitors into a frenzy of executions.',
    'Flickering candelabras and velvet-draped coffins line the crypt of the Blood Countess, who has risen to claim the frontier barony\'s firstborn.',
  ],
  castle: [
    'The King\'s coronation feast was interrupted when the drawbridge cables snapped and heraldic armor in the Great Hall began attacking the guests.',
    'A royal siege engine in the lower bailey has been turned inward by traitorous guards who have taken the queen hostage in the high keep.',
    'Secret passageways behind the tapestries of the throne room have yielded the corpse of the royal spymaster clutching a poisoned goblet.',
  ],
  sewer: [
    'Toxic green runoff in the lower aqueducts has spawned mutated bog-crawlers that are prying open drainage grates into market basements.',
    'A smugglers\' black-market den hidden inside the ancient brick cisterns has been attacked by alchemical slimes that dissolve metal and flesh.',
    'The palace drainage system was rigged with explosive barrels by a rebel cabal planning to bring down the royal ballroom above.',
  ],
  sky: [
    'The gravity-anchoring crystals beneath the marble floating sanctuary have begun to fracture, causing terraces to tilt dangerously above the clouds.',
    'Sky-corsairs flying winged gliders are boarding the trade barge as it navigates through dense thunderhead clouds.',
    'A temple bell tolling from a solitary cloud island has summoned a flock of golden griffins that are blocking the aerial shipping lanes.',
  ],
  astral: [
    'Spectral monoliths drifting upon shimmering aurora currents have aligned for the first time in an eon, revealing a pathway to an ethereal vault.',
    'An astral navigation beacon that guides star-farers through the drifting sea of nebulae has been corrupted by a shadowy entity.',
    'Planar scavengers have tethered their ethereal skiffs to the petrified corpse of a fallen astral titan to harvest celestial bone-metal.',
  ],
  space: [
    'An abandoned deep-space research platform orbiting a dead star has reactivated its automated defense turrets and distress beacon.',
    'A derelict star-cruiser adrift in the asteroid belt is venting plasma atmosphere while its stasis chambers show signs of forced entry.',
    'The station\'s reactor coolant lines have frozen in the vacuum of space, leaving the crew barricaded in the command bridge with failing life support.',
  ],
  celestial: [
    'An archon herald with wings of woven sunlight has descended upon the marble plaza to demand champion volunteers for a divine crusade.',
    'An eclipse shadow has fallen across the Empyrean court, extinguishing the holy sun-gems and allowing shadow-fiends to breach the gates.',
    'The golden scales of justice in the High Tribunal have tipped toward condemnation, threatening an entire mortal province with cleansing fire.',
  ],
  abyssal: [
    'Demonic wardens have chained a fallen celestial warrior above a boiling brimstone pit, and your squad has one strike to free the prisoner.',
    'A fiendish soul-forge is converting captured souls into obsidian armor for a demonic invasion cohort massing along the jagged ridge.',
    'Infernal smoke billows from an iron fortress where rival pit lords are locked in a duel for the throne of the Nether-Reaches.',
  ],
}

export type PremiseGenerationStyle = 'standard' | 'silly'

export const SILLY_COMEDY_ANGLES: string[] = [
  'Infamous white-collar con artist or Ponzi schemer exporting modern financial fraud across a fantasy/noir realm',
  'Hyper-literal suburban HOA president or zoning inspector issuing fines to ancient dragons, liches, and dungeon landlords',
  'Disgraced celebrity chef or food-truck entrepreneur pursuing a dubious culinary empire in dangerous territory',
  'Petty bureaucratic civil servant (DMV, tax auditor, permit clerk) trying to enforce absurd paperwork during an apocalypse',
  'Delusional reality-TV star, washed-up boyband singer, or chaos influencer filming a shameless comeback tour',
  'Anachronistic historical or pop-culture-style figure running a completely inappropriate modern hustle (crypto, MLM potions, timeshares)',
  'Sentient household object, overly ambitious raccoon, or mildly inconvenienced goose plotting global or guild domination',
  'Aggressive door-to-door salesperson selling wildly defective enchanted warranties or cursed timeshares to terrifying warlords',
  'Panic-stricken wedding planner or corporate team-building facilitator trying to salvage an unhinged event mid-disaster',
  'Underpaid retail shift manager / customer-service supervisor hunting down a legendary boss who left a 1-star review',
  'Washed-up pro wrestler, amateur cryptid hunter, or competitive hot-dog eater mistaking deadly monsters for publicity stunts',
  'Bizarre heist targeting an aggressively mundane object (an irreplaceable gravy boat, a stolen Wi-Fi router, the emperor’s orthopedic pillow)',
]

export const SILLY_PREMISE_PROMPT_DIRECTIVES = `
UNORTHODOX & SILLY PREMISE DIRECTIVES (CRITICAL):
- Invent a BRAND-NEW, wildly unorthodox, hilarious, satirical, or gloriously absurd tabletop RPG campaign premise where a ridiculous modern concept, dubious hustle, petty bureaucracy, anachronistic celebrity/historical archetype, or surreal comedy collides with a vivid RPG setting.
- Example vibe ONLY (DO NOT reuse or copy these examples — invent your own completely original absurdity!):
  * "You are Bernie Madoff on an adventure to defraud the kingdoms of the realm with a fake emerald-vault pension fund."
  * "A ruthless suburban HOA president leads an armed audit into a lich's citadel over unapproved gargoyles and overgrown thorn-hedges."
  * "A washed-up TV infomercial chef storms the Abyssal Rift to seize hellfire brimstone for his failing air-fryer empire."
- Play the absurdity 100% straight so it still works seamlessly as a REAL playable tactical RPG scenario!
- DO NOT fall back into generic serious fantasy tropes ("fractured ancient artifact", "prophesied chosen one", "dark lord awakens", "tear in reality"). Commit fully to comedic, satirical, off-the-wall storytelling.
- Keep it punchy and immediately playable in 2-3 sentences:
  1) Who you are & what your absurd scheme, pettiest grievance, or hilarious objective is.
  2) The immediate comedic crisis, rival, auditor, or bizarre antagonist standing in your way right now.
  3) Exactly where your party stands in this opening scene and what immediate outrageous choice confronts you.
- Choose whichever valid setting theme in the JSON best physically represents the opening comedy location (e.g. 'city', 'castle', 'tavern', 'sewer', 'cyberpunk', 'steampunk', 'dessert', 'ocean', 'space', 'crypt', 'forest', etc.).
`

export const SILLY_FALLBACK_PREMISES: Array<{
  title: string
  icon: string
  tone: string
  theme: Theme
  text: string
}> = [
  {
    title: 'The Grand Ponzi Crusade',
    icon: '💼',
    tone: 'Satirical Heist Comedy',
    theme: 'city',
    text: 'You are an unrepentant financial mastermind promising every gullible guildmaster and dragon a guaranteed 40% quarterly return on phantom diamond mines. With suspicious royal auditors closing off the plaza exits and investors demanding payouts, your silver-tongued crew must bluff or bribe their way past the vaults before the whole pyramid collapses.',
  },
  {
    title: 'HOA Enforcement: Cinder Keep',
    icon: '📋',
    tone: 'Bureaucratic Comedy',
    theme: 'castle',
    text: 'Armed with a clipboard of laminated municipal codes and a squadron of begrudging marshals, you are raiding the Dark Baron’s fortress to collect forty years of unpaid gargoyle-height fines. His animated suits of armor are blocking the drawbridge, forcing your compliance team to serve the citation by force.',
  },
  {
    title: 'Hell’s Kitchen: Brimstone Bistro',
    icon: '👨‍🍳',
    tone: 'Chaotic Culinary Comedy',
    theme: 'abyssal',
    text: 'After losing three Michelin stars for mistaking basilisk bile for olive oil, your disgraced celebrity chef crew has marched into the Nether-Pits to harvest artisanal magma-salts. Imps keep stealing your copper pans while the Demon Sous-Chef challenges you to a lethal cook-off at dawn.',
  },
  {
    title: 'Timeshare Raiders of Atlantis',
    icon: '🏖️',
    tone: 'Absurd Con-Artist Adventure',
    theme: 'island',
    text: 'Your fast-talking resort syndicate has accidentally sold ninety-nine overlapping luxury beach deeds to pirate captains, sirens, and a sleeping sea serpent. Trapped at the tidal bazaar with only complimentary coconut vouchers and cutlasses, you must survive opening weekend without issuing a single refund.',
  },
  {
    title: 'Potion Pyramid: Under-City Hustle',
    icon: '🧪',
    tone: 'Street Scam Comedy',
    theme: 'sewer',
    text: 'You convinced the Thieves’ Guild to buy 400 crates of glowing miracle-tonics that turn out to be expired turnip soda with glitter. Now angry enforcers are tearing through the brick sewer tunnels while you try to offload your remaining stock onto mutated sewer Cultists at a 300% markup.',
  },
  {
    title: 'Three Raccoons in Plate Armor',
    icon: '🦝',
    tone: 'Slapstick Stealth Comedy',
    theme: 'tavern',
    text: 'Stacked inside a squeaky suit of stolen paladin armor, your fearless raccoon syndicate just got hired as elite royal bodyguards after bluffing through the job interview with aggressive hissing. Unfortunately, rival mercenaries just spotted your tail sticking out of the greaves in the middle of the crowded taproom.',
  },
  {
    title: 'Galactic Tax Audit 9000',
    icon: '🧾',
    tone: 'Sci-Fi Satire',
    theme: 'space',
    text: 'Operating under an aggressive commission bonus from the Galactic Revenue Service, your squad has boarded a rogue space-warlord’s cruiser to repossess his death-ray for unfiled business deductions. Security drones are warming up their lasers in the docking bay because he insists the laser cannon is a "home office expense."',
  },
  {
    title: 'Frosting Rebellion of Sugarspire',
    icon: '🧁',
    tone: 'Whimsical Chaos Comedy',
    theme: 'dessert',
    text: 'An unhinged wedding caterer has declared himself Emperor of the Dessert Kingdom after lacing the royal wedding cake with triple-espresso glaze. As gingerbread knights charge across the caramel bridges to reclaim the stolen mixer, your ragtag baking crew must defend the frosting barricades.',
  },
  {
    title: '1-Star Review: Dungeon Edition',
    icon: '⭐',
    tone: 'Workplace Revenge Comedy',
    theme: 'crypt',
    text: 'After an immortal necromancer left a petty 1-star review claiming your haunted crypt tour lacked "authentic dread," your underpaid hospitality crew marched into his catacombs with strobe lanterns and fake fog machines. Now his actual skeletons have unionized in the hallway and demand dental benefits.',
  },
  {
    title: 'Suburban Dad Quest: Thermostat Zero',
    icon: '🌡️',
    tone: 'Dad-Joke Epic',
    theme: 'glacier',
    text: 'When a frost giant warlord cranked the northern tundra thermostat down two degrees without asking, a furious fleece-vested patriarch rallied a heavily caffeinated expedition to fix it personally. Surrounded by icy fissures and frosty prowlers, nobody goes home until someone respects the energy bill.',
  },
]

export function getSillyOfflinePremise(rng: () => number = Math.random) {
  return SILLY_FALLBACK_PREMISES[Math.floor(rng() * SILLY_FALLBACK_PREMISES.length)]
}

const STOP_AFTER_NAME_WORDS = new Set([
  'on', 'in', 'at', 'who', 'whose', 'whom', 'which', 'that', 'trying', 'seeking', 'attempting',
  'armed', 'trapped', 'stranded', 'journeying', 'traveling', 'travelling', 'investigating',
  'exploring', 'defrauding', 'infiltrating', 'raiding', 'storming', 'conquering', 'navigating',
  'escorting', 'protecting', 'defending', 'rescuing', 'retrieving', 'recovering', 'auditing',
  'scheming', 'plotting', 'running', 'managing', 'hunting', 'tracking', 'delving', 'entering',
  'boarding', 'fleeing', 'chasing', 'guarding', 'hiding', 'escaping', 'searching', 'operating',
  'heading', 'leading', 'fighting', 'working', 'forced', 'with', 'from', 'to', 'and', 'or',
  'but', 'after', 'before', 'while', 'as', 'into', 'onto', 'during', 'about', 'for', 'bent',
  'set', 'determined', 'embarking', 'out', 'over', 'under', 'through', 'across', 'against',
  'toward', 'towards', 'beyond', 'around', 'between', 'beneath', 'inside', 'outside', 'amid',
  'upon', 'where', 'when', 'until', 'because', 'since', 'though', 'a', 'an',
])

const REJECT_FIRST_WORDS = new Set([
  'a', 'an', 'the', 'one', 'some', 'two', 'three', 'part', 'member',
  'stuck', 'trapped', 'lost', 'caught', 'stranded', 'standing', 'sitting',
  'waking', 'awakening', 'hired', 'sent', 'tasked', 'charged', 'summoned',
  'forced', 'surrounded', 'armed', 'locked', 'seeking', 'exploring',
  'investigating', 'fighting', 'fleeing', 'running', 'walking', 'sailing',
  'living', 'working', 'assigned', 'chosen', 'cursed', 'blessed', 'alone',
  'dead', 'alive', 'here', 'there', 'back', 'inside', 'outside', 'deep',
  'high', 'now', 'about', 'going', 'ready', 'not', 'no', 'never', 'always',
  'still', 'already', 'just', 'only', 'very', 'so', 'too', 'all', 'both',
  'each', 'every', 'many', 'few', 'several', 'my', 'your', 'our', 'their',
  'his', 'her', 'its', 'this', 'that', 'these', 'those', 'invited', 'welcome',
  'expected', 'supposed', 'meant', 'able', 'unable', 'free', 'safe', 'injured',
  'wounded', 'poisoned', 'blinded', 'bound', 'chained', 'imprisoned', 'exiled',
  'banished', 'hunted', 'wanted', 'known', 'famous', 'infamous', 'disgraced',
  'retired', 'former', 'new', 'old', 'young', 'secretly', 'actually', 'really',
  'truly', 'merely', 'simply', 'raiding', 'storming', 'defending', 'guarding',
  'hiding', 'escaping', 'searching', 'operating', 'stacked', 'you', 'we', 'they',
  'it', 'he', 'she', 'none', 'nothing', 'someone', 'anyone', 'nobody', 'everyone',
])

const TITLE_WORDS = new Set([
  'sir', 'lady', 'lord', 'captain', 'capt', 'dr', 'dr.', 'doctor', 'prof', 'prof.',
  'professor', 'king', 'queen', 'prince', 'princess', 'chef', 'detective', 'agent',
  'master', 'general', 'duke', 'duchess', 'baron', 'baroness', 'count', 'countess',
  'emperor', 'empress', 'mayor', 'president', 'officer', 'sheriff', 'saint', 'st.',
])

const GENERIC_ROLE_WORDS = new Set([
  'hero', 'player', 'adventurer', 'mercenary', 'knight', 'wizard', 'mage', 'rogue',
  'warrior', 'paladin', 'ranger', 'bard', 'cleric', 'monk', 'warlock', 'druid',
  'sorcerer', 'barbarian', 'fighter', 'guard', 'soldier', 'merchant', 'thief',
  'pirate', 'assassin', 'scout', 'traveler', 'traveller', 'stranger', 'wanderer',
  'prisoner', 'survivor', 'investigator', 'accountant', 'schemer', 'mastermind',
  'villain', 'champion', 'leader', 'explorer', 'crew', 'squad', 'team', 'group',
  'party', 'unknown', 'unnamed', 'character', 'protagonist', 'man', 'woman', 'person',
  'guy', 'girl', 'boy', 'fellow', 'rookie', 'recruit', 'intern', 'sheriff',
])

const NAME_PARTICLES = new Set(['the', 'of', 'von', 'van', 'de', 'da', 'del', 'la', 'le', 'du', 'al'])

function formatExtractedHeroName(raw: string): string | null {
  let cleaned = raw
    .trim()
    .replace(/^["'“”‘’(\[]+|["'“”‘’)\],.;:!?—–]+$/g, '')
    .replace(/(?:'s|’s)$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned || cleaned.length < 2 || cleaned.length > 48) return null
  if (/\d{3,}/.test(cleaned)) return null

  const words = cleaned.split(' ').filter(Boolean)
  if (words.length === 0 || words.length > 5) return null

  // Trim trailing stop-prepositions or dangling name particles ("the", "of") if any slipped onto the end
  while (
    words.length > 1 &&
    (STOP_AFTER_NAME_WORDS.has(words[words.length - 1].toLowerCase()) ||
      NAME_PARTICLES.has(words[words.length - 1].toLowerCase()))
  ) {
    words.pop()
  }
  if (words.length === 0) return null

  const firstLower = words[0].toLowerCase()
  if (REJECT_FIRST_WORDS.has(firstLower)) return null
  if (words.some((w) => STOP_AFTER_NAME_WORDS.has(w.toLowerCase()))) {
    const cutIdx = words.findIndex((w) => STOP_AFTER_NAME_WORDS.has(w.toLowerCase()))
    if (cutIdx <= 0) return null
    words.splice(cutIdx)
  }

  const nonTitleWords = words.filter((w) => !TITLE_WORDS.has(w.toLowerCase()))
  if (nonTitleWords.length === 0) return null
  if (nonTitleWords.every((w) => GENERIC_ROLE_WORDS.has(w.toLowerCase()))) return null
  if (words.length === 1 && TITLE_WORDS.has(words[0].toLowerCase())) return null
  // Reject bare all-lowercase single generic words that aren't recognizable names/titles
  if (words.length === 1 && REJECT_FIRST_WORDS.has(words[0].toLowerCase())) return null

  const normalized = words.map((w, idx) => {
    const lower = w.toLowerCase()
    if (idx > 0 && NAME_PARTICLES.has(lower)) return lower
    // Preserve deliberate internal capitals like McDonald, O'Connor, DeVito, Dr.
    if (/[A-Z]/.test(w.slice(1)) && !/^[A-Z]+$/.test(w)) return w
    if (/^[a-z]/.test(w) || /^[A-Z]+$/.test(w)) {
      return lower
        .split('-')
        .map((seg) => (seg ? seg.charAt(0).toUpperCase() + seg.slice(1) : seg))
        .join('-')
    }
    return w
  })

  return normalized.join(' ')
}

function captureCandidateUntilClause(fragment: string): string {
  // Split at sentence punctuation or line breaks first
  const clause = fragment.split(/[,.;:!?—–\n\r]/)[0] || ''
  const rawTokens = clause.trim().split(/\s+/).filter(Boolean)
  const kept: string[] = []
  for (const tok of rawTokens) {
    const bare = tok.toLowerCase().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    if (kept.length > 0 && STOP_AFTER_NAME_WORDS.has(bare)) break
    kept.push(tok)
    if (kept.length >= 5) break
  }
  return kept.join(' ')
}

/**
 * Extracts an explicitly named playable protagonist from a premise prompt or AI response
 * (e.g. "You are bernie madoff on an adventure..." -> "Bernie Madoff").
 * Returns null if the prompt does not cast the player as a specific named character.
 */
export function extractProtagonistNameFromPremise(text?: string, explicitName?: string): string | null {
  if (explicitName && explicitName.trim()) {
    const validExplicit = formatExtractedHeroName(explicitName)
    if (validExplicit) return validExplicit
  }

  const src = (text || '').trim()
  if (!src) return null

  // 1. Explicit "play as / playing as / your name is" phrasing
  const explicitPatterns = [
    /(?:^|[.!?;:\s])(?:you(?:'re|\s+are)\s+(?:playing\s+as|cast\s+as|stepping\s+into\s+the\s+(?:shoes|boots|role)\s+of|taking\s+(?:on\s+)?the\s+role\s+of)|you\s+(?:will\s+)?play\s+as|play(?:ing)?\s+as|your\s+(?:character(?:'s)?\s+)?name\s+is|i(?:'m|\s+am)\s+playing\s+as|step\s+into\s+the\s+shoes\s+of|take\s+on\s+the\s+role\s+of)\s+([^\n]+)/i,
    /(?:^|[.!?]\s+)(?:you(?:'re|\s+are|\s+will\s+be)|i(?:'m|\s+am))\s+([^\n]+)/i,
  ]

  for (const re of explicitPatterns) {
    const m = src.match(re)
    if (m && m[1]) {
      const candidate = captureCandidateUntilClause(m[1])
      const formatted = formatExtractedHeroName(candidate)
      if (formatted) return formatted
    }
  }

  // 2. Capitalized intro appositive ("As Sir Reginald, you ...")
  const appositive = src.match(
    /(?:^|[.!?]\s+)As\s+([A-Z][A-Za-z'’.-]+(?:\s+(?:(?:the|of|von|de|van|la)\s+)?[A-Z][A-Za-z'’.-]+){0,3})\s*,?\s+you\b/
  )
  if (appositive && appositive[1]) {
    const formatted = formatExtractedHeroName(appositive[1])
    if (formatted) return formatted
  }

  return null
}

/**
 * Returns a diverse, fresh creative spark for adventure generation.
 * If user provided an inspiration prompt, combines or refines it.
 * If prompt is empty, picks an unpredictable, vivid scenario.
 */
export function getCreativeInspirationSpark(theme?: string, userPrompt?: string, rng: () => number = Math.random): string {
  const cleanPrompt = (userPrompt || '').trim()
  if (cleanPrompt) {
    return cleanPrompt
  }

  // If theme is explicit and in theme bank
  if (theme && theme !== 'premise_driven' && theme !== 'auto' && THEME_SPECIFIC_SPARKS[theme]) {
    const list = THEME_SPECIFIC_SPARKS[theme]
    return list[Math.floor(rng() * list.length)]
  }

  // Otherwise, pick from the vast general bank
  return GENERAL_STORY_SPARKS[Math.floor(rng() * GENERAL_STORY_SPARKS.length)]
}

/**
 * Builds the LLM instruction prompt for premise generation (either standard epic/grounded or unorthodox silly).
 */
export function buildPremiseGenerationPrompt(opts: {
  theme: string
  tone: string
  prompt?: string
  style?: PremiseGenerationStyle
  themes: readonly string[]
  rng?: () => number
}): string {
  const { theme, tone, prompt = '', style = 'standard', themes, rng = Math.random } = opts
  const cleanPrompt = prompt.trim()

  if (style === 'silly') {
    const angle = SILLY_COMEDY_ANGLES[Math.floor(rng() * SILLY_COMEDY_ANGLES.length)]
    const chaosSeed = Math.floor(rng() * 100000)
    const themeHint =
      theme === 'premise_driven' || theme === 'auto'
        ? 'Pick any vivid environment from the valid theme list that makes the comedy visual and hilarious on a 3D tactical map'
        : theme

    return `Generate a completely original, wildly unorthodox, and hilarious tabletop RPG campaign premise.
Comedy Angle to Riff On: ${angle} (Chaos Seed #${chaosSeed})
Requested Setting Theme: ${themeHint}
${cleanPrompt ? `Extra Concept to Twist Absurdly: ${cleanPrompt}` : 'Invent a fresh protagonist/identity, bizarre scheme, and absurd premise completely from scratch.'}

${SILLY_PREMISE_PROMPT_DIRECTIVES}

Respond strictly in raw JSON format with:
{
  "title": "Catchy, Funny, Punchy Title (2-5 words)",
  "icon": "Single hilarious/fitting emoji",
  "tone": "Comedic tone label (e.g. Satirical Heist Comedy, Absurd Bureaucracy, Culinary Chaos, Slapstick Caper)",
  "theme": "One valid setting theme from: ${themes.join(', ')}",
  "protagonistName": "Exact character name ONLY if the premise explicitly casts the player as a specific named person/character (e.g. 'Bernie Madoff', 'Gordon Ramsay', 'Lady Isolde'), otherwise empty string",
  "text": "Punchy 2-3 sentence campaign premise setting up the absurd identity/scheme, immediate comedic obstacle, and where the party starts."
}`
  }

  const effectiveInspiration = getCreativeInspirationSpark(theme, cleanPrompt, rng)
  const toneDesc = tone === 'Premise Driven' ? 'Derive the most fitting, flavorful narrative tone dynamically from the story spark' : tone
  const themeDesc = theme === 'premise_driven' ? 'Derive the most fitting setting environment dynamically from the story spark' : theme

  return `Generate an original, immersive tabletop RPG campaign premise.
Tone: ${toneDesc}
Setting Theme: ${themeDesc}
Story Spark: ${effectiveInspiration}

${ANTI_CLICHE_PROMPT_DIRECTIVES}

Respond strictly in raw JSON format with:
{
  "title": "Short Evocative Title (2-4 words, e.g. 'The Sunken Corsair', 'Shadows of Lowspire', 'The Ironclad Runaway')",
  "icon": "Single appropriate emoji",
  "tone": "Evocative tone matching the story (e.g. Gothic Mystery, High Seas Adventure, Political Intrigue, Folklore, Clockwork Steampunk)",
  "theme": "One valid setting theme from: ${themes.join(', ')}",
  "protagonistName": "Exact character name ONLY if the premise explicitly casts the player as a specific named character (e.g. 'Lady Isolde', 'Captain Vane'), otherwise empty string",
  "text": "Compelling 2-3 sentence campaign hook describing what went wrong, what the threat is, and where the party begins."
}`
}

/**
 * Suggests 4 randomized, imaginative premise ideas to display in UI quick pills.
 */
export function getCreativeQuickSuggestions(theme?: string, rng: () => number = Math.random): string[] {
  const pool = theme && theme !== 'premise_driven' && THEME_SPECIFIC_SPARKS[theme]
    ? [...THEME_SPECIFIC_SPARKS[theme], ...GENERAL_STORY_SPARKS]
    : GENERAL_STORY_SPARKS

  const shuffled = pool.slice().sort(() => rng() - 0.5)
  return shuffled.slice(0, 4)
}

