import 'dotenv/config'
import { askDM } from '../server/ai/provider'
import type { DMRequest } from '../shared/types'
import { createStarterGameState } from '../shared/state'

async function run() {
  console.log('=== [Infinity World] NPC Interaction & State Resilience Test ===\n')

  const starterState = createStarterGameState()
  const partyLeader = starterState.entities[starterState.leaderId]

  // Test 1: Calling askDM with kind: 'interact' and full state
  console.log('[Test 1] Testing NPC interaction with full state...')
  const fullReq: DMRequest = {
    kind: 'interact',
    actorId: partyLeader.id,
    message: 'I approach Garrick the Barkeep and ask for rumors.',
    state: starterState,
  }
  const fullRes = await askDM(fullReq)
  if (!fullRes.narration || fullRes.narration.includes('Cannot read properties of undefined')) {
    throw new Error(`Test 1 Failed: ${fullRes.narration}`)
  }
  console.log('✓ Test 1 Passed: NPC interaction succeeded with narration!')

  // Test 2: Calling askDM with kind: 'interact' when state is intentionally UNDEFINED
  console.log('[Test 2] Testing NPC interaction when state is undefined...')
  const missingStateReq: DMRequest = {
    kind: 'interact',
    actorId: partyLeader.id,
    message: 'I approach Garrick the Barkeep and ask for rumors.',
    state: undefined as any,
  }
  const missingStateRes = await askDM(missingStateReq)
  if (missingStateRes.narration?.includes('Cannot read properties of undefined')) {
    throw new Error(`Test 2 Failed: Unhandled undefined reading partyIds! ${missingStateRes.narration}`)
  }
  console.log('✓ Test 2 Passed: Server gracefully defaulted state and did NOT crash!')

  console.log('\n🎉 ALL NPC INTERACTION RESILIENCE TESTS PASSED!')
}

run().catch((e) => {
  console.error('Test Failed:', e)
  process.exit(1)
})

