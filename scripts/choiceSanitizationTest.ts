/**
 * Verification Suite for Sanitizing Codified Internal IDs & Raw Markdown in DM Choices and Narration
 */
import assert from 'node:assert/strict'
import { extractJsonAndSanitizeNarration, stripInternalIds } from '../shared/aiGeminiShared'
import { cleanActionText, parseDmOptions } from '../src/components/DMPanel'

console.log('=== Running DM Choice & Narration Sanitization Suite ===')

// 1. Exact screenshot regressions: codified IDs and raw markdown markers inside choice buttons
assert.equal(
  cleanActionText('Inspect the nearby **Fire-Forged Chest** (`scene_mwx4hewe_3d6_i2`) near the lava vent.'),
  'Inspect the nearby Fire-Forged Chest near the lava vent.'
)
assert.equal(
  cleanActionText('Retrace your steps back north toward **The Great Salt Basin**.'),
  'Retrace your steps back north toward The Great Salt Basin.'
)
console.log('✅ Screenshot choice text sanitization verified')

// 2. stripInternalIds handles various leaked engine ID shapes while keeping valid game text intact
assert.equal(
  stripInternalIds('Inspect **Fire-Forged Chest** (`scene_mwx4hewe_3d6_i2`) near the vent.'),
  'Inspect **Fire-Forged Chest** near the vent.'
)
assert.equal(
  stripInternalIds('Head south through the Obsidian Gate [scene_mwx4hewe_3d6_x0].'),
  'Head south through the Obsidian Gate.'
)
assert.equal(
  stripInternalIds('Speak with Elder Rowan (id: npc_recruited_rowan_1a2b) about the cipher.'),
  'Speak with Elder Rowan about the cipher.'
)
assert.equal(
  stripInternalIds('Examine `puz_abc_node_1` or ambush enemy_goblin_2 near (`hidden_lever_1`).'),
  'Examine or ambush near.'
)

// Must preserve dice notation, DCs, hyphenated names, and normal prose
const normalProse = 'The Fire-Forged Chest emits 2d6 heat beside the Sky-Dock (DC 14).\n\nStep carefully!'
assert.equal(stripInternalIds(normalProse), normalProse)
console.log('✅ stripInternalIds coverage and preservation verified')

// 3. extractJsonAndSanitizeNarration preserves IDs in extracted tool calls while stripping them from cleanText
const toolPayload = `You pry open the glowing chest.
\`\`\`json
{"name": "interactable_state", "args": {"interactableId": "scene_mwx4hewe_3d6_i2", "state": "open"}}
\`\`\`
* **[Action]** Search inside the **Fire-Forged Chest** (\`scene_mwx4hewe_3d6_i2\`) for relics.`

const sanitized = extractJsonAndSanitizeNarration(toolPayload)
assert.equal(sanitized.extractedCalls.length, 1)
assert.equal(sanitized.extractedCalls[0].name, 'interactable_state')
assert.equal(sanitized.extractedCalls[0].args.interactableId, 'scene_mwx4hewe_3d6_i2')
assert.ok(!sanitized.cleanText.includes('scene_mwx4hewe_3d6_i2'), 'Player-facing cleanText must not expose codified ID')

// 4. parseDmOptions produces clean player-facing choices without codified IDs or bolding markers
const parsed = parseDmOptions(toolPayload)
assert.equal(parsed.options.length, 1)
assert.equal(
  cleanActionText(parsed.options[0].action),
  'Search inside the Fire-Forged Chest for relics.'
)
console.log('✅ extractJsonAndSanitizeNarration tool-extraction vs prose cleanup & parseDmOptions verified')

console.log('=== ALL CHOICE SANITIZATION CHECKS PASSED! ===')
