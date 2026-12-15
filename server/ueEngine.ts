import type {
  Ability,
  Attribute,
  DMRequest,
  DMResponse,
  Entity,
  GameState,
  GridPoint,
  Item,
  RollRecord,
} from '../shared/types.js'
import {
  ABILITIES,
  ARCHETYPES,
  CLASS_LEVEL_UNLOCKS,
  FEATS,
  SUBCLASSES,
  XP_THRESHOLDS,
  areEntitiesHostile,
  assessCombatEscape,
  attemptCombatEscape,
  canEntityLevelUp,
  canProvokeOpportunityAttack,
  canReactorOpportunityAttack,
  checkAttackTerrain,
  chebyshev,
  chooseTacticalEnemyPlan,
  computeTacticalHitPreview,
  effectiveSpeed,
  getAvailableFeats,
  getSubclassesForArchetype,
  hasCondition,
  initiativeBonus,
  initialUses,
  isLeavingMeleeReach,
  isTileMovementAbility,
  isWithinAbilityRange,
  maxHpFor,
  resolveAbility,
  rollDeathSave,
  resolveOpportunityAttack,
  resolveSurfaceEffect,
  rollCheck,
  validateTileMovementDestination,
} from '../shared/rules.js'
import {
  applyEffect,
  applyLevelUp,
  applyPuzzleEvalRewards,
  awardXp,
  bringCampCompanionToActive,
  buildZoneArrivalMessage,
  clone,
  createStarterGameState,
  currentActor,
  dismissCompanion,
  enterScene,
  findEntity,
  getActiveSharedBlock,
  getGroupFollowers,
  getPartyMemberGroup,
  hostiles,
  isEntityInActiveBlock,
  isPlaceholderSceneName,
  lockSceneLogChoices,
  makeLog,
  orderEffectsForExecution,
  party,
  performLongRest,
  performShortRest,
  pushPendingWorldEvent,
  sceneLogMeta,
  sendActiveMemberToCamp,
  setPartyMemberGroup,
  swapPartyAndCampMember,
  tagLogsWithCurrentScene,
  togglePartyGroupAll,
  updateZoneSummary,
  useInventoryItem,
} from '../shared/state.js'
import {
  checkPassivePerception,
  disarmTrap,
  evaluatePuzzles,
  fireSiegeBallista,
  interactPuzzleNode,
  resolveAbilityOnEnvironment,
  resolveStepTriggers,
} from '../shared/puzzles.js'
import {
  rollProceduralLoot,
  equipItemToEntity,
  unequipItemFromEntity,
  getItemBonuses,
  inferItemSlot,
  isItemEquipable,
} from '../shared/equipment.js'
import { adjacentReachable, buildGrid, flood, idx, isWalkable, lineOfSight, nearestFree, pathTo } from '../shared/grid.js'
import { calculateEncounterRating } from '../shared/combatRating.js'
import { buildCampBlueprint } from '../shared/sceneBuilder.js'
import {
  detectCombatDamageFromText,
  detectProvokedExistingNpc,
  detectRecruitmentFromNarration,
  detectXpFromNarration,
  extractJsonAndSanitizeNarration,
} from '../shared/aiGeminiShared.js'

export interface UEFloatingTextEvent {
  x: number
  z: number
  text: string
  color: string
}

export interface UEActionAnimEvent {
  entityId: string
  actionType: 'attack' | 'cast' | 'interact' | 'heal' | 'hit' | 'death'
  targetX: number
  targetZ: number
}

export interface UEFleeAssessmentPayload {
  canFlee: boolean
  isActorsTurn: boolean
  hasAction: boolean
  isDisengaged: boolean
  standingOnExit: boolean
  adjacentFoeCount: number
  livingFoeCount: number
  escapeDc: number
  hasAdvantage: boolean
  dcBreakdown: string[]
  previousSceneName?: string
  reason?: string
}

export interface UELevelUpOptionsPayload {
  heroId: string
  heroName: string
  archetype: string
  currentLevel: number
  nextLevel: number
  currentMaxHp: number
  baseNextMaxHp: number
  needsSubclass: boolean
  currentSubclassId?: string
  currentSubclassName?: string
  subclasses: {
    id: string
    name: string
    tagline: string
    passiveName: string
    passiveDesc: string
    nextUnlockTitle?: string
    nextUnlockDesc?: string
    nextUnlockAbilityId?: string
  }[]
  feats: {
    id: string
    name: string
    effectSummary: string
    description: string
  }[]
  classUnlockTitle?: string
  classUnlockDesc?: string
  classUnlockAbilityId?: string
}

export interface UEEngineResponse {
  ok: boolean
  state: GameState
  narration?: string
  systemMessages: string[]
  combatLines: string[]
  choices?: string[]
  rolls: RollRecord[]
  floatingTexts: UEFloatingTextEvent[]
  actionAnims: UEActionAnimEvent[]
  walkedPaths?: Record<string, GridPoint[]>
  sfxCues: string[]
  selectedEntityId?: string
  combatAlert?: string
  xpGained?: number
  levelUpReadyIds?: string[]
  levelUpOptions?: UELevelUpOptionsPayload
  fleeAssessment?: UEFleeAssessmentPayload
  needsDmFollowUp?: boolean
  dmFollowUpPrompt?: string
  error?: string
}

interface EventSink {
  systemMessages: string[]
  combatLines: string[]
  rolls: RollRecord[]
  floatingTexts: UEFloatingTextEvent[]
  actionAnims: UEActionAnimEvent[]
  walkedPaths: Record<string, GridPoint[]>
  sfxCues: string[]
  selectedEntityId?: string
  combatAlert?: string
  xpGained: number
  awardedEnemyIds: Set<string>
}

function makeEventSink(): EventSink {
  return {
    systemMessages: [],
    combatLines: [],
    rolls: [],
    floatingTexts: [],
    actionAnims: [],
    walkedPaths: {},
    sfxCues: [],
    xpGained: 0,
    awardedEnemyIds: new Set<string>(),
  }
}

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`)

function pushCombatLog(state: GameState, events: EventSink, text: string, roll?: RollRecord) {
  state.log.push(
    makeLog('combat', text, {
      ...sceneLogMeta(state),
      isCombat: true,
      ...(roll ? { roll } : {}),
    })
  )
  events.combatLines.push(text)
  if (roll) events.rolls.push(roll)
}

function pushSystemLog(state: GameState, events: EventSink, text: string) {
  state.log.push(makeLog('system', text, sceneLogMeta(state)))
  events.systemMessages.push(text)
}

function addSfx(events: EventSink, cue: string) {
  if (!events.sfxCues.includes(cue)) {
    events.sfxCues.push(cue)
  }
}

function consumeCombatResource(res: NonNullable<GameState['combat']['combatantResources']>[string], cost: Ability['cost']) {
  if (cost === 'action') {
    if (res.extraActionAvailable) res.extraActionAvailable = false
    else res.actionAvailable = false
  } else if (cost === 'bonus') {
    res.bonusAvailable = false
  } else if (cost === 'reaction') {
    res.reactionAvailable = false
  }
}

function ensureCombatantResource(state: GameState, actor: Entity) {
  if (!state.combat.combatantResources) state.combat.combatantResources = {}
  if (!state.combat.combatantResources[actor.id]) {
    state.combat.combatantResources[actor.id] = {
      actionAvailable: true,
      extraActionAvailable: hasCondition(actor, 'hasted'),
      bonusAvailable: !hasCondition(actor, 'slowed'),
      reactionAvailable: !hasCondition(actor, 'slowed'),
      movementLeft: effectiveSpeed(actor, Math.max(1, state.combat.round || 1), hostiles(state).length > 0),
      turnEnded: false,
    }
  }
  return state.combat.combatantResources[actor.id]
}

function syncTopLevelCombatResources(state: GameState, actorId: string) {
  const res = state.combat.combatantResources?.[actorId]
  if (res) {
    state.combat.actionAvailable = res.actionAvailable || Boolean(res.extraActionAvailable)
    state.combat.bonusAvailable = res.bonusAvailable
    state.combat.reactionAvailable = res.reactionAvailable ?? true
    state.combat.movementLeft = res.movementLeft
  }
}

function processPuzzleStepTriggers(state: GameState, mover: Entity, pt: GridPoint, events: EventSink): boolean {
  if (!state.scene) return false
  const perc = checkPassivePerception(state.scene, mover)
  if (perc.spotted.length > 0) {
    addSfx(events, 'SFX_SpellCast')
    for (const spotted of perc.spotted) {
      events.floatingTexts.push({ x: spotted.x, z: spotted.z, text: 'TRAP SPOTTED!', color: '#fbbf24' })
    }
    for (const m of perc.messages) {
      pushCombatLog(state, events, m)
      pushPendingWorldEvent(state, m)
    }
  }

  const stepRes = resolveStepTriggers(state.scene, state.entities, mover, pt)
  if (stepRes.triggered) {
    for (const dmg of stepRes.damageTaken) {
      applyEffect(state, { type: 'damage', targetId: dmg.targetId, amount: dmg.amount, damageType: dmg.damageType })
      addSfx(events, 'SFX_HitImpact')
      events.floatingTexts.push({ x: pt.x, z: pt.z, text: `-${dmg.amount} SPIKES`, color: '#ef4444' })
    }
    for (const msg of stepRes.messages) {
      pushCombatLog(state, events, msg, stepRes.rolls[0])
    }
    if (stepRes.messages.length > 0) {
      pushPendingWorldEvent(state, stepRes.messages.join(' '))
    }
    if (stepRes.evaluation && (stepRes.evaluation.changed || stepRes.evaluation.solvedIds.length > 0)) {
      const rewardLines: string[] = []
      applyPuzzleEvalRewards(state, stepRes.evaluation, rewardLines)
      for (const l of rewardLines) pushSystemLog(state, events, l)
      if (stepRes.evaluation.solvedIds.length > 0) {
        events.floatingTexts.push({ x: pt.x, z: pt.z, text: 'PUZZLE SOLVED!', color: '#fbbf24' })
      }
    }
    const post = state.entities[mover.id]
    if (post && post.hp <= 0) return true
  } else if (state.scene.interactables.some((i) => !i.hidden && i.type === 'pressure_plate')) {
    const evalRes = evaluatePuzzles(state.scene, state.entities)
    if (evalRes.changed || evalRes.solvedIds.length > 0) {
      const rewardLines: string[] = []
      applyPuzzleEvalRewards(state, evalRes, rewardLines)
      for (const l of rewardLines) pushSystemLog(state, events, l)
    }
  }
  return false
}

function runEnvironmentalAbility(state: GameState, actor: Entity, ab: Ability, centerPos: GridPoint, events: EventSink): boolean {
  if (!state.scene) return false
  const envRes = resolveAbilityOnEnvironment(state.scene, state.entities, actor, ab, centerPos)
  if (!envRes.triggered) return false
  for (const s of envRes.spawnedSurfaces) {
    applyEffect(state, { type: 'spawn_surface', x: s.x, z: s.z, surface: s.surface, radius: s.radius })
  }
  if (envRes.directDamage?.length) {
    for (const dd of envRes.directDamage) {
      applyEffect(state, { type: 'damage', targetId: dd.targetId, amount: dd.amount, damageType: dd.damageType })
      if (dd.condition) {
        applyEffect(state, { type: 'condition', targetId: dd.targetId, condition: dd.condition })
      }
      const ent = state.entities[dd.targetId]
      if (ent) {
        events.floatingTexts.push({ x: ent.x, z: ent.z, text: `-${dd.amount} ${dd.damageType}`, color: '#f59e0b' })
      }
    }
  }
  if (envRes.blastAreaDamage) {
    const b = envRes.blastAreaDamage
    addSfx(events, 'SFX_SpellImpact')
    events.floatingTexts.push({ x: b.x, z: b.z, text: `-${b.amount} BLAST!`, color: '#f97316' })
    for (const ent of Object.values(state.entities)) {
      if (ent.hp > 0 && chebyshev(ent, b) <= b.radius) {
        applyEffect(state, { type: 'damage', targetId: ent.id, amount: b.amount, damageType: b.damageType })
        events.floatingTexts.push({ x: ent.x, z: ent.z, text: `-${b.amount} ${b.damageType}`, color: '#ef4444' })
      }
    }
  }
  if (envRes.lootGold && envRes.lootGold > 0) {
    applyEffect(state, { type: 'give_gold', amount: envRes.lootGold, reason: 'Destroyed container' })
  }
  if (envRes.lootItems?.length) {
    for (const li of envRes.lootItems) applyEffect(state, { type: 'give_item', item: li })
  }
  for (const msg of envRes.messages) pushCombatLog(state, events, msg)
  if (envRes.messages.length > 0) pushPendingWorldEvent(state, envRes.messages.join(' '))
  if (envRes.evaluation && (envRes.evaluation.changed || envRes.evaluation.solvedIds.length > 0)) {
    const rewardLines: string[] = []
    applyPuzzleEvalRewards(state, envRes.evaluation, rewardLines)
    for (const l of rewardLines) pushSystemLog(state, events, l)
  }
  return true
}

function grantPartyXp(state: GameState, amount: number, reason: string, events: EventSink) {
  if (amount <= 0) return
  events.xpGained += amount
  awardXp(state, amount, false)
  addSfx(events, 'SFX_DiceSuccess')
  for (const m of party(state)) {
    if (m.hp > 0) {
      events.floatingTexts.push({ x: m.x, z: m.z, text: `+${amount} XP`, color: '#fbbf24' })
      if (canEntityLevelUp(m)) {
        events.floatingTexts.push({ x: m.x, z: m.z, text: 'LEVEL UP READY!', color: '#f59e0b' })
      }
    }
  }
  pushCombatLog(state, events, `+${amount} XP (${reason})`)
}

function processSlainEnemies(state: GameState, killer: Entity | undefined, candidates: Entity[], events: EventSink) {
  const partyLvl = Math.max(1, ...party(state).map((p) => p.level || 1))
  const isFiendWarlock = Boolean(
    killer?.subclass?.toLowerCase() === 'fiend' ||
    killer?.passives?.some((p) => p.toLowerCase().includes("dark one"))
  )

  for (const cand of candidates) {
    const targetAfter = state.entities[cand.id]
    if (targetAfter && targetAfter.hp <= 0) {
      events.actionAnims.push({
        entityId: targetAfter.id,
        actionType: 'death',
        targetX: targetAfter.x,
        targetZ: targetAfter.z,
      })
      if (!state.slain) state.slain = []
      const record = `${targetAfter.name}${targetAfter.role ? ` (${targetAfter.role})` : ''}`
      if (!state.slain.includes(record)) state.slain.push(record)
      if (state.scene?.npcs) {
        state.scene.npcs = state.scene.npcs.filter((sn) => sn.id !== cand.id && sn.name !== targetAfter.name)
      }
      if ((cand.faction === 'enemy' || cand.disposition === 'hostile') && !events.awardedEnemyIds.has(cand.id)) {
        events.awardedEnemyIds.add(cand.id)
        if (isFiendWarlock && killer && killer.hp > 0) {
          applyEffect(state, { type: 'temp_hp', targetId: killer.id, amount: 4 })
          events.floatingTexts.push({ x: killer.x, z: killer.z, text: '+4 Temp HP', color: '#c084fc' })
          pushCombatLog(state, events, `Dark One's Blessing: ${killer.name} gains 4 Temp HP on slaying ${targetAfter.name}!`)
        }
        const earnedXp = targetAfter.xpValue || (targetAfter as any).xp || 60
        grantPartyXp(state, earnedXp, `Defeated ${targetAfter.name}`, events)

        const enemyLevel = targetAfter.level || 1
        const goldMin = Math.max(2, enemyLevel * 3)
        const goldMax = goldMin + Math.max(5, enemyLevel * 5)
        const goldDrop = Math.floor(goldMin + Math.random() * (goldMax - goldMin))
        if (goldDrop > 0) {
          applyEffect(state, { type: 'give_gold', amount: goldDrop, reason: `Looted ${targetAfter.name}` })
          events.floatingTexts.push({ x: targetAfter.x, z: targetAfter.z, text: `+${goldDrop} gp`, color: '#fbbf24' })
        }

        const isBossFoe = Boolean(targetAfter.isBoss || (targetAfter.maxHp || 0) >= 40)
        const isEliteFoe = Boolean((targetAfter.maxHp || 0) >= 24)
        if (isBossFoe || isEliteFoe || Math.random() < 0.35) {
          const lootItem = rollProceduralLoot(partyLvl, isBossFoe)
          applyEffect(state, { type: 'give_item', item: lootItem })
          pushCombatLog(
            state,
            events,
            `Loot Dropped! ${targetAfter.name} dropped ${lootItem.name} (${lootItem.rarity || 'uncommon'}).`
          )
          events.floatingTexts.push({ x: targetAfter.x, z: targetAfter.z, text: lootItem.name, color: '#fbbf24' })
        }
      }
    }
  }
}

function applyOutcomeWithFeedback(
  state: GameState,
  actor: Entity,
  ab: Ability,
  centerPos: GridPoint,
  affectedTargets: Entity[],
  outcome: ReturnType<typeof resolveAbility>,
  events: EventSink
) {
  if (ab.radius && ab.radius > 0) {
    if (ab.id === 'fireball' || ab.id === 'meteor_strike') {
      applyEffect(state, { type: 'spawn_surface', x: centerPos.x, z: centerPos.z, surface: 'fire', radius: 2 })
    } else if (ab.id === 'dragon_breath' || ab.id === 'ancient_cataclysm_breath') {
      applyEffect(state, { type: 'spawn_surface', x: centerPos.x, z: centerPos.z, surface: 'fire', radius: 1 })
    } else if (ab.id === 'frost_nova') {
      applyEffect(state, { type: 'spawn_surface', x: centerPos.x, z: centerPos.z, surface: 'ice', radius: 1 })
    } else if (ab.id === 'fan_of_knives') {
      applyEffect(state, { type: 'spawn_surface', x: centerPos.x, z: centerPos.z, surface: 'poison', radius: 1 })
    }
  }

  const impactedTargets = new Set<string>()
  for (const fx of outcome.effects) {
    const prevHp = fx.type === 'damage' ? (state.entities[fx.targetId]?.hp ?? 0) : 0
    applyEffect(state, fx)
    if (fx.type === 'damage') {
      const hitEnt = state.entities[fx.targetId]
      const px = hitEnt ? hitEnt.x : centerPos.x
      const pz = hitEnt ? hitEnt.z : centerPos.z
      impactedTargets.add(fx.targetId)
      events.floatingTexts.push({ x: px, z: pz, text: `-${fx.amount}`, color: '#ef4444' })
      if (prevHp > 0 && hitEnt && hitEnt.hp <= 0) {
        events.floatingTexts.push({ x: px, z: pz, text: 'SLAIN!', color: '#f87171' })
      }
      addSfx(events, 'SFX_HitImpact')
    } else if (fx.type === 'heal') {
      const hitEnt = state.entities[fx.targetId]
      if (hitEnt) {
        events.floatingTexts.push({ x: hitEnt.x, z: hitEnt.z, text: `+${fx.amount} HP`, color: '#2ecc71' })
        addSfx(events, 'SFX_HealChime')
      }
    } else if (fx.type === 'temp_hp') {
      const hitEnt = state.entities[fx.targetId]
      if (hitEnt) {
        events.floatingTexts.push({ x: hitEnt.x, z: hitEnt.z, text: `+${fx.amount} Temp HP`, color: '#38bdf8' })
      }
    } else if (fx.type === 'condition') {
      const condEnt = state.entities[fx.targetId]
      if (condEnt) {
        if (fx.targetId !== actor.id) impactedTargets.add(fx.targetId)
        if (!(fx.condition.id === 'hidden' && fx.targetId === actor.id)) {
          events.floatingTexts.push({ x: condEnt.x, z: condEnt.z, text: fx.condition.name.toUpperCase(), color: '#c084fc' })
        }
      }
    } else if (fx.type === 'remove_condition' && fx.conditionId === 'hidden') {
      events.floatingTexts.push({ x: actor.x, z: actor.z, text: 'REVEALED!', color: '#f59e0b' })
    } else if (fx.type === 'move') {
      const isChasm = outcome.lines.some((l) => l.includes('CHASM FALL'))
      const isCliff = outcome.lines.some((l) => l.includes('CLIFF FALL'))
      if (isChasm) events.floatingTexts.push({ x: fx.x, z: fx.z, text: 'CHASM FALL!', color: '#ef4444' })
      else if (isCliff) events.floatingTexts.push({ x: fx.x, z: fx.z, text: 'CLIFF FALL!', color: '#f97316' })
    }
  }

  for (const hitId of impactedTargets) {
    if (hitId !== actor.id && state.entities[hitId]) {
      const hEnt = state.entities[hitId]
      events.actionAnims.push({
        entityId: hitId,
        actionType: hEnt.hp <= 0 ? 'death' : 'hit',
        targetX: actor.x,
        targetZ: actor.z,
      })
    }
  }

  for (const r of outcome.rolls) {
    if (r.kind === 'attack') {
      if (r.critical) {
        addSfx(events, 'SFX_DiceSuccess')
        events.floatingTexts.push({ x: centerPos.x, z: centerPos.z, text: 'CRIT!', color: '#fbbf24' })
      } else if (!r.success) {
        addSfx(events, 'SFX_DiceFail')
        events.floatingTexts.push({ x: centerPos.x, z: centerPos.z, text: 'MISS!', color: '#94a3b8' })
      }
    } else if (r.kind === 'save' && r.success) {
      events.floatingTexts.push({ x: centerPos.x, z: centerPos.z, text: 'SAVED!', color: '#94a3b8' })
    }
  }

  outcome.lines.forEach((line, i) => {
    pushCombatLog(state, events, line, outcome.rolls[i] ?? outcome.rolls[0])
  })

  if ((ab.id === 'temporal_haste' || ab.id === 'call_of_the_wild') && state.combat.active) {
    if (!state.combat.combatantResources) state.combat.combatantResources = {}
    for (const bt of affectedTargets) {
      const btRes = state.combat.combatantResources[bt.id]
      if (btRes) {
        btRes.movementLeft += 3
        if (ab.id === 'temporal_haste') btRes.extraActionAvailable = true
        if (bt.id === actor.id) state.combat.movementLeft = btRes.movementLeft
      }
    }
  }
}

function gatherAoETargets(state: GameState, actor: Entity, ab: Ability, centerTarget: Entity): Entity[] {
  if (!ab.radius || ab.radius <= 0) {
    return centerTarget.id === '__ground_tile__' ? [] : [centerTarget]
  }
  const isFriendly = ab.kind === 'heal' || ab.kind === 'buff'
  return Object.values(state.entities).filter((ent) => {
    if (ent.hp <= 0 && ab.kind !== 'heal') return false
    if (chebyshev(centerTarget, ent) > (ab.radius || 0)) return false
    if (isFriendly) return ent.faction === 'party' || ent.disposition === 'friendly'
    if (ent.id === actor.id || ent.faction === 'party') return false
    return ent.faction === 'enemy' || ent.disposition === 'hostile' || (ent.id === centerTarget.id && centerTarget.id !== '__ground_tile__')
  })
}

function executeEnemyTurnSync(state: GameState, enemyId: string, events: EventSink) {
  const enemy = state.entities[enemyId]
  if (!enemy || enemy.hp <= 0) return

  const livingParty = party(state).filter((p) => p.hp > 0)
  if (livingParty.length === 0) return

  livingParty.sort((a, b) => chebyshev(a, enemy) - chebyshev(b, enemy))
  const tacticalPlan = chooseTacticalEnemyPlan(enemy, state)

  if (tacticalPlan && tacticalPlan.kind === 'shoot_barrel') {
    events.actionAnims.push({
      entityId: enemy.id,
      actionType: 'cast',
      targetX: tacticalPlan.targetPoint.x,
      targetZ: tacticalPlan.targetPoint.z,
    })
    addSfx(events, 'SFX_SpellCast')
    pushCombatLog(state, events, `${enemy.name} shoots the volatile barrel at (${tacticalPlan.targetPoint.x}, ${tacticalPlan.targetPoint.z})!`)
    runEnvironmentalAbility(state, enemy, tacticalPlan.ability, tacticalPlan.targetPoint, events)
    return
  }

  if (tacticalPlan && tacticalPlan.kind === 'cliff_shove' && tacticalPlan.targetEntityId) {
    const shoveTarget = state.entities[tacticalPlan.targetEntityId]
    if (shoveTarget && shoveTarget.hp > 0) {
      events.actionAnims.push({
        entityId: enemy.id,
        actionType: 'attack',
        targetX: shoveTarget.x,
        targetZ: shoveTarget.z,
      })
      addSfx(events, 'SFX_SwordSwing')
      const outcome = resolveAbility(enemy, ABILITIES['shove'], [shoveTarget], {
        others: Object.values(state.entities),
        scene: state.scene || undefined,
        center: { x: shoveTarget.x, z: shoveTarget.z },
      })
      applyOutcomeWithFeedback(state, enemy, ABILITIES['shove'], { x: shoveTarget.x, z: shoveTarget.z }, [shoveTarget], outcome, events)
      return
    }
  }

  const target = (tacticalPlan?.targetEntityId && state.entities[tacticalPlan.targetEntityId]) || livingParty[0]
  const availableAbilities = (enemy.abilities || [])
    .map((id) => ABILITIES[id])
    .filter((a): a is Ability => {
      if (!a) return false
      if (a.cost === 'reaction') return false
      if (a.uses && enemy.abilityUses && enemy.abilityUses[a.id] !== undefined && enemy.abilityUses[a.id] <= 0) return false
      return true
    })

  const pickBestEnemyAbility = (fromPos: GridPoint, primaryTarget: Entity): Ability => {
    if (availableAbilities.length === 0) return ABILITIES['rusty_scimitar'] || ABILITIES['cleaving_strike']
    const dToTarget = chebyshev(fromPos, primaryTarget)
    let bestAb = availableAbilities[0]
    let bestScore = -Infinity
    for (const cand of availableAbilities) {
      const isSelfBuff = cand.target === 'self' && (cand.kind === 'buff' || cand.kind === 'heal')
      const inReach = isSelfBuff || isWithinAbilityRange(fromPos, primaryTarget, cand)
      const clusterCount = cand.radius
        ? livingParty.filter((p) => chebyshev(primaryTarget, p) <= (cand.radius || 0)).length
        : 1
      let score = 0
      if (inReach) score += 25
      if (isSelfBuff && (!cand.applies || !hasCondition(enemy, cand.applies.id))) score += 16
      if (cand.kind === 'heal' && enemy.hp < enemy.maxHp * 0.65) score += 22
      if (cand.radius && clusterCount >= 2) score += clusterCount * 14
      if (cand.uses) score += 8
      if (cand.applies) score += 6
      if ((cand.range || 1) > 1 && dToTarget > 2) score += 10
      if (score > bestScore) {
        bestScore = score
        bestAb = cand
      }
    }
    return bestAb
  }

  let ab = tacticalPlan?.ability || pickBestEnemyAbility(enemy, target)
  const maxRange = Math.max(1, ab.range || 1)
  let curX = enemy.x
  let curZ = enemy.z
  const dist = chebyshev(target, { x: curX, z: curZ })
  const needsReposition = Boolean(
    tacticalPlan?.preferredMoveCell &&
    (tacticalPlan.preferredMoveCell.x !== curX || tacticalPlan.preferredMoveCell.z !== curZ) &&
    (dist > maxRange || tacticalPlan.role === 'ranged' || tacticalPlan.role === 'caster')
  )

  if (ab.target !== 'self' && (dist > maxRange || needsReposition) && state.scene) {
    const grid = buildGrid(state.scene, { entities: Object.values(state.entities), ignore: [enemyId] })
    const field = flood(grid, { x: curX, z: curZ }, 100)
    let bestCell: GridPoint | null = tacticalPlan?.preferredMoveCell ?? null
    let bestScore = Infinity
    let foundInRange = false

    if (!bestCell) {
      for (let cz = 0; cz < grid.d; cz++) {
        for (let cx = 0; cx < grid.w; cx++) {
          const ci = idx(grid, cx, cz)
          const walkDist = field.dist[ci]
          if (!Number.isFinite(walkDist)) continue
          const dTarget = chebyshev({ x: cx, z: cz }, target)
          const inRange = dTarget <= maxRange
          if (inRange) {
            if (!foundInRange || walkDist < bestScore) {
              foundInRange = true
              bestScore = walkDist
              bestCell = { x: cx, z: cz }
            }
          } else if (!foundInRange && dTarget < bestScore) {
            bestScore = dTarget
            bestCell = { x: cx, z: cz }
          }
        }
      }
    }

    if (bestCell && (bestCell.x !== curX || bestCell.z !== curZ)) {
      const fullPath = pathTo(grid, field, bestCell)
      if (fullPath && fullPath.length > 0) {
        const maxSpeed = state.combat.combatantResources?.[enemyId]?.movementLeft ?? effectiveSpeed(enemy, state.combat.round, true)
        const stepPath = fullPath.slice(0, maxSpeed)
        let currentPt = { x: curX, z: curZ }
        const walkedEnemyPath: GridPoint[] = [{ ...currentPt }]
        let enemyInterrupted = false
        for (const nextPt of stepPath) {
          if (canProvokeOpportunityAttack(enemy)) {
            for (const hero of party(state).filter((p) => p.hp > 0)) {
              const heroRes = ensureCombatantResource(state, hero)
              if (isLeavingMeleeReach(hero, currentPt, nextPt) && canReactorOpportunityAttack(hero, heroRes)) {
                heroRes.reactionAvailable = false
                const oppRes = resolveOpportunityAttack(hero, enemy, { scene: state.scene || undefined })
                for (const fx of oppRes.outcome.effects) {
                  applyEffect(state, fx)
                  if (fx.type === 'damage') {
                    events.actionAnims.push({ entityId: hero.id, actionType: 'attack', targetX: currentPt.x, targetZ: currentPt.z })
                    events.actionAnims.push({ entityId: enemyId, actionType: enemy.hp <= 0 ? 'death' : 'hit', targetX: hero.x, targetZ: hero.z })
                    events.floatingTexts.push({ x: currentPt.x, z: currentPt.z, text: `OPP ATK -${fx.amount}`, color: '#ef4444' })
                    addSfx(events, 'SFX_SwordSwing')
                  }
                }
                for (const l of oppRes.outcome.lines) pushCombatLog(state, events, l, oppRes.outcome.rolls[0])
                if (oppRes.moverFell) {
                  enemyInterrupted = true
                  events.floatingTexts.push({ x: currentPt.x, z: currentPt.z, text: 'DEFEATED!', color: '#ef4444' })
                  processSlainEnemies(state, hero, [enemy], events)
                  break
                }
              }
            }
          }
          if (enemyInterrupted) break
          currentPt = nextPt
          walkedEnemyPath.push(nextPt)
          enemy.x = currentPt.x
          enemy.z = currentPt.z
          if (processPuzzleStepTriggers(state, enemy, currentPt, events)) {
            enemyInterrupted = true
            break
          }
        }
        if (walkedEnemyPath.length > 1) {
          events.walkedPaths[enemyId] = walkedEnemyPath
        }
        curX = currentPt.x
        curZ = currentPt.z
        if (enemyInterrupted || enemy.hp <= 0) return
      }
    }
  }

  const livingNow = party(state).filter((p) => p.hp > 0)
  livingNow.sort((a, b) => chebyshev(a, { x: curX, z: curZ }) - chebyshev(b, { x: curX, z: curZ }))
  const attackTarget = livingNow[0]
  if (attackTarget) {
    ab = pickBestEnemyAbility({ x: curX, z: curZ }, attackTarget)
  }

  const canCastSelf = ab.target === 'self'
  const inRange = attackTarget ? (canCastSelf || isWithinAbilityRange({ x: curX, z: curZ }, attackTarget, ab)) : false
  if (attackTarget && inRange) {
    const chosenTarget = canCastSelf ? enemy : attackTarget
    const targetPos = { x: chosenTarget.x, z: chosenTarget.z }
    const isSpellOrHeal = ab.kind === 'heal' || ab.kind === 'buff' || (ab.range || 1) > 1
    events.actionAnims.push({
      entityId: enemy.id,
      actionType: ab.kind === 'heal' ? 'heal' : isSpellOrHeal ? 'cast' : 'attack',
      targetX: targetPos.x,
      targetZ: targetPos.z,
    })
    addSfx(events, ab.kind === 'heal' ? 'SFX_HealChime' : isSpellOrHeal ? 'SFX_SpellCast' : 'SFX_SwordSwing')

    const affectedTargets = canCastSelf
      ? (ab.radius && ab.radius > 0 && ab.kind !== 'buff' && ab.kind !== 'heal'
        ? livingNow.filter((p) => chebyshev(enemy, p) <= (ab.radius || 0))
        : [enemy])
      : ab.radius && ab.radius > 0
        ? livingNow.filter((p) => chebyshev(targetPos, p) <= (ab.radius || 0))
        : [attackTarget]

    if (ab.uses) {
      if (!enemy.abilityUses) enemy.abilityUses = initialUses(enemy.abilities || [])
      const curUses = enemy.abilityUses[ab.id] !== undefined ? enemy.abilityUses[ab.id] : ab.uses
      enemy.abilityUses[ab.id] = Math.max(0, curUses - 1)
    }

    const outcome = resolveAbility(enemy, ab, affectedTargets, {
      others: Object.values(state.entities),
      scene: state.scene || undefined,
      combatantResources: state.combat?.combatantResources,
      center: targetPos,
    })
    applyOutcomeWithFeedback(state, enemy, ab, targetPos, affectedTargets, outcome, events)
  } else {
    pushCombatLog(state, events, `${enemy.name} advances into tactical position.`)
  }
}

function activateTurnLoop(state: GameState, startIdx: number, startRound: number, events: EventSink) {
  let targetIdx = startIdx
  let targetRound = startRound

  for (let iter = 0; iter < 24; iter++) {
    const aliveEnemies = Object.values(state.entities).filter((e) => e.faction === 'enemy' && e.hp > 0)
    if (aliveEnemies.length === 0) {
      state.combat.active = false
      pushCombatLog(state, events, 'Victory! All hostile creatures have been defeated.')
      grantPartyXp(state, 120, 'Chamber Cleared Encounter Bonus', events)
      return
    }

    const activeParty = party(state).filter((p) => p.hp > 0 || (p.deathSaves && !p.deathSaves.dead))
    if (activeParty.length === 0) {
      state.combat.active = false
      pushCombatLog(state, events, 'Defeat! The entire party has fallen in battle.')
      return
    }

    if (!state.combat.order.length) return
    let curIdx = targetIdx % state.combat.order.length
    let curRound = targetRound
    let livingActor: Entity | null = null

    for (let attempts = 0; attempts < state.combat.order.length; attempts++) {
      const candidateId = state.combat.order[curIdx]
      const candidate = state.entities[candidateId]
      if (candidate && (candidate.hp > 0 || (candidate.faction === 'party' && !candidate.deathSaves?.dead))) {
        livingActor = candidate
        break
      }
      curIdx = (curIdx + 1) % state.combat.order.length
      if (curIdx === 0) {
        curRound += 1
        for (const [cid, res] of Object.entries(state.combat.combatantResources || {})) {
          const cent = state.entities[cid]
          res.reactionAvailable = cent ? !hasCondition(cent, 'slowed') : true
        }
      }
    }

    if (!livingActor) return

    // Downed Party Member: 5e Death Saving Throw
    if (livingActor.faction === 'party' && livingActor.hp <= 0) {
      state.combat.round = curRound
      state.combat.turnIndex = curIdx
      const ds = livingActor.deathSaves || { successes: 0, failures: 0, stabilized: false, dead: false }
      if (ds.stabilized) {
        pushCombatLog(state, events, `${livingActor.name} is stabilized and unconscious (skipping turn).`)
        events.floatingTexts.push({ x: livingActor.x, z: livingActor.z, text: 'STABILIZED', color: '#38bdf8' })
      } else {
        const saveRes = resolveDeathSaveSafe(livingActor)
        livingActor.deathSaves = saveRes.newDeathSaves
        pushCombatLog(state, events, saveRes.summary, saveRes.roll)
        if (saveRes.revived) {
          livingActor.hp = 1
          livingActor.conditions = livingActor.conditions.filter((c) => c.id !== 'prone')
          events.floatingTexts.push({ x: livingActor.x, z: livingActor.z, text: 'NAT 20! REVIVED!', color: '#fbbf24' })
          // Continue to let revived hero take their turn!
        } else if (saveRes.dead) {
          events.floatingTexts.push({ x: livingActor.x, z: livingActor.z, text: 'PERISHED', color: '#ef4444' })
        } else if (saveRes.stabilized) {
          events.floatingTexts.push({ x: livingActor.x, z: livingActor.z, text: 'STABILIZED!', color: '#38bdf8' })
        } else {
          events.floatingTexts.push({
            x: livingActor.x,
            z: livingActor.z,
            text: saveRes.roll.success
              ? `DEATH SAVE (${saveRes.newDeathSaves.successes}/3)`
              : `SAVE FAIL (${saveRes.newDeathSaves.failures}/3)`,
            color: saveRes.roll.success ? '#10b981' : '#ef4444',
          })
        }
        if (!saveRes.revived) {
          targetIdx = curIdx + 1
          targetRound = curRound + (targetIdx >= state.combat.order.length ? 1 : 0)
          continue
        }
      }
      if (ds.stabilized) {
        targetIdx = curIdx + 1
        targetRound = curRound + (targetIdx >= state.combat.order.length ? 1 : 0)
        continue
      }
    }

    state.combat.round = curRound
    state.combat.turnIndex = curIdx
    if (!state.combat.combatantResources) state.combat.combatantResources = {}

    if (livingActor.faction === 'party') {
      const block = getActiveSharedBlock(state)
      for (const id of block) {
        const p = state.entities[id]
        if (p && p.hp > 0) {
          state.combat.combatantResources[id] = {
            actionAvailable: true,
            extraActionAvailable: hasCondition(p, 'hasted'),
            bonusAvailable: !hasCondition(p, 'slowed'),
            reactionAvailable: !hasCondition(p, 'slowed'),
            movementLeft: effectiveSpeed(p, curRound, aliveEnemies.length > 0),
            turnEnded: false,
          }
        }
      }

      for (const id of block) {
        const ent = state.entities[id]
        if (!ent || ent.hp <= 0) continue
        if (hasCondition(ent, 'burning')) {
          const burnDmg = Math.floor(Math.random() * 4) + 1
          applyEffect(state, { type: 'damage', targetId: ent.id, amount: burnDmg })
          pushCombatLog(state, events, `${ent.name} takes ${burnDmg} fire damage from Burning.`)
          events.floatingTexts.push({ x: ent.x, z: ent.z, text: `-${burnDmg} Fire`, color: '#f97316' })
        }
        if (ent.hp > 0 && hasCondition(ent, 'sanctified') && ent.hp < ent.maxHp) {
          applyEffect(state, { type: 'heal', targetId: ent.id, amount: 3 })
          pushCombatLog(state, events, `${ent.name} regenerates +3 HP from Sanctified aura.`)
          events.floatingTexts.push({ x: ent.x, z: ent.z, text: '+3 HP', color: '#34d399' })
        }
        if (ent.hp > 0 && hasCondition(ent, 'surprised')) {
          ent.conditions = ent.conditions.filter((c) => c.id !== 'surprised')
          state.combat.combatantResources[id].actionAvailable = false
          state.combat.combatantResources[id].extraActionAvailable = false
          state.combat.combatantResources[id].movementLeft = 0
          state.combat.combatantResources[id].turnEnded = true
          pushCombatLog(state, events, `${ent.name} is Surprised and cannot act this turn!`)
          events.floatingTexts.push({ x: ent.x, z: ent.z, text: 'SURPRISED', color: '#eab308' })
        }
        if (ent.hp > 0 && hasCondition(ent, 'stunned')) {
          ent.conditions = ent.conditions.filter((c) => c.id !== 'stunned')
          state.combat.combatantResources[id].actionAvailable = false
          state.combat.combatantResources[id].extraActionAvailable = false
          state.combat.combatantResources[id].movementLeft = 0
          state.combat.combatantResources[id].turnEnded = true
          pushCombatLog(state, events, `${ent.name} is Stunned and misses their turn!`)
          events.floatingTexts.push({ x: ent.x, z: ent.z, text: 'STUNNED', color: '#eab308' })
        }
        ent.conditions = ent.conditions
          .map((c) => ({ ...c, turns: c.turns > 0 ? c.turns - 1 : c.turns }))
          .filter((c) => c.turns !== 0)
      }

      const activeHero = block.map((id) => state.entities[id]).find((e) => e && e.hp > 0 && !state.combat.combatantResources?.[e.id]?.turnEnded)
      if (!activeHero) {
        const lastBlockIdx = block.reduce((acc, id) => Math.max(acc, state.combat.order.indexOf(id)), curIdx)
        targetIdx = lastBlockIdx + 1
        targetRound = curRound + (targetIdx >= state.combat.order.length ? 1 : 0)
        continue
      }

      events.selectedEntityId = activeHero.id
      syncTopLevelCombatResources(state, activeHero.id)
      state.combat.turnIndex = state.combat.order.indexOf(activeHero.id)
      const blockNames = block.map((id) => state.entities[id]?.name).filter(Boolean).join(' & ')
      pushCombatLog(state, events, block.length > 1 ? `Party Shared Turn: ${blockNames} (Round ${curRound})` : `Turn of ${activeHero.name} (Round ${curRound})`)
      return
    } else {
      // Enemy Turn
      const actorId = livingActor.id
      state.combat.combatantResources[actorId] = {
        actionAvailable: true,
        extraActionAvailable: hasCondition(livingActor, 'hasted'),
        bonusAvailable: !hasCondition(livingActor, 'slowed'),
        reactionAvailable: !hasCondition(livingActor, 'slowed'),
        movementLeft: effectiveSpeed(livingActor, curRound, true),
        turnEnded: false,
      }
      syncTopLevelCombatResources(state, actorId)

      let skipTurn = false
      if (hasCondition(livingActor, 'burning')) {
        const burnDmg = Math.floor(Math.random() * 4) + 1
        applyEffect(state, { type: 'damage', targetId: livingActor.id, amount: burnDmg })
        pushCombatLog(state, events, `${livingActor.name} takes ${burnDmg} fire damage from Burning.`)
        events.floatingTexts.push({ x: livingActor.x, z: livingActor.z, text: `-${burnDmg} Fire`, color: '#f97316' })
        if (livingActor.hp <= 0) {
          pushCombatLog(state, events, `${livingActor.name} succumbs to fire damage!`)
          processSlainEnemies(state, undefined, [livingActor], events)
          skipTurn = true
        }
      }
      if (!skipTurn && livingActor.hp > 0 && hasCondition(livingActor, 'sanctified') && livingActor.hp < livingActor.maxHp) {
        applyEffect(state, { type: 'heal', targetId: livingActor.id, amount: 3 })
        pushCombatLog(state, events, `${livingActor.name} regenerates +3 HP from Sanctified aura.`)
      }
      if (!skipTurn && hasCondition(livingActor, 'surprised')) {
        livingActor.conditions = livingActor.conditions.filter((c) => c.id !== 'surprised')
        pushCombatLog(state, events, `${livingActor.name} is Surprised and misses their turn!`)
        events.floatingTexts.push({ x: livingActor.x, z: livingActor.z, text: 'SURPRISED', color: '#eab308' })
        skipTurn = true
      }
      if (!skipTurn && hasCondition(livingActor, 'stunned')) {
        livingActor.conditions = livingActor.conditions.filter((c) => c.id !== 'stunned')
        pushCombatLog(state, events, `${livingActor.name} is Stunned and misses their turn!`)
        events.floatingTexts.push({ x: livingActor.x, z: livingActor.z, text: 'STUNNED', color: '#eab308' })
        skipTurn = true
      }
      livingActor.conditions = livingActor.conditions
        .map((c) => ({ ...c, turns: c.turns > 0 ? c.turns - 1 : c.turns }))
        .filter((c) => c.turns !== 0)

      if (!skipTurn) {
        pushCombatLog(state, events, `Turn of ${livingActor.name} (Round ${curRound})`)
        executeEnemyTurnSync(state, actorId, events)
      }

      targetIdx = curIdx + 1
      targetRound = curRound + (targetIdx >= state.combat.order.length ? 1 : 0)
    }
  }
}

function resolveDeathSaveSafe(actor: Entity) {
  return rollDeathSave(actor)
}

function startCombat(
  state: GameState,
  events: EventSink,
  firstAttackerId?: string,
  actionCostSpent?: 'action' | 'bonus' | 'reaction',
  spotterInfo?: { enemyName: string; heroName: string },
  options?: { allowProvocationFallback?: boolean }
) {
  const partyMembers = party(state).filter((p) => p.hp > 0)
  let enemies = hostiles(state).filter((e) => e.hp > 0)

  if (enemies.length === 0 && options?.allowProvocationFallback) {
    const lastPlayerMsg = [...state.log].reverse().find((l) => l.kind === 'player')?.text || ''
    const lastDmMsg = [...state.log].reverse().find((l) => l.kind === 'dm')?.text || ''
    const provokedNpc = detectProvokedExistingNpc(
      { kind: 'action', message: lastPlayerMsg, actorId: state.leaderId, state },
      lastDmMsg
    )
    if (provokedNpc && state.entities[provokedNpc.id]) {
      const targetNpc = state.entities[provokedNpc.id]
      targetNpc.faction = 'enemy'
      targetNpc.disposition = 'hostile'
      targetNpc.isNpc = true
      if (state.scene?.npcs) {
        const scNpc = state.scene.npcs.find((n) => n.id === targetNpc.id)
        if (scNpc) scNpc.disposition = 'hostile'
      }
      pushCombatLog(state, events, `Aggression! ${targetNpc.name} turns hostile and joins the battle!`)
      events.floatingTexts.push({ x: targetNpc.x, z: targetNpc.z, text: 'HOSTILE!', color: '#ef4444' })
      enemies = [targetNpc]
    }
  }

  if (enemies.length === 0) {
    state.combat.active = false
    pushSystemLog(state, events, 'No hostile enemies are currently present to engage in combat.')
    return
  }

  const combatants = [...partyMembers, ...enemies]
  if (combatants.length === 0) return

  const rolls: { id: string; roll: number; name: string }[] = []
  for (const m of combatants) {
    const init = rollCheck(m, 'agility', 10, 'Initiative')
    const bonus = (m.id === firstAttackerId ? 999 : 0) + initiativeBonus(m)
    rolls.push({ id: m.id, roll: (init.dice[0] ?? 10) + bonus, name: m.name })
  }
  rolls.sort((a, b) => b.roll - a.roll)
  const order = rolls.map((r) => r.id)

  const combatantResources: NonNullable<GameState['combat']['combatantResources']> = {}
  for (const c of combatants) {
    const isAttacker = c.id === firstAttackerId
    combatantResources[c.id] = {
      actionAvailable: isAttacker && actionCostSpent === 'action' ? false : true,
      extraActionAvailable: hasCondition(c, 'hasted'),
      bonusAvailable: isAttacker && actionCostSpent === 'bonus' ? false : !hasCondition(c, 'slowed'),
      reactionAvailable: isAttacker && actionCostSpent === 'reaction' ? false : !hasCondition(c, 'slowed'),
      movementLeft: effectiveSpeed(c, 1, enemies.length > 0),
      turnEnded: false,
    }
  }

  state.combat = {
    active: true,
    round: 1,
    order,
    turnIndex: 0,
    actionAvailable: combatantResources[order[0]]?.actionAvailable ?? true,
    bonusAvailable: combatantResources[order[0]]?.bonusAvailable ?? true,
    reactionAvailable: combatantResources[order[0]]?.reactionAvailable ?? true,
    movementLeft: combatantResources[order[0]]?.movementLeft ?? 6,
    combatantResources,
  }
  lockSceneLogChoices(state, state.scene?.id)

  const encRating = calculateEncounterRating(partyMembers, enemies)
  const alertText = spotterInfo
    ? `Hostile Spotted You! ${spotterInfo.enemyName} caught sight of ${spotterInfo.heroName}! Threat: ${encRating.difficultyLabel.toUpperCase()} (${encRating.encounterCr}, +${encRating.rawXp} XP).`
    : `Initiative Rolled! Threat: ${encRating.difficultyLabel.toUpperCase()} (${encRating.encounterCr}, +${encRating.rawXp} XP). Order: ${order.map((id) => state.entities[id]?.name).join(' -> ')}`
  pushCombatLog(state, events, alertText)
  events.combatAlert = `${encRating.difficultyLabel.toUpperCase()} ENCOUNTER · ${encRating.encounterCr} (+${encRating.rawXp} XP)`
  addSfx(events, 'SFX_SwordSwing')

  // If firstAttackerId acted and spent their primary action, keep it spent during initial turn setup
  activateTurnLoop(state, 0, 1, events)
  if (firstAttackerId && actionCostSpent && state.combat.active && state.combat.combatantResources?.[firstAttackerId]) {
    consumeCombatResource(state.combat.combatantResources[firstAttackerId], actionCostSpent)
    syncTopLevelCombatResources(state, firstAttackerId)
  }
}

function resolveHeroAbility(actor: Entity, requestedAbilityId?: string): Ability {
  if (requestedAbilityId && requestedAbilityId !== 'basic_attack' && ABILITIES[requestedAbilityId]) {
    return ABILITIES[requestedAbilityId]
  }
  const normalized = (requestedAbilityId || '').toLowerCase().trim()
  if (normalized && normalized !== 'basic_attack') {
    const match = Object.values(ABILITIES).find(
      (a) => a.id.toLowerCase() === normalized || a.name.toLowerCase() === normalized
    )
    if (match) return match
  }
  for (const abId of actor.abilities || []) {
    const ab = ABILITIES[abId]
    if (ab && ab.kind === 'attack' && ab.target === 'enemy') return ab
  }
  return ABILITIES['cleaving_strike'] || ABILITIES['longsword'] || Object.values(ABILITIES)[0]
}

function moveActorWithPath(
  state: GameState,
  actor: Entity,
  dest: GridPoint,
  events: EventSink,
  opts: { allowCombatAutoAdvance?: boolean; maxStepsOverride?: number } = {}
): { moved: boolean; interrupted: boolean; spotterInfo?: { enemyName: string; heroName: string } } {
  if (!state.scene) return { moved: false, interrupted: false }
  if (actor.x === dest.x && actor.z === dest.z) return { moved: true, interrupted: false }

  const grid = buildGrid(state.scene, { entities: Object.values(state.entities), ignore: [actor.id] })
  const startPos: GridPoint = { x: actor.x, z: actor.z }

  if (!state.combat.active) {
    const field = flood(grid, startPos, 100)
    const path = pathTo(grid, field, dest)
    if (!path || path.length === 0) {
      pushSystemLog(state, events, `No walkable path to (${dest.x}, ${dest.z}).`)
      return { moved: false, interrupted: false }
    }
    addSfx(events, 'SFX_Footstep')

    const enemies = hostiles(state)
    const isHidden = hasCondition(actor, 'hidden')
    const detectionRadius = isHidden ? 3.5 : 8.0
    let spottedStep = -1
    let spotterEnemy: Entity | null = null
    for (let i = 0; i < path.length; i++) {
      const pt = path[i]
      for (const en of enemies) {
        if (en.hp <= 0) continue
        if (Math.hypot(en.x - pt.x, en.z - pt.z) <= detectionRadius && lineOfSight(grid, { x: en.x, z: en.z }, pt)) {
          spottedStep = i
          spotterEnemy = en
          break
        }
      }
      if (spotterEnemy) break
    }

    if (spotterEnemy) {
      const truncated = path.slice(0, spottedStep + 1)
      const finalPt = truncated.length > 0 ? truncated[truncated.length - 1] : startPos
      actor.x = finalPt.x
      actor.z = finalPt.z
      events.walkedPaths[actor.id] = [startPos, ...truncated]
      events.floatingTexts.push({ x: spotterEnemy.x, z: spotterEnemy.z, text: 'ALERT!', color: '#ef4444' })
      moveFollowersBehind(state, actor, [startPos, ...truncated], finalPt, events)
      return {
        moved: true,
        interrupted: true,
        spotterInfo: { enemyName: spotterEnemy.name, heroName: actor.name },
      }
    }

    let finalPt = path[path.length - 1]
    const walkedExplore: GridPoint[] = [startPos]
    for (const stepPt of path) {
      walkedExplore.push(stepPt)
      actor.x = stepPt.x
      actor.z = stepPt.z
      if (processPuzzleStepTriggers(state, actor, stepPt, events)) {
        finalPt = stepPt
        break
      }
    }
    events.walkedPaths[actor.id] = walkedExplore
    moveFollowersBehind(state, actor, walkedExplore, finalPt, events)

    const surf = state.scene.surfaces?.find((s) => s.x === finalPt.x && s.z === finalPt.z)
    if (surf) {
      const outcome = resolveSurfaceEffect(actor, surf.type)
      applyOutcomeWithFeedback(state, actor, ABILITIES['cleaving_strike'], finalPt, [actor], outcome, events)
    }
    return { moved: true, interrupted: false }
  }

  // Combat movement
  if (!isEntityInActiveBlock(state, actor.id)) {
    pushSystemLog(state, events, `Wait for ${actor.name}'s turn in initiative to move!`)
    return { moved: false, interrupted: false }
  }
  const res = ensureCombatantResource(state, actor)
  if (res.turnEnded) {
    pushSystemLog(state, events, `${actor.name}'s turn has already ended!`)
    return { moved: false, interrupted: false }
  }
  const budget = opts.maxStepsOverride ?? res.movementLeft
  if (budget <= 0) {
    pushSystemLog(state, events, `${actor.name} has exhausted movement for this turn. Click End Turn to pass.`)
    return { moved: false, interrupted: false }
  }

  const field = flood(grid, startPos, budget)
  const path = pathTo(grid, field, dest)
  if (!path || path.length === 0) {
    pushSystemLog(state, events, `Target (${dest.x}, ${dest.z}) is unreachable with ${budget * 5} ft movement remaining.`)
    return { moved: false, interrupted: false }
  }

  addSfx(events, 'SFX_Footstep')
  let currentPt = { ...startPos }
  const walkedCombat: GridPoint[] = [{ ...startPos }]
  let stepsTaken = 0
  let interrupted = false

  for (const nextPt of path) {
    if (canProvokeOpportunityAttack(actor)) {
      const livingFoes = Object.values(state.entities).filter((e) => areEntitiesHostile(e, actor) && e.hp > 0)
      for (const foe of livingFoes) {
        const foeRes = ensureCombatantResource(state, foe)
        if (isLeavingMeleeReach(foe, currentPt, nextPt) && canReactorOpportunityAttack(foe, foeRes)) {
          foeRes.reactionAvailable = false
          const oppRes = resolveOpportunityAttack(foe, actor, { scene: state.scene || undefined })
          for (const fx of oppRes.outcome.effects) {
            applyEffect(state, fx)
            if (fx.type === 'damage') {
              events.actionAnims.push({ entityId: foe.id, actionType: 'attack', targetX: currentPt.x, targetZ: currentPt.z })
              events.actionAnims.push({ entityId: actor.id, actionType: actor.hp <= 0 ? 'death' : 'hit', targetX: foe.x, targetZ: foe.z })
              events.floatingTexts.push({ x: currentPt.x, z: currentPt.z, text: `OPP ATK -${fx.amount}`, color: '#ef4444' })
              addSfx(events, 'SFX_SwordSwing')
            }
          }
          for (const l of oppRes.outcome.lines) pushCombatLog(state, events, l, oppRes.outcome.rolls[0])
          if (oppRes.moverFell) {
            interrupted = true
            events.floatingTexts.push({ x: currentPt.x, z: currentPt.z, text: 'DOWNED!', color: '#ef4444' })
            pushCombatLog(state, events, `Movement Interrupted! ${actor.name} collapses at (${currentPt.x}, ${currentPt.z})!`)
            break
          }
        }
      }
    }
    if (interrupted) break
    currentPt = nextPt
    walkedCombat.push(nextPt)
    stepsTaken++
    actor.x = currentPt.x
    actor.z = currentPt.z
    if (processPuzzleStepTriggers(state, actor, currentPt, events)) {
      interrupted = true
      break
    }
  }
  if (walkedCombat.length > 1) {
    events.walkedPaths[actor.id] = walkedCombat
  }

  res.movementLeft = interrupted ? 0 : Math.max(0, res.movementLeft - stepsTaken)
  syncTopLevelCombatResources(state, actor.id)

  if (!interrupted) {
    const surf = state.scene.surfaces?.find((s) => s.x === actor.x && s.z === actor.z)
    if (surf) {
      const outcome = resolveSurfaceEffect(actor, surf.type)
      applyOutcomeWithFeedback(state, actor, ABILITIES['cleaving_strike'], { x: actor.x, z: actor.z }, [actor], outcome, events)
    }
  }

  return { moved: true, interrupted }
}

function moveFollowersBehind(
  state: GameState,
  leader: Entity,
  walkedPath: GridPoint[],
  finalPoint: GridPoint,
  events: EventSink
) {
  if (!state.scene) return
  const followers = getGroupFollowers(state, leader.id)
  if (followers.length === 0) return

  const compGrid = buildGrid(state.scene, {
    entities: Object.values(state.entities),
    ignore: followers.map((f) => f.id),
  })
  const taken = new Set<number>()
  taken.add(idx(compGrid, finalPoint.x, finalPoint.z))
  for (const ent of Object.values(state.entities)) {
    if (ent.id !== leader.id && !followers.some((f) => f.id === ent.id) && ent.hp > 0) {
      taken.add(idx(compGrid, ent.x, ent.z))
    }
  }

  followers.forEach((comp, fIdx) => {
    const compStart = { x: comp.x, z: comp.z }
    let compTarget: GridPoint | null = null
    const trailStep = walkedPath.length - 2 - fIdx
    if (trailStep >= 0 && trailStep < walkedPath.length) {
      const cand = walkedPath[trailStep]
      if (isWalkable(compGrid, cand.x, cand.z) && !taken.has(idx(compGrid, cand.x, cand.z))) {
        compTarget = cand
      }
    }
    if (!compTarget) compTarget = nearestFree(compGrid, finalPoint.x, finalPoint.z, taken)
    if (!compTarget) compTarget = compStart
    taken.add(idx(compGrid, compTarget.x, compTarget.z))

    if (Math.hypot(compStart.x - compTarget.x, compStart.z - compTarget.z) > 1.0) {
      const compField = flood(compGrid, compStart)
      let compPath = pathTo(compGrid, compField, compTarget)
      if (!compPath || compPath.length === 0) {
        const adj = adjacentReachable(compGrid, compField, compTarget, 2)
        if (adj.length > 0) compPath = pathTo(compGrid, compField, adj[0])
      }
      if (compPath && compPath.length > 0) {
        events.walkedPaths[comp.id] = [compStart, ...compPath]
        const compFinal = compPath[compPath.length - 1]
        comp.x = compFinal.x
        comp.z = compFinal.z
        processPuzzleStepTriggers(state, comp, compFinal, events)
      }
    }
  })
}

function executeAbilityAction(
  state: GameState,
  actorId: string | undefined,
  abilityId: string | undefined,
  targetId: string | undefined,
  targetX: number | undefined,
  targetZ: number | undefined,
  events: EventSink
) {
  const actor = currentActor(state, actorId)
  if (!actor || actor.faction !== 'party') {
    pushSystemLog(state, events, 'No active party hero selected.')
    return
  }
  if (actor.hp <= 0) {
    pushSystemLog(state, events, `${actor.name} is Downed & Incapacitated!`)
    return
  }

  const ab = resolveHeroAbility(actor, abilityId)
  if (ab.cost === 'reaction') {
    pushSystemLog(state, events, `${ab.name} is a Reaction ability that triggers automatically when provoked.`)
    return
  }
  if (ab.uses !== undefined) {
    const curUses = actor.abilityUses?.[ab.id] !== undefined ? actor.abilityUses[ab.id] : ab.uses
    if (curUses <= 0) {
      const recharge = ab.recharge === 'short_rest' ? 'Short Rest' : 'Long Rest'
      pushSystemLog(state, events, `${actor.name} has no uses of ${ab.name} left! Requires a ${recharge}.`)
      return
    }
  }

  if (state.combat.active) {
    if (!isEntityInActiveBlock(state, actor.id)) {
      pushSystemLog(state, events, `It is not ${actor.name}'s turn in initiative!`)
      return
    }
    const res = ensureCombatantResource(state, actor)
    if (res.turnEnded) {
      pushSystemLog(state, events, `${actor.name}'s turn has already ended!`)
      return
    }
    if (ab.cost === 'action' && !res.actionAvailable && !res.extraActionAvailable) {
      pushSystemLog(state, events, `${actor.name} has already spent their Action this turn! Click End Turn to pass.`)
      return
    }
    if (ab.cost === 'bonus' && !res.bonusAvailable) {
      pushSystemLog(state, events, `${actor.name} has already spent their Bonus Action this turn!`)
      return
    }
  }

  // Dash utility
  if (ab.id === 'dash') {
    if (state.combat.active) {
      const res = ensureCombatantResource(state, actor)
      consumeCombatResource(res, 'action')
      res.movementLeft += actor.speed || 6
      syncTopLevelCombatResources(state, actor.id)
    }
    events.actionAnims.push({ entityId: actor.id, actionType: 'cast', targetX: actor.x, targetZ: actor.z })
    events.floatingTexts.push({ x: actor.x, z: actor.z, text: 'DASH!', color: '#38bdf8' })
    pushCombatLog(state, events, `${actor.name} uses Dash, doubling movement this turn!`)
    addSfx(events, 'SFX_SpellCast')
    return
  }

  // Tile-targeted movement abilities (Jump, Fey Step, Shadow Step)
  if (isTileMovementAbility(ab) && targetX !== undefined && targetZ !== undefined) {
    const dest = { x: targetX, z: targetZ }
    const destCheck = validateTileMovementDestination(actor, dest, ab, state.scene, Object.values(state.entities))
    if (!destCheck.ok) {
      pushSystemLog(state, events, destCheck.message || `Destination (${targetX}, ${targetZ}) is invalid for ${ab.name}.`)
      return
    }
    actor.x = dest.x
    actor.z = dest.z
    if (ab.applies) applyEffect(state, { type: 'condition', targetId: actor.id, condition: { ...ab.applies } })
    if (ab.uses) {
      if (!actor.abilityUses) actor.abilityUses = initialUses(actor.abilities || [])
      actor.abilityUses[ab.id] = Math.max(0, (actor.abilityUses[ab.id] ?? ab.uses) - 1)
    }
    if (state.combat.active) {
      const res = ensureCombatantResource(state, actor)
      consumeCombatResource(res, ab.cost)
      if (ab.id === 'jump') res.movementLeft = Math.max(0, res.movementLeft - 2)
      syncTopLevelCombatResources(state, actor.id)
    }
    events.actionAnims.push({ entityId: actor.id, actionType: 'cast', targetX: dest.x, targetZ: dest.z })
    events.floatingTexts.push({ x: dest.x, z: dest.z, text: ab.name.toUpperCase(), color: '#38bdf8' })
    pushCombatLog(state, events, `${actor.name} uses ${ab.name} to reach (${dest.x}, ${dest.z})!`)
    processPuzzleStepTriggers(state, actor, dest, events)
    addSfx(events, 'SFX_SpellCast')
    return
  }

  // Resolve target entity
  let target: Entity | undefined = targetId ? state.entities[targetId] : undefined
  if (!target && (ab.target === 'self' || ab.kind === 'heal' || ab.kind === 'buff')) {
    target = actor
  }
  if (!target && (ab.target === 'enemy' || ab.kind === 'attack')) {
    const foes = hostiles(state).filter((e) => e.hp > 0)
    foes.sort((a, b) => chebyshev(a, actor) - chebyshev(b, actor))
    target = foes[0]
  }
  if (!target && targetX !== undefined && targetZ !== undefined && ab.radius && ab.radius > 0) {
    target = {
      ...actor,
      id: '__ground_tile__',
      name: `Ground (${targetX}, ${targetZ})`,
      faction: ab.kind === 'heal' || ab.kind === 'buff' ? 'party' : 'enemy',
      disposition: ab.kind === 'heal' || ab.kind === 'buff' ? 'friendly' : 'hostile',
      x: targetX,
      z: targetZ,
    }
  }

  if (!target) {
    pushSystemLog(state, events, `No valid target found for ${ab.name}.`)
    return
  }

  // Provoking neutral NPC turns them hostile
  if ((ab.target === 'enemy' || ab.kind === 'attack') && target.faction === 'npc' && target.id !== '__ground_tile__') {
    target.faction = 'enemy'
    target.disposition = 'hostile'
    target.isNpc = true
    if (state.scene?.npcs) {
      const scNpc = state.scene.npcs.find((n) => n.id === target!.id)
      if (scNpc) scNpc.disposition = 'hostile'
    }
    pushCombatLog(state, events, `Aggression! ${actor.name} attacks ${target.name} — ${target.name} turns hostile!`)
    events.floatingTexts.push({ x: target.x, z: target.z, text: 'HOSTILE!', color: '#ef4444' })
    if (state.combat.active && !state.combat.order.includes(target.id)) {
      state.combat.order.push(target.id)
      ensureCombatantResource(state, target)
    }
  }

  // Auto-approach target if melee/ability is out of range!
  const targetPos = { x: target.x, z: target.z }
  if (ab.target !== 'self' && target.id !== actor.id && !isWithinAbilityRange(actor, targetPos, ab)) {
    if (!state.scene) {
      pushSystemLog(state, events, `${target.name} is out of range!`)
      return
    }
    const maxR = Math.max(1, ab.range || 1)
    const grid = buildGrid(state.scene, { entities: Object.values(state.entities), ignore: [actor.id] })
    const field = flood(grid, { x: actor.x, z: actor.z }, 100)
    const reachableAdj = adjacentReachable(grid, field, targetPos, maxR)
    if (reachableAdj.length === 0) {
      pushSystemLog(state, events, `${actor.name} cannot reach ${target.name} through obstacles.`)
      return
    }
    const approachDest = reachableAdj[0]
    const approachPath = pathTo(grid, field, approachDest)
    const neededSteps = approachPath ? approachPath.length : 999
    if (state.combat.active) {
      const availMove = state.combat.combatantResources?.[actor.id]?.movementLeft ?? 0
      if (availMove < neededSteps) {
        pushSystemLog(
          state,
          events,
          `Out of range (${chebyshev(actor, targetPos) * 5} ft > ${maxR * 5} ft). Needed ${neededSteps * 5} ft movement, have ${availMove * 5} ft!`
        )
        return
      }
    }
    const moveRes = moveActorWithPath(state, actor, approachDest, events, { allowCombatAutoAdvance: true })
    if (!moveRes.moved || moveRes.interrupted || actor.hp <= 0) {
      if (moveRes.spotterInfo && !state.combat.active) {
        startCombat(state, events, undefined, undefined, moveRes.spotterInfo)
      }
      return
    }
  }

  // Line of sight / terrain check for attacks
  if ((target.faction === 'enemy' || target.faction === 'npc') && target.id !== actor.id) {
    const isMelee = (ab.range || 1) <= 1
    const terrainMod = checkAttackTerrain(actor, target, state.scene || undefined, isMelee)
    if (terrainMod.blocked) {
      events.floatingTexts.push({ x: target.x, z: target.z, text: 'BLOCKED!', color: '#ef4444' })
      pushSystemLog(state, events, `Line of sight blocked! Cannot hit ${target.name} through solid walls.`)
      return
    }
  }

  const isSpellOrHeal = ab.kind === 'heal' || ab.kind === 'buff' || (ab.range || 1) > 1
  events.actionAnims.push({
    entityId: actor.id,
    actionType: ab.kind === 'heal' ? 'heal' : isSpellOrHeal ? 'cast' : 'attack',
    targetX: target.x,
    targetZ: target.z,
  })
  addSfx(events, ab.kind === 'heal' ? 'SFX_HealChime' : isSpellOrHeal ? 'SFX_SpellCast' : 'SFX_SwordSwing')

  const wasInCombat = state.combat.active
  const aoeTargets = gatherAoETargets(state, actor, ab, target)
  const outcome = resolveAbility(actor, ab, aoeTargets, {
    others: Object.values(state.entities),
    scene: state.scene || undefined,
    combatantResources: state.combat?.combatantResources,
    center: { x: target.x, z: target.z },
  })

  applyOutcomeWithFeedback(state, actor, ab, { x: target.x, z: target.z }, aoeTargets, outcome, events)
  runEnvironmentalAbility(state, actor, ab, { x: target.x, z: target.z }, events)

  if (ab.uses) {
    if (!actor.abilityUses) actor.abilityUses = initialUses(actor.abilities || [])
    actor.abilityUses[ab.id] = Math.max(0, (actor.abilityUses[ab.id] ?? ab.uses) - 1)
  }

  if (wasInCombat && state.combat.active) {
    const res = ensureCombatantResource(state, actor)
    consumeCombatResource(res, ab.cost)
    syncTopLevelCombatResources(state, actor.id)
  }

  processSlainEnemies(state, actor, aoeTargets, events)

  const aliveEnemies = Object.values(state.entities).filter(
    (e) => (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile')) && e.hp > 0
  )

  if (!wasInCombat && (target.faction === 'enemy' || target.disposition === 'hostile')) {
    if (aliveEnemies.length === 0) {
      pushCombatLog(state, events, `Silent Ambush! ${target.name} was eliminated before the chamber was alerted.`)
      return
    }
    for (const en of aliveEnemies) {
      if (en.id !== target.id && !hasCondition(en, 'surprised') && !en.feats?.includes('alert')) {
        en.conditions.push({ id: 'surprised', name: 'Surprised', turns: 1 })
        events.floatingTexts.push({ x: en.x, z: en.z, text: 'SURPRISED!', color: '#eab308' })
      }
    }
    pushCombatLog(state, events, 'Ambush Strike! Surviving enemies are Surprised and will skip their first turn!')
    startCombat(state, events, actor.id, ab.cost)
    return
  }

  if (state.combat.active && aliveEnemies.length === 0) {
    state.combat.active = false
    pushCombatLog(state, events, 'Victory! All enemies in the chamber have fallen.')
    grantPartyXp(state, 120, 'Chamber Cleared Encounter Bonus', events)
  }
}

export function extractChoicesFromNarration(narration?: string): string[] {
  if (!narration) return []
  const out: string[] = []
  const lines = narration.split('\n')
  for (const line of lines) {
    const trimmed = line.trim()
    const m = trimmed.match(/^(?:[-*]|\d+\.)\s+\*\*\[([^\]]+)\]\*\*\s*(.+)$/) || trimmed.match(/^(?:[-*]|\d+\.)\s+\[([^\]]+)\]\s*(.+)$/)
    if (m) {
      const tag = m[1].trim()
      const desc = m[2].replace(/[*_]/g, '').trim()
      const full = `[${tag}] ${desc}`
      if (full.length > 4 && out.length < 4) out.push(full)
    }
  }
  return out
}

export function applyDMResponseToState(
  rawState: GameState | undefined,
  dmResp: DMResponse,
  reqMeta: { kind?: DMRequest['kind']; message?: string; actorId?: string },
  extraEvents?: EventSink
): UEEngineResponse {
  const state = clone(rawState && rawState.scene ? rawState : createStarterGameState())
  const events = extraEvents || makeEventSink()

  if (dmResp.rolls && dmResp.rolls.length > 0) {
    for (const r of dmResp.rolls) {
      const d20 = r.dice?.[0] ?? r.total
      const mod = r.modifier || 0
      const modStr = mod >= 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`
      const text = `Roll ${r.label}: ${d20} ${modStr} = ${r.total} vs DC ${r.dc} (${r.success ? 'Success' : 'Failure'})`
      state.log.push(makeLog('roll', text, { speaker: 'Dungeon Master', roll: r, ...sceneLogMeta(state) }))
      events.rolls.push(r)
      if (r.critical) {
        state.inspiration = Math.min(4, (state.inspiration ?? 1) + 1)
        pushSystemLog(state, events, `Heroic Inspiration Gained! Critical success (${state.inspiration}/4).`)
      }
    }
  }

  let cleanNarration = ''
  const effectsListRaw: any[] = Array.isArray(dmResp.effects) ? [...dmResp.effects] : []

  if (dmResp.narration) {
    const sanitized = extractJsonAndSanitizeNarration(dmResp.narration)
    cleanNarration = sanitized.cleanText || dmResp.narration

    if (!effectsListRaw.some((e) => e.type === 'award_xp')) {
      const xpCall = sanitized.extractedCalls.find((c) => c.name === 'award_xp')
      const xpAmt =
        (xpCall ? Number(xpCall.args?.amount) || 0 : 0) ||
        detectXpFromNarration(dmResp.narration) ||
        detectXpFromNarration(cleanNarration)
      if (xpAmt > 0) effectsListRaw.push({ type: 'award_xp', amount: xpAmt })
    }

    if (!effectsListRaw.some((e) => e.type === 'recruit_npc')) {
      const recruitFx = detectRecruitmentFromNarration(cleanNarration, {
        kind: reqMeta.kind || 'action',
        message: reqMeta.message || '',
        actorId: reqMeta.actorId || state.leaderId,
        state,
      })
      if (recruitFx) effectsListRaw.push(recruitFx)
    }

    if (!effectsListRaw.some((e) => e.type === 'damage')) {
      for (const td of detectCombatDamageFromText(dmResp.narration, state)) {
        if (!effectsListRaw.some((e) => e.type === 'damage' && e.targetId === td.targetId)) {
          effectsListRaw.push({
            type: 'damage',
            targetId: td.targetId,
            amount: td.amount,
            damageType: td.damageType,
          })
        }
      }
    }
  }

  let pendingStartCombat: { fromDm?: boolean; spotterInfo?: { enemyName: string; heroName: string } } | null = null

  const applySingle = (fx: any) => {
    if (!fx || typeof fx !== 'object') return
    if (fx.type === 'start_combat') {
      if (!state.combat.active || (state.combat.order || []).length === 0) {
        pendingStartCombat = { fromDm: true }
      }
      return
    }
    const prevIds = fx.type === 'spawn_npc' || fx.type === 'spawn_enemy' ? new Set(Object.keys(state.entities)) : null
    const fxLines = applyEffect(state, fx)
    if (fx.type === 'spawn_npc' || fx.type === 'spawn_enemy') {
      const added = prevIds ? Object.values(state.entities).filter((e) => !prevIds.has(e.id)) : []
      for (const ent of added) {
        events.floatingTexts.push({ x: ent.x, z: ent.z, text: ent.name, color: ent.faction === 'enemy' ? '#ef4444' : '#10b981' })
      }
    } else if (fx.type === 'damage') {
      const t = findEntity(state, fx.targetId) || state.entities[fx.targetId]
      if (t) {
        events.floatingTexts.push({ x: t.x, z: t.z, text: `-${fx.amount}`, color: '#ef4444' })
        addSfx(events, 'SFX_HitImpact')
      }
      for (const l of fxLines) pushSystemLog(state, events, l)
    } else if (fx.type === 'heal') {
      const t = findEntity(state, fx.targetId) || state.entities[fx.targetId]
      if (t) {
        events.floatingTexts.push({ x: t.x, z: t.z, text: `+${fx.amount} HP`, color: '#2ecc71' })
        addSfx(events, 'SFX_HealChime')
      }
      for (const l of fxLines) pushSystemLog(state, events, l)
    } else if (fx.type === 'award_xp') {
      grantPartyXp(state, Number(fx.amount) || 0, 'Dungeon Master Reward', events)
    } else if (fx.type === 'give_gold') {
      const leader = state.entities[state.leaderId]
      if (leader) events.floatingTexts.push({ x: leader.x, z: leader.z, text: `+${fx.amount} gp`, color: '#fbbf24' })
      for (const l of fxLines) pushSystemLog(state, events, l)
    } else if (fx.type === 'end_combat') {
      pendingStartCombat = null
      state.combat.active = false
    } else if (fx.type === 'new_scene') {
      pendingStartCombat = null
    } else {
      for (const l of fxLines) pushSystemLog(state, events, l)
    }
  }

  let keptNewScene = false
  const filteredEffects = effectsListRaw.filter((fx) => {
    if (fx?.type === 'new_scene') {
      if (keptNewScene) return false
      keptNewScene = true
      return true
    }
    return true
  })

  const lastNewSceneIdx = filteredEffects.reduce((acc, fx, i) => (fx?.type === 'new_scene' ? i : acc), -1)
  if (lastNewSceneIdx >= 0) {
    for (const fx of orderEffectsForExecution(filteredEffects.slice(0, lastNewSceneIdx + 1))) applySingle(fx)
    if (cleanNarration.trim()) {
      lockSceneLogChoices(state, state.scene?.id)
      state.log.push(makeLog('dm', cleanNarration, { speaker: 'Dungeon Master', xpApplied: true, ...sceneLogMeta(state) }))
    }
    for (const fx of orderEffectsForExecution(filteredEffects.slice(lastNewSceneIdx + 1))) applySingle(fx)
  } else {
    if (cleanNarration.trim()) {
      lockSceneLogChoices(state, state.scene?.id)
      state.log.push(makeLog('dm', cleanNarration, { speaker: 'Dungeon Master', xpApplied: true, ...sceneLogMeta(state) }))
    }
    for (const fx of orderEffectsForExecution(filteredEffects)) applySingle(fx)
  }

  if (state.combat.active && hostiles(state).length === 0) {
    state.combat.active = false
    pushCombatLog(state, events, 'Victory! All hostile creatures have been defeated.')
  }

  if (!state.combat.active && !pendingStartCombat && state.scene && !state.scene.isCamp) {
    const livingEnemies = hostiles(state)
    const heroes = party(state)
    const g = buildGrid(state.scene, { entities: Object.values(state.entities) })
    for (const en of livingEnemies) {
      if (en.hp <= 0) continue
      for (const h of heroes) {
        if (h.hp <= 0) continue
        const dist = Math.hypot(en.x - h.x, en.z - h.z)
        const detRad = hasCondition(h, 'hidden') ? 3.5 : 8.0
        if (dist <= detRad && lineOfSight(g, { x: en.x, z: en.z }, { x: h.x, z: h.z })) {
          events.floatingTexts.push({ x: en.x, z: en.z, text: 'ALERT!', color: '#ef4444' })
          pendingStartCombat = { spotterInfo: { enemyName: en.name, heroName: h.name } }
          break
        }
      }
      if (pendingStartCombat) break
    }
  }

  if (!dmResp.error) {
    state.pendingWorldEvents = []
  }

  tagLogsWithCurrentScene(state)
  updateZoneSummary(state, state.scene)

  if (pendingStartCombat) {
    startCombat(state, events, undefined, undefined, pendingStartCombat.spotterInfo, {
      allowProvocationFallback: Boolean(pendingStartCombat.fromDm),
    })
  }

  const levelUpReadyIds = party(state).filter((m) => canEntityLevelUp(m)).map((m) => m.id)

  return {
    ok: !dmResp.error,
    state,
    narration: cleanNarration || (dmResp.error ? `AI DM Notice: ${dmResp.error}` : ''),
    systemMessages: events.systemMessages,
    combatLines: events.combatLines,
    choices: extractChoicesFromNarration(cleanNarration),
    rolls: events.rolls,
    floatingTexts: events.floatingTexts,
    actionAnims: events.actionAnims,
    sfxCues: events.sfxCues,
    selectedEntityId: events.selectedEntityId,
    combatAlert: events.combatAlert,
    xpGained: events.xpGained > 0 ? events.xpGained : undefined,
    levelUpReadyIds,
    error: dmResp.error,
  }
}

export interface UEActionPayload {
  action: string
  state?: GameState
  actorId?: string
  targetId?: string
  targetX?: number
  targetZ?: number
  abilityId?: string
  itemName?: string
  interactableId?: string
  interactMode?: 'lockpick' | 'disarm' | 'loot' | 'fire_ballista' | 'inspect'
  skill?: string
  actionTemplate?: string
  destination?: 'camp' | 'previous_scene'
  rollModifier?: number
  rollDc?: number
  rollLabel?: string
  rollKind?: string
  choices?: any
  slot?: string
  memberId?: string
  campId?: string
  exitId?: string
  label?: string
  leadsTo?: string
  group?: string
}

function returnPartyFromCamp(state: GameState, events: EventSink): string {
  const targetScene =
    (state.preCampSceneId && state.scenes?.[state.preCampSceneId]) ||
    Object.values(state.scenes || {}).find((s) => !s.isCamp)
  if (!targetScene) {
    pushSystemLog(state, events, 'No previous realm recorded to return to.')
    return ''
  }
  enterScene(state, targetScene)
  if (state.preCampPositions) {
    for (const [pid, pos] of Object.entries(state.preCampPositions)) {
      if (state.entities[pid] && pos) {
        state.entities[pid].x = pos.x
        state.entities[pid].z = pos.z
      }
    }
  }
  delete state.preCampSceneId
  delete state.preCampPositions
  addSfx(events, 'SFX_SpellCast')
  const narration = buildZoneArrivalMessage(state, targetScene, { mode: 'leave_camp' })
  state.log.push(makeLog('dm', narration, { speaker: 'Dungeon Master', ...sceneLogMeta(state) }))
  return narration
}

export function executeUEAction(payload: UEActionPayload): UEEngineResponse {
  const state = clone(payload.state && payload.state.scene ? payload.state : createStarterGameState())
  const events = makeEventSink()
  const action = (payload.action || '').toLowerCase().trim()
  let narration = ''
  let needsDmFollowUp = false
  let dmFollowUpPrompt = ''
  let fleeAssessment: UEFleeAssessmentPayload | undefined
  let levelUpOptions: UELevelUpOptionsPayload | undefined

  if (action === 'move') {
    const actor = currentActor(state, payload.actorId)
    if (!actor || actor.faction !== 'party' || actor.hp <= 0) {
      pushSystemLog(state, events, 'No conscious party champion selected to move.')
    } else if (payload.targetX !== undefined && payload.targetZ !== undefined) {
      const moveRes = moveActorWithPath(state, actor, { x: payload.targetX, z: payload.targetZ }, events)
      if (moveRes.spotterInfo && !state.combat.active) {
        startCombat(state, events, undefined, undefined, moveRes.spotterInfo)
      }
    }
  } else if (action === 'ability' || action === 'attack') {
    executeAbilityAction(state, payload.actorId, payload.abilityId || 'basic_attack', payload.targetId, payload.targetX, payload.targetZ, events)
  } else if (action === 'end_turn') {
    if (state.combat.active) {
      const actor = currentActor(state, payload.actorId)
      if (actor) {
        const res = ensureCombatantResource(state, actor)
        res.turnEnded = true
        res.movementLeft = 0
      }
      const block = getActiveSharedBlock(state)
      const remaining = block.filter((id) => !state.combat.combatantResources?.[id]?.turnEnded && (state.entities[id]?.hp ?? 0) > 0)
      if (remaining.length > 0) {
        const nextId = remaining[0]
        events.selectedEntityId = nextId
        syncTopLevelCombatResources(state, nextId)
        state.combat.turnIndex = state.combat.order.indexOf(nextId)
        pushCombatLog(state, events, `Switching control to ${state.entities[nextId]?.name}.`)
      } else {
        const lastBlockIdx = block.reduce((acc, id) => Math.max(acc, state.combat.order.indexOf(id)), state.combat.turnIndex)
        const nextIdx = (lastBlockIdx + 1) % Math.max(1, state.combat.order.length)
        const nextRound = state.combat.round + (lastBlockIdx + 1 >= state.combat.order.length ? 1 : 0)
        activateTurnLoop(state, nextIdx, nextRound, events)
      }
    }
  } else if (action === 'toggle_turn_based') {
    if (state.combat.active) {
      if (hostiles(state).length > 0) {
        pushSystemLog(state, events, 'Cannot exit Turn-Based Mode while hostile enemies remain!')
      } else {
        state.combat.active = false
        pushSystemLog(state, events, 'Exited Turn-Based Mode. Returning to Free Exploration.')
      }
    } else {
      startCombat(state, events)
    }
  } else if (action === 'short_rest') {
    if (state.combat.active) {
      pushSystemLog(state, events, 'Cannot take a Short Rest while in active combat!')
    } else {
      const res = performShortRest(state)
      if (!res.success) {
        pushSystemLog(state, events, res.message)
      } else {
        addSfx(events, 'SFX_RestCampfire')
        for (const [mid, amt] of Object.entries(res.healed)) {
          const ent = state.entities[mid]
          if (ent && amt > 0) events.floatingTexts.push({ x: ent.x, z: ent.z, text: `+${amt} HP (Rest)`, color: '#38bdf8' })
        }
        pushSystemLog(state, events, res.message || 'The party finishes a Short Rest, recovering health and abilities.')
      }
    }
  } else if (action === 'long_rest') {
    if (state.combat.active) {
      pushSystemLog(state, events, 'Cannot take a Long Rest while in active combat!')
    } else if (!state.scene?.isCamp) {
      pushSystemLog(state, events, 'A full Long Rest requires the safety of Camp Sanctuary. Enter Camp first!')
    } else {
      const res = performLongRest(state)
      if (!res.success) {
        pushSystemLog(state, events, res.message)
      } else {
        addSfx(events, 'SFX_RestCampfire')
        for (const pid of state.partyIds) {
          const ent = state.entities[pid]
          if (ent) events.floatingTexts.push({ x: ent.x, z: ent.z, text: 'FULL HP RESTORED', color: '#c084fc' })
        }
        narration = 'Long Rest (8 Hours) complete. All Hit Points, spell slots, and tactical abilities are fully replenished!'
        state.log.push(makeLog('dm', narration, { speaker: 'Dungeon Master', ...sceneLogMeta(state) }))
      }
    }
  } else if (action === 'enter_camp') {
    if (state.combat.active) {
      pushSystemLog(state, events, 'Use Flee to Camp to retreat from active combat.')
    } else if (!state.scene?.isCamp) {
      const prevSceneName = state.scene?.name || 'the dungeon'
      const originTheme = (state.scene?.theme || 'forest') as any
      state.preCampSceneId = state.scene?.id
      const prePos: Record<string, { x: number; z: number }> = {}
      for (const pid of state.partyIds) {
        const ent = state.entities[pid]
        if (ent) prePos[pid] = { x: ent.x, z: ent.z }
      }
      state.preCampPositions = prePos
      const campScene = buildCampBlueprint(originTheme)
      enterScene(state, campScene)
      addSfx(events, 'SFX_RestCampfire')
      const hearth = campScene.interactables?.find((i) => i.id === 'camp_campfire')?.name || 'the central hearth'
      narration = buildZoneArrivalMessage(state, campScene, { mode: 'camp', fromSceneName: prevSceneName, hearthLabel: hearth })
      state.log.push(makeLog('dm', narration, { speaker: 'Dungeon Master', ...sceneLogMeta(state) }))
    }
  } else if (action === 'leave_camp') {
    if (state.scene?.isCamp) {
      narration = returnPartyFromCamp(state, events)
    }
  } else if (action === 'travel_exit') {
    const actor = currentActor(state, payload.actorId) || state.entities[state.leaderId]
    const exits = state.scene?.exits || []
    const matchedExit =
      (payload.exitId && exits.find((e) => e.id === payload.exitId)) ||
      (payload.targetX !== undefined && payload.targetZ !== undefined
        ? exits.find((e) => e.x === payload.targetX && e.z === payload.targetZ)
        : undefined) ||
      (payload.label
        ? exits.find((e) => e.label.toLowerCase() === payload.label!.toLowerCase())
        : undefined)
    const exitLabel = matchedExit?.label || payload.label || 'Passage'
    const leadsToRaw = (matchedExit?.leadsTo || payload.leadsTo || '').trim()

    if (state.scene?.isCamp || isPlaceholderSceneName(leadsToRaw)) {
      if (state.scene?.isCamp) {
        narration = returnPartyFromCamp(state, events)
      } else {
        const destTarget = Object.values(state.scenes || {}).find((s) => !s.isCamp && s.id !== state.scene?.id)
        if (destTarget) {
          enterScene(state, destTarget)
          addSfx(events, 'SFX_SpellCast')
          narration = buildZoneArrivalMessage(state, destTarget, { mode: 'leave_camp' })
          state.log.push(makeLog('dm', narration, { speaker: 'Dungeon Master', ...sceneLogMeta(state) }))
        }
      }
    } else if (matchedExit?.locked) {
      addSfx(events, 'SFX_DiceFail')
      pushSystemLog(
        state,
        events,
        `${actor?.name || 'The party'} tries '${exitLabel}', but the passage is sealed! Unlock or force it first.`
      )
    } else {
      const normLeadsTo = leadsToRaw.toLowerCase()
      const retained = leadsToRaw
        ? state.scenes?.[leadsToRaw] ||
          state.scenes?.[normLeadsTo] ||
          Object.values(state.scenes || {}).find(
            (s) => !s.isCamp && (s.id.toLowerCase() === normLeadsTo || s.name.toLowerCase().trim() === normLeadsTo)
          )
        : undefined
      if (retained) {
        enterScene(state, retained)
        addSfx(events, 'SFX_SpellCast')
        narration = buildZoneArrivalMessage(state, retained, { mode: 'travel' })
        state.log.push(makeLog('dm', narration, { speaker: 'Dungeon Master', ...sceneLogMeta(state) }))
      } else {
        addSfx(events, 'SFX_SpellCast')
        const destDisplay = leadsToRaw || 'the next chamber'
        needsDmFollowUp = true
        dmFollowUpPrompt = `${actor?.name || 'The party'} leads the party through the exit '${exitLabel}' toward ${destDisplay}, transitioning to the new location.`
      }
    }
  } else if (action === 'flee') {
    const actor = currentActor(state, payload.actorId)
    if (state.combat.active && actor) {
      const assessment = assessCombatEscape(state, actor.id)
      if (!assessment.canFlee) {
        pushSystemLog(state, events, assessment.reason || 'Cannot flee right now.')
      } else {
        const attempt = attemptCombatEscape(state, actor.id, { scene: state.scene || undefined })
        if (attempt.roll) events.rolls.push(attempt.roll)
        for (const l of attempt.opportunity.lines) pushCombatLog(state, events, l)
        if (attempt.escaped) {
          state.combat.active = false
          const originTheme = (state.scene?.theme || 'forest') as any
          if (payload.destination === 'camp' || !payload.destination) {
            state.preCampSceneId = state.scene?.id
            const campScene = buildCampBlueprint(originTheme)
            enterScene(state, campScene)
            narration = `Tactical Retreat! ${actor.name} disengages and leads the party back to the safety of Camp Sanctuary.`
            state.log.push(makeLog('dm', narration, { speaker: 'Dungeon Master', ...sceneLogMeta(state) }))
          }
          addSfx(events, 'SFX_RestCampfire')
        } else {
          pushCombatLog(state, events, attempt.reason || `${actor.name} failed to break away cleanly! Combat continues.`)
          addSfx(events, 'SFX_DiceFail')
        }
      }
    }
  } else if (action === 'use_item' && payload.itemName) {
    const res = useInventoryItem(state, payload.itemName, payload.targetId, payload.actorId)
    if (!res.success) {
      pushSystemLog(state, events, res.message)
    } else {
      addSfx(events, 'SFX_HealChime')
      if (res.target && res.amount && res.amount > 0) {
        events.floatingTexts.push({ x: res.target.x, z: res.target.z, text: `+${res.amount} HP`, color: '#2ecc71' })
      }
      pushSystemLog(state, events, res.message)
    }
  } else if (action === 'assess_flee') {
    const actor = currentActor(state, payload.actorId) || state.entities[state.leaderId]
    if (actor) {
      const a = assessCombatEscape(state, actor.id)
      fleeAssessment = {
        canFlee: a.canFlee,
        isActorsTurn: a.isActorsTurn,
        hasAction: a.hasAction,
        isDisengaged: a.isDisengaged,
        standingOnExit: a.standingOnExit,
        adjacentFoeCount: a.adjacentFoes.length,
        livingFoeCount: a.livingFoes.length,
        escapeDc: a.escapeDc,
        hasAdvantage: a.escapeAdvantage === 'advantage',
        dcBreakdown: a.dcBreakdown,
        previousSceneName: a.previousSceneName,
        reason: a.reason,
      }
    }
  } else if (action === 'reroll_inspiration') {
    const actor = currentActor(state, payload.actorId) || state.entities[state.leaderId]
    const curInsp = state.inspiration ?? 1
    if (curInsp <= 0 || !actor) {
      pushSystemLog(state, events, 'No Heroic Inspiration remaining to reroll.')
    } else {
      state.inspiration = Math.max(0, curInsp - 1)
      const mod = Number(payload.rollModifier ?? 0)
      const dc = Number(payload.rollDc ?? 12)
      const d1 = Math.floor(Math.random() * 20) + 1
      const d2 = Math.floor(Math.random() * 20) + 1
      const bestDie = Math.max(d1, d2)
      const total = bestDie + mod
      const crit = bestDie === 20
      const success = crit || (bestDie !== 1 && (dc > 0 ? total >= dc : true))
      const baseLabel = (payload.rollLabel || 'Inspired Check').replace(/\s*\[Inspired\]/g, '')
      const label = `${baseLabel} [Inspired]`
      const rerolled: RollRecord = {
        kind: (payload.rollKind as any) || 'check',
        label,
        actorName: actor.name,
        dice: [bestDie],
        sides: 20,
        modifier: mod,
        total,
        dc: dc > 0 ? dc : undefined,
        success,
        critical: crit,
      }
      events.rolls.push(rerolled)
      const modStr = mod >= 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`
      const msg = `${actor.name} spent Heroic Inspiration (${d1}, ${d2} -> kept ${bestDie}) ${modStr} = ${total}${dc > 0 ? ` vs DC ${dc}` : ''} (${success ? 'Success' : 'Failure'})`
      state.log.push(makeLog('roll', msg, { speaker: actor.name, roll: rerolled, ...sceneLogMeta(state) }))
      events.systemMessages.push(msg)
      events.floatingTexts.push({ x: actor.x, z: actor.z, text: success ? 'INSPIRED!' : 'REROLLED', color: '#fbbf24' })
      if (crit) {
        state.inspiration = Math.min(4, (state.inspiration ?? 0) + 1)
      }
      addSfx(events, success ? 'SFX_DiceSuccess' : 'SFX_DiceFail')
    }
  } else if (action === 'interact' && payload.interactableId && state.scene) {
    const actor = currentActor(state, payload.actorId) || state.entities[state.leaderId]
    const it = state.scene.interactables.find((i) => i.id === payload.interactableId)
    const mode = payload.interactMode
    if (!actor || !it) {
      pushSystemLog(state, events, 'Target object is no longer reachable.')
    } else if (mode === 'fire_ballista' || it.type === 'siege_ballista') {
      const foes = hostiles(state).filter((e) => e.hp > 0)
      foes.sort((a, b) => chebyshev(a, it) - chebyshev(b, it))
      const bTarget = foes[0]
      if (!bTarget) {
        pushSystemLog(state, events, 'No hostile target within the siege ballista arc.')
      } else {
        const bRes = fireSiegeBallista(state.scene, actor, it.id, bTarget)
        if (bRes.roll) events.rolls.push(bRes.roll)
        events.actionAnims.push({ entityId: actor.id, actionType: 'attack', targetX: bTarget.x, targetZ: bTarget.z })
        if (bRes.hit && bRes.damage > 0) {
          applyEffect(state, { type: 'damage', targetId: bTarget.id, amount: bRes.damage, damageType: 'piercing' })
          events.floatingTexts.push({ x: bTarget.x, z: bTarget.z, text: `-${bRes.damage} BALLISTA`, color: '#f97316' })
          addSfx(events, 'SFX_HitImpact')
          processSlainEnemies(state, actor, [bTarget], events)
        } else {
          events.floatingTexts.push({ x: bTarget.x, z: bTarget.z, text: 'MISS!', color: '#94a3b8' })
          addSfx(events, 'SFX_DiceFail')
        }
        pushCombatLog(state, events, bRes.message, bRes.roll)
      }
    } else if (mode === 'lockpick' && it.type === 'chest' && it.state === 'locked') {
      const roll = rollCheck(actor, 'agility', 13, 'Lockpick (Sleight of Hand)')
      events.rolls.push(roll)
      if (roll.success) {
        it.state = 'open'
        addSfx(events, 'SFX_DiceSuccess')
        const partyLvl = Math.max(1, ...party(state).map((p) => p.level || 1))
        const gold = it.lootGold ?? Math.floor(12 + Math.random() * (partyLvl * 12))
        if (gold > 0) {
          applyEffect(state, { type: 'give_gold', amount: gold, reason: `Lockpicked ${it.name}` })
          events.floatingTexts.push({ x: it.x, z: it.z, text: `+${gold} gp`, color: '#fbbf24' })
        }
        const loot = it.loot?.length ? it.loot : [rollProceduralLoot(partyLvl, false)]
        for (const item of loot) {
          applyEffect(state, { type: 'give_item', item })
          events.floatingTexts.push({ x: it.x, z: it.z, text: item.name, color: '#fbbf24' })
        }
        pushSystemLog(state, events, `${actor.name} picks the lock on ${it.name} (Rolled ${roll.total} vs DC 13) and recovers ${gold} gp + ${loot.map((l) => l.name).join(', ')}!`)
      } else {
        addSfx(events, 'SFX_DiceFail')
        events.floatingTexts.push({ x: it.x, z: it.z, text: 'LOCKED!', color: '#ef4444' })
        pushSystemLog(state, events, `${actor.name} fails to pick the lock on ${it.name} (Rolled ${roll.total} vs DC 13).`)
      }
    } else if (mode === 'disarm' || (it.trapDC && !it.triggered && it.state !== 'used')) {
      const disarmRes = disarmTrap(state.scene, actor, it.id)
      if (disarmRes.roll) events.rolls.push(disarmRes.roll)
      if (disarmRes.damageTaken > 0) {
        applyEffect(state, { type: 'damage', targetId: actor.id, amount: disarmRes.damageTaken, damageType: 'piercing' })
        events.floatingTexts.push({ x: it.x, z: it.z, text: `-${disarmRes.damageTaken}`, color: '#ef4444' })
      }
      pushCombatLog(state, events, disarmRes.message, disarmRes.roll)
    } else if ((mode === 'loot' || !mode) && it.type === 'chest' && it.state !== 'open' && it.state !== 'used' && it.state !== 'locked') {
      it.state = 'open'
      addSfx(events, 'SFX_UiClick')
      const partyLvl = Math.max(1, ...party(state).map((p) => p.level || 1))
      const gold = it.lootGold ?? Math.floor(8 + Math.random() * (partyLvl * 10))
      if (gold > 0) {
        applyEffect(state, { type: 'give_gold', amount: gold, reason: `Opened ${it.name}` })
        events.floatingTexts.push({ x: it.x, z: it.z, text: `+${gold} gp`, color: '#fbbf24' })
      }
      const loot = it.loot?.length ? it.loot : [rollProceduralLoot(partyLvl, false)]
      for (const item of loot) {
        applyEffect(state, { type: 'give_item', item })
        events.floatingTexts.push({ x: it.x, z: it.z, text: item.name, color: '#fbbf24' })
      }
      pushSystemLog(state, events, `${actor.name} opens ${it.name} and recovers ${gold} gp + ${loot.map((l) => l.name).join(', ')}!`)
    } else {
      const puzRes = interactPuzzleNode(state.scene, state.entities, actor, it.id, state.inventory)
      if (puzRes.handled) {
        events.actionAnims.push({ entityId: actor.id, actionType: 'interact', targetX: it.x, targetZ: it.z })
        addSfx(events, 'SFX_UiClick')
        pushSystemLog(state, events, puzRes.message)
        if (puzRes.evaluation && (puzRes.evaluation.changed || puzRes.evaluation.solvedIds.length > 0)) {
          const rewardLines: string[] = []
          applyPuzzleEvalRewards(state, puzRes.evaluation, rewardLines)
          for (const l of rewardLines) pushSystemLog(state, events, l)
        }
      } else {
        needsDmFollowUp = true
        dmFollowUpPrompt = `${actor.name} inspects and interacts with ${it.name || it.type} at (${it.x}, ${it.z}).`
      }
    }
  } else if (action === 'skill_check') {
    const actor = currentActor(state, payload.actorId) || state.entities[state.leaderId]
    if (actor) {
      const skillMap: Record<string, Attribute> = {
        athletics: 'might', might: 'might',
        acrobatics: 'agility', stealth: 'agility', sleight_of_hand: 'agility', agility: 'agility',
        resilience: 'resilience',
        arcana: 'intellect', history: 'intellect', investigation: 'intellect', religion: 'intellect', intellect: 'intellect',
        nature: 'awareness', perception: 'awareness', insight: 'awareness', medicine: 'awareness', survival: 'awareness', awareness: 'awareness',
        persuasion: 'presence', deception: 'presence', intimidation: 'presence', performance: 'presence', presence: 'presence',
      }
      const key = (payload.skill || 'perception').toLowerCase().replace(/\s+/g, '_')
      const attr: Attribute = skillMap[key] || 'awareness'
      const lastDm = [...state.log].reverse().find((l) => l.kind === 'dm')?.text || ''
      const dcMatch = lastDm.match(/\bDC\s*(\d{1,2})\b/i)
      const dc = dcMatch ? parseInt(dcMatch[1], 10) : 12
      const label = `${(payload.skill || attr).replace(/_/g, ' ')} Check`
      const roll = rollCheck(actor, attr, dc, label)
      events.rolls.push(roll)
      const modStr = roll.modifier >= 0 ? `+ ${roll.modifier}` : `- ${Math.abs(roll.modifier)}`
      const logLine = `${actor.name} rolled ${label}: ${roll.dice[0] ?? roll.total} ${modStr} = ${roll.total} vs DC ${roll.dc} (${roll.success ? 'Success' : 'Failure'})`
      state.log.push(makeLog('roll', logLine, { speaker: actor.name, roll, ...sceneLogMeta(state) }))
      events.systemMessages.push(logLine)
      if (roll.critical) {
        state.inspiration = Math.min(4, (state.inspiration ?? 1) + 1)
      }
      addSfx(events, roll.success ? 'SFX_DiceSuccess' : 'SFX_DiceFail')
      needsDmFollowUp = true
      dmFollowUpPrompt = `[Action: Context: "${payload.actionTemplate || label}". ${actor.name} rolled ${roll.total} on ${label} (d20: ${roll.dice[0] ?? roll.total} ${signed(roll.modifier)}, DC ${roll.dc} -> ${roll.success ? 'SUCCESS' : 'FAILURE'}). Narrate the outcome${roll.success ? ' and award_xp if earned' : ''}.]`
    }
  } else if (action === 'get_level_up_options') {
    const heroId = payload.actorId || state.leaderId
    const hero = (heroId && state.entities[heroId]) || currentActor(state, payload.actorId)
    if (hero && hero.faction === 'party' && hero.archetype) {
      const nextLevel = hero.level + 1
      const arch = ARCHETYPES[hero.archetype]
      const availableSubclasses = arch ? getSubclassesForArchetype(arch.id) : []
      const needsSubclass = availableSubclasses.length > 0 && !hero.subclass
      const availableFeats = getAvailableFeats(hero)
      const classUnlock = arch ? CLASS_LEVEL_UNLOCKS[arch.id]?.[nextLevel] : undefined
      const baseNextMaxHp = arch ? maxHpFor({ ...arch, attributes: hero.attributes }, nextLevel) : hero.maxHp + 6

      levelUpOptions = {
        heroId: hero.id,
        heroName: hero.name,
        archetype: arch?.name || hero.archetype,
        currentLevel: hero.level,
        nextLevel,
        currentMaxHp: hero.maxHp,
        baseNextMaxHp,
        needsSubclass,
        currentSubclassId: hero.subclass,
        currentSubclassName: hero.subclassName,
        subclasses: availableSubclasses.map((sc) => {
          const nextUn = sc.unlocksByLevel[nextLevel]
          return {
            id: sc.id,
            name: sc.name,
            tagline: sc.tagline,
            passiveName: sc.passiveName,
            passiveDesc: sc.passiveDesc,
            nextUnlockTitle: nextUn?.title,
            nextUnlockDesc: nextUn?.description,
            nextUnlockAbilityId: nextUn?.abilityId,
          }
        }),
        feats: availableFeats.map((f) => ({
          id: f.id,
          name: f.name,
          effectSummary: f.effectSummary,
          description: f.description,
        })),
        classUnlockTitle: classUnlock?.title,
        classUnlockDesc: classUnlock?.description,
        classUnlockAbilityId: classUnlock?.abilityId,
      }
      addSfx(events, 'SFX_UiClick')
    } else {
      pushSystemLog(state, events, 'No eligible party hero found to inspect level-up options.')
    }
  } else if (action === 'level_up') {
    const heroId = payload.actorId || state.leaderId
    const hero = heroId ? state.entities[heroId] : undefined
    if (hero) {
      if (!canEntityLevelUp(hero)) {
        const needed = XP_THRESHOLDS[hero.level] ?? hero.level * 100
        pushSystemLog(state, events, `${hero.name} needs ${needed} XP to reach Level ${hero.level + 1}.`)
      } else {
        const res = applyLevelUp(state, heroId, payload.choices || {})
        if (res.success) {
          addSfx(events, 'SFX_LevelUp')
          addSfx(events, 'SFX_DiceSuccess')
          const h = state.entities[heroId]
          events.floatingTexts.push({ x: h.x, z: h.z, text: `LEVEL ${res.newLevel}!`, color: '#fbbf24' })
          const extras: string[] = []
          if (res.subclassName) extras.push(`Subclass: ${res.subclassName}`)
          if (res.featName) extras.push(`Feat: ${res.featName}`)
          if (res.abilityName) extras.push(`Unlocked: ${res.abilityName}`)
          pushSystemLog(
            state,
            events,
            `${h.name} reached Level ${res.newLevel}! (Max HP: ${res.newMaxHp}${extras.length ? ' · ' + extras.join(' · ') : ''})`
          )
        } else {
          pushSystemLog(state, events, `${hero.name} could not complete level up.`)
        }
      }
    }
  } else if (action === 'equip' && payload.itemName) {
    const hero = (payload.actorId && state.entities[payload.actorId]) || currentActor(state, payload.actorId)
    const invItem = state.inventory.find((i) => i.name.toLowerCase() === payload.itemName!.toLowerCase())
    if (hero && invItem) {
      if (!isItemEquipable(invItem)) {
        pushSystemLog(state, events, `${invItem.name} cannot be equipped in a gear slot.`)
      } else {
        const targetSlot = (payload.slot as any) || inferItemSlot(invItem)
        const eqRes = equipItemToEntity(hero, invItem, targetSlot, state.inventory)
        state.entities[hero.id] = eqRes.updatedEntity
        state.inventory = eqRes.updatedInventory
        addSfx(events, 'SFX_UiClick')
        events.floatingTexts.push({ x: hero.x, z: hero.z, text: `+EQUIP ${invItem.name}`, color: '#fbbf24' })
        const swapNote = eqRes.unequippedItem ? ` (returned ${eqRes.unequippedItem.name} to pack)` : ''
        pushSystemLog(state, events, `${hero.name} equipped ${invItem.name} in ${targetSlot}${swapNote}.`)
      }
    } else if (hero) {
      pushSystemLog(state, events, `Could not find ${payload.itemName} in party inventory.`)
    }
  } else if (action === 'unequip' && payload.slot) {
    const hero = (payload.actorId && state.entities[payload.actorId]) || currentActor(state, payload.actorId)
    if (hero) {
      const eqRes = unequipItemFromEntity(hero, payload.slot as any, state.inventory)
      state.entities[hero.id] = eqRes.updatedEntity
      state.inventory = eqRes.updatedInventory
      addSfx(events, 'SFX_UiClick')
      if (eqRes.unequippedItem) {
        pushSystemLog(state, events, `${hero.name} unequipped ${eqRes.unequippedItem.name} from ${payload.slot}.`)
      } else {
        pushSystemLog(state, events, `${hero.name} has nothing equipped in ${payload.slot}.`)
      }
    }
  } else if (action === 'swap_camp_companion') {
    if (!state.scene?.isCamp) {
      addSfx(events, 'SFX_DiceFail')
      pushSystemLog(state, events, 'Return to Camp Sanctuary to swap party companions.')
    } else {
      const res = swapPartyAndCampMember(state, payload.memberId || '', payload.campId || '')
      addSfx(events, res.success ? 'SFX_UiClick' : 'SFX_DiceFail')
      pushSystemLog(state, events, res.message)
    }
  } else if (action === 'send_to_camp') {
    if (!state.scene?.isCamp) {
      addSfx(events, 'SFX_DiceFail')
      pushSystemLog(state, events, 'Return to Camp Sanctuary to send companions back to camp.')
    } else {
      const res = sendActiveMemberToCamp(state, payload.memberId || '')
      addSfx(events, res.success ? 'SFX_UiClick' : 'SFX_DiceFail')
      pushSystemLog(state, events, res.message)
      if (res.success && payload.memberId === state.leaderId) {
        events.selectedEntityId = state.partyIds[0]
      }
    }
  } else if (action === 'bring_to_party') {
    if (!state.scene?.isCamp) {
      addSfx(events, 'SFX_DiceFail')
      pushSystemLog(state, events, 'Return to Camp Sanctuary to bring companions into the active party.')
    } else {
      const res = bringCampCompanionToActive(state, payload.campId || payload.memberId || '')
      addSfx(events, res.success ? 'SFX_UiClick' : 'SFX_DiceFail')
      pushSystemLog(state, events, res.message)
    }
  } else if (action === 'dismiss_companion') {
    const res = dismissCompanion(state, payload.memberId || payload.campId || '')
    addSfx(events, res.success ? 'SFX_UiClick' : 'SFX_DiceFail')
    pushSystemLog(state, events, res.message)
  } else if (action === 'set_party_group') {
    if (payload.group === 'toggle_all') {
      const nowGrouped = togglePartyGroupAll(state)
      addSfx(events, 'SFX_UiClick')
      pushSystemLog(state, events, nowGrouped ? 'All active companions linked into Group 1.' : 'All active companions set to Solo movement.')
    } else if (payload.memberId && state.entities[payload.memberId]) {
      const grp = payload.group || getPartyMemberGroup(state, payload.memberId) || 'group1'
      setPartyMemberGroup(state, payload.memberId, grp)
      addSfx(events, 'SFX_UiClick')
      pushSystemLog(state, events, `${state.entities[payload.memberId].name} assigned to ${grp === 'solo' ? 'Solo' : grp === 'group2' ? 'Group 2' : 'Group 1'}.`)
    }
  }

  tagLogsWithCurrentScene(state)
  updateZoneSummary(state, state.scene)
  const levelUpReadyIds = party(state).filter((m) => canEntityLevelUp(m)).map((m) => m.id)

  return {
    ok: true,
    state,
    narration: narration || undefined,
    systemMessages: events.systemMessages,
    combatLines: events.combatLines,
    rolls: events.rolls,
    floatingTexts: events.floatingTexts,
    actionAnims: events.actionAnims,
    walkedPaths: Object.keys(events.walkedPaths).length > 0 ? events.walkedPaths : undefined,
    sfxCues: events.sfxCues,
    selectedEntityId: events.selectedEntityId,
    combatAlert: events.combatAlert,
    xpGained: events.xpGained > 0 ? events.xpGained : undefined,
    levelUpReadyIds,
    levelUpOptions,
    fleeAssessment,
    needsDmFollowUp,
    dmFollowUpPrompt: dmFollowUpPrompt || undefined,
  }
}

export function runUeTacticalQuery(payload: {
  state?: GameState
  actorId?: string
  cellX: number
  cellZ: number
  abilityId?: string
}) {
  const state = payload.state && payload.state.scene ? payload.state : createStarterGameState()
  const actor = currentActor(state, payload.actorId)
  if (!state.scene || !actor) {
    return {
      ok: false,
      reachableCells: [] as GridPoint[],
      path: [] as GridPoint[],
      rangeCells: [] as GridPoint[],
      aoeCells: [] as GridPoint[],
      distFt: 0,
      surfaceWarning: '',
    }
  }

  const grid = buildGrid(state.scene, { entities: Object.values(state.entities), ignore: [actor.id] })
  const budget = state.combat.active ? (state.combat.combatantResources?.[actor.id]?.movementLeft ?? state.combat.movementLeft ?? 6) : 100
  const field = flood(grid, { x: actor.x, z: actor.z }, budget)
  const path = (!payload.abilityId && isWalkable(grid, payload.cellX, payload.cellZ))
    ? (pathTo(grid, field, { x: payload.cellX, z: payload.cellZ }) || [])
    : []

  const reachableCells: GridPoint[] = []
  if (state.combat.active && !payload.abilityId) {
    for (let z = 0; z < grid.d; z++) {
      for (let x = 0; x < grid.w; x++) {
        if (Number.isFinite(field.dist[idx(grid, x, z)])) reachableCells.push({ x, z })
      }
    }
  }

  const armedAb = payload.abilityId ? resolveHeroAbility(actor, payload.abilityId) : undefined
  const rangeCells: GridPoint[] = []
  const aoeCells: GridPoint[] = []
  if (armedAb) {
    const rng = Math.max(1, armedAb.range || 1)
    for (let z = 0; z < state.scene.depth; z++) {
      for (let x = 0; x < state.scene.width; x++) {
        if (Math.max(Math.abs(x - actor.x), Math.abs(z - actor.z)) <= rng) {
          rangeCells.push({ x, z })
        }
      }
    }
    if (armedAb.radius && armedAb.radius > 0) {
      for (let z = 0; z < state.scene.depth; z++) {
        for (let x = 0; x < state.scene.width; x++) {
          if (Math.max(Math.abs(x - payload.cellX), Math.abs(z - payload.cellZ)) <= armedAb.radius) {
            aoeCells.push({ x, z })
          }
        }
      }
    }
  }

  const surf = state.scene.surfaces?.find((s) => s.x === payload.cellX && s.z === payload.cellZ)
  const hazardSet = new Set(['fire', 'lava', 'acid', 'poison', 'electrified_water', 'oil', 'ice'])
  const surfaceWarning = surf && hazardSet.has(surf.type) ? `${surf.type.replace(/_/g, ' ').toUpperCase()} SURFACE` : ''

  const hoveredEnt = Object.values(state.entities).find((e) => e.hp > 0 && e.x === payload.cellX && e.z === payload.cellZ)
  let hoverPreview: any = undefined
  const isEnemyHover = hoveredEnt && (hoveredEnt.faction === 'enemy' || hoveredEnt.disposition === 'hostile')
  if (hoveredEnt && hoveredEnt.id !== actor.id && (armedAb || isEnemyHover)) {
    const ab = armedAb || resolveHeroAbility(actor, 'basic_attack')
    const p = computeTacticalHitPreview(actor, hoveredEnt, ab, state.scene, Object.values(state.entities))
    hoverPreview = {
      targetEntityId: hoveredEnt.id,
      targetName: hoveredEnt.name,
      abilityName: ab.name,
      hitChancePct: p.hitChancePct,
      estimatedDamage: p.estimatedDamage,
      mode: p.mode,
      inRange: p.inRange,
      blocked: p.blocked,
      blockedReason: p.blockedReason || '',
      tags: p.tags || [],
    }
  }

  return {
    ok: true,
    reachableCells,
    path,
    rangeCells,
    aoeCells,
    distFt: hoveredEnt ? chebyshev(actor, hoveredEnt) * 5 : path.length * 5,
    surfaceWarning,
    hoverPreview,
  }
}
