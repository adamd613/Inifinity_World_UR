import { extractJsonAndSanitizeNarration, processGeminiFunctionCalls } from '../shared/aiGeminiShared.js'
import { createStarterGameState, applyEffect, awardXp } from '../shared/state.js'
import { sanitizeGameStateLogs } from '../src/utils/saveManager.js'
import type { DMRequest } from '../shared/types.js'

console.log('=== [Testing DM Pseudo-Command Parsing & Quest System] ===')

const rawModelOutput = `You look up at ++Chief Artificer Barnaby Cogsworth++, who is currently distracted by his own ticking gauntlet, and realize that by applying pressure in a sequence of three quick turns, you can force the system to vent immediately without waiting for the automated cycle. The blueprints hum with a faint, residual arcane energy, confirming your discovery.

[Award XP: 150]
[Manage Quest: "Explore The Docks of Oakhaven" - Objective Updated: "You have discovered the manual override sequence for the Master Steam Pressure Valve."]

The path to the airship is currently blocked by the ++Iron Syndicate's++ patrols, but triggering this valve will vent a massive cloud of superheated, blinding steam across the docks, creating the perfect cover for a daring strike.

* **[Action]** Vent the steam valve immediately to blind the patrols.
* **[Dialogue]** Report the discovery to Barnaby Cogsworth.`

// 1. Test extraction & sanitization
const { cleanText, extractedCalls } = extractJsonAndSanitizeNarration(rawModelOutput)

console.log('[Extracted Tool Calls Count]:', extractedCalls.length)
console.log('[Extracted Tool Calls]:', JSON.stringify(extractedCalls, null, 2))

if (extractedCalls.length !== 2) {
  throw new Error(`Expected 2 extracted calls, got ${extractedCalls.length}`)
}

const xpCall = extractedCalls.find((c) => c.name === 'award_xp')
if (!xpCall || xpCall.args.amount !== 150) {
  throw new Error(`Expected award_xp with 150, got ${JSON.stringify(xpCall)}`)
}

const questCall = extractedCalls.find((c) => c.name === 'manage_quest')
if (!questCall || questCall.args.title !== 'Explore The Docks of Oakhaven' || !questCall.args.note.includes('manual override sequence')) {
  throw new Error(`Expected manage_quest for 'Explore The Docks of Oakhaven', got ${JSON.stringify(questCall)}`)
}

if (cleanText.includes('[Award XP') || cleanText.includes('[Manage Quest')) {
  throw new Error(`Clean text still contains bracket commands!\n${cleanText}`)
}

console.log('✓ extractJsonAndSanitizeNarration successfully extracted award_xp and manage_quest, and stripped raw brackets from text!')

// 2. Test state application
const state = createStarterGameState()
// Set starter quest to match user's scene: "Explore The Docks of Oakhaven"
state.quests = [
  {
    title: 'Explore The Docks of Oakhaven',
    status: 'active',
    note: 'Take in your surroundings and explore the airship docks.',
  },
]

const dReq: DMRequest = {
  actorId: state.leaderId,
  kind: 'action',
  message: 'I inspect the blueprints',
  state,
}

const { effects } = processGeminiFunctionCalls(extractedCalls, dReq, cleanText)
console.log('[Processed Effects]:', JSON.stringify(effects, null, 2))

for (const fx of effects) {
  applyEffect(state, fx)
}

const leader = state.entities[state.leaderId]
console.log(`[Leader XP after award]: ${leader.xp} (was 0)`)
if (leader.xp !== 150) {
  throw new Error(`Expected leader to have 150 XP, got ${leader.xp}`)
}

const quest = state.quests.find((q) => q.title.toLowerCase().includes('docks'))
if (!quest || !quest.note.includes('manual override sequence')) {
  throw new Error(`Quest was not updated with new objective: ${JSON.stringify(quest)}`)
}
console.log(`[Updated Quest]: "${quest.title}" - Note: "${quest.note}"`)
console.log(`[Quest History Entries]:`, quest.history?.length)

if (!quest.history || quest.history.length === 0) {
  throw new Error('Quest history did not record previous note!')
}
console.log('✓ Effects properly awarded XP and updated quest with history in GameState!')

// 3. Test sanitizeGameStateLogs retroactive heal
const legacyState = createStarterGameState()
legacyState.quests = [
  {
    title: 'Explore The Docks of Oakhaven',
    status: 'active',
    note: 'Take in your surroundings and explore the airship docks.',
  },
]
legacyState.log.push({
  id: 'legacy_turn',
  kind: 'dm',
  text: rawModelOutput,
  ts: Date.now(),
})

console.log('[Testing sanitizeGameStateLogs on state with legacy unparsed log]...')
const healedState = sanitizeGameStateLogs(legacyState)
const healedLeader = healedState.entities[healedState.leaderId]

if (healedLeader.xp !== 150) {
  throw new Error(`Expected healed state leader to have 150 XP, got ${healedLeader.xp}`)
}

const healedQuest = healedState.quests.find((q) => q.title.toLowerCase().includes('docks'))
if (!healedQuest || !healedQuest.note.includes('manual override sequence')) {
  throw new Error(`Healed quest was not updated: ${JSON.stringify(healedQuest)}`)
}

const lastLog = healedState.log[healedState.log.length - 1]
if (lastLog.text.includes('[Award XP') || lastLog.text.includes('[Manage Quest')) {
  throw new Error('Healed log still contains bracket commands!')
}

console.log('✓ sanitizeGameStateLogs successfully retroactively awarded 150 XP, updated the quest, and cleaned the log!')
console.log('🎉 ALL TESTS PASSED!')
