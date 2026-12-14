/**
 * D&D 5e-Inspired Combat Rating (CR) & Encounter Difficulty System
 *
 * Implements standard tabletop challenge rating mechanics:
 * 1. Monster Challenge Rating (CR 0, 1/8, 1/4, 1/2, 1, 2, ... 15+)
 * 2. Party Level Difficulty Thresholds (Easy, Medium, Hard, Deadly)
 * 3. Tactical Action Economy Multipliers based on enemy count & party size
 * 4. Adjusted XP and Encounter Threat Classification
 */

import type { Entity } from './types.js'

export type EncounterDifficulty = 'trivial' | 'easy' | 'medium' | 'hard' | 'deadly'

export interface EncounterThresholds {
  easy: number
  medium: number
  hard: number
  deadly: number
  dailyBudget: number
}

export interface EncounterRating {
  difficulty: EncounterDifficulty
  difficultyLabel: string
  encounterCr: string // e.g. "CR 1/2", "CR 2", "CR 5"
  crValue: number
  rawXp: number // Total base XP of hostiles (rewarded on victory)
  adjustedXp: number // Adjusted XP after group multiplier (used for difficulty comparison)
  multiplier: number // Action economy multiplier (1.0x, 1.5x, 2.0x, etc.)
  partyThresholds: EncounterThresholds
  partySize: number
  averagePartyLevel: number
  enemyCount: number
  color: string
  bgGradient: string
  borderColor: string
  description: string
  tacticalAdvice: string
}

/** Standard D&D 5e Challenge Rating to XP table */
export const CR_XP_TABLE: Array<{ cr: number; label: string; xp: number }> = [
  { cr: 0, label: '0', xp: 10 },
  { cr: 0.125, label: '1/8', xp: 25 },
  { cr: 0.25, label: '1/4', xp: 50 },
  { cr: 0.5, label: '1/2', xp: 100 },
  { cr: 1, label: '1', xp: 200 },
  { cr: 2, label: '2', xp: 450 },
  { cr: 3, label: '3', xp: 700 },
  { cr: 4, label: '4', xp: 1100 },
  { cr: 5, label: '5', xp: 1800 },
  { cr: 6, label: '6', xp: 2300 },
  { cr: 7, label: '7', xp: 2900 },
  { cr: 8, label: '8', xp: 3900 },
  { cr: 9, label: '9', xp: 5000 },
  { cr: 10, label: '10', xp: 5900 },
  { cr: 11, label: '11', xp: 7200 },
  { cr: 12, label: '12', xp: 8400 },
  { cr: 13, label: '13', xp: 10000 },
  { cr: 14, label: '14', xp: 11500 },
  { cr: 15, label: '15', xp: 13000 },
]

/**
 * Standard D&D 5e per-character Encounter XP Thresholds by character level.
 * (Dungeon Master's Guide, Chapter 3).
 */
export const PARTY_LEVEL_THRESHOLDS: Record<number, EncounterThresholds> = {
  1: { easy: 25, medium: 50, hard: 75, deadly: 100, dailyBudget: 300 },
  2: { easy: 50, medium: 100, hard: 150, deadly: 200, dailyBudget: 600 },
  3: { easy: 75, medium: 150, hard: 225, deadly: 400, dailyBudget: 1200 },
  4: { easy: 125, medium: 250, hard: 375, deadly: 500, dailyBudget: 1700 },
  5: { easy: 250, medium: 500, hard: 750, deadly: 1100, dailyBudget: 3500 },
  6: { easy: 300, medium: 600, hard: 900, deadly: 1400, dailyBudget: 4000 },
  7: { easy: 350, medium: 750, hard: 1100, deadly: 1700, dailyBudget: 5000 },
  8: { easy: 450, medium: 900, hard: 1400, deadly: 2100, dailyBudget: 6000 },
  9: { easy: 550, medium: 1100, hard: 1600, deadly: 2400, dailyBudget: 7500 },
  10: { easy: 600, medium: 1200, hard: 1900, deadly: 2800, dailyBudget: 9000 },
  11: { easy: 800, medium: 1600, hard: 2400, deadly: 3600, dailyBudget: 10500 },
  12: { easy: 1000, medium: 2000, hard: 3000, deadly: 4500, dailyBudget: 11500 },
  13: { easy: 1100, medium: 2200, hard: 3400, deadly: 5100, dailyBudget: 13500 },
  14: { easy: 1250, medium: 2500, hard: 3800, deadly: 5700, dailyBudget: 15000 },
  15: { easy: 1400, medium: 2800, hard: 4300, deadly: 6400, dailyBudget: 18000 },
  16: { easy: 1600, medium: 3200, hard: 4800, deadly: 7200, dailyBudget: 20000 },
  17: { easy: 2000, medium: 3900, hard: 5900, deadly: 8800, dailyBudget: 25000 },
  18: { easy: 2100, medium: 4200, hard: 6300, deadly: 9500, dailyBudget: 27000 },
  19: { easy: 2400, medium: 4900, hard: 7300, deadly: 10900, dailyBudget: 30000 },
  20: { easy: 2800, medium: 5700, hard: 8500, deadly: 12700, dailyBudget: 40000 },
}

/** Formats a numeric CR (e.g. 0.25 -> "CR 1/4", 2 -> "CR 2") */
export function formatCr(cr: number): string {
  if (cr === 0.125) return 'CR 1/8'
  if (cr === 0.25) return 'CR 1/4'
  if (cr === 0.5) return 'CR 1/2'
  if (cr <= 0) return 'CR 0'
  return `CR ${Math.round(cr * 10) / 10}`
}

/** Converts an XP value to the closest matching Challenge Rating */
export function xpToCr(xp: number): number {
  if (xp <= 15) return 0
  if (xp <= 35) return 0.125
  if (xp <= 75) return 0.25
  if (xp <= 150) return 0.5
  for (let i = CR_XP_TABLE.length - 1; i >= 0; i--) {
    if (xp >= CR_XP_TABLE[i].xp) {
      return CR_XP_TABLE[i].cr
    }
  }
  return 1
}

/** Converts a Challenge Rating to baseline XP */
export function crToXp(cr: number): number {
  const match = CR_XP_TABLE.find((entry) => Math.abs(entry.cr - cr) < 0.01)
  if (match) return match.xp
  // Linear estimate for high CRs beyond table
  return Math.max(10, Math.round(cr * 1000))
}

/** Calculates total party thresholds for a list of party members */
export function getPartyThresholds(partyMembers: Array<{ level?: number }>): EncounterThresholds {
  const sum: EncounterThresholds = {
    easy: 0,
    medium: 0,
    hard: 0,
    deadly: 0,
    dailyBudget: 0,
  }

  const members = partyMembers.length > 0 ? partyMembers : [{ level: 1 }]
  for (const m of members) {
    const lvl = Math.max(1, Math.min(20, Math.round(m.level || 1)))
    const t = PARTY_LEVEL_THRESHOLDS[lvl] || PARTY_LEVEL_THRESHOLDS[1]
    sum.easy += t.easy
    sum.medium += t.medium
    sum.hard += t.hard
    sum.deadly += t.deadly
    sum.dailyBudget += t.dailyBudget
  }

  return sum
}

/**
 * Calculates the D&D 5e Encounter Multiplier based on action economy.
 * More monsters = more actions against the party.
 * Parties < 3 members shift up one multiplier tier; parties >= 6 members shift down.
 */
export function getEncounterMultiplier(enemyCount: number, partySize: number): number {
  if (enemyCount <= 0) return 1.0

  let baseMult = 1.0
  if (enemyCount === 1) baseMult = 1.0
  else if (enemyCount === 2) baseMult = 1.5
  else if (enemyCount <= 6) baseMult = 2.0
  else if (enemyCount <= 10) baseMult = 2.5
  else if (enemyCount <= 14) baseMult = 3.0
  else baseMult = 4.0

  // Small party penalty (< 3 heroes): increased action economy pressure
  if (partySize < 3) {
    if (baseMult === 1.0) baseMult = 1.5
    else if (baseMult === 1.5) baseMult = 2.0
    else if (baseMult === 2.0) baseMult = 2.5
    else if (baseMult === 2.5) baseMult = 3.0
    else if (baseMult === 3.0) baseMult = 4.0
    else if (baseMult === 4.0) baseMult = 5.0
  }
  // Large party benefit (>= 6 heroes): diminished pressure
  else if (partySize >= 6) {
    if (baseMult === 1.5) baseMult = 1.0
    else if (baseMult === 2.0) baseMult = 1.5
    else if (baseMult === 2.5) baseMult = 2.0
    else if (baseMult === 3.0) baseMult = 2.5
    else if (baseMult === 4.0) baseMult = 3.0
  }

  return baseMult
}

export interface EnemyXpCandidate {
  xp?: number
  xpValue?: number
  level?: number
  cr?: number
  hp?: number
}

/**
 * Evaluates the full combat rating of an encounter between a party and a group of enemies.
 */
export function calculateEncounterRating(
  partyMembers: Array<{ level?: number }>,
  enemies: EnemyXpCandidate[]
): EncounterRating {
  const partySize = Math.max(1, partyMembers.length)
  const enemyCount = enemies.length
  const totalPartyLevel = partyMembers.reduce((acc, m) => acc + (m.level || 1), 0)
  const averagePartyLevel = Math.max(1, Math.round(totalPartyLevel / partySize))

  // 1. Calculate raw monster XP
  let rawXp = 0
  for (const en of enemies) {
    // Prefer the monster's XP reward (xpValue). Enemy entities carry `xp: 0` (their own
    // progression counter), which previously made every encounter read as Trivial / CR 0.
    let xp: number | undefined = en.xpValue && en.xpValue > 0 ? en.xpValue : en.xp && en.xp > 0 ? en.xp : undefined
    if (xp === undefined) {
      if (en.cr !== undefined) {
        xp = crToXp(en.cr)
      } else {
        const lvl = en.level || 1
        xp = lvl <= 1 ? 50 : lvl === 2 ? 100 : lvl === 3 ? 240 : lvl * 100
      }
    }
    rawXp += Math.max(10, Math.round(xp))
  }

  // 2. Action economy multiplier
  const multiplier = getEncounterMultiplier(enemyCount, partySize)
  const adjustedXp = Math.round(rawXp * multiplier)

  // 3. Thresholds comparison
  const thresholds = getPartyThresholds(partyMembers)

  let difficulty: EncounterDifficulty = 'trivial'
  let difficultyLabel = 'Trivial'
  let color = '#94a3b8'
  let bgGradient = 'linear-gradient(135deg, rgba(148, 163, 184, 0.15), rgba(71, 85, 105, 0.25))'
  let borderColor = '#94a3b8'
  let description = 'Minor skirmish; the party will emerge virtually unscathed.'
  let tacticalAdvice = 'Save precious spell slots and limited resources.'

  if (adjustedXp >= thresholds.deadly) {
    difficulty = 'deadly'
    difficultyLabel = 'Deadly'
    color = '#ef4444'
    bgGradient = 'linear-gradient(135deg, rgba(239, 68, 68, 0.25), rgba(153, 27, 27, 0.35))'
    borderColor = '#ef4444'
    description = 'Lethal threat; high mortality risk or Total Party Kill without coordinated tactics.'
    tacticalAdvice = 'Focus fire key threats, coordinate crowd control, and drink potions early.'
  } else if (adjustedXp >= thresholds.hard) {
    difficulty = 'hard'
    difficultyLabel = 'Hard'
    color = '#f59e0b'
    bgGradient = 'linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(180, 83, 9, 0.32))'
    borderColor = '#f59e0b'
    description = 'Dangerous confrontation; characters may be bloodied or knocked down.'
    tacticalAdvice = 'Leverage high ground, choke points, and tactical reactions.'
  } else if (adjustedXp >= thresholds.medium) {
    difficulty = 'medium'
    difficultyLabel = 'Medium'
    color = '#38bdf8'
    bgGradient = 'linear-gradient(135deg, rgba(56, 189, 248, 0.2), rgba(3, 105, 161, 0.3))'
    borderColor = '#38bdf8'
    description = 'Standard tactical challenge; fair test of party endurance.'
    tacticalAdvice = 'Sound combat maneuvers will secure victory with modest resource expenditure.'
  } else if (adjustedXp >= thresholds.easy) {
    difficulty = 'easy'
    difficultyLabel = 'Easy'
    color = '#34d399'
    bgGradient = 'linear-gradient(135deg, rgba(52, 211, 153, 0.2), rgba(5, 150, 105, 0.3))'
    borderColor = '#34d399'
    description = 'Light skirmish; heroes will comfortably triumph with minimal health loss.'
    tacticalAdvice = 'Opportunity to practice new combos or conserve healing supplies.'
  }

  // 4. Compute overall encounter CR
  const crVal = xpToCr(adjustedXp)
  const encounterCr = formatCr(crVal)

  return {
    difficulty,
    difficultyLabel,
    encounterCr,
    crValue: crVal,
    rawXp,
    adjustedXp,
    multiplier,
    partyThresholds: thresholds,
    partySize,
    averagePartyLevel,
    enemyCount,
    color,
    bgGradient,
    borderColor,
    description,
    tacticalAdvice,
  }
}

