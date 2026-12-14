import type { ArchetypeId, RaceId, Trait } from './types.js'

export const TRAITS: Record<string, Trait> = {
  // ─────────────────────────────────────────── Class-Exclusive Traits
  shield_bastion: {
    id: 'shield_bastion',
    name: 'Shield Bastion',
    icon: '🛡️',
    category: 'class',
    allowedClasses: ['vanguard'],
    description: 'Mastery over defensive positioning and shield-work.',
    effectSummary: '+1 Defense; grants adjacent party members +1 Defense while standing shoulder to shoulder.',
    mechanicalBonus: { defense: 1 },
  },
  reckless_momentum: {
    id: 'reckless_momentum',
    name: 'Reckless Momentum',
    icon: '⚡',
    category: 'class',
    allowedClasses: ['vanguard'],
    description: 'Harness momentum from charging into the fray.',
    effectSummary: 'Melee weapon strikes deal +2 bonus damage when you move at least 3 tiles before attacking.',
  },
  shadow_prowler: {
    id: 'shadow_prowler',
    name: 'Shadow Prowler',
    icon: '🗡️',
    category: 'class',
    allowedClasses: ['shadowblade'],
    description: 'Expertise in ambushes, blindsides, and quiet footfalls.',
    effectSummary: 'Entering Hidden stance costs 0 movement; sneak attack strikes deal +1d6 extra piercing damage.',
  },
  viper_reflexes: {
    id: 'viper_reflexes',
    name: 'Viper Reflexes',
    icon: '🐍',
    category: 'class',
    allowedClasses: ['shadowblade'],
    description: 'Coat your weapon edges with fast-acting paralysis venoms.',
    effectSummary: 'Critical strikes and backstabs immediately inflict the Poisoned condition for 2 turns.',
  },
  arcane_weaver: {
    id: 'arcane_weaver',
    name: 'Arcane Weaver',
    icon: '🔮',
    category: 'class',
    allowedClasses: ['arcanist'],
    description: 'Weave arcane currents to replenish exhausted mana conduits.',
    effectSummary: 'Spell attack critical strikes immediately restore 1 use of an expended spell.',
  },
  elemental_affinity: {
    id: 'elemental_affinity',
    name: 'Elemental Affinity',
    icon: '🔥',
    category: 'class',
    allowedClasses: ['arcanist'],
    description: 'Deep attunement with primordial flame and permafrost.',
    effectSummary: 'All Fire and Cold spells deal +2 bonus elemental damage.',
  },
  divine_conduit: {
    id: 'divine_conduit',
    name: 'Divine Conduit',
    icon: '✨',
    category: 'class',
    allowedClasses: ['warden'],
    description: 'Celestial grace radiates backward into your own body.',
    effectSummary: 'Whenever you cast a healing spell on an ally, you also recover 2 Hit Points.',
  },
  righteous_smiter: {
    id: 'righteous_smiter',
    name: 'Righteous Smiter',
    icon: '⚖️',
    category: 'class',
    allowedClasses: ['warden'],
    description: 'Channel divine justice against the corrupt and supernatural.',
    effectSummary: 'Melee weapon strikes deal +1d6 radiant damage against undead, fiends, and cultists.',
  },
  deadeye_sniper: {
    id: 'deadeye_sniper',
    name: 'Deadeye Sniper',
    icon: '🎯',
    category: 'class',
    allowedClasses: ['ranger'],
    description: 'Surgical accuracy from supreme vantage points.',
    effectSummary: 'Ranged bow and javelin attacks gain +2 maximum range tiles and ignore partial cover.',
  },
  beast_stalker: {
    id: 'beast_stalker',
    name: 'Beast Stalker',
    icon: '🐺',
    category: 'class',
    allowedClasses: ['ranger'],
    description: 'Instincts of an apex predator in wild frontier territories.',
    effectSummary: 'Attacks deal +2 damage against marked enemies; tracking checks always succeed.',
  },
  cutting_satire: {
    id: 'cutting_satire',
    name: 'Cutting Satire',
    icon: '🎭',
    category: 'class',
    allowedClasses: ['bard'],
    description: 'Lacerating wordplay that shatters hostile composure.',
    effectSummary: 'Vicious Mockery inflicts Disadvantage on the target next 2 attacks and deals +1d4 psychic damage.',
  },
  inspiring_aria: {
    id: 'inspiring_aria',
    name: 'Inspiring Aria',
    icon: '🎵',
    category: 'class',
    allowedClasses: ['bard'],
    description: 'Harmonious verses that mend physical and spiritual exhaustion.',
    effectSummary: 'Allies who receive Bardic Inspiration immediately recover 3 Hit Points and +1 Speed.',
  },
  eldritch_spear: {
    id: 'eldritch_spear',
    name: 'Eldritch Spear',
    icon: '👁️',
    category: 'class',
    allowedClasses: ['warlock'],
    description: 'Extend the planar conduit of your eldritch patron.',
    effectSummary: 'Eldritch Blast gains +3 range tiles and shoves the target 1 tile backward on hit.',
  },
  pact_vitality: {
    id: 'pact_vitality',
    name: 'Pact Vitality',
    icon: '🩸',
    category: 'class',
    allowedClasses: ['warlock'],
    description: 'Feast on the departing life-force of your victims.',
    effectSummary: 'Whenever an enemy dies within 3 tiles of you, immediately gain 3 temporary Hit Points.',
  },
  iron_palm: {
    id: 'iron_palm',
    name: 'Iron Palm',
    icon: '🥋',
    category: 'class',
    allowedClasses: ['monk'],
    description: 'Calloused knuckles that splinter armor and crush bone.',
    effectSummary: 'Unarmed melee attacks deal 1d6 bludgeoning damage and ignore 1 point of enemy Defense.',
  },
  wind_step: {
    id: 'wind_step',
    name: 'Wind Step',
    icon: '💨',
    category: 'class',
    allowedClasses: ['monk'],
    description: 'Fluid footwork that glides past hostile blades unharmed.',
    effectSummary: 'Disengaging from melee costs 0 action points; gain +1 Movement Speed.',
    mechanicalBonus: { speed: 1 },
  },

  // ─────────────────────────────────────────── Race-Exclusive Traits
  tenacious_spirit: {
    id: 'tenacious_spirit',
    name: 'Tenacious Spirit',
    icon: '👑',
    category: 'race',
    allowedRaces: ['human'],
    description: 'The sheer stubborn refusal of humanity to admit defeat.',
    effectSummary: 'When failing an attack roll or saving throw, add a +2 circumstance bonus (once per combat).',
  },
  fey_stride: {
    id: 'fey_stride',
    name: 'Fey Stride',
    icon: '🍃',
    category: 'race',
    allowedRaces: ['elf'],
    description: 'Glide effortlessly across rough terrain and foliage.',
    effectSummary: 'Gain +1 Movement Speed tile; difficult terrain (rubble, water, mud) costs no extra movement.',
    mechanicalBonus: { speed: 1 },
  },
  stone_sentinel: {
    id: 'stone_sentinel',
    name: 'Stone Sentinel',
    icon: '⛏️',
    category: 'race',
    allowedRaces: ['dwarf'],
    description: 'Deep affinity with subterranean stone and subterranean corridors.',
    effectSummary: 'Gain +1 Defense and +3 Max Hit Points while fighting in dungeons, crypts, or stone ruins.',
    mechanicalBonus: { defense: 1, maxHp: 3 },
  },
  nimble_escape: {
    id: 'nimble_escape',
    name: 'Nimble Escape',
    icon: '🏃',
    category: 'race',
    allowedRaces: ['halfling'],
    description: 'Squeeze through tight gaps and weave between enemy legs.',
    effectSummary: 'Can move freely through tiles occupied by hostile creatures larger than you without penalty.',
  },
  infernal_retribution: {
    id: 'infernal_retribution',
    name: 'Infernal Retribution',
    icon: '🔥',
    category: 'race',
    allowedRaces: ['tiefling'],
    description: 'Aura of brimstone and spite that punishes aggressive foes.',
    effectSummary: 'Hostile creatures that hit you with a melee attack suffer 1d6 fire retaliation damage.',
  },
  wyrm_resilience: {
    id: 'wyrm_resilience',
    name: 'Wyrm Resilience',
    icon: '🐉',
    category: 'race',
    allowedRaces: ['dragonborn'],
    description: 'Heavy iridescent dragon scales that deflect blows.',
    effectSummary: 'Gain +1 permanent Defense and +2 Max Hit Points.',
    mechanicalBonus: { defense: 1, maxHp: 2 },
  },
  savage_fury: {
    id: 'savage_fury',
    name: 'Savage Fury',
    icon: '🪓',
    category: 'race',
    allowedRaces: ['orc'],
    description: 'Devastating bloodlust unleashed upon landing a mortal blow.',
    effectSummary: 'Weapon critical hits roll an additional damage die plus +2 flat damage.',
  },
  tinker_cunning: {
    id: 'tinker_cunning',
    name: 'Tinker Cunning',
    icon: '⚙️',
    category: 'race',
    allowedRaces: ['gnome'],
    description: 'Sharp analytical mind that spots structural and magical anomalies.',
    effectSummary: 'Gain +1 Intellect; advantage on checks to spot traps, secrets, and decipher ancient runes.',
    mechanicalBonus: { statBoost: { intellect: 1 } },
  },

  // ─────────────────────────────────────────── Universal Traits
  alert_scout: {
    id: 'alert_scout',
    name: 'Alert Scout',
    icon: '👁️',
    category: 'universal',
    description: 'Ever-watchful awareness of enemy positioning.',
    effectSummary: '+3 Initiative bonus; your character cannot be Surprised by enemy ambushes.',
    mechanicalBonus: { initiative: 3 },
  },
  battle_hardened: {
    id: 'battle_hardened',
    name: 'Battle Hardened',
    icon: '🛡️',
    category: 'universal',
    description: 'Scars and veteran endurance from surviving grueling clashes.',
    effectSummary: '+3 Max Hit Points and +1 bonus to all Resilience saving throws.',
    mechanicalBonus: { maxHp: 3 },
  },
  silver_tongue: {
    id: 'silver_tongue',
    name: 'Silver Tongue',
    icon: '💬',
    category: 'universal',
    description: 'Natural charm and wit that wins over merchants, guards, and Dungeon Masters.',
    effectSummary: 'Advantage on dialogue, persuasion, and deception rolls with NPCs and the Game Master.',
    mechanicalBonus: { statBoost: { presence: 1 } },
  },
  fleet_runner: {
    id: 'fleet_runner',
    name: 'Fleet Runner',
    icon: '👟',
    category: 'universal',
    description: 'Superior stride and cardiovascular stamina.',
    effectSummary: '+1 Movement Speed tile (+5 ft).',
    mechanicalBonus: { speed: 1 },
  },
}

export function isTraitAllowed(
  traitId: string,
  raceId?: RaceId,
  archetypeId?: ArchetypeId
): { allowed: boolean; reason?: string } {
  const trait = TRAITS[traitId]
  if (!trait) return { allowed: false, reason: 'Trait not found' }

  if (trait.category === 'universal') {
    return { allowed: true }
  }

  if (trait.category === 'class') {
    if (!archetypeId || !trait.allowedClasses?.includes(archetypeId)) {
      return {
        allowed: false,
        reason: `Requires class: ${trait.allowedClasses?.map((c) => c.toUpperCase()).join(', ')}`,
      }
    }
    return { allowed: true }
  }

  if (trait.category === 'race') {
    if (!raceId || !trait.allowedRaces?.includes(raceId)) {
      return {
        allowed: false,
        reason: `Requires race: ${trait.allowedRaces?.map((r) => r.toUpperCase()).join(', ')}`,
      }
    }
    return { allowed: true }
  }

  return { allowed: true }
}

export function getAvailableTraits(raceId?: RaceId, archetypeId?: ArchetypeId): Trait[] {
  return Object.values(TRAITS).filter((t) => isTraitAllowed(t.id, raceId, archetypeId).allowed)
}

