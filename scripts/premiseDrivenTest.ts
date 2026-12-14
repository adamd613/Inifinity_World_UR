import { createStarterGameState } from '../shared/state'
import { detectThemeFromPrompt } from '../shared/sceneBuilder'

console.log('=== [Infinity World] Running Premise Driven & Starting Theme Tests ===')

// Test 1: Explicit 'crypt' theme must NOT be overridden even if hook mentions 'hearth' or 'tavern'
const cryptWithTavernWords = createStarterGameState({
  premisePreset: {
    id: 'custom_test_1',
    title: 'The Hearth & Tankard',
    text: 'Seeking refuge from a chilly rain, you step into the bustling warmth of the Hearth & Tankard tavern.',
    theme: 'crypt',
  },
})

console.log(`[Test 1] Explicit Crypt Theme: Scene Theme is "${cryptWithTavernWords.scene?.theme}"`)
if (cryptWithTavernWords.scene?.theme !== 'crypt') {
  throw new Error(`Expected scene theme to be 'crypt', but got '${cryptWithTavernWords.scene?.theme}'`)
}
console.log('✓ Test 1 Passed: Explicit theme is strictly honored and never overwritten by tavern words in the title/hook!')

// Test 2: Premise Driven theme ('premise_driven') correctly derives from the hook text
const premiseDrivenTavern = createStarterGameState({
  premisePreset: {
    id: 'custom_test_2',
    title: 'The Gilded Tankard',
    text: 'You sit down at the tavern counter and order a flagon of spiced cider.',
    theme: 'premise_driven',
  },
})

console.log(`[Test 2a] Premise Driven Tavern: Scene Theme is "${premiseDrivenTavern.scene?.theme}"`)
if (premiseDrivenTavern.scene?.theme !== 'tavern') {
  throw new Error(`Expected scene theme to be 'tavern', but got '${premiseDrivenTavern.scene?.theme}'`)
}

const premiseDrivenCrypt = createStarterGameState({
  premisePreset: {
    id: 'custom_test_2b',
    title: 'Whispers in the Dark',
    text: 'Dust stirs upon the stone sarcophagi of the ancient sepulcher.',
    theme: 'premise_driven',
  },
})

console.log(`[Test 2b] Premise Driven Crypt: Scene Theme is "${premiseDrivenCrypt.scene?.theme}"`)
if (premiseDrivenCrypt.scene?.theme !== 'crypt') {
  throw new Error(`Expected scene theme to be 'crypt', but got '${premiseDrivenCrypt.scene?.theme}'`)
}
console.log('✓ Test 2 Passed: Premise Driven dynamically infers the environment from the hook text!')

// Test 3: detectThemeFromPrompt handles all themes and fallbacks
console.log('[Test 3] Testing detectThemeFromPrompt directly:')
console.log('  "volcanic magma" ->', detectThemeFromPrompt('volcanic magma and embers'))
console.log('  "frozen glacier" ->', detectThemeFromPrompt('frozen glacier rime and blizzard'))
console.log('  "temple altar" ->', detectThemeFromPrompt('sunstone temple altar dais'))
if (detectThemeFromPrompt('volcanic magma and embers') !== 'volcano') throw new Error('Volcano failed')
if (detectThemeFromPrompt('frozen glacier rime and blizzard') !== 'glacier') throw new Error('Glacier failed')
if (detectThemeFromPrompt('sunstone temple altar dais') !== 'temple') throw new Error('Temple failed')
const corpAuditorPrompt =
  "As a mid-level auditor for the municipal tax bureau, you discover that a shadowy cartel of corporate magnates is systematically bleeding the lower wards dry to finance an illegal blood-distillation syndicate. When your whistleblowing superior is found neatly filed away inside a public safety shredder, you receive a coded ledger on your desk detailing tonight's final asset seizure."
const corpDetected = detectThemeFromPrompt(corpAuditorPrompt, 'Ledgers of the Damned', 'ruins')
console.log('  "corporate magnates / cartel / blood-distillation syndicate" ->', corpDetected)
if (corpDetected !== 'cyberpunk') throw new Error(`Expected cyberpunk, got ${corpDetected}`)
console.log('✓ Test 3 Passed: Theme detection heuristics are fully verified!')

// Test 4: Blank title is not required and automatically gets assigned upon world creation
const blankTitleAdventure = createStarterGameState({
  premisePreset: {
    id: 'custom_test_4',
    title: '', // User did not manually enter a title
    text: 'An eerie howling wind echoes down through the labyrinthine stone crypts.',
    theme: 'crypt',
  },
})

console.log(`[Test 4] Blank Title Auto-Assignment: Campaign Title is "${blankTitleAdventure.campaignTitle}"`)
if (!blankTitleAdventure.campaignTitle || blankTitleAdventure.campaignTitle.trim().length === 0) {
  throw new Error('Expected campaign title to be auto-assigned when blank, but got empty string!')
}
console.log('✓ Test 4 Passed: Campaign title is automatically assigned when not entered manually!')

console.log('=== [Infinity World] All Premise Driven & Theme Tests PASSED! ===')
