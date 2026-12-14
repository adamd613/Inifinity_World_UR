import React from 'react'
import type { CombatState, Entity } from '../../shared/types'
import { soundFX } from '../audio/SoundFX'
import { CharacterFacePortrait } from './CharacterFacePortrait'
import { calculateEncounterRating } from '../../shared/combatRating'

interface InitiativeBarProps {
  combat: CombatState
  entities: Record<string, Entity>
  partyIds: string[]
  onEndTurn: () => void
  onToggleTurnBasedMode: () => void
  onSelectEntity: (id: string) => void
  onFleeCombat?: () => void
  selectedEntityId?: string | null
  activeBlock?: string[]
  enemiesRemaining?: number
  isProcessing?: boolean
}

export const InitiativeBar: React.FC<InitiativeBarProps> = ({
  combat,
  entities,
  partyIds,
  onEndTurn,
  onToggleTurnBasedMode,
  onSelectEntity,
  onFleeCombat,
  selectedEntityId,
  activeBlock = [],
  enemiesRemaining = 0,
  isProcessing = false,
}) => {
  const activeId = combat.active ? combat.order[combat.turnIndex] : undefined
  const activeEntity = selectedEntityId && activeBlock.includes(selectedEntityId)
    ? entities[selectedEntityId]
    : activeId
    ? entities[activeId]
    : undefined
  const isPartyActive = activeEntity?.faction === 'party'
  const isSharedTurn = combat.active && isPartyActive && activeBlock.length > 1

  const livingParty = partyIds.map((id) => entities[id]).filter((e) => e && e.hp > 0)
  const livingHostiles = Object.values(entities).filter(
    (e) => e.hp > 0 && (e.faction === 'enemy' || (e.faction === 'npc' && e.disposition === 'hostile'))
  )
  const encRating = calculateEncounterRating(
    livingParty.length > 0 ? livingParty : partyIds.map((id) => entities[id]).filter(Boolean),
    livingHostiles
  )

  return (
    <div
      className="fantasy-panel initiative-bar"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 10px',
        gap: '8px',
        height: '54px',
        maxHeight: '54px',
        maxWidth: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        overflowX: 'hidden',
        overflowY: 'hidden',
        flexWrap: 'nowrap',
        boxShadow: combat.active
          ? '0 0 20px rgba(192, 57, 43, 0.4), 0 4px 20px rgba(0,0,0,0.8)'
          : '0 4px 16px rgba(0,0,0,0.6)',
      }}
    >
      {/* Mode Tag & Status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, whiteSpace: 'nowrap' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '3px 8px',
            borderRadius: '4px',
            fontSize: '10.5px',
            fontWeight: 'bold',
            textTransform: 'uppercase',
            letterSpacing: '0.8px',
            background: combat.active ? 'rgba(231, 76, 60, 0.25)' : 'rgba(46, 204, 113, 0.2)',
            border: `1px solid ${combat.active ? '#e74c3c' : '#2ecc71'}`,
            color: combat.active ? '#ff6b6b' : '#2ecc71',
            whiteSpace: 'nowrap',
          }}
        >
          <span>{combat.active ? '⚔️' : '🕊️'}</span>
          <span>{combat.active ? `Round ${combat.round}` : 'Exploration'}</span>
        </div>

        {combat.active && livingHostiles.length > 0 && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '3px 7px',
              borderRadius: '4px',
              fontSize: '10px',
              fontWeight: 'bold',
              letterSpacing: '0.3px',
              background: encRating.bgGradient,
              border: `1px solid ${encRating.borderColor}`,
              color: encRating.color,
              boxShadow: `0 0 8px ${encRating.borderColor}30`,
              cursor: 'help',
              whiteSpace: 'nowrap',
            }}
            title={`Encounter Difficulty: ${encRating.difficultyLabel} (${encRating.encounterCr})\n• Adjusted XP: ${encRating.adjustedXp} XP (${encRating.multiplier}× Multiplier for ${livingHostiles.length} foes)\n• Victory XP: +${encRating.rawXp} XP\n• ${encRating.description}`}
          >
            <span>{encRating.difficulty === 'deadly' ? '💀' : encRating.difficulty === 'hard' ? '⚠️' : '⚔️'}</span>
            <span>{encRating.difficultyLabel.toUpperCase()}</span>
            <span style={{ opacity: 0.5 }}>•</span>
            <span style={{ fontSize: '9.5px', color: '#fff', opacity: 0.9 }}>{encRating.encounterCr}</span>
          </div>
        )}

        {combat.active && (
          <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}>
            <span>Turn:</span>
            <span
              style={{
                color: activeEntity?.faction === 'party' ? '#38bdf8' : '#f87171',
                fontWeight: 'bold',
                maxWidth: '120px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={activeEntity?.name}
            >
              {activeEntity ? `${activeEntity.name}` : 'Acting'}
            </span>
            {isPartyActive ? (
              <span
                style={{
                  fontSize: '9.5px',
                  background: isSharedTurn ? 'rgba(168, 85, 247, 0.25)' : 'rgba(56, 189, 248, 0.2)',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  border: `1px solid ${isSharedTurn ? '#c084fc' : '#38bdf8'}`,
                  color: isSharedTurn ? '#e9d5ff' : '#7dd3fc',
                  fontWeight: 'bold',
                  whiteSpace: 'nowrap',
                }}
                title={isSharedTurn ? 'Shared Initiative: Click any allied portrait to switch acting hero!' : 'Active Hero Turn'}
              >
                {isSharedTurn ? '★ SHARED' : '★ YOUR TURN'}
              </span>
            ) : (
              <span style={{ fontSize: '9.5px', background: 'rgba(239, 68, 68, 0.2)', padding: '2px 5px', borderRadius: '4px', border: '1px solid #ef4444', color: '#fca5a5', fontStyle: 'italic', whiteSpace: 'nowrap' }}>
                ⏳ FOE ACTING
              </span>
            )}
          </div>
        )}
      </div>

      {/* Center: Portraits Queue strictly ordered by Initiative */}
      <div
        className="initiative-portraits-queue"
        style={{
          display: 'flex',
          gap: '8px',
          alignItems: 'center',
          overflowX: 'auto',
          overflowY: 'hidden',
          padding: '4px 6px',
          minWidth: 0,
          flex: '1 1 auto',
          height: '100%',
          boxSizing: 'border-box',
          justifyContent: (combat.active ? combat.order.length : partyIds.length) > 5 ? 'flex-start' : 'center',
        }}
      >
        {combat.active ? (
          combat.order.map((id, idx) => {
            const e = entities[id]
            if (!e) return null
            const isInBlock = activeBlock.includes(id)
            const isSelected = (selectedEntityId === id) || (!selectedEntityId && idx === combat.turnIndex)
            const isStrictActive = idx === combat.turnIndex
            const isDead = e.hp <= 0
            const isEnemy = e.faction === 'enemy'
            const res = combat.combatantResources?.[id]
            const isTurnEnded = !!res?.turnEnded

            const isBoss = !!e.isBoss
            const borderColor = isDead
              ? '#475569'
              : isSelected
              ? '#f1c40f'
              : isBoss
              ? '#f59e0b'
              : isInBlock
              ? '#38bdf8'
              : isEnemy
              ? '#e74c3c'
              : '#334155'

            const scale = isSelected ? 'scale(1.12)' : isBoss ? 'scale(1.08)' : isInBlock ? 'scale(1.05)' : 'none'
            const shadow = isSelected
              ? '0 0 14px rgba(241, 196, 15, 0.9)'
              : isBoss
              ? '0 0 16px rgba(245, 158, 11, 0.85), 0 0 8px rgba(239, 68, 68, 0.7)'
              : isInBlock
              ? '0 0 10px rgba(56, 189, 248, 0.7)'
              : 'none'

            return (
              <div
                key={id}
                onClick={() => {
                  soundFX.playClick()
                  onSelectEntity(id)
                }}
                className={`portrait-slot ${isStrictActive ? 'active' : ''} ${isEnemy ? 'enemy' : ''}`}
                style={{
                  position: 'relative',
                  opacity: isDead ? 0.35 : isTurnEnded ? 0.65 : 1,
                  borderColor,
                  borderWidth: isSelected || isBoss || isInBlock ? '2.5px' : '1.5px',
                  transform: scale,
                  boxShadow: shadow,
                  transition: 'all 0.2s ease',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                title={`${idx + 1}. ${e.name} ${isBoss ? `(BOSS: ${e.bossTitle || 'Story Boss'})` : `(${e.faction})`} - HP: ${e.hp}/${e.maxHp} ${isInBlock ? '(Shared Turn - Click to act)' : ''} ${isTurnEnded ? '(Turn Complete)' : ''} ${isDead ? '(Defeated)' : ''}`}
              >
                {/* Initiative Step Badge */}
                <div
                  style={{
                    position: 'absolute',
                    top: '-4px',
                    left: '-4px',
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    background: isTurnEnded ? '#15803d' : isSelected ? '#f1c40f' : isBoss ? '#b45309' : isInBlock ? '#0284c7' : isEnemy ? '#7f1d1d' : '#1e3a8a',
                    color: isTurnEnded ? '#fff' : isSelected ? '#000' : '#fff',
                    fontSize: isTurnEnded ? '10px' : '9px',
                    fontWeight: 'bold',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '1px solid #fff',
                    zIndex: 6,
                    pointerEvents: 'none',
                  }}
                >
                  {isTurnEnded && !isDead ? '✓' : idx + 1}
                </div>

                {/* Boss Crown Badge */}
                {isBoss && !isDead && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '-6px',
                      right: '-4px',
                      fontSize: '11px',
                      lineHeight: 1,
                      zIndex: 7,
                      filter: 'drop-shadow(0 0 4px #f59e0b)',
                      pointerEvents: 'none',
                    }}
                    title="Legendary Story Boss"
                  >
                    👑
                  </div>
                )}

                <CharacterFacePortrait entity={e} size={38} isDead={isDead} />

                <div className="portrait-hp-pill" style={{ zIndex: 5, color: e.hp <= 0 ? '#94a3b8' : isBoss ? '#f59e0b' : e.hp <= 5 ? '#e74c3c' : '#2ecc71', fontWeight: isBoss ? 'bold' : 'normal', fontSize: '9px', padding: '1px 4px' }}>
                  {isBoss && '👑 '}{e.hp <= 0 ? '0' : e.hp}
                </div>
              </div>
            )
          })
        ) : (
          partyIds.map((id) => {
            const e = entities[id]
            if (!e) return null
            const isSelected = (selectedEntityId === id) || (!selectedEntityId && id === partyIds[0])
            return (
              <div
                key={id}
                onClick={() => {
                  soundFX.playClick()
                  onSelectEntity(id)
                }}
                className="portrait-slot"
                style={{
                  borderColor: isSelected ? '#f1c40f' : '#3498db',
                  borderWidth: isSelected ? '2.5px' : '1.5px',
                  boxShadow: isSelected ? '0 0 10px rgba(241, 196, 15, 0.7)' : 'none',
                  transform: isSelected ? 'scale(1.08)' : 'none',
                  cursor: 'pointer',
                  position: 'relative',
                  transition: 'all 0.2s ease',
                  flexShrink: 0,
                }}
                title={`${e.name} (Party) - HP: ${e.hp}/${e.maxHp} ${isSelected ? '(Controlled Hero)' : '(Click to control)'}`}
              >
                <CharacterFacePortrait entity={e} size={38} isDead={e.hp <= 0} />
                <div className="portrait-hp-pill" style={{ zIndex: 5, color: e.hp <= 5 ? '#e74c3c' : '#2ecc71', fontSize: '9px', padding: '1px 4px' }}>
                  {e.hp}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Right Controls: Turn Actions / Mode Toggle */}
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0, whiteSpace: 'nowrap' }}>
        {combat.active ? (
          <>
            {isPartyActive && !isProcessing ? (
              <>
                {onFleeCombat && (
                  <button
                    onClick={() => {
                      soundFX.playClick()
                      onFleeCombat()
                    }}
                    className="fantasy-button"
                    style={{
                      padding: '5px 10px',
                      fontSize: '11px',
                      fontWeight: 'bold',
                      borderColor: 'rgba(239, 68, 68, 0.6)',
                      color: '#fca5a5',
                      background: 'rgba(220, 38, 38, 0.15)',
                      whiteSpace: 'nowrap',
                    }}
                    title="Attempt a tactical retreat to escape from combat (Costs 1 Action • Agility Escape Check)"
                  >
                    🏃 Flee (1 Act)
                  </button>
                )}
                <button
                  onClick={() => {
                    soundFX.playTurnStart()
                    onEndTurn()
                  }}
                  className="fantasy-button"
                  style={{
                    padding: '5px 12px',
                    fontSize: '11.5px',
                    fontWeight: 'bold',
                    background: 'linear-gradient(180deg, #c0392b 0%, #7f1d1d 100%)',
                    boxShadow: '0 0 10px rgba(192, 57, 43, 0.6)',
                    whiteSpace: 'nowrap',
                  }}
                  title="End current character's turn and pass to next combatant in initiative (Shortcut: Space)"
                >
                  End Turn ⏭️ <span style={{ fontSize: '9.5px', opacity: 0.8 }}>[Space]</span>
                </button>
              </>
            ) : (
              <div style={{ fontSize: '11px', color: '#f87171', fontStyle: 'italic', padding: '5px 8px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span>⏳</span>
                <span>Foe Acting...</span>
              </div>
            )}

            {enemiesRemaining > 0 ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 8px',
                  borderRadius: '4px',
                  fontSize: '10.5px',
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#fca5a5',
                  fontWeight: 600,
                  cursor: 'help',
                  whiteSpace: 'nowrap',
                }}
                title={`Initiative Active: ${enemiesRemaining} hostile foes remain. Defeat all foes or use Flee Combat to retreat.`}
              >
                <span>⚔️</span>
                <span>{enemiesRemaining} {enemiesRemaining === 1 ? 'Foe' : 'Foes'}</span>
              </div>
            ) : (
              <button
                onClick={onToggleTurnBasedMode}
                className="fantasy-button"
                style={{ padding: '5px 10px', fontSize: '11px', borderColor: '#2ecc71', color: '#86efac', whiteSpace: 'nowrap' }}
                title="Return to real-time free exploration"
              >
                Exit Combat 🕊️
              </button>
            )}
          </>
        ) : (
          <button
            onClick={() => {
              soundFX.playClick()
              onToggleTurnBasedMode()
            }}
            className="fantasy-button gold-glow"
            style={{
              padding: '5px 10px',
              fontSize: '11px',
              fontWeight: 'bold',
              whiteSpace: 'nowrap',
            }}
            title="Toggle Turn-Based Initiative Mode (Shortcut: Space)"
          >
            ⚔️ Turn-Based <span style={{ fontSize: '9.5px', opacity: 0.8 }}>[Space]</span>
          </button>
        )}
      </div>
    </div>
  )
}

