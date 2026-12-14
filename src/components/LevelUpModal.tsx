import React, { useState } from 'react'
import type { Entity, Attribute } from '../../shared/types'
import { ATTRIBUTES } from '../../shared/types'
import {
  ARCHETYPES,
  ABILITIES,
  CLASS_LEVEL_UNLOCKS,
  maxHpFor,
  FEATS,
  SUBCLASSES,
  getSubclassesForArchetype,
  getAvailableFeats,
} from '../../shared/rules'
import type { LevelUpChoices } from '../../shared/state'
import { attrMod, signed } from '../../shared/dice'
import { soundFX } from '../audio/SoundFX'

interface LevelUpModalProps {
  entity: Entity
  onConfirm: (entityId: string, choices: LevelUpChoices) => void
  onClose: () => void
}

const ATTRIBUTE_LABELS: Record<Attribute, { name: string; icon: string; desc: string }> = {
  might: { name: 'Might', icon: '💪', desc: 'Melee weapon attacks, physical damage, and athletic power.' },
  agility: { name: 'Agility', icon: '🏃', desc: 'Ranged attacks, finesse weapons, reflex saves, and movement.' },
  resilience: { name: 'Resilience', icon: '🛡️', desc: 'Physical endurance, poison resistance, and bonus Hit Points.' },
  intellect: { name: 'Intellect', icon: '🧠', desc: 'Arcane spellcasting, spell damage, and magical lore.' },
  awareness: { name: 'Awareness', icon: '👁️', desc: 'Divine spells, healing magnitude, perception, and insight.' },
  presence: { name: 'Presence', icon: '👑', desc: 'Charisma, force of personality, and willpower.' },
}

export const LevelUpModal: React.FC<LevelUpModalProps> = ({
  entity,
  onConfirm,
  onClose,
}) => {
  const arch = entity.archetype ? ARCHETYPES[entity.archetype] : null
  const currentLevel = entity.level
  const nextLevel = currentLevel + 1

  // Subclasses available if not chosen yet (or milestone level 2)
  const availableSubclasses = arch ? getSubclassesForArchetype(arch.id) : []
  const needsSubclass = availableSubclasses.length > 0 && !entity.subclass

  const [activeTab, setActiveTab] = useState<'overview' | 'subclass' | 'growth' | 'abilities'>(() => {
    return needsSubclass ? 'subclass' : 'growth'
  })

  // Selected subclass
  const [selectedSubclassId, setSelectedSubclassId] = useState<string | undefined>(
    entity.subclass || (availableSubclasses[0]?.id)
  )

  // Growth type: 'asi' (Attribute Score Improvement) or 'feat'
  const [growthType, setGrowthType] = useState<'asi' | 'feat'>('asi')

  // Selected Feat
  const availableFeats = getAvailableFeats(entity)
  const [selectedFeatId, setSelectedFeatId] = useState<string | undefined>(availableFeats[0]?.id)

  // +2 Attribute points for ASI
  const [pointsRemaining, setPointsRemaining] = useState(2)
  const [boosts, setBoosts] = useState<Record<Attribute, number>>({
    might: 0,
    agility: 0,
    resilience: 0,
    intellect: 0,
    awareness: 0,
    presence: 0,
  })

  // Subclass object
  const activeSubclass = selectedSubclassId ? SUBCLASSES[selectedSubclassId] : undefined

  // Next ability unlocked
  const nextUnlock = activeSubclass?.unlocksByLevel[nextLevel] ||
    (arch ? CLASS_LEVEL_UNLOCKS[arch.id]?.[nextLevel] : undefined)
  const unlockedAbility = nextUnlock ? ABILITIES[nextUnlock.abilityId] : null

  // Simulated attributes with pending boosts
  const simulatedAttributes = { ...entity.attributes }
  if (growthType === 'asi') {
    for (const attr of ATTRIBUTES) {
      simulatedAttributes[attr] += boosts[attr]
    }
  }

  // Calculate HP increase preview
  let previewMaxHp = arch ? maxHpFor({ ...arch, attributes: simulatedAttributes }, nextLevel) : entity.maxHp + 6
  if (growthType === 'feat' && selectedFeatId === 'tough') {
    previewMaxHp += nextLevel * 3
  }
  const hpGain = previewMaxHp - entity.maxHp

  // Calculate Defense preview
  let previewDefense = entity.defense
  if (selectedSubclassId === 'juggernaut' && entity.subclass !== 'juggernaut') previewDefense += 1
  if (selectedSubclassId === 'shadow_dancer' && entity.subclass !== 'shadow_dancer') previewDefense += 1
  if (growthType === 'feat' && selectedFeatId === 'heavy_armor_master') previewDefense += 1

  // Calculate Speed preview
  let previewSpeed = entity.speed
  if (selectedSubclassId === 'shadow_dancer' && entity.subclass !== 'shadow_dancer') previewSpeed += 1
  if (growthType === 'feat' && selectedFeatId === 'mobile') previewSpeed += 2

  const handleAddPoint = (attr: Attribute) => {
    if (pointsRemaining <= 0) return
    setBoosts((prev) => ({ ...prev, [attr]: prev[attr] + 1 }))
    setPointsRemaining((prev) => prev - 1)
    soundFX.playClick()
  }

  const handleRemovePoint = (attr: Attribute) => {
    if (boosts[attr] <= 0) return
    setBoosts((prev) => ({ ...prev, [attr]: prev[attr] - 1 }))
    setPointsRemaining((prev) => prev + 1)
    soundFX.playClick()
  }

  const handleConfirm = () => {
    soundFX.playLevelUp()
    const choices: LevelUpChoices = {
      chosenSubclassId: selectedSubclassId,
      unlockedAbilityId: unlockedAbility?.id,
    }
    if (growthType === 'asi') {
      choices.attributeBoosts = boosts
    } else if (growthType === 'feat' && selectedFeatId) {
      choices.chosenFeatId = selectedFeatId
    }
    onConfirm(entity.id, choices)
  }

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        background: 'rgba(0, 0, 0, 0.85)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 320,
        padding: '16px',
      }}
    >
      <div
        className="fantasy-panel filigree"
        style={{
          width: 'min(860px, 96vw)',
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
          border: '2px solid var(--border-gold-bright)',
          boxShadow: '0 0 50px rgba(212, 175, 55, 0.4), 0 16px 48px rgba(0,0,0,0.95)',
          background: 'linear-gradient(180deg, rgba(22, 26, 40, 0.99) 0%, rgba(12, 14, 22, 0.99) 100%)',
          borderRadius: '8px',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px 14px',
            borderBottom: '1.5px solid var(--border-gold)',
            background: 'linear-gradient(90deg, rgba(212, 175, 55, 0.12) 0%, rgba(0,0,0,0) 100%)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '24px' }}>⭐</span>
              <h2
                className="gold-title"
                style={{
                  fontSize: '24px',
                  margin: 0,
                  textShadow: '0 0 14px rgba(212, 175, 55, 0.7)',
                }}
              >
                LEVEL UP: {entity.name}
              </h2>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
              {arch?.name || 'Adventurer'} — Level {currentLevel} ➔{' '}
              <strong style={{ color: '#fbbf24', fontSize: '13px' }}>Level {nextLevel}</strong>
              {activeSubclass ? ` (${activeSubclass.name})` : ''}
            </div>
          </div>

          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#fff',
              fontSize: '22px',
              cursor: 'pointer',
              padding: '4px',
            }}
          >
            ✕
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
            background: 'rgba(0, 0, 0, 0.35)',
            padding: '0 16px',
            gap: '8px',
            overflowX: 'auto',
            scrollbarWidth: 'none',
          }}
        >
          {needsSubclass && (
            <button
              onClick={() => {
                setActiveTab('subclass')
                soundFX.playClick()
              }}
              style={{
                background: 'none',
                border: 'none',
                padding: '12px 16px',
                fontSize: '12px',
                fontWeight: 'bold',
                color: activeTab === 'subclass' ? '#fbbf24' : '#94a3b8',
                borderBottom: activeTab === 'subclass' ? '2.5px solid #fbbf24' : '2.5px solid transparent',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>🛡️</span>
              <span>Subclass Specialization</span>
              <span style={{ background: '#f59e0b', color: '#000', fontSize: '9px', padding: '1px 5px', borderRadius: '10px', fontWeight: '900' }}>!</span>
            </button>
          )}

          <button
            onClick={() => {
              setActiveTab('growth')
              soundFX.playClick()
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: '12px 16px',
              fontSize: '12px',
              fontWeight: 'bold',
              color: activeTab === 'growth' ? '#fbbf24' : '#94a3b8',
              borderBottom: activeTab === 'growth' ? '2.5px solid #fbbf24' : '2.5px solid transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span>📈</span>
            <span>Attributes & Feats</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('abilities')
              soundFX.playClick()
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: '12px 16px',
              fontSize: '12px',
              fontWeight: 'bold',
              color: activeTab === 'abilities' ? '#fbbf24' : '#94a3b8',
              borderBottom: activeTab === 'abilities' ? '2.5px solid #fbbf24' : '2.5px solid transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span>⚡</span>
            <span>New Abilities</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('overview')
              soundFX.playClick()
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: '12px 16px',
              fontSize: '12px',
              fontWeight: 'bold',
              color: activeTab === 'overview' ? '#fbbf24' : '#94a3b8',
              borderBottom: activeTab === 'overview' ? '2.5px solid #fbbf24' : '2.5px solid transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span>📜</span>
            <span>Character Sheet Diff</span>
          </button>
        </div>

        {/* Tab Content Area */}
        <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '18px 22px' }}>
          {/* TAB 1: SUBCLASS SPECIALIZATION */}
          {activeTab === 'subclass' && (
            <div>
              <div style={{ marginBottom: '16px' }}>
                <h3 style={{ margin: 0, color: 'var(--text-gold)', fontSize: '15px', textTransform: 'uppercase', letterSpacing: '1px' }}>
                  Choose Your Specialization Path
                </h3>
                <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '4px' }}>
                  At Level 2, your adventurer dedicates their training to a distinct tactical subclass, unlocking unique passive traits and future combat abilities.
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '14px', width: '100%', boxSizing: 'border-box' }}>
                {availableSubclasses.map((sc) => {
                  const isSelected = selectedSubclassId === sc.id
                  return (
                    <div
                      key={sc.id}
                      onClick={() => {
                        setSelectedSubclassId(sc.id)
                        soundFX.playClick()
                      }}
                      className="fantasy-panel"
                      style={{
                        padding: '16px',
                        cursor: 'pointer',
                        borderColor: isSelected ? 'var(--border-gold-bright)' : 'rgba(255,255,255,0.12)',
                        background: isSelected ? 'rgba(212, 175, 55, 0.12)' : 'rgba(0,0,0,0.3)',
                        minWidth: 0,
                        boxSizing: 'border-box',
                        boxShadow: isSelected ? '0 0 20px rgba(212, 175, 55, 0.3)' : 'none',
                        transition: 'all 0.2s ease',
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                      }}
                    >
                      {isSelected && (
                        <div
                          style={{
                            position: 'absolute',
                            top: '10px',
                            right: '10px',
                            background: '#fbbf24',
                            color: '#000',
                            fontSize: '10px',
                            fontWeight: 'bold',
                            padding: '2px 8px',
                            borderRadius: '12px',
                            letterSpacing: '0.5px',
                          }}
                        >
                          SELECTED ✓
                        </div>
                      )}

                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '24px' }}>{sc.icon}</span>
                          <div>
                            <div style={{ fontWeight: 'bold', fontSize: '16px', color: isSelected ? '#fbbf24' : '#fff' }}>
                              {sc.name}
                            </div>
                            <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                              {arch?.name} Specialization
                            </div>
                          </div>
                        </div>

                        <div style={{ fontSize: '11.5px', color: '#cbd5e1', fontStyle: 'italic', margin: '10px 0 12px', lineHeight: '1.4' }}>
                          "{sc.tagline}"
                        </div>

                        {/* Passive Trait */}
                        <div
                          style={{
                            background: 'rgba(0, 0, 0, 0.4)',
                            border: '1px solid rgba(212, 175, 55, 0.25)',
                            borderRadius: '4px',
                            padding: '8px 10px',
                            marginBottom: '12px',
                          }}
                        >
                          <div style={{ fontSize: '10.5px', color: '#fbbf24', fontWeight: 'bold' }}>
                            Passive: {sc.passiveName}
                          </div>
                          <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '2px' }}>
                            {sc.passiveDesc}
                          </div>
                        </div>

                        {/* Unlocks Timeline */}
                        <div>
                          <div style={{ fontSize: '10px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '6px' }}>
                            Subclass Ability Roadmap
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {Object.entries(sc.unlocksByLevel).map(([lvl, un]) => (
                              <div
                                key={lvl}
                                style={{
                                  fontSize: '10.5px',
                                  color: Number(lvl) <= nextLevel ? '#2ecc71' : '#64748b',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                }}
                              >
                                <span style={{ fontWeight: 'bold' }}>Lvl {lvl}:</span>
                                <span>{un.title}</span>
                                {Number(lvl) === nextLevel && (
                                  <span style={{ fontSize: '9px', background: 'rgba(46, 204, 113, 0.2)', color: '#2ecc71', padding: '1px 5px', borderRadius: '3px' }}>
                                    Unlocked Now
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedSubclassId(sc.id)
                          soundFX.playClick()
                        }}
                        className="fantasy-button"
                        style={{
                          marginTop: '16px',
                          padding: '6px',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          borderColor: isSelected ? 'var(--border-gold)' : undefined,
                        }}
                      >
                        {isSelected ? '✓ Specialization Chosen' : `Select ${sc.name}`}
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* TAB 2: GROWTH (ATTRIBUTES OR FEATS) */}
          {activeTab === 'growth' && (
            <div>
              {/* Growth Mode Selector */}
              <div
                style={{
                  display: 'flex',
                  gap: '10px',
                  background: 'rgba(0,0,0,0.4)',
                  padding: '6px',
                  borderRadius: '6px',
                  border: '1px solid rgba(255,255,255,0.1)',
                  marginBottom: '18px',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setGrowthType('asi')
                    soundFX.playClick()
                  }}
                  className="fantasy-button"
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    background: growthType === 'asi' ? 'rgba(212, 175, 55, 0.25)' : 'none',
                    borderColor: growthType === 'asi' ? 'var(--border-gold-bright)' : 'transparent',
                    color: growthType === 'asi' ? '#fbbf24' : '#94a3b8',
                  }}
                >
                  💪 Attribute Score Improvement (+2 Points)
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setGrowthType('feat')
                    soundFX.playClick()
                  }}
                  className="fantasy-button"
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    background: growthType === 'feat' ? 'rgba(212, 175, 55, 0.25)' : 'none',
                    borderColor: growthType === 'feat' ? 'var(--border-gold-bright)' : 'transparent',
                    color: growthType === 'feat' ? '#fbbf24' : '#94a3b8',
                  }}
                >
                  🌟 Choose an Epic Feat (Perk)
                </button>
              </div>

              {/* ASI Mode */}
              {growthType === 'asi' && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <div style={{ fontSize: '12px', color: '#cbd5e1' }}>
                      Distribute <strong>+2 Attribute Points</strong> to augment your hero's core statistics.
                    </div>
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 'bold',
                        color: pointsRemaining > 0 ? '#2ecc71' : 'var(--text-muted)',
                        background: 'rgba(0,0,0,0.4)',
                        padding: '4px 10px',
                        borderRadius: '4px',
                        border: '1px solid rgba(255,255,255,0.1)',
                      }}
                    >
                      Points Available:{' '}
                      <span style={{ fontSize: '14px', color: pointsRemaining > 0 ? '#2ecc71' : '#94a3b8' }}>
                        {pointsRemaining}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', width: '100%', boxSizing: 'border-box' }}>
                    {ATTRIBUTES.map((attr: Attribute) => {
                      const info = ATTRIBUTE_LABELS[attr]
                      const baseVal = entity.attributes[attr]
                      const boostVal = boosts[attr]
                      const finalVal = baseVal + boostVal
                      const mod = attrMod(finalVal)

                      return (
                        <div
                          key={attr}
                          style={{
                            background: boostVal > 0 ? 'rgba(212, 175, 55, 0.14)' : 'rgba(0, 0, 0, 0.35)',
                            border: boostVal > 0 ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255, 255, 255, 0.08)',
                            borderRadius: '6px',
                            padding: '9px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            minWidth: 0,
                            boxSizing: 'border-box',
                            boxShadow: boostVal > 0 ? '0 0 12px rgba(212, 175, 55, 0.2)' : 'none',
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontSize: '15px', flexShrink: 0 }}>{info.icon}</span>
                              <span style={{ fontWeight: 'bold', fontSize: '13px', color: '#fff', whiteSpace: 'nowrap' }}>{info.name}</span>
                            </div>
                            <div
                              style={{
                                fontSize: '10px',
                                color: 'var(--text-muted)',
                                lineHeight: '1.25',
                                whiteSpace: 'normal',
                                overflow: 'hidden',
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                              }}
                              title={info.desc}
                            >
                              {info.desc}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            <div style={{ textAlign: 'right', minWidth: '42px', flexShrink: 0 }}>
                              <span
                                style={{
                                  fontWeight: 'bold',
                                  fontSize: '15px',
                                  color: boostVal > 0 ? '#2ecc71' : '#fff',
                                }}
                              >
                                {finalVal}
                              </span>
                              <span style={{ fontSize: '10px', color: '#94a3b8', marginLeft: '3px' }}>
                                ({signed(mod)})
                              </span>
                            </div>

                            <button
                              type="button"
                              disabled={boostVal <= 0}
                              onClick={() => handleRemovePoint(attr)}
                              className="fantasy-button"
                              style={{
                                width: '28px',
                                height: '28px',
                                padding: 0,
                                fontSize: '14px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                opacity: boostVal <= 0 ? 0.3 : 1,
                                flexShrink: 0,
                                borderRadius: '4px',
                              }}
                            >
                              -
                            </button>

                            <button
                              type="button"
                              disabled={pointsRemaining <= 0}
                              onClick={() => handleAddPoint(attr)}
                              className="fantasy-button"
                              style={{
                                width: '28px',
                                height: '28px',
                                padding: 0,
                                fontSize: '14px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                opacity: pointsRemaining <= 0 ? 0.3 : 1,
                                borderColor: pointsRemaining > 0 ? 'var(--border-gold)' : undefined,
                                flexShrink: 0,
                                borderRadius: '4px',
                              }}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Feat Selection Mode */}
              {growthType === 'feat' && (
                <div>
                  <div style={{ fontSize: '12px', color: '#cbd5e1', marginBottom: '12px' }}>
                    Select one specialized tactical <strong>Feat</strong> to grant unique combat advantages.
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', maxHeight: '380px', overflowY: 'auto', overflowX: 'hidden', paddingRight: '4px', width: '100%', boxSizing: 'border-box' }}>
                    {availableFeats.map((feat) => {
                      const isSelected = selectedFeatId === feat.id
                      return (
                        <div
                          key={feat.id}
                          onClick={() => {
                            setSelectedFeatId(feat.id)
                            soundFX.playClick()
                          }}
                          className="fantasy-panel"
                          style={{
                            padding: '10px 12px',
                            cursor: 'pointer',
                            borderColor: isSelected ? 'var(--border-gold-bright)' : 'rgba(255,255,255,0.08)',
                            background: isSelected ? 'rgba(212, 175, 55, 0.15)' : 'rgba(0,0,0,0.3)',
                            boxShadow: isSelected ? '0 0 14px rgba(212, 175, 55, 0.3)' : 'none',
                            transition: 'all 0.15s ease',
                            minWidth: 0,
                            boxSizing: 'border-box',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                              <span style={{ fontSize: '16px', flexShrink: 0 }}>{feat.icon}</span>
                              <span
                                style={{
                                  fontWeight: 'bold',
                                  fontSize: '13px',
                                  color: isSelected ? '#fbbf24' : '#fff',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                                title={feat.name}
                              >
                                {feat.name}
                              </span>
                            </div>
                            <span
                              style={{
                                fontSize: '9px',
                                fontWeight: 'bold',
                                color: '#2ecc71',
                                background: 'rgba(46, 204, 113, 0.15)',
                                padding: '1px 5px',
                                borderRadius: '3px',
                                flexShrink: 0,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {feat.effectSummary}
                            </span>
                          </div>

                          <div
                            style={{
                              fontSize: '10.5px',
                              color: '#94a3b8',
                              marginTop: '6px',
                              lineHeight: '1.35',
                              wordBreak: 'break-word',
                            }}
                          >
                            {feat.description}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: NEW ABILITIES */}
          {activeTab === 'abilities' && (
            <div>
              <div style={{ marginBottom: '14px' }}>
                <h3 style={{ margin: 0, color: 'var(--text-gold)', fontSize: '15px', textTransform: 'uppercase', letterSpacing: '1px' }}>
                  Newly Unlocked Powers & Spells
                </h3>
                <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '4px' }}>
                  At Level {nextLevel}, your hero masters new tactical actions to deploy during combat encounters.
                </div>
              </div>

              {unlockedAbility ? (
                <div
                  style={{
                    background: 'rgba(0, 0, 0, 0.45)',
                    border: '1.5px solid var(--border-gold)',
                    borderRadius: '8px',
                    padding: '16px',
                    display: 'flex',
                    gap: '16px',
                    alignItems: 'flex-start',
                    boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
                  }}
                >
                  <div
                    style={{
                      fontSize: '32px',
                      width: '54px',
                      height: '54px',
                      borderRadius: '8px',
                      background: 'rgba(212, 175, 55, 0.15)',
                      border: '1px solid rgba(212, 175, 55, 0.4)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {unlockedAbility.icon}
                  </div>

                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontWeight: 'bold', fontSize: '16px', color: '#fbbf24' }}>
                        {unlockedAbility.name}
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <span
                          style={{
                            fontSize: '9.5px',
                            background: unlockedAbility.cost === 'action' ? 'rgba(239, 68, 68, 0.25)' : 'rgba(245, 158, 11, 0.25)',
                            color: unlockedAbility.cost === 'action' ? '#fca5a5' : '#fde047',
                            padding: '2px 8px',
                            borderRadius: '3px',
                            fontWeight: 'bold',
                            textTransform: 'uppercase',
                          }}
                        >
                          {unlockedAbility.cost}
                        </span>
                        {unlockedAbility.range ? (
                          <span
                            style={{
                              fontSize: '9.5px',
                              background: 'rgba(59, 130, 246, 0.25)',
                              color: '#93c5fd',
                              padding: '2px 8px',
                              borderRadius: '3px',
                              fontWeight: 'bold',
                            }}
                          >
                            {unlockedAbility.range * 5}ft Range
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div style={{ fontSize: '12px', color: '#cbd5e1', marginTop: '6px', lineHeight: '1.45' }}>
                      {unlockedAbility.description}
                    </div>

                    {unlockedAbility.dice && (
                      <div style={{ fontSize: '11.5px', color: '#60a5fa', marginTop: '8px', fontWeight: 'bold' }}>
                        Damage / Formula: {unlockedAbility.dice} + {unlockedAbility.attribute.toUpperCase()}{' '}
                        {unlockedAbility.damageType ? `(${unlockedAbility.damageType})` : ''}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontStyle: 'italic' }}>
                  No automatic base ability at this level. Check the Subclass tab to review your specialization tree!
                </div>
              )}
            </div>
          )}

          {/* TAB 4: CHARACTER SHEET DIFF */}
          {activeTab === 'overview' && (
            <div>
              <div style={{ marginBottom: '14px' }}>
                <h3 style={{ margin: 0, color: 'var(--text-gold)', fontSize: '15px', textTransform: 'uppercase', letterSpacing: '1px' }}>
                  Character Progression Preview
                </h3>
                <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '4px' }}>
                  Review all statistics, hit points, and enhancements that will apply upon accepting this level-up.
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', width: '100%', boxSizing: 'border-box' }}>
                <div
                  style={{
                    background: 'rgba(0,0,0,0.3)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '6px',
                    padding: '12px',
                    minWidth: 0,
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                    Current State (Level {currentLevel})
                  </div>
                  <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#cbd5e1' }}>
                    <div><strong>Max HP:</strong> {entity.maxHp} HP</div>
                    <div><strong>Defense:</strong> {entity.defense} DEF</div>
                    <div><strong>Speed:</strong> {entity.speed * 5}ft ({entity.speed} cells)</div>
                    <div><strong>Specialization:</strong> {entity.subclassName || 'None'}</div>
                    <div><strong>Active Feats:</strong> {entity.feats?.length ? entity.feats.join(', ') : 'None'}</div>
                  </div>
                </div>

                <div
                  style={{
                    background: 'rgba(46, 204, 113, 0.08)',
                    border: '1.5px solid rgba(46, 204, 113, 0.35)',
                    borderRadius: '6px',
                    padding: '12px',
                    minWidth: 0,
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ fontSize: '11px', color: '#2ecc71', textTransform: 'uppercase', fontWeight: 'bold' }}>
                    Level {nextLevel} Upgrade Preview
                  </div>
                  <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#fff' }}>
                    <div>
                      <strong>Max HP:</strong> {previewMaxHp} HP{' '}
                      <span style={{ color: '#2ecc71', fontWeight: 'bold' }}>(+{hpGain} Restored to Full)</span>
                    </div>
                    <div>
                      <strong>Defense:</strong> {previewDefense} DEF{' '}
                      {previewDefense > entity.defense && <span style={{ color: '#2ecc71', fontWeight: 'bold' }}>(+1)</span>}
                    </div>
                    <div>
                      <strong>Speed:</strong> {previewSpeed * 5}ft{' '}
                      {previewSpeed > entity.speed && <span style={{ color: '#2ecc71', fontWeight: 'bold' }}>(+{ (previewSpeed - entity.speed) * 5 }ft)</span>}
                    </div>
                    <div>
                      <strong>Specialization:</strong>{' '}
                      <span style={{ color: '#fbbf24', fontWeight: 'bold' }}>
                        {activeSubclass?.name || entity.subclassName || 'Adventurer'}
                      </span>
                    </div>
                    <div>
                      <strong>Growth Chosen:</strong>{' '}
                      {growthType === 'asi' ? '+2 Attribute Points' : `Feat: ${FEATS[selectedFeatId || '']?.name}`}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Action Confirmation Footer */}
        <div
          style={{
            padding: '14px 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderTop: '1px solid rgba(255, 255, 255, 0.1)',
            background: 'rgba(10, 12, 18, 0.98)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#94a3b8' }}>
            💡 All abilities and resources replenish to full on level-up.
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              className="fantasy-button"
              style={{ padding: '8px 18px', fontSize: '12px' }}
            >
              Decide Later
            </button>

            <button
              type="button"
              onClick={handleConfirm}
              className="fantasy-button gold-glow"
              style={{
                padding: '10px 24px',
                fontSize: '13px',
                fontWeight: 'bold',
                background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.45) 0%, rgba(184, 134, 11, 0.65) 100%)',
                borderColor: 'var(--border-gold-bright)',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              ⭐ Accept Level {nextLevel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
