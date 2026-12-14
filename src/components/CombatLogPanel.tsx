import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { LogEntry, SceneBlueprint } from '../../shared/types'
import { isLogForScene } from '../../shared/state'
import { soundFX } from '../audio/SoundFX'

export function isCombatLogEntry(entry: LogEntry): boolean {
  if (entry.kind === 'combat' || entry.isCombat) return true
  if (entry.kind === 'roll') {
    const t = entry.text || ''
    return /^(attack|damage|save|opportunity|initiative|hit|miss|crit)/i.test(t.trim())
  }
  return false
}

interface CombatLogPanelProps {
  logs: LogEntry[]
  scene: SceneBlueprint | null
  isOpen: boolean
  onToggle: () => void
  combatRound?: number
  isCombatActive?: boolean
}

type CombatFilterMode = 'all' | 'damage' | 'status'

function classifyEntry(text: string): {
  accent: string
  bg: string
  badge: string
  category: 'crit' | 'miss' | 'heal' | 'status' | 'damage' | 'info'
} {
  const lower = text.toLowerCase()
  if (lower.includes('crit')) {
    return { accent: '#fbbf24', bg: 'rgba(251, 191, 36, 0.12)', badge: 'CRIT', category: 'crit' }
  }
  if (lower.includes('miss') || lower.includes('saved') || lower.includes('resists')) {
    return { accent: '#94a3b8', bg: 'rgba(148, 163, 184, 0.08)', badge: lower.includes('miss') ? 'MISS' : 'SAVE', category: 'miss' }
  }
  if (lower.includes('heal') || lower.includes('restor') || lower.includes('temp hp') || /\+\d+\s*hp/.test(lower)) {
    return { accent: '#34d399', bg: 'rgba(16, 185, 129, 0.11)', badge: 'HEAL', category: 'heal' }
  }
  if (
    lower.includes('stunned') ||
    lower.includes('prone') ||
    lower.includes('blinded') ||
    lower.includes('burning') ||
    lower.includes('blessed') ||
    lower.includes('hasted') ||
    lower.includes('slowed') ||
    lower.includes('hidden') ||
    lower.includes('marked') ||
    lower.includes('hex') ||
    lower.includes('ward') ||
    lower.includes('rage') ||
    lower.includes('braced') ||
    lower.includes('sanctified')
  ) {
    return { accent: '#c084fc', bg: 'rgba(192, 132, 252, 0.10)', badge: 'EFFECT', category: 'status' }
  }
  if (/\d+\s*(dmg|damage)/.test(lower) || lower.includes('hit') || lower.includes('strike') || lower.includes('slash')) {
    return { accent: '#f87171', bg: 'rgba(239, 68, 68, 0.10)', badge: 'HIT', category: 'damage' }
  }
  return { accent: '#38bdf8', bg: 'rgba(56, 189, 248, 0.08)', badge: 'TURN', category: 'info' }
}

export const CombatLogPanel: React.FC<CombatLogPanelProps> = ({
  logs,
  scene,
  isOpen,
  onToggle,
  combatRound = 1,
  isCombatActive = false,
}) => {
  const [scope, setScope] = useState<'zone' | 'all'>('zone')
  const [filterMode, setFilterMode] = useState<CombatFilterMode>('all')
  const [expandedRollId, setExpandedRollId] = useState<string | null>(null)
  const feedRef = useRef<HTMLDivElement>(null)

  const combatLogs = useMemo(() => logs.filter(isCombatLogEntry), [logs])

  const scopedLogs = useMemo(() => {
    if (scope === 'all' || !scene) return combatLogs
    const matched = combatLogs.filter((l) => isLogForScene(l, scene))
    return matched.length > 0 ? matched : combatLogs.filter((l) => !l.sceneId)
  }, [combatLogs, scene, scope])

  const visibleLogs = useMemo(() => {
    if (filterMode === 'all') return scopedLogs
    return scopedLogs.filter((l) => {
      const cat = classifyEntry(l.text).category
      if (filterMode === 'damage') return cat === 'crit' || cat === 'damage' || cat === 'miss' || cat === 'heal'
      return cat === 'status' || cat === 'info'
    })
  }, [scopedLogs, filterMode])

  useEffect(() => {
    if (isOpen && feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight
    }
  }, [visibleLogs.length, isOpen])

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => {
          soundFX.playClick()
          onToggle()
        }}
        className="fantasy-panel"
        style={{
          position: 'absolute',
          left: '16px',
          bottom: '154px',
          zIndex: 42,
          padding: '7px 12px',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '7px',
          background: 'rgba(15, 18, 28, 0.94)',
          border: isCombatActive ? '1.5px solid #ef4444' : '1px solid rgba(148, 163, 184, 0.45)',
          borderRadius: '7px',
          boxShadow: isCombatActive ? '0 0 14px rgba(239, 68, 68, 0.3)' : '0 4px 12px rgba(0, 0, 0, 0.6)',
          color: '#f8fafc',
        }}
        title="Open tactical Combat Log"
      >
        <span style={{ fontSize: '13px' }}>⚔️</span>
        <span style={{ fontSize: '11px', fontWeight: 700, color: isCombatActive ? '#fca5a5' : '#e2e8f0' }}>
          Combat Log
        </span>
        <span
          style={{
            fontSize: '9.5px',
            fontWeight: 700,
            padding: '1px 5px',
            borderRadius: '4px',
            background: isCombatActive ? 'rgba(239, 68, 68, 0.25)' : 'rgba(148, 163, 184, 0.2)',
            color: isCombatActive ? '#fca5a5' : '#cbd5e1',
          }}
        >
          {scopedLogs.length}
        </span>
      </button>
    )
  }

  return (
    <div
      className="fantasy-panel"
      style={{
        position: 'absolute',
        left: '16px',
        bottom: '154px',
        width: 'min(360px, 32vw)',
        maxHeight: 'min(350px, calc(100vh - 340px))',
        zIndex: 42,
        display: 'flex',
        flexDirection: 'column',
        background: 'rgba(11, 14, 22, 0.94)',
        border: isCombatActive ? '1.5px solid rgba(239, 68, 68, 0.65)' : '1px solid var(--border-gold)',
        borderRadius: '8px',
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.72)',
        overflow: 'hidden',
        backdropFilter: 'blur(10px)',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '8px 10px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          background: 'rgba(18, 22, 34, 0.9)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '13px' }}>⚔️</span>
          <span style={{ fontFamily: 'var(--font-title)', fontSize: '12.5px', color: '#f8fafc', fontWeight: 700 }}>
            Combat Log
          </span>
          {isCombatActive && (
            <span
              style={{
                fontSize: '9.5px',
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: '4px',
                background: 'rgba(239, 68, 68, 0.22)',
                color: '#fca5a5',
                border: '1px solid rgba(239, 68, 68, 0.45)',
              }}
            >
              Rd {combatRound}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setScope((s) => (s === 'zone' ? 'all' : 'zone'))
            }}
            className="fantasy-button"
            style={{ fontSize: '9.5px', padding: '2px 6px' }}
            title={scope === 'zone' ? 'Showing combat log for current zone' : 'Showing all combat events'}
          >
            {scope === 'zone' ? `📍 ${scopedLogs.length}` : `📖 ${combatLogs.length}`}
          </button>
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              onToggle()
            }}
            className="fantasy-button"
            style={{ fontSize: '10px', padding: '2px 6px', color: '#94a3b8' }}
            title="Hide Combat Log"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div
        style={{
          padding: '5px 8px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
          display: 'flex',
          gap: '4px',
          background: 'rgba(15, 19, 30, 0.7)',
        }}
      >
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'damage', label: 'Attacks & Heals' },
            { id: 'status', label: 'Effects & Turns' },
          ] as { id: CombatFilterMode; label: string }[]
        ).map((tab) => {
          const active = filterMode === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                soundFX.playClick()
                setFilterMode(tab.id)
              }}
              style={{
                fontSize: '9.5px',
                padding: '2px 7px',
                borderRadius: '4px',
                border: `1px solid ${active ? 'rgba(212, 175, 55, 0.65)' : 'rgba(255,255,255,0.1)'}`,
                background: active ? 'rgba(212, 175, 55, 0.16)' : 'rgba(255,255,255,0.03)',
                color: active ? '#fbbf24' : '#94a3b8',
                cursor: 'pointer',
                fontWeight: active ? 700 : 500,
              }}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Log Feed */}
      <div
        ref={feedRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '6px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        {visibleLogs.length === 0 ? (
          <div style={{ fontSize: '11px', color: '#64748b', textAlign: 'center', padding: '18px 8px' }}>
            No combat events recorded yet. Attacks, saves, and tactical abilities will appear here.
          </div>
        ) : (
          visibleLogs.map((entry) => {
            const cls = classifyEntry(entry.text)
            const hasRoll = Boolean(entry.roll)
            const isExpanded = expandedRollId === entry.id
            return (
              <div
                key={entry.id}
                style={{
                  padding: '5px 7px',
                  borderRadius: '5px',
                  background: cls.bg,
                  borderLeft: `3px solid ${cls.accent}`,
                  fontSize: '11px',
                  lineHeight: 1.38,
                  color: '#e2e8f0',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '6px' }}>
                  <div style={{ flex: 1, wordBreak: 'break-word' }}>
                    <span
                      style={{
                        display: 'inline-block',
                        fontSize: '8.5px',
                        fontWeight: 800,
                        padding: '0px 4px',
                        borderRadius: '3px',
                        marginRight: '5px',
                        background: `${cls.accent}22`,
                        color: cls.accent,
                        border: `1px solid ${cls.accent}55`,
                        verticalAlign: 'middle',
                      }}
                    >
                      {cls.badge}
                    </span>
                    <span>{entry.text}</span>
                  </div>
                  {hasRoll && entry.roll && (
                    <button
                      type="button"
                      onClick={() => setExpandedRollId(isExpanded ? null : entry.id)}
                      style={{
                        flexShrink: 0,
                        fontSize: '9.5px',
                        fontWeight: 700,
                        padding: '1px 5px',
                        borderRadius: '4px',
                        background: 'rgba(15, 23, 42, 0.75)',
                        border: `1px solid ${cls.accent}66`,
                        color: cls.accent,
                        cursor: 'pointer',
                      }}
                      title="Click to inspect roll breakdown"
                    >
                      🎲 {entry.roll.total}
                    </button>
                  )}
                </div>

                {isExpanded && entry.roll && (
                  <div
                    style={{
                      marginTop: '4px',
                      paddingTop: '4px',
                      borderTop: '1px dashed rgba(255,255,255,0.12)',
                      fontSize: '10px',
                      color: '#cbd5e1',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px',
                    }}
                  >
                    <span>Dice: [{entry.roll.dice.join(', ')}]</span>
                    <span>Mod: {entry.roll.modifier >= 0 ? `+${entry.roll.modifier}` : entry.roll.modifier}</span>
                    {entry.roll.dc !== undefined && (
                      <span>
                        Target: {entry.roll.dc} ({entry.roll.success ? '✓ Pass' : '✗ Fail'})
                      </span>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
