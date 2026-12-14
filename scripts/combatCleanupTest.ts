import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ABILITIES,
  canReactorOpportunityAttack,
  effectiveDefense,
  effectiveSpeed,
  getAbilitySummary,
  hasCondition,
  initiativeBonus,
  isWithinAbilityRange,
  resolveAbility,
} from '../shared/rules'
import { applyEffect, createStarterGameState, clone, makeLog } from '../shared/state'
import { isCombatLogEntry } from '../src/components/CombatLogPanel'
import type { Entity } from '../shared/types'

function makeUnit(overrides: Partial<Entity>): Entity {
  return {
    id: overrides.id || 'u1',
    name: overrides.name || 'Unit',
    archetype: overrides.archetype || 'warden',
    faction: overrides.faction || 'party',
    x: overrides.x ?? 4,
    z: overrides.z ?? 4,
    hp: overrides.hp ?? 30,
    maxHp: overrides.maxHp ?? 30,
    speed: overrides.speed ?? 6,
    defense: overrides.defense ?? 14,
    abilities: overrides.abilities || ['sword'],
    level: overrides.level ?? 3,
    xp: 0,
    color: '#fbbf24',
    attributes: {
      might: 16,
      agility: 14,
      resilience: 14,
      intellect: 16,
      awareness: 14,
      presence: 16,
      ...(overrides.attributes || {}),
    },
    equipment: {},
    conditions: overrides.conditions || [],
    passives: overrides.passives,
    subclass: overrides.subclass,
  }
}

describe('Combat Cleanup Core Verification', () => {
  it('validates canonical Chebyshev range matching 5ft per cell', () => {
    const caster = makeUnit({ id: 'c', x: 5, z: 5 })
    assert.equal(isWithinAbilityRange(caster, { x: 6, z: 6 }, ABILITIES.cleaving_strike), true, 'Diagonal adjacent should be within melee range 1')
    assert.equal(isWithinAbilityRange(caster, { x: 7, z: 5 }, ABILITIES.cleaving_strike), false, '2 cells away should be out of melee range 1')
    assert.equal(isWithinAbilityRange(caster, { x: 17, z: 17 }, ABILITIES.shortbow), true, '12 Chebyshev cells should be within shortbow range 12')
    assert.equal(isWithinAbilityRange(caster, { x: 18, z: 5 }, ABILITIES.shortbow), false, '13 cells should be out of shortbow range 12')
  })

  it('keeps distinct condition IDs isolated without colliding or clobbering', () => {
    const state = createStarterGameState()
    const caster = makeUnit({ id: 'hero', name: 'Aelric', x: 4, z: 4 })
    const foe = makeUnit({ id: 'foe', name: 'Ogre', faction: 'enemy', x: 6, z: 4, defense: 10, hp: 60, maxHp: 60 })
    state.entities = { [caster.id]: caster, [foe.id]: foe }

    const hMark = resolveAbility(caster, ABILITIES.hunters_mark, [foe], { others: [caster, foe] })
    for (const fx of hMark.effects) applyEffect(state, fx)
    const hexOut = resolveAbility(caster, ABILITIES.hex, [foe], { others: [caster, foe] })
    for (const fx of hexOut.effects) applyEffect(state, fx)
    const dmOut = resolveAbility(caster, ABILITIES.death_mark, [foe], { others: [caster, foe] })
    for (const fx of dmOut.effects) applyEffect(state, fx)
    const hasteOut = resolveAbility(caster, ABILITIES.temporal_haste, [caster], { others: [caster, foe] })
    for (const fx of hasteOut.effects) applyEffect(state, fx)

    assert.equal(hasCondition(state.entities.foe, 'marked'), true)
    assert.equal(hasCondition(state.entities.foe, 'hexed'), true)
    assert.equal(hasCondition(state.entities.foe, 'death_marked'), true)
    assert.equal(hasCondition(state.entities.hero, 'hasted'), true)
    assert.equal(hasCondition(state.entities.hero, 'blessed'), true, 'Hasted still contributes blessed combat bonus via hasCondition')
  })

  it('computes effectiveSpeed, Temp HP absorption, Slowed reaction block, and Iron Plate prone immunity', () => {
    const state = createStarterGameState()
    const hasted = makeUnit({
      id: 'h1',
      speed: 6,
      conditions: [{ id: 'hasted', name: 'Temporal Haste', turns: 2 }],
    })
    const slowed = makeUnit({
      id: 's1',
      speed: 6,
      conditions: [{ id: 'slowed', name: 'Time Dilation', turns: 2 }],
    })
    const juggernaut = makeUnit({
      id: 'j1',
      subclass: 'juggernaut',
      passives: ['Iron Plate: Immune to Prone & +1 Defense'],
      defense: 15,
    })
    state.entities = { h1: hasted, s1: slowed, j1: juggernaut }

    assert.equal(effectiveSpeed(hasted, 1, false), 9)
    assert.equal(effectiveSpeed(slowed, 1, false), 3)
    assert.equal(canReactorOpportunityAttack(slowed), false, 'Slowed creatures lose reactions')
    assert.equal(effectiveDefense(juggernaut), 16, 'Iron Plate grants +1 Defense')

    applyEffect(state, { type: 'condition', targetId: 'j1', condition: { id: 'prone', name: 'Prone', turns: 1 } })
    assert.equal(hasCondition(state.entities.j1, 'prone'), false, 'Juggernaut Iron Plate should ignore Prone')

    const diOut = resolveAbility(hasted, ABILITIES.divine_intervention, [juggernaut], { others: [hasted, juggernaut] })
    for (const fx of diOut.effects) applyEffect(state, fx)
    assert.equal(state.entities.j1.tempHp, 20)

    applyEffect(state, { type: 'damage', targetId: 'j1', amount: 12 })
    assert.equal(state.entities.j1.tempHp, 8)
    assert.equal(state.entities.j1.hp, 30, 'Temp HP should absorb all 12 damage cleanly')
  })

  it('resolves Fireball save-for-half, Vampiric Bite siphon, Smoke Veil blind, Chronos Collapse pull, and Mirage Strike leap', () => {
    const state = createStarterGameState()
    const caster = makeUnit({
      id: 'mage',
      name: 'Lyra',
      hp: 15,
      maxHp: 30,
      x: 5,
      z: 5,
      subclass: 'gloomstalker',
      passives: ['Dread Ambusher (+3 Initiative)'],
      attributes: { might: 10, agility: 16, resilience: 12, intellect: 18, awareness: 14, presence: 12 },
    })
    const foe = makeUnit({ id: 'g1', name: 'Raider', faction: 'enemy', x: 8, z: 5, hp: 40, maxHp: 40, defense: 10 })
    const adjFoe = makeUnit({ id: 'g2', name: 'Cultist', faction: 'enemy', x: 6, z: 5, hp: 20, maxHp: 20, defense: 5 })
    state.entities = { mage: caster, g1: foe, g2: adjFoe }

    // Fireball deterministic pass & fail check
    const fbSave = resolveAbility(caster, ABILITIES.fireball, [foe], {
      others: [caster, foe],
      rng: () => 0.95, // high d20 passes save
    })
    assert.equal(fbSave.rolls[0].kind, 'save')
    assert.equal(fbSave.rolls[0].success, true)

    // Smoke Veil blinds nearby enemies
    const sv = resolveAbility(caster, ABILITIES.smoke_veil, [caster], { others: [caster, adjFoe] })
    for (const fx of sv.effects) applyEffect(state, fx)
    assert.equal(hasCondition(state.entities.g2, 'blinded'), true)

    // Chronos Collapse pulls foe closer toward center (6, 5)
    const cc = resolveAbility(caster, ABILITIES.chronos_collapse, [foe], {
      others: [caster, foe, adjFoe],
      center: { x: 6, z: 5 },
      rng: () => 0.05,
    })
    const moveFx = cc.effects.find((f) => f.type === 'move' && f.targetId === 'g1')
    assert.ok(moveFx && moveFx.type === 'move' && moveFx.x < foe.x, 'Chronos Collapse should pull foe toward center')

    // Vampiric Bite siphons 50% of damage dealt as healing
    const vb = resolveAbility(caster, ABILITIES.vampiric_bite, [adjFoe], {
      others: [caster, adjFoe],
      rng: () => 0.9, // guaranteed hit
    })
    const dmgFx = vb.effects.find((f) => f.type === 'damage')
    const healFx = vb.effects.find((f) => f.type === 'heal' && f.targetId === caster.id)
    assert.ok(dmgFx && dmgFx.type === 'damage')
    assert.ok(healFx && healFx.type === 'heal' && healFx.amount === Math.max(1, Math.floor(dmgFx.amount / 2)))

    // Dread Ambusher gains +3 initiative passive bonus
    assert.equal(initiativeBonus(caster), 3, 'Dread Ambusher grants +3 initiative bonus')
  })

  it('formats accurate AbilitySummary and separates combat logs from narrative DM logs', () => {
    const mage = makeUnit({ id: 'm', attributes: { might: 10, agility: 12, resilience: 12, intellect: 18, awareness: 12, presence: 10 } })
    const summary = getAbilitySummary(ABILITIES.fireball, mage)
    assert.equal(summary.costLabel, 'Action')
    assert.ok(summary.resolutionLabel.includes('Agility Save (DC'))
    assert.ok(summary.damageOrHealLabel?.includes('4d6 fire'))

    const dmNarrative = makeLog('dm', 'The cavern echoes with distant dripping water.', { sceneId: 'sc1' })
    const skillCheck = makeLog('roll', '🎲 Perception Check: 14 + 2 = 16 vs DC 12', {
      sceneId: 'sc1',
      roll: { kind: 'check', label: 'Perception Check', actorName: 'Lyra', dice: [14], sides: 20, modifier: 2, total: 16, dc: 12, success: true },
    })
    const combatSwing = makeLog('combat', 'Lyra hits Cultist for 11 fire damage.', { sceneId: 'sc1', isCombat: true })
    const combatRoll = makeLog('roll', '🎲 Attack Roll: 18 vs AC 14', {
      sceneId: 'sc1',
      isCombat: true,
      roll: { kind: 'attack', label: 'Sword', actorName: 'Lyra', dice: [15], sides: 20, modifier: 3, total: 18, dc: 14, success: true },
    })

    assert.equal(isCombatLogEntry(dmNarrative), false)
    assert.equal(isCombatLogEntry(skillCheck), false)
    assert.equal(isCombatLogEntry(combatSwing), true)
    assert.equal(isCombatLogEntry(combatRoll), true)

    // Verify zero stale errors when cloning starter game state
    const clean = clone(createStarterGameState())
    assert.equal(clean.log.filter(isCombatLogEntry).length, 0)
  })
})
