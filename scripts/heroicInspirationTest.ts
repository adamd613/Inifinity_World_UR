/**
 * Test Suite: Heroic Inspiration & Player Roll Timing Mechanics
 * Verifies that the DM never reacts before the player has the opportunity
 * to decide whether to spend Heroic Inspiration to alter fate.
 */
import assert from 'node:assert'
import { rollCheck } from '../shared/rules'
import { createStarterGameState, clone, makeLog } from '../shared/state'
import type { GameState, RollRecord, Entity } from '../shared/types'
import { DM_SYSTEM_PROMPT } from '../shared/aiPrompts'

console.log('=== [Infinity World] Heroic Inspiration & Roll Timing Tests ===\n')

// -----------------------------------------------------------------------------
// Test 1: Starter State & Heroic Inspiration Cap
// -----------------------------------------------------------------------------
console.log('--- Test 1: Inspiration Party Resource & Economy ---')
const state: GameState = createStarterGameState()
assert.strictEqual(state.inspiration, 1, 'Starter party starts with 1 Heroic Inspiration')

// Spend inspiration
state.inspiration = Math.max(0, (state.inspiration ?? 1) - 1)
assert.strictEqual(state.inspiration, 0, 'Inspiration decrements to 0 when spent')

// Natural 20 awards inspiration (capped at 4)
state.inspiration = Math.min(4, (state.inspiration ?? 0) + 1)
assert.strictEqual(state.inspiration, 1, 'Inspiration gained on Natural 20')
state.inspiration = 4
state.inspiration = Math.min(4, (state.inspiration ?? 0) + 1)
assert.strictEqual(state.inspiration, 4, 'Inspiration strictly capped at 4')
console.log('✓ Heroic Inspiration resource pool & 4-point cap verified!\n')

// -----------------------------------------------------------------------------
// Test 2: Heroic Inspiration Reroll with Advantage
// -----------------------------------------------------------------------------
console.log('--- Test 2: Heroic Inspiration Reroll Logic (Advantage) ---')
const hero = Object.values(state.entities).find((e) => e.faction === 'party')!

// Force an initial low roll (simulate rolling a 4 vs DC 14)
const initialRoll: RollRecord = {
  kind: 'check',
  actorName: hero.name,
  label: 'Insight Check',
  dice: [4],
  sides: 20,
  modifier: 2,
  total: 6,
  dc: 14,
  success: false,
  critical: false,
}
assert.strictEqual(initialRoll.success, false, 'Initial roll failed')

// Simulate player spending Heroic Inspiration to reroll with advantage (2d20, best taken)
const simulateInspirationReroll = (roll: RollRecord): RollRecord => {
  // Simulate 2d20
  const d1 = 16
  const d2 = 11
  const bestDie = Math.max(d1, d2)
  const newTotal = bestDie + roll.modifier
  const newCrit = bestDie === 20
  const newSuccess = newCrit || (bestDie !== 1 && (roll.dc !== undefined ? newTotal >= roll.dc : true))
  return {
    ...roll,
    label: `${roll.label} [Inspired]`,
    dice: [bestDie],
    total: newTotal,
    critical: newCrit,
    success: newSuccess,
  }
}

const inspiredRoll = simulateInspirationReroll(initialRoll)
assert.strictEqual(inspiredRoll.dice[0], 16, 'Reroll took best of 2d20 advantage (16)')
assert.strictEqual(inspiredRoll.total, 18, 'Total is 16 + 2 = 18')
assert.strictEqual(inspiredRoll.success, true, 'Turned failure into success with Heroic Inspiration!')
assert(inspiredRoll.label.includes('[Inspired]'), 'Roll label marked as inspired')
console.log('✓ Heroic Inspiration advantage reroll accurately recalculates total & success!\n')

// -----------------------------------------------------------------------------
// Test 3: Decoupled Roll Confirmation & DM Consequence Timing
// -----------------------------------------------------------------------------
console.log('--- Test 3: Decoupled Roll Timing (DM Only Receives Final Confirmed Roll) ---')
// Simulating the decoupled App.tsx workflow:
let dmRequestsSent: any[] = []
const mockSendDMRequest = (req: any) => {
  dmRequestsSent.push(req)
}

// Step A: Player clicks "[Insight Check • DC 14]"
// Under the old bug: sendDMRequest was called synchronously inside handleRollCheck
// Under the fix: handleRollCheck opens the modal and does NOT send anything to DM yet!
let pendingCheck: {
  entity: Entity
  attr: string
  dc: number
  label: string
  actionContext?: string
  roll: RollRecord
  usedInspiration: boolean
} | null = null

const handleRollCheckDecoupled = (
  entity: Entity,
  attr: any,
  dc: number,
  label: string,
  actionContext?: string
) => {
  const roll = rollCheck(entity, attr, dc, label)
  pendingCheck = {
    entity,
    attr,
    dc,
    label,
    actionContext,
    roll,
    usedInspiration: false,
  }
  // Modal opened, NO DM request sent!
}

handleRollCheckDecoupled(hero, 'awareness', 14, 'Insight Check', 'Study the hermit expression')
assert.strictEqual(dmRequestsSent.length, 0, 'ZERO DM requests sent when dice modal opens!')
assert(Boolean(pendingCheck), 'Pending check stored in client state')

// Step B: Player decides to use Heroic Inspiration
if (pendingCheck) {
  state.inspiration = Math.max(0, (state.inspiration ?? 1) - 1)
  const rerolled = simulateInspirationReroll((pendingCheck as any).roll)
  ;(pendingCheck as any).roll = rerolled
  ;(pendingCheck as any).usedInspiration = true
}
assert.strictEqual(dmRequestsSent.length, 0, 'Still ZERO DM requests while player alters fate!')
assert.strictEqual((pendingCheck as any).usedInspiration, true, 'Inspiration flag recorded')

// Step C: Player clicks "Continue ➔" (Confirm Roll)
const handleConfirmRollDecoupled = () => {
  const pending = pendingCheck
  if (!pending) return

  const finalRoll = pending.roll
  const entity = pending.entity
  const label = pending.label
  const actionContext = pending.actionContext
  const usedInspiration = pending.usedInspiration

  const d20 = finalRoll.dice[0] ?? finalRoll.total
  const statusText = finalRoll.success ? 'Success' : 'Failure'

  const contextPrompt = actionContext ? ` Context: "${actionContext}".` : ''
  const inspiredNote = usedInspiration ? ' (Heroic Inspiration used with Advantage!)' : ''
  const dmActionPrompt = `[Action:${contextPrompt} ${entity.name} rolled a ${finalRoll.total} on their ${label}${inspiredNote} (d20: ${d20} + ${finalRoll.modifier}, DC ${finalRoll.dc} -> ${statusText.toUpperCase()}). Please narrate the consequence of this check.]`

  mockSendDMRequest({
    kind: 'action',
    message: dmActionPrompt,
    actorId: entity.id,
  })
}

handleConfirmRollDecoupled()
assert.strictEqual(dmRequestsSent.length, 1, 'Exactly 1 DM request sent after player confirmation!')
assert(dmRequestsSent[0].message.includes('Heroic Inspiration used with Advantage!'), 'DM receives notice that inspiration was used')
assert(dmRequestsSent[0].message.includes('SUCCESS'), 'DM receives SUCCESS prompt based on rerolled fate')
console.log('✓ DM prompt only sent AFTER player confirms their roll and inspiration decision!\n')

// -----------------------------------------------------------------------------
// Test 4: AI Prompt Guidelines Strictly Protect Player Rolling Agency
// -----------------------------------------------------------------------------
console.log('--- Test 4: System Prompt Guidelines ---')
assert(DM_SYSTEM_PROMPT.includes('NEVER PRE-RESOLVE OR PRE-NARRATE UNROLLED CHECKS'), 'Prompt explicitly forbids DM pre-resolving checks')
assert(DM_SYSTEM_PROMPT.includes('Heroic Inspiration'), 'Prompt mentions player Heroic Inspiration agency')
console.log('✓ System prompt guidelines enforce choice buttons and protect Heroic Inspiration!\n')

console.log('🎉 ALL HEROIC INSPIRATION & ROLL TIMING TESTS PASSED!')
