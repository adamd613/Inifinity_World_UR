import React, { useState } from 'react'
import type { GameState, Entity } from '../../shared/types'
import { soundFX } from '../audio/SoundFX'
import { CharacterFacePortrait } from './CharacterFacePortrait'

interface CampModalProps {
  isOpen: boolean
  onClose: () => void
  gameState: GameState
  onTakeLongRest: () => void
  onTalkToCompanion: (companion: Entity, topic: string) => void
  isLoading?: boolean
}

export const CampModal: React.FC<CampModalProps> = ({
  isOpen,
  onClose,
  gameState,
  onTakeLongRest,
  onTalkToCompanion,
  isLoading = false,
}) => {
  const [selectedCompanionId, setSelectedCompanionId] = useState<string | null>(null)
  const [customDialogue, setCustomDialogue] = useState('')
  const [restNarrative, setRestNarrative] = useState<string | null>(null)

  if (!isOpen) return null

  const partyMembers = (gameState.partyIds || [])
    .map((id) => gameState.entities[id])
    .filter(Boolean)

  const selectedCompanion = selectedCompanionId
    ? gameState.entities[selectedCompanionId]
    : partyMembers.find((p) => !p.isPlayer) || partyMembers[0]

  const handleRestClick = () => {
    soundFX.playLevelUp()
    onTakeLongRest()
    setRestNarrative(
      `🌙 The embers crackle softly as the camp settles into deep silence. The party sets watches under the star-strewn sky. Wounds are tended, weapons honed, and minds cleared.\n\nAll HP, spell slots, and class abilities are fully restored!`
    )
  }

  const handleCompanionTopic = (topic: string) => {
    if (!selectedCompanion) return
    soundFX.playClick()
    onTalkToCompanion(selectedCompanion, topic)
  }

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!customDialogue.trim() || !selectedCompanion) return
    soundFX.playClick()
    onTalkToCompanion(selectedCompanion, customDialogue.trim())
    setCustomDialogue('')
  }

  return (
    <div
      className="fantasy-modal-backdrop"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        background: 'rgba(0, 0, 0, 0.85)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 250,
        padding: '16px',
        boxSizing: 'border-box',
      }}
      onClick={onClose}
    >
      <div
        className="fantasy-modal"
        style={{
          maxWidth: '900px',
          width: '95%',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'linear-gradient(180deg, rgba(20, 15, 12, 0.98) 0%, rgba(10, 8, 8, 0.99) 100%)',
          border: '1.5px solid #f59e0b',
          boxShadow: '0 16px 45px rgba(0, 0, 0, 0.9), 0 0 30px rgba(245, 158, 11, 0.25)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '16px 22px',
            borderBottom: '1px solid rgba(245, 158, 11, 0.3)',
            background: 'linear-gradient(90deg, rgba(40, 20, 10, 0.6) 0%, rgba(15, 10, 8, 0.8) 100%)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '28px' }}>⛺</span>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-title)',
                  fontSize: '20px',
                  color: '#fef3c7',
                  letterSpacing: '1px',
                }}
              >
                THE CAMPFIRE HAVEN
              </h2>
              <div style={{ fontSize: '11px', color: '#fed7aa' }}>
                Safe Sanctuary • Companion Conversations • Full Long Rest
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
            style={{
              background: 'none',
              border: 'none',
              color: '#fde68a',
              fontSize: '22px',
              cursor: 'pointer',
              padding: '4px 8px',
            }}
          >
            ✕
          </button>
        </div>

        {/* Content Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Top Banner: Roaring Campfire & Long Rest Button */}
          <div
            style={{
              padding: '16px 20px',
              borderRadius: '8px',
              background: 'radial-gradient(ellipse at center, rgba(245, 158, 11, 0.25) 0%, rgba(20, 12, 8, 0.9) 70%)',
              border: '1.5px solid rgba(245, 158, 11, 0.45)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              boxShadow: '0 0 25px rgba(245, 158, 11, 0.15)',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div
                style={{
                  fontSize: '36px',
                  filter: 'drop-shadow(0 0 12px #f59e0b)',
                  animation: 'pulse 2s infinite',
                }}
              >
                🔥
              </div>
              <div>
                <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#fef3c7' }}>
                  Campfire is Kindled
                </div>
                <div style={{ fontSize: '11.5px', color: '#fde68a', maxWidth: '440px', lineHeight: '1.4' }}>
                  Rest your boots, speak with companions about your campaign journey, or call it a night with a Long Rest to restore all health and abilities.
                </div>
              </div>
            </div>

            <button
              onClick={handleRestClick}
              disabled={isLoading}
              className="fantasy-button"
              style={{
                padding: '10px 20px',
                fontSize: '13px',
                fontWeight: 'bold',
                borderColor: '#fbbf24',
                color: '#fff',
                background: 'linear-gradient(180deg, #d97706 0%, #92400e 100%)',
                boxShadow: '0 0 15px rgba(245, 158, 11, 0.4)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <span>🌙</span>
              <span>Take Long Rest (8h)</span>
            </button>
          </div>

          {/* Rest Narrative Alert if rested */}
          {restNarrative && (
            <div
              style={{
                padding: '12px 16px',
                background: 'rgba(34, 197, 94, 0.15)',
                border: '1px solid #22c55e',
                borderRadius: '6px',
                color: '#bbf7d0',
                fontSize: '12px',
                lineHeight: '1.5',
                whiteSpace: 'pre-wrap',
              }}
            >
              {restNarrative}
            </div>
          )}

          {/* Main Camp Area: Companion Gathering */}
          <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: '16px' }}>
            {/* Left: Companion Selection Column */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '11px', color: '#fcd34d', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                👥 Party at the Fire ({partyMembers.length})
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {partyMembers.map((member) => {
                  const isSelected = selectedCompanion?.id === member.id
                  const isDead = member.hp <= 0

                  return (
                    <div
                      key={member.id}
                      onClick={() => {
                        soundFX.playClick()
                        setSelectedCompanionId(member.id)
                      }}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        background: isSelected
                          ? 'rgba(245, 158, 11, 0.2)'
                          : 'rgba(30, 20, 15, 0.6)',
                        border: isSelected
                          ? '1.5px solid #f59e0b'
                          : '1px solid rgba(255, 255, 255, 0.1)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <CharacterFacePortrait
                        entity={member}
                        size={40}
                      />

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '12px', fontWeight: 'bold', color: isSelected ? '#fef3c7' : '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {member.name}
                          </span>
                          {member.isPlayer && (
                            <span style={{ fontSize: '9px', background: '#3b82f6', color: '#fff', padding: '0 4px', borderRadius: '2px' }}>
                              YOU
                            </span>
                          )}
                        </div>

                        <div style={{ fontSize: '10px', color: '#fed7aa', textTransform: 'capitalize' }}>
                          {member.raceName || member.race || 'Human'} {member.archetype} (Lvl {member.level})
                        </div>

                        {/* HP Bar */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                          <div style={{ flex: 1, height: '4px', background: '#334155', borderRadius: '2px', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${Math.min(100, Math.max(0, (member.hp / member.maxHp) * 100))}%`,
                                height: '100%',
                                background: member.hp > member.maxHp * 0.5 ? '#22c55e' : member.hp > 0 ? '#f59e0b' : '#ef4444',
                              }}
                            />
                          </div>
                          <span style={{ fontSize: '9px', color: isDead ? '#f87171' : '#cbd5e1' }}>
                            {member.hp}/{member.maxHp} HP
                          </span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Right: Selected Companion Dialogue & Banter */}
            {selectedCompanion && (
              <div
                style={{
                  padding: '16px',
                  borderRadius: '8px',
                  background: 'rgba(25, 18, 14, 0.95)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', borderBottom: '1px solid rgba(245, 158, 11, 0.2)', paddingBottom: '12px' }}>
                  <CharacterFacePortrait
                    entity={selectedCompanion}
                    size={52}
                  />

                  <div>
                    <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#fef3c7' }}>
                      Speaking with {selectedCompanion.name}
                    </div>
                    <div style={{ fontSize: '11px', color: '#fed7aa' }}>
                      {selectedCompanion.subclassName ? `${selectedCompanion.subclassName} ` : ''}
                      {selectedCompanion.archetype} • {selectedCompanion.bio || 'A loyal traveling companion.'}
                    </div>
                  </div>
                </div>

                {/* Companion Dialogue Sparks */}
                <div style={{ fontSize: '11px', color: '#fde68a', fontWeight: 'bold' }}>
                  Ask or Discuss:
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {[
                    `"What are your thoughts on our quest so far?"`,
                    `"Tell me about your background and how you learned your combat arts."`,
                    `"How are you holding up after our recent battles?"`,
                    `"Let's review our tactical coordination for the next chamber."`,
                  ].map((topic) => (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => handleCompanionTopic(topic)}
                      disabled={isLoading}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '5px',
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: '1px solid rgba(245, 158, 11, 0.25)',
                        color: '#fff',
                        fontSize: '11.5px',
                        textAlign: 'left',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'rgba(245, 158, 11, 0.15)'
                        e.currentTarget.style.borderColor = '#fbbf24'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'rgba(255, 255, 255, 0.04)'
                        e.currentTarget.style.borderColor = 'rgba(245, 158, 11, 0.25)'
                      }}
                    >
                      💬 {topic}
                    </button>
                  ))}
                </div>

                {/* Freeform Dialogue Input */}
                <form onSubmit={handleCustomSubmit} style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                  <input
                    type="text"
                    value={customDialogue}
                    onChange={(e) => setCustomDialogue(e.target.value)}
                    placeholder={`Say anything to ${selectedCompanion.name.split(' ')[0]}...`}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '5px',
                      background: 'rgba(0, 0, 0, 0.6)',
                      border: '1px solid rgba(245, 158, 11, 0.4)',
                      color: '#fff',
                      fontSize: '12px',
                      outline: 'none',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={!customDialogue.trim() || isLoading}
                    className="fantasy-button"
                    style={{
                      padding: '8px 14px',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      borderColor: '#f59e0b',
                      color: '#fff',
                      background: 'linear-gradient(180deg, #b45309 0%, #78350f 100%)',
                      cursor: !customDialogue.trim() ? 'not-allowed' : 'pointer',
                      opacity: !customDialogue.trim() ? 0.5 : 1,
                    }}
                  >
                    Speak
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 22px',
            borderTop: '1px solid rgba(255, 255, 255, 0.1)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'rgba(12, 10, 8, 0.95)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#fed7aa' }}>
            Tip: Taking a Long Rest at camp recharges all spell slots and short/long rest class abilities.
          </div>
          <button
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
            className="fantasy-button"
            style={{ padding: '7px 20px', fontSize: '12px', fontWeight: 'bold' }}
          >
            Leave Camp & Return
          </button>
        </div>
      </div>
    </div>
  )
}
