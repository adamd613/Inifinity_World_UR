/** Dice + deterministic RNG helpers shared by client and server. */

export type Rng = () => number

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function rollDie(sides: number, rng: Rng = Math.random): number {
  return 1 + Math.floor(rng() * sides)
}

export interface ParsedDice {
  count: number
  sides: number
  bonus: number
}

/** Parses "2d6+3", "1d8", "d20-1", "4". Invalid input → 1d4. */
export function parseDice(expr: string | undefined): ParsedDice {
  if (!expr) return { count: 1, sides: 4, bonus: 0 }
  const clean = String(expr).replace(/\s+/g, '').toLowerCase()
  const m = clean.match(/^(\d*)d(\d+)([+-]\d+)?$/)
  if (m) {
    return {
      count: Math.min(20, Math.max(1, parseInt(m[1] || '1', 10))),
      sides: Math.min(100, Math.max(2, parseInt(m[2], 10))),
      bonus: m[3] ? parseInt(m[3], 10) : 0,
    }
  }
  const flat = parseInt(clean, 10)
  if (!Number.isNaN(flat)) return { count: 0, sides: 1, bonus: flat }
  return { count: 1, sides: 4, bonus: 0 }
}

export interface DiceResult {
  dice: number[]
  sides: number
  bonus: number
  total: number
}

export function rollDice(expr: string | undefined, rng: Rng = Math.random, critical = false): DiceResult {
  const p = parseDice(expr)
  const count = critical ? p.count * 2 : p.count
  const dice: number[] = []
  for (let i = 0; i < count; i++) dice.push(rollDie(p.sides, rng))
  const total = Math.max(0, dice.reduce((a, b) => a + b, 0) + p.bonus)
  return { dice, sides: p.sides, bonus: p.bonus, total }
}

export function averageDice(expr: string | undefined): number {
  const p = parseDice(expr)
  return p.count * ((p.sides + 1) / 2) + p.bonus
}

/** Attribute score → modifier. 10 → 0, 14 → +2, 8 → -1 */
export function attrMod(score: number): number {
  return Math.floor((score - 10) / 2)
}

export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`
}

export type Advantage = 'none' | 'advantage' | 'disadvantage'

/** Rolls a d20 honoring advantage/disadvantage. Returns all dice and the kept die. */
export function rollD20(adv: Advantage = 'none', rng: Rng = Math.random): { dice: number[]; kept: number } {
  const a = rollDie(20, rng)
  if (adv === 'none') return { dice: [a], kept: a }
  const b = rollDie(20, rng)
  return { dice: [a, b], kept: adv === 'advantage' ? Math.max(a, b) : Math.min(a, b) }
}

export function combineAdvantage(...sources: Advantage[]): Advantage {
  const adv = sources.includes('advantage')
  const dis = sources.includes('disadvantage')
  if (adv && !dis) return 'advantage'
  if (dis && !adv) return 'disadvantage'
  return 'none'
}
