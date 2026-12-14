import { buildStateContext } from '../shared/aiPrompts'
import {
  GEMINI_TOOLS_CONFIG,
  KNOWN_DM_TOOL_NAMES,
  processGeminiFunctionCalls,
} from '../shared/aiGeminiShared'
import { createPartyMember } from '../shared/rules'
import { defaultSpec, generateScene } from '../shared/sceneBuilder'
import { applyEffect, enterScene } from '../shared/state'
import { askOfflineDM } from '../server/ai/offline'
import type { DMRequest, GameState, SceneBlueprint } from '../shared/types'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`)
  }
}

console.log('=== [Infinity World] Two-Way DM <-> Map Synchronization & Guardrail Test ===\n')

// ───────────────────────────────────────── 1. Gemini Tool Schema Coverage
console.log('1. Verifying DM tool schemas and KNOWN_DM_TOOL_NAMES...')
const decls = GEMINI_TOOLS_CONFIG[0].functionDeclarations
for (const toolName of [
  'modify_terrain_feature',
  'manage_prop',
  'update_puzzle',
  'unlock_exit',
  'change_scene',
  'interactable_state',
  'spawn_interactable',
]) {
  assert(decls.some((d) => d.name === toolName), `Missing Gemini tool declaration: ${toolName}`)
  assert(KNOWN_DM_TOOL_NAMES.has(toolName), `Missing KNOWN_DM_TOOL_NAMES entry: ${toolName}`)
}
const changeSceneDecl = decls.find((d) => d.name === 'change_scene') as any
assert(changeSceneDecl?.parametersJsonSchema?.properties?.puzzle, 'change_scene tool schema must expose puzzle property')
const itStateDecl = decls.find((d) => d.name === 'interactable_state') as any
assert(
  itStateDecl?.parametersJsonSchema?.properties?.rot &&
    itStateDecl?.parametersJsonSchema?.properties?.value &&
    itStateDecl?.parametersJsonSchema?.properties?.x &&
    itStateDecl?.parametersJsonSchema?.properties?.z,
  'interactable_state schema must support rot, value, x, and z updates'
)
console.log('✓ All DM puzzle & terrain tool declarations verified.\n')

// ───────────────────────────────────────── 2. State Context Prompt Synchronization
console.log('2. Verifying buildStateContext injects [CHAMBER PUZZLES & DM GUIDE], coords, lock statuses, & [PENDING WORLD EVENTS]...')
const actor = createPartyMember('arcanist', 'Lyra Ashwind', 'lyra', true)
const spec = defaultSpec('temple', 'Sunstone Prism Hall', 'Light prisms line the altar.', 'medium', 2)
spec.puzzle = { enabled: true, archetype: 'light_beam', difficulty: 'medium', lockPrimaryExit: true }
const scene = generateScene(spec, 'dm_sync_prism_test')

const state: GameState = {
  version: 1,
  campaignTitle: 'Echoes of Sol',
  premise: 'Unseal the sunstone vaults.',
  scene: null,
  entities: { [actor.id]: actor },
  partyIds: [actor.id],
  leaderId: actor.id,
  combat: { active: false, round: 0, order: [], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 30 },
  summary: 'Arrived at Sunstone Prism Hall.',
  inventory: [],
  quests: [],
  log: [],
  visited: [],
  pendingWorldEvents: [
    'Lyra rotated Prism Mirror Alpha to 90 degrees (East).',
    'Lyra stepped onto Trap Grate and dodged cleanly.',
  ],
}
enterScene(state, scene)

const promptContext = buildStateContext(state, actor.id)
assert(promptContext.includes('[CHAMBER PUZZLES & DM GUIDE]'), 'buildStateContext must include [CHAMBER PUZZLES & DM GUIDE]')
assert(promptContext.includes(scene.puzzles![0].title), 'Prompt context must include puzzle title')
assert(promptContext.includes(scene.puzzles![0].solutionForDM), 'Prompt context must give DM solutionForDM')
assert(promptContext.includes('Hint Ladder:'), 'Prompt context must expose 3-tier Hint Ladder to DM')
assert(promptContext.includes('[PENDING WORLD EVENTS'), 'Prompt context must include [PENDING WORLD EVENTS]')
assert(promptContext.includes('Prism Mirror Alpha'), 'Pending world events must appear verbatim in prompt context')
assert(promptContext.includes('[LOCKED:'), 'Locked exit status must appear in Exits section')
console.log('✓ buildStateContext synchronizes live puzzle state, lock states, and pending world events.\n')

// ───────────────────────────────────────── 3. Locked Exit Guardrail & Tool Effects
console.log('3. Testing Gemini processGeminiFunctionCalls handlers & Locked-Exit Guardrail...')
const lockedExit = scene.exits.find((e) => e.locked)!
assert(lockedExit, 'Scene must start with a locked exit for guardrail test')

// 3A. Premature forward travel via change_scene MUST be blocked when forward exit is locked
const blockedReq: DMRequest = {
  kind: 'travel',
  actorId: actor.id,
  message: `Walk through ${lockedExit.label}`,
  state,
}
const blockedTurn = processGeminiFunctionCalls(
  [
    {
      name: 'change_scene',
      args: {
        theme: 'crypt',
        name: 'Inner Sanctum',
        description: 'A forbidden inner vault.',
        reason: `Player travels through ${lockedExit.label}`,
      },
    },
  ],
  blockedReq
)
assert(!blockedTurn.effects.some((e) => e.type === 'new_scene'), 'Locked-exit guardrail must reject premature new_scene travel!')
assert(blockedTurn.extraNarration?.toLowerCase().includes('sealed') || blockedTurn.extraNarration?.toLowerCase().includes('locked'), 'Blocked travel should explain seal/lock')

// 3B. Same-turn unlock_exit + change_scene succeeds
const unsealAndTravel = processGeminiFunctionCalls(
  [
    { name: 'unlock_exit', args: { exitIdOrLabel: lockedExit.id, locked: false, reason: 'Prism aligned' } },
    {
      name: 'change_scene',
      args: {
        theme: 'crypt',
        name: 'Inner Sanctum',
        description: 'The unsealed vault lies open.',
        reason: `Enter ${lockedExit.label}`,
        puzzle: { enabled: true, archetype: 'symbol_sequence', difficulty: 'medium', lockPrimaryExit: true },
      },
    },
  ],
  blockedReq
)
assert(unsealAndTravel.effects.some((e) => e.type === 'unlock_exit'), 'unlock_exit effect should be emitted')
const nextSceneFx = unsealAndTravel.effects.find((e) => e.type === 'new_scene') as { type: 'new_scene'; scene: SceneBlueprint } | undefined
assert(nextSceneFx, 'change_scene should succeed once exit is unlocked in same tool batch')
assert(nextSceneFx.scene.puzzles?.[0]?.archetype === 'symbol_sequence', 'change_scene.puzzle should generate requested archetype')

// 3C. Test modify_terrain_feature, manage_prop, update_puzzle -> applyEffect state integrity
const dmToolReq: DMRequest = { kind: 'action', actorId: actor.id, message: 'Inspect runes and shift terrain', state }
const puzzleId = scene.puzzles![0].id
const richToolsTurn = processGeminiFunctionCalls(
  [
    { name: 'update_puzzle', args: { puzzleId, hintTierUsed: 1, revealClueIndex: 0 } },
    { name: 'spawn_prop', args: { obstacleType: 'explosive_barrel', x: 6, z: 6, count: 1 } },
    { name: 'modify_terrain_feature', args: { action: 'flood_surface', x: 4, z: 4, surface: 'water', radius: 1 } },
  ],
  dmToolReq
)
for (const fx of richToolsTurn.effects) {
  applyEffect(state, fx)
}
assert(state.scene!.puzzles![0].hintTierUsed === 1, 'update_puzzle must update hintTierUsed in GameState')
assert(state.scene!.puzzles![0].clues[0]?.revealed === true, 'update_puzzle must reveal specified clue')
const placedBarrel = state.scene!.obstacles.find((o) => o.type === 'explosive_barrel')
assert(placedBarrel, 'spawn_prop must place explosive_barrel')
assert((state.scene!.surfaces || []).some((s) => s.type === 'water' && s.x === 4 && s.z === 4), 'modify_terrain_feature must paint surface')

// Relocate then remove the spawned barrel cleanly via manage_prop
const destX = Math.max(1, placedBarrel.x + (placedBarrel.x + 1 < state.scene!.width - 1 ? 1 : -1))
const moveTurn = processGeminiFunctionCalls(
  [{ name: 'manage_prop', args: { action: 'move', obstacleType: 'explosive_barrel', x: placedBarrel.x, z: placedBarrel.z, toX: destX, toZ: placedBarrel.z } }],
  dmToolReq
)
for (const fx of moveTurn.effects) applyEffect(state, fx)
assert(
  state.scene!.obstacles.some((o) => o.type === 'explosive_barrel' && o.x === destX && o.z === placedBarrel.z),
  'manage_prop(move) must relocate obstacle'
)

const remTurn = processGeminiFunctionCalls(
  [{ name: 'manage_prop', args: { action: 'remove', obstacleType: 'explosive_barrel', x: destX, z: placedBarrel.z, spawnRubble: true } }],
  dmToolReq
)
for (const fx of remTurn.effects) applyEffect(state, fx)
assert(
  !state.scene!.obstacles.some((o) => o.type === 'explosive_barrel' && o.x === destX && o.z === placedBarrel.z),
  'manage_prop(remove) must remove obstacle'
)
assert(state.scene!.obstacles.some((o) => o.type === 'rubble' && o.x === destX && o.z === placedBarrel.z), 'manage_prop(remove, spawnRubble) must leave rubble')

// Complete puzzle via update_puzzle with status='solved' + awardRewards=true
const preXp = state.entities[actor.id].xp
const solveToolsTurn = processGeminiFunctionCalls(
  [{ name: 'update_puzzle', args: { puzzleId, status: 'solved', awardRewards: true } }],
  dmToolReq
)
for (const fx of solveToolsTurn.effects) {
  applyEffect(state, fx)
}
assert(state.scene!.puzzles![0].status === 'solved', 'update_puzzle(solved) must mark puzzle solved')
assert(!state.scene!.exits.find((e) => e.id === lockedExit.id)?.locked, 'update_puzzle(solved, awardRewards) must unlock linked exit')
assert(state.entities[actor.id].xp >= preXp, 'Solved puzzle reward XP should apply cleanly')
console.log('✓ Locked-exit guardrail & live DM world-mutation effects applied cleanly.\n')

// ───────────────────────────────────────── 4. Offline DM Progressive 3-Tier Hints & Guardrail
console.log('4. Testing Offline DM progressive 3-tier hint escalation, node interaction, & locked-exit guardrail...')
const offSpec = defaultSpec('temple', 'Chime Sanctum', 'Hanging bells ring through stone arches.', 'medium', 1)
offSpec.puzzle = { enabled: true, archetype: 'chime_melody', difficulty: 'medium', lockPrimaryExit: true }
const offScene = generateScene(offSpec, 'offline_puzzle_chime')
const offState: GameState = {
  version: 1,
  campaignTitle: 'Test Offline Sync',
  premise: 'Solve the chamber.',
  scene: null,
  entities: { [actor.id]: { ...actor } },
  partyIds: [actor.id],
  leaderId: actor.id,
  combat: { active: false, round: 0, order: [], turnIndex: 0, actionAvailable: true, bonusAvailable: true, movementLeft: 30 },
  summary: '',
  inventory: [],
  quests: [],
  log: [],
  visited: [],
}
enterScene(offState, offScene)
const offPuzzle = offScene.puzzles![0]
const offLocked = offScene.exits.find((e) => e.locked)!
assert(offLocked, 'Offline test scene must start with locked exit')

// Premature travel blocked offline
const blockedOff = askOfflineDM({
  kind: 'travel',
  actorId: actor.id,
  message: offLocked.label,
  state: offState,
})
assert(!blockedOff.effects.some((e) => e.type === 'new_scene'), 'Offline DM must block travel through locked exit')

// 3 progressive hints: 1 -> 2 -> 3
const seenHints: string[] = []
for (let tier = 1; tier <= 3; tier++) {
  const hintRes = askOfflineDM({
    kind: 'action',
    actorId: actor.id,
    message: `Ask the Dungeon Master for a hint on "${offPuzzle.title}".`,
    state: offState,
  })
  const puzUpd = hintRes.effects.find((e) => e.type === 'puzzle_update') as any
  assert(puzUpd && puzUpd.hintTierUsed === tier, `Hint request #${tier} must advance hintTierUsed to ${tier}`)
  for (const fx of hintRes.effects) applyEffect(offState, fx)
  assert(hintRes.narration.includes(`Tier ${tier}/3`), `Offline hint narration should indicate Tier ${tier}/3`)
  assert(!seenHints.includes(hintRes.narration), 'Each hint tier must reveal progressive new text instead of repeating')
  seenHints.push(hintRes.narration)
}

// Interact with melody chimes in exact expectedOrder via askOfflineDM(kind: 'interact')
for (const bellId of offPuzzle.expectedOrder || []) {
  const actRes = askOfflineDM({
    kind: 'interact',
    actorId: actor.id,
    message: bellId,
    state: offState,
  })
  assert(actRes.effects.length > 0, `Offline interact on ${bellId} must produce effects`)
  for (const fx of actRes.effects) applyEffect(offState, fx)
}
assert(offState.scene!.puzzles![0].status === 'solved', 'Interacting with chime sequence via Offline DM must solve puzzle')
assert(!offState.scene!.exits.find((e) => e.id === offLocked.id)?.locked, 'Offline solve must unlock the locked exit')

// Travel now succeeds!
const openOff = askOfflineDM({
  kind: 'travel',
  actorId: actor.id,
  message: offLocked.label,
  state: offState,
})
assert(openOff.effects.some((e) => e.type === 'new_scene'), 'Once puzzle is solved & exit unlocked, Offline DM allows transition')
console.log('✓ Offline DM 3-tier progressive hints, fixture interaction, and exit lock guardrail verified!\n')

console.log('=== [ALL DM <-> MAP PUZZLE SYNCHRONIZATION TESTS PASSED] ===')
