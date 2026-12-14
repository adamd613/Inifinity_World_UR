import React from 'react'
import type { Interactable } from '../../shared/types'

export interface QuickInteractAction {
  id: 'loot' | 'lockpick' | 'disarm' | 'fire_ballista' | 'inspect' | 'ask_dm'
  label: string
  accent?: string
}

interface QuickInteractPopoverProps {
  interactable: Interactable | null
  screenX: number
  screenY: number
  isCombatActive: boolean
  onAction: (action: QuickInteractAction['id'], interactable: Interactable) => void
  onClose: () => void
}

export const QuickInteractPopover: React.FC<QuickInteractPopoverProps> = ({
  interactable,
  screenX,
  screenY,
  isCombatActive,
  onAction,
  onClose,
}) => {
  if (!interactable) return null

  const actions: QuickInteractAction[] = []
  const t = interactable.type
  const st = interactable.state

  if (t === 'chest' || t === 'corpse') {
    if (st === 'locked' && !interactable.puzzleId) {
      actions.push({ id: 'lockpick', label: '🗝️ Lockpick (Sleight of Hand DC 13)', accent: '#fbbf24' })
    } else if (st !== 'open' && st !== 'used') {
      actions.push({ id: 'loot', label: '💰 Take All Loot', accent: '#34d399' })
    }
  } else if (t === 'bear_trap' || t === 'tripwire' || t === 'arcane_mine') {
    if (st !== 'used' && !interactable.triggered) {
      actions.push({ id: 'disarm', label: `🖐️ Disarm Trap (DC ${interactable.trapDC ?? 12})`, accent: '#fbbf24' })
    }
  } else if (t === 'siege_ballista') {
    actions.push({ id: 'fire_ballista', label: `🏹 Fire Ballista (3d8${isCombatActive ? ' • 1 Act' : ''})`, accent: '#f97316' })
  } else {
    actions.push({ id: 'inspect', label: '👁️ Quick Inspect', accent: '#38bdf8' })
  }

  if (!isCombatActive) {
    actions.push({ id: 'ask_dm', label: '💬 Examine with DM', accent: '#cbd5e1' })
  }

  const maxW = typeof window !== 'undefined' ? window.innerWidth : 1280
  const maxH = typeof window !== 'undefined' ? window.innerHeight : 800
  const left = Math.max(130, Math.min(maxW - 140, screenX))
  const top = Math.max(70, Math.min(maxH - 190, screenY - 16))

  return (
    <div
      style={{
        position: 'fixed',
        left: `${left}px`,
        top: `${top}px`,
        transform: 'translate(-50%, -100%)',
        zIndex: 255,
        minWidth: '220px',
        maxWidth: '280px',
        background: 'rgba(11, 14, 23, 0.96)',
        border: '1.5px solid rgba(212, 175, 55, 0.72)',
        borderRadius: '8px',
        padding: '8px',
        boxShadow: '0 14px 36px rgba(0,0,0,0.88)',
        backdropFilter: 'blur(12px)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px' }}>
        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#fbbf24', fontFamily: 'var(--font-title)' }}>
          {interactable.name}
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '12px', padding: '0 3px' }}
        >
          ✕
        </button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
        {actions.map((act) => (
          <button
            key={act.id}
            type="button"
            onClick={() => onAction(act.id, interactable)}
            style={{
              textAlign: 'left',
              padding: '6px 9px',
              borderRadius: '5px',
              background: 'rgba(255,255,255,0.05)',
              border: `1px solid ${act.accent ? `${act.accent}66` : 'rgba(255,255,255,0.12)'}`,
              color: act.accent || '#f8fafc',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {act.label}
          </button>
        ))}
      </div>
    </div>
  )
}
