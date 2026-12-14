import {
  CR_XP_TABLE,
  formatCr,
  xpToCr,
  crToXp,
  PARTY_LEVEL_THRESHOLDS,
  getPartyThresholds,
  getEncounterMultiplier,
  calculateEncounterRating,
} from '../shared/combatRating.js'
import { ENEMY_TEMPLATES, createEnemy, getScaledEnemyStats, createPartyMember } from '../shared/rules.js'
import { createStarterGameState, getEncounterRating } from '../shared/state.js'
import { buildStateContext } from '../shared/aiPrompts.js'
import { buildEncounter } from '../shared/sceneBuilder.js'
import { mulberry32 } from '../shared/dice.js'

console.log('=== [Infinity World] D&D Combat Rating & Encounter Difficulty System Test ===\n')

// --- Test 1: CR Table & Formatters ---
console.log('--- Test 1: Challenge Rating (CR) & XP Mapping ---')
const testCrs = [
  { xp: 10, expectedCr: 0, expectedStr: 'CR 0' },
  { xp: 25, expectedCr: 0.125, expectedStr: 'CR 1/8' },
  { xp: 50, expectedCr: 0.25, expectedStr: 'CR 1/4' },
  { xp: 100, expectedCr: 0.5, expectedStr: 'CR 1/2' },
  { xp: 200, expectedCr: 1, expectedStr: 'CR 1' },
  { xp: 450, expectedCr: 2, expectedStr: 'CR 2' },
  { xp: 700, expectedCr: 3, expectedStr: 'CR 3' },
  { xp: 1100, expectedCr: 4, expectedStr: 'CR 4' },
  { xp: 1800, expectedCr: 5, expectedStr: 'CR 5' },
  { xp: 5000, expectedCr: 9, expectedStr: 'CR 9' },
]

for (const tc of testCrs) {
  const cr = xpToCr(tc.xp)
  const str = formatCr(cr)
  const backXp = crToXp(cr)
  if (cr !== tc.expectedCr || str !== tc.expectedStr) {
    throw new Error(`CR mismatch for XP ${tc.xp}: got ${cr} (${str}), expected ${tc.expectedCr} (${tc.expectedStr})`)
  }
  if (backXp !== tc.xp) {
    throw new Error(`crToXp mismatch: got ${backXp}, expected ${tc.xp}`)
  }
}
console.log('✓ Challenge Rating conversion (xpToCr, formatCr, crToXp) verified across all 5e tiers!')

// --- Test 2: Party Level Encounter Thresholds ---
console.log('\n--- Test 2: Party Difficulty Thresholds ---')
// Level 1 party of 2 (e.g. Derek & Vadania)
const party2Lvl1 = [{ level: 1 }, { level: 1 }]
const thresh2 = getPartyThresholds(party2Lvl1)
console.log('Party of 2 (Level 1) Thresholds:', thresh2)
if (thresh2.easy !== 50 || thresh2.medium !== 100 || thresh2.hard !== 150 || thresh2.deadly !== 200) {
  throw new Error(`Level 1 (Party of 2) thresholds incorrect: ${JSON.stringify(thresh2)}`)
}

// Level 1 party of 4
const party4Lvl1 = [{ level: 1 }, { level: 1 }, { level: 1 }, { level: 1 }]
const thresh4 = getPartyThresholds(party4Lvl1)
console.log('Party of 4 (Level 1) Thresholds:', thresh4)
if (thresh4.easy !== 100 || thresh4.medium !== 200 || thresh4.hard !== 300 || thresh4.deadly !== 400) {
  throw new Error(`Level 1 (Party of 4) thresholds incorrect: ${JSON.stringify(thresh4)}`)
}

// Mixed level party: Level 3, Level 3, Level 4, Level 5
const mixedParty = [{ level: 3 }, { level: 3 }, { level: 4 }, { level: 5 }]
const mixedThresh = getPartyThresholds(mixedParty)
// Lvl 3: 75/150/225/400 (x2 = 150/300/450/800)
// Lvl 4: 125/250/375/500
// Lvl 5: 250/500/750/1100
// Total: Easy 525, Med 1050, Hard 1575, Deadly 2400
if (mixedThresh.easy !== 525 || mixedThresh.medium !== 1050 || mixedThresh.hard !== 1575 || mixedThresh.deadly !== 2400) {
  throw new Error(`Mixed party thresholds incorrect: ${JSON.stringify(mixedThresh)}`)
}
console.log('✓ Party Encounter Thresholds calculate with 100% D&D 5e accuracy across mixed levels and party sizes!')

// --- Test 3: Action Economy Encounter Multipliers ---
console.log('\n--- Test 3: Action Economy Multipliers ---')
// Standard party (4 heroes)
if (getEncounterMultiplier(1, 4) !== 1.0) throw new Error('1 enemy vs 4 heroes should be 1.0x')
if (getEncounterMultiplier(2, 4) !== 1.5) throw new Error('2 enemies vs 4 heroes should be 1.5x')
if (getEncounterMultiplier(4, 4) !== 2.0) throw new Error('4 enemies vs 4 heroes should be 2.0x')
if (getEncounterMultiplier(8, 4) !== 2.5) throw new Error('8 enemies vs 4 heroes should be 2.5x')

// Small party penalty (< 3 heroes, e.g. 2 heroes)
if (getEncounterMultiplier(1, 2) !== 1.5) throw new Error('1 enemy vs 2 heroes should be 1.5x')
if (getEncounterMultiplier(2, 2) !== 2.0) throw new Error('2 enemies vs 2 heroes should be 2.0x')
if (getEncounterMultiplier(3, 2) !== 2.5) throw new Error('3 enemies vs 2 heroes should be 2.5x')
console.log('✓ Action economy multipliers correctly incorporate monster count and party size penalties!')

// --- Test 4: Calculate Encounter Rating (Trivial, Easy, Medium, Hard, Deadly) ---
console.log('\n--- Test 4: Encounter Threat Evaluation ---')
const heroesLvl1 = [{ level: 1 }, { level: 1 }] // Derek & Vadania (Thresholds: 50, 100, 150, 200)

// 1 Gnarlkin Raider (50 XP) -> raw: 50, mult: 1.5, adj: 75 -> Easy (between 50 and 99 XP)
const r1 = calculateEncounterRating(heroesLvl1, [{ xp: 50 }])
console.log(`1 Gnarlkin (50 XP) vs Party of 2: ${r1.difficultyLabel} (${r1.encounterCr}) - Adj XP: ${r1.adjustedXp}`)
if (r1.difficulty !== 'easy') throw new Error(`Expected easy, got ${r1.difficulty}`)

// 1 Medium Threat (70 XP) -> raw: 70, mult: 1.5, adj: 105 -> Medium (between 100 and 149 XP)
const rMed = calculateEncounterRating(heroesLvl1, [{ xp: 70 }])
console.log(`1 Medium Stalker (70 XP) vs Party of 2: ${rMed.difficultyLabel} (${rMed.encounterCr}) - Adj XP: ${rMed.adjustedXp}`)
if (rMed.difficulty !== 'medium') throw new Error(`Expected medium, got ${rMed.difficulty}`)

// 2 Gnarlkin Raiders (100 XP) -> raw: 100, mult: 2.0, adj: 200 -> Deadly
const r2 = calculateEncounterRating(heroesLvl1, [{ xp: 50 }, { xp: 50 }])
console.log(`2 Gnarlkins (100 XP) vs Party of 2: ${r2.difficultyLabel} (${r2.encounterCr}) - Adj XP: ${r2.adjustedXp}`)
if (r2.difficulty !== 'deadly') throw new Error(`Expected deadly, got ${r2.difficulty}`)

// 1 Tiny Bat / Rat (10 XP) -> raw: 10, mult: 1.5, adj: 15 -> Trivial
const r0 = calculateEncounterRating(heroesLvl1, [{ xp: 10 }])
console.log(`1 Critter (10 XP) vs Party of 2: ${r0.difficultyLabel} (${r0.encounterCr}) - Adj XP: ${r0.adjustedXp}`)
if (r0.difficulty !== 'trivial') throw new Error(`Expected trivial, got ${r0.difficulty}`)

// 1 Ash Ghoul (100 XP) -> raw: 100, mult: 1.5, adj: 150 -> Hard
const r3 = calculateEncounterRating(heroesLvl1, [{ xp: 100 }])
console.log(`1 Ghoul (100 XP) vs Party of 2: ${r3.difficultyLabel} (${r3.encounterCr}) - Adj XP: ${r3.adjustedXp}`)
if (r3.difficulty !== 'hard') throw new Error(`Expected hard, got ${r3.difficulty}`)

console.log('✓ calculateEncounterRating properly evaluates full threat spectrum!')

// --- Test 5: Bestiary CR Initialization & Entity Instantiation ---
console.log('\n--- Test 5: Bestiary CR & createEnemy ---')
const raider = ENEMY_TEMPLATES.gnarlkin_raider
const ghoul = ENEMY_TEMPLATES.ash_ghoul
const owlbear = ENEMY_TEMPLATES.owlbear
const lich = ENEMY_TEMPLATES.sepulcher_lich

if (raider.cr !== 0.25) throw new Error(`gnarlkin_raider CR should be 0.25 (CR 1/4), found ${raider.cr}`)
if (ghoul.cr !== 0.5) throw new Error(`ash_ghoul CR should be 0.5 (CR 1/2), found ${ghoul.cr}`)
if (owlbear.cr !== 2) throw new Error(`owlbear CR should be 2 (CR 2), found ${owlbear.cr}`)
if (lich.cr !== 5) throw new Error(`sepulcher_lich CR should be 5 (CR 5), found ${lich.cr}`)

const enemyEnt = createEnemy('owlbear', 'en_1', 'Raging Owlbear', 5, 5, 4)
if (enemyEnt.cr !== 2) throw new Error(`createEnemy entity cr expected 2, found ${enemyEnt.cr}`)
console.log(`✓ Instantiated ${enemyEnt.name}: CR ${enemyEnt.cr} (${formatCr(enemyEnt.cr)}), HP ${enemyEnt.hp}, DEF ${enemyEnt.defense}`)

// --- Test 6: GameState getEncounterRating ---
console.log('\n--- Test 6: GameState Integration ---')
const state = createStarterGameState()
const initialRating = getEncounterRating(state)
console.log(`Initial Tabletop Scene Encounter Rating: ${initialRating.difficultyLabel} (${initialRating.encounterCr}), Enemies: ${initialRating.enemyCount}`)
if (!initialRating.encounterCr || !initialRating.partyThresholds) {
  throw new Error('getEncounterRating did not return valid EncounterRating')
}
console.log('✓ GameState helper getEncounterRating successfully computes live scene rating!')

// --- Test 7: AI DM System Prompt State Context ---
console.log('\n--- Test 7: AI DM System Prompt Context ---')
const promptCtx = buildStateContext(state)
if (!promptCtx.includes('D&D Combat Rating & Encounter Budget') || !promptCtx.includes('Encounter Difficulty Thresholds')) {
  throw new Error('AI DM state context is missing D&D Combat Rating and Encounter Budget section!')
}
console.log('✓ AI DM prompt correctly injects D&D Combat Rating & Encounter Budget to control difficulty!')

// --- Test 8: CR Pacing and Dynamic Scaling as Party Progresses ---
console.log('\n--- Test 8: Dynamic Enemy Scaling and CR Progression ---')
const baseGnarlkin = ENEMY_TEMPLATES.gnarlkin_raider
const lvl1Stats = getScaledEnemyStats(baseGnarlkin, 1)
const lvl5Stats = getScaledEnemyStats(baseGnarlkin, 5)
const lvl10Stats = getScaledEnemyStats(baseGnarlkin, 10)

if (lvl5Stats.hp <= lvl1Stats.hp) throw new Error('Level 5 scaled HP must exceed Level 1 HP')
if (lvl5Stats.xp <= lvl1Stats.xp) throw new Error('Level 5 scaled XP must exceed Level 1 XP')
if (lvl5Stats.cr <= lvl1Stats.cr) throw new Error('Level 5 scaled CR must exceed Level 1 CR')
if (lvl10Stats.cr <= lvl5Stats.cr) throw new Error('Level 10 scaled CR must exceed Level 5 CR')

console.log(`✓ Enemy up-tiering verified: Gnarlkin Raider scales from CR ${lvl1Stats.cr} (HP ${lvl1Stats.hp}) -> Lvl 5 CR ${lvl5Stats.cr} (HP ${lvl5Stats.hp}) -> Lvl 10 CR ${lvl10Stats.cr} (HP ${lvl10Stats.hp})`)

// Verify encounter generation paces accurately for higher level parties
let rngSeed = 42
const testRng = () => {
  rngSeed = (rngSeed * 16807) % 2147483647
  return rngSeed / 2147483647
}

for (const pl of [1, 3, 5, 8]) {
  const partyFour = [0, 1, 2, 3].map((i) => createPartyMember('vanguard', `Hero_${i}`, `h_${i}`, false, { level: pl }))
  const medEncounter = buildEncounter('ruins', 'medium', pl, testRng as any)
  const medFoes = medEncounter.flatMap((spec) =>
    Array.from({ length: spec.count }, (_, idx) => createEnemy(spec.template, `foe_${idx}`, undefined, 0, 0, pl))
  )
  const rating = calculateEncounterRating(partyFour, medFoes)
  if (rating.difficulty !== 'medium' && rating.difficulty !== 'hard') {
    throw new Error(`Encounter at party level ${pl} evaluated as ${rating.difficulty}, expected medium or hard!`)
  }
}
console.log('✓ Medium encounters reliably pace within Medium/Hard D&D thresholds across levels 1, 3, 5, and 8!')

// --- Test 9: Starting Level & CR Selection in New Game Setup ---
console.log('\n--- Test 9: Starting Level & CR Selection in New Game Setup ---')

// 1. Default / Level 1 start
const startLvl1 = createStarterGameState()
if (startLvl1.entities[startLvl1.leaderId].level !== 1) throw new Error('Default start should be Level 1')
if (startLvl1.entities['char_companion'].level !== 1) throw new Error('Default companion should be Level 1')

// 2. Starting at Level 3 (Heroic / Subclasses, CR 1)
const startLvl3 = createStarterGameState({
  premisePreset: {
    id: 'test_l3',
    title: 'Heroic Crypt',
    startingLevel: 3,
  },
})
const leader3 = startLvl3.entities[startLvl3.leaderId]
const comp3 = startLvl3.entities['char_companion']
if (leader3.level !== 3) throw new Error(`Expected leader level 3, got ${leader3.level}`)
if (comp3.level !== 3) throw new Error(`Expected companion level 3, got ${comp3.level}`)
if (!leader3.abilities.includes('whirlwind') && !leader3.abilities.includes('shield_slam')) {
  throw new Error('Level 3 starter hero must unlock class abilities up to Level 3!')
}
console.log(`✓ Starting at Level 3: Leader is Level ${leader3.level} with unlocked abilities (${leader3.abilities.filter(a => a === 'whirlwind' || a === 'shield_slam').join(', ')}), Companion is Level ${comp3.level}`)

// 3. Starting at Level 5 (Master / Extra Attack, CR 3)
const startLvl5 = createStarterGameState({
  startingLevel: 5,
  character: {
    archetype: 'vanguard',
    name: 'Gareth the Ironclad',
  },
})
const leader5 = startLvl5.entities[startLvl5.leaderId]
const comp5 = startLvl5.entities['char_companion']
if (leader5.level !== 5) throw new Error(`Expected leader level 5, got ${leader5.level}`)
if (comp5.level !== 5) throw new Error(`Expected companion level 5, got ${comp5.level}`)
if (leader5.xp < 6500) throw new Error(`Expected leader XP >= 6500 for level 5, got ${leader5.xp}`)
if (!leader5.abilities.includes('earthshaker') && !leader5.abilities.includes('whirlwind')) {
  throw new Error('Level 5 starter hero must have level 5 unlocks')
}
console.log(`✓ Starting at Level 5: Leader ${leader5.name} is Level ${leader5.level} (XP ${leader5.xp}), Companion is Level ${comp5.level}`)

console.log('\n🎉 ALL COMBAT RATING & ENCOUNTER DIFFICULTY TESTS PASSED!')
