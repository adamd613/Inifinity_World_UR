import {
  generateRandomCompanionProfile,
  createRandomCompanion,
  generateRandomCompanionAppearance,
  COMPLEMENTARY_ARCHETYPES,
} from '../shared/companions'
import { createStarterGameState, party } from '../shared/state'
import { RACES } from '../shared/races'
import { ARCHETYPES } from '../shared/rules'
import type { ArchetypeId, RaceId } from '../shared/types'

console.log('=== [Infinity World] Running Helper NPC & Companion Randomization Test ===')

// 1. Verify Complementary Archetypes matrix
console.log('\n[Test 1] Verifying complementary archetypes matrix...')
const allArchetypes = Object.keys(ARCHETYPES) as ArchetypeId[]
for (const arch of allArchetypes) {
  const complements = COMPLEMENTARY_ARCHETYPES[arch]
  if (!complements || complements.length < 4) {
    throw new Error(`Archetype ${arch} should have at least 4 complementary roles, got ${complements?.length}`)
  }
  console.log(`✓ ${arch} complements: [${complements.join(', ')}]`)
}

// 2. Generate sample companion profiles across diverse player archetypes
console.log('\n[Test 2] Generating random companion profiles across classes...')
const sampleClasses: ArchetypeId[] = ['vanguard', 'shadowblade', 'arcanist', 'warden', 'ranger', 'bard', 'warlock', 'monk']
for (const pClass of sampleClasses) {
  const profile = generateRandomCompanionProfile(pClass)
  if (!profile.name || profile.name.trim().length === 0) {
    throw new Error(`Invalid companion name generated for player class ${pClass}`)
  }
  if (!profile.bio || profile.bio.length < 20) {
    throw new Error(`Invalid companion bio generated: "${profile.bio}"`)
  }
  if (!profile.appearance.skin || !profile.appearance.hair) {
    throw new Error('Companion appearance missing required skin/hair attributes')
  }
  console.log(`  - For ${pClass}: ${profile.name} (${profile.race} ${profile.archetype})`)
  console.log(`    Bio: "${profile.bio}"`)
  console.log(`    Appearance: Skin ${profile.appearance.skin}, Hair ${profile.appearance.hair} (${profile.appearance.hairStyle}), Cloth ${profile.appearance.cloth}`)
}

// 3. Test statistical diversity over 60 simulated campaigns
console.log('\n[Test 3] Testing entropy and variety over 60 simulated campaign companions...')
const observedArchetypes = new Set<ArchetypeId>()
const observedRaces = new Set<RaceId>()
const observedNames = new Set<string>()
const observedSkins = new Set<string>()
const observedCloths = new Set<string>()

for (let i = 0; i < 60; i++) {
  const state = createStarterGameState()
  const comp = party(state)[1] // char_companion is the 2nd party member
  if (!comp) throw new Error('Expected companion to exist in party')

  observedArchetypes.add(comp.archetype as ArchetypeId)
  if (comp.race) observedRaces.add(comp.race)
  observedNames.add(comp.name)
  if (comp.appearance?.skin) observedSkins.add(comp.appearance.skin)
  if (comp.appearance?.cloth) observedCloths.add(comp.appearance.cloth)
}

console.log(`Observed Companion Archetypes: ${observedArchetypes.size}/${allArchetypes.length} classes [${Array.from(observedArchetypes).join(', ')}]`)
console.log(`Observed Companion Races: ${observedRaces.size}/8 races [${Array.from(observedRaces).join(', ')}]`)
console.log(`Unique Companion Names: ${observedNames.size}/60 (${((observedNames.size / 60) * 100).toFixed(1)}%)`)
console.log(`Unique Skin Tones: ${observedSkins.size}`)
console.log(`Unique Outfit Colors: ${observedCloths.size}`)

if (observedArchetypes.size < 4) {
  throw new Error(`Companion archetype variation too low: only saw ${observedArchetypes.size} classes`)
}
if (observedRaces.size < 5) {
  throw new Error(`Companion race variation too low: only saw ${observedRaces.size} races`)
}
if (observedNames.size < 50) {
  throw new Error(`Companion name diversity too low: only ${observedNames.size}/60 unique`)
}

console.log('✓ High companion archetype, race, name, and appearance variety confirmed!')

// 4. Test explicit companion override support
console.log('\n[Test 4] Verifying explicit companion override support...')
const customState = createStarterGameState({
  companion: {
    id: 'char_custom_comp',
    name: 'Lady Vespera',
    archetype: 'warlock',
    race: 'tiefling',
    bio: 'An ancient pactsworn ally bound to the shadow court.',
  },
})
const customComp = party(customState)[1]
if (customComp.name !== 'Lady Vespera') {
  throw new Error(`Expected companion name "Lady Vespera", got "${customComp.name}"`)
}
if (customComp.archetype !== 'warlock') {
  throw new Error(`Expected companion archetype "warlock", got "${customComp.archetype}"`)
}
if (customComp.race !== 'tiefling') {
  throw new Error(`Expected companion race "tiefling", got "${customComp.race}"`)
}
console.log('✓ Explicit companion override correctly respected!')

console.log('\n=== [Infinity World] All Helper NPC & Companion Randomization Tests PASSED! ===')

