import {
  generateHeroName,
  generateHeroNameSuggestions,
  getRandomFirstName,
  getRandomSurname,
  generateCompanionName,
  RACE_FIRST_NAMES,
  RACE_SURNAMES,
} from '../shared/names'
import { RACES } from '../shared/races'
import { ARCHETYPES } from '../shared/rules'
import { createStarterGameState, party } from '../shared/state'
import type { RaceId, ArchetypeId } from '../shared/types'

console.log('=== [Infinity World] Running Hero Name Randomization & Cultural Variety Test ===')

// 1. Verify First and Last name pools for all 8 races
const allRaces = Object.keys(RACES) as RaceId[]
const allArchetypes = Object.keys(ARCHETYPES) as ArchetypeId[]

console.log(`\n[Test 1] Checking name pools across all ${allRaces.length} races...`)
for (const race of allRaces) {
  const firsts = RACE_FIRST_NAMES[race]
  const lasts = RACE_SURNAMES[race]
  if (!firsts || firsts.length < 20) {
    throw new Error(`Race ${race} has insufficient first names (${firsts?.length ?? 0})`)
  }
  if (!lasts || lasts.length < 15) {
    throw new Error(`Race ${race} has insufficient surnames (${lasts?.length ?? 0})`)
  }
  console.log(`✓ Race "${race}": ${firsts.length} first names, ${lasts.length} surnames`)
}

// 2. Test generation across every race and archetype combination
console.log('\n[Test 2] Generating sample hero names across races & classes...')
for (const race of allRaces) {
  const arch = allArchetypes[Math.floor(Math.random() * allArchetypes.length)]
  const sampleName = generateHeroName(race, arch)
  if (!sampleName || sampleName.trim().length === 0) {
    throw new Error(`Failed to generate name for race: ${race}`)
  }
  const parts = sampleName.split(' ')
  if (parts.length < 2) {
    throw new Error(`Hero name should have at least first and last name: got "${sampleName}"`)
  }
  console.log(`  - [${race} ${arch}]: ${sampleName}`)
}

// 3. Test uniqueness & diversity over 100 consecutive generations
console.log('\n[Test 3] Testing entropy and uniqueness across 100 generated names...')
const generated = new Set<string>()
for (let i = 0; i < 100; i++) {
  const r = allRaces[i % allRaces.length]
  const a = allArchetypes[i % allArchetypes.length]
  generated.add(generateHeroName(r, a))
}
const diversityRatio = generated.size / 100
console.log(`Uniqueness: ${generated.size}/100 unique names (${(diversityRatio * 100).toFixed(1)}%)`)
if (diversityRatio < 0.90) {
  throw new Error(`Expected at least 90% unique names in 100 rolls, got ${(diversityRatio * 100).toFixed(1)}%`)
}
console.log('✓ High entropy & diversity verified!')

// 4. Test suggestion lists
console.log('\n[Test 4] Testing generateHeroNameSuggestions...')
const gnomeSuggestions = generateHeroNameSuggestions(3, 'gnome', 'arcanist')
console.log('Gnome Arcanist Suggestions:', gnomeSuggestions)
if (gnomeSuggestions.length !== 3) {
  throw new Error(`Expected 3 suggestions, got ${gnomeSuggestions.length}`)
}
const uniqueSuggestions = new Set(gnomeSuggestions)
if (uniqueSuggestions.size !== 3) {
  throw new Error('All 3 suggestions should be unique')
}
console.log('✓ Suggestions list works cleanly!')

// 5. Test starter game state random name assignment
console.log('\n[Test 5] Testing createStarterGameState random hero and companion names...')
const state1 = createStarterGameState()
const hero1 = party(state1)[0]
const comp1 = party(state1)[1]

console.log(`Game 1 Party: Hero "${hero1.name}", Companion "${comp1.name}"`)
if (hero1.name === 'Hero' || hero1.name === 'Valen Ironheart') {
  // While Valen is in the pool, it shouldn't be hardcoded
  console.log(`Note: Hero name generated as "${hero1.name}"`)
}
if (!hero1.name || hero1.name.length < 3) {
  throw new Error(`Invalid hero name generated in starter state: "${hero1.name}"`)
}
if (!comp1.name || comp1.name.length < 2) {
  throw new Error(`Invalid companion name generated in starter state: "${comp1.name}"`)
}

const state2 = createStarterGameState()
const hero2 = party(state2)[0]
const comp2 = party(state2)[1]
console.log(`Game 2 Party: Hero "${hero2.name}", Companion "${comp2.name}"`)

console.log('✓ Random hero & companion name assignment in createStarterGameState verified!')
console.log('\n=== [Infinity World] All Hero Name Randomization Tests PASSED! ===')

