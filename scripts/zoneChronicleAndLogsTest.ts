import assert from 'node:assert/strict'
import {
  createStarterGameState,
  enterScene,
  applyEffect,
  makeLog,
  sceneLogMeta,
  isLogForScene,
  lockSceneLogChoices,
  updateZoneSummary,
  buildZoneArrivalMessage,
} from '../shared/state.js'
import { buildStateContext } from '../shared/aiPrompts.js'
import { sanitizeGameStateLogs } from '../src/utils/saveManager.js'
import type { SceneBlueprint } from '../shared/types.js'

function makeTestScene(id: string, name: string, theme: SceneBlueprint['theme'], isCamp = false): SceneBlueprint {
  return {
    id,
    name,
    theme,
    width: 16,
    depth: 16,
    description: `Description for ${name}.`,
    floorColor: isCamp ? '#2f4f2f' : '#3b4252',
    ambient: {
      skyColor: '#0f172a',
      groundColor: '#1e293b',
      fogColor: '#0f172a',
      fogDensity: 0.02,
      sunColor: '#fbbf24',
      sunIntensity: 1.0,
      timeOfDay: isCamp ? 'dusk' : 'underground',
    },
    obstacles: [],
    interactables: [
      {
        id: `obj_${id}`,
        name: isCamp ? 'Campfire' : 'Runic Altar',
        description: isCamp ? 'A warm crackling hearth.' : 'An ancient stone altar.',
        type: isCamp ? 'campfire' : 'bookstand',
        x: 7,
        z: 7,
        state: 'active',
      },
    ],
    lights: [],
    partySpawns: [{ x: 4, z: 4 }],
    enemies: [],
    npcs: [],
    exits: [],
    isCamp,
  }
}

// 1. Starter state initializes zone tags & zone summary
const state = createStarterGameState()
const startScene = state.scene
assert.ok(startScene, 'Starter state should have an active scene')
assert.equal(startScene.visitCount, 1, 'Starting zone visitCount should initialize to 1')
assert.ok(
  state.log.every((l) => l.sceneId === startScene.id),
  'All initial logs should be tagged with starting sceneId'
)
assert.ok(state.zoneSummaries?.[startScene.id], 'Starter zone summary should be populated')

// 2. Push DM log with choices, then lock on player action
const firstDmLog = makeLog(
  'dm',
  `You examine ${startScene.name}.\n\n### What do you do?\n* **[Investigate]** *Inspect the northern archway.*\n* **[Stealth]** *Slip along the shadows.*`,
  { speaker: 'Dungeon Master', ...sceneLogMeta(state) }
)
state.log.push(firstDmLog)
assert.equal(firstDmLog.choicesLocked, undefined, 'Fresh DM log should not start locked')

lockSceneLogChoices(state, startScene.id)
assert.equal(firstDmLog.choicesLocked, true, 'DM choices in current zone must lock after player acts')

state.log.push(makeLog('player', 'Inspect the northern archway.', { speaker: state.entities[state.leaderId].name, ...sceneLogMeta(state) }))
state.log.push(
  makeLog('roll', '🎲 Perception Check: 14 + 2 = **16** vs DC 12 (✅ Success)', {
    speaker: state.entities[state.leaderId].name,
    roll: {
      kind: 'check',
      label: 'Perception Check',
      actorName: state.entities[state.leaderId].name,
      dice: [14],
      sides: 20,
      modifier: 2,
      total: 16,
      dc: 12,
      success: true,
    },
    ...sceneLogMeta(state),
  })
)
const goldLines = applyEffect(state, { type: 'give_gold', amount: 45, reason: 'Found coin purse in archway' })
for (const line of goldLines) {
  state.log.push(makeLog('system', line, sceneLogMeta(state)))
}
updateZoneSummary(state)

// 3. Enter Camp: outgoing scene archives & locks, Camp starts at visitCount=1 with isolated log
const campScene = makeTestScene('camp_sanctuary', 'Wayside Camp', 'forest', true)
enterScene(state, campScene)
assert.equal(state.scene?.id, campScene.id)
assert.equal(state.scene?.visitCount, 1)
assert.ok(state.scenes?.[startScene.id], 'Starting zone should be archived in state.scenes')
assert.ok(!state.scenes?.['camp_sanctuary'], 'Camp should not be archived in state.scenes')
assert.ok(!state.visited.includes('Wayside Camp'), 'Camp should not be added to state.visited')
assert.ok(state.zoneSummaries?.[startScene.id], 'Outgoing zone should retain updated ZoneSummary')
assert.ok(
  state.zoneSummaries![startScene.id].keyEvents.some((e) => e.includes('45') || e.includes('Gold') || e.includes('Perception')),
  'Outgoing zone summary should capture roll/gold milestones'
)

const campMsg = buildZoneArrivalMessage(state, campScene, {
  mode: 'camp',
  fromSceneName: startScene.name,
  hearthLabel: 'Campfire',
})
const campDmLog = makeLog('dm', campMsg, { speaker: 'Dungeon Master', ...sceneLogMeta(state) })
state.log.push(campDmLog)
updateZoneSummary(state, campScene)

const campScopedLogs = state.log.filter((l) => isLogForScene(l, state.scene))
assert.equal(campScopedLogs.length, 1, 'Zone-scoped filter in Camp should only show Camp logs')
assert.equal(campScopedLogs[0].id, campDmLog.id)

// 4. Return from Camp to startScene: visitCount increments, old choices stay visible & locked, new arrival DM log added
const retainedStart = state.scenes![startScene.id]
enterScene(state, retainedStart)
assert.equal(state.scene?.id, startScene.id)
assert.equal(state.scene?.visitCount, 2, 'Returning to previous zone should increment visitCount to 2')
assert.equal(campDmLog.choicesLocked, true, 'Leaving Camp should lock previous Camp DM options')

const returnMsg = buildZoneArrivalMessage(state, state.scene!, { mode: 'leave_camp' })
assert.ok(returnMsg.includes('Visit #2'), 'Return arrival narration should note repeat visit')
assert.ok(returnMsg.includes('### What do you do?'), 'Return arrival narration should offer fresh options')
const returnDmLog = makeLog('dm', returnMsg, { speaker: 'Dungeon Master', ...sceneLogMeta(state) })
state.log.push(returnDmLog)
updateZoneSummary(state, state.scene)

const zone1Logs = state.log.filter((l) => isLogForScene(l, state.scene))
assert.ok(zone1Logs.some((l) => l.id === firstDmLog.id), 'Visit #1 DM log must remain visible upon return')
assert.ok(zone1Logs.some((l) => l.id === returnDmLog.id), 'Visit #2 DM return log must appear in zone feed')
assert.equal(firstDmLog.choicesLocked, true, 'Visit #1 DM choices must stay locked')
assert.notEqual(returnDmLog.choicesLocked, true, 'Latest Visit #2 arrival DM choices should be active')
assert.equal(returnDmLog.visitNumber, 2, 'Return DM log should record visitNumber 2')

// 5. Cross-zone travel via applyEffect({ type: 'new_scene' }) + buildStateContext cross-zone chronicle
const cryptScene = makeTestScene('sunken_crypt', 'Sunken Catacombs', 'crypt', false)
applyEffect(state, { type: 'new_scene', scene: cryptScene })
assert.equal(state.scene?.id, cryptScene.id)
assert.equal(returnDmLog.choicesLocked, true, 'Transitioning via new_scene must lock prior zone choices')

state.log.push(
  makeLog(
    'dm',
    buildZoneArrivalMessage(state, cryptScene, { mode: 'travel' }),
    { speaker: 'Dungeon Master', ...sceneLogMeta(state) }
  )
)
updateZoneSummary(state, cryptScene)

assert.deepEqual(
  state.visited,
  [startScene.name, 'Sunken Catacombs'],
  'state.visited should keep first-visited chronological order without Camp'
)

const aiContext = buildStateContext(state)
assert.ok(
  aiContext.includes('Chronicle of Explored Zones & Cross-Zone Memory'),
  'AI DM context should include Cross-Zone Chronicle section'
)
assert.ok(
  aiContext.includes(startScene.name) && aiContext.includes('Wayside Camp'),
  'AI DM cross-zone chronicle should reference explored zones and Camp'
)
assert.ok(
  aiContext.includes('Current Zone Conversation & Recent Context'),
  'AI DM context should scope conversation history to current zone'
)

// 6. Legacy save backward compatibility + pruning old Camp entries from World Atlas
const legacyState = createStarterGameState()
legacyState.zoneSummaries = undefined
const legacyCamp = makeTestScene('camp_sanctuary', 'Wayside Camp', 'forest', true)
legacyState.visited.push('Wayside Camp')
if (!legacyState.scenes) legacyState.scenes = {}
legacyState.scenes['camp_sanctuary'] = legacyCamp
legacyState.scenes['wayside camp'] = legacyCamp
legacyState.log = [
  makeLog('dm', 'Ancient legacy log entry before zone tagging existed.', { speaker: 'Dungeon Master' }),
]
const sanitized = sanitizeGameStateLogs(legacyState)
assert.ok(sanitized.log[0].sceneId, 'sanitizeGameStateLogs should backfill missing sceneId on legacy logs')
assert.ok(!sanitized.visited.includes('Wayside Camp'), 'sanitizeGameStateLogs should prune Camp from visited list')
assert.ok(!sanitized.scenes?.['camp_sanctuary'], 'sanitizeGameStateLogs should prune Camp from retained scenes')
assert.ok(
  sanitized.zoneSummaries && Object.keys(sanitized.zoneSummaries).length > 0,
  'sanitizeGameStateLogs should rebuild missing zoneSummaries'
)

console.log('✅ zoneChronicleAndLogsTest passed all assertions!')
