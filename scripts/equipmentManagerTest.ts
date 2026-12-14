/**
 * Comprehensive Automated Tests for the Item Equipment Manager & DM Action Reactivity.
 */

import {
  inferItemSlot,
  isItemEquipable,
  getItemBonuses,
  getGearTotalBonuses,
  equipItemToEntity,
  unequipItemFromEntity,
  getStarterEquipmentForClass,
  getStarterLootPack,
  rollProceduralLoot,
  enrichItemStats,
} from '../shared/equipment'
import { createPartyMember, ABILITIES, resolveAbility, resolveAttack } from '../shared/rules'
import { applyEffect, createStarterGameState } from '../shared/state'
import { askOfflineDM } from '../server/ai/offline'
import type { Item, Entity } from '../shared/types'

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error(`❌ Assertion failed: ${msg}`)
    process.exit(1)
  }
  console.log(`✅ ${msg}`)
}

console.log('🧪 Starting Equipment Manager & DM Action Reactivity Tests...\n')

// 1. Slot Inference Test
console.log('--- Step 1: Testing Slot Inference ---')
assert(inferItemSlot({ name: 'Iron Broadsword', quantity: 1, kind: 'weapon' }) === 'mainHand', 'Broadsword -> mainHand')
assert(inferItemSlot({ name: 'Oak Round Shield', quantity: 1, kind: 'armor' }) === 'offHand', 'Oak Shield -> offHand')
assert(inferItemSlot({ name: 'Steel Cuirass', quantity: 1, kind: 'armor' }) === 'armor', 'Steel Cuirass -> armor')
assert(inferItemSlot({ name: 'Iron Bascinet', quantity: 1, kind: 'armor' }) === 'head', 'Iron Bascinet -> head')
assert(inferItemSlot({ name: 'Ring of Fortitude', quantity: 1, kind: 'misc' }) === 'accessory', 'Ring of Fortitude -> accessory')
assert(inferItemSlot({ name: 'Weaver’s Astral Robes', quantity: 1, kind: 'armor' }) === 'armor', 'Astral Robes -> armor')
assert(inferItemSlot({ name: 'Pointed Wizard Hat', quantity: 1, kind: 'armor' }) === 'head', 'Wizard Hat -> head')

// 2. Equipable Discrimination Test
console.log('\n--- Step 2: Testing Equipable vs Consumable Discrimination ---')
assert(isItemEquipable({ name: 'Iron Broadsword', quantity: 1, kind: 'weapon' }) === true, 'Weapon is equipable')
assert(isItemEquipable({ name: 'Oak Round Shield', quantity: 1, kind: 'armor' }) === true, 'Shield is equipable')
assert(isItemEquipable({ name: 'Healing Draught', quantity: 2, kind: 'potion' }) === false, 'Healing Draught is NOT equipable')
assert(isItemEquipable({ name: 'Trail Rations', quantity: 4, kind: 'misc' }) === false, 'Rations are NOT equipable')
assert(isItemEquipable({ name: 'Crypt Iron Key', quantity: 1, kind: 'key' }) === false, 'Keys are NOT equipable')

// 3. Stat Bonuses Calculation Test
console.log('\n--- Step 3: Testing Item Stat Bonuses ---')
const shieldBonus = getItemBonuses({ name: 'Tower Shield', quantity: 1, kind: 'armor' })
assert(shieldBonus.defense === 2, 'Shield provides +2 DEF')

const plateBonus = getItemBonuses({ name: 'Heavy Steel Plate', quantity: 1, kind: 'armor' })
assert(plateBonus.defense === 3, 'Heavy Plate provides +3 DEF')

const swordBonus = getItemBonuses({ name: 'Steel Longsword', quantity: 1, kind: 'weapon' })
assert(swordBonus.might === 1, 'Longsword provides +1 Might')

const daggerBonus = getItemBonuses({ name: 'Elven Dagger', quantity: 1, kind: 'weapon' })
assert(daggerBonus.agility === 1, 'Dagger provides +1 Agility')

const staffBonus = getItemBonuses({ name: 'Archmage Staff', quantity: 1, kind: 'weapon' })
assert(staffBonus.intellect === 1, 'Staff provides +1 Intellect')

const fortRingBonus = getItemBonuses({ name: 'Ring of Fortitude', quantity: 1, kind: 'misc' })
assert(fortRingBonus.resilience === 1, 'Ring of Fortitude provides +1 Resilience')

// 4. Equipping and Swapping Gear Test
console.log('\n--- Step 4: Testing Equipping & Swapping Gear ---')
const hero = createPartyMember('vanguard', 'Sir Gareth', 'gareth_1', true)
let inventory: Item[] = [
  { name: 'Tower Greatshield', quantity: 1, kind: 'armor', bonuses: { defense: 3 } },
  { name: 'Warhammer of Crushing', quantity: 1, kind: 'weapon', bonuses: { might: 2 } },
]

// Initial equipped state from class starter
assert(hero.equipment?.mainHand !== undefined, 'Hero starts with mainHand equipped')
assert(hero.equipment?.offHand !== undefined, 'Hero starts with offHand equipped')
const initialOffHand = hero.equipment?.offHand?.name

// Equip Tower Greatshield into offHand
const equipRes1 = equipItemToEntity(hero, inventory[0], 'offHand', inventory)
const heroWithShield = equipRes1.updatedEntity
inventory = equipRes1.updatedInventory

assert(heroWithShield.equipment?.offHand?.name === 'Tower Greatshield', 'Tower Greatshield is now equipped in offHand')
assert(heroWithShield.equipment?.offHand?.bonuses?.defense === 3, 'Equipped shield has +3 DEF bonus')
assert(inventory.some((i) => i.name === initialOffHand), 'Previous shield was unequipped and returned to inventory pack')

// Check cumulative modifiers
const totalBonuses = getGearTotalBonuses(heroWithShield.equipment)
assert((totalBonuses.defense || 0) >= 3, 'Cumulative gear defense reflects equipped shield (+3 DEF or higher)')

// 5. Unequipping Gear Test
console.log('\n--- Step 5: Testing Unequipping Gear ---')
const unequipRes = unequipItemFromEntity(heroWithShield, 'offHand', inventory)
const heroUnequipped = unequipRes.updatedEntity
inventory = unequipRes.updatedInventory

assert(heroUnequipped.equipment?.offHand === undefined, 'Off-hand slot is now empty after unequip')
assert(inventory.some((i) => i.name === 'Tower Greatshield'), 'Tower Greatshield was safely placed back into inventory pack')

// 6. 3D Appearance Sync Test
console.log('\n--- Step 6: Testing 3D Appearance Synchronization ---')
const bowItem: Item = { name: 'Composite Hunting Bow', quantity: 1, kind: 'weapon' }
const heroWithBow = equipItemToEntity(heroUnequipped, bowItem, 'mainHand', inventory).updatedEntity
assert(heroWithBow.appearance?.weaponStyle === 'bow', 'Equipping bow automatically updates appearance.weaponStyle to "bow"')

const wizardHat: Item = { name: 'Pointed Wizard Hat', quantity: 1, kind: 'armor' }
const heroWithHat = equipItemToEntity(heroWithBow, wizardHat, 'head', inventory).updatedEntity
assert(heroWithHat.appearance?.headgear === 'wizard_hat', 'Equipping wizard hat automatically updates appearance.headgear to "wizard_hat"')

// 7. Starter Class Gear & Stash Test
console.log('\n--- Step 7: Testing Starter Equipment Loadouts ---')
for (const cls of ['vanguard', 'shadowblade', 'arcanist', 'warden', 'ranger', 'bard', 'warlock', 'monk'] as const) {
  const loadout = getStarterEquipmentForClass(cls)
  assert(loadout.equipped.mainHand !== undefined, `${cls} has starting mainHand weapon`)
  assert(loadout.equipped.armor !== undefined, `${cls} has starting armor`)
  assert(loadout.equipped.head !== undefined || loadout.equipped.offHand !== undefined, `${cls} has headgear or offHand`)
}

const lootPack = getStarterLootPack()
assert(lootPack.length >= 5, 'Starter loot pack contains varied equipment')
assert(lootPack.some((i) => i.slot === 'armor'), 'Loot pack contains armor')
assert(lootPack.some((i) => i.slot === 'accessory'), 'Loot pack contains accessories')

// 8. DM Action Reactivity Test (Ensuring DM Never Gets Stuck)
console.log('\n--- Step 8: Testing DM Reactivity on Freeform Actions ---')
const dmReq: any = {
  kind: 'action',
  message: 'insert the core',
  actorId: hero.id,
  state: {
    campaignTitle: 'Astral Odyssey',
    premise: 'Insert the core into the altar.',
    entities: { [hero.id]: hero },
    partyIds: [hero.id],
    combat: { active: false },
    scene: { id: 's1', name: 'Astral Nexus', theme: 'astral', interactables: [] },
    log: [],
  },
}

const dmResponse = askOfflineDM(dmReq)
assert(Boolean(dmResponse.narration && dmResponse.narration.length > 20), 'DM responds with rich narrative')
assert(!dmResponse.narration.includes('adjudicates the scene'), 'DM never outputs raw placeholder')
assert(dmResponse.narration.includes('Sir Gareth') || dmResponse.narration.includes('insert the core'), 'DM narrative acknowledges player intent')

// 9. Object Investigation & Follow-up Inquiry Test (Preventing "ok what do I see / so?" loop)
console.log('\n--- Step 9: Testing Altar Investigation & Follow-up Inquiries ---')
const cryptState: any = {
  campaignTitle: 'Tomb of the Forsaken',
  premise: 'Explore the sunken crypt.',
  entities: { [hero.id]: hero },
  partyIds: [hero.id],
  combat: { active: false },
  scene: {
    id: 'crypt_1',
    name: 'Ancient Sepulcher',
    theme: 'crypt',
    interactables: [
      { id: 'altar_1', name: 'Altar of Ash', type: 'altar', description: 'A heavy basalt altar covered in bone-white ash.' },
    ],
  },
  log: [],
}

// Player interacts directly with Altar of Ash
const interactResp = askOfflineDM({
  kind: 'interact',
  message: 'Altar of Ash',
  actorId: hero.id,
  state: cryptState,
})
assert(!interactResp.narration.includes('adjudicates the scene'), 'Interact response does not contain placeholder')
assert(interactResp.narration.includes('Altar of Ash'), 'Interact response mentions Altar of Ash')

// Player asks "ok what do I see/"
const seeResp = askOfflineDM({
  kind: 'action',
  message: 'ok what do I see/',
  actorId: hero.id,
  state: cryptState,
})
assert(!seeResp.narration.includes('adjudicates the scene'), '"ok what do I see/" does not contain placeholder')
assert(seeResp.narration.includes('Altar of Ash'), '"ok what do I see/" describes the active altar')
assert(seeResp.narration.length > 50, '"ok what do I see/" returns detailed visual description')

// Player follows up with "so?"
const soResp = askOfflineDM({
  kind: 'action',
  message: 'so?',
  actorId: hero.id,
  state: cryptState,
})
assert(!soResp.narration.includes('adjudicates the scene'), '"so?" does not contain placeholder')
assert(soResp.narration.includes('Altar of Ash'), '"so?" describes the active altar and choices')

// 10. Star (*) and Adjudicate Action Sanitization Test
console.log('\n--- Step 10: Testing "*" and Adjudicate Input Auto-Progression ---')
const starResp = askOfflineDM({
  kind: 'action',
  message: '*',
  actorId: hero.id,
  state: cryptState,
})
assert(!starResp.narration.includes('adjudicates the scene'), '"*" action does not return placeholder')
assert(starResp.narration.length > 30, '"*" action cleanly advances the narrative')

// 11. Live Equipment Stat Deltas, Procedural Loot, Multi-Target AoE & Emergent Sandbox Effects Test
console.log('\n--- Step 11: Testing Live Gear Deltas, Procedural Loot, AoE & Emergent Sandbox ---')
const baseDefBefore = heroUnequipped.defense
const towerShield: Item = { name: 'Tower Greatshield', quantity: 1, kind: 'armor', bonuses: { defense: 3, maxHp: 5 } }
const equippedTower = equipItemToEntity(heroUnequipped, towerShield, 'offHand', []).updatedEntity
assert(equippedTower.defense === baseDefBefore + 3, `Equipping +3 DEF shield raises live entity.defense from ${baseDefBefore} to ${equippedTower.defense}`)
assert(equippedTower.maxHp === heroUnequipped.maxHp + 5, 'Equipping +5 maxHp shield raises live entity.maxHp by 5')
const unequippedTower = unequipItemFromEntity(equippedTower, 'offHand', []).updatedEntity
assert(unequippedTower.defense === baseDefBefore, 'Unequipping shield restores entity.defense cleanly')

const bossLoot = rollProceduralLoot(5, true, () => 0.1)
assert(Boolean(bossLoot.name && bossLoot.rarity), `Procedural boss loot generated: ${bossLoot.name} (${bossLoot.rarity})`)
const enriched = enrichItemStats({ name: 'Dragonfire Greatsword', quantity: 1, kind: 'weapon' })
assert(enriched.slot === 'mainHand' && (enriched.bonuses?.might || 0) >= 1, 'enrichItemStats infers slot and bonuses for AI-granted weapons')

// Multi-target AoE buff (Call of the Wild) & heal (Mass Restoration)
const ally1 = createPartyMember('vanguard', 'Vanguard 1', 'ally_1')
const ally2 = createPartyMember('ranger', 'Ranger 2', 'ally_2')
ally1.hp = 5
ally2.hp = 5
const buffOutcome = resolveAbility(ally1, ABILITIES.call_of_the_wild, [ally1, ally2])
assert(buffOutcome.effects.filter((e) => e.type === 'condition').length === 2, 'Call of the Wild applies Blessed condition to ALL allies in AoE')
const healOutcome = resolveAbility(ally1, ABILITIES.mass_restoration, [ally1, ally2])
assert(healOutcome.effects.filter((e) => e.type === 'heal').length === 2, 'Mass Restoration heals ALL allies in AoE')

// Assassin subclass auto-crit against Surprised target
const assassin = createPartyMember('shadowblade', 'Nyx', 'nyx_1')
assassin.subclass = 'Assassin'
const surprisedFoe = createPartyMember('vanguard', 'Sentry', 'foe_1')
surprisedFoe.conditions.push({ id: 'surprised', name: 'Surprised', turns: 1 })
const assassinateOut = resolveAbility(assassin, ABILITIES.twin_daggers, [surprisedFoe], { rng: () => 0.7 })
assert(assassinateOut.rolls[0]?.critical === true, 'Assassin subclass automatically scores a Critical Hit against a Surprised target')

// Emergent Sandbox Effects: spawn_surface (with elemental alchemy), spawn_interactable, inspiration
const sandboxState = createStarterGameState()
assert(sandboxState.inspiration === 1, 'Starter game state begins with 1 Heroic Inspiration')
applyEffect(sandboxState, { type: 'inspiration', delta: 2 })
assert(sandboxState.inspiration === 3, 'Heroic Inspiration increments accurately')
applyEffect(sandboxState, { type: 'spawn_surface', x: 5, z: 5, surface: 'ice', radius: 0 })
assert(sandboxState.scene?.surfaces?.some((s) => s.x === 5 && s.z === 5 && s.type === 'ice') === true, 'spawn_surface creates ice tile at (5,5)')
applyEffect(sandboxState, { type: 'spawn_surface', x: 5, z: 5, surface: 'fire', radius: 0 })
assert(sandboxState.scene?.surfaces?.some((s) => s.x === 5 && s.z === 5 && s.type === 'water') === true, 'Elemental alchemy: fire + ice melts into water at (5,5)')
applyEffect(sandboxState, { type: 'spawn_interactable', name: 'Collapsed Pillar', interactableType: 'altar', x: 6, z: 6 })
assert(sandboxState.scene?.interactables.some((i) => i.name === 'Collapsed Pillar') === true, 'spawn_interactable dynamically places 3D object in scene')

console.log('\n🎉 ALL EQUIPMENT MANAGER & DM REACTIVITY TESTS PASSED!')
