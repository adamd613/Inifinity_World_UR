import 'dotenv/config'
import { askDM } from '../server/ai/provider'
import type { DMRequest } from '../shared/types'
import { createStarterGameState } from '../shared/state'

async function run() {
  console.log('=== [Infinity World] AI DM Mandate & Narrative Test ===')

  const starterState = createStarterGameState()
  const sampleReq: DMRequest = {
    kind: 'action',
    message: 'yhes',
    actorId: starterState.leaderId,
    state: starterState,
  }

  // 1. Without keys -> MUST return AI_KEY_REQUIRED
  console.log('[Test 1] Testing askDM with no API keys provided...')
  const savedEnvGemini = process.env.GEMINI_API_KEY
  const savedEnvOpenAI = process.env.OPENAI_API_KEY
  delete process.env.GEMINI_API_KEY
  delete process.env.OPENAI_API_KEY

  const noKeyRes = await askDM(sampleReq, { geminiKey: '', openaiKey: '' })
  if (noKeyRes.error !== 'AI_KEY_REQUIRED') {
    throw new Error(`Expected error AI_KEY_REQUIRED, got: ${noKeyRes.error}`)
  }
  if (!noKeyRes.narration.includes('AI Dungeon Master Key Required')) {
    throw new Error(`Expected clear narrative prompt, got: ${noKeyRes.narration}`)
  }
  console.log('✓ Test 1 Passed: AI DM is strictly required; offline fallback stubs blocked!')

  // Restore env
  process.env.GEMINI_API_KEY = savedEnvGemini
  process.env.OPENAI_API_KEY = savedEnvOpenAI

  // 2. With Gemini Key -> MUST return rich narrative dialogue
  if (process.env.GEMINI_API_KEY) {
    console.log('[Test 2] Testing askDM with valid Gemini API Key...')
    const geminiRes = await askDM(sampleReq)
    if (!geminiRes.narration || geminiRes.narration.length < 50) {
      throw new Error(`Gemini response too short or empty: ${geminiRes.narration}`)
    }
    console.log('Gemini Narration Preview:\n', geminiRes.narration.slice(0, 240) + '...\n')
    if (geminiRes.narration.toLowerCase().includes('the environment shifts subtly')) {
      throw new Error('Weak placeholder detected in Gemini response!')
    }
    console.log('✓ Test 2 Passed: Gemini generated rich in-character narration!')
  }

  console.log('🎉 ALL AI DM MANDATE TESTS PASSED!')
}

run().catch((e) => {
  console.error('Test Failed:', e)
  process.exit(1)
})
