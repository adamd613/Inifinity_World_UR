import React from 'react'
import type { TacticalHitPreview } from '../../shared/rules'

export interface TacticalHoverData {
  targetName: string
  abilityName: string
  abilityIcon: string
  preview: TacticalHitPreview
  screenX?: number
  screenY?: number
  extraTag?: string
}

interface TacticalHoverHudProps {
  data: TacticalHoverData | null
}

export const TacticalHoverHud: React.FC<TacticalHoverHudProps> = ({ data }) => {
  if (!data) return null
  const { targetName, abilityName, abilityIcon, preview, screenX, screenY, extraTag } = data
  const pct = preview.hitChancePct
  const pctColor =
    preview.blocked || !preview.inRange
      ? '#f87171'
      : pct >= 75
        ? '#34d399'
        : pct >= 50
          ? '#fbbf24'
          : '#fb7185'

  const useCursorPos = typeof screenX === 'number' && typeof screenY === 'number' && screenX > 0 && screenY > 0
  const left = useCursorPos ? Math.max(120, Math.min((typeof window !== 'undefined' ? window.innerWidth : 1280) - 160, screenX)) : undefined
  const top = useCursorPos ? Math.max(58, screenY - 72) : undefined

  return (
    <div
      style={{
        position: 'fixed',
        left: useCursorPos ? `${left}px` : '50%',
        top: useCursorPos ? `${top}px` : '68px',
        transform: 'translateX(-50%)',
        zIndex: 260,
        pointerEvents: 'none',
        background: 'rgba(9, 12, 20, 0.94)',
        border: `1.5px solid ${preview.blocked ? '#ef4444' : 'rgba(212, 175, 55, 0.72)'}`,
        borderRadius: '10px',
        padding: '7px 12px',
        boxShadow: '0 10px 28px rgba(0,0,0,0.85)',
        backdropFilter: 'blur(10px)',
        minWidth: '210px',
        maxWidth: '330px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {abilityIcon} {abilityName} → <span style={{ color: '#f8fafc' }}>{targetName}</span>
          </div>
          <div style={{ fontSize: '10px', color: '#cbd5e1', marginTop: '1px' }}>
            {preview.blocked
              ? preview.blockedReason || 'Blocked by Terrain'
              : !preview.inRange
                ? 'Target out of range'
                : `${preview.mode === 'save' ? 'Save Fail' : preview.mode === 'heal' ? 'Heal' : 'Damage'}: ${preview.estimatedDamage}`}
          </div>
        </div>
        <div
          style={{
            fontSize: '18px',
            fontWeight: 900,
            color: pctColor,
            fontFamily: 'var(--font-title)',
            textShadow: '0 1px 8px rgba(0,0,0,0.75)',
            whiteSpace: 'nowrap',
          }}
        >
          {preview.blocked ? 'BLOCKED' : !preview.inRange ? 'FAR' : `${pct}%`}
        </div>
      </div>

      {(preview.tags.length > 0 || extraTag) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '5px' }}>
          {extraTag && (
            <span style={{ fontSize: '9.5px', padding: '1px 6px', borderRadius: '4px', background: 'rgba(239,68,68,0.24)', color: '#fecaca', fontWeight: 700 }}>
              {extraTag}
            </span>
          )}
          {preview.tags.map((tag, i) => (
            <span
              key={i}
              style={{
                fontSize: '9.5px',
                padding: '1px 6px',
                borderRadius: '4px',
                background:
                  tag.includes('High Ground') || tag.includes('Advantage')
                    ? 'rgba(16, 185, 129, 0.22)'
                    : tag.includes('Disadvantage') || tag.includes('Blocked') || tag.includes('Cover')
                      ? 'rgba(239, 68, 68, 0.2)'
                      : 'rgba(148, 163, 184, 0.16)',
                color:
                  tag.includes('High Ground') || tag.includes('Advantage')
                    ? '#6ee7b7'
                    : tag.includes('Disadvantage') || tag.includes('Blocked') || tag.includes('Cover')
                      ? '#fca5a5'
                      : '#e2e8f0',
                fontWeight: 600,
              }}
            >
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
