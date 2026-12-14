/**
 * The Infinity System — an original d20 ruleset (no third-party IP).
 *
 * Core roll:  d20 + attribute modifier + proficiency  ≥  target Defense / Difficulty
 * Attributes: Might, Agility, Resilience, Intellect, Awareness, Presence
 */
import type {
  Ability,
  Appearance,
  ArchetypeId,
  ArmorTheme,
  BodyFrame,
  HairStyle,
  HeadgearType,
  Attribute,
  Attributes,
  ATTRIBUTES,
  Condition,
  ConditionId,
  Effect,
  EnemyTemplateId,
  Entity,
  GridPoint,
  Item,
  NpcSpawn,
  RollRecord,
  Feat,
  Subclass,
  Race,
  RaceId,
  Trait,
  SceneBlueprint,
  SurfaceType,
  DeathSaves,
  EquippedGear,
  CombatantResource,
  GameState,
  Exit,
} from './types.js'
import { buildGrid, flood, idx, inBounds, isWalkable, lineOfSight, nearestFree } from './grid.js'
import { resolveSurfaceAlchemy, type SurfaceAlchemyResult } from './surfaceAlchemy.js'
import { getStarterEquipmentForClass } from './equipment.js'
import { xpToCr, formatCr, crToXp } from './combatRating.js'
import { Advantage, Rng, attrMod, combineAdvantage, rollD20, rollDice, signed } from './dice.js'
import { RACES, getRace, getRacePhysicalProfile } from './races.js'
import { TRAITS, isTraitAllowed, getAvailableTraits } from './traits.js'
import {
  generateHeroName,
  generateHeroNameSuggestions,
  getRandomFirstName,
  getRandomSurname,
  generateCompanionName,
  RACE_FIRST_NAMES,
  RACE_SURNAMES,
  ARCHETYPE_EPITHETS,
} from './names.js'
import {
  generateRandomCompanionProfile,
  createRandomCompanion,
  generateRandomCompanionAppearance,
  COMPLEMENTARY_ARCHETYPES,
  COMPANION_TEMPERAMENTS,
  COMPANION_QUIRKS,
  COMPANION_RELATIONSHIPS,
  type CompanionProfile,
} from './companions.js'

export {
  RACES,
  getRace,
  getRacePhysicalProfile,
  TRAITS,
  isTraitAllowed,
  getAvailableTraits,
  generateHeroName,
  generateHeroNameSuggestions,
  getRandomFirstName,
  getRandomSurname,
  generateCompanionName,
  generateRandomCompanionProfile,
  createRandomCompanion,
  generateRandomCompanionAppearance,
  COMPLEMENTARY_ARCHETYPES,
  COMPANION_TEMPERAMENTS,
  COMPANION_QUIRKS,
  COMPANION_RELATIONSHIPS,
  RACE_FIRST_NAMES,
  RACE_SURNAMES,
  ARCHETYPE_EPITHETS,
  attrMod,
  signed,
  ATTRIBUTES,
}
export type { Race, RaceId, Trait, CompanionProfile }

// ─────────────────────────────────────────── Conditions

export const CONDITIONS: Record<ConditionId, { name: string; icon: string; description: string }> = {
  prone: { name: 'Prone', icon: '🛌', description: 'Knocked down. Melee attacks against it have advantage; ranged attacks have disadvantage.' },
  burning: { name: 'Burning', icon: '🔥', description: 'Takes 1d4 fire damage at the start of each turn.' },
  poisoned: { name: 'Poisoned', icon: '☠️', description: 'Attack rolls have disadvantage.' },
  hidden: { name: 'Hidden', icon: '👁️‍🗨️', description: 'Next attack has advantage. Attacks against it have disadvantage.' },
  warded: { name: 'Warded', icon: '🛡️', description: '+2 Defense.' },
  stunned: { name: 'Stunned', icon: '💫', description: 'Loses its next turn.' },
  blessed: { name: 'Blessed', icon: '✨', description: '+2 to attack rolls and saving throws.' },
  frozen: { name: 'Frozen', icon: '❄️', description: 'Cannot move on its next turn.' },
  surprised: { name: 'Surprised', icon: '😮', description: 'Caught off-guard by an ambush. Cannot move or take actions on its first turn.' },
  disengaged: { name: 'Disengaged', icon: '🏃💨', description: 'Moving does not provoke opportunity attacks for the rest of this turn.' },
  blinded: { name: 'Blinded', icon: '🙈', description: 'Attack rolls have disadvantage; attacks against it have advantage.' },
  marked: { name: "Hunter's Mark", icon: '🏹', description: 'Takes +1d6 bonus damage from attacks (+2 more vs Beast Warden).' },
  death_marked: { name: 'Death Mark', icon: '🎯', description: 'Attacks against this target have Advantage and deal +50% damage.' },
  hexed: { name: 'Hexed', icon: '🧿', description: 'Takes +1d6 necrotic damage on hit and suffers disadvantage on attack rolls.' },
  holy_branded: { name: 'Holy Brand', icon: '⚜️', description: 'Attackers recover +4 HP whenever hitting this branded target.' },
  viciously_mocked: { name: 'Rattled', icon: '🎭', description: 'Attack rolls have disadvantage until its next turn.' },
  hasted: { name: 'Temporal Haste', icon: '⌛', description: '+1 Action, +3 Speed, and +2 to attacks and saving throws.' },
  slowed: { name: 'Time Dilation', icon: '⏳', description: 'Movement speed is halved and Bonus Actions / Reactions are unavailable.' },
  rooted: { name: 'Pinned', icon: '🎯', description: 'Cannot move on its next turn (0 movement).' },
  raged: { name: 'Blood Rage', icon: '🩸', description: '+3 melee damage, Advantage on melee attacks, and 50% physical damage resistance.' },
  dipped: { name: 'Coated Weapon', icon: '🗡️🔥', description: 'Melee weapon attacks deal +1d4 bonus elemental damage.' },
  iron_bulwark: { name: 'Iron Bulwark', icon: '🛡️', description: '+3 Defense.' },
  shadow_clone: { name: 'Shadow Clone', icon: '👥', description: '+3 Defense from illusory decoys.' },
  sanctified: { name: 'Sanctuary Field', icon: '🕊️', description: '+3 Defense and regenerates 3 HP at the start of each turn.' },
  call_of_the_wild: { name: 'Call of the Wild', icon: '🦅', description: '+3 Speed and +2 to attack rolls and saving throws.' },
}

export function makeCondition(id: ConditionId, turns = 2): Condition {
  return { id, name: CONDITIONS[id]?.name ?? id, turns }
}

export function hasCondition(e: Entity, id: ConditionId): boolean {
  return (e?.conditions || []).some((c) => {
    if (id === 'blessed' && (c.id === 'hasted' || c.id === 'call_of_the_wild')) return true
    if (id === 'warded' && (c.id === 'iron_bulwark' || c.id === 'shadow_clone' || c.id === 'sanctified')) return true
    if (id === 'frozen' && c.id === 'rooted') return true
    if (c.id !== id) return false
    if (id === 'warded' && (c.name.includes('Mark') || c.name.includes('Brand'))) return false
    if (id === 'poisoned' && (c.name.includes('Mark') || c.name.includes('Brand'))) return false
    return true
  })
}

export function hasNamedCondition(e: Entity, substring: string): boolean {
  const needle = substring.toLowerCase()
  return (e?.conditions || []).some((c) => c.name.toLowerCase().includes(needle))
}

// ─────────────────────────────────────────── Abilities

const A = (a: Ability) => a

export const ABILITIES: Record<string, Ability> = {
  // Common (BG3 Standard Tactical Toolkit)
  dash: A({ id: 'dash', name: 'Dash', icon: '💨', cost: 'action', kind: 'utility', target: 'self', range: 0, attribute: 'agility', description: 'Double your remaining movement this turn (Action).' }),
  shove: A({ id: 'shove', name: 'Shove', icon: '✋', cost: 'bonus', kind: 'save', target: 'enemy', range: 1, attribute: 'might', saveAttribute: 'might', applies: makeCondition('prone', 1), description: 'Knock an adjacent foe prone and shove them back (Bonus Action, Might save).' }),
  jump: A({ id: 'jump', name: 'Jump', icon: '🦘', cost: 'bonus', kind: 'utility', target: 'tile', range: 5, attribute: 'might', description: 'Leap across the battlefield (up to 25 ft / 5 cells), clearing difficult terrain, ground hazards, and reaching elevated platforms (Bonus Action).' }),
  help_ally: A({ id: 'help_ally', name: 'Help', icon: '🤝', cost: 'action', kind: 'heal', target: 'ally', range: 1, attribute: 'resilience', description: 'Aid an adjacent downed ally (0 HP), reviving them to 1 HP, halting death saves, and standing them up (Action). Also cleanses prone or burning from conscious allies.' }),
  hide: A({ id: 'hide', name: 'Hide', icon: '👤', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('hidden', 2), description: 'Conceal yourself in the shadows as a bonus action. Grants advantage on your next attack and prevents enemies from directly targeting you until revealed.' }),
  dip: A({ id: 'dip', name: 'Dip Weapon', icon: '🗡️🔥', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('dipped', 3), description: 'Coat your melee weapon in nearby embers, fire, or toxins: melee weapon attacks deal +1d4 bonus elemental damage for 3 turns (Bonus Action).' }),
  healing_draught: A({ id: 'healing_draught', name: 'Healing Draught', icon: '🧪', cost: 'bonus', kind: 'heal', target: 'ally', range: 1, attribute: 'resilience', dice: '2d4+2', description: 'Drink or administer a Healing Draught from the party pack.' }),
  disengage: A({ id: 'disengage', name: 'Disengage', icon: '🏃💨', cost: 'action', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('disengaged', 1), description: 'Focus on defensive positioning (Action). Moving does not provoke opportunity attacks for the rest of this turn.' }),
  cunning_disengage: A({ id: 'cunning_disengage', name: 'Cunning Disengage', icon: '👟💨', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('disengaged', 1), description: 'Use rogue agility to slip away as a bonus action. Moving does not provoke opportunity attacks for the rest of this turn.' }),
  throw_item: A({ id: 'throw_item', name: 'Throw', icon: '☄️', cost: 'action', kind: 'utility', target: 'tile', range: 6, radius: 1, attribute: 'might', description: 'Hurl a flask, healing potion, or improvised stone up to 30 ft (6 cells). Splash Healing Draughts to revive downed allies or shatter Oil/Alchemist\'s Fire to trigger elemental chains!' }),

  // Iconic Reactions (D&D 5e / BG3 Reaction System)
  shield_reaction: A({ id: 'shield_reaction', name: 'Shield', icon: '🛡️✨', cost: 'reaction', kind: 'buff', target: 'self', range: 0, attribute: 'intellect', applies: makeCondition('warded', 1), description: 'An invisible barrier of magical force erupts to protect you (Reaction). When hit by an attack, gain +5 Defense to turn hits into misses.' }),
  riposte: A({ id: 'riposte', name: 'Riposte', icon: '⚔️↩️', cost: 'reaction', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8', damageType: 'slashing', description: 'When a hostile misses you with a melee attack, spend your reaction to retaliate with an immediate counter-strike.' }),
  uncanny_dodge: A({ id: 'uncanny_dodge', name: 'Uncanny Dodge', icon: '💨🤸', cost: 'reaction', kind: 'buff', target: 'self', range: 0, attribute: 'agility', description: 'When an attacker hits you with an attack, use your reaction to halve the attack incoming damage.' }),

  // Vanguard
  cleaving_strike: A({ id: 'cleaving_strike', name: 'Cleaving Strike', icon: '⚔️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d10', damageType: 'slashing', description: 'A heavy two-handed blow.' }),
  second_wind: A({ id: 'second_wind', name: 'Second Wind', icon: '❤️‍🔥', cost: 'bonus', kind: 'heal', target: 'self', range: 0, attribute: 'resilience', dice: '1d10+1', uses: 1, recharge: 'short_rest', description: 'Grit your teeth and recover health (1/Short Rest).' }),
  javelin: A({ id: 'javelin', name: 'Javelin', icon: '🗡️', cost: 'action', kind: 'attack', target: 'enemy', range: 6, attribute: 'might', dice: '1d6', damageType: 'piercing', description: 'Hurl a javelin at a distant foe.' }),
  shield_slam: A({ id: 'shield_slam', name: 'Shield Slam', icon: '🛡️', cost: 'bonus', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8', damageType: 'bludgeoning', applies: makeCondition('prone', 1), uses: 2, recharge: 'short_rest', description: 'Slam your heavy shield into a foe, dealing bludgeoning damage and staggering them prone (2/Short Rest).' }),
  whirlwind: A({ id: 'whirlwind', name: 'Whirlwind', icon: '🌪️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, radius: 1, attribute: 'might', dice: '2d8', damageType: 'slashing', uses: 2, recharge: 'short_rest', description: 'Spin in a lethal 360° circle, striking all adjacent foes with immense momentum (2/Short Rest).' }),

  // Shadowblade
  twin_daggers: A({ id: 'twin_daggers', name: 'Twin Daggers', icon: '🔪', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '1d6', damageType: 'piercing', description: 'Quick strikes. +2d6 Ambush damage if hidden or an ally is adjacent to the target.' }),
  shortbow: A({ id: 'shortbow', name: 'Shortbow', icon: '🏹', cost: 'action', kind: 'attack', target: 'enemy', range: 12, attribute: 'agility', dice: '1d6', damageType: 'piercing', description: 'A ranged shot. Ambush damage applies when hidden.' }),
  vanish: A({ id: 'vanish', name: 'Vanish', icon: '🌫️', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('hidden', 2), description: 'Slip into the shadows (Hidden).' }),
  envenomed_strike: A({ id: 'envenomed_strike', name: 'Envenomed Strike', icon: '🧪', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '1d6+2', damageType: 'piercing', applies: makeCondition('poisoned', 2), uses: 2, recharge: 'short_rest', description: 'Stab with venomous daggers that course deadly poison through your target veins (2/Short Rest).' }),
  shadow_step: A({ id: 'shadow_step', name: 'Shadow Step', icon: '👤', cost: 'bonus', kind: 'utility', target: 'tile', range: 6, attribute: 'agility', applies: makeCondition('hidden', 2), uses: 2, recharge: 'short_rest', description: 'Teleport up to 30 ft (6 cells) through the shadows and vanish into stealth for 2 turns (2/Short Rest).' }),

  // Arcanist
  ember_bolt: A({ id: 'ember_bolt', name: 'Ember Bolt', icon: '☄️', cost: 'action', kind: 'attack', target: 'enemy', range: 10, attribute: 'intellect', dice: '1d10', damageType: 'fire', description: 'A streak of fire. Ignites flammable things.' }),
  frost_nova: A({ id: 'frost_nova', name: 'Frost Nova', icon: '❄️', cost: 'action', kind: 'save', target: 'any', range: 8, radius: 2, attribute: 'intellect', saveAttribute: 'agility', dice: '2d6', damageType: 'cold', applies: makeCondition('frozen', 1), uses: 2, recharge: 'long_rest', description: 'Burst of freezing blizzard ice in radius 2. Agility save for half; failures are Frozen (2/Long Rest).' }),
  arcane_ward: A({ id: 'arcane_ward', name: 'Arcane Ward', icon: '🔷', cost: 'bonus', kind: 'buff', target: 'ally', range: 6, attribute: 'intellect', applies: makeCondition('warded', 3), uses: 2, recharge: 'long_rest', description: 'Shield an ally: +2 Defense for 3 turns (2/Long Rest).' }),
  scorch: A({ id: 'scorch', name: 'Scorch', icon: '🔥', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '2d6', damageType: 'fire', applies: makeCondition('burning', 2), uses: 2, recharge: 'long_rest', description: 'Hurl a searing ray of intense heat that sets the target ablaze with ongoing fire (2/Long Rest).' }),
  chain_lightning: A({ id: 'chain_lightning', name: 'Chain Lightning', icon: '⚡', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '2d8', damageType: 'force', uses: 2, recharge: 'long_rest', description: 'Unleash brilliant violet lightning that strikes your primary target and arcs to up to 2 nearby foes within 4 cells (2/Long Rest).' }),

  // Warden
  sanctified_mace: A({ id: 'sanctified_mace', name: 'Sanctified Mace', icon: '🔨', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8', damageType: 'bludgeoning', description: 'A blessed blow.' }),
  radiant_mend: A({ id: 'radiant_mend', name: 'Radiant Mend', icon: '💛', cost: 'bonus', kind: 'heal', target: 'ally', range: 6, attribute: 'awareness', dice: '1d8', uses: 3, recharge: 'long_rest', description: 'Heal an ally at range (3/Long Rest).' }),
  searing_light: A({ id: 'searing_light', name: 'Searing Light', icon: '🌟', cost: 'action', kind: 'save', target: 'enemy', range: 10, attribute: 'awareness', saveAttribute: 'agility', dice: '1d10', damageType: 'radiant', description: 'Radiance falls on a foe (Agility save for half).' }),
  benediction: A({ id: 'benediction', name: 'Benediction', icon: '✨', cost: 'action', kind: 'buff', target: 'ally', range: 6, attribute: 'awareness', applies: makeCondition('blessed', 3), uses: 2, recharge: 'long_rest', description: 'Bless an ally: +2 attacks and saves for 3 turns (2/Long Rest).' }),
  healing_word: A({ id: 'healing_word', name: 'Healing Word', icon: '✨', cost: 'bonus', kind: 'heal', target: 'ally', range: 10, attribute: 'awareness', dice: '2d6', uses: 2, recharge: 'long_rest', description: 'Whisper a sacred benediction across the battlefield to restore an ally health (2/Long Rest).' }),
  divine_smite: A({ id: 'divine_smite', name: 'Divine Smite', icon: '⚡', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8', damageType: 'radiant', uses: 2, recharge: 'long_rest', description: 'Channel celestial wrath through your weapon, calling down a radiant pillar for massive devastation (2/Long Rest).' }),

  // Subclass: Juggernaut
  iron_bulwark: A({ id: 'iron_bulwark', name: 'Iron Bulwark', icon: '🛡️', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'resilience', applies: makeCondition('iron_bulwark', 3), uses: 2, recharge: 'short_rest', description: 'Enter an impregnable stance: +3 Defense for 3 turns (2/Short Rest).' }),
  earthshaker: A({ id: 'earthshaker', name: 'Earthshaker', icon: '💥', cost: 'action', kind: 'save', target: 'any', range: 4, radius: 2, attribute: 'might', saveAttribute: 'agility', dice: '3d8', damageType: 'bludgeoning', applies: makeCondition('prone', 1), uses: 1, recharge: 'long_rest', description: 'Leap to target tile and slam the earth in radius 2: 3d8 bludgeoning damage (Agility save for half) and knocks enemies Prone on fail (1/Long Rest).' }),

  // Subclass: Berserker
  blood_rage: A({ id: 'blood_rage', name: 'Blood Rage', icon: '🩸', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'might', applies: makeCondition('raged', 3), uses: 2, recharge: 'long_rest', description: 'Enter a 3-turn Blood Rage: melee attacks gain Advantage and +3 damage, and you take 50% reduced physical damage (2/Long Rest).' }),
  reckless_cleave: A({ id: 'reckless_cleave', name: 'Reckless Cleave', icon: '🪓', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d10', damageType: 'slashing', description: 'A savage swing made with Advantage, dealing 2d10 + Might slashing damage.' }),
  execute: A({ id: 'execute', name: 'Execute', icon: '💀', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '3d10', damageType: 'slashing', uses: 1, recharge: 'long_rest', description: 'A merciless execution blow dealing 3d10 + Might slashing damage—doubled against foes at or below 35% HP (1/Long Rest).' }),
  deathless_fury: A({ id: 'deathless_fury', name: 'Deathless Fury', icon: '🔥', cost: 'bonus', kind: 'heal', target: 'self', range: 0, attribute: 'resilience', dice: '2d10+4', uses: 1, recharge: 'long_rest', description: 'Channel pure rage to shrug off lethal injury, instantly recovering 2d10+4 + Resilience HP (1/Long Rest).' }),

  // Subclass: Assassin
  death_mark: A({ id: 'death_mark', name: 'Death Mark', icon: '🎯', cost: 'bonus', kind: 'buff', target: 'enemy', range: 8, attribute: 'agility', applies: makeCondition('death_marked', 2), uses: 2, recharge: 'short_rest', description: 'Mark a target for 2 turns: all attacks against them gain Advantage and deal +50% damage (2/Short Rest).' }),
  fan_of_knives: A({ id: 'fan_of_knives', name: 'Fan of Knives', icon: '🗡️', cost: 'action', kind: 'save', target: 'any', range: 6, radius: 2, attribute: 'agility', saveAttribute: 'agility', dice: '3d6', damageType: 'piercing', applies: makeCondition('poisoned', 2), uses: 1, recharge: 'long_rest', description: 'Hurl poison-coated knives in radius 2: 3d6 piercing damage (Agility save for half) and Poisoned for 2 turns on fail (1/Long Rest).' }),

  // Subclass: Shadow-Dancer
  smoke_veil: A({ id: 'smoke_veil', name: 'Smoke Veil', icon: '💨', cost: 'bonus', kind: 'buff', target: 'self', range: 0, radius: 2, attribute: 'agility', applies: makeCondition('hidden', 2), uses: 2, recharge: 'short_rest', description: 'Shatter a smoke pellet: Blind hostiles within 2 cells for 1 turn and vanish into Hidden for 2 turns (2/Short Rest).' }),
  mirage_strike: A({ id: 'mirage_strike', name: 'Mirage Strike', icon: '🪞', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '2d6+2', damageType: 'piercing', description: 'Strike for 2d6+2 + Agility piercing damage and leap backward up to 3 cells out of melee reach.' }),
  shadow_clone: A({ id: 'shadow_clone', name: 'Shadow Clone', icon: '👥', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('shadow_clone', 2), uses: 1, recharge: 'long_rest', description: 'Weave an illusory shadow decoy that grants +3 Defense for 2 turns (1/Long Rest).' }),
  blade_waltz: A({ id: 'blade_waltz', name: 'Blade Waltz', icon: '⚔️', cost: 'action', kind: 'attack', target: 'any', range: 4, radius: 2, attribute: 'agility', dice: '2d8', damageType: 'slashing', uses: 1, recharge: 'long_rest', description: 'Dash between up to 3 hostiles in the target zone (radius 2), striking each for 2d8 + Agility slashing damage (1/Long Rest).' }),

  // Subclass: Evoker
  fireball: A({ id: 'fireball', name: 'Fireball', icon: '💥', cost: 'action', kind: 'save', target: 'any', range: 10, radius: 2, attribute: 'intellect', saveAttribute: 'agility', dice: '4d6', damageType: 'fire', applies: makeCondition('burning', 2), uses: 1, recharge: 'long_rest', description: 'Detonate a roaring sphere of flame in radius 2 (10 ft): 4d6 fire damage (Agility save for half) and Burning for 2 turns on fail (1/Long Rest).' }),
  meteor_strike: A({ id: 'meteor_strike', name: 'Meteor Strike', icon: '☄️', cost: 'action', kind: 'save', target: 'any', range: 12, radius: 3, attribute: 'intellect', saveAttribute: 'agility', dice: '5d8', damageType: 'fire', applies: makeCondition('burning', 2), uses: 1, recharge: 'long_rest', description: 'Call down a celestial meteor in radius 3: 5d8 fire damage (Agility save for half) and Burning for 2 turns on fail (1/Long Rest).' }),

  // Subclass: Chronoturge
  temporal_haste: A({ id: 'temporal_haste', name: 'Temporal Haste', icon: '⌛', cost: 'bonus', kind: 'buff', target: 'ally', range: 6, attribute: 'intellect', applies: makeCondition('hasted', 2), uses: 2, recharge: 'long_rest', description: 'Accelerate an ally for 2 turns: +1 Action, +3 Speed, and +2 to attacks and saving throws (2/Long Rest).' }),
  time_dilation: A({ id: 'time_dilation', name: 'Time Dilation', icon: '⏳', cost: 'action', kind: 'save', target: 'enemy', range: 8, attribute: 'intellect', saveAttribute: 'resilience', applies: makeCondition('slowed', 2), uses: 2, recharge: 'long_rest', description: 'Warp time around a hostile (Resilience save): halves movement speed and prevents Bonus Actions & Reactions for 2 turns (2/Long Rest).' }),
  stasis_lock: A({ id: 'stasis_lock', name: 'Stasis Lock', icon: '🛑', cost: 'action', kind: 'save', target: 'enemy', range: 8, attribute: 'intellect', saveAttribute: 'resilience', applies: makeCondition('stunned', 1), uses: 1, recharge: 'long_rest', description: 'Trap a foe in zero-time stasis (Resilience save), Stunning them for 1 turn (1/Long Rest).' }),
  chronos_collapse: A({ id: 'chronos_collapse', name: 'Chronos Collapse', icon: '🌌', cost: 'action', kind: 'save', target: 'any', range: 8, radius: 2, attribute: 'intellect', saveAttribute: 'resilience', dice: '4d8', damageType: 'force', applies: makeCondition('stunned', 1), uses: 1, recharge: 'long_rest', description: 'Collapse spacetime in radius 2: 4d8 force damage (Resilience save for half); failed targets are pulled toward center and Stunned (1/Long Rest).' }),

  // Subclass: Templar
  radiant_retribution: A({ id: 'radiant_retribution', name: 'Radiant Retribution', icon: '☀️', cost: 'bonus', kind: 'attack', target: 'enemy', range: 6, attribute: 'awareness', dice: '1d10+2', damageType: 'radiant', uses: 2, recharge: 'long_rest', description: 'Smite a distant foe with a bolt of heavenly retribution for 1d10+2 + Awareness radiant damage (2/Long Rest).' }),
  holy_brand: A({ id: 'holy_brand', name: 'Holy Brand', icon: '⚜️', cost: 'bonus', kind: 'buff', target: 'enemy', range: 8, attribute: 'awareness', applies: makeCondition('holy_branded', 3), uses: 2, recharge: 'long_rest', description: 'Brand a creature with golden runes for 3 turns; allies heal +4 HP whenever striking the branded foe (2/Long Rest).' }),
  sunburst_slam: A({ id: 'sunburst_slam', name: 'Sunburst Slam', icon: '🌟', cost: 'action', kind: 'save', target: 'any', range: 5, radius: 2, attribute: 'might', saveAttribute: 'resilience', dice: '3d10', damageType: 'radiant', applies: makeCondition('blinded', 1), uses: 1, recharge: 'long_rest', description: 'Leap to target tile and unleash radiant light in radius 2: 3d10 radiant damage (Resilience save for half), Blinding and knocking foes Prone on fail (1/Long Rest).' }),

  // Subclass: Lifebringer
  sanctuary_field: A({ id: 'sanctuary_field', name: 'Sanctuary Field', icon: '🕊️', cost: 'action', kind: 'buff', target: 'ally', range: 6, attribute: 'awareness', applies: makeCondition('sanctified', 3), uses: 2, recharge: 'long_rest', description: 'Surround an ally in celestial grace for 3 turns: +3 Defense and 3 HP regeneration per turn (2/Long Rest).' }),
  mass_restoration: A({ id: 'mass_restoration', name: 'Mass Restoration', icon: '💖', cost: 'action', kind: 'heal', target: 'ally', range: 8, radius: 3, attribute: 'awareness', dice: '3d6+4', uses: 1, recharge: 'long_rest', description: 'Restore 3d6+4 + Awareness HP to all allies in radius 3 and cleanse negative conditions (1/Long Rest).' }),
  divine_intervention: A({ id: 'divine_intervention', name: 'Divine Intervention', icon: '👑', cost: 'action', kind: 'heal', target: 'self', range: 0, radius: 12, attribute: 'awareness', dice: '3d8+6', applies: makeCondition('blessed', 3), uses: 1, recharge: 'long_rest', description: 'Call upon divine providence: heal party members 3d8+6 + Awareness HP, grant +20 Temp HP, cleanse ailments, and grant Blessed for 3 turns (1/Long Rest).' }),

  // ─────────────────────────────────────────── Ranger Abilities
  hunters_mark: A({ id: 'hunters_mark', name: "Hunter's Mark", icon: '🏹', cost: 'bonus', kind: 'buff', target: 'enemy', range: 10, attribute: 'awareness', applies: makeCondition('marked', 3), uses: 3, recharge: 'long_rest', description: 'Mark a quarry for 3 turns: attacks against the marked foe deal +1d6 bonus damage (3/Long Rest).' }),
  pinning_shot: A({ id: 'pinning_shot', name: 'Pinning Shot', icon: '🎯', cost: 'action', kind: 'attack', target: 'enemy', range: 12, attribute: 'agility', dice: '1d8', damageType: 'piercing', applies: makeCondition('rooted', 1), description: 'Shoot a barbed shaft into the enemy leg, dealing 1d8 + Agility piercing damage and Pinned (0 movement for 1 turn).' }),
  ensnaring_grasp: A({ id: 'ensnaring_grasp', name: 'Ensnaring Grasp', icon: '🌿', cost: 'action', kind: 'save', target: 'enemy', range: 8, attribute: 'awareness', saveAttribute: 'agility', dice: '1d6', damageType: 'piercing', applies: makeCondition('prone', 1), uses: 2, recharge: 'short_rest', description: 'Conjure thorny brambles that deal 1d6 piercing damage (Agility save for half) and knock the foe Prone on fail (2/Short Rest).' }),
  volley_of_arrows: A({ id: 'volley_of_arrows', name: 'Volley of Arrows', icon: '🌧️', cost: 'action', kind: 'attack', target: 'any', range: 10, radius: 2, attribute: 'agility', dice: '2d8', damageType: 'piercing', uses: 2, recharge: 'short_rest', description: 'Rain a storm of arrows in radius 2, striking all hostiles caught within for 2d8 + Agility piercing damage (2/Short Rest).' }),
  umbral_strike: A({ id: 'umbral_strike', name: 'Umbral Strike', icon: '🌑', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'agility', dice: '2d8', damageType: 'piercing', description: 'Fire a gloom-imbued arrow with Advantage, dealing 2d8 + Agility piercing damage.' }),
  shadow_walk: A({ id: 'shadow_walk', name: 'Shadow Walk', icon: '👤', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('hidden', 2), uses: 2, recharge: 'short_rest', description: 'Dissolve into forest mist and shadow, becoming Hidden for 2 turns (2/Short Rest).' }),
  stalkers_flurry: A({ id: 'stalkers_flurry', name: "Stalker's Flurry", icon: '⚡', cost: 'action', kind: 'attack', target: 'enemy', range: 10, attribute: 'agility', dice: '3d8', damageType: 'piercing', uses: 1, recharge: 'long_rest', description: 'Rapidly loose three lethal arrows at one target for 3d8 + Agility piercing damage (1/Long Rest).' }),
  spiritual_wolf_bite: A({ id: 'spiritual_wolf_bite', name: 'Spirit Wolf Bite', icon: '🐺', cost: 'bonus', kind: 'attack', target: 'enemy', range: 6, attribute: 'awareness', dice: '1d8+2', damageType: 'force', applies: makeCondition('prone', 1), uses: 2, recharge: 'short_rest', description: 'Command your spectral wolf to lunge for 1d8+2 + Awareness force damage and knock the foe Prone (2/Short Rest).' }),
  call_of_the_wild: A({ id: 'call_of_the_wild', name: 'Call of the Wild', icon: '🦅', cost: 'action', kind: 'buff', target: 'self', range: 0, radius: 12, attribute: 'awareness', applies: makeCondition('call_of_the_wild', 3), uses: 1, recharge: 'long_rest', description: 'Unleash nature’s primal call: all party members gain +3 Speed and +2 to attacks and saves for 3 turns (1/Long Rest).' }),

  // ─────────────────────────────────────────── Bard Abilities
  vicious_mockery: A({ id: 'vicious_mockery', name: 'Vicious Mockery', icon: '🎭', cost: 'action', kind: 'save', target: 'enemy', range: 8, attribute: 'presence', saveAttribute: 'awareness', dice: '1d4+2', damageType: 'psychic', applies: makeCondition('viciously_mocked', 1), description: 'Psychic mockery (Awareness save): 1d4+2 psychic damage (half on save) and Rattled (Disadvantage on attacks for 1 turn).' }),
  bardic_inspiration: A({ id: 'bardic_inspiration', name: 'Bardic Inspiration', icon: '🎵', cost: 'bonus', kind: 'buff', target: 'ally', range: 8, attribute: 'presence', applies: makeCondition('blessed', 3), uses: 3, recharge: 'short_rest', description: 'Inspire a companion with an uplifting melody: +2 to attacks and saving throws for 3 turns (3/Short Rest).' }),
  dissonant_whispers: A({ id: 'dissonant_whispers', name: 'Dissonant Whispers', icon: '🎶', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'presence', dice: '2d6', damageType: 'psychic', description: 'Whisper a discordant melody, dealing 2d6 + Presence psychic damage.' }),
  extra_strike: A({ id: 'extra_strike', name: 'Battle Flourish', icon: '⚔️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '1d8+2', damageType: 'slashing', description: 'A flamboyant dueling strike dealing 1d8+2 + Agility slashing damage.' }),
  heroic_ballad: A({ id: 'heroic_ballad', name: 'Heroic Ballad', icon: '🎺', cost: 'bonus', kind: 'buff', target: 'ally', range: 6, attribute: 'presence', applies: makeCondition('blessed', 2), uses: 2, recharge: 'short_rest', description: 'Sing an ancient saga of glory, granting +2 to attacks and saves for 2 turns (2/Short Rest).' }),
  battle_roar: A({ id: 'battle_roar', name: 'Battle Roar', icon: '🦁', cost: 'action', kind: 'save', target: 'any', range: 4, radius: 2, attribute: 'presence', saveAttribute: 'resilience', dice: '2d6', damageType: 'force', applies: makeCondition('prone', 1), uses: 1, recharge: 'short_rest', description: 'Thundering war cry in radius 2: 2d6 force damage (Resilience save for half) and knocks foes Prone on fail (1/Short Rest).' }),
  hypnotic_pattern: A({ id: 'hypnotic_pattern', name: 'Hypnotic Pattern', icon: '✨', cost: 'action', kind: 'save', target: 'any', range: 8, radius: 2, attribute: 'presence', saveAttribute: 'awareness', applies: makeCondition('stunned', 1), uses: 1, recharge: 'long_rest', description: 'Swirling mesmerizing lights in radius 2 (Awareness save): Stuns hostiles for 1 turn (1/Long Rest).' }),
  words_of_creation: A({ id: 'words_of_creation', name: 'Words of Creation', icon: '📜', cost: 'action', kind: 'heal', target: 'ally', range: 8, radius: 3, attribute: 'presence', dice: '3d8+4', applies: makeCondition('blessed', 2), uses: 1, recharge: 'long_rest', description: 'Restore 3d8+4 + Presence HP to allies in radius 3, cleanse ailments, and grant Blessed for 2 turns (1/Long Rest).' }),

  // ─────────────────────────────────────────── Warlock Abilities
  eldritch_blast: A({ id: 'eldritch_blast', name: 'Eldritch Blast', icon: '👁️', cost: 'action', kind: 'attack', target: 'enemy', range: 10, attribute: 'presence', dice: '1d10', damageType: 'force', description: 'A crackling beam of violet force energy dealing 1d10 + Presence damage.' }),
  hellish_rebuke: A({ id: 'hellish_rebuke', name: 'Hellish Rebuke', icon: '🔥', cost: 'bonus', kind: 'attack', target: 'enemy', range: 8, attribute: 'presence', dice: '2d10', damageType: 'fire', applies: makeCondition('burning', 2), uses: 2, recharge: 'short_rest', description: 'Channel wrathful hellfire dealing 2d10 + Presence fire damage and Burning for 2 turns (2/Short Rest).' }),
  hex: A({ id: 'hex', name: 'Hex', icon: '🧿', cost: 'bonus', kind: 'buff', target: 'enemy', range: 8, attribute: 'presence', applies: makeCondition('hexed', 3), uses: 2, recharge: 'short_rest', description: 'Curse a creature for 3 turns: attacks against it deal +1d6 necrotic damage and it suffers Disadvantage on attacks (2/Short Rest).' }),
  scorching_ray: A({ id: 'scorching_ray', name: 'Scorching Ray', icon: '☄️', cost: 'action', kind: 'attack', target: 'enemy', range: 10, attribute: 'presence', dice: '3d6', damageType: 'fire', uses: 2, recharge: 'short_rest', description: 'Hurl three concentrated rays of fiery vengeance at your target (2/Short Rest - Pact Magic).' }),
  hurl_through_hell: A({ id: 'hurl_through_hell', name: 'Hurl Through Hell', icon: '🌋', cost: 'action', kind: 'attack', target: 'enemy', range: 6, attribute: 'presence', dice: '4d10', damageType: 'psychic', applies: makeCondition('stunned', 1), uses: 1, recharge: 'long_rest', description: 'Instantly banish a foe through the horrifying nightmare planes of hell before returning them reeling (1/Long Rest).' }),
  shadow_blade: A({ id: 'shadow_blade', name: 'Shadow Blade', icon: '🗡️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'presence', dice: '2d8', damageType: 'psychic', description: 'Strike with a blade woven of solidified darkness that shears through physical armor.' }),
  soul_rend: A({ id: 'soul_rend', name: 'Soul Rend', icon: '💀', cost: 'action', kind: 'attack', target: 'enemy', range: 6, attribute: 'presence', dice: '3d8', damageType: 'necrotic', uses: 1, recharge: 'long_rest', description: 'Rend the soul of your victim, dealing necrotic devastation and siphoning 50% of damage dealt back as health (1/Long Rest).' }),

  // ─────────────────────────────────────────── Monk Abilities
  flurry_of_blows: A({ id: 'flurry_of_blows', name: 'Flurry of Blows', icon: '👊', cost: 'bonus', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '2d6', damageType: 'bludgeoning', description: 'Deliver two lightning-fast unarmed martial strikes in rapid succession.' }),
  stunning_strike: A({ id: 'stunning_strike', name: 'Stunning Strike', icon: '💫', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '1d8', damageType: 'bludgeoning', applies: makeCondition('stunned', 1), uses: 2, recharge: 'short_rest', description: 'Strike a pressure point along the foe ki meridian, stunning them for 1 turn (2/Short Rest - Ki).' }),
  step_of_the_wind: A({ id: 'step_of_the_wind', name: 'Step of the Wind', icon: '💨', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('blessed', 1), uses: 2, recharge: 'short_rest', description: 'Lighten your body with ki: double your movement and disengage freely from melee (2/Short Rest - Ki).' }),
  wholeness_of_body: A({ id: 'wholeness_of_body', name: 'Wholeness of Body', icon: '🧘', cost: 'bonus', kind: 'heal', target: 'self', range: 0, attribute: 'resilience', dice: '2d8+3', uses: 1, recharge: 'long_rest', description: 'Align your chakras to recover hit points and cleanse poison, burning, or frozen effects (1/Long Rest).' }),
  open_hand_slam: A({ id: 'open_hand_slam', name: 'Open Hand Slam', icon: '💥', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8', damageType: 'bludgeoning', applies: makeCondition('prone', 1), uses: 2, recharge: 'short_rest', description: 'A devastating palm thrust that sends the opponent skidding backward and knocks them prone (2/Short Rest - Ki).' }),
  quivering_palm: A({ id: 'quivering_palm', name: 'Quivering Palm', icon: '⚡', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '4d10', damageType: 'force', uses: 1, recharge: 'long_rest', description: 'Impart imperceptible lethal vibrations through the target chest, triggering catastrophic shockwaves (1/Long Rest).' }),
  shadow_teleport: A({ id: 'shadow_teleport', name: 'Shadow Step', icon: '👤', cost: 'bonus', kind: 'utility', target: 'tile', range: 6, attribute: 'agility', applies: makeCondition('hidden', 2), uses: 2, recharge: 'short_rest', description: 'Teleport up to 30 ft (6 cells) through shadow and emerge Hidden for 2 turns (2/Short Rest).' }),

  // ─────────────────────────────────────────── Racial Abilities
  dragon_breath: A({ id: 'dragon_breath', name: 'Dragon Breath', icon: '🐉', cost: 'action', kind: 'save', target: 'any', range: 5, radius: 2, attribute: 'might', saveAttribute: 'agility', dice: '2d6', damageType: 'fire', applies: makeCondition('burning', 1), uses: 1, recharge: 'short_rest', description: 'Exhale elemental flame in radius 2: 2d6 fire damage (Agility save for half) and Burning for 1 turn on fail (1/Short Rest).' }),
  fey_step: A({ id: 'fey_step', name: 'Fey Step', icon: '🌀', cost: 'bonus', kind: 'utility', target: 'tile', range: 6, attribute: 'agility', uses: 1, recharge: 'short_rest', description: 'Step through the planar boundary and teleport up to 30 ft (6 cells) to an unoccupied tile you can see as a bonus action (1/Short Rest).' }),

  // Enemy abilities
  rusty_scimitar: A({ id: 'rusty_scimitar', name: 'Rusty Scimitar', icon: '🗡️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '1d6', damageType: 'slashing', description: '' }),
  crude_bow: A({ id: 'crude_bow', name: 'Crude Bow', icon: '🏹', cost: 'action', kind: 'attack', target: 'enemy', range: 10, attribute: 'agility', dice: '1d6', damageType: 'piercing', description: '' }),
  ghoul_claws: A({ id: 'ghoul_claws', name: 'Ashen Claws', icon: '🦴', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d6', damageType: 'slashing', applies: makeCondition('poisoned', 2), description: '' }),
  hollow_flame: A({ id: 'hollow_flame', name: 'Hollow Flame', icon: '🔥', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '1d8', damageType: 'fire', description: '' }),
  runic_blade: A({ id: 'runic_blade', name: 'Runic Blade', icon: '⚔️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d10', damageType: 'slashing', description: '' }),
  void_rend: A({ id: 'void_rend', name: 'Void Rend', icon: '🌀', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '2d6', damageType: 'necrotic', description: '' }),
  bog_slam: A({ id: 'bog_slam', name: 'Bog Slam', icon: '🪨', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8+1', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: '' }),
  golem_slam: A({ id: 'golem_slam', name: 'Chrono Slam', icon: '⚙️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8', damageType: 'bludgeoning', description: '' }),
  chrono_beam: A({ id: 'chrono_beam', name: 'Chrono Beam', icon: '⏳', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '2d6', damageType: 'force', applies: makeCondition('stunned', 1), description: '' }),

  // Tier 2 & Tier 3 Elite Abilities
  shadow_claw: A({ id: 'shadow_claw', name: 'Shadow Claw', icon: '🦇', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8+2', damageType: 'necrotic', description: 'A withered strike imbued with freezing grave energy.' }),
  life_drain: A({ id: 'life_drain', name: 'Life Drain', icon: '💀', cost: 'action', kind: 'attack', target: 'enemy', range: 4, attribute: 'intellect', dice: '1d8+2', damageType: 'necrotic', description: 'Siphon the vital essence of a living foe to mend grave injuries.' }),
  fire_breath: A({ id: 'fire_breath', name: 'Fire Breath', icon: '🔥', cost: 'action', kind: 'attack', target: 'any', range: 6, radius: 1, attribute: 'might', dice: '2d8', damageType: 'fire', applies: makeCondition('burning', 2), description: 'Unleash a searing torrent of draconic fire.' }),
  drake_bite: A({ id: 'drake_bite', name: 'Drake Bite', icon: '🦷', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d6+2', damageType: 'piercing', description: 'Snap heavy draconic jaws down upon the prey.' }),
  chilling_touch: A({ id: 'chilling_touch', name: 'Chilling Touch', icon: '❄️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8+2', damageType: 'cold', applies: makeCondition('frozen', 1), description: 'A frostbitten grasp that freezes the target veins.' }),
  frost_flurry: A({ id: 'frost_flurry', name: 'Frost Flurry', icon: '🌨️', cost: 'action', kind: 'attack', target: 'enemy', range: 6, attribute: 'agility', dice: '2d6+1', damageType: 'cold', description: 'Loose jagged ice shards from frozen fingertips.' }),
  troll_smash: A({ id: 'troll_smash', name: 'Troll Smash', icon: '🔨', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8+3', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'A thundering bludgeoning blow that smashes foes to the ground.' }),
  boulder_throw: A({ id: 'boulder_throw', name: 'Boulder Throw', icon: '🪨', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'might', dice: '2d6+3', damageType: 'bludgeoning', description: 'Hurl a jagged slab of stone with terrifying brute force.' }),
  corrosive_hex: A({ id: 'corrosive_hex', name: 'Corrosive Hex', icon: '🧪', cost: 'action', kind: 'attack', target: 'enemy', range: 7, attribute: 'presence', dice: '2d6+2', damageType: 'poison', applies: makeCondition('poisoned', 2), description: 'Spit a foul bog curse that dissolves flesh and armor.' }),
  fetid_claw: A({ id: 'fetid_claw', name: 'Fetid Claw', icon: '💅', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '1d8+2', damageType: 'slashing', description: 'Rake with muck-encrusted witch claws.' }),
  shadow_lunge: A({ id: 'shadow_lunge', name: 'Shadow Lunge', icon: '🐺', cost: 'action', kind: 'attack', target: 'enemy', range: 4, attribute: 'agility', dice: '2d6+2', damageType: 'piercing', applies: makeCondition('prone', 1), description: 'Leap silently from darkness to drag the prey down.' }),
  savage_bite: A({ id: 'savage_bite', name: 'Savage Bite', icon: '🩸', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8+2', damageType: 'piercing', description: 'Bite deep into flesh with savage ferocity.' }),
  astral_glaive: A({ id: 'astral_glaive', name: 'Astral Glaive', icon: '✨', cost: 'action', kind: 'attack', target: 'enemy', range: 2, attribute: 'agility', dice: '2d8+3', damageType: 'force', description: 'Strike with a shimmering cosmic polearm that bends dimensions.' }),
  phase_step: A({ id: 'phase_step', name: 'Phase Step', icon: '🌌', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('warded', 2), description: 'Phase partially out of reality, gaining deflection against incoming strikes.' }),
  solar_cleave: A({ id: 'solar_cleave', name: 'Solar Cleave', icon: '☀️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8+3', damageType: 'radiant', description: 'A radiant greatsword sweep charged with the searing light of the dawn.' }),
  radiant_aegis: A({ id: 'radiant_aegis', name: 'Radiant Aegis', icon: '🛡️', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'resilience', applies: makeCondition('warded', 2), description: 'Conjure a shimmering golden force shield.' }),
  root_tangle: A({ id: 'root_tangle', name: 'Root Tangle', icon: '🌿', cost: 'action', kind: 'attack', target: 'enemy', range: 6, radius: 1, attribute: 'might', dice: '2d6+3', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'Erupt thick ancient roots from the earth to crush and bind foes.' }),
  timber_crush: A({ id: 'timber_crush', name: 'Timber Crush', icon: '🪵', cost: 'action', kind: 'attack', target: 'enemy', range: 2, attribute: 'might', dice: '3d8+3', damageType: 'bludgeoning', description: 'Sweep an entire tree-trunk arm across the front line.' }),
  magma_fissure: A({ id: 'magma_fissure', name: 'Magma Fissure', icon: '🌋', cost: 'action', kind: 'attack', target: 'any', range: 6, radius: 1, attribute: 'might', dice: '3d8', damageType: 'fire', applies: makeCondition('burning', 2), description: 'Shatter the floor, releasing a geyser of molten magma.' }),
  lava_slam: A({ id: 'lava_slam', name: 'Lava Slam', icon: '🔥', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d10+3', damageType: 'fire', description: 'Slam heavy volcanic fists down with explosive heat.' }),
  glacial_breath: A({ id: 'glacial_breath', name: 'Glacial Breath', icon: '🧊', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 1, attribute: 'resilience', dice: '3d8', damageType: 'cold', applies: makeCondition('frozen', 1), description: 'Exhale a howling cone of sub-zero blizzard air.' }),
  tail_sweep: A({ id: 'tail_sweep', name: 'Tail Sweep', icon: '🐉', cost: 'action', kind: 'attack', target: 'enemy', range: 2, radius: 1, attribute: 'might', dice: '2d8+2', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'Whip a spiked icy tail in a broad arc, sweeping enemies off their feet.' }),

  // Tier 4 Boss Abilities (Legendary & Thematic)
  necrotic_cataclysm: A({ id: 'necrotic_cataclysm', name: 'Necrotic Cataclysm', icon: '💀', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'intellect', dice: '4d8+4', damageType: 'necrotic', applies: makeCondition('poisoned', 2), description: 'Detonate a vortex of screaming souls and necrotic decay across the chamber.' }),
  death_wave: A({ id: 'death_wave', name: 'Death Wave', icon: '🌊', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '3d8+3', damageType: 'necrotic', description: 'Unleash a piercing surge of black death magic.' }),
  calamity_eruption: A({ id: 'calamity_eruption', name: 'Calamity Eruption', icon: '🌋', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'might', dice: '4d10+4', damageType: 'fire', applies: makeCondition('burning', 3), description: 'Summon the heart of the volcano, bathing the battlefield in cataclysmic fire.' }),
  molten_cleave: A({ id: 'molten_cleave', name: 'Molten Cleave', icon: '⚔️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '3d10+4', damageType: 'fire', description: 'A colossal sweeping strike with a greatsword of pure molten magma.' }),
  glacial_rupture: A({ id: 'glacial_rupture', name: 'Glacial Rupture', icon: '❄️', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'resilience', dice: '4d8+4', damageType: 'cold', applies: makeCondition('frozen', 2), description: 'Shatter the glacial ice beneath, freezing all trapped in the shockwave solid.' }),
  absolute_zero_stomp: A({ id: 'absolute_zero_stomp', name: 'Absolute Zero Stomp', icon: '🦶', cost: 'action', kind: 'attack', target: 'enemy', range: 2, attribute: 'might', dice: '3d10+4', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'Bring a massive pillar of blue ice crushing down on foes.' }),
  dimensional_rupture: A({ id: 'dimensional_rupture', name: 'Dimensional Rupture', icon: '🌌', cost: 'action', kind: 'attack', target: 'any', range: 10, radius: 2, attribute: 'intellect', dice: '4d10+4', damageType: 'force', description: 'Tear open the fabric of reality, subjecting foes to cosmic gravity collapse.' }),
  reality_tear: A({ id: 'reality_tear', name: 'Reality Tear', icon: '⚡', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '3d10+4', damageType: 'psychic', applies: makeCondition('stunned', 1), description: 'Fracture the mind of an enemy across infinite dimensions.' }),
  prismatic_shards: A({ id: 'prismatic_shards', name: 'Prismatic Shards', icon: '💎', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'might', dice: '3d8+4', damageType: 'piercing', description: 'Spray explosive crystalline spikes in all directions.' }),
  seismic_tremor: A({ id: 'seismic_tremor', name: 'Seismic Tremor', icon: '💥', cost: 'action', kind: 'attack', target: 'enemy', range: 6, radius: 2, attribute: 'might', dice: '3d8+4', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'A gargantuan stomp that sends shockwaves fracturing stone across the cavern floor.' }),
  radiant_judgment: A({ id: 'radiant_judgment', name: 'Radiant Judgment', icon: '☀️', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'presence', dice: '3d10+4', damageType: 'radiant', applies: makeCondition('warded', 2), description: 'Call down blinding judgment from the solar heavens upon the transgressor.' }),
  solar_flare: A({ id: 'solar_flare', name: 'Solar Flare', icon: '🌟', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'presence', dice: '4d8+4', damageType: 'radiant', applies: makeCondition('burning', 2), description: 'Detonate a celestial nova that blinds and burns all nearby heretics.' }),
  multi_head_snap: A({ id: 'multi_head_snap', name: 'Hydra Multi-Snap', icon: '🐉', cost: 'action', kind: 'attack', target: 'enemy', range: 2, attribute: 'might', dice: '3d8+3', damageType: 'piercing', description: 'Multiple serpent heads strike in rapid synchronization.' }),
  toxic_deluge: A({ id: 'toxic_deluge', name: 'Toxic Deluge', icon: '🧪', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'resilience', dice: '3d8+3', damageType: 'poison', applies: makeCondition('poisoned', 3), description: 'Spew torrents of acidic swamp bile that choke and dissolve foes.' }),
  umbral_thorns: A({ id: 'umbral_thorns', name: 'Umbral Thorns', icon: '🥀', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'intellect', dice: '3d8+3', damageType: 'necrotic', applies: makeCondition('prone', 1), description: 'Corrupt the woodland flora into shadowy barbs that impale and trip foes.' }),
  nightmare_pierce: A({ id: 'nightmare_pierce', name: 'Nightmare Pierce', icon: '🌑', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '3d8+4', damageType: 'psychic', description: 'Drive an ethereal rapier woven of dark dreams through the foe heart.' }),

  // Beasts & Spiders
  dread_maul: A({ id: 'dread_maul', name: 'Dread Maul', icon: '🐾', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d10+3', damageType: 'slashing', applies: makeCondition('prone', 1), description: 'Slam heavy ursine claws down with bone-crushing force.' }),
  savage_roar: A({ id: 'savage_roar', name: 'Savage Roar', icon: '📢', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'presence', applies: makeCondition('warded', 2), description: 'A terrifying bestial roar that rallies ferocity and deflects blows.' }),
  venom_fang: A({ id: 'venom_fang', name: 'Venomous Fang', icon: '🕷️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '2d6+2', damageType: 'piercing', applies: makeCondition('poisoned', 2), description: 'Sink dripping venom fangs into prey to dissolve nerve tissue.' }),
  web_wrap: A({ id: 'web_wrap', name: 'Phase Web', icon: '🕸️', cost: 'action', kind: 'attack', target: 'enemy', range: 5, attribute: 'agility', dice: '1d8+2', damageType: 'force', applies: makeCondition('frozen', 1), description: 'Erupt ethereal silk webs to entangle and immobilize prey.' }),

  // Mind Flayers / Illithids
  mind_blast: A({ id: 'mind_blast', name: 'Mind Blast', icon: '🧠', cost: 'action', kind: 'attack', target: 'any', range: 6, radius: 1, attribute: 'intellect', dice: '3d8+3', damageType: 'psychic', applies: makeCondition('stunned', 1), description: 'Discharge a devastating psionic wave of raw mental force, stunning all caught within.' }),
  tentacle_extract: A({ id: 'tentacle_extract', name: 'Tentacle Extract', icon: '🐙', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'intellect', dice: '3d10+4', damageType: 'psychic', description: 'Latch writhing facial tentacles onto the victim skull to consume vital intellect.' }),
  psionic_shield: A({ id: 'psionic_shield', name: 'Psionic Barrier', icon: '🔮', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'intellect', applies: makeCondition('warded', 2), description: 'Erect an impenetrable barrier of psychokinetic energy around the body.' }),

  // Beholders & Spectators
  disintegration_ray: A({ id: 'disintegration_ray', name: 'Disintegration Ray', icon: '👁️', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '4d8+4', damageType: 'force', description: 'Fire a thin beam of utter annihilation from a central eye stalk.' }),
  antimagic_gaze: A({ id: 'antimagic_gaze', name: 'Antimagic Gaze', icon: '🧿', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'presence', applies: makeCondition('warded', 2), description: 'Open the colossal central eye, projecting a cone of magic-suppressing energy.' }),
  death_ray: A({ id: 'death_ray', name: 'Death Ray', icon: '⚡', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '3d10+3', damageType: 'necrotic', description: 'A pitch-black necrotic ray that seeks the soul of the target.' }),
  paralyzing_eye: A({ id: 'paralyzing_eye', name: 'Paralyzing Eye', icon: '🧊', cost: 'action', kind: 'attack', target: 'enemy', range: 6, attribute: 'intellect', dice: '2d6+2', damageType: 'psychic', applies: makeCondition('frozen', 1), description: 'A freezing ocular beam that locks the victim muscles rigid.' }),

  // Dragons
  dragon_claw: A({ id: 'dragon_claw', name: 'Draconic Rake', icon: '🐉', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8+3', damageType: 'slashing', description: 'Tear through armor with razor-sharp draconic talons.' }),
  wing_buffet: A({ id: 'wing_buffet', name: 'Wing Buffet', icon: '🪽', cost: 'action', kind: 'attack', target: 'any', range: 2, radius: 1, attribute: 'might', dice: '2d8+2', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'Beat gargantuan leathery wings to knock nearby combatants sprawling.' }),
  ancient_cataclysm_breath: A({ id: 'ancient_cataclysm_breath', name: 'Ancient Cataclysm Breath', icon: '🔥', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'might', dice: '4d10+4', damageType: 'fire', applies: makeCondition('burning', 3), description: 'Engulf the entire battlefield in an inferno of primordial dragon fire.' }),

  // Abyssal Fiends & Demons
  hellfire_whip: A({ id: 'hellfire_whip', name: 'Hellfire Whip', icon: '🔥', cost: 'action', kind: 'attack', target: 'enemy', range: 4, attribute: 'might', dice: '2d8+3', damageType: 'fire', applies: makeCondition('burning', 2), description: 'Crack a barbed whip of pure abyssal flame, dragging the victim close.' }),
  abyssal_cleave: A({ id: 'abyssal_cleave', name: 'Abyssal Greatblade', icon: '⚔️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '3d8+4', damageType: 'slashing', description: 'Cleave through foes with a jagged broadsword forged in demon blood.' }),

  // Sky Sovereign & Space Leviathan
  cyclone_strike: A({ id: 'cyclone_strike', name: 'Cyclone Strike', icon: '🌪️', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'agility', dice: '4d8+4', damageType: 'lightning', applies: makeCondition('stunned', 1), description: 'Summon raging lightning-charged vortexes from the high sky.' }),
  lightning_talons: A({ id: 'lightning_talons', name: 'Lightning Talons', icon: '⚡', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '3d8+3', damageType: 'lightning', description: 'Grip prey in talons crackling with high-altitude storm voltage.' }),
  gravity_singularity: A({ id: 'gravity_singularity', name: 'Gravity Singularity', icon: '🌌', cost: 'action', kind: 'attack', target: 'any', range: 8, radius: 2, attribute: 'intellect', dice: '4d10+4', damageType: 'force', applies: makeCondition('prone', 2), description: 'Collapse a miniature black hole, crushing all nearby bodies with gravitational mass.' }),
  cosmic_rend: A({ id: 'cosmic_rend', name: 'Cosmic Rend', icon: '✨', cost: 'action', kind: 'attack', target: 'enemy', range: 2, attribute: 'might', dice: '3d10+4', damageType: 'force', description: 'Rake astral claws across space-time itself.' }),

  // D&D 5e & BG3 Iconic Monster Abilities
  beak_rend: A({ id: 'beak_rend', name: 'Raptor Beak Rend', icon: '🦉', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8+3', damageType: 'piercing', description: 'Drive a hooked, bone-splitting raptor beak deep into the target.' }),
  owlbear_hug: A({ id: 'owlbear_hug', name: 'Crushing Hug', icon: '🐻', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d10+3', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'Wrap massive ursine forearms around a victim in a rib-cracking bear hug.' }),
  tentacle_whip: A({ id: 'tentacle_whip', name: 'Tentacle Lash', icon: '🐙', cost: 'action', kind: 'attack', target: 'enemy', range: 2, attribute: 'agility', dice: '2d6+2', damageType: 'bludgeoning', description: 'Lash out with spined shoulder tentacles that strike from unpredictable angles.' }),
  displacement_blur: A({ id: 'displacement_blur', name: 'Displacement Blur', icon: '🌀', cost: 'bonus', kind: 'buff', target: 'self', range: 0, attribute: 'agility', applies: makeCondition('warded', 2), description: 'Project an optical illusion several feet away, making attacks miss cleanly.' }),
  bone_strike: A({ id: 'bone_strike', name: 'Rusted Broadsword', icon: '⚔️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8+1', damageType: 'slashing', description: 'A chipped iron sword swung by cold skeletal fingers.' }),
  bone_arrow: A({ id: 'bone_arrow', name: 'Skeletal Bowshot', icon: '🏹', cost: 'action', kind: 'attack', target: 'enemy', range: 9, attribute: 'agility', dice: '1d8', damageType: 'piercing', description: 'Loose an ancient black-fletched arrow with pinpoint accuracy.' }),
  mimic_bite: A({ id: 'mimic_bite', name: 'Adhesive Maw', icon: '📦', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8+2', damageType: 'piercing', applies: makeCondition('prone', 1), description: 'Slam a jagged wooden-toothed lid down, trapping the victim in caustic slime.' }),
  psychic_shred: A({ id: 'psychic_shred', name: 'Psychic Shred', icon: '🧠', cost: 'action', kind: 'attack', target: 'enemy', range: 4, attribute: 'intellect', dice: '2d6+2', damageType: 'psychic', applies: makeCondition('stunned', 1), description: 'Send a piercing psionic shock directly into the cognitive centers of the victim brain.' }),
  silver_greatsword: A({ id: 'silver_greatsword', name: 'Githyanki Silver Greatsword', icon: '🗡️', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8+3', damageType: 'force', description: 'A massive astral greatsword forged to sever minds and armor alike.' }),
  crushing_hammer: A({ id: 'crushing_hammer', name: 'Warlord Warhammer', icon: '🔨', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '2d8+2', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'Bring a brutal spiked iron warhammer smashing into the enemy line.' }),
  frenzied_bite: A({ id: 'frenzied_bite', name: 'Hyena Frenzy', icon: '🩸', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'might', dice: '1d8+2', damageType: 'piercing', description: 'A savage cackling bite that rips through sinew and leather.' }),
  petrifying_gaze: A({ id: 'petrifying_gaze', name: 'Petrifying Gaze', icon: '👁️', cost: 'action', kind: 'attack', target: 'enemy', range: 6, attribute: 'resilience', dice: '2d6+2', damageType: 'force', applies: makeCondition('frozen', 1), description: 'Lock stony amber eyes onto the prey, turning their flesh and limbs to solid stone.' }),
  acidic_engulf: A({ id: 'acidic_engulf', name: 'Acidic Engulf', icon: '🟩', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'resilience', dice: '2d8+2', damageType: 'poison', applies: makeCondition('burning', 2), description: 'Lunge forward to engulf the victim entirely within a quivering cube of acidic slime.' }),
  luring_song: A({ id: 'luring_song', name: 'Luring Song', icon: '🎵', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'presence', dice: '1d8+2', damageType: 'psychic', applies: makeCondition('stunned', 1), description: 'Sing a haunting, captivating melody that draws victims toward razor cliffs.' }),
  vampiric_bite: A({ id: 'vampiric_bite', name: 'Vampiric Drain', icon: '🧛', cost: 'action', kind: 'attack', target: 'enemy', range: 1, attribute: 'agility', dice: '2d6+2', damageType: 'necrotic', description: 'Sink razor fangs into an exposed throat, draining lifeblood to restore vitality.' }),
  // Aquatic & Coastal Abilities
  coral_trident: A({ id: 'coral_trident', name: 'Coral Trident Thrust', icon: '🔱', cost: 'action', kind: 'attack', target: 'enemy', range: 2, attribute: 'might', dice: '1d8+2', damageType: 'piercing', description: 'Thrust a serrated coral-barbed trident with oceanic force.' }),
  tidal_surge: A({ id: 'tidal_surge', name: 'Tidal Surge', icon: '🌊', cost: 'action', kind: 'attack', target: 'enemy', range: 4, attribute: 'intellect', dice: '2d6+2', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'Conjure a crashing wall of seawater that knocks foes off their feet.' }),
  dreadful_glare: A({ id: 'dreadful_glare', name: 'Dreadful Glare', icon: '👁️', cost: 'action', kind: 'attack', target: 'enemy', range: 6, attribute: 'presence', dice: '2d6+2', damageType: 'psychic', applies: makeCondition('stunned', 1), description: 'Fix a foul, cursed glare upon a mortal, paralyzing them with sea-borne horror.' }),
  siren_dirge: A({ id: 'siren_dirge', name: 'Siren Dirge', icon: '🎶', cost: 'action', kind: 'attack', target: 'enemy', range: 7, attribute: 'presence', dice: '1d10+2', damageType: 'psychic', description: 'Chant an enchanting dirge that confuses thoughts and tears at sanity.' }),
  kraken_slam: A({ id: 'kraken_slam', name: 'Kraken Tentacle Slam', icon: '🦑', cost: 'action', kind: 'attack', target: 'enemy', range: 3, attribute: 'might', dice: '3d8+4', damageType: 'bludgeoning', applies: makeCondition('prone', 1), description: 'Crash a colossal, barnacle-encrusted tentacle down upon the deck.' }),
  maelstrom_vortex: A({ id: 'maelstrom_vortex', name: 'Abyssal Maelstrom', icon: '🌀', cost: 'action', kind: 'attack', target: 'enemy', range: 8, attribute: 'intellect', dice: '3d10+4', damageType: 'force', description: 'Unleash a churning maelstrom of oceanic fury that crushes ships and flesh alike.' }),
  tidal_breath: A({ id: 'tidal_breath', name: 'Scalding Tidal Breath', icon: '🐉', cost: 'action', kind: 'attack', target: 'enemy', range: 6, attribute: 'resilience', dice: '3d8+3', damageType: 'cold', description: 'Exhale a torrential cone of superheated brine and sea-spray.' }),
}

// ─────────────────────────────────────────── Archetypes (player classes)

export interface Archetype {
  id: ArchetypeId
  name: string
  tagline: string
  attributes: Attributes
  baseHp: number
  hpPerLevel: number
  defense: number
  speed: number
  abilities: string[]
  color: string
  companionName: string
}

export const ARCHETYPES: Record<ArchetypeId, Archetype> = {
  vanguard: {
    id: 'vanguard',
    name: 'Vanguard',
    tagline: 'Front-line warrior. Hits hard, refuses to fall.',
    attributes: { might: 16, agility: 12, resilience: 15, intellect: 8, awareness: 11, presence: 10 },
    baseHp: 12,
    hpPerLevel: 7,
    defense: 16,
    speed: 6,
    abilities: ['cleaving_strike', 'javelin', 'second_wind', 'shove', 'dash', 'healing_draught', 'riposte'],
    color: '#c0392b',
    companionName: 'Brannoc Ironvow',
  },
  shadowblade: {
    id: 'shadowblade',
    name: 'Shadowblade',
    tagline: 'Skirmisher and scout. Strikes from the dark.',
    attributes: { might: 9, agility: 16, resilience: 12, intellect: 12, awareness: 14, presence: 12 },
    baseHp: 9,
    hpPerLevel: 5,
    defense: 14,
    speed: 7,
    abilities: ['twin_daggers', 'shortbow', 'vanish', 'shove', 'dash', 'healing_draught', 'cunning_disengage', 'uncanny_dodge'],
    color: '#7f8c8d',
    companionName: 'Sable Wren',
  },
  arcanist: {
    id: 'arcanist',
    name: 'Arcanist',
    tagline: 'Scholar of the Infinite Weave. Fire, frost and wards.',
    attributes: { might: 8, agility: 13, resilience: 13, intellect: 16, awareness: 12, presence: 10 },
    baseHp: 7,
    hpPerLevel: 4,
    defense: 12,
    speed: 6,
    abilities: ['ember_bolt', 'frost_nova', 'arcane_ward', 'dash', 'healing_draught', 'shield_reaction'],
    color: '#2e86de',
    companionName: 'Ilyra Vey',
  },
  warden: {
    id: 'warden',
    name: 'Warden',
    tagline: 'Oathbound healer. Mends allies, sears the wicked.',
    attributes: { might: 13, agility: 10, resilience: 14, intellect: 10, awareness: 16, presence: 12 },
    baseHp: 10,
    hpPerLevel: 6,
    defense: 15,
    speed: 5,
    abilities: ['sanctified_mace', 'searing_light', 'radiant_mend', 'benediction', 'dash', 'healing_draught'],
    color: '#f1c40f',
    companionName: 'Oswin Thale',
  },
  ranger: {
    id: 'ranger',
    name: 'Ranger',
    tagline: 'Frontier huntsman and deadly archer. Tracks quarry through the wilds.',
    attributes: { might: 10, agility: 16, resilience: 13, intellect: 11, awareness: 14, presence: 8 },
    baseHp: 10,
    hpPerLevel: 6,
    defense: 14,
    speed: 7,
    abilities: ['hunters_mark', 'pinning_shot', 'ensnaring_grasp', 'dash', 'healing_draught'],
    color: '#10b981',
    companionName: 'Kaelan Bramblethorne',
  },
  bard: {
    id: 'bard',
    name: 'Bard',
    tagline: 'Master of music, lore, and theatrical satire. Inspires friends and confounds foes.',
    attributes: { might: 8, agility: 14, resilience: 12, intellect: 12, awareness: 10, presence: 16 },
    baseHp: 8,
    hpPerLevel: 5,
    defense: 13,
    speed: 6,
    abilities: ['vicious_mockery', 'bardic_inspiration', 'dissonant_whispers', 'dash', 'healing_draught'],
    color: '#a855f7',
    companionName: 'Lyra Featherquill',
  },
  warlock: {
    id: 'warlock',
    name: 'Warlock',
    tagline: 'Bound to an otherworldly entity. Unleashes eldritch beams and dark pacts.',
    attributes: { might: 8, agility: 12, resilience: 14, intellect: 12, awareness: 10, presence: 16 },
    baseHp: 8,
    hpPerLevel: 5,
    defense: 13,
    speed: 6,
    abilities: ['eldritch_blast', 'hellish_rebuke', 'hex', 'dash', 'healing_draught'],
    color: '#06b6d4',
    companionName: 'Malakor the Bound',
  },
  monk: {
    id: 'monk',
    name: 'Monk',
    tagline: 'Martial ascetic channeling inner ki. Lightning-quick strikes and serene poise.',
    attributes: { might: 10, agility: 16, resilience: 14, intellect: 10, awareness: 15, presence: 8 },
    baseHp: 9,
    hpPerLevel: 5,
    defense: 15,
    speed: 8,
    abilities: ['flurry_of_blows', 'stunning_strike', 'step_of_the_wind', 'dash', 'healing_draught'],
    color: '#f97316',
    companionName: 'Master Jian',
  },
}

// ─────────────────────────────────────────── Bestiary (original creatures)

export interface EnemyTemplate {
  id: EnemyTemplateId
  name: string
  description: string
  hp: number
  defense: number
  speed: number
  level: number
  attributes: Attributes
  abilities: string[]
  color: string
  xp: number
  aggroRadius: number
  /** Visual scale of the token. */
  scale: number
  isBoss?: boolean
  bossTitle?: string
  tier?: 'minion' | 'standard' | 'elite' | 'boss'
  /** D&D Challenge Rating (e.g. 0.25 for CR 1/4, 2 for CR 2). */
  cr?: number
}

const attrs = (might: number, agility: number, resilience: number, intellect: number, awareness: number, presence: number): Attributes => ({
  might,
  agility,
  resilience,
  intellect,
  awareness,
  presence,
})

export const ENEMY_TEMPLATES: Record<EnemyTemplateId, EnemyTemplate> = {
  // ── Tier 1: Early Minions & Skirmishers (Levels 1-2) ──
  gnarlkin_raider: { id: 'gnarlkin_raider', name: 'Gnarlkin Raider', description: 'A wiry, bark-skinned raider with a notched scimitar.', hp: 10, defense: 13, speed: 6, level: 1, attributes: attrs(10, 14, 10, 8, 10, 8), abilities: ['rusty_scimitar'], color: '#6b8e23', xp: 50, aggroRadius: 6, scale: 0.8, tier: 'minion' },
  gnarlkin_archer: { id: 'gnarlkin_archer', name: 'Gnarlkin Archer', description: 'Keeps its distance, loosing crooked arrows.', hp: 9, defense: 12, speed: 6, level: 1, attributes: attrs(8, 14, 10, 8, 12, 8), abilities: ['crude_bow', 'rusty_scimitar'], color: '#556b2f', xp: 50, aggroRadius: 8, scale: 0.8, tier: 'minion' },
  skeleton_warrior: { id: 'skeleton_warrior', name: 'Skeletal Legionary', description: 'An ancient warrior of clattering ivory bone, wielding a notched iron blade and cracked shield.', hp: 11, defense: 13, speed: 6, level: 1, attributes: attrs(10, 14, 15, 6, 8, 5), abilities: ['bone_strike'], color: '#e2e8f0', xp: 50, aggroRadius: 6, scale: 0.95, tier: 'minion' },
  skeleton_archer: { id: 'skeleton_archer', name: 'Skeletal Deadeye', description: 'A withered archer with hollow glowing sockets, drawing an ancient bone bow.', hp: 10, defense: 12, speed: 6, level: 1, attributes: attrs(8, 14, 14, 6, 12, 5), abilities: ['bone_arrow'], color: '#cbd5e1', xp: 50, aggroRadius: 8, scale: 0.95, tier: 'minion' },
  intellect_devourer: { id: 'intellect_devourer', name: 'Intellect Devourer', description: 'A horrifying walking brain on four clawed bestial legs, crackling with psionic hunger.', hp: 22, defense: 13, speed: 7, level: 2, attributes: attrs(8, 14, 13, 14, 11, 10), abilities: ['psychic_shred'], color: '#ec4899', xp: 120, aggroRadius: 6, scale: 0.85, tier: 'standard' },
  gnoll_hunter: { id: 'gnoll_hunter', name: 'Gnoll Pack Hunter', description: 'A savage hyena-headed carnivore with bristling fur, cackling wildly as it scents fresh blood.', hp: 24, defense: 13, speed: 6, level: 2, attributes: attrs(14, 12, 12, 6, 10, 7), abilities: ['frenzied_bite', 'rusty_scimitar'], color: '#b45309', xp: 130, aggroRadius: 7, scale: 1.05, tier: 'standard' },
  ash_ghoul: { id: 'ash_ghoul', name: 'Ash Ghoul', description: 'A cinder-crusted corpse whose claws carry rot.', hp: 18, defense: 12, speed: 6, level: 2, attributes: attrs(13, 12, 12, 6, 10, 6), abilities: ['ghoul_claws'], color: '#5d5d5d', xp: 100, aggroRadius: 5, scale: 1.0, tier: 'standard' },
  hollow_cultist: { id: 'hollow_cultist', name: 'Hollow Star Cultist', description: 'Robed zealot channelling flame from a dead star.', hp: 15, defense: 12, speed: 6, level: 2, attributes: attrs(9, 12, 11, 14, 11, 13), abilities: ['hollow_flame', 'rusty_scimitar'], color: '#8e44ad', xp: 100, aggroRadius: 7, scale: 1.0, tier: 'standard' },
  bog_wretch: { id: 'bog_wretch', name: 'Bog Wretch', description: 'A hulking heap of peat and bones.', hp: 28, defense: 11, speed: 4, level: 2, attributes: attrs(16, 8, 15, 5, 9, 5), abilities: ['bog_slam'], color: '#3d5229', xp: 150, aggroRadius: 4, scale: 1.25, tier: 'standard' },
  gelatinous_cube: { id: 'gelatinous_cube', name: 'Gelatinous Cube', description: 'A translucent ten-foot cube of quivering acidic slime, sweeping dungeon corridors clear of flesh and bone.', hp: 55, defense: 9, speed: 4, level: 3, attributes: attrs(14, 4, 18, 1, 6, 1), abilities: ['acidic_engulf'], color: '#10b981', xp: 260, aggroRadius: 4, scale: 1.4, tier: 'standard' },
  harpy: { id: 'harpy', name: 'Cliff Harpy Siren', description: 'A winged predator with a humanoid torso, feathered plumage, and razor talons singing a mesmerizing dirge.', hp: 32, defense: 13, speed: 7, level: 3, attributes: attrs(12, 14, 12, 7, 10, 14), abilities: ['luring_song', 'ghoul_claws'], color: '#a8a29e', xp: 220, aggroRadius: 8, scale: 1.05, tier: 'standard' },
  mimic: { id: 'mimic', name: 'Dungeon Mimic', description: 'A predatory shapeshifter masquerading as an ornate treasure chest, bursting open into toothy jaws and grasping pseudopods.', hp: 45, defense: 13, speed: 5, level: 3, attributes: attrs(16, 12, 15, 6, 13, 8), abilities: ['mimic_bite'], color: '#78350f', xp: 300, aggroRadius: 5, scale: 1.15, tier: 'elite' },

  // ── Tier 2: Tougher Veterans & Elites (Levels 3-4) ──
  rune_knight: { id: 'rune_knight', name: 'Runebound Knight', description: 'An animated suit of armour etched with glowing sigils.', hp: 36, defense: 16, speed: 5, level: 3, attributes: attrs(16, 10, 15, 8, 10, 10), abilities: ['runic_blade'], color: '#34495e', xp: 260, aggroRadius: 5, scale: 1.15, tier: 'elite' },
  void_stalker: { id: 'void_stalker', name: 'Void Stalker', description: 'A flickering predator that steps between shadows.', hp: 28, defense: 14, speed: 8, level: 3, attributes: attrs(12, 17, 12, 10, 14, 8), abilities: ['void_rend'], color: '#1b1464', xp: 220, aggroRadius: 7, scale: 1.05, tier: 'elite' },
  crypt_wight: { id: 'crypt_wight', name: 'Crypt Wight Champion', description: 'A withered tomb warrior wielding a freezing shadow blade and draining life.', hp: 44, defense: 15, speed: 6, level: 4, attributes: attrs(16, 14, 15, 12, 12, 10), abilities: ['shadow_claw', 'life_drain'], color: '#2c3e50', xp: 350, aggroRadius: 6, scale: 1.15, tier: 'elite' },
  fire_drake: { id: 'fire_drake', name: 'Infernal Fire Drake', description: 'A serpentine draconic beast exhaling billowing cones of flame.', hp: 48, defense: 14, speed: 7, level: 4, attributes: attrs(16, 14, 15, 8, 12, 12), abilities: ['drake_bite', 'fire_breath'], color: '#c0392b', xp: 400, aggroRadius: 7, scale: 1.3, tier: 'elite' },
  frost_wight: { id: 'frost_wight', name: 'Frost Wight Matron', description: 'A frostbitten revenant wrapped in rime-coated funerary silks.', hp: 44, defense: 14, speed: 6, level: 4, attributes: attrs(14, 15, 14, 12, 13, 10), abilities: ['chilling_touch', 'frost_flurry'], color: '#74b9ff', xp: 360, aggroRadius: 6, scale: 1.15, tier: 'elite' },
  cavern_troll: { id: 'cavern_troll', name: 'Deep Cavern Troll', description: 'A massive brute of mossy stone and sinew that hurls boulders and crushes stone.', hp: 56, defense: 13, speed: 5, level: 4, attributes: attrs(18, 10, 16, 6, 10, 6), abilities: ['troll_smash', 'boulder_throw'], color: '#4a6b53', xp: 420, aggroRadius: 6, scale: 1.4, tier: 'elite' },
  mire_hag: { id: 'mire_hag', name: 'Mire Hag Coven-Mother', description: 'A swamp crone whose foul hexes melt skin and erode armor.', hp: 42, defense: 14, speed: 6, level: 4, attributes: attrs(11, 14, 14, 16, 14, 15), abilities: ['corrosive_hex', 'fetid_claw'], color: '#27ae60', xp: 380, aggroRadius: 7, scale: 1.1, tier: 'elite' },
  shadow_direwolf: { id: 'shadow_direwolf', name: 'Shadow Direwolf Alpha', description: 'A shadowy lupine predator that lunges from the dark to pin prey.', hp: 34, defense: 14, speed: 8, level: 3, attributes: attrs(15, 16, 14, 6, 14, 8), abilities: ['shadow_lunge', 'savage_bite'], color: '#2d3436', xp: 240, aggroRadius: 8, scale: 1.2, tier: 'elite' },
  owlbear: { id: 'owlbear', name: 'Wilderness Owlbear', description: 'A monstrous cross between a giant owl and a primeval bear with a bone-shattering beak and razor foreclaws.', hp: 65, defense: 14, speed: 6, level: 4, attributes: attrs(18, 12, 16, 5, 12, 7), abilities: ['beak_rend', 'owlbear_hug'], color: '#713f12', xp: 450, aggroRadius: 7, scale: 1.45, tier: 'elite' },
  displacer_beast: { id: 'displacer_beast', name: 'Fey Displacer Beast', description: 'A six-legged feline predator with midnight-blue fur and twin spined shoulder tentacles that bends light to distort its true location.', hp: 52, defense: 15, speed: 8, level: 4, attributes: attrs(16, 16, 14, 6, 13, 8), abilities: ['tentacle_whip', 'displacement_blur'], color: '#1e1b4b', xp: 420, aggroRadius: 8, scale: 1.35, tier: 'elite' },
  basilisk: { id: 'basilisk', name: 'Eight-Legged Basilisk', description: 'A heavy, serpentine crawler with eight clawed legs and glowing amber eyes that turn flesh to solid stone.', hp: 56, defense: 14, speed: 4, level: 4, attributes: attrs(16, 8, 15, 4, 10, 7), abilities: ['petrifying_gaze', 'drake_bite'], color: '#365314', xp: 440, aggroRadius: 6, scale: 1.35, tier: 'elite' },
  hobgoblin_warlord: { id: 'hobgoblin_warlord', name: 'Hobgoblin Warlord', description: 'A disciplined martial commander in studded plate armor wielding a brutal spiked warhammer and commanding iron legionnaires.', hp: 54, defense: 16, speed: 6, level: 4, attributes: attrs(16, 14, 14, 12, 11, 13), abilities: ['crushing_hammer', 'runic_blade'], color: '#c2410c', xp: 400, aggroRadius: 7, scale: 1.25, tier: 'elite' },

  // ── Tier 3: High-Threat Champions & Guardians (Levels 5-6) ──
  chrono_golem: { id: 'chrono_golem', name: 'Chrono-Golem', description: 'A brass colossus whose heart is a stuttering clock.', hp: 68, defense: 16, speed: 4, level: 5, attributes: attrs(18, 8, 18, 12, 10, 8), abilities: ['golem_slam', 'chrono_beam'], color: '#b8860b', xp: 750, aggroRadius: 6, scale: 1.55, tier: 'elite' },
  githyanki_warrior: { id: 'githyanki_warrior', name: 'Githyanki Astral Raider', description: 'A lean, yellow-skinned warrior clad in ornate astral plate armor, brandishing a shimmering psionic silver greatsword.', hp: 62, defense: 16, speed: 7, level: 5, attributes: attrs(16, 14, 14, 14, 12, 12), abilities: ['silver_greatsword', 'astral_glaive', 'phase_step'], color: '#84cc16', xp: 750, aggroRadius: 8, scale: 1.2, tier: 'elite' },
  vampire_spawn: { id: 'vampire_spawn', name: 'Aristocratic Vampire Spawn', description: 'A pale noble predator draped in high-collared velvet, moving with preternatural swiftness and thirsting for vital blood.', hp: 60, defense: 15, speed: 7, level: 5, attributes: attrs(16, 16, 14, 12, 12, 14), abilities: ['vampiric_bite', 'shadow_claw', 'life_drain'], color: '#831843', xp: 700, aggroRadius: 8, scale: 1.15, tier: 'elite' },
  astral_reaver: { id: 'astral_reaver', name: 'Astral Reaver Champion', description: 'A planar marauder wielding an astral glaive that shears spacetime.', hp: 64, defense: 15, speed: 7, level: 5, attributes: attrs(16, 16, 15, 14, 13, 12), abilities: ['astral_glaive', 'phase_step'], color: '#6c5ce7', xp: 720, aggroRadius: 7, scale: 1.25, tier: 'elite' },
  sunstone_sentinel: { id: 'sunstone_sentinel', name: 'Sunstone Sentinel', description: 'A holy animated guardian bathed in the golden light of the dawn.', hp: 72, defense: 17, speed: 5, level: 5, attributes: attrs(18, 10, 17, 10, 14, 12), abilities: ['solar_cleave', 'radiant_aegis'], color: '#e67e22', xp: 800, aggroRadius: 6, scale: 1.35, tier: 'elite' },
  ancient_treant: { id: 'ancient_treant', name: 'Ancient Forest Treant', description: 'A gargantuan primordial tree warden crushing intruders beneath massive limbs.', hp: 92, defense: 15, speed: 4, level: 6, attributes: attrs(20, 8, 18, 12, 14, 10), abilities: ['timber_crush', 'root_tangle'], color: '#2d572c', xp: 1000, aggroRadius: 6, scale: 1.6, tier: 'elite' },
  volcanic_behemoth: { id: 'volcanic_behemoth', name: 'Volcanic Behemoth', description: 'A living caldera monstrosity of obsidian plates and boiling magma fissures.', hp: 96, defense: 16, speed: 4, level: 6, attributes: attrs(20, 8, 19, 10, 10, 10), abilities: ['lava_slam', 'magma_fissure'], color: '#d35400', xp: 1100, aggroRadius: 6, scale: 1.6, tier: 'elite' },
  rime_drake: { id: 'rime_drake', name: 'Glacial Rime Drake', description: 'An elder ice dragon whose breath freezes blood in veins.', hp: 90, defense: 16, speed: 7, level: 6, attributes: attrs(18, 14, 17, 12, 13, 12), abilities: ['glacial_breath', 'tail_sweep'], color: '#0984e3', xp: 1050, aggroRadius: 8, scale: 1.5, tier: 'elite' },

  // ── Tier 4: Thematic Story Bosses (Levels 7-9+) ──
  sepulcher_lich: {
    id: 'sepulcher_lich',
    name: 'Sepulcher Lich Lord',
    description: 'An undying arch-sorcerer draped in rotten velvet, channeling catastrophic death magic.',
    hp: 125,
    defense: 16,
    speed: 6,
    level: 7,
    attributes: attrs(10, 14, 16, 20, 16, 16),
    abilities: ['necrotic_cataclysm', 'death_wave', 'life_drain'],
    color: '#8e44ad',
    xp: 2200,
    aggroRadius: 8,
    scale: 1.45,
    isBoss: true,
    bossTitle: 'Arch-Lich of the Silent Crypt',
    tier: 'boss',
  },
  infernal_pyrolord: {
    id: 'infernal_pyrolord',
    name: 'Infernal Pyrolord',
    description: 'A towering elemental titan of solid volcanic magma, bringing ruinous eruptions.',
    hp: 145,
    defense: 17,
    speed: 6,
    level: 8,
    attributes: attrs(20, 12, 18, 16, 14, 18),
    abilities: ['calamity_eruption', 'molten_cleave', 'fire_breath'],
    color: '#e74c3c',
    xp: 2600,
    aggroRadius: 8,
    scale: 1.65,
    isBoss: true,
    bossTitle: 'Sovereign of the Molten Core',
    tier: 'boss',
  },
  rime_colossus: {
    id: 'rime_colossus',
    name: 'Rime Colossus',
    description: 'A primordial glacier titan radiating an aura of absolute zero and crushing frost.',
    hp: 150,
    defense: 17,
    speed: 4,
    level: 8,
    attributes: attrs(21, 8, 20, 12, 12, 14),
    abilities: ['glacial_rupture', 'absolute_zero_stomp', 'frost_flurry'],
    color: '#00cec9',
    xp: 2700,
    aggroRadius: 8,
    scale: 1.7,
    isBoss: true,
    bossTitle: 'Ancient Colossus of the Black Frost',
    tier: 'boss',
  },
  void_archon: {
    id: 'void_archon',
    name: 'Void Archon Dreadnought',
    description: 'A reality-rending celestial horror commanding dark matter, gravity wells, and spatial tears.',
    hp: 165,
    defense: 18,
    speed: 7,
    level: 9,
    attributes: attrs(18, 16, 18, 20, 18, 18),
    abilities: ['dimensional_rupture', 'reality_tear', 'chrono_beam'],
    color: '#a29bfe',
    xp: 3200,
    aggroRadius: 9,
    scale: 1.65,
    isBoss: true,
    bossTitle: 'Dreadnought of the Void Convergence',
    tier: 'boss',
  },
  crystal_gargant: {
    id: 'crystal_gargant',
    name: 'Crystal Gargant Sovereign',
    description: 'A subterranean monolith of razor-sharp resonating crystals causing seismic earthquakes.',
    hp: 130,
    defense: 17,
    speed: 5,
    level: 7,
    attributes: attrs(20, 10, 18, 14, 12, 12),
    abilities: ['seismic_tremor', 'prismatic_shards', 'boulder_throw'],
    color: '#0984e3',
    xp: 2300,
    aggroRadius: 7,
    scale: 1.6,
    isBoss: true,
    bossTitle: 'Sovereign of the Crystal Depths',
    tier: 'boss',
  },
  high_inquisitor: {
    id: 'high_inquisitor',
    name: 'High Sunstone Inquisitor',
    description: 'A zealous golden-armored champion wielding blinding solar radiance and divine wrath.',
    hp: 135,
    defense: 18,
    speed: 6,
    level: 8,
    attributes: attrs(18, 12, 18, 16, 18, 18),
    abilities: ['radiant_judgment', 'solar_flare', 'solar_cleave'],
    color: '#f39c12',
    xp: 2600,
    aggroRadius: 8,
    scale: 1.45,
    isBoss: true,
    bossTitle: 'High Inquisitor of the Sunstone Sanctuary',
    tier: 'boss',
  },
  swamp_hydra: {
    id: 'swamp_hydra',
    name: 'Nine-Headed Mire Hydra',
    description: 'A multi-headed reptilian swamp terror spewing acidic deluge and snapping with razor jaws.',
    hp: 135,
    defense: 15,
    speed: 6,
    level: 7,
    attributes: attrs(19, 14, 18, 8, 14, 12),
    abilities: ['multi_head_snap', 'toxic_deluge', 'bog_slam'],
    color: '#16a085',
    xp: 2400,
    aggroRadius: 7,
    scale: 1.65,
    isBoss: true,
    bossTitle: 'Terror of the Sunken Mire',
    tier: 'boss',
  },
  fey_shadow_lord: {
    id: 'fey_shadow_lord',
    name: 'Corrupted Fey Sovereign',
    description: 'An ancient fey monarch entwined in shadowy thorns, commanding nightmare illusions.',
    hp: 120,
    defense: 16,
    speed: 8,
    level: 7,
    attributes: attrs(14, 20, 15, 18, 16, 18),
    abilities: ['umbral_thorns', 'nightmare_pierce', 'shadow_lunge'],
    color: '#6c5ce7',
    xp: 2300,
    aggroRadius: 8,
    scale: 1.4,
    isBoss: true,
    bossTitle: 'Sovereign of the Whispering Thorns',
    tier: 'boss',
  },

  // Beasts & Spiders
  dread_bear: {
    id: 'dread_bear',
    name: 'Dread Cave Bear',
    description: 'A hulking quadruped primeval beast with thick charcoal fur and razor mauling claws.',
    hp: 58,
    defense: 14,
    speed: 6,
    level: 4,
    attributes: attrs(18, 12, 16, 6, 12, 8),
    abilities: ['dread_maul', 'savage_roar', 'savage_bite'],
    color: '#3e2723',
    xp: 450,
    aggroRadius: 7,
    scale: 1.45,
    tier: 'elite',
  },
  phase_spider: {
    id: 'phase_spider',
    name: 'Phase Spider Weaver',
    description: 'An eight-legged arachnid predator that blinks between ethereal planes to ambush prey.',
    hp: 38,
    defense: 14,
    speed: 7,
    level: 3,
    attributes: attrs(12, 16, 13, 8, 14, 8),
    abilities: ['venom_fang', 'web_wrap', 'phase_step'],
    color: '#00cec9',
    xp: 280,
    aggroRadius: 7,
    scale: 1.25,
    tier: 'elite',
  },
  sky_gryphon: {
    id: 'sky_gryphon',
    name: 'Sky Gryphon',
    description: 'A noble beast with the forequarters of a golden eagle and the muscular body of a lion.',
    hp: 42,
    defense: 15,
    speed: 8,
    level: 3,
    attributes: attrs(16, 16, 14, 8, 14, 10),
    abilities: ['lightning_talons', 'wing_buffet'],
    color: '#d4af37',
    xp: 320,
    aggroRadius: 8,
    scale: 1.3,
    tier: 'elite',
  },

  // Mind Flayers & Aberrations
  mind_flayer: {
    id: 'mind_flayer',
    name: 'Illithid Mind Flayer',
    description: 'A sinister psionic tyrant with purplish-mauve skin, flowing dark robes, and four writhing facial tentacles.',
    hp: 68,
    defense: 15,
    speed: 6,
    level: 6,
    attributes: attrs(10, 14, 14, 19, 16, 17),
    abilities: ['mind_blast', 'tentacle_extract', 'psionic_shield'],
    color: '#8b5cf6',
    xp: 950,
    aggroRadius: 8,
    scale: 1.2,
    tier: 'elite',
  },
  ulitharid: {
    id: 'ulitharid',
    name: 'Ulitharid Grand Psion',
    description: 'An elite, towering mind flayer noble possessing six long tentacles and supreme psychokinetic mastery.',
    hp: 135,
    defense: 17,
    speed: 6,
    level: 8,
    attributes: attrs(12, 15, 16, 21, 18, 19),
    abilities: ['mind_blast', 'tentacle_extract', 'psionic_shield', 'reality_tear'],
    color: '#7c3aed',
    xp: 2600,
    aggroRadius: 9,
    scale: 1.5,
    isBoss: true,
    bossTitle: 'Grand Psion of the Elder Brain',
    tier: 'boss',
  },
  beholder: {
    id: 'beholder',
    name: 'Gazing Tyrant Beholder',
    description: 'A floating chitinous sphere of xenophobic malevolence with a colossal central eye and a crown of lethal eyestalks.',
    hp: 140,
    defense: 17,
    speed: 5,
    level: 8,
    attributes: attrs(10, 14, 18, 19, 16, 18),
    abilities: ['disintegration_ray', 'antimagic_gaze', 'death_ray', 'paralyzing_eye'],
    color: '#9333ea',
    xp: 2800,
    aggroRadius: 9,
    scale: 1.6,
    isBoss: true,
    bossTitle: 'Gazing Tyrant of the Abyssal Spire',
    tier: 'boss',
  },
  spectator: {
    id: 'spectator',
    name: 'Four-Eyed Spectator',
    description: 'A smaller, hovering spherical aberration with four writhing eyestalks guarding ancient vaults.',
    hp: 45,
    defense: 14,
    speed: 6,
    level: 4,
    attributes: attrs(8, 14, 14, 15, 14, 14),
    abilities: ['paralyzing_eye', 'death_wave', 'antimagic_gaze'],
    color: '#a855f7',
    xp: 400,
    aggroRadius: 7,
    scale: 1.15,
    tier: 'elite',
  },
  void_star_spawn: {
    id: 'void_star_spawn',
    name: 'Cosmic Star-Spawn',
    description: 'An amorphous entity born from the vacuum of deep space, pulsing with eldritch stellar light.',
    hp: 52,
    defense: 14,
    speed: 6,
    level: 4,
    attributes: attrs(14, 14, 15, 16, 12, 10),
    abilities: ['cosmic_rend', 'reality_tear'],
    color: '#06b6d4',
    xp: 480,
    aggroRadius: 8,
    scale: 1.25,
    tier: 'elite',
  },

  // Dragons
  ancient_dragon: {
    id: 'ancient_dragon',
    name: 'Ancient Chromatic Dragon',
    description: 'A legendary winged dragon of catastrophic scale, crowned with horns and exhaling primordial incinerating fire.',
    hp: 175,
    defense: 18,
    speed: 7,
    level: 9,
    attributes: attrs(22, 12, 20, 16, 16, 20),
    abilities: ['ancient_cataclysm_breath', 'dragon_claw', 'wing_buffet', 'tail_sweep'],
    color: '#b91c1c',
    xp: 3400,
    aggroRadius: 9,
    scale: 1.9,
    isBoss: true,
    bossTitle: 'Calamity Dragon of the Eternal Flame',
    tier: 'boss',
  },
  cloud_dragon: {
    id: 'cloud_dragon',
    name: 'Zephyr Cloud Dragon',
    description: 'A majestic dragon of pearlescent azure scales gliding gracefully on the thermal winds of the sky realm.',
    hp: 85,
    defense: 16,
    speed: 8,
    level: 6,
    attributes: attrs(18, 16, 16, 14, 15, 16),
    abilities: ['cyclone_strike', 'dragon_claw', 'wing_buffet'],
    color: '#38bdf8',
    xp: 1200,
    aggroRadius: 8,
    scale: 1.6,
    tier: 'elite',
  },
  abyssal_dragon: {
    id: 'abyssal_dragon',
    name: 'Nether-Void Shadow Dragon',
    description: 'A fearsome draconic terror corrupted by abyssal darkness, exhaling dark matter and shadows.',
    hp: 155,
    defense: 17,
    speed: 7,
    level: 8,
    attributes: attrs(20, 14, 18, 16, 15, 18),
    abilities: ['soul_rend', 'dragon_claw', 'ancient_cataclysm_breath'],
    color: '#4c1d95',
    xp: 2900,
    aggroRadius: 8,
    scale: 1.75,
    isBoss: true,
    bossTitle: 'Shadow Dragon of the Nether Void',
    tier: 'boss',
  },

  // Fiends & Demons
  abyssal_imp: {
    id: 'abyssal_imp',
    name: 'Abyssal Flame Imp',
    description: 'A chittering, winged fiend that flits across brimstone vents, hurling sparks and biting ankles.',
    hp: 12,
    defense: 13,
    speed: 7,
    level: 1,
    attributes: attrs(6, 16, 11, 10, 12, 12),
    abilities: ['hellfire_whip', 'hollow_flame'],
    color: '#ef4444',
    xp: 60,
    aggroRadius: 7,
    scale: 0.75,
    tier: 'minion',
  },
  abyssal_demon: {
    id: 'abyssal_demon',
    name: 'Abyssal Horned Balor',
    description: 'A towering fiend with sweeping horns, bat wings, and a greatsword radiating unholy demon fire.',
    hp: 82,
    defense: 16,
    speed: 6,
    level: 6,
    attributes: attrs(20, 12, 18, 12, 12, 16),
    abilities: ['abyssal_cleave', 'hellfire_whip', 'soul_rend'],
    color: '#991b1b',
    xp: 1150,
    aggroRadius: 8,
    scale: 1.5,
    tier: 'elite',
  },
  pit_lord: {
    id: 'pit_lord',
    name: 'Brimstone Pit Lord',
    description: 'An arch-fiend of the Nether Abyss, wielding a cataclysmic whip and commanding legions of hellfire.',
    hp: 160,
    defense: 18,
    speed: 6,
    level: 9,
    attributes: attrs(22, 12, 20, 16, 14, 20),
    abilities: ['abyssal_cleave', 'hellfire_whip', 'calamity_eruption', 'soul_rend'],
    color: '#7f1d1d',
    xp: 3200,
    aggroRadius: 9,
    scale: 1.75,
    isBoss: true,
    bossTitle: 'Sovereign Lord of the Abyssal Depths',
    tier: 'boss',
  },

  // Sky & Space Bosses
  storm_sovereign: {
    id: 'storm_sovereign',
    name: 'Tempest Roc Sovereign',
    description: 'A mythical storm deity of the high sky with a wingspan that blotted out the sun and talons of pure lightning.',
    hp: 145,
    defense: 17,
    speed: 8,
    level: 8,
    attributes: attrs(20, 18, 16, 14, 16, 18),
    abilities: ['cyclone_strike', 'lightning_talons', 'wing_buffet'],
    color: '#facc15',
    xp: 2700,
    aggroRadius: 9,
    scale: 1.7,
    isBoss: true,
    bossTitle: 'Sovereign of the Tempest Skies',
    tier: 'boss',
  },
  astral_dread_leviathan: {
    id: 'astral_dread_leviathan',
    name: 'Astral Dread Leviathan',
    description: 'A colossal cosmic horror swimming through deep space, devouring stars and fracturing spacetime.',
    hp: 170,
    defense: 18,
    speed: 7,
    level: 9,
    attributes: attrs(22, 14, 20, 20, 18, 20),
    abilities: ['gravity_singularity', 'cosmic_rend', 'dimensional_rupture', 'mind_blast'],
    color: '#0284c7',
    xp: 3400,
    aggroRadius: 9,
    scale: 1.85,
    isBoss: true,
    bossTitle: 'Dread Leviathan of Deep Space',
    tier: 'boss',
  },
  solar_seraph: {
    id: 'solar_seraph',
    name: 'Solar Seraph Sovereign',
    description: 'An ascended six-winged seraphic arbiter of the Empyrean Court wielding a blazing sun-blade and divine radiance.',
    hp: 155,
    defense: 18,
    speed: 8,
    level: 8,
    attributes: attrs(20, 18, 18, 16, 18, 20),
    abilities: ['solar_flare', 'radiant_judgment', 'solar_cleave', 'radiant_aegis'],
    color: '#fbbf24',
    xp: 3000,
    aggroRadius: 9,
    scale: 1.7,
    isBoss: true,
    bossTitle: 'Empyrean Sovereign of the Sunlit Court',
    tier: 'boss',
  },

  // ── Ocean & Island Enemies & Bosses ──
  sahuagin_raider: {
    id: 'sahuagin_raider',
    name: 'Deep-Sea Sahuagin Raider',
    description: 'A predatory piscine raider with spined fins, scaly aquatic hide, and a wicked coral-tipped trident.',
    hp: 24,
    defense: 13,
    speed: 6,
    level: 2,
    attributes: attrs(14, 12, 13, 10, 12, 8),
    abilities: ['coral_trident', 'frenzied_bite'],
    color: '#0e7490',
    xp: 130,
    aggroRadius: 7,
    scale: 1.05,
    tier: 'standard',
  },
  merfolk_skirmisher: {
    id: 'merfolk_skirmisher',
    name: 'Coral Reef Merfolk',
    description: 'An agile coastal defender with shimmering turquoise scales, wielding a coral spear and commanding tides.',
    hp: 20,
    defense: 13,
    speed: 7,
    level: 2,
    attributes: attrs(11, 14, 12, 12, 13, 11),
    abilities: ['coral_trident', 'tidal_surge'],
    color: '#06b6d4',
    xp: 110,
    aggroRadius: 7,
    scale: 1.0,
    tier: 'standard',
  },
  sea_hag: {
    id: 'sea_hag',
    name: 'Abyssal Sea Hag',
    description: 'A withered ocean crone draped in rotting kelp and sea slime, whose dreadful gaze chills the blood of mortals.',
    hp: 42,
    defense: 14,
    speed: 6,
    level: 4,
    attributes: attrs(14, 12, 14, 14, 13, 14),
    abilities: ['dreadful_glare', 'corrosive_hex'],
    color: '#155e75',
    xp: 380,
    aggroRadius: 7,
    scale: 1.15,
    tier: 'elite',
  },
  siren_songstress: {
    id: 'siren_songstress',
    name: 'Coastal Siren Songstress',
    description: 'An alluring avian-marine enchantress perched on ocean crags, weaving captivating songs that steer ships to ruin.',
    hp: 34,
    defense: 13,
    speed: 7,
    level: 3,
    attributes: attrs(10, 15, 12, 12, 12, 16),
    abilities: ['siren_dirge', 'luring_song'],
    color: '#38bdf8',
    xp: 260,
    aggroRadius: 8,
    scale: 1.05,
    tier: 'standard',
  },
  tide_elemental: {
    id: 'tide_elemental',
    name: 'Raging Tide Elemental',
    description: 'A living, surging vortex of deep ocean brine and crushing sea foam that batters foes like rolling waves.',
    hp: 76,
    defense: 15,
    speed: 6,
    level: 5,
    attributes: attrs(18, 14, 16, 10, 12, 10),
    abilities: ['tidal_surge', 'golem_slam'],
    color: '#0284c7',
    xp: 850,
    aggroRadius: 7,
    scale: 1.45,
    tier: 'elite',
  },
  deep_sea_kraken: {
    id: 'deep_sea_kraken',
    name: 'Deep-Sea Kraken Sovereign',
    description: 'A colossal primeval cephalopod titan from the bottom of the world ocean, thrashing with titanic barbed tentacles and generating whirlpools.',
    hp: 160,
    defense: 18,
    speed: 6,
    level: 9,
    attributes: attrs(22, 12, 20, 16, 16, 18),
    abilities: ['kraken_slam', 'maelstrom_vortex', 'acidic_engulf'],
    color: '#0c4a6e',
    xp: 3300,
    aggroRadius: 9,
    scale: 1.8,
    isBoss: true,
    bossTitle: 'Terror of the Abyssal Ocean',
    tier: 'boss',
  },
  leviathan_sea_dragon: {
    id: 'leviathan_sea_dragon',
    name: 'Ancient Leviathan Sea Dragon',
    description: 'A mythical serpentine ocean dragon crowned with translucent bioluminescent fins, exhaling cones of scalding steam and sea-brine.',
    hp: 170,
    defense: 18,
    speed: 8,
    level: 9,
    attributes: attrs(22, 16, 20, 16, 16, 20),
    abilities: ['tidal_breath', 'tail_sweep', 'drake_bite', 'cyclone_strike'],
    color: '#0369a1',
    xp: 3500,
    aggroRadius: 9,
    scale: 1.85,
    isBoss: true,
    bossTitle: 'Primordial Sovereign of the Seven Seas',
    tier: 'boss',
  },
}

export const ENEMY_TEMPLATE_IDS = Object.keys(ENEMY_TEMPLATES) as EnemyTemplateId[]

// Initialize D&D Challenge Rating (CR) for each enemy template based on standard 5e XP brackets
for (const id of ENEMY_TEMPLATE_IDS) {
  if (ENEMY_TEMPLATES[id].cr === undefined) {
    ENEMY_TEMPLATES[id].cr = xpToCr(ENEMY_TEMPLATES[id].xp)
  }
}

// ─────────────────────────────────────────── Progression

export const XP_THRESHOLDS = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000]

export function levelForXp(xp: number): number {
  let lvl = 1
  for (let i = 0; i < XP_THRESHOLDS.length; i++) if (xp >= XP_THRESHOLDS[i]) lvl = i + 1
  return lvl
}

export function proficiency(level: number): number {
  return 2 + Math.floor((Math.max(1, level || 1) - 1) / 4)
}

export function maxHpFor(arch: Archetype, level: number): number {
  const res = attrMod(arch.attributes.resilience)
  return arch.baseHp + res + (level - 1) * (arch.hpPerLevel + res)
}

export interface LevelUnlock {
  level: number
  abilityId: string
  title: string
  description: string
}

export const FEATS: Record<string, Feat> = {
  tough: {
    id: 'tough',
    name: 'Tough',
    icon: '❤️',
    description: 'Your physical fortitude hardens, granting a permanent vitality boost of +3 Hit Points per character level.',
    effectSummary: '+3 Max HP per character level',
  },
  mobile: {
    id: 'mobile',
    name: 'Mobile',
    icon: '👟',
    description: 'Light on your feet and swift across any terrain. Your movement speed increases by 10ft (2 cells).',
    effectSummary: '+2 Cells (10ft) Movement Speed',
  },
  alert: {
    id: 'alert',
    name: 'Alert',
    icon: '⚡',
    description: 'Always vigilant for ambush. You gain a +5 bonus to initiative and can no longer be caught Surprised.',
    effectSummary: '+5 Initiative, Immune to Surprised',
  },
  heavy_armor_master: {
    id: 'heavy_armor_master',
    name: 'Heavy Armor Master',
    icon: '🛡️',
    description: 'Mastery over heavy armor deflecting weapon impacts. Increases your Defense by 1 and grants damage soak.',
    effectSummary: '+1 Defense & 2 Physical Damage Soak',
  },
  savage_attacker: {
    id: 'savage_attacker',
    name: 'Savage Attacker',
    icon: '⚔️',
    description: 'You wield weapons with brutal efficiency, rolling damage with advantage on melee attacks.',
    effectSummary: 'Advantage on Melee Weapon Damage',
  },
  spell_sniper: {
    id: 'spell_sniper',
    name: 'Spell Sniper',
    icon: '🎯',
    description: 'Enhanced precision over spells and ranged attacks. Spells gain +2 range and score critical hits on 19-20.',
    effectSummary: '+2 Range to Spells & Crits on 19-20',
  },
  war_caster: {
    id: 'war_caster',
    name: 'War Caster',
    icon: '🔮',
    description: 'Practiced casting in the chaos of melee. You gain advantage on saving throws and +2 to spell attacks.',
    effectSummary: '+2 Spell Attacks & Advantage on Saves',
  },
  lucky: {
    id: 'lucky',
    name: 'Lucky',
    icon: '🍀',
    description: 'Inexplicable fortune that favors you in moments of peril. Gain a +2 bonus to all d20 skill checks and saves.',
    effectSummary: '+2 to All D20 Skill Checks & Saves',
  },
}

export const SUBCLASSES: Record<string, Subclass> = {
  // Vanguard
  juggernaut: {
    id: 'juggernaut',
    name: 'Juggernaut',
    archetypeId: 'vanguard',
    icon: '🛡️',
    tagline: 'An unstoppable living fortress that shatters enemy lines and deflects blows.',
    passiveName: 'Iron Plate',
    passiveDesc: '+1 Defense and immune to being knocked Prone.',
    unlocksByLevel: {
      2: { abilityId: 'shield_slam', title: 'Shield Slam', description: 'Staggering bludgeoning strike that knocks foes prone.' },
      3: { abilityId: 'iron_bulwark', title: 'Iron Bulwark', description: 'Enter an impregnable stance: +3 Defense and warded protection for 3 turns.' },
      4: { abilityId: 'whirlwind', title: 'Whirlwind', description: 'Devastating 360-degree cleave striking all adjacent foes.' },
      5: { abilityId: 'earthshaker', title: 'Earthshaker', description: 'Leap and slam the ground, dealing 3d8 bludgeoning and knocking enemies prone in radius 2.' },
    },
  },
  berserker: {
    id: 'berserker',
    name: 'Berserker',
    archetypeId: 'vanguard',
    icon: '🪓',
    tagline: 'A feral whirlwind of fury that turns pain into overwhelming physical violence.',
    passiveName: 'Frenzy',
    passiveDesc: '+2 damage on all melee weapon attacks when below 50% HP.',
    unlocksByLevel: {
      2: { abilityId: 'blood_rage', title: 'Blood Rage', description: 'Enter a 3-turn Rage: gain 50% physical damage resistance, +3 melee damage, and melee Advantage.' },
      3: { abilityId: 'reckless_cleave', title: 'Reckless Cleave', description: 'Heavy two-handed strike with Advantage dealing 2d10 + Might slashing damage.' },
      4: { abilityId: 'execute', title: 'Execute', description: 'Lethal execution blow dealing 3d10 damage (doubles on foes at or below 35% HP).' },
      5: { abilityId: 'deathless_fury', title: 'Deathless Fury', description: 'Channel fury as a Bonus Action to instantly recover 2d10+4 + Resilience HP.' },
    },
  },

  // Shadowblade
  assassin: {
    id: 'assassin',
    name: 'Assassin',
    archetypeId: 'shadowblade',
    icon: '🗡️',
    tagline: 'A ruthless killer focused on swift, fatal strikes before foes can react.',
    passiveName: 'Assassinate',
    passiveDesc: 'Guaranteed critical hits against Surprised enemies or foes who have not acted yet.',
    unlocksByLevel: {
      2: { abilityId: 'envenomed_strike', title: 'Envenomed Strike', description: 'Venomous strike inflicting persistent poison.' },
      3: { abilityId: 'shadow_step', title: 'Shadow Step', description: 'Phase through shadows to teleport across the battlefield and turn hidden.' },
      4: { abilityId: 'death_mark', title: 'Death Mark', description: 'Mark a target: they take +50% damage from all attacks for 2 turns.' },
      5: { abilityId: 'fan_of_knives', title: 'Fan of Knives', description: 'Hurl a cone of razor-sharp poisoned daggers for 3d6 damage.' },
    },
  },
  shadow_dancer: {
    id: 'shadow_dancer',
    name: 'Shadow-Dancer',
    archetypeId: 'shadowblade',
    icon: '🎭',
    tagline: 'An elusive duelist dancing between planes, confusing foes with deceptive illusions.',
    passiveName: 'Elusive Grace',
    passiveDesc: '+1 Defense and +1 Movement Speed.',
    unlocksByLevel: {
      2: { abilityId: 'smoke_veil', title: 'Smoke Veil', description: 'Drop a smoke bomb blinding foes and granting an instant stealth cloud.' },
      3: { abilityId: 'mirage_strike', title: 'Mirage Strike', description: 'Strike for 2d6 damage and instantly leap back 3 cells.' },
      4: { abilityId: 'shadow_clone', title: 'Shadow Clone', description: 'Summon an illusory double that distracts foes (+3 DEF for 2 turns).' },
      5: { abilityId: 'blade_waltz', title: 'Blade Waltz', description: 'Teleport between up to 3 hostiles, striking each for 2d8 damage.' },
    },
  },

  // Arcanist
  evoker: {
    id: 'evoker',
    name: 'Evoker',
    archetypeId: 'arcanist',
    icon: '🔥',
    tagline: 'Master of raw elemental destruction, commanding flame, frost, and lightning.',
    passiveName: 'Sculpt Spells',
    passiveDesc: 'Area-of-effect spells automatically protect party members from taking damage.',
    unlocksByLevel: {
      2: { abilityId: 'scorch', title: 'Scorch', description: 'Blazing ray igniting the target with ongoing burning damage.' },
      3: { abilityId: 'chain_lightning', title: 'Chain Lightning', description: 'Forked lightning bolt arcing through multiple hostiles.' },
      4: { abilityId: 'fireball', title: 'Fireball', description: 'A cataclysmic explosion in radius 2 dealing 4d6 fire damage.' },
      5: { abilityId: 'meteor_strike', title: 'Meteor Strike', description: 'Call down a celestial meteor dealing 5d8 devastation.' },
    },
  },
  chronoturge: {
    id: 'chronoturge',
    name: 'Chronoturge',
    archetypeId: 'arcanist',
    icon: '⏳',
    tagline: 'Weaves the fabric of time to hasten allies, freeze hostiles, and rewrite fate.',
    passiveName: 'Temporal Shift',
    passiveDesc: '+3 bonus to Initiative rolls.',
    unlocksByLevel: {
      2: { abilityId: 'temporal_haste', title: 'Temporal Haste', description: 'Grant an ally +1 Action and +3 Speed for 2 turns.' },
      3: { abilityId: 'time_dilation', title: 'Time Dilation', description: 'Slow an enemy: halves movement and removes bonus actions.' },
      4: { abilityId: 'stasis_lock', title: 'Stasis Lock', description: 'Trap a foe in temporal stasis for 1 turn (Stunned).' },
      5: { abilityId: 'chronos_collapse', title: 'Chronos Collapse', description: 'Collapse a pocket dimension, dealing 4d8 force damage and pulling foes together.' },
    },
  },

  // Warden
  templar: {
    id: 'templar',
    name: 'Templar (Oath of Vengeance)',
    archetypeId: 'warden',
    icon: '⚡',
    tagline: 'An armored inquisitor delivering swift retribution to the forces of darkness.',
    passiveName: 'Righteous Zeal',
    passiveDesc: '+2 Movement Speed when advancing toward a hostile creature.',
    unlocksByLevel: {
      2: { abilityId: 'divine_smite', title: 'Divine Smite', description: 'Surge holy radiance into your hammer, crushing the wicked.' },
      3: { abilityId: 'radiant_retribution', title: 'Radiant Retribution', description: 'Castigate a foe up to 30 ft away with heavenly light for 1d10+2 radiant damage (Bonus Action).' },
      4: { abilityId: 'holy_brand', title: 'Holy Brand', description: 'Brand a foe: party members heal 4 HP when striking them.' },
      5: { abilityId: 'sunburst_slam', title: 'Sunburst Slam', description: 'Leap and smash the earth, dealing 3d10 radiant in radius 2, Blinding and knocking foes Prone.' },
    },
  },
  lifebringer: {
    id: 'lifebringer',
    name: 'Lifebringer (Oath of Devotion)',
    archetypeId: 'warden',
    icon: '✨',
    tagline: 'A compassionate saint radiating celestial grace and shielding the party from death.',
    passiveName: 'Aura of Grace',
    passiveDesc: 'Allies within 3 cells gain +1 to all saving throws.',
    unlocksByLevel: {
      2: { abilityId: 'healing_word', title: 'Healing Word', description: 'Quick bonus action prayer healing an ally from across the room.' },
      3: { abilityId: 'sanctuary_field', title: 'Sanctuary Field', description: 'Erect a sacred aura: +3 Defense and 3 HP/turn regeneration for 3 turns.' },
      4: { abilityId: 'mass_restoration', title: 'Mass Restoration', description: 'Heals all conscious party members for 3d6 HP and cleanses negative conditions.' },
      5: { abilityId: 'divine_intervention', title: 'Divine Intervention', description: 'Call upon celestial favor: grants all party members 20 Temp HP and Blessed.' },
    },
  },

  // Ranger
  gloomstalker: {
    id: 'gloomstalker',
    name: 'Gloom Stalker',
    archetypeId: 'ranger',
    icon: '🌑',
    tagline: 'Master of subterranean shadows and sudden lethal ambushes.',
    passiveName: 'Dread Ambusher',
    passiveDesc: '+3 bonus to Initiative rolls and +2 Movement Speed on the first round of combat.',
    unlocksByLevel: {
      2: { abilityId: 'umbral_strike', title: 'Umbral Strike', description: 'Fire a shadow-imbued arrow with advantage from darkness.' },
      3: { abilityId: 'shadow_walk', title: 'Shadow Walk', description: 'Vanish into stealth as a bonus action, gaining Hidden for 2 turns.' },
      4: { abilityId: 'stalkers_flurry', title: "Stalker's Flurry", description: 'Loose three lethal arrows in swift succession for 3d8 damage.' },
      5: { abilityId: 'volley_of_arrows', title: 'Volley of Shadows', description: 'Rain down a barrage of gloom-barbed arrows in radius 2.' },
    },
  },
  beast_warden: {
    id: 'beast_warden',
    name: 'Beast Warden',
    archetypeId: 'ranger',
    icon: '🐾',
    tagline: 'Fights in seamless symbiosis with a summoned primal spirit companion.',
    passiveName: 'Primal Bond',
    passiveDesc: '+2 damage on all weapon attacks against marked quarry.',
    unlocksByLevel: {
      2: { abilityId: 'spiritual_wolf_bite', title: 'Spirit Wolf Bite', description: 'Direct your spectral wolf to lunge and knock the foe prone.' },
      3: { abilityId: 'pinning_shot', title: 'Pinning Volley', description: 'Shoot a barbed shaft rooting the target in place.' },
      4: { abilityId: 'volley_of_arrows', title: 'Volley of Arrows', description: 'Rain a storm of arrows down upon an area in radius 2.' },
      5: { abilityId: 'call_of_the_wild', title: 'Call of the Wild', description: 'Primal roar: all party members gain +3 Speed and Blessed.' },
    },
  },

  // Bard
  college_of_valor: {
    id: 'college_of_valor',
    name: 'College of Valor',
    archetypeId: 'bard',
    icon: '⚔️',
    tagline: 'Battle skald who sings warrior sagas from the front line of conflict.',
    passiveName: 'Combat Inspiration',
    passiveDesc: 'Allies within 3 cells gain +1 Defense and morale vigor.',
    unlocksByLevel: {
      2: { abilityId: 'extra_strike', title: 'Battle Flourish', description: 'A flamboyant dueling strike delivered with lethal elegance.' },
      3: { abilityId: 'heroic_ballad', title: 'Heroic Ballad', description: 'Sing an ancient saga of victory, steeling resolve and boosting damage.' },
      4: { abilityId: 'battle_roar', title: 'Battle Roar', description: 'Thundering war cry knocking surrounding hostiles prone.' },
      5: { abilityId: 'words_of_creation', title: 'Anthem of Glory', description: 'Primordial song that heals the entire party and grants Blessed.' },
    },
  },
  college_of_lore: {
    id: 'college_of_lore',
    name: 'College of Lore',
    archetypeId: 'bard',
    icon: '📜',
    tagline: 'Collector of ancient secrets, spellcraft, and cutting psychological satire.',
    passiveName: 'Cutting Words',
    passiveDesc: 'Reaction: subtract 1d6 from incoming enemy attacks or saving throws.',
    unlocksByLevel: {
      2: { abilityId: 'dissonant_whispers', title: 'Dissonant Whispers', description: 'Drive an agonizing discordant telepathic harmony into the foe mind.' },
      3: { abilityId: 'hypnotic_pattern', title: 'Hypnotic Pattern', description: 'Kaleidoscopic light display that Stuns enemies in radius 2.' },
      4: { abilityId: 'frost_nova', title: 'Arcane Stolen Magic', description: 'Channel borrowed cold magic to freeze advancing enemies.' },
      5: { abilityId: 'words_of_creation', title: 'Words of Creation', description: 'Chant syllables of creation, healing party members and cleansing conditions.' },
    },
  },

  // Warlock
  fiend_pact: {
    id: 'fiend_pact',
    name: 'The Fiend',
    archetypeId: 'warlock',
    icon: '🔥',
    tagline: 'Pledged to an archdevil, wielding brimstone flame and soul siphoning.',
    passiveName: "Dark One's Blessing",
    passiveDesc: 'Gain 4 Temporary Hit Points whenever you reduce a hostile creature to 0 HP.',
    unlocksByLevel: {
      2: { abilityId: 'scorching_ray', title: 'Scorching Ray', description: 'Hurl three concentrated rays of fiery doom for 3d6 damage.' },
      3: { abilityId: 'fireball', title: 'Hellfire Burst', description: 'Detonate a roaring sphere of infernal flame in radius 2.' },
      4: { abilityId: 'hurl_through_hell', title: 'Hurl Through Hell', description: 'Banish a foe through the horrifying depths of the Lower Planes.' },
      5: { abilityId: 'soul_rend', title: 'Fiendish Soul Rend', description: 'Rend the foe soul, healing yourself for half the necrotic damage dealt.' },
    },
  },
  void_blade: {
    id: 'void_blade',
    name: 'Void Blade (Hexblade)',
    archetypeId: 'warlock',
    icon: '🗡️',
    tagline: 'Bound to a sentient shadowy weapon forged in the depths of the void.',
    passiveName: "Hexblade's Curse",
    passiveDesc: 'Weapon attacks score a Critical Hit on a d20 roll of 19 or 20.',
    unlocksByLevel: {
      2: { abilityId: 'shadow_blade', title: 'Shadow Blade', description: 'Manifest a blade of pure shadow that bypasses physical armor.' },
      3: { abilityId: 'arcane_ward', title: 'Armor of Shadows', description: 'Ward yourself in defensive umbral shields (+2 DEF for 3 turns).' },
      4: { abilityId: 'soul_rend', title: 'Soul Rend', description: 'Siphon health from your victim while dealing heavy necrotic damage.' },
      5: { abilityId: 'hurl_through_hell', title: 'Void Cataclysm', description: 'Plunge your target into the crushing gravity of the infinite rift.' },
    },
  },

  // Monk
  open_hand: {
    id: 'open_hand',
    name: 'Way of the Open Hand',
    archetypeId: 'monk',
    icon: '🥋',
    tagline: 'The ultimate master of martial unarmed combat and physical manipulation.',
    passiveName: 'Open Hand Technique',
    passiveDesc: 'Flurry of Blows knocks targets Prone or shoves them backward.',
    unlocksByLevel: {
      2: { abilityId: 'wholeness_of_body', title: 'Wholeness of Body', description: 'Channel internal ki to heal hit points and purge conditions.' },
      3: { abilityId: 'open_hand_slam', title: 'Open Hand Slam', description: 'Devastating palm strike dealing 2d8 damage and knocking foes prone.' },
      4: { abilityId: 'stunning_strike', title: 'Pressure Point Mastery', description: 'Target nerve clusters to incapacitate and stun your foe.' },
      5: { abilityId: 'quivering_palm', title: 'Quivering Palm', description: 'Set lethal vibrations through the foe body for 4d10 force damage.' },
    },
  },
  shadow_monk: {
    id: 'shadow_monk',
    name: 'Way of Shadow',
    archetypeId: 'monk',
    icon: '👤',
    tagline: 'Ninja and martial infiltrator who merges with darkness to assassinate targets.',
    passiveName: 'Shadow Arts',
    passiveDesc: '+1 Stealth and can teleport freely between dimly lit cells.',
    unlocksByLevel: {
      2: { abilityId: 'shadow_teleport', title: 'Shadow Step', description: 'Teleport through the shadows up to 6 tiles and become Hidden.' },
      3: { abilityId: 'envenomed_strike', title: 'Venom Palm', description: 'Inflict crippling poison with your unarmed strikes.' },
      4: { abilityId: 'smoke_veil', title: 'Smoke Veil', description: 'Drop a blinding smoke bomb and vanish instantly from sight.' },
      5: { abilityId: 'quivering_palm', title: 'Shadow Quiver', description: 'Impart vibrations of absolute darkness that disintegrate the target.' },
    },
  },
}

export function getSubclassesForArchetype(archetypeId: ArchetypeId): Subclass[] {
  return Object.values(SUBCLASSES).filter((sc) => sc.archetypeId === archetypeId)
}

export function getAvailableFeats(entity: Entity): Feat[] {
  const currentFeats = new Set(entity.feats || [])
  return Object.values(FEATS).filter((f) => !currentFeats.has(f.id))
}

export const CLASS_LEVEL_UNLOCKS: Record<ArchetypeId, Record<number, LevelUnlock>> = {
  vanguard: {
    2: { level: 2, abilityId: 'shield_slam', title: 'Shield Slam', description: 'Staggering bludgeoning strike that knocks foes prone.' },
    3: { level: 3, abilityId: 'whirlwind', title: 'Whirlwind', description: 'Devastating 360-degree cleave striking all adjacent foes.' },
    4: { level: 4, abilityId: 'iron_bulwark', title: 'Iron Bulwark', description: 'Enter an impregnable stance: +3 Defense and warded protection for 3 turns.' },
    5: { level: 5, abilityId: 'earthshaker', title: 'Earthshaker', description: 'Shockwave slam dealing 3d8 damage and knocking all foes prone.' },
  },
  shadowblade: {
    2: { level: 2, abilityId: 'envenomed_strike', title: 'Envenomed Strike', description: 'Venomous strike inflicting persistent poison.' },
    3: { level: 3, abilityId: 'shadow_step', title: 'Shadow Step', description: 'Phase through shadows to teleport across the battlefield and turn hidden.' },
    4: { level: 4, abilityId: 'death_mark', title: 'Death Mark', description: 'Mark a target: allies deal +4 damage when attacking them.' },
    5: { level: 5, abilityId: 'fan_of_knives', title: 'Fan of Knives', description: 'Hurl a cone of poison-coated throwing knives for 3d6 damage.' },
  },
  arcanist: {
    2: { level: 2, abilityId: 'scorch', title: 'Scorch', description: 'Blazing ray igniting the target with ongoing burning damage.' },
    3: { level: 3, abilityId: 'chain_lightning', title: 'Chain Lightning', description: 'Forked lightning bolt arcing through multiple hostiles.' },
    4: { level: 4, abilityId: 'fireball', title: 'Fireball', description: 'Cataclysmic explosion dealing 4d6 fire damage in radius 2.' },
    5: { level: 5, abilityId: 'meteor_strike', title: 'Meteor Strike', description: 'Call down a flaming celestial meteor dealing 5d8 devastation.' },
  },
  warden: {
    2: { level: 2, abilityId: 'healing_word', title: 'Healing Word', description: 'Quick bonus action prayer healing an ally from across the room.' },
    3: { level: 3, abilityId: 'divine_smite', title: 'Divine Smite', description: 'Surge holy radiance into your hammer, crushing the wicked.' },
    4: { level: 4, abilityId: 'sanctuary_field', title: 'Sanctuary Field', description: 'Sacred protective zone giving +3 DEF and regeneration.' },
    5: { level: 5, abilityId: 'sunburst_slam', title: 'Sunburst Slam', description: 'Radiant holy leap dealing 3d10 damage and blinding foes.' },
  },
  ranger: {
    2: { level: 2, abilityId: 'umbral_strike', title: 'Umbral Strike', description: 'Fire a gloom-imbued arrow with advantage from shadow.' },
    3: { level: 3, abilityId: 'shadow_walk', title: 'Shadow Walk', description: 'Vanish into stealth as a bonus action, gaining Hidden for 2 turns.' },
    4: { level: 4, abilityId: 'volley_of_arrows', title: 'Volley of Arrows', description: 'Rain a storm of arrows down upon an area in radius 2.' },
    5: { level: 5, abilityId: 'call_of_the_wild', title: 'Call of the Wild', description: 'Primal roar: all party members gain +3 Speed and Blessed.' },
  },
  bard: {
    2: { level: 2, abilityId: 'extra_strike', title: 'Battle Flourish', description: 'A flamboyant dueling strike delivered with lethal elegance.' },
    3: { level: 3, abilityId: 'hypnotic_pattern', title: 'Hypnotic Pattern', description: 'Kaleidoscopic light display that Stuns enemies in radius 2.' },
    4: { level: 4, abilityId: 'battle_roar', title: 'Battle Roar', description: 'Thundering war cry knocking surrounding hostiles prone.' },
    5: { level: 5, abilityId: 'words_of_creation', title: 'Words of Creation', description: 'Chant syllables of creation, healing party members and cleansing conditions.' },
  },
  warlock: {
    2: { level: 2, abilityId: 'scorching_ray', title: 'Scorching Ray', description: 'Hurl three concentrated rays of fiery doom for 3d6 damage.' },
    3: { level: 3, abilityId: 'shadow_blade', title: 'Shadow Blade', description: 'Manifest a blade of pure shadow that bypasses physical armor.' },
    4: { level: 4, abilityId: 'soul_rend', title: 'Soul Rend', description: 'Siphon health from your victim while dealing heavy necrotic damage.' },
    5: { level: 5, abilityId: 'hurl_through_hell', title: 'Hurl Through Hell', description: 'Banish a foe through the horrifying depths of the Lower Planes.' },
  },
  monk: {
    2: { level: 2, abilityId: 'wholeness_of_body', title: 'Wholeness of Body', description: 'Channel internal ki to heal hit points and purge conditions.' },
    3: { level: 3, abilityId: 'open_hand_slam', title: 'Open Hand Slam', description: 'Devastating palm strike dealing 2d8 damage and knocking foes prone.' },
    4: { level: 4, abilityId: 'stunning_strike', title: 'Pressure Point Mastery', description: 'Target nerve clusters to incapacitate and stun your foe.' },
    5: { level: 5, abilityId: 'quivering_palm', title: 'Quivering Palm', description: 'Set lethal vibrations through the foe body for 4d10 force damage.' },
  },
}

export function getXpProgress(xp: number, currentLevel: number): {
  currentTierXp: number
  tierTargetXp: number
  percent: number
  isMaxLevel: boolean
  totalXp: number
  nextLevelXp: number
} {
  const currentLevelIdx = Math.max(0, currentLevel - 1)
  if (currentLevelIdx >= XP_THRESHOLDS.length - 1) {
    return {
      currentTierXp: 1,
      tierTargetXp: 1,
      percent: 100,
      isMaxLevel: true,
      totalXp: xp,
      nextLevelXp: XP_THRESHOLDS[XP_THRESHOLDS.length - 1],
    }
  }

  const floor = XP_THRESHOLDS[currentLevelIdx]
  const ceiling = XP_THRESHOLDS[currentLevelIdx + 1]
  const currentTierXp = Math.max(0, xp - floor)
  const tierTargetXp = ceiling - floor
  const percent = Math.min(100, Math.max(0, Math.round((currentTierXp / tierTargetXp) * 100)))

  return {
    currentTierXp,
    tierTargetXp,
    percent,
    isMaxLevel: false,
    totalXp: xp,
    nextLevelXp: ceiling,
  }
}

export function canEntityLevelUp(e: Entity): boolean {
  if (e.faction !== 'party' || !e.archetype) return false
  const targetLevel = levelForXp(e.xp)
  return targetLevel > e.level
}

// ─────────────────────────────────────────── Entity factories

export function initialUses(abilities: string[]): Record<string, number> {
  const uses: Record<string, number> = {}
  for (const id of abilities) {
    const a = ABILITIES[id]
    if (a?.uses) uses[id] = a.uses
  }
  return uses
}

/**
 * Maps a campaign starting scene theme or premise prompt to one of the 5 overarching
 * cosmetic Armor & Wearable Themes:
 * - 'medieval': High Fantasy / Chivalry (castle, plains, village, tavern, ruins, crypt, cavern, sewer)
 * - 'wilderness': Frontier / Primal / Nautical (forest, swamp, mountain, glacier, desert, ocean, island)
 * - 'celestial': Sacred / Gothic / Planar (temple, celestial, sky, sanguine, abyssal, volcano, dessert)
 * - 'steampunk': Clockwork & Brass Aether-Tech (steampunk)
 * - 'scifi': Cyber-Void & Futuristic Sci-Fi (cyberpunk, space, astral, city)
 */
export function resolveArmorThemeForScene(sceneTheme?: string, promptText?: string): ArmorTheme {
  const t = (sceneTheme || '').toLowerCase().trim()
  const p = (promptText || '').toLowerCase()

  if (
    t === 'cyberpunk' ||
    t === 'space' ||
    t === 'astral' ||
    t === 'city' ||
    /\b(cyberpunk|cyber|sci-fi|scifi|space|starship|neon|android|synth|laser|orbital|galactic)\b/.test(p)
  ) {
    return 'scifi'
  }
  if (
    t === 'steampunk' ||
    /\b(steampunk|clockwork|airship|dirigible|brass|aether-tech|steam-powered|gearwork)\b/.test(p)
  ) {
    return 'steampunk'
  }
  if (
    t === 'forest' ||
    t === 'swamp' ||
    t === 'mountain' ||
    t === 'glacier' ||
    t === 'desert' ||
    t === 'ocean' ||
    t === 'island' ||
    /\b(wilderness|frontier|pirate|corsair|jungle|tundra|arctic|viking|nomad)\b/.test(p)
  ) {
    return 'wilderness'
  }
  if (
    t === 'temple' ||
    t === 'celestial' ||
    t === 'sky' ||
    t === 'sanguine' ||
    t === 'abyssal' ||
    t === 'volcano' ||
    t === 'dessert' ||
    /\b(celestial|seraph|angelic|sanctum|paladin|valkyrie|vampire|gothic)\b/.test(p)
  ) {
    return 'celestial'
  }
  return 'medieval'
}

/**
 * Adapts a character's appearance cosmetics (armorTheme, helmet variation, back wearable, and trim accents)
 * to match a specific ArmorTheme & starting zone.
 */
export function applyZoneCosmeticTheme(
  app: Appearance,
  archetype: ArchetypeId,
  armorTheme: ArmorTheme,
  sceneTheme?: string
): Appearance {
  const next: Appearance = { ...app, armorTheme }
  const isNautical = sceneTheme === 'ocean' || sceneTheme === 'island'

  if (armorTheme === 'scifi') {
    next.accent = '#00d4ff'
    if (archetype === 'vanguard' || archetype === 'warden') {
      next.headgear = 'scifi_visor'
      next.cloth = '#1e293b'
      next.backStyle = 'thruster'
    } else if (archetype === 'ranger' || archetype === 'shadowblade') {
      next.headgear = 'scifi_visor'
      next.cloth = '#0f172a'
    } else if (archetype === 'arcanist' || archetype === 'warlock') {
      next.headgear = 'circlet'
      next.cloth = '#1e1b4b'
    } else if (archetype === 'bard') {
      next.headgear = 'scifi_visor'
      next.accent = '#f43f5e'
    }
  } else if (armorTheme === 'steampunk') {
    next.accent = '#d97706'
    if (archetype === 'vanguard') {
      next.headgear = 'brass_goggles'
      next.cloth = '#78350f'
      next.backStyle = 'thruster'
    } else if (archetype === 'arcanist' || archetype === 'ranger' || archetype === 'shadowblade' || archetype === 'bard') {
      next.headgear = 'brass_goggles'
      next.cloth = '#451a03'
    } else if (archetype === 'warden') {
      next.headgear = 'helm'
      next.cloth = '#78350f'
    }
  } else if (armorTheme === 'wilderness') {
    if (isNautical && (archetype === 'bard' || archetype === 'ranger' || archetype === 'shadowblade' || archetype === 'vanguard')) {
      next.headgear = archetype === 'vanguard' ? 'horned_helm' : 'tricorn'
      next.cloth = '#0f766e'
    } else if (archetype === 'vanguard') {
      next.headgear = 'horned_helm'
      next.cloth = '#5c3a21'
      next.accent = '#cbd5e1'
      next.backStyle = 'cape'
    } else if (archetype === 'ranger') {
      next.headgear = 'hood'
      next.backStyle = 'backpack'
    } else if (archetype === 'warden') {
      next.headgear = 'antler_crown'
      next.backStyle = 'cape'
    }
  } else if (armorTheme === 'celestial') {
    next.accent = '#fbbf24'
    if (archetype === 'vanguard') {
      next.headgear = 'winged_helm'
      next.cloth = '#f8fafc'
      next.backStyle = 'cape'
    } else if (archetype === 'warden') {
      next.headgear = 'halo'
      next.cloth = '#fef3c7'
      next.backStyle = 'wings'
    } else if (archetype === 'arcanist' || archetype === 'bard') {
      next.headgear = 'circlet'
    }
  } else {
    // 'medieval' default
    if (archetype === 'vanguard') {
      next.headgear = 'helm'
      next.backStyle = 'cape'
    } else if (archetype === 'bard') {
      next.headgear = 'feather_beret'
    }
  }

  return next
}

export function defaultAppearanceFor(
  archetype: ArchetypeId,
  sceneTheme?: string,
  promptText?: string
): Appearance {
  let base: Appearance
  switch (archetype) {
    case 'vanguard':
      base = {
        bodyType: 'bulky',
        headgear: 'helm',
        weaponStyle: 'sword_shield',
        cloth: '#c0392b',
        accent: '#d4af37',
        skin: '#e0ac69',
        hair: '#2c3e50',
        hairStyle: 'short',
        armorTheme: 'medieval',
        backStyle: 'cape',
      }
      break
    case 'shadowblade':
      base = {
        bodyType: 'slender',
        headgear: 'hood',
        weaponStyle: 'dual_daggers',
        cloth: '#2c3e50',
        accent: '#7f8c8d',
        skin: '#f5d7b5',
        hair: '#1a1a1a',
        hairStyle: 'topknot',
        armorTheme: 'medieval',
        backStyle: 'cape',
      }
      break
    case 'arcanist':
      base = {
        bodyType: 'robed',
        headgear: 'wizard_hat',
        weaponStyle: 'staff',
        cloth: '#2e86de',
        accent: '#9b59b6',
        skin: '#f3c99f',
        hair: '#5b2c6f',
        hairStyle: 'long',
        armorTheme: 'medieval',
        backStyle: 'auto',
      }
      break
    case 'warden':
      base = {
        bodyType: 'average',
        headgear: 'antler_crown',
        weaponStyle: 'sword_shield',
        cloth: '#27ae60',
        accent: '#d35400',
        skin: '#e0ac69',
        hair: '#873600',
        hairStyle: 'long',
        armorTheme: 'wilderness',
        backStyle: 'cape',
      }
      break
    case 'ranger':
      base = {
        bodyType: 'average',
        headgear: 'hood',
        weaponStyle: 'bow',
        cloth: '#10b981',
        accent: '#8b5a2b',
        skin: '#f3c99f',
        hair: '#3d271d',
        hairStyle: 'long',
        armorTheme: 'wilderness',
        backStyle: 'backpack',
      }
      break
    case 'bard':
      base = {
        bodyType: 'slender',
        headgear: 'feather_beret',
        weaponStyle: 'dual_daggers',
        cloth: '#a855f7',
        accent: '#fbbf24',
        skin: '#fbe4d8',
        hair: '#831843',
        hairStyle: 'long',
        armorTheme: 'medieval',
        backStyle: 'cape',
      }
      break
    case 'warlock':
      base = {
        bodyType: 'robed',
        headgear: 'horns',
        weaponStyle: 'staff',
        cloth: '#1e1b4b',
        accent: '#06b6d4',
        skin: '#e2e8f0',
        hair: '#312e81',
        hairStyle: 'topknot',
        armorTheme: 'celestial',
        backStyle: 'auto',
      }
      break
    case 'monk':
      base = {
        bodyType: 'muscular',
        headgear: 'circlet',
        weaponStyle: 'dual_daggers',
        cloth: '#ea580c',
        accent: '#fef08a',
        skin: '#d97706',
        hair: '#171717',
        hairStyle: 'bald',
        armorTheme: 'celestial',
        backStyle: 'none',
      }
      break
  }

  if (sceneTheme || promptText) {
    const resolvedTheme = resolveArmorThemeForScene(sceneTheme, promptText)
    return applyZoneCosmeticTheme(base, archetype, resolvedTheme, sceneTheme)
  }
  return base
}

export function createPartyMember(
  archetype: ArchetypeId,
  name: string,
  id: string,
  isPlayer = false,
  options?: {
    race?: RaceId
    traits?: string[]
    attributes?: Attributes
    appearance?: Appearance
    bio?: string
    pronouns?: string
    origin?: string
    level?: number
    xp?: number
    maxHp?: number
    hp?: number
    defense?: number
    speed?: number
    subclass?: string
    subclassName?: string
    feats?: string[]
    abilities?: string[]
    passives?: string[]
    equipment?: EquippedGear
  }
): Entity {
  const arch = ARCHETYPES[archetype]
  const targetLevel = options?.level && options.level > 1 ? options.level : 1
  let hp = options?.maxHp && options.maxHp > 0 ? options.maxHp : maxHpFor(arch, targetLevel)
  let defense = options?.defense && options.defense > 0 ? options.defense : arch.defense
  let speed = options?.speed && options.speed > 0 ? options.speed : arch.speed
  const attributes: Attributes = options?.attributes ? { ...options.attributes } : { ...arch.attributes }
  const abilities = options?.abilities && options.abilities.length > 0 ? [...options.abilities] : [...arch.abilities]
  // Guarantee BG3 common tactical toolkit across all party members
  const commonTactics = ['dash', 'shove', 'jump', 'hide', 'help_ally', 'dip', 'healing_draught', 'disengage', 'throw_item']
  for (const t of commonTactics) {
    if (!abilities.includes(t)) abilities.push(t)
  }

  // Class ability progression for characters created at higher levels
  if (targetLevel > 1 && CLASS_LEVEL_UNLOCKS[archetype]) {
    for (let l = 2; l <= targetLevel; l++) {
      const unlock = CLASS_LEVEL_UNLOCKS[archetype][l]
      if (unlock?.abilityId && !abilities.includes(unlock.abilityId)) {
        abilities.push(unlock.abilityId)
      }
    }
  }
  const passives: string[] = options?.passives ? [...options.passives] : []

  // Apply Race bonuses
  let raceName: string | undefined
  if (options?.race && RACES[options.race]) {
    const r = RACES[options.race]
    raceName = r.name
    if (!options.maxHp) hp += r.hpBonus
    if (!options.defense) defense += r.defenseBonus
    if (!options.speed) speed += r.speedBonus
    if (!passives.includes(r.passiveTrait)) passives.push(r.passiveTrait)

    // Racial abilities
    if (r.id === 'dragonborn' && !abilities.includes('dragon_breath')) {
      abilities.push('dragon_breath')
    } else if (r.id === 'elf' && !abilities.includes('fey_step')) {
      abilities.push('fey_step')
    }
  }

  // Apply Trait bonuses
  if (options?.traits) {
    for (const tid of options.traits) {
      const trait = TRAITS[tid]
      if (trait) {
        if (!passives.includes(trait.name)) passives.push(trait.name)
        if (!options.defense && trait.mechanicalBonus?.defense) defense += trait.mechanicalBonus.defense
        if (!options.speed && trait.mechanicalBonus?.speed) speed += trait.mechanicalBonus.speed
        if (!options.maxHp && trait.mechanicalBonus?.maxHp) hp += trait.mechanicalBonus.maxHp
        if (!options.attributes && trait.mechanicalBonus?.statBoost) {
          for (const [attr, boost] of Object.entries(trait.mechanicalBonus.statBoost)) {
            if (boost && attributes[attr as Attribute] !== undefined) {
              attributes[attr as Attribute] += boost
            }
          }
        }
      }
    }
  }

  // Subclass passives & names
  let subclassName = options?.subclassName
  if (options?.subclass && SUBCLASSES[options.subclass]) {
    const sc = SUBCLASSES[options.subclass]
    subclassName = subclassName || sc.name
    if (!passives.includes(sc.passiveName)) passives.push(sc.passiveName)
  }

  // Feats passives
  if (options?.feats) {
    for (const fId of options.feats) {
      const f = FEATS[fId]
      if (f && !passives.includes(f.name)) {
        passives.push(f.name)
      }
    }
  }

  return {
    id,
    name,
    faction: 'party',
    archetype,
    race: options?.race,
    raceName,
    traits: options?.traits,
    origin: options?.origin,
    bio: options?.bio,
    pronouns: options?.pronouns,
    passives: Array.from(new Set(passives)),
    subclass: options?.subclass,
    subclassName,
    feats: options?.feats ? [...options.feats] : [],
    x: 0,
    z: 0,
    hp: options?.hp && options.hp > 0 ? options.hp : hp,
    maxHp: hp,
    defense,
    speed,
    attributes,
    abilities: Array.from(new Set(abilities)),
    conditions: [],
    level: targetLevel,
    xp: options?.xp !== undefined ? options.xp : (XP_THRESHOLDS[targetLevel - 1] || 0),
    color: arch.color,
    isPlayer,
    abilityUses: initialUses(abilities),
    appearance: options?.appearance || defaultAppearanceFor(archetype),
    equipment: options?.equipment || getStarterEquipmentForClass(archetype).equipped,
  }
}

/**
 * Party-level CR pacing: when the party outlevels a monster template, the monster is
 * "up-tiered" so its Challenge Rating, HP, attack attributes, Defense and XP reward keep
 * pace with the party. This keeps encounter difficulty (Easy/Medium/Hard/Deadly) meaningful
 * from level 1 through 20 even though the bestiary tops out around level 8.
 */
export function getScaledEnemyStats(
  t: Pick<EnemyTemplate, 'hp' | 'xp' | 'level' | 'defense' | 'tier' | 'isBoss'> & { cr?: number },
  partyLevel?: number
): { level: number; hp: number; xp: number; cr: number; defenseBonus: number; attrBonus: number; levelDiff: number } {
  const baseCr = t.cr ?? xpToCr(t.xp)
  const pl = Math.max(1, Math.min(20, Math.round(partyLevel || 1)))
  const levelDiff = Math.max(0, pl - t.level)
  if (levelDiff === 0) {
    return { level: t.level, hp: t.hp, xp: t.xp, cr: baseCr, defenseBonus: 0, attrBonus: 0, levelDiff: 0 }
  }
  // CR growth per level the party is ahead: minions lag behind, bosses keep pace
  const tier = t.isBoss ? 'boss' : t.tier || 'standard'
  const crPerLevel = tier === 'boss' ? 0.85 : tier === 'elite' ? 0.65 : tier === 'minion' ? 0.3 : 0.45
  const rawCr = baseCr + levelDiff * crPerLevel
  const cr = snapCr(rawCr)
  // XP reward follows the D&D CR table so encounter budgets stay accurate
  const xp = Math.max(t.xp, crToXp(cr))
  // HP grows ~18% per level (minions 12%), Defense +1 per 3 levels, attack attributes +1 per 2 levels
  const hpRate = tier === 'minion' ? 0.12 : 0.18
  const hp = Math.round(t.hp * (1 + levelDiff * hpRate))
  const defenseBonus = Math.floor(levelDiff / 3)
  const attrBonus = Math.floor(levelDiff / 2)
  // Effective level (drives proficiency/attack bonus) trails party level slightly for minions
  const level = tier === 'minion' ? Math.max(t.level, pl - 2) : pl
  return { level, hp, xp, cr, defenseBonus, attrBonus, levelDiff }
}

function snapCr(cr: number): number {
  if (cr < 0.125) return 0
  if (cr < 0.25) return 0.125
  if (cr < 0.5) return 0.25
  if (cr < 1) return 0.5
  return Math.min(30, Math.floor(cr))
}

export function createEnemy(template: EnemyTemplateId, id: string, name: string | undefined, x: number, z: number, partyLevel?: number): Entity {
  const rawKey = (template || '').toLowerCase().trim() as EnemyTemplateId
  const searchStr = `${rawKey} ${(name || '').toLowerCase()}`
  const matchedKey =
    ENEMY_TEMPLATES[rawKey]
      ? rawKey
      : (ENEMY_TEMPLATE_IDS.find((k) => searchStr.includes(k) || searchStr.includes(ENEMY_TEMPLATES[k].name.toLowerCase())) ??
         (searchStr.includes('gryphon') || searchStr.includes('griffin') || searchStr.includes('griffon') ? 'sky_gryphon' : 'gnarlkin_raider'))
  const t = ENEMY_TEMPLATES[matchedKey] ?? ENEMY_TEMPLATES.gnarlkin_raider
  const scaled = getScaledEnemyStats(t, partyLevel)
  const effectiveLevel = scaled.level
  const scaledHp = scaled.hp
  const scaledXp = scaled.xp
  const scaledAttrs = { ...t.attributes }
  if (scaled.attrBonus > 0) {
    for (const k of ['might', 'agility', 'intellect', 'resilience'] as Attribute[]) {
      scaledAttrs[k] = Math.min(24, (scaledAttrs[k] ?? 10) + scaled.attrBonus)
    }
  }

  return {
    id,
    name: name || t.name,
    faction: 'enemy',
    template: t.id,
    x,
    z,
    hp: scaledHp,
    maxHp: scaledHp,
    defense: t.defense + scaled.defenseBonus,
    speed: t.speed,
    attributes: scaledAttrs,
    abilities: [...t.abilities],
    conditions: [],
    level: effectiveLevel,
    xp: 0,
    color: t.color,
    description: t.description,
    disposition: 'hostile',
    aggroRadius: t.aggroRadius,
    xpValue: scaledXp,
    abilityUses: initialUses(t.abilities),
    isBoss: t.isBoss,
    bossTitle: t.bossTitle,
    tier: t.tier,
    cr: scaled.cr,
  }
}

export function inferGenderPresentation(
  text?: string,
  pronouns?: string
): { gender: 'female' | 'male' | 'nonbinary'; bodyFrame: BodyFrame; pronouns: string } {
  const pLower = (pronouns || '').toLowerCase()
  if (pLower.includes('she')) return { gender: 'female', bodyFrame: 'feminine', pronouns: 'she/her' }
  if (pLower.includes('they')) return { gender: 'nonbinary', bodyFrame: 'androgynous', pronouns: 'they/them' }
  if (pLower.includes('he')) return { gender: 'male', bodyFrame: 'masculine', pronouns: 'he/him' }

  const lower = ` ${text || ''} `.toLowerCase()
  const femRegex =
    /\b(she|her|hers|woman|lady|girl|maiden|matron|sister|mother|daughter|queen|princess|duchess|countess|empress|priestess|witch|hag|sorceress|enchantress|barmaid|waitress|heroine|goddess|mrs|ms|madam|elara|lyanna|vivienne|clara|helena|eleanor|genevieve|isolde|marian|rowena|evelyn|ilyra|sylphira|lessa|keyleth|lyra|seraphina|dania|mira|talia|vera|freya|astrid|sylvia|elena|valerie|ori|kaelith|nissa|bree|tana)\b/i
  const nbRegex = /\b(they|them|theirs|non[- ]?binary|androgynous)\b/i
  if (nbRegex.test(lower)) return { gender: 'nonbinary', bodyFrame: 'androgynous', pronouns: 'they/them' }
  if (femRegex.test(lower)) return { gender: 'female', bodyFrame: 'feminine', pronouns: 'she/her' }
  return { gender: 'male', bodyFrame: 'masculine', pronouns: 'he/him' }
}

export function createNpc(spawn: NpcSpawn): Entity {
  const inferred = inferGenderPresentation(`${spawn.name} ${spawn.role || ''} ${spawn.description}`)
  const bodyFrame: BodyFrame =
    spawn.bodyFrame ??
    (spawn.gender === 'female' ? 'feminine' : spawn.gender === 'nonbinary' ? 'androgynous' : spawn.gender === 'male' ? 'masculine' : inferred.bodyFrame)
  const pronouns =
    spawn.gender === 'female' ? 'she/her' : spawn.gender === 'nonbinary' ? 'they/them' : spawn.gender === 'male' ? 'he/him' : inferred.pronouns
  const roleLower = `${spawn.role || ''} ${spawn.description}`.toLowerCase()
  const isMageOrPriest = /\b(mage|wizard|sorcer|cleric|priest|priestess|oracle|healer|witch|warlock|scholar|alchemist)\b/.test(roleLower)
  const isScout = /\b(ranger|scout|rogue|assassin|thief|hunter|archer|tracker|bard|minstrel)\b/.test(roleLower)
  const defaultBodyType = isMageOrPriest ? 'robed' : isScout || bodyFrame === 'feminine' ? 'slender' : 'average'
  const defaultHair: HairStyle = spawn.hairStyle ?? (bodyFrame === 'feminine' ? 'wavy' : bodyFrame === 'androgynous' ? 'swept' : 'short')
  return {
    id: spawn.id,
    name: spawn.name,
    faction: spawn.disposition === 'hostile' ? 'enemy' : 'npc',
    isNpc: true,
    x: spawn.x,
    z: spawn.z,
    hp: 12,
    maxHp: 12,
    defense: 11,
    speed: 6,
    attributes: attrs(10, 10, 10, 10, 10, 12),
    abilities: ['rusty_scimitar'],
    conditions: [],
    level: 1,
    xp: 0,
    color: spawn.color || '#d4a373',
    description: spawn.description,
    disposition: spawn.disposition,
    role: spawn.role,
    dialogue: spawn.dialogue,
    lore: spawn.lore,
    pronouns,
    race: spawn.race,
    appearance: {
      skin: '#e0ac69',
      hair: '#3d271d',
      cloth: spawn.disposition === 'hostile' ? '#7f1d1d' : '#334155',
      accent: '#d4af37',
      headgear: 'none',
      bodyType: defaultBodyType,
      bodyFrame,
      hairStyle: defaultHair,
      facialHair: bodyFrame === 'masculine' && spawn.race === 'dwarf' ? 'full_beard' : 'none',
    },
    xpValue: 50,
  }
}

// ─────────────────────────────────────────── Resolution

export interface AbilityOutcome {
  rolls: RollRecord[]
  effects: Effect[]
  lines: string[]
}

const emptyOutcome = (): AbilityOutcome => ({ rolls: [], effects: [], lines: [] })

export function attackBonus(e: Entity, attr: Attribute): number {
  return attrMod(e.attributes[attr] ?? 10) + proficiency(e.level || 1) + (hasCondition(e, 'blessed') ? 2 : 0)
}

export function effectiveDefense(e: Entity, allies?: Entity[]): number {
  let bonus = 0
  if (hasCondition(e, 'shadow_clone') || hasNamedCondition(e, 'shadow clone')) bonus += 3
  if (hasCondition(e, 'iron_bulwark') || hasNamedCondition(e, 'iron bulwark') || hasCondition(e, 'sanctified') || hasNamedCondition(e, 'sanctuary field')) bonus += 3
  else if ((e.conditions || []).some((c) => c.id === 'warded' && !c.name.includes('Mark') && !c.name.includes('Brand'))) bonus += 2
  // Subclass passive bonuses (+1 DEF)
  if (e.subclass?.toLowerCase() === 'juggernaut' || e.passives?.some((p) => p.toLowerCase().includes('iron plate'))) bonus += 1
  if (e.subclass?.toLowerCase() === 'shadow_dancer' || e.passives?.some((p) => p.toLowerCase().includes('elusive grace'))) bonus += 1
  // College of Valor Combat Inspiration: Allies within 3 cells gain +1 Defense
  if (allies && allies.some((a) => a.id !== e.id && a.faction === e.faction && a.hp > 0 && (a.subclass?.toLowerCase() === 'college_of_valor' || a.passives?.some((p) => p.toLowerCase().includes('combat inspiration'))) && chebyshev(a, e) <= 3)) {
    bonus += 1
  }
  return e.defense + bonus
}

export function effectiveSpeed(e: Entity, round = 1, hasVisibleHostiles = false): number {
  if (hasCondition(e, 'frozen') || hasCondition(e, 'rooted')) return 0
  let spd = e.speed || 6
  if (hasCondition(e, 'hasted') || hasNamedCondition(e, 'temporal haste')) spd += 3
  if (hasCondition(e, 'call_of_the_wild') || hasNamedCondition(e, 'call of the wild')) spd += 3
  if (e.subclass?.toLowerCase() === 'shadow_dancer' || e.passives?.some((p) => p.toLowerCase().includes('elusive grace'))) spd += 1
  if (round === 1 && (e.subclass?.toLowerCase() === 'gloomstalker' || e.passives?.some((p) => p.toLowerCase().includes('dread ambusher')))) spd += 2
  if (hasVisibleHostiles && (e.subclass?.toLowerCase() === 'templar' || e.passives?.some((p) => p.toLowerCase().includes('righteous zeal')))) spd += 2
  if (hasCondition(e, 'slowed')) spd = Math.max(1, Math.floor(spd / 2))
  return spd
}

export function initiativeBonus(e: Entity): number {
  let bonus = 0
  if (e.feats?.includes('alert')) bonus += 5
  if (
    e.subclass?.toLowerCase() === 'chronoturge' ||
    e.subclass?.toLowerCase() === 'gloomstalker' ||
    e.passives?.some((p) => {
      const lp = p.toLowerCase()
      return lp.includes('temporal shift') || lp.includes('dread ambusher')
    })
  ) {
    bonus += 3
  }
  return bonus
}

export function saveDC(caster: Entity, attr: Attribute): number {
  return 8 + proficiency(caster.level || 1) + attrMod(caster.attributes[attr] ?? 10)
}

export function chebyshev(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))
}

/** Canonical ability range check matching the 5 ft/cell grid display & tactical overlay. */
export function isWithinAbilityRange(caster: { x: number; z: number }, target: { x: number; z: number }, ability: Pick<Ability, 'range' | 'target'>): boolean {
  if ((ability.range || 0) <= 0 || ability.target === 'self') return true
  return chebyshev(caster, target) <= ability.range
}

export function isTileMovementAbility(ab?: Pick<Ability, 'id' | 'target'> | null): boolean {
  return Boolean(ab && ab.target === 'tile' && ab.id !== 'throw_item')
}

export interface TileMovementValidation {
  ok: boolean
  reason?: 'not_tile_movement' | 'same_tile' | 'out_of_range' | 'occupied' | 'obstructed'
  occupant?: Entity
  message?: string
}

export function validateTileMovementDestination(
  actor: Entity,
  dest: GridPoint,
  ab: Pick<Ability, 'id' | 'name' | 'target' | 'range'>,
  scene: SceneBlueprint | null | undefined,
  entities: Entity[]
): TileMovementValidation {
  if (!isTileMovementAbility(ab)) {
    return { ok: false, reason: 'not_tile_movement', message: `⚠️ ${ab.name} is not a tile movement ability.` }
  }
  const verb = ab.id === 'jump' ? 'jump' : 'teleport'
  if (dest.x === actor.x && dest.z === actor.z) {
    return {
      ok: false,
      reason: 'same_tile',
      message: `⚠️ Already standing on (${dest.x}, ${dest.z}) — choose a different unoccupied tile.`,
    }
  }
  const tileRange = ab.range || 6
  if (!isWithinAbilityRange(actor, dest, { range: tileRange, target: 'tile' })) {
    const dist = chebyshev(actor, dest)
    return {
      ok: false,
      reason: 'out_of_range',
      message: `⚠️ Destination is out of ${ab.name} range (${dist * 5} ft > ${tileRange * 5} ft)!`,
    }
  }
  const occ = entities.find((e) => e.hp > 0 && e.id !== actor.id && e.x === dest.x && e.z === dest.z)
  if (occ) {
    return {
      ok: false,
      reason: 'occupied',
      occupant: occ,
      message: `⚠️ Cannot ${verb} onto ${occ.name} — choose an unoccupied tile!`,
    }
  }
  if (scene) {
    const grid = buildGrid(scene, { entities, ignore: [actor.id] })
    if (!isWalkable(grid, dest.x, dest.z)) {
      return {
        ok: false,
        reason: 'obstructed',
        message: `⚠️ Destination tile (${dest.x}, ${dest.z}) is obstructed or impassable!`,
      }
    }
  }
  return { ok: true }
}

export interface AbilitySummary {
  costLabel: string
  rangeLabel: string
  aoeLabel?: string
  resolutionLabel: string
  damageOrHealLabel?: string
  effectLabel?: string
}

/** Structured mechanical summary used by ActionBar tooltips and CharacterSheetModal. */
export function getAbilitySummary(ability: Ability, caster?: Entity): AbilitySummary {
  const costLabel =
    ability.cost === 'action'
      ? 'Action'
      : ability.cost === 'bonus'
      ? 'Bonus Action'
      : 'Reaction'

  const rangeLabel =
    ability.target === 'self' || ability.range <= 0
      ? 'Self'
      : ability.range === 1
      ? 'Melee (5 ft / 1 cell)'
      : `${ability.range * 5} ft (${ability.range} cells)`

  const aoeLabel = ability.radius && ability.radius > 0
    ? `Radius ${ability.radius * 5} ft (${ability.radius} cells)`
    : undefined

  const attrName = ability.attribute.charAt(0).toUpperCase() + ability.attribute.slice(1)
  const dcVal = caster ? saveDC(caster, ability.attribute) : undefined
  let resolutionLabel = 'Automatic'
  if (ability.kind === 'attack') {
    const atkVal = caster ? ` (${signed(attackBonus(caster, ability.attribute))})` : ''
    resolutionLabel = `${ability.range <= 1 ? 'Melee' : 'Ranged'} Attack [${attrName}${atkVal}]`
  } else if (ability.kind === 'save') {
    const saveAttr = (ability.saveAttribute || 'agility')
    const saveName = saveAttr.charAt(0).toUpperCase() + saveAttr.slice(1)
    resolutionLabel = `${saveName} Save${dcVal !== undefined ? ` (DC ${dcVal})` : ''}${ability.dice ? ' — Half dmg on save' : ''}`
  } else if (ability.kind === 'heal') {
    resolutionLabel = 'Healing'
  } else if (ability.kind === 'buff') {
    resolutionLabel = ability.target === 'enemy' ? 'Debuff / Mark' : 'Ally / Self Buff'
  } else {
    resolutionLabel = 'Tactical Utility'
  }

  let damageOrHealLabel: string | undefined
  if (ability.dice) {
    if (ability.kind === 'heal') {
      const modStr = ability.id === 'healing_draught' ? '' : caster ? signed(attrMod(caster.attributes[ability.attribute] ?? 10)) : ` + ${attrName}`
      damageOrHealLabel = `${ability.dice}${modStr} HP restored`
    } else if (ability.kind === 'save') {
      damageOrHealLabel = `${ability.dice} ${ability.damageType || 'damage'}`.trim()
    } else {
      const modStr = caster ? signed(attrMod(caster.attributes[ability.attribute] ?? 10)) : ` + ${attrName}`
      damageOrHealLabel = `${ability.dice}${modStr} ${ability.damageType || 'damage'}`.trim()
    }
  }

  let effectLabel: string | undefined
  if (ability.applies) {
    const condInfo = CONDITIONS[ability.applies.id]
    const condName = condInfo?.name || ability.applies.name
    const turnsText = ability.applies.turns > 0 ? ` (${ability.applies.turns}t)` : ''
    effectLabel = `${condInfo?.icon || '✨'} ${condName}${turnsText}: ${condInfo?.description || ''}`
  }

  return { costLabel, rangeLabel, aoeLabel, resolutionLabel, damageOrHealLabel, effectLabel }
}

export interface TerrainAttackModifier {
  blocked: boolean
  blockedReason?: string
  coverBonus: number
  obscured: boolean
  coverReason?: string
  obscuredReason?: string
}

/**
 * Tactical Terrain & Cover System (D&D 5e inspired):
 * - Blocked: Solid obstacles (walls, pillars, closed doors) completely block line of sight.
 * - Partial Cover: Low obstacles (crates, barrels, tables, rubble) or high-ground elevation grant +2 Defense.
 * - Obscured: Dense fog, spectral void mists, or distance through fog impose Disadvantage on ranged attacks.
 */
export function checkAttackTerrain(
  attacker: Entity,
  target: Entity,
  scene?: SceneBlueprint,
  isMelee = false
): TerrainAttackModifier {
  if (!scene) {
    return { blocked: false, coverBonus: 0, obscured: false }
  }

  const dist = Math.hypot(target.x - attacker.x, target.z - attacker.z)
  // Melee attacks (adjacent) cannot be blocked by line of sight
  if (isMelee || dist <= 1.5) {
    return { blocked: false, coverBonus: 0, obscured: false }
  }

  // 1. Line of Sight Check (Full Cover / Solid Walls / Pillars)
  const grid = buildGrid(scene, { entities: [attacker, target], ignore: [attacker.id, target.id] })
  const hasSight = lineOfSight(grid, { x: attacker.x, z: attacker.z }, { x: target.x, z: target.z })
  if (!hasSight) {
    return {
      blocked: true,
      blockedReason: 'Path blocked by solid terrain (wall or obstacle)',
      coverBonus: 0,
      obscured: false,
    }
  }

  // 2. Cover Bonus (+2 AC for Half Cover):
  // Low obstacles (crates, barrels, tables, rubble) or high ground defense
  let coverBonus = 0
  let coverReason = ''

  if (scene.heights) {
    const aElev = scene.heights[attacker.z * scene.width + attacker.x] || 0
    const tElev = scene.heights[target.z * scene.width + target.x] || 0
    if (tElev > aElev) {
      coverBonus += 2
      coverReason = 'Elevated High Ground Cover (+2 Def)'
    }
  }

  if (coverBonus === 0) {
    // Check if target is adjacent to an obstacle positioned between target and attacker
    const neighbors: [number, number][] = [
      [target.x - 1, target.z],
      [target.x + 1, target.z],
      [target.x, target.z - 1],
      [target.x, target.z + 1],
    ]
    for (const [nx, nz] of neighbors) {
      const dToAttacker = Math.hypot(nx - attacker.x, nz - attacker.z)
      if (dToAttacker < dist) {
        const hasObs = scene.obstacles.some((o) => {
          const ow = o.w ?? 1
          const od = o.d ?? 1
          return nx >= o.x && nx < o.x + ow && nz >= o.z && nz < o.z + od
        })
        const hasInter = scene.interactables.some((i) => i.x === nx && i.z === nz && !i.hidden)
        if (hasObs || hasInter) {
          coverBonus = 2
          coverReason = 'Partial Terrain Cover (+2 Def)'
          break
        }
      }
    }
  }

  // 3. Obscuration Check (Disadvantage on ranged attack rolls):
  // Dense or spectral fog, steam clouds, or long range through misty air
  let obscured = false
  let obscuredReason = ''
  const fog = scene.ambient?.fogLevel
  if ((fog === 'dense' || fog === 'spectral') && dist > 4) {
    obscured = true
    obscuredReason = `Obscured by ${fog === 'spectral' ? 'Spectral Void Mist' : 'Dense Fog'}`
  } else if (fog === 'misty' && dist > 7) {
    obscured = true
    obscuredReason = 'Obscured by Distance & Mist'
  }

  // Check Steam Cloud surfaces on target tile or along the line of fire
  if (!obscured && scene.surfaces?.some((s) => s.type === 'steam')) {
    const steamSet = new Set(scene.surfaces.filter((s) => s.type === 'steam').map((s) => `${s.x},${s.z}`))
    if (steamSet.has(`${target.x},${target.z}`)) {
      obscured = true
      obscuredReason = 'Obscured by Steam Cloud'
    } else {
      let x0 = attacker.x
      let z0 = attacker.z
      const x1 = target.x
      const z1 = target.z
      const dx = Math.abs(x1 - x0)
      const dz = Math.abs(z1 - z0)
      const sx = x0 < x1 ? 1 : -1
      const sz = z0 < z1 ? 1 : -1
      let err = dx - dz
      while (x0 !== x1 || z0 !== z1) {
        if ((x0 !== attacker.x || z0 !== attacker.z) && steamSet.has(`${x0},${z0}`)) {
          obscured = true
          obscuredReason = 'Obscured by Steam Cloud'
          break
        }
        const e2 = 2 * err
        if (e2 > -dz) {
          err -= dz
          x0 += sx
        }
        if (e2 < dx) {
          err += dx
          z0 += sz
        }
      }
    }
  }

  return {
    blocked: false,
    coverBonus,
    obscured,
    coverReason,
    obscuredReason,
  }
}

export interface AttackOptions {
  abilityId?: string
  attribute: Attribute
  dice: string
  damageType?: string
  label: string
  advantage?: Advantage
  /** Extra dice added on hit, e.g. Ambush "2d6" */
  bonusDice?: string
  applies?: Condition
  melee?: boolean
  highGround?: boolean
  scene?: SceneBlueprint
  rng?: Rng
  others?: Entity[]
  attackerResource?: CombatantResource
  defenderResource?: CombatantResource
  allowReactions?: boolean
}

export function resolveAttack(attacker: Entity, target: Entity, o: AttackOptions): AbilityOutcome {
  const out = emptyOutcome()
  const rng = o.rng ?? Math.random

  // Check terrain modifiers (Blocked by terrain, Cover +2 Def, Obscured Disadvantage)
  let coverTag = ''
  let defBonus = 0
  let terrainDisadv = false

  if (o.scene) {
    const terrain = checkAttackTerrain(attacker, target, o.scene, o.melee)
    if (terrain.blocked) {
      out.rolls.push({
        kind: 'attack',
        label: `${o.label} vs ${target.name} [Blocked by Terrain]`,
        actorName: attacker.name,
        dice: [1],
        sides: 20,
        modifier: 0,
        total: 0,
        dc: effectiveDefense(target),
        success: false,
      })
      out.lines.push(`🧱 ${attacker.name}'s ${o.label} strikes solid terrain and cannot reach ${target.name}!`)
      return out
    }
    if (terrain.coverBonus > 0) {
      defBonus += terrain.coverBonus
      coverTag += ` [${terrain.coverReason}]`
    }
    if (terrain.obscured) {
      terrainDisadv = true
      coverTag += ` [${terrain.obscuredReason} - Disadv]`
    }
  }

  const hasAssassinate =
    attacker.subclass?.toLowerCase() === 'assassin' ||
    Boolean(attacker.passives?.some((p) => p.toLowerCase().includes('assassinate')))
  const assassinateAdv = hasAssassinate && hasCondition(target, 'surprised') ? 'advantage' : 'none'
  const hasDeathMark = hasCondition(target, 'death_marked') || hasNamedCondition(target, 'death mark')
  const hasBloodRage = hasCondition(attacker, 'raged') || hasNamedCondition(attacker, 'blood rage')

  const adv = combineAdvantage(
    o.advantage ?? 'none',
    hasCondition(attacker, 'hidden') ? 'advantage' : 'none',
    assassinateAdv,
    hasDeathMark ? 'advantage' : 'none',
    hasBloodRage && o.melee ? 'advantage' : 'none',
    hasCondition(target, 'blinded') ? 'advantage' : 'none',
    hasCondition(attacker, 'poisoned') || hasCondition(attacker, 'hexed') || hasCondition(attacker, 'viciously_mocked') || hasCondition(attacker, 'blinded') ? 'disadvantage' : 'none',
    terrainDisadv ? 'disadvantage' : 'none',
    hasCondition(target, 'prone') && o.melee ? 'advantage' : 'none',
    hasCondition(target, 'prone') && !o.melee ? 'disadvantage' : 'none',
    hasCondition(target, 'hidden') ? 'disadvantage' : 'none',
  )
  const d20 = rollD20(adv, rng)
  const highGroundBonus = o.highGround ? 2 : 0
  const bonus = attackBonus(attacker, o.attribute) + highGroundBonus
  const total = d20.kept + bonus
  const def = effectiveDefense(target, o.others) + defBonus
  const critThreshold =
    attacker.subclass?.toLowerCase() === 'hexblade' ||
    (!o.melee && attacker.feats?.includes('spell_sniper')) ||
    Boolean(attacker.passives?.some((p) => p.includes('19–20') || p.includes('19-20')))
      ? 19
      : 20
  const rawHit = d20.kept >= critThreshold || (d20.kept !== 1 && total >= def)
  const crit = d20.kept >= critThreshold || (rawHit && hasAssassinate && hasCondition(target, 'surprised'))
  const hit = crit || rawHit
  const highGroundTag = o.highGround ? ' [High Ground +2]' : ''
  out.rolls.push({
    kind: 'attack',
    label: `${o.label} vs ${target.name}${adv !== 'none' ? ` (${adv})` : ''}${highGroundTag}${coverTag}`,
    actorName: attacker.name,
    dice: d20.dice,
    sides: 20,
    modifier: bonus,
    total,
    dc: def,
    success: hit,
    critical: crit,
  })
  if (hasCondition(attacker, 'hidden')) out.effects.push({ type: 'remove_condition', targetId: attacker.id, conditionId: 'hidden' })

  const defHasReaction = o.defenderResource ? (o.defenderResource.reactionAvailable !== false) : true

  if (!hit) {
    out.lines.push(`${attacker.name}'s ${o.label} misses ${target.name}.`)

    // Defensive Reaction: Riposte (Vanguard / Riposte ability)
    const canRiposte =
      o.melee &&
      defHasReaction &&
      target.hp > 0 &&
      !hasCondition(target, 'stunned') &&
      !hasCondition(target, 'frozen') &&
      !hasCondition(target, 'slowed') &&
      !hasCondition(target, 'surprised') &&
      (target.abilities?.includes('riposte') || target.archetype === 'vanguard') &&
      o.allowReactions !== false

    if (canRiposte) {
      if (o.defenderResource) o.defenderResource.reactionAvailable = false
      out.effects.push({ type: 'reaction_spent', targetId: target.id })
      const ripD20 = rollD20('none', rng)
      const ripBonus = attackBonus(target, 'might')
      const ripTotal = ripD20.kept + ripBonus
      const ripDc = effectiveDefense(attacker)
      const ripCrit = ripD20.kept === 20
      const ripHit = ripCrit || (ripD20.kept !== 1 && ripTotal >= ripDc)
      out.rolls.push({
        kind: 'attack',
        label: `Riposte Reaction vs ${attacker.name}`,
        actorName: target.name,
        dice: ripD20.dice,
        sides: 20,
        modifier: ripBonus,
        total: ripTotal,
        dc: ripDc,
        success: ripHit,
        critical: ripCrit,
      })
      if (ripHit) {
        const ripDmg = rollDice('1d8', rng, ripCrit)
        const ripMod = attrMod(target.attributes.might ?? 10)
        const ripAmt = Math.max(1, ripDmg.total + ripMod)
        out.rolls.push({
          kind: 'damage',
          label: 'Riposte damage (slashing)',
          actorName: target.name,
          dice: ripDmg.dice,
          sides: 8,
          modifier: ripMod + ripDmg.bonus,
          total: ripAmt,
          critical: ripCrit,
        })
        out.effects.push({ type: 'damage', targetId: attacker.id, amount: ripAmt, damageType: 'slashing' })
        out.lines.push(`⚔️ REACTION: ${target.name} uses Riposte! Punishing ${attacker.name}'s miss with an immediate counter-attack hitting for ${ripAmt} slashing damage!`)
      } else {
        out.lines.push(`⚔️ REACTION: ${target.name} uses Riposte to retaliate against ${attacker.name}, but the counter-strike misses!`)
      }
    }

    return out
  }

  // Defensive Reaction: Shield Spell (Arcanist / Spellcasters)
  const canShield =
    defHasReaction &&
    target.hp > 0 &&
    !hasCondition(target, 'stunned') &&
    !hasCondition(target, 'frozen') &&
    !hasCondition(target, 'slowed') &&
    !hasCondition(target, 'surprised') &&
    (target.abilities?.includes('shield_reaction') || target.archetype === 'arcanist' || target.archetype === 'warlock') &&
    o.allowReactions !== false

  if (canShield && !crit && total < def + 5) {
    if (o.defenderResource) o.defenderResource.reactionAvailable = false
    out.effects.push({ type: 'reaction_spent', targetId: target.id })
    out.effects.push({ type: 'condition', targetId: target.id, condition: makeCondition('warded', 1) })
    const lastRoll = out.rolls[out.rolls.length - 1]
    if (lastRoll) {
      lastRoll.success = false
      lastRoll.label += ` [Deflected by Shield]`
    }
    out.lines.push(`🛡️ REACTION: ${target.name} casts Shield! An arcane barrier adds +5 Defense (${def} ➔ ${def + 5}), deflecting ${attacker.name}'s ${o.label}!`)
    return out
  }

  // Defensive Reaction: Uncanny Dodge (Shadowblade / Rogues)
  let usedUncannyDodge = false
  const canUncannyDodge =
    defHasReaction &&
    target.hp > 0 &&
    !hasCondition(target, 'stunned') &&
    !hasCondition(target, 'frozen') &&
    !hasCondition(target, 'slowed') &&
    !hasCondition(target, 'surprised') &&
    (target.abilities?.includes('uncanny_dodge') || target.archetype === 'shadowblade') &&
    o.allowReactions !== false

  if (canUncannyDodge) {
    if (o.defenderResource) o.defenderResource.reactionAvailable = false
    out.effects.push({ type: 'reaction_spent', targetId: target.id })
    usedUncannyDodge = true
  }

  let dmg = rollDice(o.dice, rng, crit)
  if (o.melee && attacker.feats?.includes('savage_attacker')) {
    const dmg2 = rollDice(o.dice, rng, crit)
    if (dmg2.total > dmg.total) dmg = dmg2
  }
  const mod = attrMod(attacker.attributes[o.attribute] ?? 10)
  const hasFrenzy =
    o.melee &&
    (attacker.subclass?.toLowerCase() === 'berserker' || Boolean(attacker.passives?.some((p) => p.toLowerCase().includes('frenzy')))) &&
    attacker.hp <= Math.ceil(attacker.maxHp / 2)
  const frenzyBonus = hasFrenzy ? 2 : 0
  const bloodRageBonus = hasBloodRage && o.melee ? 3 : 0
  const gwmBonus = o.melee && attacker.feats?.includes('great_weapon_master') ? 3 : 0

  let amount = Math.max(1, dmg.total + mod + frenzyBonus + bloodRageBonus + gwmBonus)
  let dice = [...dmg.dice]
  if (o.bonusDice) {
    const extra = rollDice(o.bonusDice, rng, crit)
    amount += extra.total
    dice = dice.concat(extra.dice)
  }
  const hasCoatedWeapon = o.melee && (hasCondition(attacker, 'dipped') || hasNamedCondition(attacker, 'coated'))
  if (hasCoatedWeapon) {
    const coatedRoll = rollDice('1d4', rng, crit)
    amount += coatedRoll.total
    dice = dice.concat(coatedRoll.dice)
  }
  const hasHuntersMark = hasCondition(target, 'marked') || hasNamedCondition(target, "hunter's mark")
  const primalBondBonus =
    hasHuntersMark &&
    (attacker.subclass?.toLowerCase() === 'beast_warden' || attacker.passives?.some((p) => p.toLowerCase().includes('primal bond')))
      ? 2
      : 0
  if (hasHuntersMark) {
    const hmRoll = rollDice('1d6', rng, crit)
    amount += hmRoll.total + primalBondBonus
    dice = dice.concat(hmRoll.dice)
  }
  const hasHex = hasCondition(target, 'hexed') || hasNamedCondition(target, 'hex')
  if (hasHex) {
    const hexRoll = rollDice('1d6', rng, crit)
    amount += hexRoll.total
    dice = dice.concat(hexRoll.dice)
  }

  // Death Mark (+50% damage from all attacks)
  const deathMarkBonus = hasDeathMark ? Math.max(1, Math.floor(amount * 0.5)) : 0
  amount += deathMarkBonus

  // Berserker Execute: Double damage against targets at or below 35% HP
  const isExecuteTrigger = o.abilityId === 'execute' && target.hp <= Math.ceil(target.maxHp * 0.35)
  if (isExecuteTrigger) {
    amount *= 2
  }

  // Physical damage resistance from Blood Rage (50%)
  const isPhysicalDmg = o.damageType === 'slashing' || o.damageType === 'piercing' || o.damageType === 'bludgeoning'
  const targetHasRage = hasCondition(target, 'raged') || hasNamedCondition(target, 'blood rage')
  if (isPhysicalDmg && targetHasRage) {
    amount = Math.max(1, Math.floor(amount / 2))
  }

  if (usedUncannyDodge) {
    const rawAmt = amount
    amount = Math.max(1, Math.floor(amount / 2))
    out.lines.push(`💨 REACTION: ${target.name} uses Uncanny Dodge! Halving incoming attack damage (${rawAmt} ➔ ${amount})!`)
  }

  out.rolls.push({
    kind: 'damage',
    label: `${o.label} damage${o.damageType ? ` (${o.damageType})` : ''}${o.bonusDice ? ' + Ambush' : ''}${hasFrenzy ? ' + Frenzy' : ''}${bloodRageBonus ? ' + Blood Rage' : ''}${deathMarkBonus ? ' + Death Mark (+50%)' : ''}${hasHuntersMark ? " + Hunter's Mark" : ''}${primalBondBonus ? ' + Primal Bond' : ''}${hasHex ? ' + Hex' : ''}${gwmBonus ? ' + GWM' : ''}${hasCoatedWeapon ? ' + Coated' : ''}${isExecuteTrigger ? ' [EXECUTE x2!]' : ''}${isPhysicalDmg && targetHasRage ? ' [Rage Resist]' : ''}${usedUncannyDodge ? ' [Uncanny Dodge]' : ''}`,
    actorName: attacker.name,
    dice,
    sides: dmg.sides,
    modifier: mod + dmg.bonus + frenzyBonus + bloodRageBonus + deathMarkBonus + primalBondBonus + gwmBonus,
    total: amount,
    critical: crit,
  })
  out.effects.push({ type: 'damage', targetId: target.id, amount, damageType: o.damageType })
  if (o.applies) out.effects.push({ type: 'condition', targetId: target.id, condition: { ...o.applies } })
  out.lines.push(`${crit ? 'CRITICAL! ' : ''}${isExecuteTrigger ? '💀 MERCILESS EXECUTE! ' : ''}${attacker.name}'s ${o.label} hits ${target.name} for ${amount}${o.damageType ? ` ${o.damageType}` : ''} damage.`)

  // Templar Holy Brand: Allies recover 4 HP when striking a branded foe
  if ((hasCondition(target, 'holy_branded') || hasNamedCondition(target, 'holy brand')) && attacker.hp > 0) {
    out.effects.push({ type: 'heal', targetId: attacker.id, amount: 4 })
    out.lines.push(`⚜️ **Holy Brand**: Golden runes flare on ${target.name}, restoring **+4 HP** to ${attacker.name}!`)
  }

  // Defensive Reaction: Hellish Rebuke (Warlock / Tieflings)
  const canHellishRebuke =
    defHasReaction &&
    !usedUncannyDodge &&
    target.hp > 0 &&
    !hasCondition(target, 'stunned') &&
    !hasCondition(target, 'frozen') &&
    !hasCondition(target, 'slowed') &&
    !hasCondition(target, 'surprised') &&
    (target.abilities?.includes('hellish_rebuke') || target.archetype === 'warlock' || target.race === 'tiefling') &&
    o.allowReactions !== false

  if (canHellishRebuke) {
    if (o.defenderResource) o.defenderResource.reactionAvailable = false
    out.effects.push({ type: 'reaction_spent', targetId: target.id })
    const rebukeDice = rollDice('2d10', rng)
    const rebukeAmt = Math.max(1, rebukeDice.total)
    out.rolls.push({
      kind: 'damage',
      label: 'Hellish Rebuke Reaction (fire)',
      actorName: target.name,
      dice: rebukeDice.dice,
      sides: 10,
      modifier: 0,
      total: rebukeAmt,
    })
    out.effects.push({ type: 'damage', targetId: attacker.id, amount: rebukeAmt, damageType: 'fire' })
    out.lines.push(`🔥 REACTION: ${target.name} retaliates with Hellish Rebuke! Wrathful flames engulf ${attacker.name} for ${rebukeAmt} fire damage!`)
  }

  return out
}

export interface CheckResult {
  roll: RollRecord
}

export function rollCheck(actor: Entity, attribute: Attribute, dc: number, label: string, advantage: Advantage = 'none', rng: Rng = Math.random): RollRecord {
  let d20 = rollD20(advantage, rng)
  const hasLucky = Boolean(actor.feats?.includes('lucky'))
  if (hasLucky && d20.kept === 1) {
    d20 = rollD20(advantage, rng)
  }
  const modifier =
    attrMod(actor.attributes[attribute] ?? 10) +
    (actor.faction === 'party' ? proficiency(actor.level || 1) : 0) +
    (hasCondition(actor, 'blessed') ? 2 : 0) +
    (hasLucky ? 1 : 0)
  const total = d20.kept + modifier
  return {
    kind: 'check',
    label: `${label} (${attribute[0].toUpperCase()}${attribute.slice(1)})${advantage !== 'none' ? ` [${advantage}]` : ''}${hasLucky ? ' [Lucky]' : ''}`,
    actorName: actor.name,
    dice: d20.dice,
    sides: 20,
    modifier,
    total,
    dc,
    success: d20.kept === 20 || (d20.kept !== 1 && total >= dc),
    critical: d20.kept === 20,
  }
}

export const CLASS_SAVING_THROW_PROFICIENCIES: Record<string, Attribute[]> = {
  vanguard: ['might', 'resilience'],      // Fighter: Str & Con
  berserker: ['might', 'resilience'],     // Barbarian: Str & Con
  shadowblade: ['agility', 'intellect'],  // Rogue: Dex & Int
  arcanist: ['intellect', 'awareness'],   // Wizard: Int & Wis
  adept: ['might', 'agility'],            // Monk: Str & Dex
  cleric: ['awareness', 'presence'],      // Cleric: Wis & Cha
  templar: ['awareness', 'presence'],     // Paladin: Wis & Cha
  paladin: ['awareness', 'presence'],
  ranger: ['might', 'agility'],           // Ranger: Str & Dex
  bard: ['agility', 'presence'],          // Bard: Dex & Cha
  warlock: ['awareness', 'presence'],     // Warlock: Wis & Cha
  sorcerer: ['resilience', 'presence'],   // Sorcerer: Con & Cha
  druid: ['intellect', 'awareness'],      // Druid: Int & Wis
}

export function isSavingThrowProficient(entity: Entity, attr: Attribute): boolean {
  const profs = CLASS_SAVING_THROW_PROFICIENCIES[entity.archetype || ''] || []
  return profs.includes(attr)
}

export function getSavingThrowModifier(entity: Entity, attr: Attribute, allies?: Entity[]): number {
  const baseMod = attrMod(entity.attributes[attr] ?? 10)
  const isProf = isSavingThrowProficient(entity, attr)
  const profBonus = isProf && entity.faction === 'party' ? proficiency(entity.level || 1) : 0
  const blessedBonus = hasCondition(entity, 'blessed') ? 2 : 0
  const luckyBonus = Boolean(entity.feats?.includes('lucky')) ? 1 : 0
  const auraBonus =
    allies &&
    allies.some(
      (a) =>
        a.id !== entity.id &&
        a.faction === entity.faction &&
        a.hp > 0 &&
        (a.subclass?.toLowerCase() === 'lifebringer' || a.passives?.some((p) => p.toLowerCase().includes('aura of grace'))) &&
        chebyshev(a, entity) <= 3
    )
      ? 1
      : 0
  return baseMod + profBonus + blessedBonus + luckyBonus + auraBonus
}

export function rollSavingThrow(
  actor: Entity,
  attribute: Attribute,
  dc: number,
  label: string,
  advantage: Advantage = 'none',
  rng: Rng = Math.random
): RollRecord {
  let d20 = rollD20(advantage, rng)
  const hasLucky = Boolean(actor.feats?.includes('lucky'))
  if (hasLucky && d20.kept === 1) {
    d20 = rollD20(advantage, rng)
  }
  const modifier = getSavingThrowModifier(actor, attribute)
  const total = d20.kept + modifier
  const isProf = isSavingThrowProficient(actor, attribute)
  return {
    kind: 'save',
    label: `${label} (${attribute[0].toUpperCase()}${attribute.slice(1)} Save)${isProf ? ' [Proficient]' : ''}${advantage !== 'none' ? ` [${advantage}]` : ''}${hasLucky ? ' [Lucky]' : ''}`,
    actorName: actor.name,
    dice: d20.dice,
    sides: 20,
    modifier,
    total,
    dc,
    success: d20.kept === 20 || (d20.kept !== 1 && total >= dc),
    critical: d20.kept === 20,
  }
}

export interface KnockbackResult {
  moved: boolean
  dest: { x: number; z: number }
  stepsMoved: number
  collided: boolean
  collisionDamage: number
  bystanderId?: string
  elevationDrop: number
  fallDamage: number
  chasmFall: boolean
  lavaHit: boolean
  effects: Effect[]
  rolls: RollRecord[]
  lines: string[]
}

/**
 * Resolves physical knockback physics across a scene grid:
 * - Hitting walls/solid terrain or another combatant deals 1d4 bludgeoning collision damage
 * - Dropping down elevation tiers deals 1d6 fall damage per tier + Prone
 * - Being shoved into a chasm/pit/void knocks standard/elite foes out instantly (or 5d10 crushing damage to bosses)
 * - Being shoved into lava deals 4d6 fire damage + Burning
 * - Landing on hazardous surfaces (fire, oil, poison, electrified_water, ice) resolves immediately
 */
export function resolveKnockbackPhysics(
  target: Entity,
  from: { x: number; z: number },
  maxSteps: number,
  ctx?: { scene?: SceneBlueprint; others?: Entity[]; rng?: Rng }
): KnockbackResult {
  const rng = ctx?.rng ?? Math.random
  const result: KnockbackResult = {
    moved: false,
    dest: { x: target.x, z: target.z },
    stepsMoved: 0,
    collided: false,
    collisionDamage: 0,
    elevationDrop: 0,
    fallDamage: 0,
    chasmFall: false,
    lavaHit: false,
    effects: [],
    rolls: [],
    lines: [],
  }

  const dx = Math.sign(target.x - from.x)
  const dz = Math.sign(target.z - from.z)
  if ((dx === 0 && dz === 0) || maxSteps <= 0) return result

  if (!ctx?.scene) {
    const dest = { x: target.x + dx * maxSteps, z: target.z + dz * maxSteps }
    result.moved = true
    result.dest = dest
    result.stepsMoved = maxSteps
    result.effects.push({ type: 'move', targetId: target.id, x: dest.x, z: dest.z })
    return result
  }

  const scene = ctx.scene
  const others = ctx.others || [target]
  const grid = buildGrid(scene, { entities: others, ignore: [target.id] })
  let curX = target.x
  let curZ = target.z
  const tierAt = (x: number, z: number) => scene.heights?.[z * scene.width + x] ?? 0
  const isBridgedAt = (x: number, z: number) => grid.bridged?.has(z * scene.width + x) || grid.stairs?.has(z * scene.width + x) || false

  for (let s = 1; s <= maxSteps; s++) {
    const nx = curX + dx
    const nz = curZ + dz
    if (!inBounds(grid, nx, nz)) break

    const curTier = isBridgedAt(curX, curZ) ? 0 : tierAt(curX, curZ)
    const nextTier = isBridgedAt(nx, nz) ? 0 : tierAt(nx, nz)
    const obsAtNext = scene.obstacles.find((o) => {
      const ow = Math.max(1, o.w ?? 1)
      const od = Math.max(1, o.d ?? 1)
      return nx >= o.x && nx < o.x + ow && nz >= o.z && nz < o.z + od
    })

    // 1. Chasm / Abyssal Void / Pit knockout
    const isVoidTile =
      !isBridgedAt(nx, nz) &&
      (nextTier < 0 || obsAtNext?.type === 'pit' || obsAtNext?.type === 'space_void')
    if (isVoidTile) {
      result.chasmFall = true
      result.moved = true
      result.stepsMoved += 1
      if (target.isBoss) {
        const dmg = rollDice('5d10', rng)
        result.fallDamage = dmg.total
        result.dest = { x: curX, z: curZ }
        result.rolls.push({ kind: 'damage', label: 'Abyssal Plunge (Boss)', actorName: target.name, dice: dmg.dice, sides: 10, modifier: 0, total: dmg.total })
        result.effects.push({ type: 'damage', targetId: target.id, amount: dmg.total, damageType: 'bludgeoning' })
        result.effects.push({ type: 'condition', targetId: target.id, condition: makeCondition('prone', 1) })
        result.lines.push(`💀 **ABYSSAL EDGE!** ${target.name} teeters over the chasm and suffers ${dmg.total} crushing fall damage!`)
      } else {
        result.dest = { x: nx, z: nz }
        result.fallDamage = Math.max(target.hp, 999)
        result.effects.push({ type: 'move', targetId: target.id, x: nx, z: nz })
        result.effects.push({ type: 'damage', targetId: target.id, amount: result.fallDamage, damageType: 'bludgeoning' })
        result.lines.push(`💀 **CHASM FALL!** ${target.name} plunges off the precipice into the abyss!`)
      }
      return result
    }

    // 2. Molten Lava plunge
    if (obsAtNext?.type === 'lava' && !isBridgedAt(nx, nz)) {
      result.lavaHit = true
      const dmg = rollDice('4d6', rng)
      result.fallDamage = dmg.total
      result.dest = { x: curX, z: curZ }
      result.rolls.push({ kind: 'damage', label: 'Lava Plunge', actorName: target.name, dice: dmg.dice, sides: 6, modifier: 0, total: dmg.total })
      result.effects.push({ type: 'damage', targetId: target.id, amount: dmg.total, damageType: 'fire' })
      result.effects.push({ type: 'condition', targetId: target.id, condition: makeCondition('burning', 2) })
      result.lines.push(`🌋 **${target.name}** is knocked into scorching lava for ${dmg.total} fire damage and catches fire!`)
      if (curX !== target.x || curZ !== target.z) {
        result.moved = true
        result.effects.push({ type: 'move', targetId: target.id, x: curX, z: curZ })
      }
      return result
    }

    // 3. Living creature collision (+1d4 to both)
    const bystander = others.find((e) => e.id !== target.id && e.hp > 0 && e.x === nx && e.z === nz)
    if (bystander) {
      result.collided = true
      result.bystanderId = bystander.id
      const colDmg = rollDice('1d4', rng)
      result.collisionDamage = colDmg.total
      result.rolls.push({ kind: 'damage', label: 'Body Collision', actorName: target.name, dice: colDmg.dice, sides: 4, modifier: 0, total: colDmg.total })
      result.effects.push({ type: 'damage', targetId: target.id, amount: colDmg.total, damageType: 'bludgeoning' })
      result.effects.push({ type: 'damage', targetId: bystander.id, amount: colDmg.total, damageType: 'bludgeoning' })
      result.lines.push(`💥 **${target.name}** crashes into **${bystander.name}** for ${colDmg.total} bludgeoning collision damage!`)
      break
    }

    // 4. Higher cliff wall or solid obstacle collision (+1d4)
    const walkableHere = isWalkable(grid, nx, nz)
    const cliffDrop = !obsAtNext && nextTier < curTier && nextTier >= 0 && !scene.surfaces?.some((sf) => sf.x === nx && sf.z === nz && sf.type === 'water')
    if ((!walkableHere && !cliffDrop) || nextTier > curTier) {
      result.collided = true
      const colDmg = rollDice('1d4', rng)
      result.collisionDamage = colDmg.total
      result.rolls.push({ kind: 'damage', label: 'Wall Slam', actorName: target.name, dice: colDmg.dice, sides: 4, modifier: 0, total: colDmg.total })
      result.effects.push({ type: 'damage', targetId: target.id, amount: colDmg.total, damageType: 'bludgeoning' })
      result.lines.push(`🧱 **${target.name}** slams into solid terrain for ${colDmg.total} bludgeoning collision damage!`)
      break
    }

    // Advance step (including down cliffs!)
    if (nextTier < curTier) {
      result.elevationDrop += curTier - nextTier
    }
    curX = nx
    curZ = nz
    result.stepsMoved += 1
  }

  result.dest = { x: curX, z: curZ }
  result.moved = curX !== target.x || curZ !== target.z
  if (result.moved) {
    result.effects.push({ type: 'move', targetId: target.id, x: curX, z: curZ })
  }

  // Cliff fall damage (1d6 per elevation tier dropped + Prone)
  if (result.elevationDrop > 0) {
    const diceExpr = `${result.elevationDrop}d6`
    const fallRoll = rollDice(diceExpr, rng)
    result.fallDamage = fallRoll.total
    result.rolls.push({ kind: 'damage', label: `Cliff Fall (${result.elevationDrop * 10} ft)`, actorName: target.name, dice: fallRoll.dice, sides: 6, modifier: 0, total: fallRoll.total })
    result.effects.push({ type: 'damage', targetId: target.id, amount: fallRoll.total, damageType: 'bludgeoning' })
    result.effects.push({ type: 'condition', targetId: target.id, condition: makeCondition('prone', 1) })
    result.lines.push(`⬇️ **CLIFF FALL!** ${target.name} drops ${result.elevationDrop * 10} ft for ${fallRoll.total} fall damage and lands Prone!`)
  }

  // Surface hazard at landing tile
  if (result.moved) {
    const surf = scene.surfaces?.find((s) => s.x === curX && s.z === curZ)
    if (surf) {
      const surfOutcome = resolveSurfaceEffect(target, surf.type, rng)
      result.effects.push(...surfOutcome.effects)
      result.rolls.push(...surfOutcome.rolls)
      result.lines.push(...surfOutcome.lines)
    }
  }

  return result
}

function computeSlideDestination(
  entity: Entity,
  from: { x: number; z: number },
  steps: number,
  toward: boolean,
  ctx?: Pick<AbilityContext, 'scene' | 'others'>
): { x: number; z: number } | null {
  const dx = Math.sign(toward ? from.x - entity.x : entity.x - from.x)
  const dz = Math.sign(toward ? from.z - entity.z : entity.z - from.z)
  if (dx === 0 && dz === 0) return null

  if (!ctx?.scene) {
    return { x: entity.x + dx * steps, z: entity.z + dz * steps }
  }
  const grid = buildGrid(ctx.scene, { entities: ctx.others || [entity], ignore: [entity.id] })
  let best: { x: number; z: number } | null = null
  for (let s = 1; s <= steps; s++) {
    const cx = entity.x + dx * s
    const cz = entity.z + dz * s
    if (toward && cx === from.x && cz === from.z) break
    if (!isWalkable(grid, cx, cz)) break
    best = { x: cx, z: cz }
  }
  return best
}

export function resolveSaveAbility(
  caster: Entity,
  target: Entity,
  ability: Ability,
  rng: Rng = Math.random,
  ctx: { center?: { x: number; z: number }; others?: Entity[]; scene?: SceneBlueprint } = {}
): AbilityOutcome {
  const out = emptyOutcome()
  const dc = saveDC(caster, ability.attribute)
  const saveAttr = ability.saveAttribute ?? 'agility'
  let d20 = rollD20('none', rng)
  const hasLucky = Boolean(target.feats?.includes('lucky'))
  if (hasLucky && d20.kept === 1) {
    d20 = rollD20('none', rng)
  }
  const modifier = getSavingThrowModifier(target, saveAttr, ctx.others)
  const total = d20.kept + modifier
  const saved = d20.kept === 20 || (d20.kept !== 1 && total >= dc)
  out.rolls.push({
    kind: 'save',
    label: `${target.name} ${saveAttr} save vs ${ability.name}`,
    actorName: target.name,
    dice: d20.dice,
    sides: 20,
    modifier,
    total,
    dc,
    success: saved,
  })
  if (ability.dice) {
    const dmg = rollDice(ability.dice, rng)
    const amount = saved ? Math.floor(dmg.total / 2) : dmg.total
    out.rolls.push({ kind: 'damage', label: `${ability.name} damage${saved ? ' (halved)' : ''}`, actorName: caster.name, dice: dmg.dice, sides: dmg.sides, modifier: dmg.bonus, total: amount })
    if (amount > 0) out.effects.push({ type: 'damage', targetId: target.id, amount, damageType: ability.damageType })
    out.lines.push(`${target.name} ${saved ? 'partly resists' : 'is struck by'} ${ability.name} for ${amount} ${ability.damageType ?? ''} damage.`)
  } else {
    out.lines.push(`${target.name} ${saved ? 'resists' : 'succumbs to'} ${caster.name}'s ${ability.name}.`)
  }
  if (!saved && ability.applies) out.effects.push({ type: 'condition', targetId: target.id, condition: { ...ability.applies } })
  if (!saved && ability.id === 'sunburst_slam') {
    out.effects.push({ type: 'condition', targetId: target.id, condition: makeCondition('prone', 1) })
  }
  if (!saved && ability.id === 'shove') {
    const shoveSteps = ctx.scene
      ? Math.max(1, Math.min(3, 1 + Math.max(0, Math.floor((attrMod(caster.attributes.might) - 1) / 2))))
      : 1
    const kb = resolveKnockbackPhysics(target, caster, shoveSteps, { scene: ctx.scene, others: ctx.others, rng })
    out.effects.push(...kb.effects)
    out.rolls.push(...kb.rolls)
    out.lines.push(...kb.lines)
    if (!kb.chasmFall) {
      out.lines.push(`💥 **${target.name}** is shoved backward${kb.moved ? ` to (${kb.dest.x}, ${kb.dest.z})` : ''} and knocked prone!`)
    }
  }
  if (!saved && ability.id === 'chronos_collapse' && ctx.center) {
    const dest = computeSlideDestination(target, ctx.center, 2, true, ctx)
    if (dest && (dest.x !== target.x || dest.z !== target.z)) {
      out.effects.push({ type: 'move', targetId: target.id, x: dest.x, z: dest.z })
      out.lines.push(`🌌 **${target.name}** is dragged toward the gravitational rift!`)
    }
  }
  return out
}

export interface AbilityContext {
  rng?: Rng
  /** All living entities (for Ambush adjacency checks & passive auras). */
  others?: Entity[]
  scene?: SceneBlueprint
  combatantResources?: Record<string, CombatantResource>
  center?: { x: number; z: number }
}

/** Resolve any ability. `targets` already filtered by range/radius by the caller. */
export function resolveAbility(actor: Entity, ability: Ability, targets: Entity[], ctx: AbilityContext = {}): AbilityOutcome {
  const rng = ctx.rng ?? Math.random
  const out = emptyOutcome()
  const merge = (o: AbilityOutcome) => {
    out.rolls.push(...o.rolls)
    out.effects.push(...o.effects)
    out.lines.push(...o.lines)
  }

  switch (ability.kind) {
    case 'attack': {
      const effectiveTargets = ability.id === 'blade_waltz' ? targets.slice(0, 3) : targets
      for (const t of effectiveTargets) {
        let bonusDice: string | undefined
        if (ability.id === 'twin_daggers' || ability.id === 'shortbow') {
          const allyAdjacent = (ctx.others ?? []).some((o) => o.id !== actor.id && o.faction === actor.faction && o.hp > 0 && chebyshev(o, t) <= 1)
          if (hasCondition(actor, 'hidden') || (ability.id === 'twin_daggers' && allyAdjacent)) bonusDice = '2d6'
        }

        // Calculate High Ground Advantage (+2 attack roll when elevated above target)
        let highGround = false
        if (ctx.scene?.heights) {
          const aElev = ctx.scene.heights[actor.z * ctx.scene.width + actor.x] || 0
          const tElev = ctx.scene.heights[t.z * ctx.scene.width + t.x] || 0
          if (aElev > tElev) highGround = true
        }

        const atkOutcome = resolveAttack(actor, t, {
          abilityId: ability.id,
          attribute: ability.attribute,
          dice: ability.dice ?? '1d4',
          damageType: ability.damageType,
          label: ability.name,
          advantage: ability.id === 'umbral_strike' || ability.id === 'reckless_cleave' ? 'advantage' : undefined,
          bonusDice,
          applies: ability.applies,
          melee: ability.range <= 1,
          highGround,
          scene: ctx.scene,
          others: ctx.others,
          rng,
          attackerResource: ctx.combatantResources?.[actor.id],
          defenderResource: ctx.combatantResources?.[t.id],
        })
        merge(atkOutcome)

        const didHitTarget = atkOutcome.effects.some((fx) => fx.type === 'damage' && fx.targetId === t.id && fx.amount > 0)
        // Knockback on Open Hand Slam, Shield Slam, Open Hand Technique Flurry of Blows, or Repelling Eldritch Blast
        const hasOpenHandTech =
          ability.id === 'flurry_of_blows' &&
          (actor.subclass?.toLowerCase() === 'open_hand' || actor.passives?.some((p) => p.toLowerCase().includes('open hand technique')))
        if (didHitTarget && (ability.id === 'open_hand_slam' || ability.id === 'shield_slam' || ability.id === 'eldritch_blast' || hasOpenHandTech)) {
          if (hasOpenHandTech) {
            out.effects.push({ type: 'condition', targetId: t.id, condition: makeCondition('prone', 1) })
          }
          const pushSteps = ability.id === 'open_hand_slam' ? 2 : 1
          const kb = resolveKnockbackPhysics(t, actor, pushSteps, { scene: ctx.scene, others: ctx.others, rng })
          out.effects.push(...kb.effects)
          out.rolls.push(...kb.rolls)
          out.lines.push(...kb.lines)
          if (kb.moved && !kb.chasmFall) {
            out.lines.push(`💥 **${t.name}** is blasted backward${hasOpenHandTech ? ' and tripped Prone' : ''}!`)
          }
        }

        // Mirage Strike: Leap back up to 3 cells after striking
        if (ability.id === 'mirage_strike') {
          const leapDest = computeSlideDestination(actor, t, 3, false, ctx)
          if (leapDest && (leapDest.x !== actor.x || leapDest.z !== actor.z)) {
            out.effects.push({ type: 'move', targetId: actor.id, x: leapDest.x, z: leapDest.z })
            out.lines.push(`🪞 **${actor.name}** vanishes through an afterimage, leaping back to (${leapDest.x}, ${leapDest.z})!`)
          }
        }
      }

      // Chain Lightning: Arc from primary target to up to 2 additional nearby hostiles within 4 cells
      if (ability.id === 'chain_lightning' && targets.length > 0 && ctx.others) {
        const primary = targets[0]
        const hitIds = new Set(targets.map((t) => t.id))
        const chainCandidates = ctx.others
          .filter(
            (e) =>
              !hitIds.has(e.id) &&
              e.id !== actor.id &&
              e.hp > 0 &&
              (actor.faction === 'party' ? e.faction === 'enemy' || e.disposition === 'hostile' : e.faction === 'party') &&
              chebyshev(primary, e) <= 4
          )
          .sort((a, b) => chebyshev(primary, a) - chebyshev(primary, b))
          .slice(0, 2)

        for (const arcTarget of chainCandidates) {
          out.lines.push(`⚡ **Chain Lightning** arcs from ${primary.name} to **${arcTarget.name}**!`)
          merge(
            resolveAttack(actor, arcTarget, {
              abilityId: 'chain_lightning',
              attribute: ability.attribute,
              dice: '2d6',
              damageType: ability.damageType,
              label: 'Chain Lightning Arc',
              melee: false,
              scene: ctx.scene,
              others: ctx.others,
              rng,
              allowReactions: false,
            })
          )
        }
      }

      // Soul Rend, Life Drain & Vampiric Bite: Siphon 50% of necrotic damage dealt back as HP to caster
      if (ability.id === 'soul_rend' || ability.id === 'life_drain' || ability.id === 'vampiric_bite') {
        const totalDealt = out.effects
          .filter((fx): fx is Extract<Effect, { type: 'damage' }> => fx.type === 'damage' && fx.targetId !== actor.id)
          .reduce((sum, fx) => sum + fx.amount, 0)
        if (totalDealt > 0) {
          const siphonHeal = Math.max(2, Math.floor(totalDealt / 2))
          out.effects.push({ type: 'heal', targetId: actor.id, amount: siphonHeal })
          out.lines.push(`💀 **Necrotic Siphon**: ${actor.name} drains vital essence, recovering **+${siphonHeal} HP**!`)
        }
      }
      break
    }
    case 'save': {
      const saveCenter = ctx.center || (targets.length > 0 ? { x: targets[0].x, z: targets[0].z } : { x: actor.x, z: actor.z })
      for (const t of targets) {
        merge(resolveSaveAbility(actor, t, ability, rng, { center: saveCenter, others: ctx.others, scene: ctx.scene }))
      }
      break
    }
    case 'heal': {
      const t = targets[0] ?? actor
      if (ability.id === 'help_ally') {
        if (t.id === actor.id) {
          out.lines.push(`⚠️ **${actor.name}** cannot use Help on themselves! A friendly conscious ally must initiate Help.`)
          break
        }
        if (actor.hp <= 0) {
          out.lines.push(`⚠️ Downed allies cannot use abilities! A conscious ally must initiate Help.`)
          break
        }
        const wasDown = t.hp <= 0
        if (wasDown) {
          out.effects.push({ type: 'heal', targetId: t.id, amount: 1 })
          out.lines.push(`🤝 **${actor.name}** uses the **Help** action to revive downed ally **${t.name}** back to their feet with 1 HP!`)
        } else {
          out.effects.push({ type: 'remove_condition', targetId: t.id, conditionId: 'prone' })
          out.effects.push({ type: 'remove_condition', targetId: t.id, conditionId: 'burning' })
          out.effects.push({ type: 'remove_condition', targetId: t.id, conditionId: 'stunned' })
          out.effects.push({ type: 'remove_condition', targetId: t.id, conditionId: 'poisoned' })
          out.effects.push({ type: 'remove_condition', targetId: t.id, conditionId: 'blinded' })
          out.effects.push({ type: 'remove_condition', targetId: t.id, conditionId: 'rooted' })
          out.lines.push(`🤝 **${actor.name}** assists **${t.name}**, helping them shake off debilitations!`)
        }
        break
      }
      const healTargets = targets.length > 0 ? targets : [actor]
      const cleansesAilments =
        ability.id === 'wholeness_of_body' ||
        ability.id === 'mass_restoration' ||
        ability.id === 'words_of_creation' ||
        ability.id === 'divine_intervention'
      for (let i = 0; i < healTargets.length; i++) {
        const ht = healTargets[i]
        const r = rollDice(ability.dice ?? '1d4', rng)
        const mod = ability.id === 'healing_draught' ? 0 : attrMod(actor.attributes[ability.attribute] ?? 10)
        const amount = Math.max(1, r.total + mod)
        out.rolls.push({ kind: 'heal', label: `${ability.name}${healTargets.length > 1 ? ` (${ht.name})` : ''}`, actorName: actor.name, dice: r.dice, sides: r.sides, modifier: mod + r.bonus, total: amount })
        out.effects.push({ type: 'heal', targetId: ht.id, amount })
        if (ability.id === 'divine_intervention') {
          out.effects.push({ type: 'temp_hp', targetId: ht.id, amount: 20 })
        }
        if (ability.applies) {
          out.effects.push({ type: 'condition', targetId: ht.id, condition: { ...ability.applies } })
        }
        if (cleansesAilments) {
          out.effects.push({ type: 'remove_condition', targetId: ht.id, conditionId: 'poisoned' })
          out.effects.push({ type: 'remove_condition', targetId: ht.id, conditionId: 'burning' })
          out.effects.push({ type: 'remove_condition', targetId: ht.id, conditionId: 'frozen' })
          out.effects.push({ type: 'remove_condition', targetId: ht.id, conditionId: 'rooted' })
          out.effects.push({ type: 'remove_condition', targetId: ht.id, conditionId: 'slowed' })
          out.effects.push({ type: 'remove_condition', targetId: ht.id, conditionId: 'blinded' })
          out.effects.push({ type: 'remove_condition', targetId: ht.id, conditionId: 'viciously_mocked' })
          out.effects.push({ type: 'remove_condition', targetId: ht.id, conditionId: 'prone' })
        }
        if (ability.id === 'healing_draught' && i === 0) {
          out.effects.push({ type: 'remove_item', itemName: 'Healing Draught', quantity: 1 })
        }
        out.lines.push(`${actor.name} uses ${ability.name}${ht.id !== actor.id ? ` on ${ht.name}` : ''}, restoring ${amount} HP${ability.id === 'divine_intervention' ? ' + 20 Temp HP' : ''}${cleansesAilments ? ' and cleansing ailments' : ''}.`)
      }
      break
    }
    case 'buff': {
      const t = targets[0] ?? actor
      if (ability.id === 'disengage' || ability.id === 'cunning_disengage') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('disengaged', 1) })
        out.lines.push(`🏃💨 **${actor.name}** focuses on defense and Disengages! Moving will not provoke opportunity attacks for the rest of this turn!`)
        break
      }
      if (ability.id === 'step_of_the_wind') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('disengaged', 1) })
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('blessed', 1) })
        out.lines.push(`💨 **${actor.name}** channels ki for Step of the Wind! Doubling movement and disengaging freely from melee!`)
        break
      }
      if (ability.id === 'shield_reaction') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('warded', 1) })
        out.lines.push(`🛡️✨ **${actor.name}** raises a magical Shield barrier (+2 Defense).`)
        break
      }
      if (ability.id === 'dip') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('dipped', 3) })
        out.lines.push(`🗡️🔥 **${actor.name}** dips their melee weapon into nearby embers/toxins for +1d4 bonus elemental damage for 3 turns!`)
        break
      }
      if (ability.id === 'blood_rage') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('raged', 3) })
        out.lines.push(`🩸 **${actor.name}** enters **Blood Rage**! Melee attacks gain Advantage & +3 damage, and physical damage is halved for 3 turns!`)
        break
      }
      if (ability.id === 'iron_bulwark') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('iron_bulwark', 3) })
        out.lines.push(`🛡️ **${actor.name}** locks into **Iron Bulwark** stance, gaining +3 Defense for 3 turns!`)
        break
      }
      if (ability.id === 'shadow_clone') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('shadow_clone', 2) })
        out.lines.push(`👥 **${actor.name}** weaves an illusory **Shadow Clone** decoy, granting +3 Defense for 2 turns!`)
        break
      }
      if (ability.id === 'sanctuary_field') {
        out.effects.push({ type: 'condition', targetId: t.id, condition: makeCondition('sanctified', 3) })
        out.lines.push(`🕊️ **${actor.name}** casts **Sanctuary Field** on **${t.name}** (+3 Defense and +3 HP/turn regeneration for 3 turns)!`)
        break
      }
      if (ability.id === 'death_mark') {
        out.effects.push({ type: 'condition', targetId: t.id, condition: makeCondition('death_marked', 2) })
        out.lines.push(`🎯 **${actor.name}** marks **${t.name}** with **Death Mark**! Attacks gain Advantage and deal +50% damage for 2 turns!`)
        break
      }
      if (ability.id === 'hunters_mark') {
        out.effects.push({ type: 'condition', targetId: t.id, condition: makeCondition('marked', 3) })
        out.lines.push(`🏹 **${actor.name}** marks **${t.name}** with **Hunter's Mark**! Attacks against ${t.name} deal +1d6 bonus damage for 3 turns!`)
        break
      }
      if (ability.id === 'holy_brand') {
        out.effects.push({ type: 'condition', targetId: t.id, condition: makeCondition('holy_branded', 3) })
        out.lines.push(`⚜️ **${actor.name}** sears **${t.name}** with **Holy Brand**! Allies recover +4 HP whenever striking ${t.name}!`)
        break
      }
      if (ability.id === 'hex') {
        out.effects.push({ type: 'condition', targetId: t.id, condition: makeCondition('hexed', 3) })
        out.lines.push(`🧿 **${actor.name}** curses **${t.name}** with **Hex**! Attacks deal +1d6 necrotic damage and ${t.name} has disadvantage on attacks!`)
        break
      }
      if (ability.id === 'hide') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('hidden', 2) })
        out.lines.push(`👤 **${actor.name}** conceals themselves in the shadows, becoming Hidden from enemy sight!`)
        break
      }
      if (ability.id === 'vanish') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('hidden', 2) })
        out.lines.push(`🌫️ **${actor.name}** shatters the shadows and vanishes from sight, becoming completely Hidden! (+Advantage on attacks, enemies have Disadvantage)`)
        break
      }
      if (ability.id === 'shadow_walk') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('hidden', 2) })
        out.lines.push(`🌫️ **${actor.name}** dissolves into ethereal mist, fading into stealth!`)
        break
      }
      if (ability.id === 'smoke_veil') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('hidden', 2) })
        const nearbyHostiles = (ctx.others ?? []).filter(
          (e) =>
            e.id !== actor.id &&
            e.hp > 0 &&
            areEntitiesHostile(actor, e) &&
            chebyshev(actor, e) <= (ability.radius || 2)
        )
        for (const h of nearbyHostiles) {
          out.effects.push({ type: 'condition', targetId: h.id, condition: makeCondition('blinded', 1) })
        }
        out.lines.push(`💨 **${actor.name}** shatters a smoke pellet, blinding ${nearbyHostiles.length > 0 ? `${nearbyHostiles.length} nearby hostile(s)` : 'the area'} and vanishing into stealth!`)
        break
      }
      if (ability.id === 'shadow_teleport' || ability.id === 'shadow_step') {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: makeCondition('hidden', 2) })
        out.lines.push(`🌑 **${actor.name}** phases through shadows, turning Hidden!`)
        break
      }
      if (ability.id === 'temporal_haste') {
        out.effects.push({ type: 'condition', targetId: t.id, condition: makeCondition('hasted', 2) })
        out.lines.push(`⌛ **${actor.name}** accelerates **${t.name}** through time with **Temporal Haste** (+1 Action, +3 Speed, +2 attacks/saves for 2 turns)!`)
        break
      }
      if (ability.id === 'call_of_the_wild') {
        const buffTargets = targets.length > 0 ? targets : [actor]
        for (const bt of buffTargets) {
          out.effects.push({ type: 'condition', targetId: bt.id, condition: makeCondition('call_of_the_wild', 3) })
        }
        out.lines.push(`🦅 **${actor.name}** unleashes **Call of the Wild**! All allies gain +3 Speed and +2 to attacks & saves for 3 turns!`)
        break
      }
      const buffTargets = targets.length > 0 ? targets : [actor]
      for (const bt of buffTargets) {
        if (ability.applies) out.effects.push({ type: 'condition', targetId: bt.id, condition: { ...ability.applies } })
        out.lines.push(`${actor.name} uses ${ability.name}${bt.id !== actor.id ? ` on ${bt.name}` : ''}.`)
      }
      break
    }
    case 'utility':
      if (ability.applies) {
        out.effects.push({ type: 'condition', targetId: actor.id, condition: { ...ability.applies } })
      }
      out.lines.push(`${actor.name} uses ${ability.name}.`)
      break
  }
  return out
}

// ─────────────────────────────────────────── Opportunity Attacks & Reactions

/** Checks if mover transitions from within reactor's melee reach (Chebyshev <= 1) to outside (Chebyshev > 1). */
export function isLeavingMeleeReach(
  reactorPos: { x: number; z: number },
  from: { x: number; z: number },
  to: { x: number; z: number }
): boolean {
  const distFrom = Math.max(Math.abs(reactorPos.x - from.x), Math.abs(reactorPos.z - from.z))
  const distTo = Math.max(Math.abs(reactorPos.x - to.x), Math.abs(reactorPos.z - to.z))
  return distFrom <= 1 && distTo > 1
}

/** Returns whether a mover can provoke an opportunity attack (not disengaged, not hidden). */
export function canProvokeOpportunityAttack(mover: Entity): boolean {
  if (hasCondition(mover, 'disengaged')) return false
  if (hasCondition(mover, 'hidden')) return false
  return true
}

/** Returns whether a reactor can make an opportunity attack (has reaction, alive, not incapacitated). */
export function canReactorOpportunityAttack(reactor: Entity, resource?: CombatantResource): boolean {
  if (resource && resource.reactionAvailable === false) return false
  if (reactor.hp <= 0) return false
  if (hasCondition(reactor, 'stunned') || hasCondition(reactor, 'frozen') || hasCondition(reactor, 'slowed') || hasCondition(reactor, 'surprised')) return false
  return true
}

/** Determines if two entities are hostile to each other in combat. */
export function areEntitiesHostile(a: Entity, b: Entity): boolean {
  if (a.id === b.id) return false
  if (a.faction === b.faction) return false
  if (a.faction === 'party' && (b.faction === 'enemy' || (b.faction === 'npc' && b.disposition === 'hostile'))) return true
  if (b.faction === 'party' && (a.faction === 'enemy' || (a.faction === 'npc' && a.disposition === 'hostile'))) return true
  if (a.faction === 'enemy' && b.faction === 'party') return true
  return false
}

export interface OpportunityAttackResult {
  triggered: boolean
  reactor: Entity
  outcome: AbilityOutcome
  moverFell: boolean
}

/** Resolves an Opportunity Attack made by `reactor` against `mover`. */
export function resolveOpportunityAttack(
  reactor: Entity,
  mover: Entity,
  options: { scene?: SceneBlueprint; rng?: Rng } = {}
): OpportunityAttackResult {
  const rng = options.rng ?? Math.random
  const meleeAid = reactor.abilities?.find((aid) => {
    const ab = ABILITIES[aid]
    return ab && ab.kind === 'attack' && ab.range <= 1
  })
  const ability = meleeAid ? ABILITIES[meleeAid] : null

  const attr: Attribute = ability?.attribute ?? (reactor.attributes.might >= reactor.attributes.agility ? 'might' : 'agility')
  const dice = ability?.dice ?? '1d8'
  const damageType = ability?.damageType ?? 'slashing'
  const label = ability ? `Opportunity Attack (${ability.name})` : 'Opportunity Attack'

  const outcome = resolveAttack(reactor, mover, {
    attribute: attr,
    dice,
    damageType,
    label,
    melee: true,
    scene: options.scene,
    rng,
    allowReactions: false, // Don't trigger infinite reaction cascades
  })

  // Prepend opportunity attack banner to log lines
  outcome.lines = outcome.lines.map((l) => `⚡ OPPORTUNITY ATTACK! ${l}`)

  let totalDmg = 0
  for (const fx of outcome.effects) {
    if (fx.type === 'damage' && fx.targetId === mover.id) {
      totalDmg += fx.amount
    }
  }
  const moverFell = mover.hp - totalDmg <= 0

  return {
    triggered: true,
    reactor,
    outcome,
    moverFell,
  }
}

/** Resolves the mechanical consequences of stepping onto hazardous surfaces. */
export function resolveSurfaceEffect(entity: Entity, surfaceType: SurfaceType, rng: Rng = Math.random): AbilityOutcome {
  const out = emptyOutcome()
  if (surfaceType === 'fire') {
    const dmg = rollDice('1d6', rng)
    out.rolls.push({ kind: 'damage', label: 'Fire Surface Hazard', actorName: entity.name, dice: dmg.dice, sides: 6, modifier: 0, total: dmg.total })
    out.effects.push({ type: 'damage', targetId: entity.id, amount: dmg.total, damageType: 'fire' })
    out.lines.push(`🔥 ${entity.name} steps into blazing fire, suffering ${dmg.total} fire damage!`)
  } else if (surfaceType === 'poison') {
    const save = rollCheck(entity, 'resilience', 12, 'Poison Slime Hazard', 'none', rng)
    out.rolls.push(save)
    if (!save.success) {
      out.effects.push({ type: 'condition', targetId: entity.id, condition: { id: 'poisoned', name: 'Poisoned', turns: 2 } })
      out.lines.push(`🧪 ${entity.name} fails DC 12 Resilience save and is Poisoned by toxic sludge!`)
    } else {
      out.lines.push(`🧪 ${entity.name} resists the toxic fumes.`)
    }
  } else if (surfaceType === 'ice') {
    const save = rollCheck(entity, 'agility', 12, 'Slick Ice Slip Check', 'none', rng)
    out.rolls.push(save)
    if (!save.success) {
      out.effects.push({ type: 'condition', targetId: entity.id, condition: { id: 'prone', name: 'Prone', turns: 1 } })
      out.lines.push(`❄️ ${entity.name} slips on slick ice and falls Prone!`)
    } else {
      out.lines.push(`❄️ ${entity.name} carefully maintains footing on the frozen ice.`)
    }
  } else if (surfaceType === 'blessed') {
    if (!hasCondition(entity, 'blessed')) {
      out.effects.push({ type: 'condition', targetId: entity.id, condition: { id: 'blessed', name: 'Blessed', turns: 3 } })
      out.lines.push(`✨ ${entity.name} enters a consecrated sanctum, gaining Blessed!`)
    }
  } else if (surfaceType === 'oil') {
    const save = rollCheck(entity, 'agility', 12, 'Slick Oil Slip Check', 'none', rng)
    out.rolls.push(save)
    if (!save.success) {
      out.effects.push({ type: 'condition', targetId: entity.id, condition: { id: 'prone', name: 'Prone', turns: 1 } })
      out.lines.push(`🛢️ ${entity.name} slips in thick oil and tumbles Prone!`)
    } else {
      out.lines.push(`🛢️ ${entity.name} keeps their footing across the slick oil.`)
    }
  } else if (surfaceType === 'electrified_water') {
    const dmg = rollDice('1d6', rng)
    out.rolls.push({ kind: 'damage', label: 'Electrified Water Hazard', actorName: entity.name, dice: dmg.dice, sides: 6, modifier: 0, total: dmg.total })
    out.effects.push({ type: 'damage', targetId: entity.id, amount: dmg.total, damageType: 'lightning' })
    const save = rollCheck(entity, 'resilience', 12, 'Lightning Shock Save', 'none', rng)
    out.rolls.push(save)
    if (!save.success) {
      out.effects.push({ type: 'condition', targetId: entity.id, condition: { id: 'stunned', name: 'Stunned', turns: 1 } })
      out.lines.push(`⚡ ${entity.name} is shocked by electrified water for ${dmg.total} lightning damage and Stunned!`)
    } else {
      out.lines.push(`⚡ ${entity.name} suffers ${dmg.total} lightning damage from the charged water!`)
    }
  } else if (surfaceType === 'steam') {
    out.lines.push(`💨 ${entity.name} steps into obscuring steam mist (ranged attacks suffer Disadvantage).`)
  } else if (surfaceType === 'blood') {
    out.lines.push(`🩸 ${entity.name} splashes through crimson blood (conductive & freezable).`)
  }
  return out
}

/** Expected damage, used by the enemy AI to pick its best option. */
export function expectedValue(actor: Entity, ability: Ability, target: Entity): number {
  if (ability.kind !== 'attack' && ability.kind !== 'save') return 0
  const avg = ability.dice ? rollAverage(ability.dice) : 0
  if (ability.kind === 'attack') {
    const need = effectiveDefense(target) - attackBonus(actor, ability.attribute)
    const p = Math.min(0.95, Math.max(0.05, (21 - need) / 20))
    return p * (avg + attrMod(actor.attributes[ability.attribute] ?? 10))
  }
  return avg * 0.75
}

function rollAverage(expr: string): number {
  const m = expr.match(/(\d*)d(\d+)([+-]\d+)?/)
  if (!m) return 0
  const c = parseInt(m[1] || '1', 10)
  const s = parseInt(m[2], 10)
  return c * ((s + 1) / 2) + (m[3] ? parseInt(m[3], 10) : 0)
}

export function describeEntityShort(e: Entity): string {
  const conds = (e?.conditions || []).length ? ` [${e.conditions.map((c) => c.name).join(', ')}]` : ''
  if (e.faction === 'npc') {
    const rolePart = e.role ? ` | Role: "${e.role}"` : ''
    const descPart = e.description ? ` | Looks: "${e.description}"` : ''
    const lorePart = e.lore ? ` | Knowledge/Rumor: "${e.lore}"` : ''
    const speechPart = e.dialogue ? ` | In-Character Voice: "${e.dialogue}"` : ''
    return `${e.name} (id:${e.id}, NPC, ${e.disposition || 'neutral'}) @(${e.x},${e.z})${rolePart}${descPart}${lorePart}${speechPart}${conds}`
  }
  return `${e.name} (id:${e.id}, ${e.faction}${e.archetype ? ' ' + ARCHETYPES[e.archetype].name : ''}${e.template ? ' ' + ENEMY_TEMPLATES[e.template].name : ''}) @(${e.x},${e.z}) HP ${e.hp}/${e.maxHp} DEF ${effectiveDefense(e)}${conds}`
}

export function attributeLine(e: Entity): string {
  return (Object.keys(e.attributes) as Attribute[]).map((a) => `${a.slice(0, 3).toUpperCase()} ${e.attributes[a]}(${signed(attrMod(e.attributes[a]))})`).join(' ')
}

export interface DeathSaveResult {
  roll: RollRecord
  newDeathSaves: DeathSaves
  revived: boolean
  stabilized: boolean
  dead: boolean
  summary: string
}

/**
 * 5e Death Saving Throws:
 * When a character starts their turn at 0 HP:
 * - d20 >= 10: Success (+1 success). At 3 successes -> Stabilized!
 * - d20 < 10: Failure (+1 failure). At 3 failures -> Dead!
 * - Nat 20: Character regains 1 HP and immediately revives!
 * - Nat 1: Critical Failure (counts as 2 failures)!
 */
export function rollDeathSave(actor: Entity, rng: Rng = Math.random): DeathSaveResult {
  const d20 = Math.floor(rng() * 20) + 1
  const cur = actor.deathSaves ?? { successes: 0, failures: 0, stabilized: false, dead: false }
  const next: DeathSaves = { ...cur }

  let revived = false
  let stabilized = false
  let dead = false
  let summary = ''

  if (d20 === 20) {
    // 5e Rule: Natural 20 instantly regains 1 HP and wakes up!
    revived = true
    next.successes = 0
    next.failures = 0
    next.stabilized = false
    next.dead = false
    summary = `⭐ **NATURAL 20!** ${actor.name} surges with heroic adrenaline, regaining 1 HP and rising from the floor!`
  } else if (d20 === 1) {
    // 5e Rule: Natural 1 counts as two failures!
    next.failures = Math.min(3, next.failures + 2)
    if (next.failures >= 3) {
      next.dead = true
      dead = true
      summary = `☠️ **CRITICAL FAILURE (Roll: 1)!** ${actor.name} suffers 2 Death Save failures and has perished!`
    } else {
      summary = `⚠️ **CRITICAL FAILURE (Roll: 1)!** ${actor.name} suffers 2 Death Save failures! (${next.failures}/3 Failures)`
    }
  } else if (d20 >= 10) {
    // Success: 10 or higher
    next.successes = Math.min(3, next.successes + 1)
    if (next.successes >= 3) {
      next.stabilized = true
      stabilized = true
      summary = `💖 **STABILIZED! (Roll: ${d20})** ${actor.name} has stabilized with 3 successes! (Unconscious but safe)`
    } else {
      summary = `🛡️ **Death Save Success (Roll: ${d20})**: ${actor.name} clings to life! (${next.successes}/3 Successes)`
    }
  } else {
    // Failure: 9 or lower
    next.failures = Math.min(3, next.failures + 1)
    if (next.failures >= 3) {
      next.dead = true
      dead = true
      summary = `☠️ **Death Save Failed (Roll: ${d20})**: ${actor.name} has succumbed to their wounds and perished!`
    } else {
      summary = `💀 **Death Save Failed (Roll: ${d20})**: ${actor.name} slips further into darkness! (${next.failures}/3 Failures)`
    }
  }

  const roll: RollRecord = {
    kind: 'death_save',
    label: `${actor.name} Death Saving Throw (DC 10)`,
    actorName: actor.name,
    dice: [d20],
    sides: 20,
    modifier: 0,
    total: d20,
    dc: 10,
    success: d20 >= 10,
    critical: d20 === 20 || d20 === 1,
  }

  return { roll, newDeathSaves: next, revived, stabilized, dead, summary }
}

export interface CombatEscapeAssessment {
  canFlee: boolean
  isActorsTurn: boolean
  isDisengaged: boolean
  adjacentFoes: Entity[]
  livingFoes: Entity[]
  closestFoeDistance: number | null
  standingOnExit: boolean
  exitTarget?: Exit
  escapeDc: number
  escapeAdvantage: Advantage
  dcBreakdown: string[]
  hasAction: boolean
  previousSceneName?: string
  previousSceneId?: string
  canFleeToCamp: boolean
  reason?: string
}

function getActiveSharedTurnIds(state: GameState): string[] {
  if (!state.combat?.active || !state.combat.order || state.combat.order.length === 0) return []
  const curIdx = state.combat.turnIndex % state.combat.order.length
  const currentId = state.combat.order[curIdx]
  const currentEntity = state.entities[currentId]
  if (!currentEntity || currentEntity.hp <= 0) return [currentId]
  if (currentEntity.faction !== 'party') return [currentId]

  const block: string[] = []
  for (let i = curIdx; i < state.combat.order.length; i++) {
    const id = state.combat.order[i]
    const ent = state.entities[id]
    if (ent && ent.faction === 'party' && ent.hp > 0) {
      block.push(id)
    } else {
      break
    }
  }
  return block.length > 0 ? block : [currentId]
}

/**
 * Assesses whether the active combatant can perform a tactical retreat from combat,
 * checking turn/action availability, active foes, adjacent melee threats, exit proximity, and escape DC.
 */
export function assessCombatEscape(state: GameState, actorId: string): CombatEscapeAssessment {
  const actor = state.entities[actorId]
  if (!actor || actor.hp <= 0) {
    return {
      canFlee: false,
      isActorsTurn: false,
      isDisengaged: false,
      adjacentFoes: [],
      livingFoes: [],
      closestFoeDistance: null,
      standingOnExit: false,
      escapeDc: 12,
      escapeAdvantage: 'none',
      dcBreakdown: ['Character incapacitated'],
      hasAction: false,
      canFleeToCamp: false,
      reason: 'Character is unconscious or incapacitated.',
    }
  }

  const res = state.combat?.combatantResources?.[actor.id]
  const combatActive = Boolean(state.combat?.active)
  const hasTurnOrder = combatActive && (state.combat?.order?.length ?? 0) > 0
  const inActiveBlock = !hasTurnOrder || getActiveSharedTurnIds(state).includes(actor.id)
  const isActorsTurn = !combatActive || (inActiveBlock && !(res?.turnEnded ?? false))
  const hasAction = !combatActive ? true : res ? res.actionAvailable : (state.combat?.actionAvailable ?? true)

  const isDisengaged = hasCondition(actor, 'disengaged') || hasCondition(actor, 'hidden')
  const livingFoes = Object.values(state.entities).filter(
    (e) => e.hp > 0 && areEntitiesHostile(actor, e)
  )
  const adjacentFoes = livingFoes.filter((foe) => {
    return Math.max(Math.abs(foe.x - actor.x), Math.abs(foe.z - actor.z)) <= 1
  })
  const closestFoeDistance =
    livingFoes.length > 0
      ? Math.min(...livingFoes.map((foe) => Math.max(Math.abs(foe.x - actor.x), Math.abs(foe.z - actor.z))))
      : null

  const standingOnExit = (state.scene?.exits || []).some(
    (ex) => Math.max(Math.abs(ex.x - actor.x), Math.abs(ex.z - actor.z)) <= 1
  )
  const exitTarget = (state.scene?.exits || []).find(
    (ex) => Math.max(Math.abs(ex.x - actor.x), Math.abs(ex.z - actor.z)) <= 1
  )

  // Previous area determination from journey memory
  let previousSceneId: string | undefined
  let previousSceneName: string | undefined
  if (state.visited && state.visited.length > 1) {
    const curName = state.scene?.name?.toLowerCase().trim()
    for (let i = state.visited.length - 1; i >= 0; i--) {
      const v = state.visited[i]
      if (v.toLowerCase().trim() !== curName && !v.toLowerCase().includes('camp')) {
        previousSceneName = v
        const found = Object.values(state.scenes || {}).find(
          (s) => s.name.toLowerCase().trim() === v.toLowerCase().trim()
        )
        if (found) previousSceneId = found.id
        break
      }
    }
  }

  let escapeDc = 0
  const dcBreakdown: string[] = []
  let escapeAdvantage: Advantage = 'none'

  if (livingFoes.length === 0) {
    dcBreakdown.push('No living hostiles remaining')
  } else {
    const maxEnemyLevel = Math.max(...livingFoes.map((f) => f.level || 1))
    const baseDc = 12 + Math.floor(Math.max(0, maxEnemyLevel - 1) / 2)
    let rawDc = baseDc
    dcBreakdown.push(`Base DC ${baseDc} (Lv ${maxEnemyLevel} foes)`)

    if (adjacentFoes.length > 0 && !isDisengaged) {
      rawDc += 2
      dcBreakdown.push('In melee reach (+2)')
    }
    if (livingFoes.length >= 3) {
      rawDc += 1
      dcBreakdown.push(`${livingFoes.length} foes pursuing (+1)`)
    }
    if (standingOnExit) {
      rawDc -= 2
      dcBreakdown.push('At exit threshold (-2)')
    }
    escapeDc = Math.min(20, Math.max(10, rawDc))
    if (isDisengaged) {
      escapeAdvantage = 'advantage'
      dcBreakdown.push('Disengaged (Advantage)')
    }
  }

  let canFlee = combatActive
  let reason: string | undefined
  if (!combatActive) {
    canFlee = false
    reason = 'Not currently in combat.'
  } else if (!isActorsTurn) {
    canFlee = false
    reason = `It is not ${actor.name}'s turn in initiative.`
  } else if (!hasAction) {
    canFlee = false
    reason = `${actor.name} has already spent their Action this turn! Retreating requires 1 Action.`
  }

  return {
    canFlee,
    isActorsTurn,
    isDisengaged,
    adjacentFoes,
    livingFoes,
    closestFoeDistance,
    standingOnExit,
    exitTarget,
    escapeDc,
    escapeAdvantage,
    dcBreakdown,
    hasAction,
    previousSceneName,
    previousSceneId,
    canFleeToCamp: true,
    reason,
  }
}

export interface CombatEscapeAttemptResult {
  allowed: boolean
  escaped: boolean
  knockedDown: boolean
  actionSpent: boolean
  roll?: RollRecord
  opportunity: { provoked: boolean; damageDealt: number; lines: string[]; moverFell: boolean }
  reason?: string
}

/**
 * Resolves a Tactical Retreat attempt in combat:
 * verifies turn & Action availability, consumes 1 Action, triggers adjacent Opportunity Attacks
 * unless disengaged or on an exit threshold, and performs an Agility Escape Check vs `escapeDc`.
 */
export function attemptCombatEscape(
  state: GameState,
  actorId: string,
  options: { scene?: SceneBlueprint; rng?: Rng; preRolledCheck?: RollRecord } = {}
): CombatEscapeAttemptResult {
  const assessment = assessCombatEscape(state, actorId)
  if (!assessment.canFlee) {
    return {
      allowed: false,
      escaped: false,
      knockedDown: false,
      actionSpent: false,
      opportunity: { provoked: false, damageDealt: 0, lines: [], moverFell: false },
      reason: assessment.reason || 'Cannot retreat right now.',
    }
  }

  const actor = state.entities[actorId]
  if (!state.combat.combatantResources) state.combat.combatantResources = {}
  const res = state.combat.combatantResources[actorId] || {
    actionAvailable: true,
    bonusAvailable: true,
    movementLeft: state.combat.movementLeft,
    turnEnded: false,
  }
  res.actionAvailable = false
  state.combat.combatantResources[actorId] = res
  if (!state.combat.order?.length || state.combat.order[state.combat.turnIndex] === actorId) {
    state.combat.actionAvailable = false
  }

  // Trigger opportunity attacks first if locked in melee without Disengage and not already at an exit
  let oppResult = { provoked: false, damageDealt: 0, lines: [] as string[], moverFell: false }
  if (!assessment.isDisengaged && assessment.adjacentFoes.length > 0 && !assessment.standingOnExit) {
    oppResult = resolveCombatEscapeOpportunity(state, actor, assessment.adjacentFoes, {
      scene: options.scene ?? state.scene ?? undefined,
      rng: options.rng,
    })
    if (oppResult.damageDealt > 0) {
      actor.hp = Math.max(0, actor.hp - oppResult.damageDealt)
    }
    if (oppResult.moverFell || actor.hp <= 0) {
      actor.hp = 0
      if (!hasCondition(actor, 'prone')) {
        actor.conditions.push(makeCondition('prone', -1))
      }
      return {
        allowed: true,
        escaped: false,
        knockedDown: true,
        actionSpent: true,
        opportunity: oppResult,
        reason: `${actor.name} was struck down while attempting to flee!`,
      }
    }
  }

  // Uncontested combat (0 living foes) succeeds automatically once Action is spent
  if (assessment.livingFoes.length === 0) {
    return {
      allowed: true,
      escaped: true,
      knockedDown: false,
      actionSpent: true,
      opportunity: oppResult,
    }
  }

  const roll =
    options.preRolledCheck ||
    rollCheck(
      actor,
      'agility',
      assessment.escapeDc,
      'Tactical Retreat',
      assessment.escapeAdvantage,
      options.rng ?? Math.random
    )

  return {
    allowed: true,
    escaped: Boolean(roll.success),
    knockedDown: false,
    actionSpent: true,
    roll,
    opportunity: oppResult,
    reason: roll.success ? undefined : `${actor.name} failed the DC ${roll.dc} Agility Escape Check.`,
  }
}

/**
 * Resolves Opportunity Attacks triggered by adjacent threatening foes when a character flees without Disengaging.
 */
export function resolveCombatEscapeOpportunity(
  state: GameState,
  mover: Entity,
  adjacentFoes: Entity[],
  options: { scene?: SceneBlueprint; rng?: Rng } = {}
): { provoked: boolean; damageDealt: number; lines: string[]; moverFell: boolean } {
  if (hasCondition(mover, 'disengaged') || hasCondition(mover, 'hidden')) {
    return {
      provoked: false,
      damageDealt: 0,
      lines: [`🏃💨 **${mover.name}** is Disengaged and evades all hostile reach without provoking opportunity attacks!`],
      moverFell: false,
    }
  }

  let totalDmg = 0
  const lines: string[] = []
  let moverFell = false

  for (const foe of adjacentFoes) {
    if (foe.hp <= 0) continue
    const foeRes = state.combat?.combatantResources?.[foe.id]
    if (canReactorOpportunityAttack(foe, foeRes)) {
      if (foeRes) foeRes.reactionAvailable = false
      const oa = resolveOpportunityAttack(foe, mover, options)
      for (const l of oa.outcome.lines) lines.push(l)
      for (const fx of oa.outcome.effects) {
        if (fx.type === 'damage' && fx.targetId === mover.id) {
          totalDmg += fx.amount
        }
      }
      if (mover.hp - totalDmg <= 0) {
        moverFell = true
        lines.push(`💀 **${mover.name} collapses from the opportunity strike!** The escape attempt is cut short!`)
        break
      }
    }
  }

  return {
    provoked: adjacentFoes.length > 0,
    damageDealt: totalDmg,
    lines,
    moverFell,
  }
}

// ─────────────────────────────────────────── Throw & Barrelmancy System

export interface ThrowableSpec {
  key: string
  name: string
  icon: string
  radius: number
  dice?: string
  damageType?: string
  healDice?: string
  surface?: SurfaceType
  extinguishesFire?: boolean
  revivesDowned?: boolean
  consumesItem?: boolean
  description: string
}

export const THROWABLE_ITEMS: ThrowableSpec[] = [
  {
    key: 'alchemist_fire',
    name: "Alchemist's Fire",
    icon: '🔥',
    radius: 1,
    dice: '2d6',
    damageType: 'fire',
    surface: 'fire',
    description: '2d6 fire AoE (radius 1) + ignites fire surface & detonates Oil/Poison.',
  },
  {
    key: 'oil_flask',
    name: 'Oil Flask',
    icon: '🛢️',
    radius: 1,
    surface: 'oil',
    description: 'Coats radius 1 in flammable Oil (DC 12 Agility save or Prone).',
  },
  {
    key: 'water_jug',
    name: 'Water Jug',
    icon: '💧',
    radius: 1,
    surface: 'water',
    extinguishesFire: true,
    description: 'Splashes Water in radius 1, extinguishes Burning & creates Steam on fire.',
  },
  {
    key: 'acid_vial',
    name: 'Acid Vial',
    icon: '🧪',
    radius: 1,
    dice: '2d4',
    damageType: 'poison',
    surface: 'poison',
    description: '2d4 acid/poison AoE (radius 1) + spawns Toxic Poison sludge.',
  },
  {
    key: 'healing_draught',
    name: 'Healing Draught',
    icon: '❤️‍🩹',
    radius: 1,
    healDice: '2d4+2',
    revivesDowned: true,
    description: 'Splashes 2d4+2 HP healing in radius 1; revives downed allies at range!',
  },
  {
    key: 'improvised_stone',
    name: 'Improvised Stone',
    icon: '🪨',
    radius: 0,
    dice: '1d4',
    damageType: 'bludgeoning',
    consumesItem: false,
    description: 'Always-available heavy stone (1d4 + Might); triggers bells, levers & barrels.',
  },
]

export function getThrowableSpec(itemName: string): ThrowableSpec {
  const n = itemName.toLowerCase()
  if (n.includes('alchemist') || n.includes('fire flask') || n.includes('firebomb')) return THROWABLE_ITEMS[0]
  if (n.includes('oil') || n.includes('grease')) return THROWABLE_ITEMS[1]
  if (n.includes('water')) return THROWABLE_ITEMS[2]
  if (n.includes('acid') || n.includes('poison')) return THROWABLE_ITEMS[3]
  if (n.includes('healing') || n.includes('draught') || n.includes('potion')) return THROWABLE_ITEMS[4]
  return { ...THROWABLE_ITEMS[5], name: itemName || 'Improvised Stone' }
}

export function listPartyThrowables(inventory: Item[] = []): Array<{ name: string; quantity: number; spec: ThrowableSpec }> {
  const out: Array<{ name: string; quantity: number; spec: ThrowableSpec }> = []
  const seen = new Set<string>()
  for (const item of inventory) {
    if (!item || item.quantity <= 0) continue
    const n = item.name.toLowerCase()
    const isMatch =
      n.includes('alchemist') ||
      n.includes('fire flask') ||
      n.includes('oil flask') ||
      n.includes('grease') ||
      n.includes('water jug') ||
      n.includes('acid') ||
      n.includes('healing draught') ||
      n.includes('healing potion')
    if (!isMatch) continue
    const key = n
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ name: item.name, quantity: item.quantity, spec: getThrowableSpec(item.name) })
  }
  out.push({ name: 'Improvised Stone', quantity: 99, spec: THROWABLE_ITEMS[5] })
  return out
}

export interface ThrowResolveResult {
  spec: ThrowableSpec
  effects: Effect[]
  rolls: RollRecord[]
  lines: string[]
  alchemy: SurfaceAlchemyResult | null
  consumedItem: boolean
}

export function resolveThrowItem(
  actor: Entity,
  itemName: string,
  targetPos: GridPoint,
  scene: SceneBlueprint | null,
  entities: Record<string, Entity>,
  rng: Rng = Math.random
): ThrowResolveResult {
  const spec = getThrowableSpec(itemName)
  const effects: Effect[] = []
  const rolls: RollRecord[] = []
  const lines: string[] = []
  const radius = Math.max(0, spec.radius)

  const affected = Object.values(entities).filter((e) => {
    if (!e) return false
    const inRad = Math.max(Math.abs(e.x - targetPos.x), Math.abs(e.z - targetPos.z)) <= radius
    if (!inRad) return false
    if (spec.healDice) return e.faction === 'party' || e.disposition === 'friendly'
    return e.hp > 0 && (e.id !== actor.id || radius > 0)
  })

  if (spec.healDice) {
    const healRoll = rollDice(spec.healDice, rng)
    const mod = Math.max(0, attrMod(actor.attributes.might))
    const amount = healRoll.total + mod
    rolls.push({
      kind: 'heal',
      label: `Thrown ${spec.name}`,
      actorName: actor.name,
      dice: healRoll.dice,
      sides: healRoll.sides,
      modifier: healRoll.bonus + mod,
      total: amount,
    })
    for (const target of affected) {
      effects.push({ type: 'heal', targetId: target.id, amount })
      if (target.hp <= 0 && spec.revivesDowned) {
        effects.push({ type: 'remove_condition', targetId: target.id, conditionId: 'prone' })
      }
      lines.push(`❤️‍🩹 **${actor.name}** hurls **${spec.name}**, splashing **${target.name}** for **+${amount} HP**!`)
    }
    if (affected.length === 0) {
      lines.push(`❤️‍🩹 **${actor.name}** shatters **${spec.name}** at (${targetPos.x}, ${targetPos.z}).`)
    }
  } else if (spec.dice) {
    const dmgRoll = rollDice(spec.dice, rng)
    const mod = spec.key === 'improvised_stone' ? Math.max(0, attrMod(actor.attributes.might)) : 0
    const amount = Math.max(1, dmgRoll.total + mod)
    rolls.push({
      kind: 'damage',
      label: `Thrown ${spec.name}`,
      actorName: actor.name,
      dice: dmgRoll.dice,
      sides: dmgRoll.sides,
      modifier: dmgRoll.bonus + mod,
      total: amount,
    })
    for (const target of affected) {
      effects.push({ type: 'damage', targetId: target.id, amount, damageType: spec.damageType || 'bludgeoning' })
      if (spec.damageType === 'fire') {
        effects.push({ type: 'condition', targetId: target.id, condition: makeCondition('burning', 2) })
      }
      lines.push(`☄️ **${actor.name}** hurls **${spec.name}**, striking **${target.name}** for **${amount} ${spec.damageType || 'bludgeoning'}** damage!`)
    }
    if (affected.length === 0) {
      lines.push(`☄️ **${actor.name}** hurls **${spec.name}** onto (${targetPos.x}, ${targetPos.z}).`)
    }
  } else {
    lines.push(`${spec.icon} **${actor.name}** shatters **${spec.name}** across (${targetPos.x}, ${targetPos.z})!`)
  }

  if (spec.extinguishesFire) {
    for (const ent of Object.values(entities)) {
      if (ent.hp > 0 && Math.max(Math.abs(ent.x - targetPos.x), Math.abs(ent.z - targetPos.z)) <= radius && hasCondition(ent, 'burning')) {
        effects.push({ type: 'remove_condition', targetId: ent.id, conditionId: 'burning' })
        lines.push(`💧 Water splash extinguishes the flames on **${ent.name}**!`)
      }
    }
  }

  let alchemy: SurfaceAlchemyResult | null = null
  if (spec.surface && scene) {
    alchemy = resolveSurfaceAlchemy(scene, targetPos.x, targetPos.z, spec.surface, radius, entities, rng)
    for (const dmg of alchemy.chainDamage) {
      effects.push({ type: 'damage', targetId: dmg.targetId, amount: dmg.amount, damageType: dmg.damageType })
      if (dmg.condition) effects.push({ type: 'condition', targetId: dmg.targetId, condition: dmg.condition })
      const hitEnt = entities[dmg.targetId]
      if (hitEnt) {
        lines.push(`💥 **${dmg.reason}**: **${hitEnt.name}** takes **${dmg.amount} ${dmg.damageType}** damage!`)
      }
    }
    lines.push(...alchemy.messages)
  }

  return {
    spec,
    effects,
    rolls,
    lines,
    alchemy,
    consumedItem: spec.consumesItem !== false,
  }
}

// ─────────────────────────────────────────── BG3 Hover Tactical Hit Preview

export interface TacticalHitPreview {
  inRange: boolean
  blocked: boolean
  blockedReason?: string
  hitChancePct: number
  mode: 'attack' | 'save' | 'heal' | 'utility'
  advantage: Advantage
  highGround: boolean
  coverBonus: number
  obscured: boolean
  estimatedDamage: string
  tags: string[]
}

/**
 * Pure tactical hit probability calculator for the BG3-style hover targeting HUD.
 */
export function computeTacticalHitPreview(
  attacker: Entity,
  target: Entity,
  ability: Ability,
  scene?: SceneBlueprint,
  others?: Entity[]
): TacticalHitPreview {
  const tags: string[] = []
  const inRange = ability.target === 'self' || isWithinAbilityRange(attacker, target, ability)
  if (!inRange) tags.push('Out of Range')

  if (ability.kind === 'heal' || ability.kind === 'buff' || ability.kind === 'utility') {
    return {
      inRange,
      blocked: false,
      hitChancePct: inRange ? 100 : 0,
      mode: ability.kind === 'heal' ? 'heal' : 'utility',
      advantage: 'none',
      highGround: false,
      coverBonus: 0,
      obscured: false,
      estimatedDamage: ability.dice ? `${ability.dice}+${Math.max(0, attrMod(attacker.attributes[ability.attribute] ?? 10))}` : ability.name,
      tags,
    }
  }

  const isMelee = (ability.range || 1) <= 1
  const terrain = scene ? checkAttackTerrain(attacker, target, scene, isMelee) : { blocked: false, coverBonus: 0, obscured: false }
  if (terrain.blocked) {
    return {
      inRange,
      blocked: true,
      blockedReason: terrain.blockedReason || 'Blocked by Terrain',
      hitChancePct: 0,
      mode: ability.kind,
      advantage: 'none',
      highGround: false,
      coverBonus: 0,
      obscured: false,
      estimatedDamage: ability.dice || '—',
      tags: ['🚫 Path Blocked'],
    }
  }

  let highGround = false
  if (scene?.heights) {
    const aElev = scene.heights[attacker.z * scene.width + attacker.x] || 0
    const tElev = scene.heights[target.z * scene.width + target.x] || 0
    if (aElev > tElev) highGround = true
  }

  if (ability.kind === 'save') {
    const dc = saveDC(attacker, ability.attribute)
    const saveAttr = ability.saveAttribute ?? 'agility'
    const mod = getSavingThrowModifier(target, saveAttr, others)
    const needToSave = dc - mod
    const pSave = Math.min(0.95, Math.max(0.05, (21 - needToSave) / 20))
    const pFail = 1 - pSave
    if (highGround) tags.push('⬆️ High Ground')
    tags.push(`${saveAttr.slice(0, 3).toUpperCase()} Save DC ${dc}`)
    return {
      inRange,
      blocked: false,
      hitChancePct: Math.round(pFail * 100),
      mode: 'save',
      advantage: 'none',
      highGround,
      coverBonus: terrain.coverBonus,
      obscured: terrain.obscured,
      estimatedDamage: ability.dice || 'Condition',
      tags,
    }
  }

  const hasAssassinate =
    attacker.subclass?.toLowerCase() === 'assassin' ||
    Boolean(attacker.passives?.some((p) => p.toLowerCase().includes('assassinate')))
  const hasDeathMark = hasCondition(target, 'death_marked') || hasNamedCondition(target, 'death mark')
  const hasBloodRage = hasCondition(attacker, 'raged') || hasNamedCondition(attacker, 'blood rage')

  const advantage = combineAdvantage(
    ability.id === 'umbral_strike' || ability.id === 'reckless_cleave' ? 'advantage' : 'none',
    hasCondition(attacker, 'hidden') ? 'advantage' : 'none',
    hasAssassinate && hasCondition(target, 'surprised') ? 'advantage' : 'none',
    hasDeathMark ? 'advantage' : 'none',
    hasBloodRage && isMelee ? 'advantage' : 'none',
    hasCondition(target, 'blinded') ? 'advantage' : 'none',
    hasCondition(attacker, 'poisoned') || hasCondition(attacker, 'hexed') || hasCondition(attacker, 'viciously_mocked') || hasCondition(attacker, 'blinded')
      ? 'disadvantage'
      : 'none',
    terrain.obscured ? 'disadvantage' : 'none',
    hasCondition(target, 'prone') && isMelee ? 'advantage' : 'none',
    hasCondition(target, 'prone') && !isMelee ? 'disadvantage' : 'none',
    hasCondition(target, 'hidden') ? 'disadvantage' : 'none'
  )

  const atkModVal = attackBonus(attacker, ability.attribute) + (highGround ? 2 : 0)
  const targetDef = effectiveDefense(target, others) + terrain.coverBonus
  const need = targetDef - atkModVal
  const baseP = Math.min(0.95, Math.max(0.05, (21 - need) / 20))
  const effectiveP =
    advantage === 'advantage'
      ? 1 - (1 - baseP) * (1 - baseP)
      : advantage === 'disadvantage'
        ? baseP * baseP
        : baseP

  if (highGround) tags.push('⬆️ High Ground +2')
  if (terrain.coverBonus > 0) tags.push(`🛡️ Cover +${terrain.coverBonus}`)
  if (terrain.obscured) tags.push(`💨 ${terrain.obscuredReason || 'Obscured'}`)
  if (advantage === 'advantage') tags.push('✨ Advantage')
  if (advantage === 'disadvantage') tags.push('⚠️ Disadvantage')

  const modVal = attrMod(attacker.attributes[ability.attribute] ?? 10)
  const modStr = modVal !== 0 ? signed(modVal) : ''

  return {
    inRange,
    blocked: false,
    hitChancePct: Math.round(effectiveP * 100),
    mode: 'attack',
    advantage,
    highGround,
    coverBonus: terrain.coverBonus,
    obscured: terrain.obscured,
    estimatedDamage: ability.dice ? `${ability.dice}${modStr}` : '—',
    tags,
  }
}

// ─────────────────────────────────────────── Role-Aware Tactical Enemy AI

export type EnemyTacticalRole = 'ranged' | 'brute' | 'caster' | 'skirmisher'

export interface EnemyTacticalPlan {
  role: EnemyTacticalRole
  kind: 'attack' | 'shoot_barrel' | 'cliff_shove' | 'self_buff'
  ability: Ability
  targetEntityId?: string
  targetPoint: GridPoint
  preferredMoveCell?: GridPoint
  reason: string
}

/**
 * Classifies an enemy's battlefield role and computes role-aware movement,
 * barrelmancy opportunism, and cliff-shove tactics.
 */
export function chooseTacticalEnemyPlan(enemy: Entity, state: GameState): EnemyTacticalPlan | null {
  const livingParty = Object.values(state.entities).filter((e) => e && e.faction === 'party' && e.hp > 0)
  if (livingParty.length === 0) return null

  const available = (enemy.abilities || [])
    .map((id) => ABILITIES[id])
    .filter((a): a is Ability => {
      if (!a || a.cost === 'reaction') return false
      if (a.uses && enemy.abilityUses && enemy.abilityUses[a.id] !== undefined && enemy.abilityUses[a.id] <= 0) return false
      return true
    })
  const abilities = available.length > 0 ? available : [ABILITIES['rusty_scimitar']]

  const hasRangedAttack = abilities.some((a) => a.target !== 'self' && (a.range || 1) >= 4)
  const isCaster = abilities.some((a) => a.target !== 'self' && (a.range || 1) >= 4 && (a.attribute === 'intellect' || a.attribute === 'presence' || a.attribute === 'awareness'))
  const role: EnemyTacticalRole = isCaster
    ? 'caster'
    : hasRangedAttack
      ? 'ranged'
      : (enemy.attributes?.might ?? 10) >= 14 || enemy.tier === 'elite' || enemy.isBoss
        ? 'brute'
        : 'skirmisher'

  const scene = state.scene || undefined
  const allLiving = Object.values(state.entities).filter((e) => e && e.hp > 0)

  // 1. Barrelmancy Opportunist: ranged/caster enemies target explosive/oil barrels near 2+ heroes!
  if (scene && (role === 'ranged' || role === 'caster')) {
    const rangedAb = abilities.find((a) => a.target !== 'self' && (a.range || 1) >= 4 && (a.kind === 'attack' || a.kind === 'save'))
    if (rangedAb) {
      const barrel = scene.obstacles.find((o) => {
        if (o.type !== 'explosive_barrel' && o.type !== 'oil_barrel') return false
        const dist = chebyshev(enemy, o)
        if (dist > (rangedAb.range || 6)) return false
        const heroesNear = livingParty.filter((p) => Math.max(Math.abs(p.x - o.x), Math.abs(p.z - o.z)) <= 2).length
        const alliesTooClose = allLiving.some((a) => a.faction === 'enemy' && Math.max(Math.abs(a.x - o.x), Math.abs(a.z - o.z)) <= 1)
        if (heroesNear < 2 || alliesTooClose) return false
        const terrain = checkAttackTerrain(enemy, { ...enemy, id: '__barrel__', x: o.x, z: o.z }, scene, false)
        return !terrain.blocked
      })
      if (barrel) {
        return {
          role,
          kind: 'shoot_barrel',
          ability: rangedAb,
          targetPoint: { x: barrel.x, z: barrel.z },
          reason: `Shots volatile ${barrel.type} catching clustered party members!`,
        }
      }
    }
  }

  // 2. Cliff / Chasm Shove Opportunist for Brutes next to ledges/chasms
  if (scene && role === 'brute') {
    const adjacentHeroes = livingParty.filter((p) => chebyshev(enemy, p) <= 1)
    for (const hero of adjacentHeroes) {
      const probe = resolveKnockbackPhysics(hero, enemy, 2, { scene, others: allLiving, rng: () => 0.5 })
      if (probe.chasmFall || probe.lavaHit || probe.elevationDrop >= 1) {
        return {
          role,
          kind: 'cliff_shove',
          ability: ABILITIES['shove'],
          targetEntityId: hero.id,
          targetPoint: { x: hero.x, z: hero.z },
          reason: probe.chasmFall ? `Attempts to shove ${hero.name} into the chasm!` : `Attempts cliff shove on ${hero.name}!`,
        }
      }
    }
  }

  // 3. Pick best target (prioritize lowest-HP or closest) and best ability
  const sortedTargets = [...livingParty].sort((a, b) => {
    const scoreA = chebyshev(enemy, a) * 2 + (a.hp / Math.max(1, a.maxHp)) * 4
    const scoreB = chebyshev(enemy, b) * 2 + (b.hp / Math.max(1, b.maxHp)) * 4
    return scoreA - scoreB
  })
  const primary = sortedTargets[0]

  const bestAbility =
    [...abilities].sort((a, b) => {
      const sa = expectedValue(enemy, a, primary) + (a.range >= 4 && role === 'ranged' ? 4 : 0) + (a.radius ? 3 : 0)
      const sb = expectedValue(enemy, b, primary) + (b.range >= 4 && role === 'ranged' ? 4 : 0) + (b.radius ? 3 : 0)
      return sb - sa
    })[0] || abilities[0]

  let preferredMoveCell: GridPoint | undefined
  if (scene && bestAbility.target !== 'self') {
    const grid = buildGrid(scene, { entities: allLiving, ignore: [enemy.id] })
    const moveBudget = state.combat?.combatantResources?.[enemy.id]?.movementLeft ?? effectiveSpeed(enemy, state.combat?.round ?? 1, true)
    const field = flood(grid, { x: enemy.x, z: enemy.z }, Math.max(1, moveBudget))
    const dangerSurfaces = new Set(
      (scene.surfaces || [])
        .filter((s) => s.type === 'fire' || s.type === 'electrified_water' || s.type === 'poison' || s.type === 'oil')
        .map((s) => `${s.x},${s.z}`)
    )

    const maxRange = Math.max(1, bestAbility.range || 1)
    let bestScore = -Infinity
    for (let z = 0; z < grid.d; z++) {
      for (let x = 0; x < grid.w; x++) {
        const walkCost = field.dist[idx(grid, x, z)]
        if (!Number.isFinite(walkCost)) continue

        const dTarget = chebyshev({ x, z }, primary)
        const inRange = dTarget <= maxRange
        const elev = scene.heights?.[z * scene.width + x] ?? 0
        const hasLos = !scene || maxRange <= 1 || lineOfSight(grid, { x, z }, { x: primary.x, z: primary.z })
        const onHazard = dangerSurfaces.has(`${x},${z}`)

        let score = 0
        if (onHazard) score -= 18
        if (inRange && hasLos) score += 30
        else if (inRange) score += 12
        else score -= dTarget * 2

        if (role === 'ranged' || role === 'caster') {
          score += elev * 6
          if (dTarget >= 3 && dTarget <= maxRange) score += 6
          const meleeThreat = livingParty.some((p) => chebyshev({ x, z }, p) <= 1)
          if (meleeThreat) score -= 9
        } else {
          if (dTarget <= 1) score += 8
          score += elev * 2
        }

        // Slight tie-breaker preferring shorter walk distance
        score -= walkCost * 0.25

        if (score > bestScore) {
          bestScore = score
          preferredMoveCell = { x, z }
        }
      }
    }
  }

  return {
    role,
    kind: bestAbility.target === 'self' ? 'self_buff' : 'attack',
    ability: bestAbility,
    targetEntityId: primary.id,
    targetPoint: { x: primary.x, z: primary.z },
    preferredMoveCell,
    reason: `Standard ${role} tactic targeting ${primary.name}.`,
  }
}

export * from './equipment.js'

