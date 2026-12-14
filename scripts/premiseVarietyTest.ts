import {
  getCreativeInspirationSpark,
  getCreativeQuickSuggestions,
  ANTI_CLICHE_PROMPT_DIRECTIVES,
  SILLY_PREMISE_PROMPT_DIRECTIVES,
  SILLY_COMEDY_ANGLES,
  SILLY_FALLBACK_PREMISES,
  getSillyOfflinePremise,
  buildPremiseGenerationPrompt,
  extractProtagonistNameFromPremise,
  THEME_SPECIFIC_SPARKS,
  GENERAL_STORY_SPARKS,
  CREATIVE_TONES,
} from '../shared/creativeSparks.js'
import { createStarterGameState } from '../shared/state.js'
import { THEMES } from '../shared/sceneBuilder.js'

console.log('=== [Infinity World] Running Premise & Story Spark Variety Tests ===\n')

// Test 1: Verify General & Theme-Specific Sparks Exist and are Substantial
console.log('[Test 1] Verifying story spark pools...')
if (GENERAL_STORY_SPARKS.length < 20) {
  throw new Error(`Expected at least 20 general story sparks, found ${GENERAL_STORY_SPARKS.length}`)
}

for (const theme of THEMES) {
  if (theme === 'dessert') continue
  const sparks = THEME_SPECIFIC_SPARKS[theme]
  if (!sparks || sparks.length === 0) {
    throw new Error(`Missing theme-specific story sparks for theme: ${theme}`)
  }
}
console.log(`✓ Test 1 Passed: Verified ${GENERAL_STORY_SPARKS.length} general sparks and dedicated sparks across all biomes!`)

// Test 2: Verify High Variety & Non-Duplication
console.log('\n[Test 2] Testing variety across 30 sampled sparks...')
const sampled = new Set<string>()
for (let i = 0; i < 30; i++) {
  const spark = getCreativeInspirationSpark()
  sampled.add(spark)
}
console.log(`Sampled 30 times, got ${sampled.size} unique creative seeds.`)
if (sampled.size < 15) {
  throw new Error(`Story sparks lack sufficient diversity! Only ${sampled.size} unique seeds out of 30 samples.`)
}
console.log('✓ Test 2 Passed: High entropy confirmed in random creative seeds!')

// Test 3: Anti-Cliché Verification
console.log('\n[Test 3] Verifying anti-cliché directives and absence of cosmic fracture tropes...')
const FORBIDDEN_CLICHES = [
  'edge of the universe',
  'fracturing in reality',
  'tear in the weave',
  'a tear in reality',
  'shattered horizon',
]

for (const spark of GENERAL_STORY_SPARKS) {
  const lower = spark.toLowerCase()
  for (const cliche of FORBIDDEN_CLICHES) {
    if (lower.includes(cliche)) {
      throw new Error(`Story spark contains forbidden cliché "${cliche}": "${spark}"`)
    }
  }
}

for (const [theme, sparks] of Object.entries(THEME_SPECIFIC_SPARKS)) {
  for (const spark of sparks) {
    const lower = spark.toLowerCase()
    for (const cliche of FORBIDDEN_CLICHES) {
      if (lower.includes(cliche)) {
        throw new Error(`Theme spark for ${theme} contains forbidden cliché "${cliche}": "${spark}"`)
      }
    }
  }
}
console.log('✓ Test 3 Passed: Zero forbidden cosmic clichés detected across all story sparks!')

// Test 4: Quick Suggestion Chips
console.log('\n[Test 4] Testing Quick Suggestion Chips across biomes...')
for (const theme of ['tavern', 'forest', 'ocean', 'castle', 'steampunk', 'mountain'] as const) {
  const suggestions = getCreativeQuickSuggestions(theme)
  if (suggestions.length < 3) {
    throw new Error(`Expected at least 3 quick suggestions for ${theme}, got ${suggestions.length}`)
  }
  const uniqueSuggestions = new Set(suggestions)
  if (uniqueSuggestions.size !== suggestions.length) {
    throw new Error(`Suggestions for ${theme} contain duplicates!`)
  }
}
console.log('✓ Test 4 Passed: Quick suggestion chips yield varied, unique seeds for each setting!')

// Test 5: Verify Expanded Tones
console.log('\n[Test 5] Verifying Creative Tones...')
if (CREATIVE_TONES.length < 10) {
  throw new Error(`Expected at least 10 creative tones, found ${CREATIVE_TONES.length}`)
}
console.log('✓ Test 5 Passed: Rich palette of narrative tones verified!')

// Test 6: Verify Silly & Unorthodox Premise AI Prompt Generation
console.log('\n[Test 6] Verifying Silly Premise AI Prompt Builder & Offline Fallbacks...')
if (!SILLY_PREMISE_PROMPT_DIRECTIVES.includes('unorthodox') || SILLY_COMEDY_ANGLES.length < 10) {
  throw new Error('Expected rich silly premise directives and at least 10 comedy angles')
}
const sillyPromptMsg = buildPremiseGenerationPrompt({
  theme: 'premise_driven',
  tone: 'Absurd Comedy & Satire',
  prompt: '',
  style: 'silly',
  themes: THEMES,
})
if (!sillyPromptMsg.includes('Chaos Seed') || !sillyPromptMsg.includes('UNORTHODOX & SILLY PREMISE DIRECTIVES')) {
  throw new Error(`Expected silly AI prompt instructions, got: ${sillyPromptMsg.slice(0, 160)}`)
}
if (SILLY_FALLBACK_PREMISES.length < 8) {
  throw new Error(`Expected at least 8 silly fallback premises, found ${SILLY_FALLBACK_PREMISES.length}`)
}
const sampledSilly = new Set<string>()
for (let i = 0; i < 20; i++) {
  sampledSilly.add(getSillyOfflinePremise().title)
}
if (sampledSilly.size < 4) {
  throw new Error(`Silly offline fallbacks lacked variety (${sampledSilly.size} unique titles across 20 picks)`)
}
console.log(`✓ Test 6 Passed: Verified silly AI directives (${SILLY_COMEDY_ANGLES.length} comedy angles, ${SILLY_FALLBACK_PREMISES.length} fallbacks)!`)

// Test 7: Verify Protagonist Name Extraction & Starter Propagation
console.log('\n[Test 7] Verifying Premise Protagonist Name Extraction & Quick Play Propagation...')
const nameCases: Array<[string, string | null]> = [
  ['You are bernie madoff on an adventure to defraud the world', 'Bernie Madoff'],
  ['You play as Lady Isolde Vance investigating the drowned spire.', 'Lady Isolde Vance'],
  ['Playing as Gordon Ramsay, storm the infernal kitchens.', 'Gordon Ramsay'],
  ['Your name is Captain Jack Sparrow and your ship is missing.', 'Captain Jack Sparrow'],
  ['As Sir Reginald, you march into the HOA meeting.', 'Sir Reginald'],
  ['You will play as Gandalf the Grey seeking the lost ring.', 'Gandalf the Grey'],
  ['You are a wandering mercenary hired to escort a caravan.', null],
  ['You are trapped inside a flooded sewer cistern with mutated rats.', null],
  ['You are an unrepentant financial mastermind promising guaranteed returns.', null],
  ['As twilight falls, you step into the crowded tavern.', null],
]
for (const [promptText, expected] of nameCases) {
  const actual = extractProtagonistNameFromPremise(promptText)
  if (actual !== expected) {
    throw new Error(`extractProtagonistNameFromPremise(${JSON.stringify(promptText)}) expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}
if (extractProtagonistNameFromPremise('Generic intro.', 'Bernie Madoff') !== 'Bernie Madoff') {
  throw new Error('Explicit AI protagonistName should be preserved')
}

const madoffQuickState = createStarterGameState({
  premisePreset: {
    id: 'test_madoff',
    title: 'Ponzi Crusade',
    theme: 'city',
    text: 'You are bernie madoff on an adventure to defraud the world',
  },
})
const madoffHero = madoffQuickState.entities[madoffQuickState.leaderId]
if (madoffHero?.name !== 'Bernie Madoff') {
  throw new Error(`Expected Quick Play hero name "Bernie Madoff", got ${JSON.stringify(madoffHero?.name)}`)
}

const overriddenState = createStarterGameState({
  character: {
    id: 'char_player',
    name: 'Custom Override',
    archetype: 'shadowblade',
    race: 'human',
  },
  premisePreset: {
    id: 'test_override',
    title: 'Ponzi Crusade',
    theme: 'city',
    text: 'You are bernie madoff on an adventure to defraud the world',
  },
})
if (overriddenState.entities[overriddenState.leaderId]?.name !== 'Custom Override') {
  throw new Error('Explicit custom character name should override premise default')
}
console.log('✓ Test 7 Passed: Premise protagonist names extract accurately and assign cleanly in Quick Play!')

console.log('\n=== [Infinity World] ALL Premise & Story Spark Variety Tests PASSED! ===')

