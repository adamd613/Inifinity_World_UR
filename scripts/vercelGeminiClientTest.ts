import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  getGeminiModelCandidates,
  GEMINI_TOOLS_CONFIG,
  processGeminiFunctionCalls,
  extractJsonAndSanitizeNarration,
  buildNarrativeFallback,
} from '../shared/aiGeminiShared'
import { parseDmOptions } from '../src/components/DMPanel'
import { createStarterGameState } from '../shared/state'
import type { DMRequest } from '../shared/types'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

console.log('=== [Infinity World] Running Vercel Configuration & Gemini Client Engine Test ===')

// 1. Verify vercel.json has functions maxDuration set to 60s
const vercelPath = path.resolve(__dirname, '..', 'vercel.json')
const vercelRaw = fs.readFileSync(vercelPath, 'utf8')
const vercelConfig = JSON.parse(vercelRaw)

if (!vercelConfig.functions || !vercelConfig.functions['api/**/*.ts'] || vercelConfig.functions['api/**/*.ts'].maxDuration < 30) {
  throw new Error('FAIL: vercel.json does not configure maxDuration >= 30s for serverless functions!')
}
console.log(`✓ vercel.json configures serverless maxDuration = ${vercelConfig.functions['api/**/*.ts'].maxDuration}s (prevents 10s Hobby timeout)!`)

// 2. Verify candidate model list priority
const candidates = getGeminiModelCandidates()
if (candidates[0] !== 'gemini-flash-lite-latest') {
  throw new Error(`FAIL: Expected gemini-flash-lite-latest first, got ${candidates[0]}`)
}
if (!candidates.includes('gemini-3.1-flash-lite')) {
  throw new Error('FAIL: gemini-3.1-flash-lite missing from candidates!')
}
console.log('✓ Gemini candidate models correctly prioritize ultra-low-latency active models:', candidates.slice(0, 3))

// 3. Verify function declaration schemas are valid
const tools = GEMINI_TOOLS_CONFIG[0].functionDeclarations
const requiredTools = ['deal_damage', 'heal_target', 'apply_condition', 'trigger_combat', 'end_combat', 'change_scene', 'roll_check', 'spawn_creature', 'spawn_npc', 'recruit_npc']
for (const t of requiredTools) {
  const found = tools.find((decl) => decl.name === t)
  if (!found) throw new Error(`FAIL: Missing required tool declaration: ${t}`)
}
console.log(`✓ All ${requiredTools.length} core DM tools and schemas verified in shared Gemini configuration!`)

// 4. Verify function call processing into effects & rolls
const state = createStarterGameState()
const leaderId = state.leaderId
const leader = state.entities[leaderId]

const mockCalls = [
  { name: 'deal_damage', args: { targetId: leaderId, amount: 6, damageType: 'slashing' } },
  { name: 'heal_target', args: { targetId: leaderId, amount: 4 } },
  { name: 'apply_condition', args: { targetId: leaderId, conditionId: 'warded', turns: 2 } },
  { name: 'trigger_combat', args: { reason: 'Goblins ambushed the road' } },
  { name: 'award_xp', args: { amount: 150 } },
  { name: 'give_item', args: { name: 'Silver Dirk', kind: 'weapon', description: 'Glinting dagger' } },
  { name: 'roll_check', args: { attribute: 'agility', dc: 12, label: 'Vault Over Cart' } },
  { name: 'spawn_npc', args: { name: 'Sister Danica', role: 'Healer', description: 'Kind acolyte', disposition: 'friendly' } },
  { name: 'recruit_npc', args: { npcName: 'Sister Danica' } },
]

const dmReq: DMRequest = {
  kind: 'action',
  actorId: leaderId,
  message: 'I attack and recruit',
  state,
}

const { effects, rolls, extraNarration } = processGeminiFunctionCalls(mockCalls, dmReq)

const dmgFx = effects.find((e) => e.type === 'damage') as any
if (!dmgFx || dmgFx.amount !== 6 || dmgFx.targetId !== leaderId) {
  throw new Error('FAIL: deal_damage was not processed correctly!')
}

const healFx = effects.find((e) => e.type === 'heal') as any
if (!healFx || healFx.amount !== 4) {
  throw new Error('FAIL: heal_target was not processed correctly!')
}

const combatFx = effects.find((e) => e.type === 'start_combat')
if (!combatFx) {
  throw new Error('FAIL: trigger_combat was not processed correctly!')
}

const recruitFx = effects.find((e) => e.type === 'recruit_npc') as any
if (!recruitFx || recruitFx.npcName !== 'Sister Danica') {
  throw new Error('FAIL: recruit_npc was not processed correctly!')
}

if (rolls.length !== 1 || !rolls[0].label.includes('Vault Over Cart')) {
  throw new Error('FAIL: roll_check was not processed into RollRecord!')
}

console.log('✓ Successfully processed all Gemini function calls into gameplay effects, rolls, and recruitments!')

// 5. Verify narrative fallback logic
const fallback = buildNarrativeFallback(dmReq, effects, rolls)
if (!fallback || fallback.length < 20) {
  throw new Error('FAIL: Narrative fallback was empty!')
}
console.log('✓ Narrative fallback generated rich context:', fallback.slice(0, 60) + '...')

// 6. Verify Raw JSON Extraction & Sanitization (no raw JSON ever shown in DM text)
const rawWithJsonAndTool = `{"name": "award_xp", "args": {"amount": 75}}\n\nQuinn traces the intricate draconic glyphs.\n\n\`\`\`json\n{"name": "interactable_state", "args": {"interactableId": "lever_1", "state": "open"}}\n\`\`\``
const sanitizedResult = extractJsonAndSanitizeNarration(rawWithJsonAndTool)
if (sanitizedResult.cleanText.includes('"name"') || sanitizedResult.cleanText.includes('{')) {
  throw new Error(`FAIL: Raw JSON leaked into cleanText: ${sanitizedResult.cleanText}`)
}
if (sanitizedResult.extractedCalls.length !== 2) {
  throw new Error(`FAIL: Expected 2 extracted tool calls from raw JSON, got ${sanitizedResult.extractedCalls.length}`)
}
console.log('✓ Raw JSON tool calls cleanly stripped from narration and extracted for execution!')

const wrappedJsonResponse = JSON.stringify({
  narration: 'The obsidian altar hums with ancient starlight.',
  choices: [
    '[Investigation (Intellect DC 13)] Inspect the Corroded Lever mechanism',
    'Pull the Corroded Lever immediately',
  ],
})
const unwrapped = extractJsonAndSanitizeNarration(wrappedJsonResponse)
if (unwrapped.cleanText.includes('"narration"') || !unwrapped.cleanText.includes('The obsidian altar hums')) {
  throw new Error(`FAIL: Failed to unwrap JSON narration object: ${unwrapped.cleanText}`)
}
const unwrappedParsed = parseDmOptions(unwrapped.cleanText)
if (unwrappedParsed.options.length !== 2) {
  throw new Error(`FAIL: Expected 2 parsed option buttons from unwrapped JSON choices, got ${unwrappedParsed.options.length}`)
}
console.log('✓ JSON-wrapped DM response automatically unwrapped into clean prose + 2 clickable buttons!')

// 7. Verify Numbered & Un-bracketed DM Choices Parse as Interactive Buttons (User Screenshot Regression Test)
const screenshotDmText = `Quinn traces the intricate draconic glyphs with practiced focus, your mind effortlessly decoding the overlapping arcane geometries etched into the obsidian altar. [Intellect Check: 16 vs DC 12 - Success!] You realize the inscriptions form a temporary containment ward sealing the nearby **Corroded Lever**, preventing any backlash of volatile star-fire when activated. [XP Awarded: 75 XP]

1. [Investigation (Intellect DC 13)] "Inspect the Corroded Lever mechanism to safely disarm its remaining backlash."
2. "Pull the Corroded Lever immediately to test what lies beyond."
3. "Examine the locked iron-bound sarcophagus chest for hidden traps."`

const parsedScreenshot = parseDmOptions(screenshotDmText)
if (parsedScreenshot.options.length !== 3) {
  throw new Error(`FAIL: Expected 3 option buttons from screenshot text, got ${parsedScreenshot.options.length}`)
}
if (parsedScreenshot.options[0].check?.attr !== 'intellect' || parsedScreenshot.options[0].check?.dc !== 13) {
  throw new Error(`FAIL: Option 1 did not parse Investigation (Intellect DC 13) check: ${JSON.stringify(parsedScreenshot.options[0])}`)
}
if (parsedScreenshot.options[1].tag !== 'Interact') {
  throw new Error(`FAIL: Option 2 expected badge 'Interact', got '${parsedScreenshot.options[1].tag}'`)
}
if (parsedScreenshot.options[2].tag !== 'Examine') {
  throw new Error(`FAIL: Option 3 expected badge 'Examine', got '${parsedScreenshot.options[2].tag}'`)
}
if (parsedScreenshot.preamble.includes('1. [Investigation') || parsedScreenshot.preamble.includes('2. "Pull')) {
  throw new Error('FAIL: Option text remained in preamble instead of being extracted into buttons!')
}
console.log('✓ Numbered & quoted DM choices (with or without bracketed tags) all parse into interactive BG3 buttons!')

console.log('=== [Infinity World] Vercel & Gemini Client Engine Tests PASSED! ===')
