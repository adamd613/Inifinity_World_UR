import React, { useState } from 'react'
import type { GameState, Entity } from '../../shared/types'
import { soundFX } from '../audio/SoundFX'
import { assessCombatEscape } from '../../shared/rules'
import { CharacterFacePortrait } from './CharacterFacePortrait'

interface FleeCombatModalProps {
  isOpen: boolean
  onClose: () => void
  gameState: GameState
  actor: Entity
  onConfirmFlee: (destination: 'previous_scene' | 'camp', destinationSceneId?: string) => void
  isLoading?: boolean
}

export const FleeCombatModal: React.FC<FleeCombatModalProps> = ({
  isOpen,
  onClose,
  gameState,
  actor,
  onConfirmFlee,
  isLoading = false,
}) => {
  if (!isOpen) return null

  const assessment = assessCombatEscape(gameState, actor.id)
  const defaultDest: 'previous_scene' | 'camp' = assessment.previousSceneName ? 'previous_scene' : 'camp'
  const [selectedDest, setSelectedDest] = useState<'previous_scene' | 'camp'>(defaultDest)

  const downedAllies = (gameState.partyIds || [])
    .map((id) => gameState.entities[id])
    .filter((e) => e && e.hp <= 0)

  const handleConfirm = () => {
    soundFX.playClick()
    onConfirmFlee(selectedDest, selectedDest === 'previous_scene' ? assessment.previousSceneId : undefined)
  }

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(5, 5, 8, 0.85)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
        animation: 'fadeIn 0.2s ease-out',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) {
          soundFX.playClick()
          onClose()
        }
      }}
    >
      <div
        className="fantasy-panel"
        style={{
          width: '100%',
          maxWidth: '520px',
          background: 'linear-gradient(180deg, #181216 0%, #0d0a0e 100%)',
          border: '1.5px solid rgba(220, 38, 38, 0.5)',
          borderRadius: '12px',
          padding: '24px',
          boxShadow: '0 0 35px rgba(220, 38, 38, 0.35), 0 10px 40px rgba(0, 0, 0, 0.9)',
          color: '#e2e8f0',
          position: 'relative',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '26px' }}>🏃💨</span>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#fca5a5', letterSpacing: '0.5px' }}>
                Tactical Combat Retreat
              </h2>
              <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                {assessment.livingFoes.length > 0
                  ? `Costs 1 Action • Agility Escape Check vs DC ${assessment.escapeDc}${assessment.escapeAdvantage === 'advantage' ? ' (Advantage)' : ''}`
                  : 'Break away cleanly and guide the fellowship to safety'}
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              fontSize: '18px',
              cursor: 'pointer',
              padding: '4px 8px',
            }}
            title="Cancel and stay in combat"
          >
            ✕
          </button>
        </div>

        {/* Initiating Hero */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'rgba(255,255,255,0.04)', padding: '10px 14px', borderRadius: '8px', marginBottom: '16px', border: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ width: '38px', height: '38px', borderRadius: '50%', overflow: 'hidden', border: '1.5px solid #d4af37', flexShrink: 0 }}>
            <CharacterFacePortrait entity={actor} size={38} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#fbbf24' }}>{actor.name}</div>
            <div style={{ fontSize: '11px', color: '#cbd5e1' }}>
              Level {actor.level || 1} {actor.role || 'Adventurer'} • HP {actor.hp}/{actor.maxHp}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: 0 }}>
            {!assessment.isActorsTurn ? (
              <div style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#fcd34d', border: '1px solid #f59e0b', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>
                ⏳ Not Your Turn
              </div>
            ) : !assessment.hasAction ? (
              <div style={{ background: 'rgba(239, 68, 68, 0.2)', color: '#fca5a5', border: '1px solid #ef4444', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>
                ⛔ No Action Left
              </div>
            ) : (
              <div style={{ background: 'rgba(16, 185, 129, 0.2)', color: '#6ee7b7', border: '1px solid #10b981', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>
                ⚡ Costs 1 Action
              </div>
            )}

            {assessment.livingFoes.length === 0 ? (
              <div style={{ background: 'rgba(34, 197, 94, 0.2)', color: '#86efac', border: '1px solid #22c55e', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>
                ✅ Uncontested
              </div>
            ) : assessment.isDisengaged ? (
              <div style={{ background: 'rgba(34, 197, 94, 0.2)', color: '#86efac', border: '1px solid #22c55e', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>
                🛡️ Disengaged (Adv.)
              </div>
            ) : assessment.adjacentFoes.length > 0 ? (
              <div style={{ background: 'rgba(239, 68, 68, 0.2)', color: '#fca5a5', border: '1px solid #ef4444', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>
                ⚔️ Melee Threatened ({assessment.adjacentFoes.length})
              </div>
            ) : (
              <div style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#fcd34d', border: '1px solid #f59e0b', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>
                ⚔️ In Combat ({assessment.livingFoes.length} {assessment.livingFoes.length === 1 ? 'Foe' : 'Foes'})
              </div>
            )}
          </div>
        </div>

        {/* Escape DC Requirement Card */}
        {assessment.livingFoes.length > 0 && (
          <div style={{ background: 'rgba(212, 175, 55, 0.1)', border: '1px solid rgba(212, 175, 55, 0.35)', borderRadius: '8px', padding: '10px 14px', marginBottom: '12px', fontSize: '12px', color: '#fde68a' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 'bold' }}>
              <span>🎲 Retreat Check: Agility Save / Check</span>
              <span style={{ background: 'rgba(212, 175, 55, 0.22)', border: '1px solid #d4af37', borderRadius: '4px', padding: '2px 8px', color: '#fff', fontSize: '11.5px' }}>
                DC {assessment.escapeDc}{assessment.escapeAdvantage === 'advantage' ? ' • ADV' : ''}
              </span>
            </div>
            <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '4px' }}>
              {assessment.dcBreakdown.join(' • ')}
            </div>
          </div>
        )}

        {/* Tactical Engagement Warning / Status */}
        {!assessment.isActorsTurn ? (
          <div style={{ background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.45)', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '12px', color: '#fca5a5' }}>
            ⏳ <strong>Not Active Turn:</strong> Wait for {actor.name}&apos;s turn in initiative before attempting a Tactical Retreat.
          </div>
        ) : !assessment.hasAction ? (
          <div style={{ background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.45)', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '12px', color: '#fca5a5' }}>
            ⛔ <strong>Action Already Spent:</strong> Retreating requires <strong>1 Action</strong>. End your turn or switch to a party member who still has their Action available.
          </div>
        ) : assessment.livingFoes.length === 0 ? (
          <div style={{ background: 'rgba(34, 197, 94, 0.12)', border: '1px solid rgba(34, 197, 94, 0.35)', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '12px', color: '#86efac' }}>
            ✅ <strong>Uncontested:</strong> No living enemies remain to block your withdrawal.
          </div>
        ) : assessment.isDisengaged ? (
          <div style={{ background: 'rgba(34, 197, 94, 0.12)', border: '1px solid rgba(34, 197, 94, 0.35)', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '12px', color: '#86efac', lineHeight: 1.45 }}>
            🛡️ <strong>Disengaged Breakaway:</strong> {actor.name} avoids all melee Opportunity Attacks and rolls the <strong>DC {assessment.escapeDc}</strong> Agility Escape Check with <strong>Advantage</strong> (costs 1 Action).
          </div>
        ) : assessment.adjacentFoes.length > 0 ? (
          <div style={{ background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.45)', borderRadius: '8px', padding: '12px 14px', marginBottom: '16px', fontSize: '12px', color: '#fca5a5', lineHeight: 1.45 }}>
            ⚠️ <strong>Locked in Melee:</strong> {actor.name} is engaged with <strong>{assessment.adjacentFoes.map((f) => f.name).join(', ')}</strong>! Attempting retreat costs <strong>1 Action</strong>, provokes enemy <strong>Opportunity Attacks</strong>{assessment.standingOnExit ? ' (bypassed on exit threshold)' : ''}, and requires beating <strong>DC {assessment.escapeDc}</strong> Agility.
            <div style={{ fontSize: '11px', color: '#f87171', marginTop: '6px' }}>
              💡 <em>Tip: Disengage first to negate Opportunity Attacks, remove melee penalty (-2 DC), and gain Advantage!</em>
            </div>
          </div>
        ) : (
          <div style={{ background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.4)', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '12px', color: '#fde68a', lineHeight: 1.45 }}>
            ⚠️ <strong>Hostiles Pursuing ({assessment.livingFoes.length}):</strong> You are in active combat{assessment.closestFoeDistance !== null ? ` (nearest foe ${assessment.closestFoeDistance} tiles away)` : ''}. No foe is in immediate melee reach for Opportunity Attacks, but breaking free costs <strong>1 Action</strong> and requires a <strong>DC {assessment.escapeDc}</strong> Agility Escape Check.
          </div>
        )}

        {/* Downed Allies Notice */}
        {downedAllies.length > 0 && (
          <div style={{ background: 'rgba(234, 179, 8, 0.12)', border: '1px solid rgba(234, 179, 8, 0.35)', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '11.5px', color: '#fef08a' }}>
            🤝 <strong>Fallen Comrades:</strong> {downedAllies.map((a) => a.name).join(', ')} will be carried to safety by their companions and stabilized at 1 HP.
          </div>
        )}

        {/* Destination Selection */}
        <div style={{ marginBottom: '20px' }}>
          <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#cbd5e1', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Select Retreat Destination
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {assessment.previousSceneName && (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: selectedDest === 'previous_scene' ? 'rgba(212, 175, 55, 0.18)' : 'rgba(255, 255, 255, 0.04)',
                  border: `1.5px solid ${selectedDest === 'previous_scene' ? '#d4af37' : 'rgba(255, 255, 255, 0.1)'}`,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <input
                  type="radio"
                  name="retreatDestination"
                  checked={selectedDest === 'previous_scene'}
                  onChange={() => setSelectedDest('previous_scene')}
                  style={{ accentColor: '#d4af37' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '13px', fontWeight: 'bold', color: selectedDest === 'previous_scene' ? '#fbbf24' : '#e2e8f0' }}>
                    🚪 Fall Back to {assessment.previousSceneName}
                  </div>
                  <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                    Retreat through the entrance corridor into the previously cleared area
                  </div>
                </div>
              </label>
            )}

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 14px',
                borderRadius: '8px',
                background: selectedDest === 'camp' ? 'rgba(212, 175, 55, 0.18)' : 'rgba(255, 255, 255, 0.04)',
                border: `1.5px solid ${selectedDest === 'camp' ? '#d4af37' : 'rgba(255, 255, 255, 0.1)'}`,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <input
                type="radio"
                name="retreatDestination"
                checked={selectedDest === 'camp'}
                onChange={() => setSelectedDest('camp')}
                style={{ accentColor: '#d4af37' }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '13px', fontWeight: 'bold', color: selectedDest === 'camp' ? '#fbbf24' : '#e2e8f0' }}>
                  ⛺ Flee to Camp Sanctuary
                </div>
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                  Retreat all the way to Camp Haven to rest, tend wounds, and regroup with companions
                </div>
              </div>
            </label>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
          <button
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
            disabled={isLoading}
            className="fantasy-button"
            style={{
              padding: '8px 16px',
              fontSize: '12px',
              color: '#94a3b8',
              borderColor: 'rgba(255,255,255,0.2)',
            }}
          >
            ⚔️ Stay and Fight
          </button>
          <button
            onClick={handleConfirm}
            disabled={isLoading || !assessment.canFlee}
            className="fantasy-button"
            style={{
              padding: '8px 20px',
              fontSize: '12.5px',
              fontWeight: 'bold',
              background: !assessment.canFlee
                ? 'rgba(71, 85, 105, 0.45)'
                : 'linear-gradient(180deg, #dc2626 0%, #991b1b 100%)',
              borderColor: !assessment.canFlee ? 'rgba(148, 163, 184, 0.35)' : '#ef4444',
              color: !assessment.canFlee ? '#94a3b8' : '#fff',
              boxShadow: !assessment.canFlee ? 'none' : '0 0 15px rgba(220, 38, 38, 0.5)',
              cursor: isLoading || !assessment.canFlee ? 'not-allowed' : 'pointer',
            }}
          >
            {isLoading
              ? 'Retreating...'
              : !assessment.isActorsTurn
              ? '⏳ Wait for Your Turn'
              : !assessment.hasAction
              ? '⛔ No Action Remaining'
              : assessment.livingFoes.length > 0
              ? `🎲 Attempt Retreat (1 Action • DC ${assessment.escapeDc})`
              : '🏃💨 Confirm Tactical Retreat (1 Action)'}
          </button>
        </div>
      </div>
    </div>
  )
}

