import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createStarterGameState, findEntity, applyEffect } from '../shared/state'
import { extractJsonAndSanitizeNarration, detectCombatDamageFromText } from '../shared/aiGeminiShared'

describe('Combat Adjudication & Damage Detection', () => {
  it('detects bracketed attack damage from screenshot format', () => {
    const state = createStarterGameState()
    state.entities['enemy_1'] = {
      id: 'enemy_1',
      name: 'Ash Ghoul A',
      x: 5,
      z: 5,
      hp: 14,
      maxHp: 14,
      defense: 12,
      speed: 6,
      role: 'Ash Ghoul',
      faction: 'enemy',
      attributes: { might: 12, agility: 14, resilience: 12, intellect: 6, awareness: 10, presence: 6 },
      conditions: [],
      abilities: [],
      level: 1,
      xp: 0,
      color: '#ef4444',
    }

    const narration =
      "Cedric steps in with a thunderous stomp, planting his towering steel shield squarely between Varis and **Ash Ghoul A** to absorb the creature's snapping jaws. With the frontline temporarily stabilized, Grash the Patient steps up beside the paladin, his tempered nunchaku whistling through the dim air to deliver a crushing blow to the ghoul's decaying collarbone! [Attack: 17 vs DEF 12 - Hit! 6 Bludgeoning Damage to Ash Ghoul A]"

    const damages = detectCombatDamageFromText(narration, state)
    assert.strictEqual(damages.length, 1)
    assert.strictEqual(damages[0].targetId, 'enemy_1')
    assert.strictEqual(damages[0].amount, 6)
    assert.strictEqual(damages[0].damageType, 'bludgeoning')
  })

  it('detects bracketed damage variants and bolded entity names', () => {
    const state = createStarterGameState()
    state.entities['enemy_1'] = {
      id: 'enemy_1',
      name: 'Ash Ghoul A',
      x: 5,
      z: 5,
      hp: 14,
      maxHp: 14,
      defense: 12,
      speed: 6,
      role: 'Ash Ghoul',
      faction: 'enemy',
      attributes: { might: 12, agility: 14, resilience: 12, intellect: 6, awareness: 10, presence: 6 },
      conditions: [],
      abilities: [],
      level: 1,
      xp: 0,
      color: '#ef4444',
    }

    const res1 = detectCombatDamageFromText('[Damage: **Ash Ghoul A**, 8]', state)
    assert.strictEqual(res1.length, 1)
    assert.strictEqual(res1[0].targetId, 'enemy_1')
    assert.strictEqual(res1[0].amount, 8)

    const res2 = detectCombatDamageFromText('[Damage: 10 fire to Ash Ghoul A]', state)
    assert.strictEqual(res2.length, 1)
    assert.strictEqual(res2[0].amount, 10)
    assert.strictEqual(res2[0].damageType, 'fire')

    const res3 = detectCombatDamageFromText('Grash strikes **Ash Ghoul A** dealing 7 bludgeoning damage.', state)
    assert.strictEqual(res3.length, 1)
    assert.strictEqual(res3[0].amount, 7)
    assert.strictEqual(res3[0].damageType, 'bludgeoning')
  })

  it('extractJsonAndSanitizeNarration extracts deal_damage while preserving player-facing combat narration', () => {
    const narration =
      "Grash delivers a crushing blow! [Attack: 17 vs DEF 12 - Hit! 6 Bludgeoning Damage to Ash Ghoul A]"
    const sanitized = extractJsonAndSanitizeNarration(narration)

    const damageCall = sanitized.extractedCalls.find((c) => c.name === 'deal_damage')
    assert.ok(damageCall, 'deal_damage call must be extracted')
    assert.strictEqual(damageCall.args?.targetId, 'Ash Ghoul A')
    assert.strictEqual(damageCall.args?.amount, 6)
    assert.strictEqual(damageCall.args?.damageType, 'bludgeoning')
    assert.ok(sanitized.cleanText.includes('[Attack: 17 vs DEF 12 - Hit! 6 Bludgeoning Damage to Ash Ghoul A]'))
  })

  it('findEntity resolves target name even with markdown decorators', () => {
    const state = createStarterGameState()
    state.entities['enemy_1'] = {
      id: 'enemy_1',
      name: 'Ash Ghoul A',
      x: 5,
      z: 5,
      hp: 14,
      maxHp: 14,
      defense: 12,
      speed: 6,
      role: 'Ash Ghoul',
      faction: 'enemy',
      attributes: { might: 12, agility: 14, resilience: 12, intellect: 6, awareness: 10, presence: 6 },
      conditions: [],
      abilities: [],
      level: 1,
      xp: 0,
      color: '#ef4444',
    }

    assert.strictEqual(findEntity(state, 'Ash Ghoul A')?.id, 'enemy_1')
    assert.strictEqual(findEntity(state, '**Ash Ghoul A**')?.id, 'enemy_1')
    assert.strictEqual(findEntity(state, '_Ash Ghoul A_')?.id, 'enemy_1')
    assert.strictEqual(findEntity(state, '[Ash Ghoul A]')?.id, 'enemy_1')
  })

  it('applyEffect reduces HP and records defeat upon fatal damage', () => {
    const state = createStarterGameState()
    state.entities['enemy_1'] = {
      id: 'enemy_1',
      name: 'Ash Ghoul A',
      x: 5,
      z: 5,
      hp: 6,
      maxHp: 14,
      defense: 12,
      speed: 6,
      role: 'Ash Ghoul',
      faction: 'enemy',
      attributes: { might: 12, agility: 14, resilience: 12, intellect: 6, awareness: 10, presence: 6 },
      conditions: [],
      abilities: [],
      level: 1,
      xp: 0,
      color: '#ef4444',
    }

    const lines = applyEffect(state, {
      type: 'damage',
      targetId: 'Ash Ghoul A',
      amount: 6,
    })

    assert.strictEqual(state.entities['enemy_1'].hp, 0)
    assert.ok(lines.some((l) => l.includes('☠️ Ash Ghoul A is defeated!')))
    assert.ok(state.slain?.some((s) => s.includes('Ash Ghoul A')))
  })
})

