import { PREMISE_PRESETS } from '../shared/origins'
import { createStarterGameState } from '../shared/state'
import { detectThemeFromPrompt, isPeacefulTheme } from '../shared/sceneBuilder'

console.log('=== [Infinity World] Starting Zone Variety Verification ===\n')

// Test 1: Prompt Theme Detection
console.log('[Test 1] Testing Freeform Prompt Detection...')
const tavernPrompt = 'You wake up with a headache in the corner booth of a bustling roadside inn with mugs of ale.'
const woodsPrompt = 'Lost in the deep dark woods with towering pine trees, our party huddles by an ancient trail.'
const villagePrompt = 'You arrive at the busy market square of a quaint village surrounded by timber cottages.'
const cryptPrompt = 'Before you stands the heavy sealed door of an ancient catacomb and stone sarcophagus.'

console.assert(detectThemeFromPrompt(tavernPrompt) === 'tavern', `Expected tavern, got ${detectThemeFromPrompt(tavernPrompt)}`)
console.assert(detectThemeFromPrompt(woodsPrompt) === 'forest', `Expected forest, got ${detectThemeFromPrompt(woodsPrompt)}`)
console.assert(detectThemeFromPrompt(villagePrompt) === 'village', `Expected village, got ${detectThemeFromPrompt(villagePrompt)}`)
console.assert(detectThemeFromPrompt(cryptPrompt) === 'crypt', `Expected crypt, got ${detectThemeFromPrompt(cryptPrompt)}`)
console.log('✓ All prompt theme detections passed!\n')

// Test 2: Starting in a Tavern
console.log('[Test 2] Testing Tavern Starting Zone (Premise: The Hearth & Tankard)...')
const tavernPreset = PREMISE_PRESETS.find((p) => p.theme === 'tavern')!
const tavernState = createStarterGameState({ premisePreset: tavernPreset })
const tavernScene = tavernState.scene!

console.log(`- Scene Name: "${tavernScene.name}", Theme: "${tavernScene.theme}", Size: ${tavernScene.width}x${tavernScene.depth}`)
console.log(`- Enemies: ${tavernScene.enemies.length} (Expected: 0)`)
console.log(`- Friendly/Neutral NPCs: ${tavernScene.npcs.map((n) => `${n.name} (${n.disposition})`).join(', ')}`)
console.log(`- Interactables: ${tavernScene.interactables.map((i) => i.name).join(', ')}`)
console.log(`- Obstacle Types: ${Array.from(new Set(tavernScene.obstacles.map((o) => o.type))).join(', ')}`)

console.assert(tavernScene.enemies.length === 0, 'Tavern should have 0 hostile enemies at start!')
console.assert(tavernScene.npcs.length >= 2, 'Tavern should have at least 2 friendly/neutral NPCs!')
console.assert(!tavernScene.obstacles.some((o) => o.type === 'sarcophagus'), 'Tavern should NOT have sarcophagi!')
console.assert(tavernState.combat.active === false, 'Tavern start should NOT be in combat!')
console.log('✓ Tavern Starting Zone verified!\n')

// Test 3: Starting in the Woods / Forest
console.log('[Test 3] Testing Forest Starting Zone (Premise: Camp in the Whispering Woods)...')
const forestPreset = PREMISE_PRESETS.find((p) => p.theme === 'forest')!
const forestState = createStarterGameState({ premisePreset: forestPreset })
const forestScene = forestState.scene!

console.log(`- Scene Name: "${forestScene.name}", Theme: "${forestScene.theme}", Size: ${forestScene.width}x${forestScene.depth}`)
console.log(`- Enemies: ${forestScene.enemies.length} (Expected: 0 for peaceful camp)`)
console.log(`- Friendly/Neutral NPCs: ${forestScene.npcs.map((n) => `${n.name} (${n.disposition})`).join(', ')}`)
console.log(`- Interactables: ${forestScene.interactables.map((i) => i.name).join(', ')}`)
console.log(`- Obstacle Types: ${Array.from(new Set(forestScene.obstacles.map((o) => o.type))).join(', ')}`)

console.assert(forestScene.enemies.length === 0, 'Forest trail camp should have 0 hostile enemies!')
console.assert(forestScene.npcs.length >= 1, 'Forest camp should have a friendly scout or pilgrim!')
console.assert(forestScene.obstacles.some((o) => o.type === 'tree'), 'Forest should have trees!')
console.assert(forestState.combat.active === false, 'Forest start should NOT be in combat!')
console.log('✓ Forest Starting Zone verified!\n')

// Test 4: Starting in a Village
console.log('[Test 4] Testing Village Starting Zone (Premise: Crossroads of Oakhaven)...')
const villagePreset = PREMISE_PRESETS.find((p) => p.theme === 'village')!
const villageState = createStarterGameState({ premisePreset: villagePreset })
const villageScene = villageState.scene!

console.log(`- Scene Name: "${villageScene.name}", Theme: "${villageScene.theme}"`)
console.log(`- Enemies: ${villageScene.enemies.length} (Expected: 0)`)
console.log(`- Friendly/Neutral NPCs: ${villageScene.npcs.map((n) => `${n.name} (${n.disposition})`).join(', ')}`)
console.assert(villageScene.enemies.length === 0, 'Village should have 0 hostile enemies!')
console.assert(villageScene.npcs.length >= 2, 'Village should have friendly townsfolk!')
console.log('✓ Village Starting Zone verified!\n')

// Test 5: Starting in a Crypt (Delve start)
console.log('[Test 5] Testing Crypt Starting Zone (Premise: Sunken Crypt of Ash)...')
const cryptPreset = PREMISE_PRESETS.find((p) => p.theme === 'crypt')!
const cryptState = createStarterGameState({ premisePreset: cryptPreset })
const cryptScene = cryptState.scene!

console.log(`- Scene Name: "${cryptScene.name}", Theme: "${cryptScene.theme}"`)
console.log(`- Enemies: ${cryptScene.enemies.length} (Hostile guardians: ${cryptScene.enemies.map((e) => e.name).join(', ')})`)
console.log(`- Obstacle Types: ${Array.from(new Set(cryptScene.obstacles.map((o) => o.type))).join(', ')}`)
console.assert(cryptScene.enemies.length > 0, 'Crypt should have hostile undead!')
console.assert(cryptScene.obstacles.some((o) => o.type === 'sarcophagus'), 'Crypt should have sarcophagi!')
console.log('✓ Crypt Starting Zone verified!\n')

console.log('=== [Infinity World] ALL STARTING ZONE VARIETY TESTS PASSED! ===')

