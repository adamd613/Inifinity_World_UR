/**
 * Infinity World - Equipment & Gear System
 * Inspired by Baldur's Gate 3 and D&D 5e tabletop mechanics.
 */

import type { Entity, Item, EquipmentSlot, EquippedGear, ItemBonus, ArchetypeId, WeaponStyle, HeadgearType } from './types.js'

export const EQUIPMENT_SLOTS: { id: EquipmentSlot; label: string; icon: string; description: string }[] = [
  { id: 'mainHand', label: 'Main Hand', icon: '⚔️', description: 'Primary weapon, staff, bow, or two-handed greatsword' },
  { id: 'offHand', label: 'Off-Hand', icon: '🛡️', description: 'Shield, focus orb, magical tome, or secondary dagger' },
  { id: 'armor', label: 'Armor / Robes', icon: '🦺', description: 'Chestplate, chainmail, studded leather, or enchanted robes' },
  { id: 'head', label: 'Headgear', icon: '🪖', description: 'Helm, traveler hood, wizard hat, or enchanted circlet' },
  { id: 'accessory', label: 'Accessory', icon: '💍', description: 'Ring, amulet, cloak, elven boots, or talisman' },
]

/**
 * Determine the appropriate equipment slot for an item based on its explicit slot or keywords.
 */
export function inferItemSlot(item: Item): EquipmentSlot {
  if (item.slot) return item.slot

  const name = item.name.toLowerCase()
  const desc = (item.description || '').toLowerCase()
  const kind = item.kind

  // 1. Off-Hand
  if (
    name.includes('shield') ||
    name.includes('buckler') ||
    name.includes('focus orb') ||
    name.includes('spellbook') ||
    name.includes('tome') ||
    desc.includes('off-hand') ||
    desc.includes('shield')
  ) {
    return 'offHand'
  }

  // 2. Headgear
  if (
    name.includes('helm') ||
    name.includes('hood') ||
    name.includes('circlet') ||
    name.includes('crown') ||
    name.includes('wizard hat') ||
    name.includes('bascinet') ||
    name.includes('diadem') ||
    name.includes('headband') ||
    name.includes('cowl') ||
    name.includes('cap') ||
    desc.includes('headgear') ||
    desc.includes('worn on head')
  ) {
    return 'head'
  }

  // 3. Armor
  if (
    name.includes('plate') ||
    name.includes('mail') ||
    name.includes('cuirass') ||
    name.includes('hauberk') ||
    name.includes('tunic') ||
    name.includes('robe') ||
    name.includes('breastplate') ||
    name.includes('jerkin') ||
    name.includes('vest') ||
    name.includes('doublet') ||
    desc.includes('body armor')
  ) {
    return 'armor'
  }

  // 4. Accessory
  if (
    name.includes('ring') ||
    name.includes('amulet') ||
    name.includes('pendant') ||
    name.includes('necklace') ||
    name.includes('cloak') ||
    name.includes('boots') ||
    name.includes('gloves') ||
    name.includes('belt') ||
    name.includes('bracers') ||
    name.includes('talisman') ||
    desc.includes('accessory') ||
    desc.includes('worn around')
  ) {
    return 'accessory'
  }

  // 5. Main Hand (Weapons)
  if (
    kind === 'weapon' ||
    name.includes('sword') ||
    name.includes('blade') ||
    name.includes('dagger') ||
    name.includes('bow') ||
    name.includes('staff') ||
    name.includes('axe') ||
    name.includes('mace') ||
    name.includes('hammer') ||
    name.includes('scythe') ||
    name.includes('spear') ||
    name.includes('javelin') ||
    name.includes('wand') ||
    name.includes('crossbow')
  ) {
    return 'mainHand'
  }

  // Fallbacks by kind
  if ((kind as string) === 'armor') return 'armor'
  if ((kind as string) === 'weapon') return 'mainHand'
  return 'accessory'
}

/**
 * Check whether an item can be equipped by characters.
 */
export function isItemEquipable(item: Item): boolean {
  if (item.kind === 'potion' || item.kind === 'scroll' || item.kind === 'key') return false
  const name = item.name.toLowerCase()
  if (name.includes('potion') || name.includes('draught') || name.includes('ration') || name.includes('food') || name.includes('key')) {
    return false
  }
  return true
}

/**
 * Infer mechanical stat bonuses for an item if not explicitly given.
 */
export function getItemBonuses(item: Item): ItemBonus {
  if (item.bonuses && Object.keys(item.bonuses).length > 0) {
    return item.bonuses
  }

  const slot = inferItemSlot(item)
  const name = item.name.toLowerCase()
  const bonuses: ItemBonus = {}

  if (slot === 'offHand') {
    if (name.includes('orb') || name.includes('tome')) {
      bonuses.intellect = 1
    } else {
      bonuses.defense = 2 // Standard 5e Shield +2 AC
    }
  } else if (slot === 'armor') {
    if (name.includes('plate') || name.includes('heavy') || name.includes('cuirass')) {
      bonuses.defense = 3
    } else if (name.includes('robe') || name.includes('cloth')) {
      bonuses.defense = 1
      bonuses.intellect = 1
    } else if (name.includes('leather') || name.includes('hide')) {
      bonuses.defense = 1
      bonuses.agility = 1
    } else {
      bonuses.defense = 2
    }
  } else if (slot === 'head') {
    if (name.includes('wizard') || name.includes('circlet')) {
      bonuses.intellect = 1
    } else if (name.includes('hood') || name.includes('cowl')) {
      bonuses.agility = 1
    } else {
      bonuses.defense = 1
    }
  } else if (slot === 'mainHand') {
    if (name.includes('staff') || name.includes('wand')) {
      bonuses.intellect = 1
    } else if (name.includes('dagger') || name.includes('bow') || name.includes('finesse')) {
      bonuses.agility = 1
    } else {
      bonuses.might = 1
    }
  } else if (slot === 'accessory') {
    if (name.includes('protection') || name.includes('ward')) {
      bonuses.defense = 1
    } else if (name.includes('fortitude') || name.includes('vitality') || name.includes('health')) {
      bonuses.resilience = 1
      bonuses.maxHp = 5
    } else if (name.includes('speed') || name.includes('haste') || name.includes('striding')) {
      bonuses.speed = 1
    } else if (name.includes('mind') || name.includes('intellect')) {
      bonuses.intellect = 1
    } else {
      bonuses.presence = 1
    }
  }

  return bonuses
}

/**
 * Infer 3D weapon style corresponding to an equipped main hand weapon.
 */
export function inferWeaponStyleFromItem(item: Item): WeaponStyle | undefined {
  if (item.weaponStyle) return item.weaponStyle
  const name = item.name.toLowerCase()
  if (name.includes('dagger')) return 'dual_daggers'
  if (name.includes('bow') || name.includes('crossbow')) return 'bow'
  if (name.includes('staff')) return 'staff'
  if (name.includes('greatsword') || name.includes('claymore') || name.includes('halberd') || name.includes('two-handed')) return 'greatsword'
  if (name.includes('wand') || name.includes('orb')) return 'wand_orb'
  if (name.includes('sword') || name.includes('blade') || name.includes('mace') || name.includes('axe') || name.includes('hammer')) return 'sword_shield'
  return undefined
}

/**
 * Infer 3D headgear style corresponding to an equipped head item.
 */
export function inferHeadgearFromItem(item: Item): HeadgearType | undefined {
  if (item.headgearType) return item.headgearType
  const name = item.name.toLowerCase()
  if (name.includes('visor') || name.includes('cyber') || name.includes('neural') || name.includes('tachyon')) return 'scifi_visor'
  if (name.includes('goggle') || name.includes('artificer') || name.includes('clockwork') || name.includes('brass')) return 'brass_goggles'
  if (name.includes('winged') || name.includes('valkyrie') || name.includes('seraph')) return 'winged_helm'
  if (name.includes('horned') || name.includes('viking') || name.includes('berserker')) return 'horned_helm'
  if (name.includes('circlet') || name.includes('tiara') || name.includes('diadem')) return 'circlet'
  if (name.includes('beret') || name.includes('plume')) return 'feather_beret'
  if (name.includes('tricorn') || name.includes('pirate') || name.includes('captain')) return 'tricorn'
  if (name.includes('halo')) return 'halo'
  if (name.includes('wizard')) return 'wizard_hat'
  if (name.includes('hood') || name.includes('cowl')) return 'hood'
  if (name.includes('crown') || name.includes('antler')) return 'antler_crown'
  if (name.includes('helm') || name.includes('helmet') || name.includes('cap')) return 'helm'
  return undefined
}

/**
 * Calculate total mechanical bonuses granted by all equipped gear.
 */
export function getGearTotalBonuses(equipment?: EquippedGear): ItemBonus {
  const totals: ItemBonus = {
    defense: 0,
    speed: 0,
    maxHp: 0,
    might: 0,
    agility: 0,
    resilience: 0,
    intellect: 0,
    awareness: 0,
    presence: 0,
  }

  if (!equipment) return totals

  for (const item of Object.values(equipment)) {
    if (!item) continue
    const b = getItemBonuses(item)
    if (b.defense) totals.defense = (totals.defense || 0) + b.defense
    if (b.speed) totals.speed = (totals.speed || 0) + b.speed
    if (b.maxHp) totals.maxHp = (totals.maxHp || 0) + b.maxHp
    if (b.might) totals.might = (totals.might || 0) + b.might
    if (b.agility) totals.agility = (totals.agility || 0) + b.agility
    if (b.resilience) totals.resilience = (totals.resilience || 0) + b.resilience
    if (b.intellect) totals.intellect = (totals.intellect || 0) + b.intellect
    if (b.awareness) totals.awareness = (totals.awareness || 0) + b.awareness
    if (b.presence) totals.presence = (totals.presence || 0) + b.presence
  }

  return totals
}

/**
 * Internal helper to apply or remove an item's stat bonuses directly on an Entity.
 */
function applyItemBonusesToEntity(entity: Entity, bonuses: ItemBonus | undefined, sign: 1 | -1): void {
  if (!bonuses) return
  if (bonuses.defense) {
    entity.defense = Math.max(1, (entity.defense || 10) + sign * bonuses.defense)
  }
  if (bonuses.speed) {
    entity.speed = Math.max(2, (entity.speed || 6) + sign * bonuses.speed)
  }
  if (bonuses.maxHp) {
    entity.maxHp = Math.max(1, (entity.maxHp || 10) + sign * bonuses.maxHp)
    if (sign > 0) {
      entity.hp = Math.min(entity.maxHp, (entity.hp || 1) + bonuses.maxHp)
    } else {
      entity.hp = Math.min(entity.maxHp, entity.hp)
    }
  }
  if (entity.attributes) {
    if (bonuses.might) entity.attributes.might = Math.max(1, (entity.attributes.might || 10) + sign * bonuses.might)
    if (bonuses.agility) entity.attributes.agility = Math.max(1, (entity.attributes.agility || 10) + sign * bonuses.agility)
    if (bonuses.resilience) entity.attributes.resilience = Math.max(1, (entity.attributes.resilience || 10) + sign * bonuses.resilience)
    if (bonuses.intellect) entity.attributes.intellect = Math.max(1, (entity.attributes.intellect || 10) + sign * bonuses.intellect)
    if (bonuses.awareness) entity.attributes.awareness = Math.max(1, (entity.attributes.awareness || 10) + sign * bonuses.awareness)
    if (bonuses.presence) entity.attributes.presence = Math.max(1, (entity.attributes.presence || 10) + sign * bonuses.presence)
  }
}

/**
 * Enriches an Item (such as one awarded by the AI DM) with inferred slot, stat bonuses, and rarity if equipable.
 */
export function enrichItemStats(item: Item): Item {
  const clone: Item = { ...item }
  if (!isItemEquipable(clone)) {
    return clone
  }
  const slot = clone.slot || inferItemSlot(clone)
  const bonuses = clone.bonuses && Object.keys(clone.bonuses).length > 0 ? clone.bonuses : getItemBonuses(clone)
  const totalBonusPoints = Object.values(bonuses).reduce((acc, v) => acc + Math.abs(v || 0), 0)
  const rarity =
    clone.rarity ||
    (totalBonusPoints >= 4 ? 'legendary' : totalBonusPoints >= 3 ? 'epic' : totalBonusPoints >= 2 ? 'rare' : 'uncommon')
  return {
    ...clone,
    slot,
    bonuses,
    rarity,
  }
}

/**
 * Equip an item onto a character entity, swapping any previously equipped item into party inventory
 * and updating the entity's live combat stats (defense, speed, maxHp, attributes).
 */
export function equipItemToEntity(
  entity: Entity,
  item: Item,
  targetSlot?: EquipmentSlot,
  inventory: Item[] = []
): { updatedEntity: Entity; updatedInventory: Item[]; unequippedItem?: Item } {
  const slot = targetSlot || inferItemSlot(item)
  const bonuses = getItemBonuses(item)
  const itemToEquip: Item = {
    ...item,
    quantity: 1,
    slot,
    bonuses,
  }

  const updatedEntity: Entity = JSON.parse(JSON.stringify(entity))
  if (!updatedEntity.equipment) {
    updatedEntity.equipment = {}
  }

  // 1. Remove previous item from slot if present and subtract its bonuses
  let unequippedItem: Item | undefined = updatedEntity.equipment[slot]
  let updatedInventory: Item[] = JSON.parse(JSON.stringify(inventory))

  if (unequippedItem) {
    const oldBonuses = getItemBonuses(unequippedItem)
    applyItemBonusesToEntity(updatedEntity, oldBonuses, -1)
    // Add old item back into inventory
    const existingIdx = updatedInventory.findIndex((i) => i.name.toLowerCase() === unequippedItem!.name.toLowerCase())
    if (existingIdx >= 0) {
      updatedInventory[existingIdx].quantity += 1
    } else {
      updatedInventory.push({ ...unequippedItem, quantity: 1 })
    }
  }

  // 2. Decrement or remove the newly equipped item from inventory
  const itemIdx = updatedInventory.findIndex((i) => i.name.toLowerCase() === item.name.toLowerCase())
  if (itemIdx >= 0) {
    updatedInventory[itemIdx].quantity -= 1
    if (updatedInventory[itemIdx].quantity <= 0) {
      updatedInventory.splice(itemIdx, 1)
    }
  }

  // 3. Put into entity slot and apply new item bonuses
  updatedEntity.equipment[slot] = itemToEquip
  applyItemBonusesToEntity(updatedEntity, bonuses, 1)

  // 4. Update 3D appearance if applicable
  if (slot === 'mainHand' && updatedEntity.appearance) {
    const ws = inferWeaponStyleFromItem(itemToEquip)
    if (ws) updatedEntity.appearance.weaponStyle = ws
  }
  if (slot === 'head' && updatedEntity.appearance) {
    const hg = inferHeadgearFromItem(itemToEquip)
    if (hg) updatedEntity.appearance.headgear = hg
  }

  return { updatedEntity, updatedInventory, unequippedItem }
}

/**
 * Unequip an item from a character entity slot, remove its stat bonuses, and return it to party inventory.
 */
export function unequipItemFromEntity(
  entity: Entity,
  slot: EquipmentSlot,
  inventory: Item[] = []
): { updatedEntity: Entity; updatedInventory: Item[]; unequippedItem?: Item } {
  const updatedEntity: Entity = JSON.parse(JSON.stringify(entity))
  if (!updatedEntity.equipment || !updatedEntity.equipment[slot]) {
    return { updatedEntity, updatedInventory: inventory }
  }

  const unequippedItem = updatedEntity.equipment[slot]!
  const oldBonuses = getItemBonuses(unequippedItem)
  applyItemBonusesToEntity(updatedEntity, oldBonuses, -1)
  delete updatedEntity.equipment[slot]

  const updatedInventory: Item[] = JSON.parse(JSON.stringify(inventory))
  const existingIdx = updatedInventory.findIndex((i) => i.name.toLowerCase() === unequippedItem.name.toLowerCase())
  if (existingIdx >= 0) {
    updatedInventory[existingIdx].quantity += 1
  } else {
    updatedInventory.push({ ...unequippedItem, quantity: 1 })
  }

  return { updatedEntity, updatedInventory, unequippedItem }
}

/**
 * Thematic starter equipment loadouts for each hero class.
 */
export function getStarterEquipmentForClass(archetype: ArchetypeId): { equipped: EquippedGear; stash: Item[] } {
  switch (archetype) {
    case 'vanguard':
      return {
        equipped: {
          mainHand: { name: 'Iron Broadsword', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'A sturdy double-edged steel blade.', bonuses: { might: 1 } },
          offHand: { name: 'Oak Round Shield', quantity: 1, kind: 'armor', slot: 'offHand', description: 'Reinforced oak shield banded with iron (+2 DEF).', bonuses: { defense: 2 } },
          armor: { name: 'Steel Cuirass', quantity: 1, kind: 'armor', slot: 'armor', description: 'Forged plate armor providing reliable frontline protection (+3 DEF).', bonuses: { defense: 3 } },
          head: { name: 'Iron Bascinet', quantity: 1, kind: 'armor', slot: 'head', description: 'A solid iron helmet with protective nasal bar (+1 DEF).', bonuses: { defense: 1 } },
          accessory: { name: 'Ring of Fortitude', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Enchanted brass band fortifying the bearer (+1 Resilience).', bonuses: { resilience: 1 } },
        },
        stash: [
          { name: 'Warhammer of Crushing', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Heavy bludgeoning war hammer (+1 Might).', bonuses: { might: 1 } },
          { name: 'Tower Greatshield', quantity: 1, kind: 'armor', slot: 'offHand', description: 'Massive defensive barricade (+3 DEF, -1 SPD).', bonuses: { defense: 3, speed: -1 } },
        ],
      }

    case 'shadowblade':
      return {
        equipped: {
          mainHand: { name: 'Twin Shadow Daggers', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Finely honed blackened steel daggers (+1 Agility).', bonuses: { agility: 1 } },
          armor: { name: 'Studded Leather Jerkin', quantity: 1, kind: 'armor', slot: 'armor', description: 'Lightweight leather offering stealth and mobility (+1 DEF, +1 Agility).', bonuses: { defense: 1, agility: 1 } },
          head: { name: 'Midnight Cowl', quantity: 1, kind: 'armor', slot: 'head', description: 'A dark cloth hood shielding your face from watchful eyes (+1 Agility).', bonuses: { agility: 1 } },
          accessory: { name: 'Thief’s Guile Band', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Intricate silver ring quickening light fingers (+1 Agility).', bonuses: { agility: 1 } },
        },
        stash: [
          { name: 'Shortbow of the Whisperer', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Silent recurve hunting bow (+1 Agility).', bonuses: { agility: 1 } },
          { name: 'Parrying Stiletto', quantity: 1, kind: 'weapon', slot: 'offHand', description: 'Quick steel stiletto for off-hand parries (+1 DEF).', bonuses: { defense: 1 } },
        ],
      }

    case 'arcanist':
      return {
        equipped: {
          mainHand: { name: 'Carved Ley-Staff', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Ash wood staff crested with an azure arcane crystal (+1 Intellect).', bonuses: { intellect: 1 } },
          offHand: { name: 'Tome of Celestial Runes', quantity: 1, kind: 'misc', slot: 'offHand', description: 'Bound parchment amplifying mystical focus (+1 Intellect).', bonuses: { intellect: 1 } },
          armor: { name: 'Weaver’s Astral Robes', quantity: 1, kind: 'armor', slot: 'armor', description: 'Embroidered silk robes enchanted with warding glyphs (+1 DEF, +1 Intellect).', bonuses: { defense: 1, intellect: 1 } },
          head: { name: 'Pointed Sage Hat', quantity: 1, kind: 'armor', slot: 'head', description: 'Classic brimmed arcanist hat woven with ley threads (+1 Intellect).', bonuses: { intellect: 1 } },
          accessory: { name: 'Amulet of Mind Shielding', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Lapis lazuli amulet calming magical surges (+1 Intellect, +1 Awareness).', bonuses: { intellect: 1, awareness: 1 } },
        },
        stash: [
          { name: 'Wand of Ember Sparks', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Polished wand humming with latent fire (+1 Intellect).', bonuses: { intellect: 1 } },
          { name: 'Focus Crystal Orb', quantity: 1, kind: 'misc', slot: 'offHand', description: 'Glowing blue orb steadying spellcasting concentration (+1 Intellect).', bonuses: { intellect: 1 } },
        ],
      }

    case 'warden':
      return {
        equipped: {
          mainHand: { name: 'Oak War Mace', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Sanctified wooden mace topped with solar brass (+1 Might).', bonuses: { might: 1 } },
          offHand: { name: 'Sunburst Heater Shield', quantity: 1, kind: 'armor', slot: 'offHand', description: 'Gilded shield radiating divine protection (+2 DEF).', bonuses: { defense: 2 } },
          armor: { name: 'Hallowed Chainmail', quantity: 1, kind: 'armor', slot: 'armor', description: 'Interlocking steel links blessed in the temple (+2 DEF, +1 Resilience).', bonuses: { defense: 2, resilience: 1 } },
          head: { name: 'Radiant Circlet', quantity: 1, kind: 'armor', slot: 'head', description: 'Golden diadem gleaming with holy fervor (+1 Awareness).', bonuses: { awareness: 1 } },
          accessory: { name: 'Pendant of Dawn', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Sacred relic bolstering divine magic (+1 Presence).', bonuses: { presence: 1 } },
        },
        stash: [
          { name: 'Silvered Flail', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Chain flail effective against spectral horrors (+1 Might).', bonuses: { might: 1 } },
        ],
      }

    case 'ranger':
      return {
        equipped: {
          mainHand: { name: 'Yew Composite Longbow', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Carefully bent woodland bow with powerful draw weight (+1 Agility).', bonuses: { agility: 1 } },
          armor: { name: 'Hunter’s Camouflage Leathers', quantity: 1, kind: 'armor', slot: 'armor', description: 'Toughened hide dyed in woodland greens (+2 DEF).', bonuses: { defense: 2 } },
          head: { name: 'Scout’s Feathered Hood', quantity: 1, kind: 'armor', slot: 'head', description: 'Forest hood stitched with peregrine falcon feathers (+1 Awareness).', bonuses: { awareness: 1 } },
          accessory: { name: 'Quiver of the Windstrider', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Enchanted leather quiver lightening the ranger’s step (+1 Speed).', bonuses: { speed: 1 } },
        },
        stash: [
          { name: 'Hunting Hatchet', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Steel woodsman axe balanced for throwing (+1 Might).', bonuses: { might: 1 } },
        ],
      }

    case 'bard':
      return {
        equipped: {
          mainHand: { name: 'Gilded Rapier', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Flamboyant dueling blade with intricate basket hilt (+1 Agility).', bonuses: { agility: 1 } },
          offHand: { name: 'Maple Lute of Charms', quantity: 1, kind: 'misc', slot: 'offHand', description: 'A melodious instrument resonating with enchantment (+1 Presence).', bonuses: { presence: 1 } },
          armor: { name: 'Troubadour’s Velvet Doublet', quantity: 1, kind: 'armor', slot: 'armor', description: 'Tailored performer’s coat lined with secret silk padding (+1 DEF, +1 Presence).', bonuses: { defense: 1, presence: 1 } },
          head: { name: 'Plumed Cavalier Hat', quantity: 1, kind: 'armor', slot: 'head', description: 'Wide-brimmed feathered cap commanding attention (+1 Presence).', bonuses: { presence: 1 } },
          accessory: { name: 'Ring of Silver Tongues', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Enchanted silver filigree band (+1 Presence).', bonuses: { presence: 1 } },
        },
        stash: [
          { name: 'Dagger of Sharp Wit', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Concealed steel blade (+1 Agility).', bonuses: { agility: 1 } },
        ],
      }

    case 'warlock':
      return {
        equipped: {
          mainHand: { name: 'Pact-Forged Athame', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Obsidian ritual blade bound to eldritch powers (+1 Intellect).', bonuses: { intellect: 1 } },
          offHand: { name: 'Grimoire of Whispering Eyes', quantity: 1, kind: 'misc', slot: 'offHand', description: 'Tome bound in abyssal leather (+1 Presence).', bonuses: { presence: 1 } },
          armor: { name: 'Hellfire-Embroidered Vestments', quantity: 1, kind: 'armor', slot: 'armor', description: 'Dark woven robes warded by demonic pacts (+1 DEF, +1 Presence).', bonuses: { defense: 1, presence: 1 } },
          head: { name: 'Horns of the Infernal Pact', quantity: 1, kind: 'armor', slot: 'head', description: 'Eerie diadem crowned with obsidian horns (+1 Presence).', bonuses: { presence: 1 } },
          accessory: { name: 'Brimstone Signet', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Warm metallic ring bearing an abyssal crest (+1 Presence).', bonuses: { presence: 1 } },
        },
        stash: [
          { name: 'Rod of Dark Omens', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Twisted iron rod crackling with eldritch discharge (+1 Intellect).', bonuses: { intellect: 1 } },
        ],
      }

    case 'monk':
      return {
        equipped: {
          mainHand: { name: 'Ironwood Monk Quarterstaff', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Balanced martial arts staff tempered in fire (+1 Agility).', bonuses: { agility: 1 } },
          armor: { name: 'Monastery Linen Wraps', quantity: 1, kind: 'armor', slot: 'armor', description: 'Unencumbering cloth tunics allowing unrestricted movement (+1 DEF, +1 Speed).', bonuses: { defense: 1, speed: 1 } },
          head: { name: 'Band of Inner Peace', quantity: 1, kind: 'armor', slot: 'head', description: 'Simple linen browband focusing inner ki (+1 Awareness).', bonuses: { awareness: 1 } },
          accessory: { name: 'Prayer Beads of the Five Winds', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Polished sandalwood beads channel swift footwork (+1 Speed).', bonuses: { speed: 1 } },
        },
        stash: [
          { name: 'Tempered Nunchaku', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Chain-linked hardwood batons (+1 Agility).', bonuses: { agility: 1 } },
        ],
      }

    default:
      return {
        equipped: {
          mainHand: { name: 'Adventurer Steel Sword', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Standard balanced steel sword (+1 Might).', bonuses: { might: 1 } },
          offHand: { name: 'Wooden Buckler', quantity: 1, kind: 'armor', slot: 'offHand', description: 'Small round shield (+1 DEF).', bonuses: { defense: 1 } },
          armor: { name: 'Leather Tunic', quantity: 1, kind: 'armor', slot: 'armor', description: 'Padded leather vest (+1 DEF).', bonuses: { defense: 1 } },
        },
        stash: [],
      }
  }
}

/**
 * Returns a starter gear pack to supplement party stash if empty or requested.
 */
export function getStarterLootPack(): Item[] {
  return [
    { name: 'Reforged Steel Broadsword', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'A sharp and balanced steel sword (+1 Might).', bonuses: { might: 1 }, rarity: 'uncommon' },
    { name: 'Heavy Oak Tower Shield', quantity: 1, kind: 'armor', slot: 'offHand', description: 'Reinforced tower shield (+2 DEF).', bonuses: { defense: 2 }, rarity: 'common' },
    { name: 'Gilded Chainmail Hauberk', quantity: 1, kind: 'armor', slot: 'armor', description: 'Interlocking steel links bathed in protective warding (+3 DEF).', bonuses: { defense: 3 }, rarity: 'rare' },
    { name: 'Helm of the Vanguard', quantity: 1, kind: 'armor', slot: 'head', description: 'Tempered steel helmet (+1 DEF, +1 Resilience).', bonuses: { defense: 1, resilience: 1 }, rarity: 'uncommon' },
    { name: 'Ring of Protection', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Shimmering band deflecting physical attacks (+1 DEF).', bonuses: { defense: 1 }, rarity: 'rare' },
    { name: 'Boots of Fleet Step', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Lightweight enchanted boots (+1 Speed).', bonuses: { speed: 1 }, rarity: 'uncommon' },
    { name: 'Greater Healing Draught', quantity: 2, kind: 'potion', description: 'Restores 4d4+4 Hit Points.', rarity: 'uncommon' },
  ]
}

const PROCEDURAL_LOOT_TABLE: Item[] = [
  { name: 'Sunforged Greatsword', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'A radiant two-handed blade humming with solar wrath (+2 Might, +1 DEF).', bonuses: { might: 2, defense: 1 }, rarity: 'epic' },
  { name: 'Whisperwind Recurve Bow', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Elven heartwood bow whose arrows fly without sound (+2 Agility, +1 Awareness).', bonuses: { agility: 2, awareness: 1 }, rarity: 'rare' },
  { name: 'Archmage’s Starlight Staff', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Crystalline staff channeling cosmic ley-lines (+2 Intellect, +1 Presence).', bonuses: { intellect: 2, presence: 1 }, rarity: 'epic' },
  { name: 'Vampiric Fang Dagger', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Crimson-etched stiletto that thirsts for vital essence (+2 Agility, +4 Max HP).', bonuses: { agility: 2, maxHp: 4 }, rarity: 'rare' },
  { name: 'Aegis of the Undying Sentinel', quantity: 1, kind: 'armor', slot: 'offHand', description: 'Adamantine bulwark engraved with ancient warding runes (+3 DEF, +1 Resilience).', bonuses: { defense: 3, resilience: 1 }, rarity: 'legendary' },
  { name: 'Dragonscale Plate Cuirass', quantity: 1, kind: 'armor', slot: 'armor', description: 'Iridescent wyrm-scale armor impervious to mortal blows (+3 DEF, +6 Max HP).', bonuses: { defense: 3, maxHp: 6 }, rarity: 'legendary' },
  { name: 'Shadowweave Assassin Mantle', quantity: 1, kind: 'armor', slot: 'armor', description: 'Cloak spun from living twilight (+2 DEF, +1 Agility, +1 Speed).', bonuses: { defense: 2, agility: 1, speed: 1 }, rarity: 'epic' },
  { name: 'Crown of Arcane Supremacy', quantity: 1, kind: 'armor', slot: 'head', description: 'Mithril circlet set with a pulsing astral sapphire (+1 DEF, +2 Intellect).', bonuses: { defense: 1, intellect: 2 }, rarity: 'epic' },
  { name: 'Signet of the Sovereign', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Regal platinum ring radiating commanding authority (+2 Presence, +1 DEF).', bonuses: { presence: 2, defense: 1 }, rarity: 'rare' },
  { name: 'Amulet of Titan’s Vitality', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Heartstone talisman surging with primordial endurance (+2 Resilience, +8 Max HP).', bonuses: { resilience: 2, maxHp: 8 }, rarity: 'epic' },
  { name: 'Boots of the Zephyr', quantity: 1, kind: 'misc', slot: 'accessory', description: 'Winged leather greaves that let the wearerbound across battlefields (+1 Speed, +1 Agility).', bonuses: { speed: 1, agility: 1 }, rarity: 'rare' },
  { name: 'Warhammer of Thunderous Might', quantity: 1, kind: 'weapon', slot: 'mainHand', description: 'Dwarven runic maul that crackles with storm energy (+2 Might).', bonuses: { might: 2 }, rarity: 'rare' },
]

/**
 * Generates a thematic loot drop for defeated bosses, elites, or treasure chests.
 */
export function rollProceduralLoot(level = 1, isBoss = false, rng: () => number = Math.random): Item {
  if (!isBoss && rng() < 0.35) {
    return {
      name: 'Healing Draught',
      quantity: 1,
      kind: 'potion',
      description: 'A ruby-red alchemical draught that restores 2d4+2 HP.',
      rarity: 'common',
    }
  }
  const pool = isBoss
    ? PROCEDURAL_LOOT_TABLE.filter((i) => i.rarity === 'epic' || i.rarity === 'legendary' || i.rarity === 'rare')
    : PROCEDURAL_LOOT_TABLE
  const idx = Math.floor(rng() * pool.length) % pool.length
  const chosen = pool[idx] || PROCEDURAL_LOOT_TABLE[0]
  return JSON.parse(JSON.stringify(chosen))
}
