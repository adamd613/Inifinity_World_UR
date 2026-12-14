import { createStarterGameState, party, awardXp, applyLevelUp } from '../shared/state'
import { getXpProgress, canEntityLevelUp, SUBCLASSES, FEATS, ABILITIES, getSubclassesForArchetype } from '../shared/rules'

console.log('=== [Infinity World] Running BG3-Style Leveling & Progression Test ===')

// 1. Initial State
const state = createStarterGameState()
const hero = party(state)[0]
console.log(`[Init] Hero: ${hero.name} (${hero.archetype}) Level ${hero.level}, HP: ${hero.hp}/${hero.maxHp}, DEF: ${hero.defense}, SPD: ${hero.speed}, XP: ${hero.xp}`)

if (hero.level !== 1) throw new Error('Hero should start at level 1')

// 2. Award XP under threshold
awardXp(state, 150)
console.log(`[Award 150 XP] XP: ${hero.xp}, Can level up? ${canEntityLevelUp(hero)}`)
const p1 = getXpProgress(hero.xp, hero.level)
console.log(`[Progress] Current tier: ${p1.currentTierXp}/${p1.tierTargetXp} (${p1.percent}%)`)
if (canEntityLevelUp(hero)) throw new Error('Hero should not be ready to level up at 150 XP (threshold is 300)')

// 3. Award XP crossing threshold to Level 2
awardXp(state, 200) // Total 350 XP
console.log(`[Award 200 XP -> Total 350 XP] Can level up? ${canEntityLevelUp(hero)}`)
if (!canEntityLevelUp(hero)) throw new Error('Hero should be ready to level up at 350 XP')

// 4. Test Subclass options for Vanguard
const subclasses = getSubclassesForArchetype(hero.archetype!)
console.log(`[Subclasses available for ${hero.archetype}]`, subclasses.map((s) => `${s.name} (${s.id})`))
if (subclasses.length !== 2) throw new Error('Expected 2 subclasses for archetype')

// 5. Apply Level 2 with Juggernaut subclass & Attribute boosts
const res2 = applyLevelUp(state, hero.id, {
  chosenSubclassId: 'juggernaut',
  attributeBoosts: { might: 1, resilience: 1 },
})

console.log(`[Level 2 Applied] Res:`, res2)
console.log(`[Hero Status] Lvl: ${hero.level}, Subclass: ${hero.subclassName}, HP: ${hero.hp}/${hero.maxHp}, DEF: ${hero.defense}, SPD: ${hero.speed}`)
if ((hero.level as number) !== 2) throw new Error('Hero should be level 2')
if (hero.subclass !== 'juggernaut') throw new Error('Subclass should be juggernaut')
if (!hero.passives?.includes('Iron Plate')) throw new Error('Expected Iron Plate passive')
if (!hero.abilities.includes('shield_slam')) throw new Error('Expected shield_slam ability unlock')

// 6. Award XP to cross Level 3 threshold (900 XP)
awardXp(state, 600) // Total 950 XP
console.log(`[Award 600 XP -> Total 950 XP] Can level up? ${canEntityLevelUp(hero)}`)
if (!canEntityLevelUp(hero)) throw new Error('Hero should be ready to level up to Level 3')

// 7. Apply Level 3 with Feat "Tough"
const oldMaxHp = hero.maxHp
const res3 = applyLevelUp(state, hero.id, {
  chosenFeatId: 'tough',
})

console.log(`[Level 3 Applied with Tough Feat] Res:`, res3)
console.log(`[Hero Status] Lvl: ${hero.level}, Feats: ${hero.feats?.join(', ')}, Max HP: ${oldMaxHp} -> ${hero.maxHp}`)
if ((hero.level as number) !== 3) throw new Error('Hero should be level 3')
if (!hero.feats?.includes('tough')) throw new Error('Expected tough feat')
if (!hero.abilities.includes('iron_bulwark')) throw new Error('Expected iron_bulwark ability unlock at level 3 for Juggernaut')
// Tough grants +3 HP per level = +9 HP
if (hero.maxHp <= oldMaxHp + 3) throw new Error('Tough feat did not boost max HP adequately')

// 8. Award XP to cross Level 4 threshold (2700 XP)
awardXp(state, 1800) // Total 2750 XP
console.log(`[Award 1800 XP -> Total 2750 XP] Can level up? ${canEntityLevelUp(hero)}`)
if (!canEntityLevelUp(hero)) throw new Error('Hero should be ready to level up to Level 4')

// 9. Apply Level 4 with Feat "Mobile"
const oldSpeed = hero.speed
const res4 = applyLevelUp(state, hero.id, {
  chosenFeatId: 'mobile',
})
console.log(`[Level 4 Applied with Mobile Feat] Res:`, res4)
console.log(`[Hero Status] Lvl: ${hero.level}, Speed: ${oldSpeed} -> ${hero.speed}`)
if ((hero.level as number) !== 4) throw new Error('Hero should be level 4')

// 10. Verify ability unlocks
console.log(`[Hero Abilities]`, hero.abilities)
if (!hero.abilities.includes('whirlwind')) throw new Error('Expected whirlwind ability unlock at lvl 4 for Juggernaut')

console.log('=== [Infinity World] Leveling & Progression Test PASSED! ===')
