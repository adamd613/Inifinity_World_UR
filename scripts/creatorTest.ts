import { ARCHETYPES, createPartyMember } from '../shared/rules'
import { RACES, getRace } from '../shared/races'
import { TRAITS, isTraitAllowed, getAvailableTraits } from '../shared/traits'
import { createStarterGameState } from '../shared/state'
import type { ArchetypeId, RaceId } from '../shared/types'

console.log('=== [Infinity World] Running Expanded Classes, Races & Traits Test ===')

// 1. Verify 8 Core Classes exist
const expectedClasses: ArchetypeId[] = [
  'vanguard',
  'shadowblade',
  'arcanist',
  'warden',
  'ranger',
  'bard',
  'warlock',
  'monk',
]

for (const c of expectedClasses) {
  const arch = ARCHETYPES[c]
  if (!arch) throw new Error(`Missing class archetype: ${c}`)
  console.log(`[Class Verified] ${arch.name} (${c}) - Base HP: ${arch.baseHp}, DEF: ${arch.defense}, SPD: ${arch.speed}, Abilities: ${arch.abilities.length}`)
}

// 2. Verify 8 Races exist
const expectedRaces: RaceId[] = [
  'human',
  'elf',
  'dwarf',
  'halfling',
  'tiefling',
  'dragonborn',
  'orc',
  'gnome',
]

for (const r of expectedRaces) {
  const race = RACES[r]
  if (!race) throw new Error(`Missing race: ${r}`)
  console.log(`[Race Verified] ${race.name} (${r}) - Stat bonuses:`, race.statBonuses, `Passive: ${race.passiveTrait}`)
}

// 3. Test Trait Permissions & Filters
console.log('\n[Testing Trait Validation]')

// Vanguard should be allowed shield_bastion, but NOT shadow_prowler or arcane_weaver
const vShield = isTraitAllowed('shield_bastion', 'human', 'vanguard')
if (!vShield.allowed) throw new Error('Vanguard should be allowed shield_bastion')

const vSneak = isTraitAllowed('shadow_prowler', 'human', 'vanguard')
if (vSneak.allowed) throw new Error('Vanguard should NOT be allowed shadow_prowler')

const vMage = isTraitAllowed('arcane_weaver', 'human', 'vanguard')
if (vMage.allowed) throw new Error('Vanguard should NOT be allowed arcane_weaver')

// Ranger traits
const rDeadeye = isTraitAllowed('deadeye_sniper', 'elf', 'ranger')
if (!rDeadeye.allowed) throw new Error('Ranger should be allowed deadeye_sniper')

// Racial traits: Elf fey_stride vs Dwarf stone_sentinel
const elfStride = isTraitAllowed('fey_stride', 'elf', 'ranger')
if (!elfStride.allowed) throw new Error('Elf should be allowed fey_stride')

const dwarfStride = isTraitAllowed('fey_stride', 'dwarf', 'ranger')
if (dwarfStride.allowed) throw new Error('Dwarf should NOT be allowed fey_stride')

const dwarfStone = isTraitAllowed('stone_sentinel', 'dwarf', 'vanguard')
if (!dwarfStone.allowed) throw new Error('Dwarf should be allowed stone_sentinel')

// Universal trait
const uniAlert = isTraitAllowed('alert_scout', 'dwarf', 'vanguard')
if (!uniAlert.allowed) throw new Error('Universal alert_scout should be allowed for all')

console.log('Trait restrictions verified successfully!')

// 4. Test Character Creation with Race & Traits applied
console.log('\n[Testing Party Member Creation with Race & Traits]')
const dragonbornWarlock = createPartyMember('warlock', 'Ignis', 'hero_1', true, {
  race: 'dragonborn',
  traits: ['wyrm_resilience', 'eldritch_spear'],
})

console.log(`Created: ${dragonbornWarlock.name} (${dragonbornWarlock.raceName} ${dragonbornWarlock.archetype})`)
console.log(`HP: ${dragonbornWarlock.hp}, DEF: ${dragonbornWarlock.defense}, Abilities:`, dragonbornWarlock.abilities)
console.log(`Passives:`, dragonbornWarlock.passives)

if (!dragonbornWarlock.abilities.includes('dragon_breath')) {
  throw new Error('Dragonborn should automatically unlock dragon_breath racial ability')
}
if (!dragonbornWarlock.passives?.includes('Draconic Scales')) {
  throw new Error('Dragonborn should possess Draconic Scales passive')
}
if (!dragonbornWarlock.passives?.includes('Wyrm Resilience')) {
  throw new Error('Dragonborn should possess Wyrm Resilience trait')
}

// 5. Test Starter Game State creation with Custom Character & Companion selection
console.log('\n[Testing Game State Initialization with all 8 Archetypes]')
for (const aid of expectedClasses) {
  const gState = createStarterGameState({
    character: {
      id: `char_${aid}`,
      name: `Champion ${aid}`,
      archetype: aid,
      race: 'elf',
      traits: ['fey_stride'],
    },
  })
  const hero = gState.entities[`char_${aid}`]
  const companion = gState.entities['char_companion']
  console.log(`[Party] Hero: ${hero.name} (${hero.archetype}) paired with Companion: ${companion.name} (${companion.archetype})`)
}

console.log('\n=== [Infinity World] Expanded Classes, Races & Traits Test PASSED! ===')

