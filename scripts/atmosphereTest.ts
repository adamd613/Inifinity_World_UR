/**
 * Test Suite: Map Variance, Dynamic Atmospheres, 2.5D Elevation & Hazard Surfaces
 */
import { generateScene, defaultSpec } from '../shared/sceneBuilder'
import { resolveAttack, resolveAbility, resolveSurfaceEffect } from '../shared/rules'
import { createPartyMember } from '../shared/rules'
import type { SceneBlueprint } from '../shared/types'

console.log('=== [Infinity World] Running Map Variance & Atmosphere Test ===')

// 1. Verify New Themes Generation
const volcanoSpec = defaultSpec('volcano', 'Obsidian Caldron', 'Bubbling lava pools and glowing vents', 'medium', 2)
const volcanoScene = generateScene(volcanoSpec)
console.log(`[Theme: volcano] Floor: ${volcanoScene.floorColor}, Obstacles: ${volcanoScene.obstacles.length}, Surfaces: ${volcanoScene.surfaces?.length || 0}`)
if (!volcanoScene.surfaces?.some((s) => s.type === 'fire')) {
  throw new Error('Volcano scene did not generate fire hazard surfaces!')
}

const glacierSpec = defaultSpec('glacier', 'Frostpeak Trench', 'Bitter winds and treacherous blue pack ice', 'medium', 2)
const glacierScene = generateScene(glacierSpec)
console.log(`[Theme: glacier] Floor: ${glacierScene.floorColor}, Obstacles: ${glacierScene.obstacles.length}, Surfaces: ${glacierScene.surfaces?.length || 0}`)
if (!glacierScene.surfaces?.some((s) => s.type === 'ice')) {
  throw new Error('Glacier scene did not generate ice hazard surfaces!')
}

const astralSpec = defaultSpec('astral', 'Starlight Citadel', 'Cosmic rifts and floating celestial stone', 'medium', 2)
const astralScene = generateScene(astralSpec)
console.log(`[Theme: astral] Floor: ${astralScene.floorColor}, Obstacles: ${astralScene.obstacles.length}, FogLevel: ${astralScene.ambient.fogLevel}`)
if (astralScene.ambient.fogLevel !== 'spectral') {
  throw new Error('Astral scene did not assign spectral fog level!')
}

// 2. Verify 2.5D Elevation in Cathedral & Chasm
const cathedralSpec = { ...defaultSpec('temple', 'Sunken Cathedral', 'A grand sacred cathedral', 'light', 1), layout: 'cathedral' as const }
const cathedralScene = generateScene(cathedralSpec)
const hasRaisedDais = cathedralScene.heights?.some((h) => h > 0)
console.log(`[Layout: cathedral] Elevated dais cells detected: ${cathedralScene.heights?.filter((h) => h > 0).length}`)
if (!hasRaisedDais) {
  throw new Error('Cathedral did not generate elevated altar dais!')
}

const chasmSpec = { ...defaultSpec('cavern', 'The Black Fissure', 'A chasm dividing the cavern', 'medium', 2), layout: 'chasm' as const }
const chasmScene = generateScene(chasmSpec)
const hasSunkenTrench = chasmScene.heights?.some((h) => h < 0)
console.log(`[Layout: chasm] Sunken trench cells detected: ${chasmScene.heights?.filter((h) => h < 0).length}`)
if (!hasSunkenTrench) {
  throw new Error('Chasm did not generate sunken trench!')
}

// 3. Verify High Ground Advantage (+2 attack roll bonus)
const hero = createPartyMember('vanguard', 'Highlander', 'h1')
hero.attributes.might = 10 // modifier 0, level 1 prof +2 => base bonus +2
hero.x = 5
hero.z = 2

const enemy = createPartyMember('shadowblade', 'Goblin Scout', 'e1')
enemy.attributes.might = 10
enemy.defense = 14
enemy.x = 5
enemy.z = 5

// Scenario A: Flat Ground
const flatRes = resolveAttack(hero, enemy, {
  attribute: 'might',
  dice: '1d8',
  label: 'Longsword Strike',
  highGround: false,
  rng: () => 0.5, // d20 roll: 11 + 2 = 13 vs DEF 14 -> Miss
})
console.log(`[Attack Flat Ground] Roll: ${flatRes.rolls[0].total} vs DC ${flatRes.rolls[0].dc} (Hit: ${flatRes.rolls[0].success})`)

// Scenario B: Elevated High Ground (+2 Bonus)
const highRes = resolveAttack(hero, enemy, {
  attribute: 'might',
  dice: '1d8',
  label: 'Longsword Strike',
  highGround: true,
  rng: () => 0.5, // d20 roll: 11 + 2 + 2 = 15 vs DEF 14 -> Hit!
})
console.log(`[Attack High Ground] Roll: ${highRes.rolls[0].total} vs DC ${highRes.rolls[0].dc} (Hit: ${highRes.rolls[0].success})`)
if (highRes.rolls[0].total !== flatRes.rolls[0].total + 2) {
  throw new Error(`High ground advantage bonus expected +2, got diff: ${highRes.rolls[0].total - flatRes.rolls[0].total}`)
}
if (!highRes.rolls[0].label.includes('[High Ground +2]')) {
  throw new Error('High Ground tag missing from roll label!')
}

// 4. Verify Hazard Surface Mechanical Consequences
const fireOutcome = resolveSurfaceEffect(hero, 'fire', () => 0.6)
console.log(`[Surface: Fire] Line: ${fireOutcome.lines[0]}, Damage: ${fireOutcome.effects[0]?.type === 'damage' ? fireOutcome.effects[0].amount : 0}`)
if (fireOutcome.effects[0]?.type !== 'damage') throw new Error('Fire surface did not inflict damage effect!')

const blessedOutcome = resolveSurfaceEffect(hero, 'blessed')
console.log(`[Surface: Blessed] Line: ${blessedOutcome.lines[0]}, Condition: ${blessedOutcome.effects[0]?.type === 'condition' ? blessedOutcome.effects[0].condition.name : ''}`)
if (blessedOutcome.effects[0]?.type !== 'condition' || blessedOutcome.effects[0].condition.id !== 'blessed') {
  throw new Error('Blessed surface did not apply blessed condition!')
}

console.log('=== [Infinity World] Map Variance & Atmosphere Tests PASSED! ===')

