import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  createStarterGameState,
  clone,
  enterScene,
} from '../shared/state'
import {
  assessCombatEscape,
  attemptCombatEscape,
  resolveCombatEscapeOpportunity,
  makeCondition,
} from '../shared/rules'
import { defaultSpec, generateScene, buildCampBlueprint } from '../shared/sceneBuilder'
import type { Entity } from '../shared/types'

describe('Tactical Combat Escape & Retreat Mechanics', () => {
  it('correctly assesses escape state when adjacent to threats vs disengaged', () => {
    const state = createStarterGameState()
    state.combat.active = true
    const heroId = state.partyIds[0]
    const hero = state.entities[heroId]
    hero.x = 5
    hero.z = 5

    // Spawn hostile adjacent enemy
    state.entities['enemy_1'] = {
      id: 'enemy_1',
      name: 'Crypt Ghoul',
      faction: 'enemy',
      x: 5,
      z: 6, // Distance 1: adjacent!
      hp: 12,
      maxHp: 12,
      defense: 12,
      speed: 6,
      role: 'Ghoul',
      attributes: { might: 12, agility: 12, resilience: 12, intellect: 6, awareness: 10, presence: 6 },
      conditions: [],
      abilities: ['cleaving_strike'],
      level: 1,
      xp: 0,
      color: '#ef4444',
    }

    // Un-disengaged hero locked in melee
    const assessment1 = assessCombatEscape(state, hero.id)
    assert.strictEqual(assessment1.canFlee, true)
    assert.strictEqual(assessment1.isDisengaged, false)
    assert.strictEqual(assessment1.adjacentFoes.length, 1)
    assert.strictEqual(assessment1.adjacentFoes[0].id, 'enemy_1')

    // Disengaged hero (e.g. used Disengage action)
    hero.conditions.push(makeCondition('disengaged', 1))
    const assessment2 = assessCombatEscape(state, hero.id)
    assert.strictEqual(assessment2.isDisengaged, true)
  })

  it('safely breaks away without opportunity attack when disengaged', () => {
    const state = createStarterGameState()
    state.combat.active = true
    const hero = state.entities[state.partyIds[0]]
    hero.conditions.push(makeCondition('disengaged', 1))

    const enemy: Entity = {
      id: 'enemy_1',
      name: 'Crypt Ghoul',
      faction: 'enemy',
      x: hero.x + 1,
      z: hero.z,
      hp: 12,
      maxHp: 12,
      defense: 12,
      speed: 6,
      role: 'Ghoul',
      attributes: { might: 12, agility: 12, resilience: 12, intellect: 6, awareness: 10, presence: 6 },
      conditions: [],
      abilities: ['cleaving_strike'],
      level: 1,
      xp: 0,
      color: '#ef4444',
    }

    const opp = resolveCombatEscapeOpportunity(state, hero, [enemy])
    assert.strictEqual(opp.provoked, false)
    assert.strictEqual(opp.damageDealt, 0)
    assert.strictEqual(opp.moverFell, false)
    assert.ok(opp.lines[0].includes('Disengaged'))
  })

  it('provokes opportunity attack when fleeing adjacent foes without disengage', () => {
    const state = createStarterGameState()
    state.combat.active = true
    state.combat.combatantResources = {
      enemy_1: {
        actionAvailable: true,
        bonusAvailable: true,
        reactionAvailable: true,
        movementLeft: 6,
        turnEnded: false,
      },
    }
    const hero = state.entities[state.partyIds[0]]
    hero.hp = 25
    hero.maxHp = 25

    const enemy: Entity = {
      id: 'enemy_1',
      name: 'Dungeon Berserker',
      faction: 'enemy',
      x: hero.x + 1,
      z: hero.z,
      hp: 18,
      maxHp: 18,
      defense: 12,
      speed: 6,
      role: 'Berserker',
      attributes: { might: 16, agility: 12, resilience: 14, intellect: 8, awareness: 10, presence: 8 },
      conditions: [],
      abilities: ['cleaving_strike'],
      level: 2,
      xp: 0,
      color: '#ef4444',
    }

    const opp = resolveCombatEscapeOpportunity(state, hero, [enemy])
    assert.strictEqual(opp.provoked, true)
    // Foe spent reaction
    assert.strictEqual(state.combat.combatantResources['enemy_1'].reactionAvailable, false)
    assert.ok(opp.lines.some((l) => l.includes('OPPORTUNITY ATTACK')))
  })

  it('detects map exits and identifies previous visited scene', () => {
    const state = createStarterGameState()
    state.visited = ['Dungeon Entrance', 'Ancient Crypt']
    const entranceScene = generateScene(defaultSpec('crypt', 'Dungeon Entrance', 'Safe entry corridor', 'light', 1))
    const cryptScene = generateScene(defaultSpec('crypt', 'Ancient Crypt', 'Hostile tomb', 'medium', 1))
    if (!state.scenes) state.scenes = {}
    state.scenes[entranceScene.id] = entranceScene
    state.scenes[cryptScene.id] = cryptScene
    state.scene = cryptScene

    const hero = state.entities[state.partyIds[0]]
    hero.x = cryptScene.exits[0]?.x ?? 1
    hero.z = cryptScene.exits[0]?.z ?? 1

    const assessment = assessCombatEscape(state, hero.id)
    assert.strictEqual(assessment.standingOnExit, true)
    assert.strictEqual(assessment.previousSceneName, 'Dungeon Entrance')
  })

  it('preserves surviving and dead enemy states upon retreat', () => {
    const state = createStarterGameState()
    const sceneSpec = defaultSpec('crypt', 'Crypt Chamber', 'Tomb', 'medium', 1)
    const activeScene = generateScene(sceneSpec)
    enterScene(state, activeScene)

    // Simulate combat: 1 enemy dead, 1 enemy damaged
    state.combat.active = true
    const enemyList = Object.values(state.entities).filter((e) => e.faction === 'enemy')
    assert.ok(enemyList.length >= 2, 'Need at least 2 enemies in generated scene')

    const foe1 = enemyList[0]
    const foe2 = enemyList[1]
    foe1.hp = 0 // Slain
    foe2.hp = 5 // Wounded

    // Down 1 party member
    const downedHero = state.entities[state.partyIds[1]]
    downedHero.hp = 0

    // Execute retreat: Stabilize downed companion
    for (const pid of state.partyIds) {
      const h = state.entities[pid]
      if (h && h.hp <= 0) {
        h.hp = 1
        h.deathSaves = { successes: 0, failures: 0, stabilized: true, dead: false }
      }
    }
    assert.strictEqual(downedHero.hp, 1)
    assert.strictEqual(downedHero.deathSaves?.stabilized, true)

    // Retreat to Camp
    const campScene = buildCampBlueprint('crypt')
    state.preCampSceneId = state.scene?.id
    enterScene(state, campScene)

    // Combat cleared at camp
    assert.strictEqual(state.combat.active, false)
    assert.strictEqual(state.scene?.isCamp, true)

    // Verify original scene state in state.scenes: slain foe is gone, surviving foe remains at 5 HP
    const savedDungeon = state.scenes ? state.scenes[activeScene.id] : undefined
    assert.ok(savedDungeon, 'Dungeon scene must be archived in state.scenes')
    assert.ok(!savedDungeon.enemies.some((e) => e.id === foe1.id), 'Slain enemy must remain removed')
    assert.ok(savedDungeon.enemies.some((e) => e.id === foe2.id), 'Surviving wounded enemy must remain archived')
  })

  it('tracks non-adjacent active foes, requires an available Action + turn, and enforces Agility Escape DC', () => {
    const state = createStarterGameState()
    for (const [id, ent] of Object.entries(state.entities)) {
      if (ent.faction === 'enemy') delete state.entities[id]
    }
    const heroId = state.partyIds[0]
    const hero = state.entities[heroId]
    hero.x = 5
    hero.z = 5

    state.entities['enemy_ranged'] = {
      id: 'enemy_ranged',
      name: 'Crypt Crossbowman',
      faction: 'enemy',
      x: 10,
      z: 5, // 5 tiles away: not in melee reach, but actively fighting
      hp: 18,
      maxHp: 18,
      defense: 13,
      speed: 6,
      role: 'Crossbowman',
      attributes: { might: 10, agility: 14, resilience: 12, intellect: 8, awareness: 12, presence: 8 },
      conditions: [],
      abilities: ['shortbow'],
      level: 5,
      xp: 0,
      color: '#ef4444',
    }

    state.combat.active = true
    state.combat.order = [heroId, 'enemy_ranged']
    state.combat.turnIndex = 0
    state.combat.actionAvailable = true
    state.combat.combatantResources = {
      [heroId]: { actionAvailable: true, bonusAvailable: true, reactionAvailable: true, movementLeft: 6, turnEnded: false },
      enemy_ranged: { actionAvailable: true, bonusAvailable: true, reactionAvailable: true, movementLeft: 6, turnEnded: false },
    }

    // Active combat must still be flagged as contested with a real Escape DC even without adjacent foes
    const assessOpen = assessCombatEscape(state, heroId)
    assert.strictEqual(assessOpen.canFlee, true)
    assert.strictEqual(assessOpen.adjacentFoes.length, 0)
    assert.strictEqual(assessOpen.livingFoes.length, 1)
    assert.strictEqual(assessOpen.closestFoeDistance, 5)
    assert.strictEqual(assessOpen.escapeDc, 14) // Base DC 12 + floor((5 - 1)/2) = 14
    assert.strictEqual(assessOpen.hasAction, true)
    assert.strictEqual(assessOpen.isActorsTurn, true)

    // Out-of-turn attempt must be blocked without consuming resources
    state.combat.turnIndex = 1 // enemy_ranged turn
    const wrongTurn = attemptCombatEscape(state, heroId)
    assert.strictEqual(wrongTurn.allowed, false)
    assert.strictEqual(wrongTurn.actionSpent, false)
    assert.strictEqual(state.combat.combatantResources[heroId].actionAvailable, true)

    // Back on hero's turn: rolling low fails the DC and consumes 1 Action
    state.combat.turnIndex = 0
    const lowRollFail = attemptCombatEscape(state, heroId, { rng: () => 0.05 }) // d20 = 2
    assert.strictEqual(lowRollFail.allowed, true)
    assert.strictEqual(lowRollFail.actionSpent, true)
    assert.strictEqual(lowRollFail.escaped, false)
    assert.ok(lowRollFail.roll && lowRollFail.roll.dc === 14 && lowRollFail.roll.success === false)
    assert.strictEqual(state.combat.combatantResources[heroId].actionAvailable, false)

    // Re-attempting after Action was spent must be blocked
    const noActionAttempt = attemptCombatEscape(state, heroId)
    assert.strictEqual(noActionAttempt.allowed, false)
    assert.strictEqual(noActionAttempt.actionSpent, false)

    // Restore Action + apply Disengage -> grants Advantage and lets high roll escape cleanly
    state.combat.combatantResources[heroId].actionAvailable = true
    state.combat.actionAvailable = true
    hero.conditions.push(makeCondition('disengaged', 1))
    const assessDisengaged = assessCombatEscape(state, heroId)
    assert.strictEqual(assessDisengaged.escapeAdvantage, 'advantage')

    const highRollSuccess = attemptCombatEscape(state, heroId, { rng: () => 0.95 }) // d20 = 20
    assert.strictEqual(highRollSuccess.allowed, true)
    assert.strictEqual(highRollSuccess.actionSpent, true)
    assert.strictEqual(highRollSuccess.escaped, true)
    assert.strictEqual(highRollSuccess.opportunity.provoked, false)
    assert.strictEqual(state.combat.combatantResources[heroId].actionAvailable, false)
  })

  it('adjusts Escape DC for melee pressure vs exits and applies non-lethal OA damage cleanly', () => {
    const state = createStarterGameState()
    for (const [id, ent] of Object.entries(state.entities)) {
      if (ent.faction === 'enemy') delete state.entities[id]
    }
    const cryptScene = generateScene(defaultSpec('crypt', 'Crypt Hall', 'Hostile hall', 'light', 1))
    state.scene = cryptScene
    const heroId = state.partyIds[0]
    const hero = state.entities[heroId]
    hero.x = 6
    hero.z = 6
    hero.hp = 40
    hero.maxHp = 40

    state.entities['melee_foe'] = {
      id: 'melee_foe',
      name: 'Crypt Stalker',
      faction: 'enemy',
      x: 6,
      z: 7, // Adjacent
      hp: 20,
      maxHp: 20,
      defense: 12,
      speed: 6,
      role: 'Stalker',
      attributes: { might: 16, agility: 12, resilience: 12, intellect: 6, awareness: 10, presence: 6 },
      conditions: [],
      abilities: ['cleaving_strike'],
      level: 1,
      xp: 0,
      color: '#ef4444',
    }
    state.combat.active = true
    state.combat.order = [heroId, 'melee_foe']
    state.combat.turnIndex = 0
    state.combat.combatantResources = {
      [heroId]: { actionAvailable: true, bonusAvailable: true, reactionAvailable: true, movementLeft: 6, turnEnded: false },
      melee_foe: { actionAvailable: true, bonusAvailable: true, reactionAvailable: true, movementLeft: 6, turnEnded: false },
    }

    const meleeAssess = assessCombatEscape(state, heroId)
    assert.strictEqual(meleeAssess.escapeDc, 14) // Base 12 (Lv 1) + 2 (melee pressure)

    // Stepping onto an exit reduces DC by 2
    if (cryptScene.exits.length > 0) {
      hero.x = cryptScene.exits[0].x
      hero.z = cryptScene.exits[0].z
      state.entities['melee_foe'].x = hero.x
      state.entities['melee_foe'].z = hero.z + 1
      const exitAssess = assessCombatEscape(state, heroId)
      assert.strictEqual(exitAssess.standingOnExit, true)
      assert.strictEqual(exitAssess.escapeDc, 12) // 12 + 2 - 2
    }

    // Move off exit so OA fires with rng forcing hit (0.9) and high escape roll (0.9)
    hero.x = 6
    hero.z = 6
    state.entities['melee_foe'].x = 6
    state.entities['melee_foe'].z = 7
    const res = attemptCombatEscape(state, heroId, { rng: () => 0.9 })
    assert.strictEqual(res.opportunity.provoked, true)
    assert.ok(res.opportunity.damageDealt > 0, 'Expected hitting opportunity attack to deal damage')
    assert.strictEqual(hero.hp, 40 - res.opportunity.damageDealt, 'Non-lethal OA damage must be deducted from hero HP')
  })
})
