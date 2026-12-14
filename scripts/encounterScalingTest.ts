import { ENEMY_TEMPLATES, ENEMY_TEMPLATE_IDS, createEnemy } from '../shared/rules'
import { THEMES, THEME_ENEMIES, THEME_BOSS, buildEncounter, generateScene, defaultSpec, type Difficulty } from '../shared/sceneBuilder'
import { mulberry32 } from '../shared/dice'
import type { Theme } from '../shared/types'

console.log('🧪 Starting Difficulty Scaling & Thematic Bosses Test...\n')

// --- Step 1: Validate Enemy Templates & Tiers ---
console.log('--- Step 1: Validating Enemy Bestiary & Tiers ---')
console.log(`Total enemy templates: ${ENEMY_TEMPLATE_IDS.length}`)
if (ENEMY_TEMPLATE_IDS.length < 20) {
  throw new Error(`Expected at least 20 enemy templates across all tiers, found ${ENEMY_TEMPLATE_IDS.length}`)
}

for (const id of ENEMY_TEMPLATE_IDS) {
  const t = ENEMY_TEMPLATES[id]
  if (!t.name || !t.abilities.length || t.hp <= 0 || t.defense <= 0) {
    throw new Error(`Enemy template ${id} is missing core attributes`)
  }
}
console.log('✅ All enemy templates have valid stats and abilities.')

// --- Step 2: Validate Thematic Story Bosses ---
console.log('\n--- Step 2: Validating Thematic Story Bosses ---')
const bossThemes: Theme[] = ['crypt', 'volcano', 'glacier', 'astral', 'cavern', 'temple', 'ruins', 'swamp', 'forest', 'sky', 'abyssal', 'space']
for (const theme of bossThemes) {
  const bossId = THEME_BOSS[theme]
  if (!bossId) throw new Error(`Missing THEME_BOSS for theme: ${theme}`)
  const boss = ENEMY_TEMPLATES[bossId]
  if (!boss) throw new Error(`Boss template ${bossId} not found in ENEMY_TEMPLATES`)
  if (!boss.isBoss) throw new Error(`Expected boss ${bossId} to have isBoss: true`)
  if (!boss.bossTitle) throw new Error(`Expected boss ${bossId} to have a bossTitle`)
  if (boss.hp < 100) throw new Error(`Boss ${bossId} HP should be >= 100, found ${boss.hp}`)
  if (boss.xp < 1800) throw new Error(`Boss ${bossId} XP should be >= 1800, found ${boss.xp}`)
  console.log(`  👑 [${theme.toUpperCase()}] ${boss.name} (${boss.bossTitle}) - HP: ${boss.hp}, DEF: ${boss.defense}, XP: ${boss.xp}`)
}
console.log('✅ All environmental themes have dedicated, formidable story bosses.')

// --- Step 3: Validate Dynamic Encounter Scaling by Party Level ---
console.log('\n--- Step 3: Testing Encounter Scaling by Party Level ---')
const rng1 = mulberry32(12345)
const lvl1Encounter = buildEncounter('crypt', 'medium', 1, rng1)
console.log('Level 1 Crypt Encounter (Medium):', lvl1Encounter)
for (const e of lvl1Encounter) {
  const t = ENEMY_TEMPLATES[e.template]
  if (t.level > 3) throw new Error(`Level 1 party faced over-leveled foe ${t.name} (Lvl ${t.level})`)
}
console.log('✅ Level 1 party properly encounters lower-tier skirmishers and minions.')

const rng4 = mulberry32(12345)
const lvl4Encounter = buildEncounter('crypt', 'hard', 4, rng4)
console.log('Level 4 Crypt Encounter (Hard):', lvl4Encounter)
const hasTier2 = lvl4Encounter.some((e) => ENEMY_TEMPLATES[e.template].level >= 3)
if (!hasTier2) throw new Error('Level 4 Hard encounter should include at least one elite (level >= 3)')
console.log('✅ Level 4 party properly encounters elite vanguard hostiles.')

const rng7 = mulberry32(12345)
const lvl7ForestEncounter = buildEncounter('forest', 'hard', 7, rng7)
console.log('Level 7 Forest Encounter (Hard):', lvl7ForestEncounter)
const totalXpLvl7 = lvl7ForestEncounter.reduce((acc, e) => acc + ENEMY_TEMPLATES[e.template].xp * e.count, 0)
const totalXpLvl1 = lvl1Encounter.reduce((acc, e) => acc + ENEMY_TEMPLATES[e.template].xp * e.count, 0)
if (totalXpLvl7 <= totalXpLvl1 * 2) {
  throw new Error(`Expected Level 7 encounter XP (${totalXpLvl7}) to significantly exceed Level 1 (${totalXpLvl1})`)
}
console.log(`✅ Level 7 encounter XP (${totalXpLvl7}) properly scales beyond Level 1 (${totalXpLvl1}).`)

// --- Step 4: Validate Boss Generation Across All Themes ---
console.log('\n--- Step 4: Testing Boss Encounter Generation ---')
for (const theme of bossThemes) {
  const rngBoss = mulberry32(42)
  const bossEncounter = buildEncounter(theme, 'boss', 5, rngBoss)
  const bossId = THEME_BOSS[theme]
  const bossEntry = bossEncounter.find((e) => e.template === bossId)
  if (!bossEntry) {
    throw new Error(`Boss encounter for ${theme} did not include expected boss ${bossId}`)
  }
  if (bossEntry.count !== 1) {
    throw new Error(`Boss count should be exactly 1, found ${bossEntry.count}`)
  }
  const totalCount = bossEncounter.reduce((acc, e) => acc + e.count, 0)
  if (totalCount < 1 || totalCount > 4) {
    throw new Error(`Boss encounter creature count should be between 1 and 4, found ${totalCount}`)
  }
  console.log(`  ⚔️ ${theme.toUpperCase()} Boss Encounter: ${bossEncounter.map((e) => `${e.count}x ${e.name}`).join(', ')}`)
}
console.log('✅ Boss encounters generate the thematic story boss accompanied by tactical escort.')

// --- Step 4b: Validate Context-Aware Dragon Encounter Generation ---
console.log('\n--- Step 4b: Testing Context-Aware Dragon Boss Generation ---')
const dragonRng = mulberry32(777)
const dragonMawEncounter = buildEncounter('volcano', 'boss', 5, dragonRng, "Calamity Peak - Dragon's Maw")
const hasDragon = dragonMawEncounter.some((e) => e.template === 'ancient_dragon')
if (!hasDragon) {
  throw new Error("Expected scene 'Calamity Peak - Dragon's Maw' to spawn ancient_dragon!")
}
console.log(`  🐉 Dragon's Maw Spawned: ${dragonMawEncounter.map((e) => `${e.count}x ${e.name} (${e.template})`).join(', ')}`)
console.log('✅ Dragon scenes properly spawn ancient chromatic dragons instead of generic theme default!')

// --- Step 5: Validate Entity Instantiation & Level Scaling ---
console.log('\n--- Step 5: Testing Entity Instantiation & Dynamic Stat Scaling ---')
const baseGhoul = createEnemy('ash_ghoul', 'foe_1', undefined, 2, 2, 1)
const scaledGhoul = createEnemy('ash_ghoul', 'foe_2', undefined, 2, 2, 5)
console.log(`Base Ghoul HP (party lvl 1): ${baseGhoul.hp}, DEF: ${baseGhoul.defense}, XP: ${baseGhoul.xpValue}`)
console.log(`Scaled Ghoul HP (party lvl 5): ${scaledGhoul.hp}, DEF: ${scaledGhoul.defense}, XP: ${scaledGhoul.xpValue}`)
if (scaledGhoul.hp <= baseGhoul.hp) throw new Error('Expected scaled enemy HP to exceed base HP when party level is higher')
if ((scaledGhoul.xpValue ?? 0) <= (baseGhoul.xpValue ?? 0)) throw new Error('Expected scaled enemy XP to exceed base XP')

const lichBoss = createEnemy('sepulcher_lich', 'boss_1', undefined, 5, 5, 7)
if (!lichBoss.isBoss) throw new Error('Expected instantiated boss to have isBoss: true')
if (!lichBoss.bossTitle) throw new Error('Expected instantiated boss to preserve bossTitle')
console.log(`Instantiated Boss: ${lichBoss.name} (${lichBoss.bossTitle}) - HP: ${lichBoss.hp}, isBoss: ${lichBoss.isBoss}`)

// --- Step 6: Validate Scene Blueprint Boss Placement ---
console.log('\n--- Step 6: Testing Scene Blueprint Boss Placement ---')
const bossSpec = defaultSpec('crypt', 'Tomb of the Arch-Lich', 'A dread sepulcher.', 'boss', 7, 'test_boss_seed')
const bossScene = generateScene(bossSpec, 'scene_boss_test')
const placedBoss = bossScene.enemies.find((e) => e.template === 'sepulcher_lich')
if (!placedBoss) throw new Error('Scene blueprint did not contain boss')
if (!placedBoss.isBoss) throw new Error('Scene blueprint enemy spawn did not have isBoss: true')
console.log(`Placed Boss: ${placedBoss.name} at (${placedBoss.x}, ${placedBoss.z}), isBoss: ${placedBoss.isBoss}`)

console.log('\n🎉 ALL DIFFICULTY SCALING & THEMATIC BOSS TESTS PASSED!')
