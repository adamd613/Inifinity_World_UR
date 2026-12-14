/**
 * Verification test for Adventure Saves and Character Vault storage in Infinity World.
 */

// Simple Node-compatible in-memory mock for localStorage
const memoryStore = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => memoryStore.get(k) || null,
  setItem: (k: string, v: string) => memoryStore.set(k, v),
  removeItem: (k: string) => memoryStore.delete(k),
  clear: () => memoryStore.clear(),
}

import {
  saveAdventure,
  autoSaveAdventure,
  getSavedAdventures,
  getAutoSave,
  getLatestPlayableAdventure,
  deleteAdventure,
  saveCharacter,
  saveHeroFromGameState,
  getSavedCharacters,
  deleteCharacter,
  getAdventuresForCharacter,
} from '../src/utils/saveManager'
import { createStarterGameState, applyLevelUp } from '../shared/state'
import { PREMISE_PRESETS } from '../shared/origins'

console.log('=== [Infinity World] Running Adventure & Character Save System Test ===')

// 1. Create a starter state
const state = createStarterGameState({
  premisePreset: PREMISE_PRESETS[0],
})

console.log(`[Init State] Campaign: "${state.campaignTitle}", Leader: ${state.leaderId}, Party count: ${state.partyIds.length}`)

// 2. Test Auto-Save
console.log('\n[Testing Auto-Save]')
const auto = autoSaveAdventure(state)
console.log(`[Auto-Save Created] ID: ${auto.id}, Title: "${auto.title}", Scene: ${auto.sceneName}`)
const loadedAuto = getAutoSave()
if (!loadedAuto || loadedAuto.id !== 'autosave') {
  throw new Error('Auto-save failed to retrieve!')
}
console.log('✓ Auto-save verified successfully!')

// 3. Test Manual Adventure Save
console.log('\n[Testing Manual Adventure Save]')
const manual1 = saveAdventure(state, 'Chapter 1: The Crypt Entrance')
console.log(`[Manual Save 1 Created] ID: ${manual1.id}, Title: "${manual1.title}", Leader: ${manual1.leaderName} (Lvl ${manual1.leaderLevel} ${manual1.leaderRace} ${manual1.leaderClass})`)

const allSaves = getSavedAdventures()
console.log(`[Saved Adventures Count] Total: ${allSaves.length}`)
if (allSaves.length !== 1 || allSaves[0].title !== 'Chapter 1: The Crypt Entrance') {
  throw new Error('Manual save failed verification!')
}
console.log('✓ Manual save verified successfully!')

// 4. Test Latest Playable Adventure
console.log('\n[Testing getLatestPlayableAdventure]')
const latest = getLatestPlayableAdventure()
if (!latest) {
  throw new Error('getLatestPlayableAdventure returned null!')
}
console.log(`[Latest Playable Adventure] Title: "${latest.title}", Updated: ${new Date(latest.updatedAt).toLocaleTimeString()}`)
console.log('✓ Latest playable adventure verified!')

// 5. Test Character Vault
console.log('\n[Testing Character Vault]')
const testHero = {
  id: 'vault_hero_1',
  name: 'Astrid Starfall',
  pronouns: 'she/her',
  archetype: 'arcanist',
  race: 'elf',
  raceName: 'Elf',
  origin: 'sanctuary_scholar',
  traits: ['fey_teleportation', 'spell_sniper'],
  attributes: { might: 8, agility: 14, resilience: 12, intellect: 17, awareness: 13, presence: 10 },
  appearance: { skin: '#fae7d0', hair: '#c0c0c0', cloth: '#1e3a8a', metal: '#ffd700', body: 'slender', headgear: 'circlet', hairStyle: 'long', weapon: 'wand_orb' },
  bio: 'A high elven astronomer studying the cosmic rifts.',
  level: 3,
}

const savedHero = saveCharacter(testHero)
console.log(`[Saved Hero to Vault] Name: ${savedHero.name}, Lvl: ${savedHero.level}, Race: ${savedHero.raceName}, Class: ${savedHero.archetype}`)

const vaultList = getSavedCharacters()
console.log(`[Vault Count] Total: ${vaultList.length}`)
if (vaultList.length !== 1 || vaultList[0].name !== 'Astrid Starfall') {
  throw new Error('Character vault failed verification!')
}
console.log('✓ Character vault save and load verified successfully!')

// 6. Test Taking the Same Hero Through Different Saves
console.log('\n[Testing Taking Same Hero Through Multiple Separate Saves]')

// Create an elite hero in the Vault
const eliteHero = saveCharacter({
  id: 'vault_valen_ironheart',
  name: 'Valen Ironheart',
  archetype: 'vanguard',
  race: 'human',
  raceName: 'Human',
  origin: 'exiled_noble',
  traits: ['tenacious_spirit', 'shield_bastion'],
  level: 3,
  xp: 950,
  subclass: 'juggernaut',
  subclassName: 'Juggernaut',
  feats: ['tough'],
  maxHp: 44,
  defense: 18,
  speed: 6,
  abilities: ['cleaving_strike', 'javelin', 'second_wind', 'shield_slam', 'iron_bulwark'],
})

console.log(`[Created Vault Hero] ${eliteHero.name} (Level ${eliteHero.level} ${eliteHero.subclassName} ${eliteHero.archetype})`)

// Embark into Save #1: Crypt Odyssey
const save1State = createStarterGameState({
  character: eliteHero,
  premisePreset: {
    id: 'crypt_campaign_1',
    title: 'The Catacombs of Agony',
    text: 'A dread silence hangs over the catacombs.',
    theme: 'crypt',
  },
})

const playerInSave1 = save1State.entities[save1State.leaderId]
console.log(`[Save 1 Inited] Leader: ${playerInSave1.name}, Lvl: ${playerInSave1.level}, Subclass: ${playerInSave1.subclassName}, MaxHP: ${playerInSave1.maxHp}`)
if (playerInSave1.level !== 3 || playerInSave1.subclass !== 'juggernaut' || playerInSave1.maxHp !== 44) {
  throw new Error('Save 1 failed to initialize with Vault Hero progression!')
}

// Save Adventure #1
const manualSave1 = saveAdventure(save1State, 'Save 1: Catacombs Expedition')

// Progress Valen to Level 4 in Save #1
applyLevelUp(save1State, playerInSave1.id, { chosenFeatId: 'mobile', unlockedAbilityId: 'whirlwind' })
console.log(`[Save 1 Hero Progressed] New Lvl: ${playerInSave1.level}, Speed: ${playerInSave1.speed}, Feats: ${playerInSave1.feats?.join(', ')}`)

// Update Valen in Hero Vault directly from the active game state
const updatedVaultHero = saveHeroFromGameState(save1State, playerInSave1.id)
console.log(`[Vault Hero Updated from Game] ${updatedVaultHero.name} is now Level ${updatedVaultHero.level} in Vault!`)

if (updatedVaultHero.level !== 4 || !updatedVaultHero.feats?.includes('mobile')) {
  throw new Error('Failed to update Vault hero progression from active game state!')
}

// Now embark with the same updated Hero into Save #2: A completely separate Sunken Temple campaign!
const save2State = createStarterGameState({
  character: updatedVaultHero,
  premisePreset: {
    id: 'temple_campaign_2',
    title: 'Sunken Temple of the Sunstone',
    text: 'Deep within the sunken ziggurat, holy flames gutter in the damp.',
    theme: 'temple',
  },
})

const playerInSave2 = save2State.entities[save2State.leaderId]
console.log(`[Save 2 Inited with Same Hero] Leader: ${playerInSave2.name}, Lvl: ${playerInSave2.level}, Subclass: ${playerInSave2.subclassName}, Speed: ${playerInSave2.speed}`)
if (playerInSave2.level !== 4 || playerInSave2.speed !== 8 || !playerInSave2.feats?.includes('mobile')) {
  throw new Error('Save 2 failed to inherit updated Level 4 hero!')
}

const manualSave2 = saveAdventure(save2State, 'Save 2: Sunstone Temple')

// Verify both saves are distinct and separate
const currentSaves = getSavedAdventures()
console.log(`[Current Adventure Saves Count] Total: ${currentSaves.length}`)
const saveTitles = currentSaves.map((s) => s.title)
console.log('[Saves List]:', saveTitles)

if (!saveTitles.includes('Save 1: Catacombs Expedition') || !saveTitles.includes('Save 2: Sunstone Temple')) {
  throw new Error('Both separate adventure saves were not found in storage!')
}

// Verify getAdventuresForCharacter correctly queries campaigns for this character
const valenAdventures = getAdventuresForCharacter(updatedVaultHero)
console.log(`[Adventures for Valen Ironheart] Found: ${valenAdventures.length}`)
if (valenAdventures.length !== 2) {
  throw new Error(`Expected 2 adventures for Valen Ironheart, got ${valenAdventures.length}`)
}
console.log('✓ Successfully verified getAdventuresForCharacter!')

// Verify deleting Save #1 leaves Save #2 and the Hero Vault completely intact
deleteAdventure(manualSave1.id)
const savesAfterDelete = getSavedAdventures()
if (savesAfterDelete.length !== 2 || savesAfterDelete.some((s) => s.id === manualSave1.id)) {
  throw new Error('Failed to isolate adventure deletion!')
}

const vaultHeroesFinal = getSavedCharacters()
console.log(`[Vault Heroes After Adventure Delete]: ${vaultHeroesFinal.map((h) => `${h.name} (Lvl ${h.level})`).join(', ')}`)
if (!vaultHeroesFinal.some((h) => h.id === updatedVaultHero.id && h.level === 4)) {
  throw new Error('Deleting an adventure corrupted the separate Hero Vault!')
}
console.log('✓ Successfully verified that Heroes and Saved Games are separate saves, and heroes can be taken through multiple campaigns!')

// 7. Cleanup
deleteAdventure(manual1.id)
deleteAdventure(manualSave2.id)
deleteCharacter(savedHero.id)
deleteCharacter(updatedVaultHero.id)

console.log('\n=== [Infinity World] Adventure & Character Save System PASSED! ===')

