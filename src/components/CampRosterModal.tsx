import React, { useState } from 'react'
import type { Entity, GameState } from '../../shared/types'
import { ARCHETYPES } from '../../shared/rules'
import { MAX_ACTIVE_PARTY, MAX_COMBINED_ROSTER } from '../../shared/recruitment'
import { getPartyMemberGroup, DEFAULT_PARTY_GROUP } from '../../shared/state'
import { CharacterFacePortrait } from './CharacterFacePortrait'
import { soundFX } from '../audio/SoundFX'

interface CampRosterModalProps {
  gameState: GameState
  onClose: () => void
  onSwapMembers: (benchId: string, activateId: string) => void
  onSendToCamp: (memberId: string) => void
  onBringToParty: (campId: string) => void
  onGoToCamp?: () => void
  onKickMember?: (memberId: string) => void
  onSetMemberGroup?: (memberId: string, group: string) => void
  onToggleGroupAll?: () => void
}

export const CampRosterModal: React.FC<CampRosterModalProps> = ({
  gameState,
  onClose,
  onSwapMembers,
  onSendToCamp,
  onBringToParty,
  onGoToCamp,
  onKickMember,
  onSetMemberGroup,
  onToggleGroupAll,
}) => {
  const [selectedBenchCandidate, setSelectedBenchCandidate] = useState<string | null>(null)
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null)

  const isAtCamp = Boolean(gameState.scene?.isCamp)

  const activeMembers: Entity[] = (gameState.partyIds || [])
    .map((id) => gameState.entities[id])
    .filter(Boolean)

  const campMembers: Entity[] = (gameState.campPartyIds || [])
    .map((id) => gameState.entities[id])
    .filter(Boolean)

  const totalCompanions = activeMembers.length + campMembers.length
  const canAddToParty = activeMembers.length < MAX_ACTIVE_PARTY

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(5, 7, 12, 0.85)',
        backdropFilter: 'blur(8px)',
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
      onClick={onClose}
    >
      <div
        className="fantasy-panel"
        style={{
          width: '880px',
          maxWidth: '95vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'linear-gradient(180deg, rgba(20, 24, 38, 0.98) 0%, rgba(12, 14, 22, 0.98) 100%)',
          border: '1.5px solid var(--border-gold)',
          borderRadius: '8px',
          boxShadow: '0 12px 40px rgba(0,0,0,0.8), 0 0 20px rgba(212, 175, 55, 0.2)',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid rgba(212, 175, 55, 0.3)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'rgba(212, 175, 55, 0.08)',
          }}
        >
          <div>
            <h3
              className="gold-title"
              style={{ margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}
            >
              <span>{isAtCamp ? '🏕️' : '👥'}</span>
              <span>{isAtCamp ? 'Camp Haven & Party Management' : 'Party & Companion Roster'}</span>
            </h3>
            <div style={{ fontSize: '12px', color: '#cbd5e1', marginTop: '4px' }}>
              Active Party: <strong style={{ color: '#fbbf24' }}>{activeMembers.length}/{MAX_ACTIVE_PARTY}</strong> • Camp Sanctuary: <strong style={{ color: '#38bdf8' }}>{campMembers.length}</strong> • Total Company: <strong style={{ color: totalCompanions >= MAX_COMBINED_ROSTER ? '#ef4444' : '#10b981' }}>{totalCompanions}/{MAX_COMBINED_ROSTER}</strong> • Mode: <strong style={{ color: isAtCamp ? '#38bdf8' : '#34d399' }}>{isAtCamp ? '⛺ At Camp (Swapping Enabled)' : '⚔️ Adventuring (Roster View)'}</strong>
            </div>
          </div>
          <button
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
            className="fantasy-button"
            style={{ padding: '6px 12px', fontSize: '13px' }}
          >
            ✕ Close
          </button>
        </div>

        {/* Body content */}
        <div style={{ padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Adventure Mode Banner */}
          {!isAtCamp && (
            <div
              style={{
                padding: '10px 14px',
                background: 'rgba(56, 189, 248, 0.08)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                borderRadius: '6px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                fontSize: '12px',
                color: '#cbd5e1',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '16px' }}>⚔️</span>
                <span>
                  <strong>Adventure Mode:</strong> Viewing party roster while exploring <em>{gameState.scene?.name || 'the realm'}</em>. Companion stats and equipment can be inspected freely. Travel to <strong>Camp Haven (⛺)</strong> to swap party members or adjust your active lineup.
                </span>
              </div>
              {onGoToCamp && !gameState.combat?.active && (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playClick()
                    onClose()
                    onGoToCamp()
                  }}
                  className="fantasy-button"
                  style={{
                    padding: '5px 12px',
                    fontSize: '11.5px',
                    color: '#38bdf8',
                    borderColor: '#38bdf8',
                    whiteSpace: 'nowrap',
                  }}
                  title="Travel to Camp Haven to rest and swap party members"
                >
                  ⛺ Go to Camp
                </button>
              )}
            </div>
          )}
          {/* Active Party Section */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '14px', color: '#fde047', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>⚔️</span>
                  <span>Active Traveling Party ({activeMembers.length}/{MAX_ACTIVE_PARTY})</span>
                </h4>
                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                  Assign party groups for exploration movement. Grouped members travel together; ungrouped members act solo.
                </div>
              </div>
              {onToggleGroupAll && (
                <button
                  type="button"
                  onClick={() => onToggleGroupAll()}
                  className="fantasy-button"
                  style={{
                    padding: '4px 10px',
                    fontSize: '11px',
                    color: '#38bdf8',
                    borderColor: 'rgba(56, 189, 248, 0.4)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                  title="Toggle Group All / Ungroup All (Shortcut: G)"
                >
                  <span>🔗</span>
                  <span>Toggle Group All (G)</span>
                </button>
              )}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))',
                gap: '12px',
              }}
            >
              {activeMembers.map((member) => {
                const isLeader = member.id === gameState.leaderId || member.isPlayer
                const arch = member.archetype ? ARCHETYPES[member.archetype] : undefined
                const isBenchCandidate = selectedBenchCandidate === member.id
                const currentGroup = getPartyMemberGroup(gameState, member.id)

                return (
                  <div
                    key={member.id}
                    style={{
                      background: isBenchCandidate
                        ? 'rgba(239, 68, 68, 0.15)'
                        : 'rgba(255, 255, 255, 0.04)',
                      border: isBenchCandidate
                        ? '1.5px solid #ef4444'
                        : isLeader
                        ? '1.5px solid rgba(251, 191, 36, 0.6)'
                        : '1px solid rgba(255, 255, 255, 0.1)',
                      borderRadius: '6px',
                      padding: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      position: 'relative',
                    }}
                  >
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      <div style={{ flexShrink: 0 }}>
                        <CharacterFacePortrait entity={member} size={52} />
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontWeight: 'bold', color: '#f8fafc', fontSize: '13.5px' }}>
                            {member.name}
                          </span>
                          {isLeader && (
                            <span
                              style={{
                                fontSize: '9px',
                                background: 'rgba(251, 191, 36, 0.2)',
                                color: '#fbbf24',
                                border: '1px solid rgba(251, 191, 36, 0.4)',
                                borderRadius: '3px',
                                padding: '1px 4px',
                              }}
                            >
                              LEADER
                            </span>
                          )}
                        </div>

                        <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>
                          Lvl {member.level} {member.subclassName || arch?.name || member.role || 'Hero'}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', fontSize: '11px' }}>
                          <span style={{ color: member.hp <= 5 ? '#ef4444' : '#10b981' }}>
                            HP: {member.hp}/{member.maxHp}
                          </span>
                          <span style={{ color: '#94a3b8' }}>•</span>
                          <span style={{ color: '#94a3b8' }}>DEF: {member.defense}</span>
                          <span style={{ color: '#94a3b8' }}>•</span>
                          <span style={{ color: '#94a3b8' }}>SPD: {member.speed}</span>
                        </div>
                      </div>

                      {/* Bench / Select to Swap Button */}
                      {!isLeader && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {isAtCamp ? (
                            <>
                              {activeMembers.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundFX.playClick()
                                    setSelectedBenchCandidate(isBenchCandidate ? null : member.id)
                                  }}
                                  className="fantasy-button"
                                  style={{
                                    padding: '4px 8px',
                                    fontSize: '11px',
                                    background: isBenchCandidate ? 'rgba(239, 68, 68, 0.3)' : undefined,
                                    borderColor: isBenchCandidate ? '#ef4444' : undefined,
                                    color: isBenchCandidate ? '#fca5a5' : '#e2e8f0',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title="Select this companion to swap with someone at camp"
                                >
                                  {isBenchCandidate ? '✕ Cancel' : '🔄 Swap'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  soundFX.playClick()
                                  onSendToCamp(member.id)
                                }}
                                className="fantasy-button"
                                style={{
                                  padding: '4px 8px',
                                  fontSize: '10.5px',
                                  color: '#94a3b8',
                                  whiteSpace: 'nowrap',
                                }}
                                title="Send to rest at camp"
                              >
                                🏕️ To Camp
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                soundFX.playClick()
                                if (onGoToCamp && !gameState.combat?.active) {
                                  onClose()
                                  onGoToCamp()
                                }
                              }}
                              className="fantasy-button"
                              style={{
                                padding: '4px 8px',
                                fontSize: '10px',
                                color: '#94a3b8',
                                borderColor: 'rgba(255, 255, 255, 0.15)',
                                whiteSpace: 'nowrap',
                              }}
                              title="Party members can be swapped at Camp Haven (Click to travel to camp)"
                            >
                              ⛺ Swap (At Camp)
                            </button>
                          )}

                          {onKickMember && (
                            confirmKickId === member.id ? (
                              <div style={{ display: 'flex', gap: '3px', marginTop: '2px' }}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundFX.playClick()
                                    onKickMember(member.id)
                                    setConfirmKickId(null)
                                  }}
                                  className="fantasy-button"
                                  style={{
                                    padding: '3px 6px',
                                    fontSize: '10px',
                                    background: '#ef4444',
                                    color: '#fff',
                                    borderColor: '#ef4444',
                                    fontWeight: 'bold',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title="Confirm kicking companion from party"
                                >
                                  Kick!
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmKickId(null)}
                                  className="fantasy-button"
                                  style={{ padding: '3px 6px', fontSize: '10px', color: '#94a3b8' }}
                                >
                                  ✕
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  soundFX.playClick()
                                  setConfirmKickId(member.id)
                                }}
                                className="fantasy-button"
                                style={{
                                  padding: '3px 8px',
                                  fontSize: '10px',
                                  color: '#f87171',
                                  borderColor: 'rgba(239, 68, 68, 0.35)',
                                  whiteSpace: 'nowrap',
                                }}
                                title={`Kick ${member.name} from the party`}
                              >
                                🚫 Kick
                              </button>
                            )
                          )}
                        </div>
                      )}
                    </div>

                    {/* Movement Group Assignment (BG3-style chaining) */}
                    <div
                      style={{
                        paddingTop: '8px',
                        borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        fontSize: '11px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ color: '#94a3b8' }}>Movement:</span>
                        <span
                          style={{
                            fontWeight: 'bold',
                            fontSize: '11px',
                            color: currentGroup === 'solo' ? '#94a3b8' : currentGroup === 'group2' ? '#34d399' : '#38bdf8',
                          }}
                        >
                          {currentGroup === 'solo' ? '⛓️‍💥 Solo' : currentGroup === 'group2' ? '🟢 Group 2' : '🔵 Group 1'}
                        </span>
                      </div>

                      {onSetMemberGroup && (
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={() => onSetMemberGroup(member.id, 'group1')}
                            className="fantasy-button"
                            style={{
                              padding: '2px 7px',
                              fontSize: '10px',
                              background: currentGroup === 'group1' ? 'rgba(56, 189, 248, 0.25)' : 'transparent',
                              borderColor: currentGroup === 'group1' ? '#38bdf8' : 'rgba(255, 255, 255, 0.15)',
                              color: currentGroup === 'group1' ? '#38bdf8' : '#64748b',
                              fontWeight: currentGroup === 'group1' ? 'bold' : 'normal',
                            }}
                            title="Assign to Group 1 (Main Party)"
                          >
                            🔵 Grp 1
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetMemberGroup(member.id, 'group2')}
                            className="fantasy-button"
                            style={{
                              padding: '2px 7px',
                              fontSize: '10px',
                              background: currentGroup === 'group2' ? 'rgba(52, 211, 153, 0.25)' : 'transparent',
                              borderColor: currentGroup === 'group2' ? '#34d399' : 'rgba(255, 255, 255, 0.15)',
                              color: currentGroup === 'group2' ? '#34d399' : '#64748b',
                              fontWeight: currentGroup === 'group2' ? 'bold' : 'normal',
                            }}
                            title="Assign to Group 2 (Scouting / Flanking Party)"
                          >
                            🟢 Grp 2
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetMemberGroup(member.id, 'solo')}
                            className="fantasy-button"
                            style={{
                              padding: '2px 7px',
                              fontSize: '10px',
                              background: currentGroup === 'solo' ? 'rgba(239, 68, 68, 0.2)' : 'transparent',
                              borderColor: currentGroup === 'solo' ? '#f87171' : 'rgba(255, 255, 255, 0.15)',
                              color: currentGroup === 'solo' ? '#f87171' : '#64748b',
                              fontWeight: currentGroup === 'solo' ? 'bold' : 'normal',
                            }}
                            title="Ungroup into Solo (Moves independently, does not follow or pull party)"
                          >
                            ⛓️‍💥 Solo
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}

              {/* Empty party slot indicators */}
              {Array.from({ length: MAX_ACTIVE_PARTY - activeMembers.length }).map((_, i) => (
                <div
                  key={`empty_${i}`}
                  style={{
                    border: '1.5px dashed rgba(255, 255, 255, 0.15)',
                    borderRadius: '6px',
                    padding: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#64748b',
                    fontSize: '12px',
                    gap: '6px',
                  }}
                >
                  <span>➕</span>
                  <span>Empty Active Slot ({activeMembers.length + i + 1}/4)</span>
                </div>
              ))}
            </div>
          </div>

          {/* Camp Sanctuary Companions Section */}
          <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.1)', paddingTop: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h4 style={{ margin: 0, fontSize: '14px', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>🏕️</span>
                <span>Camp Sanctuary Roster ({campMembers.length} Companions Resting)</span>
              </h4>
              {selectedBenchCandidate && (
                <span style={{ fontSize: '11.5px', color: '#f59e0b', fontWeight: 'bold' }}>
                  Select a camp companion below to swap into the active party!
                </span>
              )}
            </div>

            {campMembers.length === 0 ? (
              <div
                style={{
                  padding: '24px',
                  textAlign: 'center',
                  background: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  borderRadius: '6px',
                  color: '#94a3b8',
                  fontSize: '12.5px',
                }}
              >
                No companions are currently resting at camp. Talk to friendly wanderers, scouts, and mercenaries across the realm to recruit them into your company!
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))',
                  gap: '12px',
                }}
              >
                {campMembers.map((companion) => {
                  const arch = companion.archetype ? ARCHETYPES[companion.archetype] : undefined

                  return (
                    <div
                      key={companion.id}
                      style={{
                        background: 'rgba(56, 189, 248, 0.05)',
                        border: '1px solid rgba(56, 189, 248, 0.25)',
                        borderRadius: '6px',
                        padding: '12px',
                        display: 'flex',
                        gap: '12px',
                        alignItems: 'center',
                      }}
                    >
                      <div style={{ flexShrink: 0 }}>
                        <CharacterFacePortrait entity={companion} size={50} />
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ fontWeight: 'bold', color: '#f0fdf4', fontSize: '13px' }}>
                          {companion.name}
                        </span>
                        <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                          Lvl {companion.level} {companion.subclassName || arch?.name || companion.role || 'Companion'}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '3px', fontSize: '10.5px' }}>
                          <span style={{ color: '#10b981' }}>HP: {companion.hp}/{companion.maxHp}</span>
                          <span style={{ color: '#94a3b8' }}>•</span>
                          <span style={{ color: '#94a3b8' }}>DEF: {companion.defense}</span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {!isAtCamp ? (
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playClick()
                              if (onGoToCamp && !gameState.combat?.active) {
                                onClose()
                                onGoToCamp()
                              }
                            }}
                            className="fantasy-button"
                            style={{
                              padding: '5px 10px',
                              fontSize: '10.5px',
                              color: '#38bdf8',
                              borderColor: 'rgba(56, 189, 248, 0.4)',
                              whiteSpace: 'nowrap',
                            }}
                            title="Party members can be swapped at Camp Haven (Click to travel to camp)"
                          >
                            ⛺ Swap (At Camp)
                          </button>
                        ) : selectedBenchCandidate ? (
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playClick()
                              onSwapMembers(selectedBenchCandidate, companion.id)
                              setSelectedBenchCandidate(null)
                            }}
                            className="fantasy-button"
                            style={{
                              padding: '5px 10px',
                              fontSize: '11px',
                              background: 'rgba(34, 197, 94, 0.2)',
                              borderColor: '#22c55e',
                              color: '#86efac',
                            }}
                          >
                            ✓ Swap In
                          </button>
                        ) : canAddToParty ? (
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playClick()
                              onBringToParty(companion.id)
                            }}
                            className="fantasy-button"
                            style={{
                              padding: '5px 10px',
                              fontSize: '11px',
                              background: 'rgba(56, 189, 248, 0.2)',
                              borderColor: '#38bdf8',
                              color: '#bae6fd',
                            }}
                          >
                            ➕ Add to Party
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playClick()
                              // Pick first non-leader active member as default swap candidate
                              const defaultBench = activeMembers.find((m) => !m.isPlayer && m.id !== gameState.leaderId)
                              if (defaultBench) {
                                setSelectedBenchCandidate(defaultBench.id)
                              }
                            }}
                            className="fantasy-button"
                            style={{
                              padding: '4px 8px',
                              fontSize: '10.5px',
                              color: '#e2e8f0',
                            }}
                          >
                            🔄 Swap
                          </button>
                        )}

                        {onKickMember && (
                          confirmKickId === companion.id ? (
                            <div style={{ display: 'flex', gap: '3px', marginTop: '2px' }}>
                              <button
                                type="button"
                                onClick={() => {
                                  soundFX.playClick()
                                  onKickMember(companion.id)
                                  setConfirmKickId(null)
                                }}
                                className="fantasy-button"
                                style={{
                                  padding: '3px 6px',
                                  fontSize: '10px',
                                  background: '#ef4444',
                                  color: '#fff',
                                  borderColor: '#ef4444',
                                  fontWeight: 'bold',
                                  whiteSpace: 'nowrap',
                                }}
                                title="Confirm kicking companion from company"
                              >
                                Kick!
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmKickId(null)}
                                className="fantasy-button"
                                style={{ padding: '3px 6px', fontSize: '10px', color: '#94a3b8' }}
                              >
                                ✕
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                soundFX.playClick()
                                setConfirmKickId(companion.id)
                              }}
                              className="fantasy-button"
                              style={{
                                padding: '3px 8px',
                                fontSize: '10px',
                                color: '#f87171',
                                borderColor: 'rgba(239, 68, 68, 0.35)',
                                whiteSpace: 'nowrap',
                              }}
                              title={`Kick ${companion.name} from the company`}
                            >
                              🚫 Kick
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid rgba(255, 255, 255, 0.1)',
            background: 'rgba(0, 0, 0, 0.3)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '11.5px',
            color: '#94a3b8',
          }}
        >
          <span>
            💡 Total party capacity is capped at <strong>8 companions</strong> per adventure (4 active, 4 at camp).
          </span>
          <button
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
            className="fantasy-button"
            style={{ padding: '6px 14px', fontSize: '12px' }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

