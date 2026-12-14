import React, { useState, useEffect, useRef } from 'react'
import type { CombatState, Entity, Attribute, Item } from '../../shared/types'
import { ATTRIBUTES } from '../../shared/types'
import { ABILITIES, attrMod, signed, getSavingThrowModifier, isSavingThrowProficient, getAbilitySummary, listPartyThrowables } from '../../shared/rules'
import { soundFX } from '../audio/SoundFX'
import { voiceManager } from '../utils/voiceManager'

const ATTRIBUTE_LABELS: Record<Attribute, { name: string; icon: string }> = {
  might: { name: 'Might', icon: '💪' },
  agility: { name: 'Agility', icon: '🏃' },
  resilience: { name: 'Resilience', icon: '🛡️' },
  intellect: { name: 'Intellect', icon: '🧠' },
  awareness: { name: 'Awareness', icon: '👁️' },
  presence: { name: 'Presence', icon: '👑' },
}

export type SkillCategory = 'all' | 'social' | 'exploration' | 'physical' | 'knowledge' | 'checks' | 'saves'

export interface SkillAction {
  label: string
  skillName: string
  category: 'social' | 'exploration' | 'physical' | 'knowledge'
  attr: Attribute
  text: string
  description: string
}

export const DND_SKILL_ACTIONS: SkillAction[] = [
  // Social Skills
  {
    label: '💬 Persuade',
    skillName: 'Persuasion',
    category: 'social',
    attr: 'presence',
    text: '[Persuasion] ',
    description: 'Influence through tact, charm, diplomatic reason, or good grace',
  },
  {
    label: '🎭 Deceive',
    skillName: 'Deception',
    category: 'social',
    attr: 'presence',
    text: '[Deception] I tell a convincing falsehood: ',
    description: 'Mislead, fast-talk, disguise the truth, or create a plausible ruse',
  },
  {
    label: '⚔️ Intimidate',
    skillName: 'Intimidation',
    category: 'social',
    attr: 'presence',
    text: '[Intimidation] ',
    description: 'Coerce, deter, or extract information through overt or subtle threats',
  },
  {
    label: '👁️ Insight',
    skillName: 'Insight',
    category: 'social',
    attr: 'awareness',
    text: '[Insight] I observe their posture, eyes, and micro-expressions for deceit or hidden motives...',
    description: 'Discern body language, emotional state, and true intentions of creatures',
  },
  {
    label: '🎻 Performance',
    skillName: 'Performance',
    category: 'social',
    attr: 'presence',
    text: '[Performance] I captivate and entertain those nearby with dramatic flair...',
    description: 'Delight an audience through music, poetry, storytelling, or acting',
  },

  // Exploration Skills
  {
    label: '👂 Perception',
    skillName: 'Perception',
    category: 'exploration',
    attr: 'awareness',
    text: '[Perception] I scan the area for concealed threats and listen closely for stealthy movements...',
    description: 'Spot, hear, or detect hidden creatures, distant sounds, and subtle details',
  },
  {
    label: '🔍 Investigate',
    skillName: 'Investigation',
    category: 'exploration',
    attr: 'intellect',
    text: '[Investigation] I carefully search the area for concealed mechanisms, secret seams, or traps...',
    description: 'Deduce hidden compartments, decipher architectural clues, and analyze mechanisms',
  },
  {
    label: '👤 Stealth',
    skillName: 'Stealth',
    category: 'exploration',
    attr: 'agility',
    text: '[Stealth] I stay low, slipping silently through the shadows without making a sound...',
    description: 'Move unseen and unheard, scouting forward or escaping detection',
  },
  {
    label: '🖐️ Sleight of Hand',
    skillName: 'Sleight of Hand',
    category: 'exploration',
    attr: 'agility',
    text: '[Sleight of Hand] With nimble fingers, I attempt to manipulate the mechanism or lift the item...',
    description: 'Pick locks, disarm intricate tripwires, conceal objects, or pickpocket',
  },
  {
    label: '🌿 Survival',
    skillName: 'Survival',
    category: 'exploration',
    attr: 'awareness',
    text: '[Survival] I inspect tracks and environmental signs to safely navigate the hazards...',
    description: 'Track prey, read terrain signs, guide through wild lands, and avoid natural perils',
  },

  // Physical Skills
  {
    label: '💪 Athletics',
    skillName: 'Athletics',
    category: 'physical',
    attr: 'might',
    text: '[Athletics] I brace my physical might to force open the barrier or climb the structure...',
    description: 'Force stuck doors, scale sheer surfaces, leap chasms, or swim against rapids',
  },
  {
    label: '🤸 Acrobatics',
    skillName: 'Acrobatics',
    category: 'physical',
    attr: 'agility',
    text: '[Acrobatics] I perform an agile dive, tumble, and balance across the hazardous terrain...',
    description: 'Maintain balance on narrow surfaces, perform evasive tumbles, or land safely',
  },

  // Knowledge Skills
  {
    label: '✨ Arcana',
    skillName: 'Arcana',
    category: 'knowledge',
    attr: 'intellect',
    text: '[Arcana] I study the mystical glyphs and magical weave to decipher their enchantment...',
    description: 'Recall lore regarding spells, runes, planar phenomena, and magical artifacts',
  },
  {
    label: '📜 History',
    skillName: 'History',
    category: 'knowledge',
    attr: 'intellect',
    text: '[History] I recall ancient chronicles and lore regarding this place and its inhabitants...',
    description: 'Recall historical events, past rulers, ancient wars, and legendary lineages',
  },
  {
    label: '🙏 Religion',
    skillName: 'Religion',
    category: 'knowledge',
    attr: 'intellect',
    text: '[Religion] I examine the sacred iconography and invoke holy scriptures and planar rites...',
    description: 'Recall lore about gods, divine pantheons, religious orders, and holy rites',
  },
  {
    label: '⚕️ Medicine',
    skillName: 'Medicine',
    category: 'knowledge',
    attr: 'awareness',
    text: '[Medicine] I examine the wounds and vital signs to diagnose afflictions or stabilize vitals...',
    description: 'Diagnose illnesses, recognize venoms/poisons, or stabilize injured companions',
  },
  {
    label: '🐾 Nature',
    skillName: 'Nature',
    category: 'knowledge',
    attr: 'intellect',
    text: '[Nature] I recall lore about flora, fauna, terrain ecology, weather patterns, and wild beasts...',
    description: 'Recall lore regarding natural terrain, wild beasts, poisonous plants, and seasons',
  },
]

interface ActionBarProps {
  activeEntity?: Entity
  combat: CombatState
  inventory?: Item[]
  onUseAbility: (abilityId: string) => void
  onSendFreeformAction: (text: string) => void
  onRollCheck?: (attr: Attribute, dc?: number, label?: string, context?: string) => void
  isLoading?: boolean
  targetingAbilityId?: string | null
  selectedThrowItem?: string | null
  onSelectThrowItem?: (itemName: string) => void
  onCancelTargeting?: () => void
  onCancelDM?: () => void
  onFleeCombat?: () => void
  isActorTurn?: boolean
}

export const ActionBar: React.FC<ActionBarProps> = ({
  activeEntity,
  combat,
  inventory = [],
  onUseAbility,
  onSendFreeformAction,
  onRollCheck,
  isLoading,
  targetingAbilityId,
  selectedThrowItem,
  onSelectThrowItem,
  onCancelTargeting,
  onCancelDM,
  onFleeCombat,
  isActorTurn: isActorTurnProp,
}) => {
  const [customAction, setCustomAction] = useState('')
  const [abilityTab, setAbilityTab] = useState<'all' | 'class' | 'tactics'>('all')
  const [hoveredAbilityId, setHoveredAbilityId] = useState<string | null>(null)
  const [showThrowPicker, setShowThrowPicker] = useState(false)
  const [isListening, setIsListening] = useState(() => voiceManager.isListening())
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null)
  const [showCheckMenu, setShowCheckMenu] = useState(false)
  const [showSkillsMenu, setShowSkillsMenu] = useState(false)
  const [skillCategory, setSkillCategory] = useState<SkillCategory>('all')
  const checkMenuRef = useRef<HTMLDivElement | null>(null)
  const skillsMenuRef = useRef<HTMLDivElement | null>(null)
  const checkButtonRef = useRef<HTMLButtonElement | null>(null)
  const skillsButtonRef = useRef<HTMLButtonElement | null>(null)
  const quickSkillsButtonRef = useRef<HTMLButtonElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        checkMenuRef.current &&
        !checkMenuRef.current.contains(target) &&
        checkButtonRef.current &&
        !checkButtonRef.current.contains(target)
      ) {
        setShowCheckMenu(false)
      }
      if (
        skillsMenuRef.current &&
        !skillsMenuRef.current.contains(target) &&
        skillsButtonRef.current &&
        !skillsButtonRef.current.contains(target) &&
        quickSkillsButtonRef.current &&
        !quickSkillsButtonRef.current.contains(target)
      ) {
        setShowSkillsMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    const unsub = voiceManager.subscribe(() => {
      setIsListening(voiceManager.isListening())
    })
    return () => unsub()
  }, [])

  useEffect(() => {
    if (combat.active) {
      setShowSkillsMenu(false)
      setShowCheckMenu(false)
      if (voiceManager.isListening()) {
        voiceManager.stopListening()
      }
    }
  }, [combat.active])

  const handleToggleMic = () => {
    if (combat.active) return
    soundFX.playClick()
    if (!voiceManager.isSTTSupported()) {
      setVoiceNotice('Voice recognition is not supported in this browser. Try Google Chrome or Microsoft Edge.')
      setTimeout(() => setVoiceNotice(null), 4000)
      return
    }

    if (isListening) {
      voiceManager.stopListening()
      setIsListening(false)
    } else {
      setVoiceNotice('🎙️ Listening... Speak your action!')
      const ok = voiceManager.startListening({
        onResult: (transcript, isFinal) => {
          setCustomAction(transcript)
          if (isFinal) {
            setVoiceNotice(null)
          }
        },
        onError: (err) => {
          setVoiceNotice(`⚠️ ${err}`)
          setTimeout(() => setVoiceNotice(null), 3500)
        },
        onEnd: () => {
          setVoiceNotice(null)
        },
      })
      if (!ok) {
        setVoiceNotice('Could not access microphone.')
        setTimeout(() => setVoiceNotice(null), 3500)
      }
    }
  }

  if (!activeEntity) return null

  if (combat.active && activeEntity.faction === 'enemy') {
    return (
      <div className="action-bar-container">
        <div
          className="fantasy-panel action-row"
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            padding: '14px 20px',
            background: 'linear-gradient(180deg, rgba(30, 15, 15, 0.95) 0%, rgba(15, 10, 10, 0.98) 100%)',
            borderTop: '1px solid #ef4444',
            color: '#fca5a5',
            gap: '12px',
          }}
        >
          <span style={{ fontSize: '18px' }}>⏳</span>
          <span style={{ fontSize: '13px', fontWeight: 'bold', letterSpacing: '0.5px' }}>
            {activeEntity.name}&apos;s Turn (Enemy Acting...)
          </span>
          <span style={{ fontSize: '12px', color: '#94a3b8' }}>
            Turns happen sequentially in initiative order. Please wait for your turn.
          </span>
        </div>
      </div>
    )
  }

  const isActorTurn = isActorTurnProp !== undefined
    ? isActorTurnProp
    : (!combat.active || (combat.order[combat.turnIndex] === activeEntity.id))

  const res = combat.combatantResources?.[activeEntity.id]
  const actionCount = combat.active
    ? (res ? (res.actionAvailable ? 1 : 0) + (res.extraActionAvailable ? 1 : 0) : combat.actionAvailable ? 1 : 0)
    : 1
  const actionReady = actionCount > 0
  const bonusReady = combat.active ? (res ? res.bonusAvailable : combat.bonusAvailable) : true
  const reactionReady = combat.active ? (res ? (res.reactionAvailable ?? true) : (combat.reactionAvailable ?? true)) : true

  const maxSpeedFt = (activeEntity.speed || 6) * 5
  const movementLeft = combat.active ? (res ? res.movementLeft : combat.movementLeft) : (activeEntity.speed || 6)
  const movementLeftFt = movementLeft * 5
  const movementPct = Math.min(100, Math.max(0, (movementLeftFt / maxSpeedFt) * 100))

  const freeformLocked = Boolean(combat.active || isLoading || (activeEntity?.hp ?? 1) <= 0)

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (freeformLocked || !customAction.trim()) return
    onSendFreeformAction(customAction.trim())
    setCustomAction('')
  }

  const filteredSkills = DND_SKILL_ACTIONS.filter((s) => {
    if (skillCategory === 'all') return true
    return s.category === skillCategory
  })

  return (
    <div className="action-bar-container">
      {/* Top Unified Status Bar: Action Economy, Movement & Category Tabs */}
      <div
        className="fantasy-panel action-row"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '4px 12px',
          background: 'linear-gradient(180deg, rgba(20, 24, 33, 0.95) 0%, rgba(12, 14, 20, 0.98) 100%)',
          borderBottom: '1px solid var(--border-gold)',
          gap: '8px',
        }}
      >
        {/* Left: Action & Bonus Action Gems + Movement Meter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
          {/* Action Point */}
          <div
            style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'default' }}
            title={actionReady ? 'Action Point available for an attack or major spell' : 'Action spent for this turn'}
          >
            <span
              style={{
                display: 'inline-block',
                width: '11px',
                height: '11px',
                borderRadius: '50%',
                background: actionReady ? '#10b981' : '#475569',
                boxShadow: actionReady ? '0 0 8px #10b981' : 'none',
                border: '1.5px solid #fff',
                transition: 'all 0.2s ease',
              }}
            />
            <span style={{ fontSize: '10.5px', color: actionReady ? '#6ee7b7' : '#94a3b8', fontWeight: 'bold' }}>
              {actionReady ? '1 Act' : '0 Act'}
            </span>
          </div>

          {/* Bonus Action Point */}
          <div
            style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'default' }}
            title={bonusReady ? 'Bonus Action point available for quick utility or offhand action' : 'Bonus action spent for this turn'}
          >
            <span
              style={{
                display: 'inline-block',
                width: '11px',
                height: '11px',
                borderRadius: '50%',
                background: bonusReady ? '#f59e0b' : '#475569',
                boxShadow: bonusReady ? '0 0 8px #f59e0b' : 'none',
                border: '1.5px solid #fff',
                transition: 'all 0.2s ease',
              }}
            />
            <span style={{ fontSize: '10.5px', color: bonusReady ? '#fcd34d' : '#94a3b8', fontWeight: 'bold' }}>
              {bonusReady ? '1 Bonus' : '0 Bonus'}
            </span>
          </div>

          {/* Reaction Indicator */}
          <div
            style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'default' }}
            title={reactionReady ? 'Reaction ready for Opportunity Attacks, Shield, Riposte, or Hellish Rebuke' : 'Reaction spent for this round'}
          >
            <span
              style={{
                display: 'inline-block',
                width: '11px',
                height: '11px',
                borderRadius: '50%',
                background: reactionReady ? '#a855f7' : '#475569',
                boxShadow: reactionReady ? '0 0 8px #a855f7' : 'none',
                border: '1.5px solid #fff',
                transition: 'all 0.2s ease',
              }}
            />
            <span style={{ fontSize: '10.5px', color: reactionReady ? '#c084fc' : '#94a3b8', fontWeight: 'bold' }}>
              {reactionReady ? '1 React' : '0 React'}
            </span>
          </div>

          {/* Movement Bar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '10.5px', color: '#cbd5e1' }}>
              🏃 <strong style={{ color: movementLeftFt > 0 ? '#38bdf8' : '#e74c3c' }}>{movementLeftFt}</strong>/{maxSpeedFt}ft
            </span>
            <div style={{ width: '50px', height: '5px', background: '#334155', borderRadius: '3px', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${movementPct}%`,
                  height: '100%',
                  background: movementLeftFt > 10 ? '#38bdf8' : '#f59e0b',
                  transition: 'width 0.2s ease',
                }}
              />
            </div>
          </div>
        </div>

        {/* Center: Sleek Category Tabs (Merged to save vertical space) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button
            type="button"
            onClick={() => setAbilityTab('all')}
            style={{
              background: abilityTab === 'all' ? 'rgba(212, 175, 55, 0.25)' : 'transparent',
              border: abilityTab === 'all' ? '1px solid #fbbf24' : '1px solid rgba(255, 255, 255, 0.08)',
              color: abilityTab === 'all' ? '#fbbf24' : '#94a3b8',
              borderRadius: '3px',
              padding: '2px 7px',
              fontSize: '10px',
              fontWeight: 'bold',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            All ({(activeEntity.abilities || []).length})
          </button>
          <button
            type="button"
            onClick={() => setAbilityTab('class')}
            style={{
              background: abilityTab === 'class' ? 'rgba(59, 130, 246, 0.25)' : 'transparent',
              border: abilityTab === 'class' ? '1px solid #60a5fa' : '1px solid rgba(255, 255, 255, 0.08)',
              color: abilityTab === 'class' ? '#93c5fd' : '#94a3b8',
              borderRadius: '3px',
              padding: '2px 7px',
              fontSize: '10px',
              fontWeight: 'bold',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            ⚔️ Spells & Class
          </button>
          <button
            type="button"
            onClick={() => setAbilityTab('tactics')}
            style={{
              background: abilityTab === 'tactics' ? 'rgba(16, 185, 129, 0.25)' : 'transparent',
              border: abilityTab === 'tactics' ? '1px solid #34d399' : '1px solid rgba(255, 255, 255, 0.08)',
              color: abilityTab === 'tactics' ? '#6ee7b7' : '#94a3b8',
              borderRadius: '3px',
              padding: '2px 7px',
              fontSize: '10px',
              fontWeight: 'bold',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            🛡️ Common Tactics
          </button>

        </div>

        {/* Right: Active Hero & Status Pill */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <div style={{ fontFamily: 'var(--font-title)', fontSize: '12px', color: '#fff', fontWeight: 'bold' }}>
            {activeEntity.name}
          </div>
          <div
            style={{
              fontSize: '9.5px',
              padding: '1.5px 7px',
              borderRadius: '3px',
              fontWeight: 'bold',
              textTransform: 'uppercase',
              letterSpacing: '0.6px',
              background: activeEntity.hp <= 0
                ? 'rgba(239, 68, 68, 0.35)'
                : combat.active
                ? (isActorTurn ? 'rgba(34, 197, 94, 0.2)' : res?.turnEnded ? 'rgba(100, 116, 139, 0.2)' : 'rgba(239, 68, 68, 0.2)')
                : 'rgba(34, 197, 94, 0.2)',
              border: `1px solid ${activeEntity.hp <= 0 ? '#ef4444' : combat.active ? (isActorTurn ? '#22c55e' : res?.turnEnded ? '#64748b' : '#ef4444') : '#22c55e'}`,
              color: activeEntity.hp <= 0 ? '#fca5a5' : combat.active ? (isActorTurn ? '#86efac' : res?.turnEnded ? '#94a3b8' : '#fca5a5') : '#86efac',
            }}
          >
            {activeEntity.hp <= 0 ? '💀 Downed' : combat.active ? (isActorTurn ? '★ Your Turn' : res?.turnEnded ? 'Turn Ended' : 'Waiting Turn') : 'Explore Mode'}
          </div>
        </div>
      </div>

      {/* Downed & Incapacitated Banner */}
      {activeEntity && activeEntity.hp <= 0 && (
        <div
          style={{
            background: 'linear-gradient(90deg, rgba(185, 28, 28, 0.5) 0%, rgba(220, 38, 38, 0.7) 50%, rgba(185, 28, 28, 0.5) 100%)',
            borderBottom: '1px solid #ef4444',
            padding: '5px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: '#fee2e2',
            fontSize: '11px',
            fontWeight: 'bold',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.5)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '14px' }}>💀</span>
            <span>
              <strong>{activeEntity.name}</strong> is <strong>Downed (0 HP)</strong>!
              {activeEntity.deathSaves && !activeEntity.deathSaves.dead && (
                <span style={{ marginLeft: '10px', color: '#fef08a' }}>
                  Death Saves: {activeEntity.deathSaves.successes}✓ / {activeEntity.deathSaves.failures}✗
                  {activeEntity.deathSaves.stabilized ? ' (Stabilized)' : ''}
                </span>
              )}
            </span>
          </div>
          <div style={{ fontSize: '10.5px', color: '#bfdbfe', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span>👉 Conscious ally must initiate <strong>Help</strong> or cast healing.</span>
          </div>
        </div>
      )}

      {/* Targeting Mode Banner (when an attack like Javelin is armed) */}
      {targetingAbilityId && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '5px 12px',
            background: 'linear-gradient(90deg, rgba(220, 38, 38, 0.35) 0%, rgba(153, 27, 27, 0.25) 100%)',
            borderBottom: '1px solid #ef4444',
            color: '#fecaca',
            fontSize: '11.5px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '15px' }}>🎯</span>
            <span>
              <strong>
                {targetingAbilityId === 'throw_item' && selectedThrowItem
                  ? `Throw ${selectedThrowItem}`
                  : ABILITIES[targetingAbilityId]?.name} Armed:
              </strong>{' '}
              Click a target or tile within{' '}
              {ABILITIES[targetingAbilityId]?.range ? `${ABILITIES[targetingAbilityId].range * 5} ft` : 'Touch'}.
            </span>
          </div>
          <button
            onClick={() => onCancelTargeting?.()}
            style={{
              background: 'rgba(0, 0, 0, 0.5)',
              border: '1px solid rgba(255, 255, 255, 0.4)',
              color: '#fff',
              borderRadius: '4px',
              padding: '2px 8px',
              fontSize: '10.5px',
              fontWeight: 'bold',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            Cancel [ESC]
          </button>
        </div>
      )}

      {/* Rich Ability Hover Breakdown Card */}
      {hoveredAbilityId && ABILITIES[hoveredAbilityId] && (() => {
        const ab = ABILITIES[hoveredAbilityId]
        const summary = getAbilitySummary(ab, activeEntity)
        const usesLeft = activeEntity?.abilityUses?.[hoveredAbilityId]
        return (
          <div
            style={{
              position: 'absolute',
              bottom: 'calc(100% + 8px)',
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'min(360px, 90vw)',
              padding: '10px 12px',
              background: 'rgba(10, 13, 22, 0.97)',
              border: '1.5px solid rgba(212, 175, 55, 0.65)',
              borderRadius: '8px',
              boxShadow: '0 12px 30px rgba(0, 0, 0, 0.85)',
              pointerEvents: 'none',
              zIndex: 210,
              backdropFilter: 'blur(12px)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                <span style={{ fontSize: '18px' }}>{ab.icon}</span>
                <span style={{ fontFamily: 'var(--font-title)', fontSize: '13.5px', fontWeight: 700, color: '#f8fafc' }}>
                  {ab.name}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '9px',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    background: ab.cost === 'action' ? 'rgba(16, 185, 129, 0.2)' : ab.cost === 'reaction' ? 'rgba(192, 132, 252, 0.2)' : 'rgba(245, 158, 11, 0.2)',
                    color: ab.cost === 'action' ? '#6ee7b7' : ab.cost === 'reaction' ? '#d8b4fe' : '#fde047',
                    textTransform: 'uppercase',
                  }}
                >
                  {summary.costLabel}
                </span>
                {typeof ab.uses === 'number' && (
                  <span style={{ fontSize: '10px', color: '#38bdf8', fontWeight: 700 }}>
                    {usesLeft ?? ab.uses}/{ab.uses} {ab.recharge === 'short_rest' ? 'SR' : 'LR'}
                  </span>
                )}
              </div>
            </div>
            <div style={{ fontSize: '11.5px', color: '#cbd5e1', marginTop: '5px', lineHeight: 1.4 }}>
              {ab.description}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '7px', fontSize: '10px' }}>
              <span style={{ padding: '2px 6px', borderRadius: '4px', background: 'rgba(148,163,184,0.16)', color: '#e2e8f0' }}>
                {summary.rangeLabel}{summary.aoeLabel ? ` • ${summary.aoeLabel}` : ''}
              </span>
              <span style={{ padding: '2px 6px', borderRadius: '4px', background: 'rgba(56,189,248,0.16)', color: '#7dd3fc' }}>
                {summary.resolutionLabel}
              </span>
              {summary.damageOrHealLabel && (
                <span style={{ padding: '2px 6px', borderRadius: '4px', background: 'rgba(248,113,113,0.18)', color: '#fca5a5', fontWeight: 700 }}>
                  {summary.damageOrHealLabel}
                </span>
              )}
              {summary.effectLabel && (
                <span style={{ padding: '2px 6px', borderRadius: '4px', background: 'rgba(192,132,252,0.16)', color: '#e9d5ff' }}>
                  {summary.effectLabel}
                </span>
              )}
            </div>
          </div>
        )
      })()}

      {/* Throwables Quick-Pick Sub-Menu */}
      {showThrowPicker && (
        <div
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 8px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(420px, 92vw)',
            background: 'rgba(12, 15, 24, 0.98)',
            border: '1.5px solid #f59e0b',
            borderRadius: '8px',
            boxShadow: '0 16px 38px rgba(0,0,0,0.9)',
            padding: '10px',
            zIndex: 210,
            backdropFilter: 'blur(12px)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '7px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#fbbf24', textTransform: 'uppercase' }}>
              ☄️ Choose Item to Throw
            </span>
            <button
              type="button"
              onClick={() => setShowThrowPicker(false)}
              style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '13px' }}
            >
              ✕
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: '6px' }}>
            {listPartyThrowables(inventory).map((tItem) => (
              <button
                key={tItem.name}
                type="button"
                onClick={() => {
                  soundFX.playClick()
                  setShowThrowPicker(false)
                  onSelectThrowItem?.(tItem.name)
                }}
                style={{
                  textAlign: 'left',
                  padding: '7px 9px',
                  borderRadius: '6px',
                  background: selectedThrowItem === tItem.name ? 'rgba(245, 158, 11, 0.25)' : 'rgba(255,255,255,0.04)',
                  border: `1px solid ${selectedThrowItem === tItem.name ? '#f59e0b' : 'rgba(255,255,255,0.12)'}`,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', fontWeight: 700, color: '#fef3c7' }}>
                  <span>{tItem.spec.icon} {tItem.name}</span>
                  <span style={{ fontSize: '9.5px', color: '#94a3b8' }}>
                    {tItem.spec.consumesItem === false ? '∞' : `${tItem.quantity}x`}
                  </span>
                </div>
                <div style={{ fontSize: '9.5px', color: '#94a3b8', lineHeight: 1.3 }}>
                  {tItem.spec.description}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Middle Row: Ability Hotbar Buttons + Attribute Checks + Sleek Skills Sub-Menu Popover */}
      <div
        className="fantasy-panel"
        style={{
          display: 'flex',
          gap: '6px',
          padding: '6px 10px',
          overflowX: 'auto',
          alignItems: 'center',
          background: 'rgba(10, 12, 18, 0.95)',
        }}
      >
        {(activeEntity.abilities || [])
              .filter((aid) => {
                const isTactic = ['dash', 'shove', 'jump', 'hide', 'help_ally', 'dip', 'healing_draught', 'disengage', 'cunning_disengage', 'throw_item'].includes(aid)
                if (abilityTab === 'tactics') return isTactic
                if (abilityTab === 'class') return !isTactic
                return true
              })
              .map((aid) => {
                const ab = ABILITIES[aid]
                if (!ab) return null
                const isAction = ab.cost === 'action'
                const isReaction = ab.cost === 'reaction'
                const resourceReady = isAction ? actionReady : isReaction ? reactionReady : bonusReady
                const isArmed = targetingAbilityId === aid

                const costLabel = isAction ? 'Action' : isReaction ? 'Reaction' : 'Bonus'
                const costColor = isAction ? '#10b981' : isReaction ? '#c084fc' : '#f59e0b'
                const rangeLabel = ab.range === 0 ? 'Self' : ab.range === 1 ? 'Melee' : `${ab.range * 5}ft`

                const isHealingDraught = aid === 'healing_draught'
                let draughtCount = 0
                if (isHealingDraught) {
                  const draughtItem = inventory.find(
                    (i) => i.name.toLowerCase() === 'healing draught' || i.name.toLowerCase().includes('draught') || (i.kind === 'potion' && i.name.toLowerCase().includes('healing'))
                  )
                  draughtCount = draughtItem ? draughtItem.quantity : 0
                }

                const hasLimitedUses = typeof ab.uses === 'number'
                const maxUses = ab.uses ?? 0
                const currentUses = hasLimitedUses
                  ? (activeEntity.abilityUses?.[aid] !== undefined ? activeEntity.abilityUses[aid] : maxUses)
                  : undefined

                const isDowned = (activeEntity?.hp ?? 1) <= 0
                let canUse = !isReaction && isActorTurn && resourceReady && !isLoading && !isDowned
                let disabledReason = ''

                if (isDowned) {
                  canUse = false
                  disabledReason = `${activeEntity?.name || 'Character'} is Downed & Incapacitated!`
                } else if (isReaction) {
                  canUse = false
                  disabledReason = 'Reaction — triggers automatically off-turn when provoked!'
                } else if (!isActorTurn) {
                  disabledReason = "Not this character's turn!"
                } else if (!resourceReady) {
                  disabledReason = `${costLabel} point already spent this turn!`
                } else if (isHealingDraught && draughtCount <= 0) {
                  canUse = false
                  disabledReason = 'No Healing Draughts remaining in party pack!'
                } else if (hasLimitedUses && currentUses !== undefined && currentUses <= 0) {
                  canUse = false
                  const rechargeLabel = ab.recharge === 'short_rest' ? 'Short Rest' : ab.recharge === 'long_rest' ? 'Long Rest' : 'Rest'
                  disabledReason = `Expended! Requires a ${rechargeLabel} to recharge.`
                }

                return (
                  <button
                    key={aid}
                    onMouseEnter={() => setHoveredAbilityId(aid)}
                    onMouseLeave={() => setHoveredAbilityId((cur) => (cur === aid ? null : cur))}
                    onClick={() => {
                      if (!canUse) {
                        soundFX.playClick()
                        return
                      }
                      if (aid === 'throw_item') {
                        soundFX.playClick()
                        if (targetingAbilityId === 'throw_item') {
                          setShowThrowPicker(false)
                          onCancelTargeting?.()
                        } else {
                          setShowThrowPicker((p) => !p)
                        }
                        return
                      }
                      setShowThrowPicker(false)
                      onUseAbility(aid)
                    }}
                    disabled={!canUse}
                    className="ability-button"
                    style={{
                      position: 'relative',
                      minWidth: '72px',
                      padding: '5px 6px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      opacity: canUse ? 1 : 0.45,
                      filter: canUse ? 'none' : 'grayscale(70%)',
                      cursor: canUse ? 'pointer' : 'not-allowed',
                      border: isArmed
                        ? '2px solid #ef4444'
                        : canUse
                        ? `1.5px solid ${costColor}`
                        : '1px solid rgba(255,255,255,0.15)',
                      boxShadow: isArmed ? '0 0 12px #ef4444' : 'none',
                      background: isArmed ? 'rgba(239, 68, 68, 0.25)' : undefined,
                      transform: isArmed ? 'translateY(-2px)' : 'none',
                      transition: 'all 0.15s ease',
                    }}
                    title={
                      canUse
                        ? `${ab.name} (${costLabel})${hasLimitedUses ? ` [${currentUses}/${maxUses} Left]` : isHealingDraught ? ` [${draughtCount} in Pack]` : ''}\nRange: ${rangeLabel}\n${ab.description || ''}`
                        : `⚠️ ${disabledReason}\n${ab.name} (${costLabel})\nRange: ${rangeLabel}`
                    }
                  >
                    {/* Uses / Item Count Badge */}
                    {isHealingDraught ? (
                      <div
                        style={{
                          position: 'absolute',
                          top: '2px',
                          left: '3px',
                          fontSize: '8px',
                          fontWeight: 'bold',
                          padding: '1px 3px',
                          borderRadius: '3px',
                          background: draughtCount > 0 ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
                          color: draughtCount > 0 ? '#34d399' : '#f87171',
                          border: `1px solid ${draughtCount > 0 ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
                        }}
                      >
                        {draughtCount}x
                      </div>
                    ) : hasLimitedUses ? (
                      <div
                        style={{
                          position: 'absolute',
                          top: '2px',
                          left: '3px',
                          fontSize: '8px',
                          fontWeight: 'bold',
                          padding: '1px 3px',
                          borderRadius: '3px',
                          background: (currentUses ?? 0) > 0 ? 'rgba(56, 189, 248, 0.2)' : 'rgba(239, 68, 68, 0.25)',
                          color: (currentUses ?? 0) > 0 ? '#38bdf8' : '#f87171',
                          border: `1px solid ${(currentUses ?? 0) > 0 ? 'rgba(56, 189, 248, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
                        }}
                      >
                        {currentUses}/{maxUses}
                      </div>
                    ) : null}

                    {/* Cost Badge */}
                    <div
                      style={{
                        position: 'absolute',
                        top: '2px',
                        right: '3px',
                        fontSize: '8px',
                        fontWeight: 'bold',
                        color: isArmed ? '#fca5a5' : costColor,
                        textTransform: 'uppercase',
                      }}
                    >
                      {isArmed ? 'ARMED' : isAction ? 'ACT' : isReaction ? 'REACT' : 'BON'}
                    </div>

                    {/* Icon */}
                    <div style={{ fontSize: '18px', marginTop: '1px' }}>{ab.icon}</div>

                    {/* Name */}
                    <div
                      style={{
                        fontSize: '10px',
                        fontWeight: 600,
                        marginTop: '2px',
                        whiteSpace: 'nowrap',
                        color: canUse ? '#fff' : '#94a3b8',
                      }}
                    >
                      {ab.name}
                    </div>

                    {/* Range subtext */}
                    <div style={{ fontSize: '8px', color: '#94a3b8', marginTop: '1px' }}>
                      {isHealingDraught && draughtCount === 0 ? 'Empty' : (hasLimitedUses && currentUses === 0) ? (ab.recharge === 'short_rest' ? 'Short Rest' : 'Long Rest') : rangeLabel}
                    </div>
                  </button>
                )
              })}

      </div>

      {/* Floating Skills, Checks & Saves Popover */}
      {showSkillsMenu && (
        <div
          ref={skillsMenuRef}
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 8px)',
            right: '8px',
            width: 'min(460px, 94vw)',
            maxHeight: '430px',
            background: 'rgba(12, 15, 24, 0.98)',
            border: '1.5px solid #c084fc',
            borderRadius: '8px',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.95), 0 0 24px rgba(192, 132, 252, 0.35)',
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            zIndex: 200,
            backdropFilter: 'blur(14px)',
          }}
        >
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255, 255, 255, 0.1)', paddingBottom: '6px' }}>
            <div style={{ fontSize: '11.5px', color: '#c084fc', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>🎭</span>
              <span>Skills & Roleplay Actions</span>
            </div>
            <button
              type="button"
              onClick={() => setShowSkillsMenu(false)}
              style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '14px', padding: '0 4px' }}
            >
              ✕
            </button>
          </div>

          {/* Category Filter Pills */}
          <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', paddingBottom: '2px' }}>
            {(
              [
                { id: 'all', label: 'All (17)' },
                { id: 'social', label: '💬 Social' },
                { id: 'exploration', label: '🔍 Explore' },
                { id: 'physical', label: '💪 Physical' },
                { id: 'knowledge', label: '📜 Lore' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  soundFX.playClick()
                  setSkillCategory(cat.id)
                }}
                style={{
                  background: skillCategory === cat.id ? 'rgba(192, 132, 252, 0.3)' : 'rgba(255, 255, 255, 0.05)',
                  border: skillCategory === cat.id ? '1px solid #c084fc' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: skillCategory === cat.id ? '#e9d5ff' : '#94a3b8',
                  borderRadius: '3px',
                  padding: '2px 7px',
                  fontSize: '10px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Skills 2-Column Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', overflowY: 'auto', maxHeight: '290px', paddingRight: '2px' }}>
            {filteredSkills.map((spark) => {
              const mod = activeEntity ? attrMod(activeEntity.attributes?.[spark.attr] ?? 10) : 0
              const signedMod = signed(mod)
              const isActorDowned = (activeEntity?.hp ?? 1) <= 0
              return (
                <div
                  key={spark.skillName}
                  style={{
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '6px',
                    padding: '8px 10px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '6px',
                    cursor: isActorDowned || isLoading ? 'not-allowed' : 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  onClick={() => {
                    if (isActorDowned || isLoading) return
                    soundFX.playDiceRoll()
                    setShowSkillsMenu(false)
                    onRollCheck?.(spark.attr, undefined, `${spark.label} Check`, spark.text)
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'rgba(168, 85, 247, 0.15)'
                    e.currentTarget.style.borderColor = '#c084fc'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)'
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)'
                  }}
                  title={`Click to roll ${spark.skillName} Check (${signedMod})`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 'bold', fontSize: '11.5px', color: '#f3e8ff' }}>{spark.label}</span>
                    <span style={{ fontSize: '9.5px', fontWeight: 'bold', color: mod >= 0 ? '#6ee7b7' : '#fca5a5', background: 'rgba(0,0,0,0.5)', padding: '1px 6px', borderRadius: '3px', border: '1px solid rgba(255,255,255,0.1)' }}>
                      {spark.attr.slice(0, 3).toUpperCase()} {signedMod}
                    </span>
                  </div>
                  <div style={{ fontSize: '9.5px', color: '#94a3b8', lineHeight: '1.3' }}>
                    {spark.description}
                  </div>
                  <div style={{ display: 'flex', gap: '5px', marginTop: '2px' }} onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      disabled={isActorDowned || isLoading}
                      onClick={() => {
                        if (isActorDowned || isLoading) return
                        soundFX.playDiceRoll()
                        setShowSkillsMenu(false)
                        onRollCheck?.(spark.attr, undefined, `${spark.label} Check`, spark.text)
                      }}
                      className="fantasy-button"
                      style={{
                        flex: 1,
                        padding: '3px 6px',
                        fontSize: '10px',
                        background: 'rgba(168, 85, 247, 0.25)',
                        borderColor: '#c084fc',
                        color: '#e9d5ff',
                        borderRadius: '3px',
                        cursor: isActorDowned || isLoading ? 'not-allowed' : 'pointer',
                        fontWeight: 'bold',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                      }}
                    >
                      <span>🎲</span>
                      <span>Roll ({signedMod})</span>
                    </button>
                    <button
                      type="button"
                      disabled={isActorDowned}
                      onClick={() => {
                        if (isActorDowned) return
                        soundFX.playClick()
                        setCustomAction(spark.text)
                        setShowSkillsMenu(false)
                        if (inputRef.current) {
                          inputRef.current.focus()
                          const len = spark.text.length
                          inputRef.current.setSelectionRange(len, len)
                        }
                      }}
                      style={{
                        padding: '3px 8px',
                        fontSize: '9.5px',
                        background: 'rgba(255, 255, 255, 0.06)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        color: '#cbd5e1',
                        borderRadius: '3px',
                        cursor: isActorDowned ? 'not-allowed' : 'pointer',
                        fontWeight: 600,
                      }}
                      title="Draft custom action text with this skill in the prompt input"
                    >
                      ✍️ Write
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Sleek Bottom Row: Integrated Freeform Natural Language DM Action Bar */}
      <form
        onSubmit={handleCustomSubmit}
        className="fantasy-panel"
        style={{
          display: 'flex',
          padding: '5px 10px',
          gap: '8px',
          alignItems: 'center',
          background: 'rgba(15, 18, 25, 0.95)',
        }}
      >
        {/* Quick Skills Sub-Menu Trigger */}
        <button
          ref={quickSkillsButtonRef}
          type="button"
          disabled={freeformLocked}
          onClick={() => {
            if (freeformLocked) return
            soundFX.playClick()
            setShowSkillsMenu((prev) => !prev)
            setShowCheckMenu(false)
          }}
          style={{
            background: showSkillsMenu && !freeformLocked ? 'rgba(168, 85, 247, 0.3)' : 'rgba(255, 255, 255, 0.05)',
            border: freeformLocked ? '1px solid rgba(148, 163, 184, 0.25)' : '1px solid rgba(168, 85, 247, 0.4)',
            color: freeformLocked ? '#94a3b8' : '#c084fc',
            opacity: freeformLocked ? 0.45 : 1,
            borderRadius: '4px',
            padding: '4px 8px',
            fontSize: '11px',
            fontWeight: 'bold',
            cursor: freeformLocked ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            whiteSpace: 'nowrap',
            transition: 'all 0.15s ease',
          }}
          title={
            combat.active
              ? 'Roleplay skill checks are locked during initiative — use tabletop abilities above'
              : 'Pick a Skill, Check, Saving Throw, or Roleplay Action from sub-menu'
          }
        >
          <span>🎭</span>
          <span>Skills ▾</span>
        </button>

        {/* Creative Improvise Spark Button ("Anything Can Happen") */}
        <button
          type="button"
          disabled={freeformLocked}
          onClick={() => {
            if (freeformLocked) return
            soundFX.playClick()
            const exploreSparks = [
              '[Investigation] I tap the stone walls and floor to uncover a hidden reliquary chest or secret passage.',
              '[Arcana] I channel my arcane focus into the ancient runes to awaken a planar portal.',
              'I consecrate the ground around our party, invoking a sacred blessing of protection.',
              '[Persuasion] I strike up a warm conversation and ask if they would join our fellowship.',
              'I search the area for rare alchemical herbs or forgotten enchanted relics.',
            ]
            const pick = exploreSparks[Math.floor(Math.random() * exploreSparks.length)]
            setCustomAction(pick)
            if (inputRef.current) {
              inputRef.current.focus()
            }
          }}
          style={{
            background: freeformLocked ? 'rgba(255, 255, 255, 0.04)' : 'rgba(251, 191, 36, 0.12)',
            border: freeformLocked ? '1px solid rgba(148, 163, 184, 0.25)' : '1px solid rgba(251, 191, 36, 0.45)',
            color: freeformLocked ? '#94a3b8' : '#fbbf24',
            opacity: freeformLocked ? 0.45 : 1,
            borderRadius: '4px',
            padding: '4px 8px',
            fontSize: '11px',
            fontWeight: 'bold',
            cursor: freeformLocked ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            whiteSpace: 'nowrap',
            transition: 'all 0.15s ease',
          }}
          title={
            combat.active
              ? 'Freeform DM actions are locked during initiative — use tabletop abilities above'
              : 'Improvise a wild creative action! Click to cycle sandbox ideas.'
          }
        >
          <span>💡</span>
          <span>Improvise</span>
        </button>

        {combat.active && onFleeCombat && (
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              onFleeCombat()
            }}
            style={{
              background: actionReady && isActorTurn ? 'rgba(220, 38, 38, 0.16)' : 'rgba(71, 85, 105, 0.22)',
              border: `1px solid ${actionReady && isActorTurn ? 'rgba(239, 68, 68, 0.55)' : 'rgba(148, 163, 184, 0.35)'}`,
              color: actionReady && isActorTurn ? '#fca5a5' : '#94a3b8',
              opacity: actionReady && isActorTurn ? 1 : 0.72,
              borderRadius: '4px',
              padding: '4px 8px',
              fontSize: '11px',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              whiteSpace: 'nowrap',
              boxShadow: actionReady && isActorTurn ? '0 0 8px rgba(220, 38, 38, 0.25)' : 'none',
              transition: 'all 0.15s ease',
            }}
            title={
              !isActorTurn
                ? 'Retreating requires your turn in initiative'
                : !actionReady
                ? 'Retreating costs 1 Action (Action already spent this turn)'
                : 'Attempt a Tactical Retreat (Costs 1 Action • Agility Escape Check vs DC)'
            }
          >
            <span>🏃</span>
            <span>{actionReady ? 'Flee (1 Act)' : 'Flee'}</span>
          </button>
        )}

        {combat.active && (
          <div
            style={{
              fontSize: '10px',
              fontWeight: 'bold',
              padding: '2px 7px',
              borderRadius: '4px',
              background: 'rgba(239, 68, 68, 0.16)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              color: '#fca5a5',
              whiteSpace: 'nowrap',
            }}
            title="Entered DM actions are locked while in initiative"
          >
            🔒 Initiative
          </div>
        )}
        <input
          ref={inputRef}
          type="text"
          value={customAction}
          onChange={(e) => setCustomAction(e.target.value)}
          placeholder={
            combat.active
              ? '🔒 Initiative active — entered DM actions are locked. Use tabletop abilities & movement above.'
              : isListening
              ? '🎙️ Listening... Speak your action now!'
              : (activeEntity?.hp ?? 1) <= 0
              ? `💀 ${activeEntity?.name || 'Character'} is Downed & Incapacitated!`
              : `Freeform action or dialogue (e.g. "I search the sarcophagus for hidden runes")...`
          }
          disabled={freeformLocked}
          style={{
            flex: 1,
            background: isListening ? 'rgba(239, 68, 68, 0.12)' : 'none',
            border: isListening ? '1px solid rgba(239, 68, 68, 0.4)' : 'none',
            borderRadius: '4px',
            outline: 'none',
            color: '#fff',
            fontSize: '12px',
            fontFamily: 'var(--font-body)',
            padding: '4px 6px',
            opacity: combat.active ? 0.55 : 1,
            cursor: freeformLocked ? 'not-allowed' : 'text',
            transition: 'background 0.2s ease',
          }}
        />

        {/* Clear input button if text exists */}
        {customAction && !combat.active && (
          <button
            type="button"
            onClick={() => setCustomAction('')}
            style={{
              background: 'none',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              fontSize: '12px',
              padding: '2px 4px',
            }}
            title="Clear text"
          >
            ✕
          </button>
        )}

        {/* Voice-to-Text Microphone Button */}
        <button
          type="button"
          onClick={handleToggleMic}
          disabled={freeformLocked}
          className="fantasy-button"
          style={{
            padding: '4px 8px',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            opacity: combat.active ? 0.45 : 1,
            cursor: freeformLocked ? 'not-allowed' : 'pointer',
            background: isListening ? 'rgba(239, 68, 68, 0.3)' : undefined,
            borderColor: isListening ? '#ef4444' : undefined,
            color: isListening ? '#fca5a5' : undefined,
            boxShadow: isListening ? '0 0 10px rgba(239, 68, 68, 0.5)' : undefined,
          }}
          title={combat.active ? 'Voice actions are locked during initiative' : isListening ? 'Click to stop listening' : 'Speak your action with Voice-to-Text'}
        >
          <span>{isListening ? '🔴' : '🎙️'}</span>
          {isListening && <span style={{ fontSize: '9px', fontWeight: 'bold' }}>Listening</span>}
        </button>

        {isLoading && onCancelDM && (
          <button
            type="button"
            onClick={onCancelDM}
            className="fantasy-button"
            title="Cancel DM request and unfreeze controls"
            style={{
              padding: '5px 11px',
              fontSize: '11px',
              background: 'rgba(239, 68, 68, 0.25)',
              borderColor: '#ef4444',
              color: '#fca5a5',
              cursor: 'pointer',
            }}
          >
            Cancel ✖
          </button>
        )}

        <button
          type="submit"
          disabled={!customAction.trim() || freeformLocked}
          className="fantasy-button"
          style={{
            padding: '5px 14px',
            fontSize: '11px',
            opacity: combat.active ? 0.5 : undefined,
            cursor: freeformLocked || !customAction.trim() ? 'not-allowed' : undefined,
          }}
        >
          {combat.active ? '🔒 Locked' : isLoading ? 'DM Thinking...' : 'Act ✨'}
        </button>
      </form>

      {/* Voice Status or Error Toast */}
      {voiceNotice && (
        <div
          style={{
            fontSize: '10.5px',
            color: voiceNotice.startsWith('⚠️') ? '#fca5a5' : '#fbbf24',
            background: 'rgba(0, 0, 0, 0.85)',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            borderRadius: '4px',
            padding: '2px 8px',
            marginTop: '2px',
            alignSelf: 'center',
            textAlign: 'center',
          }}
        >
          {voiceNotice}
        </div>
      )}
    </div>
  )
}

