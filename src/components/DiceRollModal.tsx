import React, { useState, useEffect } from 'react'
import type { RollRecord } from '../../shared/types'
import { soundFX } from '../audio/SoundFX'

interface DiceRollModalProps {
  roll: RollRecord
  inspirationCount?: number
  onUseInspiration?: (rerolled: RollRecord) => void
  onDismiss: (finalRoll?: RollRecord) => void
}

export const DiceRollModal: React.FC<DiceRollModalProps> = ({
  roll,
  inspirationCount = 0,
  onUseInspiration,
  onDismiss,
}) => {
  const [activeRoll, setActiveRoll] = useState<RollRecord>(roll)
  const [displayValue, setDisplayValue] = useState<number>(1)
  const [isRolling, setIsRolling] = useState(true)
  const [usedInspiration, setUsedInspiration] = useState(false)

  useEffect(() => {
    setActiveRoll(roll)
    setUsedInspiration(false)
  }, [roll])

  const finalDie = activeRoll.dice[0] || Math.max(1, activeRoll.total - activeRoll.modifier)
  const isCrit = activeRoll.critical || finalDie === 20
  const isFail = finalDie === 1 || (activeRoll.dc !== undefined && activeRoll.total < activeRoll.dc)

  useEffect(() => {
    setIsRolling(true)
    soundFX.playDiceRoll()
    let frame = 0
    const interval = setInterval(() => {
      frame++
      setDisplayValue(Math.floor(Math.random() * 20) + 1)
      if (frame > 14) {
        clearInterval(interval)
        setDisplayValue(finalDie)
        setIsRolling(false)
        if (isCrit) soundFX.playCriticalHit()
      }
    }, 55)

    return () => clearInterval(interval)
  }, [activeRoll])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isRolling) return
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        onDismiss(activeRoll)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isRolling, activeRoll, onDismiss])

  const handleSpendInspiration = () => {
    if (isRolling || inspirationCount <= 0 || !onUseInspiration) return
    const d1 = Math.floor(Math.random() * 20) + 1
    const d2 = Math.floor(Math.random() * 20) + 1
    const bestDie = Math.max(d1, d2)
    const newTotal = bestDie + activeRoll.modifier
    const newCrit = bestDie === 20
    const newSuccess = newCrit || (bestDie !== 1 && (activeRoll.dc !== undefined ? newTotal >= activeRoll.dc : true))
    const rerolled: RollRecord = {
      ...activeRoll,
      label: activeRoll.label.includes('[Inspired]') ? activeRoll.label : `${activeRoll.label} [Inspired]`,
      dice: [bestDie],
      total: newTotal,
      critical: newCrit,
      success: newSuccess,
    }
    setUsedInspiration(true)
    setActiveRoll(rerolled)
    onUseInspiration(rerolled)
  }

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      width: '100vw',
      height: '100vh',
      background: 'rgba(0, 0, 0, 0.72)',
      backdropFilter: 'blur(5px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 350,
    }}>
      <div className="fantasy-panel" style={{
        padding: '32px 48px',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '16px',
        maxWidth: '440px',
        boxShadow: isCrit ? '0 0 45px rgba(241, 196, 15, 0.6)' : '0 8px 32px rgba(0,0,0,0.8)',
      }}>
        {/* Label */}
        <div style={{ fontFamily: 'var(--font-title)', fontSize: '13px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '2px' }}>
          {activeRoll.actorName} • {activeRoll.kind.toUpperCase()}
        </div>
        <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#fff' }}>
          {activeRoll.label}
        </div>

        {/* Big Animated d20 Polyhedron */}
        <div style={{
          width: '120px',
          height: '120px',
          borderRadius: '24px',
          background: isRolling
            ? 'radial-gradient(circle, #34495e 0%, #1a252f 100%)'
            : isCrit
            ? 'radial-gradient(circle, #f39c12 0%, #b7791f 100%)'
            : isFail
            ? 'radial-gradient(circle, #c0392b 0%, #7f1d1d 100%)'
            : 'radial-gradient(circle, #2980b9 0%, #1a365d 100%)',
          border: `3px solid ${isCrit ? '#f1c40f' : 'var(--border-gold)'}`,
          boxShadow: isCrit ? '0 0 25px #f1c40f' : '0 4px 16px rgba(0,0,0,0.6)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '44px',
          fontFamily: 'var(--font-title)',
          fontWeight: 900,
          color: '#fff',
          transform: isRolling ? 'rotate(15deg) scale(1.05)' : 'none',
          transition: 'transform 0.1s ease',
        }}>
          {displayValue}
        </div>

        {/* Calculation breakdown */}
        {!isRolling && (
          <div style={{ fontSize: '14px', color: '#cbd5e1' }}>
            Die: <strong>{displayValue}</strong> + Modifier: <strong>{activeRoll.modifier >= 0 ? `+${activeRoll.modifier}` : activeRoll.modifier}</strong> ={' '}
            <strong style={{ fontSize: '18px', color: isCrit ? '#f1c40f' : '#fff' }}>{activeRoll.total}</strong>
            {activeRoll.dc !== undefined && (
              <span style={{ color: 'var(--text-muted)', marginLeft: '8px' }}>
                (DC {activeRoll.dc})
              </span>
            )}
          </div>
        )}

        {/* Success / Failure Banner */}
        {!isRolling && (
          <div style={{
            fontSize: '18px',
            fontFamily: 'var(--font-title)',
            fontWeight: 'bold',
            letterSpacing: '2px',
            color: isCrit ? '#f1c40f' : isFail ? '#e74c3c' : '#2ecc71',
            textShadow: '0 2px 10px rgba(0,0,0,0.8)',
          }}>
            {isCrit ? '⭐ CRITICAL SUCCESS! ⭐' : isFail ? '❌ FAILURE' : '✔️ SUCCESS'}
          </div>
        )}

        {usedInspiration && !isRolling && (
          <div style={{ fontSize: '11.5px', color: '#fbbf24', fontWeight: 'bold' }}>
            ✨ Fate altered by Heroic Inspiration!
          </div>
        )}

        {/* Action Buttons: Heroic Inspiration Reroll & Dismiss */}
        {!isRolling && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center', marginTop: '4px' }}>
            {inspirationCount > 0 && onUseInspiration && !isCrit && (
              <button
                type="button"
                onClick={handleSpendInspiration}
                className="fantasy-button gold-glow"
                style={{
                  padding: '8px 18px',
                  fontSize: '12px',
                  fontWeight: 'bold',
                  background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.35) 0%, rgba(245, 158, 11, 0.65) 100%)',
                  borderColor: '#fbbf24',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
                title="Spend 1 Heroic Inspiration to reroll the d20 with advantage!"
              >
                <span>✨</span>
                <span>Spend Heroic Inspiration to Reroll ({inspirationCount} Left)</span>
              </button>
            )}
            <button onClick={() => onDismiss(activeRoll)} className="fantasy-button primary" style={{ padding: '8px 24px' }}>
              Continue ➔
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

