import assert from 'node:assert/strict'
import { createStarterGameState, enterScene, applyEffect, isPlaceholderSceneName } from '../shared/state.js'
import {
  processGeminiFunctionCalls,
  extractJsonAndSanitizeNarration,
  extractTravelDestinationName,
  buildNarrativeFallback,
  buildDMUserPrompt,
} from '../shared/aiGeminiShared.js'
import { sanitizeGameStateLogs } from '../src/utils/saveManager.js'
import type { DMRequest } from '../shared/types.js'

function setupBridgeState() {
  const state = createStarterGameState()
  assert.ok(state.scene, 'Starter state must have an initial scene')
  const actorId = state.leaderId
  const actor = state.entities[actorId]
  assert.ok(actor, 'Starter state must have a leader entity')
  return { state, actorId, actor }
}

// 1. Clicking/sending "Cross the stone bridge directly toward the **Forgotten Shrine**." with empty AI output
{
  for (const kind of ['travel', 'action'] as const) {
    const { state, actorId } = setupBridgeState()
    const startSceneName = state.scene!.name

    const req: DMRequest = {
      kind,
      message: 'Cross the stone bridge directly toward the **Forgotten Shrine**.',
      actorId,
      state,
    }

    const { effects, rolls } = processGeminiFunctionCalls([], req, '')
    const sceneFx = effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any } | undefined

    assert.ok(sceneFx, `Expected new_scene effect to be synthesized for kind="${kind}"`)
    assert.equal(sceneFx!.scene.name, 'Forgotten Shrine')
    assert.equal(sceneFx!.scene.theme, 'temple')
    assert.notEqual(sceneFx!.scene.name, startSceneName)

    const fallbackText = buildNarrativeFallback(req, effects, rolls)
    assert.ok(!fallbackText.includes('acts with decisive intent'), 'Must not fall back to generic decisive intent text')
    assert.ok(fallbackText.includes('Forgotten Shrine'), 'Fallback arrival narration must name Forgotten Shrine')
    assert.ok(fallbackText.includes('### What do you do?'), 'Fallback arrival narration must provide clickable choices')

    applyEffect(state, sceneFx!)
    assert.equal(state.scene?.name, 'Forgotten Shrine', 'applyEffect must transition active scene to Forgotten Shrine')
  }
}

// 2. Truncated change_scene JSON output is salvaged into a valid new_scene transition without leaking JSON
{
  const { state, actorId } = setupBridgeState()
  const truncatedOutput =
    'You step boldly across the moss-slick cobblestones.\n\n{"name":"change_scene","args":{"name":"Sunken Obsidian Crypt","theme":"crypt","layout":"chamber_complex","description":"Damp obsidian flagstones descend into an echoing vaulted burial chamber'

  const sanitized = extractJsonAndSanitizeNarration(truncatedOutput)
  assert.ok(!sanitized.cleanText.includes('{'), 'Truncated raw JSON must be stripped from narration')
  assert.equal(sanitized.extractedCalls.length, 1, 'Truncated change_scene call should be salvaged')
  assert.equal(sanitized.extractedCalls[0].name, 'change_scene')
  assert.equal(sanitized.extractedCalls[0].args.name, 'Sunken Obsidian Crypt')
  assert.equal(sanitized.extractedCalls[0].args.theme, 'crypt')

  const req: DMRequest = {
    kind: 'travel',
    message: 'Descend into the **Sunken Obsidian Crypt**.',
    actorId,
    state,
  }
  const { effects } = processGeminiFunctionCalls(sanitized.extractedCalls, req, sanitized.cleanText)
  const sceneFx = effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any } | undefined
  assert.ok(sceneFx, 'Salvaged change_scene must produce a new_scene effect')
  assert.equal(sceneFx!.scene.name, 'Sunken Obsidian Crypt')
  assert.equal(sceneFx!.scene.theme, 'crypt')
}

// 3. Returning to a previously visited scene restores the exact retained SceneBlueprint from state.scenes
{
  const { state, actorId } = setupBridgeState()
  const originalScene = state.scene!
  const originalId = originalScene.id
  const originalName = originalScene.name

  const travelAwayReq: DMRequest = {
    kind: 'travel',
    message: 'Cross the stone bridge directly toward the **Forgotten Shrine**.',
    actorId,
    state,
  }
  const awayRes = processGeminiFunctionCalls([], travelAwayReq, '')
  const shrineFx = awayRes.effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any }
  assert.ok(shrineFx)
  enterScene(state, shrineFx.scene)
  assert.equal(state.scene?.name, 'Forgotten Shrine')
  assert.ok(state.scenes?.[originalId], 'Previous scene must be retained in state.scenes')

  const returnReq: DMRequest = {
    kind: 'travel',
    message: `Return to **${originalName}**.`,
    actorId,
    state,
  }
  const returnRes = processGeminiFunctionCalls([], returnReq, '')
  const returnFx = returnRes.effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any } | undefined
  assert.ok(returnFx, 'Return travel must produce new_scene effect')
  assert.equal(returnFx!.scene.id, originalId, 'Return travel must restore the retained SceneBlueprint by ID')
  assert.equal(returnFx!.scene.name, originalName)
}

// 4. LLM repeating current scene name inside change_scene gets corrected to the requested destination
{
  const { state, actorId } = setupBridgeState()
  const currentName = state.scene!.name
  const req: DMRequest = {
    kind: 'travel',
    message: 'Travel toward the **Forgotten Shrine**.',
    actorId,
    state,
  }
  const { effects } = processGeminiFunctionCalls(
    [{ name: 'change_scene', args: { name: currentName, theme: 'temple', description: 'Ancient shrine beyond the river.' } }],
    req,
    ''
  )
  const sceneFx = effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any } | undefined
  assert.ok(sceneFx)
  assert.equal(sceneFx!.scene.name, 'Forgotten Shrine', 'Duplicate current scene name should be replaced by extracted destination')
}

// 5. Non-travel actions must NOT trigger unintended scene transitions
{
  const { state, actorId } = setupBridgeState()
  const nonTravelInteractable = state.scene!.interactables.find((i) => i.type !== 'door' && i.type !== 'portal')
  const nonTravelPrompts = [
    'Speak with nearby travelers about rumors.',
    'I attempt a Stealth Check (DC 13).',
    'What happens next? Describe what I see.',
    ...(nonTravelInteractable ? [`Walk toward ${nonTravelInteractable.name}`] : []),
  ]

  for (const msg of nonTravelPrompts) {
    const req: DMRequest = {
      kind: 'action',
      message: msg,
      actorId,
      state,
    }
    const { effects } = processGeminiFunctionCalls([], req, '')
    assert.equal(
      effects.some((e) => e.type === 'new_scene'),
      false,
      `Non-travel prompt "${msg}" must NOT trigger new_scene`
    )
  }
}

// 6. Travel user prompt helper appends explicit change_scene instruction for travel requests
{
  const { state, actorId } = setupBridgeState()
  const travelPrompt = buildDMUserPrompt({
    kind: 'travel',
    message: 'Cross the stone bridge directly toward the **Forgotten Shrine**.',
    actorId,
    state,
  })
  assert.ok(travelPrompt.includes('[TRAVEL DIRECTIVE]'), 'Travel requests must include explicit change_scene directive')
}

// 7. Follow-up narration pass with disableTravelFallback must NOT create a second new_scene or use placeholder leadsTo
{
  const { state, actorId } = setupBridgeState()
  state.scene!.exits = [
    { id: 'ex1', x: 1, z: 1, label: 'The way you came', leadsTo: 'back the way the party came' },
    { id: 'ex2', x: 8, z: 1, label: 'Onward', leadsTo: 'deeper into the unknown' },
    { id: 'ex3', x: 8, z: 8, label: 'Path', leadsTo: 'somewhere unknown' },
  ]

  const req: DMRequest = {
    kind: 'travel',
    message: 'Descend through the southern archway into the shadowy crypts below.',
    actorId,
    state,
  }

  // Pass 1: AI calls change_scene({ name: 'Sanguine Velvet Crypts', ... }) without narration text
  const pass1 = processGeminiFunctionCalls(
    [{ name: 'change_scene', args: { name: 'Sanguine Velvet Crypts', theme: 'crypt', description: 'Shadowy crypts beneath the rotunda.' } }],
    req,
    ''
  )
  assert.equal(pass1.effects.filter((e) => e.type === 'new_scene').length, 1, 'Pass 1 must emit exactly 1 new_scene')

  // Pass 2: Follow-up narration arrives with no tool calls and disableTravelFallback: true
  const pass2Narration =
    'You step past the threshold of the southern archway, leaving the courtyard behind as you descend into the damp crypts.'
  const pass2 = processGeminiFunctionCalls([], req, pass2Narration, { disableTravelFallback: true })
  assert.equal(pass2.effects.filter((e) => e.type === 'new_scene').length, 0, 'Pass 2 must NOT synthesize a second new_scene')

  const combinedEffects = [...pass1.effects, ...pass2.effects]
  const newScenes = combinedEffects.filter((e) => e.type === 'new_scene') as Array<{ type: 'new_scene'; scene: any }>
  assert.equal(newScenes.length, 1, 'Multi-pass response must contain only 1 new_scene total')
  assert.equal(newScenes[0].scene.name, 'Sanguine Velvet Crypts')
  assert.ok(
    !newScenes.some((e) => e.scene.name.toLowerCase().includes('back the way the party came')),
    'Must never create a placeholder exit scene'
  )
}

// 8. "Descend through the southern archway into the shadowy crypts below." extracts "Shadowy Crypts" & rejects placeholder exits
{
  const { state, actorId } = setupBridgeState()
  state.scene!.exits = [
    { id: 'ex1', x: 1, z: 1, label: 'The way you came', leadsTo: 'back the way the party came' },
    { id: 'ex2', x: 8, z: 1, label: 'Onward', leadsTo: 'deeper into the unknown' },
  ]
  const req: DMRequest = {
    kind: 'travel',
    message: 'Descend through the southern archway into the shadowy crypts below.',
    actorId,
    state,
  }
  assert.equal(extractTravelDestinationName(req), 'Shadowy Crypts')
  const { effects } = processGeminiFunctionCalls([], req, '')
  const sceneFx = effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any } | undefined
  assert.ok(sceneFx)
  assert.equal(sceneFx!.scene.name, 'Shadowy Crypts')

  // Generic backtrack with only placeholder exits must NOT adopt placeholder leadsTo names
  const genericReq: DMRequest = {
    kind: 'travel',
    message: 'Take the way you came onward into somewhere unknown',
    actorId,
    state,
  }
  const genericRes = processGeminiFunctionCalls([], genericReq, '')
  const genericFx = genericRes.effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: any } | undefined
  assert.ok(genericFx)
  assert.equal(isPlaceholderSceneName(genericFx!.scene.name), false, 'Fallback must never produce a placeholder scene name')
}

// 9. sanitizeGameStateLogs prunes previously saved placeholder scenes from scenes, visited, and zoneSummaries
{
  const { state } = setupBridgeState()
  const badScene = { ...state.scene!, id: 'bad_exit_1', name: 'back the way the party came' }
  enterScene(state, badScene)
  const realScene = { ...state.scene!, id: 'real_crypt_1', name: 'Sanguine Velvet Crypts', theme: 'crypt' as const }
  enterScene(state, realScene)

  const sanitized = sanitizeGameStateLogs(state)
  assert.ok(!sanitized.visited?.some((v) => v.toLowerCase() === 'back the way the party came'), 'Placeholder visited entry must be pruned')
  assert.ok(
    !Object.values(sanitized.scenes || {}).some((s) => s.name.toLowerCase() === 'back the way the party came'),
    'Placeholder scene blueprint must be pruned'
  )
  assert.ok(
    !Object.values(sanitized.zoneSummaries || {}).some((z) => z.sceneName.toLowerCase() === 'back the way the party came'),
    'Placeholder zone summary must be pruned'
  )
}

console.log('travelOptionTransitionTest PASSED')
