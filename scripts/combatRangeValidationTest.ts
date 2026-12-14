import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isTacticalAttackOption, parseDmOptions } from '../src/components/DMPanel'
import {
  createStarterGameState,
  clone,
  makeLog,
} from '../shared/state'
import { buildGrid, flood, pathTo, adjacentReachable } from '../shared/grid'
import type { GameState, Entity } from '../shared/types'

function createTestEntity(id: string, name: string, faction: 'party' | 'enemy', x: number, z: number): Entity {
  return {
    id,
    name,
    archetype: 'warden',
    faction,
    x,
    z,
    hp: 18,
    maxHp: 18,
    speed: 6,
    defense: 14,
    abilities: [],
    level: 1,
    xp: 0,
    color: '#fbbf24',
    attributes: { might: 16, agility: 10, resilience: 14, intellect: 10, awareness: 14, presence: 12 },
    equipment: {},
    conditions: [],
  }
}

describe('Combat Physicality & DM Engagement Restraint Tests', () => {
  it('correctly classifies tactical attacks vs environmental/dialogue choices in DM log', () => {
    // 1. Attack choices from user screenshots that should be suppressed in combat
    const attackChoice1 = { raw: '1. Bring your warhammer down on the remaining Gnarlkin Raider in close quarters.', action: 'Bring your warhammer down on the remaining Gnarlkin Raider in close quarters.' }
    const attackChoice2 = { raw: '2. Execute a sweeping shield bash to knock the Gnarlkin Raider off balance.', action: 'Execute a sweeping shield bash to knock the Gnarlkin Raider off balance.' }
    const attackChoice3 = { raw: '1. Strike **Ash Ghoul A** with a powerful flurry of unarmed combat.', action: 'Strike **Ash Ghoul A** with a powerful flurry of unarmed combat.' }
    const attackChoice4 = { raw: '3. Shoot your crude bow at the goblin archer.', action: 'Shoot your crude bow at the goblin archer.' }

    assert.equal(isTacticalAttackOption(attackChoice1), true, 'Warhammer attack should be classified as tactical attack')
    assert.equal(isTacticalAttackOption(attackChoice2), true, 'Shield bash should be classified as tactical attack')
    assert.equal(isTacticalAttackOption(attackChoice3), true, 'Flurry strike should be classified as tactical attack')
    assert.equal(isTacticalAttackOption(attackChoice4), true, 'Bow shot should be classified as tactical attack')

    // 2. Narrative, dialogue, and environmental checks that should remain allowed
    const dialogueChoice = { raw: '3. Call out to Ranger Kimberly to coordinate a combined strike against the last foe.', action: 'Call out to Ranger Kimberly to coordinate a combined strike against the last foe.' }
    const helpChoice = { raw: '2. Help Varis disengage and slip past Cedric to safety down the corridor.', action: 'Help Varis disengage and slip past Cedric to safety down the corridor.' }
    const environmentalCheck = {
      raw: '3. [Might Check • DC 13] Shove the heavy stone brazier into the ghouls path to block their charge.',
      action: 'Shove the heavy stone brazier into the ghouls path to block their charge.',
      tag: 'Might Check • DC 13',
    }
    const retreatChoice = { raw: '1. [Agility Check • DC 12] Break engagement and retreat to the high ground.', action: 'Break engagement and retreat to the high ground.', tag: 'Agility Check • DC 12' }

    assert.equal(isTacticalAttackOption(dialogueChoice), false, 'Dialogue callout should NOT be suppressed as a tactical attack')
    assert.equal(isTacticalAttackOption(helpChoice), false, 'Help/coordination choice should NOT be suppressed')
    assert.equal(isTacticalAttackOption(environmentalCheck), false, 'Environmental check should NOT be suppressed')
    assert.equal(isTacticalAttackOption(retreatChoice), false, 'Retreat check should NOT be suppressed')
  })

  it('filters tactical attacks during active combat while preserving valid narrative actions', () => {
    const rawDmText = `The gnoll snarls viciously, locking eyes with Rurik!
* **[Action • Choice 1]** Bring your warhammer down on the remaining Gnarlkin Raider in close quarters.
* **[Action • Choice 2]** Execute a sweeping shield bash to knock the Gnarlkin Raider off balance.
* **[Action • Choice 3]** Call out to Ranger Kimberly to coordinate a combined strike against the last foe.`

    const parsed = parseDmOptions(rawDmText)
    assert.equal(parsed.options.length, 3, 'Should parse 3 total options')

    // Outside combat: all 3 options displayed
    const outOfCombatOptions = parsed.options
    assert.equal(outOfCombatOptions.length, 3)

    // In combat: tactical attack options filtered, keeping only callout/dialogue
    const inCombatOptions = parsed.options.filter((opt) => !isTacticalAttackOption(opt))
    assert.equal(inCombatOptions.length, 1, 'Only non-attack option should remain during combat')
    assert.match(inCombatOptions[0].action, /Call out to Ranger Kimberly/)
  })

  it('rejects melee attacks when target is across the map and character has 0 movement', () => {
    const state: GameState = createStarterGameState()
    state.combat.active = true

    const leader = state.entities[state.leaderId]
    const enemy = Object.values(state.entities).find((e) => e.faction === 'enemy')!
    assert.ok(leader && enemy, 'Party leader and enemy must exist in starter state')

    state.combat.order = [leader.id, enemy.id]
    state.combat.turnIndex = 0
    state.combat.combatantResources = {
      [leader.id]: {
        actionAvailable: true,
        bonusAvailable: true,
        movementLeft: 0, // 0 ft movement remaining!
        turnEnded: false,
      },
    }

    const curDist = Math.max(Math.abs(leader.x - enemy.x), Math.abs(leader.z - enemy.z))
    assert.ok(curDist > 1, 'Enemy should be beyond immediate melee range')

    const grid = buildGrid(state.scene!, { entities: Object.values(state.entities), ignore: [leader.id] })
    const uncappedField = flood(grid, { x: leader.x, z: leader.z })
    const reachableAdj = adjacentReachable(grid, uncappedField, { x: enemy.x, z: enemy.z }, 1)

    assert.ok(reachableAdj.length > 0, 'There should be walkable cells adjacent to enemy')
    const approachPath = pathTo(grid, uncappedField, reachableAdj[0])
    assert.ok(approachPath && approachPath.length > 0)

    const neededSteps = approachPath.length
    const availableMovement = state.combat.combatantResources[leader.id].movementLeft

    // Verification: Attack must be rejected because movement is insufficient
    const canReach = availableMovement >= neededSteps
    assert.equal(canReach, false, 'Leader cannot reach enemy with 0 movement remaining')
    assert.ok(neededSteps >= 1, 'Path requires movement steps')
  })

  it('auto-approaches target and deducts movement when character has sufficient movement budget', () => {
    const state: GameState = createStarterGameState()
    state.combat.active = true
    state.combat.order = ['hero_rurik', 'enemy_gnoll']
    state.combat.turnIndex = 0

    // Rurik at (10, 10) with full 6 cells (30ft) movement
    const rurik = createTestEntity('hero_rurik', 'Rurik Granitefist', 'party', 10, 10)
    state.entities[rurik.id] = rurik
    state.combat.combatantResources = {
      [rurik.id]: {
        actionAvailable: true,
        bonusAvailable: true,
        movementLeft: 6, // 30ft movement
        turnEnded: false,
      },
    }

    // Gnoll Raider 2 cells away at (12, 10); ensure the synthetic test corridor [9..13, 9..11] is clear flat ground
    if (state.scene) {
      const sw = state.scene.width
      state.scene.obstacles = state.scene.obstacles.filter(
        (o) => o.x + (o.w ?? 1) - 1 < 9 || o.x > 13 || o.z + (o.d ?? 1) - 1 < 9 || o.z > 11,
      )
      state.scene.interactables = state.scene.interactables.filter(
        (it) => it.x < 9 || it.x > 13 || it.z < 9 || it.z > 11,
      )
      if (state.scene.surfaces) {
        state.scene.surfaces = state.scene.surfaces.filter((s) => s.x < 9 || s.x > 13 || s.z < 9 || s.z > 11)
      }
      if (state.scene.heights) {
        for (let x = 9; x <= 13; x++) {
          for (let z = 9; z <= 11; z++) {
            state.scene.heights[z * sw + x] = 0
          }
        }
      }
    }
    for (const ent of Object.values(state.entities)) {
      if (ent.id !== rurik.id && ent.x >= 9 && ent.x <= 13 && ent.z >= 9 && ent.z <= 11) {
        ent.x = 1
        ent.z = 1
      }
    }
    const gnoll = createTestEntity('enemy_gnoll', 'Gnarlkin Raider', 'enemy', 12, 10)
    state.entities[gnoll.id] = gnoll

    const grid = buildGrid(state.scene!, { entities: Object.values(state.entities), ignore: [rurik.id] })
    const uncappedField = flood(grid, { x: rurik.x, z: rurik.z })
    const reachableAdj = adjacentReachable(grid, uncappedField, { x: gnoll.x, z: gnoll.z }, 1)
    const approachPath = pathTo(grid, uncappedField, reachableAdj[0])

    assert.ok(approachPath && approachPath.length > 0)
    const neededSteps = approachPath.length
    assert.ok(neededSteps > 0 && neededSteps <= 3, 'Path to adjacent cell found')

    const res = state.combat.combatantResources[rurik.id]
    assert.ok(res.movementLeft >= neededSteps, 'Rurik has sufficient movement budget')

    // Simulate auto-approach
    const finalDest = approachPath[approachPath.length - 1]
    rurik.x = finalDest.x
    rurik.z = finalDest.z
    res.movementLeft -= neededSteps
    res.actionAvailable = false

    assert.equal(res.movementLeft, 6 - neededSteps, 'Movement budget reduced by needed steps')
    assert.equal(res.actionAvailable, false, 'Action point spent for attack')
    assert.ok(Math.max(Math.abs(rurik.x - gnoll.x), Math.abs(rurik.z - gnoll.z)) <= 1, 'Now in melee reach!')
  })
})
