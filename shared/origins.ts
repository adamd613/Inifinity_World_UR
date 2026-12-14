/** Character origins (backgrounds) and companion personalities. Original content. */
import type { Attribute, ArchetypeId, Item, Theme } from './types.js'

export interface Origin {
  id: string
  name: string
  icon: string
  bonus: Partial<Record<Attribute, number>>
  description: string
  startingItem: Item
}

export const ORIGINS: Origin[] = [
  {
    id: 'exiled_noble',
    name: 'Exiled Noble',
    icon: '👑',
    bonus: { presence: 1 },
    description: 'Stripped of title and lands by a rival house. You still remember how to command a room.',
    startingItem: { name: 'Signet of a Fallen House', quantity: 1, kind: 'treasure', description: 'Opens doors among those who remember your name.' },
  },
  {
    id: 'ashwaste_survivor',
    name: 'Ash-Waste Survivor',
    icon: '🌋',
    bonus: { resilience: 1 },
    description: 'You crossed the cinder plains alone when your caravan burned. Little frightens you anymore.',
    startingItem: { name: 'Charred Waterskin', quantity: 1, kind: 'misc', description: 'Never quite empty. Nobody knows why.' },
  },
  {
    id: 'wandering_scholar',
    name: 'Wandering Scholar',
    icon: '📜',
    bonus: { intellect: 1 },
    description: 'A seeker of lost libraries and forbidden footnotes. Your satchel weighs more than your sword.',
    startingItem: { name: 'Annotated Atlas', quantity: 1, kind: 'scroll', description: 'Marginalia hint at places that should not exist.' },
  },
  {
    id: 'street_shadow',
    name: 'Street Shadow',
    icon: '🗝️',
    bonus: { agility: 1 },
    description: 'Raised in the gutters of Lowspire. Every lock is a puzzle and every pocket a promise.',
    startingItem: { name: 'Lockpick Roll', quantity: 1, kind: 'misc', description: 'Fine picks wrapped in oiled leather.' },
  },
  {
    id: 'temple_foundling',
    name: 'Temple Foundling',
    icon: '🕯️',
    bonus: { awareness: 1 },
    description: 'Left on the steps of the Lantern Temple as a babe. You hear things in the silence others miss.',
    startingItem: { name: 'Lantern Charm', quantity: 1, kind: 'misc', description: 'Glows faintly near the restless dead.' },
  },
  {
    id: 'pit_fighter',
    name: 'Pit Fighter',
    icon: '🥊',
    bonus: { might: 1 },
    description: 'You bled for coin in the fighting pits of Karst. The crowd still chants your name in your dreams.',
    startingItem: { name: 'Champion\'s Belt', quantity: 1, kind: 'armor', description: 'Dented, gaudy, and yours.' },
  },
]

export function getOrigin(id?: string): Origin | undefined {
  return ORIGINS.find((o) => o.id === id)
}

export const COMPANION_BIOS: Record<ArchetypeId, string> = {
  vanguard: 'Brannoc Ironvow — a gruff ex-legionnaire with a soft spot for strays. Speaks little, swears often, never retreats.',
  shadowblade: 'Sable Wren — a sardonic thief with a hidden debt to a dangerous guild. Quick with a joke and quicker with a knife.',
  arcanist: 'Ilyra Vey — a brilliant, impatient mage hunting the source of the Infinity Rift. Treats danger as a research opportunity.',
  warden: 'Oswin Thale — a gentle, weary oathkeeper who lost his order to the Hollow Star. Believes everyone can be redeemed.',
  ranger: 'Kaelan Bramblethorne — a quiet frontiersman with a scarred hawk on his gauntlet. Can track an assassin through running water.',
  bard: 'Lyra Featherquill — a quick-witted traveling satirist and skald. Knows the royal secrets of three kingdoms and sings them with venomous delight.',
  warlock: 'Malakor the Bound — a sombre occultist chained to a pact with an enigmatic void patron. Seeks liberation through eldritch power.',
  monk: 'Master Jian — a serene martial ascetic whose hands strike with the force of shattering iron. Walks the rifts to restore universal equilibrium.',
}

export interface PremisePreset {
  id: string
  title: string
  shortLabel?: string
  icon: string
  tone: string
  theme: Theme | 'premise_driven'
  text: string
  protagonistName?: string
  startingLevel?: number
  preferredLayout?: import('./types.js').SceneLayout | 'auto'
  preferredWaterway?: import('./types.js').SceneSpec['waterway']
  preferredVerticality?: import('./types.js').SceneSpec['verticality']
}

export const PREMISE_PRESETS: PremisePreset[] = [
  {
    id: 'cozy_tavern',
    title: 'The Hearth & Tankard',
    shortLabel: 'Tavern',
    icon: '🍺',
    tone: 'Warm & Lively',
    theme: 'tavern',
    text: 'Seeking refuge from a chilly autumn rain, you step into the bustling warmth of the Hearth & Tankard tavern. The smell of spiced stew fills the air, friendly patrons toast near the fireplace, and the barkeep waves you toward the counter with a knowing smile.',
  },
  {
    id: 'deep_woods',
    title: 'Camp in the Whispering Woods',
    shortLabel: 'Whispering Woods',
    icon: '🌲',
    tone: 'Mysterious',
    theme: 'forest',
    text: 'Deep within the ancient canopy of the Whispering Woods, you and your companion have made camp beside an old stone trail. Firelight dances across towering pine trunks as a friendly wandering ranger shares trail bread and whispers of strange tracks ahead.',
  },
  {
    id: 'oakhaven_village',
    title: 'Crossroads of Oakhaven',
    shortLabel: 'Village Crossroads',
    icon: '🏡',
    tone: 'Adventurous',
    theme: 'village',
    text: 'You arrive at the sunlit market square of Oakhaven village. Merchants hawk fresh provisions around the town well, colorful cloth banners flutter in the breeze, and the watch captain is eagerly scouting for brave adventurers.',
  },
  {
    id: 'luminous_caverns',
    title: 'The Luminous Grotto',
    shortLabel: 'Crystal Grotto',
    icon: '💎',
    tone: 'Eerie & Beautiful',
    theme: 'cavern',
    text: 'A sudden tremor opened a descent into a subterranean wonder: a vast limestone cavern glowing with violet crystal clusters and subterranean spring water, where a lone dwarven prospector has set up a forward outpost.',
  },
  {
    id: 'sunken_crypt',
    title: 'The Sunken Crypt of Ash',
    shortLabel: 'Sunken Crypt',
    icon: '💀',
    tone: 'Dark & Foreboding',
    theme: 'crypt',
    text: 'You stand before the breached seal of an ancient catacomb. Cold air drifts up from the stone staircase, carrying the faint scent of ancient incense and dust. In the gloom ahead, forgotten sarcophagi await.',
  },
  {
    id: 'rift',
    title: 'The Infinity Rift',
    shortLabel: 'Infinity Rift',
    icon: '🌀',
    tone: 'Epic',
    theme: 'ruins',
    text: 'A wound in the sky has opened above the frontier. Arcane energy hums among the shattered pillars of an ancient waygate where the party awakens with no memory of how they crossed the threshold.',
  },
  {
    id: 'golem_heist',
    title: 'The Clockwork Temple',
    shortLabel: 'Clockwork Temple',
    icon: '⚙️',
    tone: 'Intrigue',
    theme: 'temple',
    text: 'Sunlight filters through golden clerestory windows onto polished sandstone colonnades. An eccentric patron has hired you to retrieve an ancient chronometer from within this sacred sanctuary before the hour strikes.',
  },
  {
    id: 'hollow_star',
    title: 'Mists of the Murky Mire',
    shortLabel: 'Murky Mire',
    icon: '🌑',
    tone: 'Gothic Horror',
    theme: 'swamp',
    text: 'Sickly green mist clings to the water channels of the Grey Hollow marshland. Gnarled deadwood branches claw at the sky, and strange chants echo from an overgrown stone altar deeper in the bogs.',
  },
  {
    id: 'sky_gardens',
    title: 'The Floating Gardens of Aetheria',
    shortLabel: 'Sky Gardens',
    icon: '☁️',
    tone: 'Breathtaking & Celestial',
    theme: 'sky',
    text: 'High above the clouds, you stand upon a magnificent floating island garden of white marble, luminous flora, and cascading waterfalls that plunge into the endless blue sky below. A gentle warm breeze carries the sound of distant temple bells.',
  },
  {
    id: 'abyssal_rift',
    title: 'The Abyssal Nether-Chasm',
    shortLabel: 'Abyssal Chasm',
    icon: '🔥',
    tone: 'Grim & Apocalyptic',
    theme: 'abyssal',
    text: 'Jagged obsidian crags overlook a churning lake of brimstone and demon fire. Crimson rifts rip across the suffocating black sky as fiendish whispers claw at your sanity and monstrous silhouettes stir in the smoke.',
  },
  {
    id: 'deep_space',
    title: 'The Deep Space Expanse',
    shortLabel: 'Deep Space',
    icon: '✨',
    tone: 'Cosmic & Mind-Bending',
    theme: 'space',
    text: 'You awaken upon an ancient starmetal asteroid platform drifting through the silent, velvet vacuum of deep space. Glittering nebulae of violet and cyan swirl around you, and distant constellations guide your path toward alien secrets.',
  },
  {
    id: 'celestial_court',
    title: 'The Empyrean Court',
    shortLabel: 'Empyrean Court',
    icon: '☀️',
    tone: 'Mythic & Radiant',
    theme: 'celestial',
    text: 'Golden dawnlight blazes across the marble colonnades of the Empyrean Court. An ancient solar decree has summoned your party before the Archons as a shadow encroaches upon the higher spheres.',
  },
  {
    id: 'modern_metropolis',
    title: 'Blackout in Metro Central',
    shortLabel: 'Modern City',
    icon: '🏙️',
    tone: 'Urban Thriller',
    theme: 'city',
    text: 'Streetlights flicker above wet asphalt avenues as an emergency lockdown seals the downtown financial district. Between towering glass skyscrapers, parked cruisers, and barricaded subway entrances, an occult conspiracy stirs in the heart of the metropolis.',
  },
  {
    id: 'futuristic_cyber_city',
    title: 'Protocol Zero: Neo-Veridia',
    shortLabel: 'Futuristic City',
    icon: '🌆',
    tone: 'Cyberpunk Sci-Fi',
    theme: 'cyberpunk',
    text: 'Towering holographic billboards and neon arcology spires pierce the rain-slicked night of Neo-Veridia. Beneath anti-gravity hover-lanes and humming plasma pylons, your crew intercepts a rogue AI broadcast that could topple the Megacorp directorate.',
  },
  {
    id: 'steampunk_aetherworks',
    title: 'Gears of the Brass Citadel',
    shortLabel: 'Steampunk City',
    icon: '⚙️',
    tone: 'Clockwork & Aetherpunk',
    theme: 'steampunk',
    text: 'Plumes of white steam billow across riveted iron sky-bridges and Victorian cobblestone avenues. Between roaring copper boilers, interlocking clockwork gears, and moored dirigibles at the Grand Airship Dock, a saboteur threatens to overload the city’s central Aether-Dynamo.',
  },
  {
    id: 'sanguine_court',
    title: 'Crimson Masquerade of the Sanguine Spire',
    shortLabel: 'Sanguine Court',
    icon: '🩸',
    tone: 'Gothic Vampire Horror',
    theme: 'sanguine',
    text: 'Behind the iron-spiked portcullis of the ancestral vampire redoubt, dark crimson velvet banners drape obsidian pillars. Bubbling blood fountains cast eerie ruby ripples across ebony coffins and ornate candelabras as the Crimson Regent invites you to an unholy midnight pact.',
  },
  {
    id: 'castle_high_keep',
    title: 'Crown and Iron of the High Castle',
    shortLabel: 'High Castle',
    icon: '🏰',
    tone: 'High Medieval Fantasy',
    theme: 'castle',
    text: 'Towering stone turrets and crenellated battlements overlook the royal keep. Within the sovereign throne hall, suits of gleaming full plate flank the drawbridge winch and heraldic banners as loyalists rally against an encroaching treason.',
  },
  {
    id: 'sewer_undercity',
    title: 'Shadows of the Sunken Under-Sewers',
    shortLabel: 'Under-Sewers',
    icon: '🐀',
    tone: 'Grimdark Subterranean',
    theme: 'sewer',
    text: 'Beneath the great metropolis lies a labyrinth of dripping brick aqueducts, rusted iron valves, and mossy culverts. Toxic green sludge leaks from corroded barrels as scurrying vermin and mutant abominations gather in the stagnant cisterns.',
  },
  {
    id: 'mountain_peaks',
    title: 'Ascent of the Frost-Crag Spire',
    shortLabel: 'Mountain Peaks',
    icon: '🏔️',
    tone: 'Alpine Wilderness Survival',
    theme: 'mountain',
    text: 'Biting blizzards whip across razor-sharp granite crags and twisted alpine pines. Beyond swaying hemp rope bridges and ancient rock cairns, a sacred mountain shrine holds secrets guarded by the unforgiving elements.',
  },
  {
    id: 'plains_prairie',
    title: 'Windmills of the Golden Prairie',
    shortLabel: 'Golden Plains',
    icon: '🌾',
    tone: 'Frontier Adventure',
    theme: 'plains',
    text: 'Endless golden grasslands stretch to the horizon under a vast open sky. Creaking wooden windmills turn with the prairie breeze past rolled haystacks, rustic split-rail fences, and silent scarecrows hiding ancient earth spirits.',
  },
  {
    id: 'dessert_confection',
    title: 'Sweet Wonders of the Confection Realm',
    shortLabel: 'Dessert Kingdom',
    icon: '🍰',
    tone: 'Whimsical Fantasy',
    theme: 'dessert',
    text: 'Step into an enchanted wonderland carved from giant cupcakes, candy canes, and gingerbread battlements. Pink frosting fountains trickle over crystalline sugar boulders under a canopy of rainbow lollipop trees.',
  },
  {
    id: 'desert_oasis',
    title: 'Whispering Sands of the Sunbaked Dune',
    shortLabel: 'Arid Desert',
    icon: '🏜️',
    tone: 'Desert Expedition',
    theme: 'desert',
    text: 'Sunlight blazes down upon endless undulating sand dunes and weathered sandstone pillars. Towering saguaro cacti stand sentinel over a hidden oasis well and nomadic silk tents where ancient desert relics lie buried.',
  },
]

