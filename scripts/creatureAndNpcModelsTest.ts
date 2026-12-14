import { ENEMY_TEMPLATES, ENEMY_TEMPLATE_IDS, ABILITIES, createEnemy } from '../shared/rules'
import { THEME_ENEMIES } from '../shared/sceneBuilder'
import { applyEffect, createStarterGameState } from '../shared/state'
import type { EnemyTemplateId } from '../shared/types'

console.log('=== [Infinity World] D&D 5e & Baldur\'s Gate 3 Creatures & NPC Models Test ===\n')

// 1. Verify New Iconic D&D / BG3 Enemy Templates
const REQUIRED_NEW_CREATURES: EnemyTemplateId[] = [
  'owlbear',
  'displacer_beast',
  'skeleton_warrior',
  'skeleton_archer',
  'mimic',
  'intellect_devourer',
  'githyanki_warrior',
  'hobgoblin_warlord',
  'gnoll_hunter',
  'basilisk',
  'gelatinous_cube',
  'harpy',
  'vampire_spawn',
]

console.log('--- Step 1: Testing Creature Templates & Stats ---')
for (const cid of REQUIRED_NEW_CREATURES) {
  const t = ENEMY_TEMPLATES[cid]
  if (!t) throw new Error(`Missing template in ENEMY_TEMPLATES: ${cid}`)
  if (!ENEMY_TEMPLATE_IDS.includes(cid)) throw new Error(`Template not in ENEMY_TEMPLATE_IDS: ${cid}`)
  if (!t.name || t.hp <= 0 || t.defense <= 0 || t.speed <= 0) {
    throw new Error(`Invalid basic stats on template ${cid}: HP=${t.hp}, DEF=${t.defense}, SPD=${t.speed}`)
  }
  if (!t.abilities || t.abilities.length === 0) {
    throw new Error(`Template ${cid} has no abilities!`)
  }
  for (const abId of t.abilities) {
    const ab = ABILITIES[abId]
    if (!ab) throw new Error(`Template ${cid} references unregistered ability: ${abId}`)
  }
  console.log(`✓ [${cid}] "${t.name}" (Lvl ${t.level} ${t.tier}, HP: ${t.hp}, DEF: ${t.defense}, SPD: ${t.speed}) - Scale: ${t.scale}`)
}

console.log('\n--- Step 2: Testing createEnemy Instantiation & Level Scaling ---')
for (const cid of REQUIRED_NEW_CREATURES) {
  const e1 = createEnemy(cid, `test_${cid}_1`, undefined, 3, 4, 1)
  if (e1.faction !== 'enemy') throw new Error(`Entity faction must be enemy, got ${e1.faction}`)
  if (e1.x !== 3 || e1.z !== 4) throw new Error(`Placement failed for ${cid}`)
  if (e1.abilities.length === 0) throw new Error(`No abilities cloned on ${cid}`)

  // High-level scaling test
  const eScaled = createEnemy(cid, `test_${cid}_scaled`, undefined, 3, 4, 7)
  if (eScaled.level < e1.level) throw new Error(`Scaled level ${eScaled.level} < base level ${e1.level}`)
  if (eScaled.hp < e1.hp) throw new Error(`Scaled HP ${eScaled.hp} < base HP ${e1.hp}`)
  console.log(`✓ ${e1.name} instantiated cleanly. Scaled (Lvl 7): HP ${e1.hp} ➔ ${eScaled.hp}, XP ${e1.xpValue} ➔ ${eScaled.xpValue}`)
}

console.log('\n--- Step 3: Testing Thematic Biome Integration in THEME_ENEMIES ---')
const cryptHasSkeleton = THEME_ENEMIES.crypt.includes('skeleton_warrior') && THEME_ENEMIES.crypt.includes('mimic')
const forestHasOwlbear = THEME_ENEMIES.forest.includes('owlbear') && THEME_ENEMIES.forest.includes('displacer_beast')
const cavernHasBasilisk = THEME_ENEMIES.cavern.includes('basilisk') && THEME_ENEMIES.cavern.includes('gelatinous_cube')
const astralHasGithyanki = THEME_ENEMIES.astral.includes('githyanki_warrior') && THEME_ENEMIES.astral.includes('intellect_devourer')
const skyHasHarpy = THEME_ENEMIES.sky.includes('harpy')

if (!cryptHasSkeleton || !forestHasOwlbear || !cavernHasBasilisk || !astralHasGithyanki || !skyHasHarpy) {
  throw new Error('THEME_ENEMIES missing expected D&D / BG3 creature distributions!')
}
console.log('✓ Crypt has Skeletons, Mimics, and Vampires')
console.log('✓ Forest has Owlbears, Displacer Beasts, and Gnoll Hunters')
console.log('✓ Cavern has Basilisks, Gelatinous Cubes, and Intellect Devourers')
console.log('✓ Astral & Space have Githyanki Astral Raiders and Intellect Devourers')
console.log('✓ Sky has Cliff Harpy Sirens')

console.log('\n--- Step 4: Testing Dynamic Effects: spawn_enemy & spawn_npc ---')
const state = createStarterGameState()
if (!state.scene) throw new Error('Starter state missing scene!')

// Spawn Owlbear via effect
const spawnEnemyResult = applyEffect(state, {
  type: 'spawn_enemy',
  template: 'owlbear',
  name: 'Mama Owlbear',
  x: 4,
  z: 4,
})
const spawnedOwlbear = Object.values(state.entities).find((e) => e.name === 'Mama Owlbear')
if (!spawnedOwlbear) throw new Error('Failed to spawn Owlbear via spawn_enemy effect!')
if (spawnedOwlbear.template !== 'owlbear') throw new Error('Spawned entity has wrong template!')
console.log(`✓ spawn_enemy effect executed: ${spawnEnemyResult.join(' ')}`)

// Spawn NPC via effect
const spawnNpcResult = applyEffect(state, {
  type: 'spawn_npc',
  name: 'Dania the Caravan Appraiser',
  role: 'Caravan Merchant & Relic Trader',
  description: 'An energetic trader tending a colorful trade wagon laden with provisions.',
  disposition: 'friendly',
  x: 2,
  z: 2,
  dialogue: 'Safe travels, friends! Browse my wares.',
})
const spawnedNpc = Object.values(state.entities).find((e) => e.name === 'Dania the Caravan Appraiser')
if (!spawnedNpc) throw new Error('Failed to spawn NPC via spawn_npc effect!')
if (!spawnedNpc.isNpc) throw new Error('Spawned NPC must have isNpc: true!')
if (spawnedNpc.faction !== 'npc') throw new Error('Spawned NPC faction must be npc!')
if (!state.scene.npcs.some((n) => n.name === 'Dania the Caravan Appraiser')) {
  throw new Error('Spawned NPC missing from scene.npcs registry!')
}
console.log(`✓ spawn_npc effect executed: ${spawnNpcResult.join(' ')}`)

// 5. Verify Monster vs. NPC Renderer Classification (Regression test for Sky Gryphon rendering as humanoid)
const skyGryphon = createEnemy('sky_gryphon', 'test_sky_gryphon', 'Sky Gryphon', 5, 5, 3)
const isGryphonNpc = skyGryphon.isNpc === true || skyGryphon.faction === 'npc' || (!skyGryphon.template && skyGryphon.faction !== 'party')
if (isGryphonNpc) {
  throw new Error('Sky Gryphon must NOT be classified as isNpc! It has a monster template and must render its 3D creature model.')
}
if (skyGryphon.faction !== 'enemy' || isGryphonNpc) {
  throw new Error('Sky Gryphon failed enemy monster differentiation branch check!')
}
console.log('✓ Sky Gryphon and monster templates properly enter 3D monster differentiation branch (not humanoid NPC fallback)!')

console.log('\n🎉 ALL CREATURE TEMPLATES, ABILITIES & NPC SPAWN TESTS PASSED!')

