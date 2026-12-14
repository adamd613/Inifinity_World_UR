import React, { useState, useMemo, useEffect } from 'react'
import type { CampaignArc, FactionStanding, Quest, RecurringNpcMemory } from '../../shared/types'
import { soundFX } from '../audio/SoundFX'

interface QuestJournalModalProps {
  quests: Quest[]
  currentSceneName?: string
  campaignArc?: CampaignArc
  factions?: Record<string, FactionStanding>
  recurringNpcs?: Record<string, RecurringNpcMemory>
  onClose: () => void
  onAskAboutQuest?: (quest: Quest) => void
}

type QuestFilterTab = 'all' | 'active' | 'done' | 'failed' | 'chronicle'

export const QuestJournalModal: React.FC<QuestJournalModalProps> = ({
  quests = [],
  currentSceneName,
  campaignArc,
  factions,
  recurringNpcs,
  onClose,
  onAskAboutQuest,
}) => {
  const [activeTab, setActiveTab] = useState<QuestFilterTab>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedQuestTitle, setSelectedQuestTitle] = useState<string>('')

  // Play sound on mount
  useEffect(() => {
    soundFX.playClick()
  }, [])

  // Keyboard navigation & Esc to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        soundFX.playClick()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  // Count breakdowns
  const activeCount = useMemo(() => quests.filter((q) => q.status === 'active').length, [quests])
  const doneCount = useMemo(() => quests.filter((q) => q.status === 'done').length, [quests])
  const failedCount = useMemo(() => quests.filter((q) => q.status === 'failed').length, [quests])

  // Filtered & sorted quests
  const filteredQuests = useMemo(() => {
    let list = quests

    // Filter by tab
    if (activeTab === 'active') list = list.filter((q) => q.status === 'active')
    else if (activeTab === 'done') list = list.filter((q) => q.status === 'done')
    else if (activeTab === 'failed') list = list.filter((q) => q.status === 'failed')

    // Filter by search query
    if (searchQuery.trim()) {
      const qLower = searchQuery.trim().toLowerCase()
      list = list.filter((q) => {
        const titleMatch = (q.title || '').toLowerCase().includes(qLower)
        const noteMatch = (q.note || '').toLowerCase().includes(qLower)
        const descMatch = (q.description || '').toLowerCase().includes(qLower)
        const locMatch = (q.location || '').toLowerCase().includes(qLower)
        const resMatch = (q.result || '').toLowerCase().includes(qLower)
        const historyMatch = (q.history || []).some((h) => h.text.toLowerCase().includes(qLower))
        return titleMatch || noteMatch || descMatch || locMatch || resMatch || historyMatch
      })
    }

    // Sort order: Active first, then Done, then Failed; within status, recently updated first
    return [...list].sort((a, b) => {
      const statusWeight = { active: 0, done: 1, failed: 2 }
      const diff = statusWeight[a.status] - statusWeight[b.status]
      if (diff !== 0) return diff
      const timeA = a.updatedAt || a.completedAt || a.startedAt || 0
      const timeB = b.updatedAt || b.completedAt || b.startedAt || 0
      return timeB - timeA
    })
  }, [quests, activeTab, searchQuery])

  // Ensure an item is selected
  useEffect(() => {
    if (!selectedQuestTitle && filteredQuests.length > 0) {
      setSelectedQuestTitle(filteredQuests[0].title)
    } else if (selectedQuestTitle && !filteredQuests.some((q) => q.title === selectedQuestTitle)) {
      if (filteredQuests.length > 0) {
        setSelectedQuestTitle(filteredQuests[0].title)
      }
    }
  }, [filteredQuests, selectedQuestTitle])

  const selectedQuest = useMemo(() => {
    return quests.find((q) => q.title === selectedQuestTitle) || filteredQuests[0] || null
  }, [quests, selectedQuestTitle, filteredQuests])

  const getCategoryIcon = (category?: string, title?: string) => {
    const text = ((category || '') + ' ' + (title || '')).toLowerCase()
    if (text.includes('explore') || text.includes('dock') || text.includes('ruin') || text.includes('travel')) return '🧭'
    if (text.includes('slay') || text.includes('defeat') || text.includes('bounty') || text.includes('kill')) return '⚔️'
    if (text.includes('valve') || text.includes('steam') || text.includes('puzzle') || text.includes('craft')) return '⚙️'
    if (text.includes('artifact') || text.includes('tome') || text.includes('relic') || text.includes('magic')) return '✨'
    if (text.includes('companion') || text.includes('talk') || text.includes('speak')) return '🗣️'
    return '📜'
  }

  const getStatusChip = (status: 'active' | 'done' | 'failed') => {
    switch (status) {
      case 'active':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 'bold',
              background: 'rgba(16, 185, 129, 0.18)',
              color: '#34d399',
              border: '1px solid rgba(16, 185, 129, 0.45)',
              letterSpacing: '0.4px',
            }}
          >
            <span
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                background: '#34d399',
                display: 'inline-block',
                boxShadow: '0 0 6px #34d399',
                animation: 'pulse 1.8s infinite',
              }}
            />
            ACTIVE CONTRACT
          </span>
        )
      case 'done':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 'bold',
              background: 'rgba(245, 158, 11, 0.18)',
              color: '#fbbf24',
              border: '1px solid rgba(245, 158, 11, 0.45)',
              letterSpacing: '0.4px',
            }}
          >
            <span>🏆</span>
            COMPLETED
          </span>
        )
      case 'failed':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 'bold',
              background: 'rgba(239, 68, 68, 0.18)',
              color: '#f87171',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              letterSpacing: '0.4px',
            }}
          >
            <span>❌</span>
            FAILED
          </span>
        )
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(5, 7, 12, 0.86)',
        backdropFilter: 'blur(8px)',
        zIndex: 110,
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
          width: '960px',
          maxWidth: '96vw',
          height: '86vh',
          maxHeight: '760px',
          display: 'flex',
          flexDirection: 'column',
          background: 'linear-gradient(180deg, rgba(20, 24, 38, 0.98) 0%, rgba(12, 14, 22, 0.99) 100%)',
          border: '1.5px solid var(--border-gold)',
          borderRadius: '8px',
          boxShadow: '0 16px 50px rgba(0,0,0,0.85), 0 0 25px rgba(212, 175, 55, 0.22)',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 22px',
            borderBottom: '1px solid rgba(212, 175, 55, 0.28)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'linear-gradient(90deg, rgba(212, 175, 55, 0.12) 0%, rgba(20, 24, 38, 0.6) 100%)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '26px', filter: 'drop-shadow(0 0 8px rgba(251, 191, 36, 0.5))' }}>📜</span>
            <div>
              <h3
                className="gold-title"
                style={{
                  margin: 0,
                  fontSize: '19px',
                  letterSpacing: '0.8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <span>Quest Journal & Chronicles</span>
              </h3>
              <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '3px' }}>
                Track ongoing campaign contracts, discovered clues, and resolved adventures.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {/* Stat Badges */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <div
                style={{
                  fontSize: '11px',
                  padding: '3px 9px',
                  borderRadius: '4px',
                  background: 'rgba(16, 185, 129, 0.15)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  color: '#6ee7b7',
                  fontWeight: 600,
                }}
              >
                {activeCount} Active
              </div>
              <div
                style={{
                  fontSize: '11px',
                  padding: '3px 9px',
                  borderRadius: '4px',
                  background: 'rgba(245, 158, 11, 0.15)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  color: '#fcd34d',
                  fontWeight: 600,
                }}
              >
                {doneCount} Completed
              </div>
              {failedCount > 0 && (
                <div
                  style={{
                    fontSize: '11px',
                    padding: '3px 9px',
                    borderRadius: '4px',
                    background: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: '#fca5a5',
                    fontWeight: 600,
                  }}
                >
                  {failedCount} Failed
                </div>
              )}
            </div>

            <button
              onClick={() => {
                soundFX.playClick()
                onClose()
              }}
              className="fantasy-button"
              style={{ padding: '6px 12px', fontSize: '12.5px' }}
              title="Close Quest Journal (Esc)"
            >
              ✕ Close
            </button>
          </div>
        </div>

        {/* Toolbar: Category Filter Tabs & Search Bar */}
        <div
          style={{
            padding: '10px 22px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '14px',
            background: 'rgba(15, 18, 28, 0.95)',
            flexWrap: 'wrap',
          }}
        >
          {/* Tabs */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {(
              [
                { id: 'all', label: 'All Quests', count: quests.length, icon: '🌟' },
                { id: 'active', label: 'Active', count: activeCount, icon: '🧭' },
                { id: 'done', label: 'Completed', count: doneCount, icon: '🏆' },
                ...(failedCount > 0
                  ? [{ id: 'failed' as QuestFilterTab, label: 'Failed', count: failedCount, icon: '❌' }]
                  : []),
                {
                  id: 'chronicle' as QuestFilterTab,
                  label: 'World & Story',
                  count: (campaignArc?.worldConsequences?.length || 0) + Object.keys(factions || {}).length,
                  icon: '🌍',
                },
              ] as const
            ).map((tab) => {
              const isCurrent = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    soundFX.playClick()
                    setActiveTab(tab.id)
                  }}
                  style={{
                    padding: '6px 13px',
                    borderRadius: '5px',
                    fontSize: '12px',
                    fontWeight: isCurrent ? 'bold' : 'normal',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'all 0.15s ease',
                    background: isCurrent
                      ? 'linear-gradient(135deg, rgba(212, 175, 55, 0.25) 0%, rgba(180, 130, 20, 0.15) 100%)'
                      : 'rgba(255, 255, 255, 0.03)',
                    border: isCurrent ? '1.5px solid var(--border-gold)' : '1px solid rgba(255, 255, 255, 0.1)',
                    color: isCurrent ? 'var(--text-gold)' : '#94a3b8',
                    boxShadow: isCurrent ? '0 0 10px rgba(212, 175, 55, 0.25)' : 'none',
                  }}
                >
                  <span>{tab.icon}</span>
                  <span>{tab.label}</span>
                  <span
                    style={{
                      fontSize: '10.5px',
                      background: isCurrent ? 'rgba(251, 191, 36, 0.25)' : 'rgba(255, 255, 255, 0.08)',
                      padding: '1px 6px',
                      borderRadius: '10px',
                      color: isCurrent ? '#fbbf24' : '#cbd5e1',
                    }}
                  >
                    {tab.count}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Search Input */}
          <div style={{ position: 'relative', width: '280px' }}>
            <span
              style={{
                position: 'absolute',
                left: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                fontSize: '12px',
                color: '#64748b',
                pointerEvents: 'none',
              }}
            >
              🔍
            </span>
            <input
              type="text"
              placeholder="Search quests, objectives, clues..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '6px 28px 6px 30px',
                background: 'rgba(0, 0, 0, 0.4)',
                border: '1px solid rgba(212, 175, 55, 0.3)',
                borderRadius: '5px',
                color: '#f8fafc',
                fontSize: '12px',
                outline: 'none',
                fontFamily: 'var(--font-body)',
              }}
            />
            {searchQuery && (
              <button
                onClick={() => {
                  soundFX.playClick()
                  setSearchQuery('')
                }}
                style={{
                  position: 'absolute',
                  right: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  fontSize: '11px',
                }}
                title="Clear Search"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Main Content Body */}
        {activeTab === 'chronicle' ? (
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Spoiler-Safe Campaign Story Spine */}
            <div style={{ padding: '14px 18px', borderRadius: '8px', background: 'rgba(15, 23, 42, 0.72)', border: '1px solid rgba(212, 175, 55, 0.32)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#fbbf24' }}>
                  📖 {campaignArc?.title || 'Living Campaign Chronicle'}
                </div>
                <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 9px', borderRadius: '999px', background: 'rgba(212, 175, 55, 0.18)', color: '#fde68a', border: '1px solid rgba(212, 175, 55, 0.45)' }}>
                  ACT {campaignArc?.act === 3 ? 'III' : campaignArc?.act === 2 ? 'II' : 'I'}
                </span>
              </div>
              {campaignArc?.overarchingThreat && (
                <div style={{ fontSize: '12.5px', color: '#cbd5e1', lineHeight: 1.5, marginBottom: '10px' }}>
                  {campaignArc.overarchingThreat}
                </div>
              )}
              {/* Spoiler-safe: only display resolved or currently known consequences — never hidden 'upcoming' DM beats */}
              {(campaignArc?.beats || []).filter((b) => b.status === 'resolved').length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', letterSpacing: '0.5px' }}>RESOLVED CHAPTER MILESTONES</div>
                  {(campaignArc?.beats || []).filter((b) => b.status === 'resolved').map((b) => (
                    <div key={b.id} style={{ padding: '7px 10px', borderRadius: '5px', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', fontSize: '12px', color: '#d1fae5' }}>
                      <strong>✓ {b.title}</strong>{b.resolvedNote ? ` — ${b.resolvedNote}` : ''}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', letterSpacing: '0.5px', marginBottom: '6px' }}>WORLD CONSEQUENCES</div>
              {(campaignArc?.worldConsequences || []).length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', color: '#e2e8f0', lineHeight: 1.55, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {[...(campaignArc?.worldConsequences || [])].reverse().map((wc) => (
                    <li key={wc.id}>
                      {wc.sceneName ? <strong style={{ color: '#fbbf24' }}>[{wc.sceneName}] </strong> : null}
                      {wc.summary}
                    </li>
                  ))}
                </ul>
              ) : (
                <div style={{ fontSize: '12px', color: '#64748b', fontStyle: 'italic' }}>
                  Major choices, bargains, and realm-altering events will be recorded here as your adventure unfolds.
                </div>
              )}
            </div>

            {/* Faction Reputation Standings */}
            <div style={{ padding: '14px 18px', borderRadius: '8px', background: 'rgba(15, 23, 42, 0.72)', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#38bdf8', marginBottom: '10px' }}>🏛️ Faction Standings</div>
              {Object.values(factions || {}).length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
                  {Object.values(factions || {}).map((f) => {
                    const pct = Math.max(0, Math.min(100, ((f.reputation + 100) / 200) * 100))
                    const fColor = f.tier === 'Allied' ? '#34d399' : f.tier === 'Friendly' ? '#38bdf8' : f.tier === 'Hostile' ? '#ef4444' : f.tier === 'Unfriendly' ? '#f97316' : '#cbd5e1'
                    return (
                      <div key={f.id} style={{ padding: '10px 12px', borderRadius: '6px', background: 'rgba(8, 12, 22, 0.75)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '6px' }}>
                          <strong style={{ fontSize: '12.5px', color: '#f8fafc' }}>{f.name}</strong>
                          <span style={{ fontSize: '10.5px', fontWeight: 700, color: fColor }}>{f.tier} ({f.reputation >= 0 ? `+${f.reputation}` : f.reputation})</span>
                        </div>
                        <div style={{ height: '5px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden', marginBottom: '6px' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: fColor }} />
                        </div>
                        {f.notes.length > 0 && (
                          <div style={{ fontSize: '11px', color: '#94a3b8' }}>{f.notes[f.notes.length - 1]}</div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '12px', color: '#64748b', fontStyle: 'italic' }}>No realm factions encountered yet.</div>
              )}
            </div>

            {/* Recurring Contacts & Remembered NPCs */}
            <div style={{ padding: '14px 18px', borderRadius: '8px', background: 'rgba(15, 23, 42, 0.72)', border: '1px solid rgba(168, 85, 247, 0.25)' }}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#c084fc', marginBottom: '10px' }}>👤 Known Contacts & Figures</div>
              {Object.values(recurringNpcs || {}).length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
                  {Object.values(recurringNpcs || {}).map((npc) => (
                    <div key={npc.id} style={{ padding: '10px 12px', borderRadius: '6px', background: 'rgba(8, 12, 22, 0.75)', border: '1px solid rgba(255,255,255,0.08)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '6px' }}>
                        <strong style={{ fontSize: '12.5px', color: npc.alive ? '#f8fafc' : '#94a3b8', textDecoration: npc.alive ? 'none' : 'line-through' }}>
                          {npc.name}
                        </strong>
                        <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 7px', borderRadius: '999px', background: npc.alive ? 'rgba(168, 85, 247, 0.16)' : 'rgba(239, 68, 68, 0.18)', color: npc.alive ? '#d8b4fe' : '#fca5a5' }}>
                          {npc.alive ? npc.attitude.toUpperCase() : 'SLAIN'}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#94a3b8', marginBottom: '4px' }}>
                        {npc.role || 'Contact'}{npc.lastSeenScene ? ` • Last seen: ${npc.lastSeenScene}` : ''}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#cbd5e1', lineHeight: 1.4 }}>{npc.summary}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '12px', color: '#64748b', fontStyle: 'italic' }}>No recurring contacts recorded yet.</div>
              )}
            </div>
          </div>
        ) : (
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          {/* Left Column: Quest List */}
          <div
            style={{
              width: '340px',
              borderRight: '1px solid rgba(212, 175, 55, 0.2)',
              overflowY: 'auto',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              background: 'rgba(10, 13, 20, 0.85)',
            }}
          >
            {filteredQuests.length === 0 ? (
              <div
                style={{
                  padding: '36px 16px',
                  textAlign: 'center',
                  color: '#64748b',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <span style={{ fontSize: '32px', opacity: 0.5 }}>📭</span>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#94a3b8' }}>No Quests Found</div>
                <div style={{ fontSize: '11.5px', lineHeight: 1.4 }}>
                  {searchQuery
                    ? 'No adventures match your search filter.'
                    : activeTab === 'done'
                    ? 'No completed quests yet. Follow clues and achieve objectives!'
                    : 'No active quests in this category.'}
                </div>
              </div>
            ) : (
              filteredQuests.map((quest) => {
                const isSelected = quest.title === selectedQuest?.title
                const icon = getCategoryIcon(quest.category, quest.title)
                const milestoneCount = (quest.history?.length || 0) + (quest.note ? 1 : 0)

                return (
                  <div
                    key={quest.title}
                    onClick={() => {
                      soundFX.playClick()
                      setSelectedQuestTitle(quest.title)
                    }}
                    style={{
                      padding: '11px 13px',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      border: isSelected
                        ? '1.5px solid #fbbf24'
                        : '1px solid rgba(255, 255, 255, 0.08)',
                      background: isSelected
                        ? 'linear-gradient(135deg, rgba(42, 32, 58, 0.98) 0%, rgba(22, 26, 42, 0.98) 100%)'
                        : 'linear-gradient(135deg, rgba(20, 24, 36, 0.7) 0%, rgba(14, 17, 26, 0.7) 100%)',
                      boxShadow: isSelected
                        ? '0 0 14px rgba(251, 191, 36, 0.25), 0 4px 12px rgba(0,0,0,0.5)'
                        : '0 2px 6px rgba(0,0,0,0.3)',
                      transition: 'all 0.15s ease',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    {/* Top Row: Category icon + status */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span
                        style={{
                          fontSize: '11px',
                          color: isSelected ? '#fbbf24' : '#94a3b8',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '5px',
                          textTransform: 'uppercase',
                          letterSpacing: '0.5px',
                          fontWeight: 600,
                        }}
                      >
                        <span>{icon}</span>
                        <span>{quest.category || (quest.title.toLowerCase().startsWith('explore') ? 'Exploration' : 'Quest')}</span>
                      </span>

                      {getStatusChip(quest.status)}
                    </div>

                    {/* Quest Title */}
                    <div
                      style={{
                        fontFamily: 'var(--font-title)',
                        fontSize: '13.5px',
                        fontWeight: 700,
                        color: isSelected ? '#fff' : '#e2e8f0',
                        lineHeight: 1.3,
                      }}
                    >
                      {quest.title}
                    </div>

                    {/* Short Objective Snippet */}
                    <div
                      style={{
                        fontSize: '11.5px',
                        color: isSelected ? '#cbd5e1' : '#64748b',
                        lineHeight: 1.35,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {quest.status === 'done' && quest.result ? quest.result : quest.note}
                    </div>

                    {/* Footer Row: Location & Milestone Count */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '10.5px',
                        color: '#64748b',
                        marginTop: '2px',
                        paddingTop: '4px',
                        borderTop: '1px solid rgba(255, 255, 255, 0.05)',
                      }}
                    >
                      <span>📍 {quest.location || currentSceneName || 'Current Realm'}</span>
                      {milestoneCount > 1 && <span>📖 {milestoneCount} milestones</span>}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Right Column: Detailed Quest Dossier */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '24px 28px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
              background: 'linear-gradient(180deg, rgba(16, 20, 32, 0.95) 0%, rgba(10, 13, 22, 0.98) 100%)',
            }}
          >
            {selectedQuest ? (
              <>
                {/* Dossier Header Banner */}
                <div
                  style={{
                    padding: '18px 20px',
                    borderRadius: '8px',
                    background: 'linear-gradient(135deg, rgba(28, 22, 38, 0.8) 0%, rgba(18, 22, 34, 0.9) 100%)',
                    border: '1.5px solid rgba(212, 175, 55, 0.35)',
                    boxShadow: '0 4px 20px rgba(0, 0, 0, 0.5)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '28px' }}>
                        {getCategoryIcon(selectedQuest.category, selectedQuest.title)}
                      </span>
                      <div>
                        <h2
                          className="gold-title"
                          style={{
                            margin: 0,
                            fontSize: '20px',
                            lineHeight: 1.25,
                            letterSpacing: '0.6px',
                            color: 'var(--text-gold)',
                          }}
                        >
                          {selectedQuest.title}
                        </h2>
                        <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '4px', display: 'flex', gap: '10px' }}>
                          <span>📍 Location: <strong style={{ color: '#cbd5e1' }}>{selectedQuest.location || currentSceneName || 'Active Realm'}</strong></span>
                          <span>•</span>
                          <span>Category: <strong style={{ color: '#cbd5e1' }}>{selectedQuest.category || 'Campaign Quest'}</strong></span>
                        </div>
                      </div>
                    </div>

                    <div>{getStatusChip(selectedQuest.status)}</div>
                  </div>
                </div>

                {/* Primary Directive Card: Current Objective or Final Resolution */}
                <div
                  style={{
                    padding: '16px 20px',
                    borderRadius: '8px',
                    background:
                      selectedQuest.status === 'done'
                        ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.12) 0%, rgba(20, 24, 38, 0.85) 100%)'
                        : selectedQuest.status === 'failed'
                        ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.12) 0%, rgba(20, 24, 38, 0.85) 100%)'
                        : 'linear-gradient(135deg, rgba(16, 185, 129, 0.14) 0%, rgba(18, 24, 38, 0.85) 100%)',
                    border:
                      selectedQuest.status === 'done'
                        ? '1.5px solid rgba(245, 158, 11, 0.45)'
                        : selectedQuest.status === 'failed'
                        ? '1.5px solid rgba(239, 68, 68, 0.45)'
                        : '1.5px solid rgba(52, 211, 153, 0.45)',
                    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.4)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      letterSpacing: '0.8px',
                      textTransform: 'uppercase',
                      color:
                        selectedQuest.status === 'done'
                          ? '#fbbf24'
                          : selectedQuest.status === 'failed'
                          ? '#f87171'
                          : '#34d399',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <span>
                      {selectedQuest.status === 'done'
                        ? '🏆 QUEST RESOLUTION & OUTCOME'
                        : selectedQuest.status === 'failed'
                        ? '💀 FAILED OUTCOME & AFTERMATH'
                        : '🎯 CURRENT OBJECTIVE'}
                    </span>
                  </div>

                  <div
                    style={{
                      fontSize: '14px',
                      lineHeight: 1.5,
                      color: '#f8fafc',
                      fontWeight: 500,
                    }}
                  >
                    {selectedQuest.status === 'done' && selectedQuest.result
                      ? selectedQuest.result
                      : selectedQuest.note}
                  </div>
                </div>

                {/* Quest Description & Narrative Hook */}
                {selectedQuest.description && (
                  <div
                    style={{
                      padding: '14px 18px',
                      borderRadius: '6px',
                      background: 'rgba(255, 255, 255, 0.03)',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-gold)', letterSpacing: '0.6px' }}>
                      📖 STORY BACKGROUND & HOOK
                    </div>
                    <div style={{ fontSize: '12.5px', color: '#cbd5e1', lineHeight: 1.5 }}>
                      {selectedQuest.description}
                    </div>
                  </div>
                )}

                {/* Milestone Chronicle / Discovery Timeline */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 'bold',
                      color: 'var(--text-gold)',
                      letterSpacing: '0.6px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <span>🧭</span>
                    <span>DISCOVERY TIMELINE & MILESTONES</span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                      paddingLeft: '12px',
                      position: 'relative',
                    }}
                  >
                    {/* Vertical connecting line */}
                    <div
                      style={{
                        position: 'absolute',
                        left: '18px',
                        top: '12px',
                        bottom: '12px',
                        width: '2px',
                        background: 'linear-gradient(180deg, var(--border-gold) 0%, rgba(212, 175, 55, 0.2) 100%)',
                      }}
                    />

                    {/* Timeline items: earlier history first, then latest note */}
                    {(() => {
                      const historyEntries = selectedQuest.history || []
                      const allMilestones: Array<{ text: string; isLatest: boolean }> = [
                        ...historyEntries.map((h) => ({ text: h.text, isLatest: false })),
                        { text: selectedQuest.note, isLatest: true },
                      ]

                      return allMilestones.map((m, idx) => (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '14px',
                            position: 'relative',
                            zIndex: 1,
                          }}
                        >
                          {/* Node circle */}
                          <div
                            style={{
                              width: '14px',
                              height: '14px',
                              borderRadius: '50%',
                              background: m.isLatest
                                ? selectedQuest.status === 'done'
                                  ? '#fbbf24'
                                  : '#10b981'
                                : 'rgba(212, 175, 55, 0.4)',
                              border: m.isLatest ? '2px solid #fff' : '2px solid rgba(15, 18, 28, 0.9)',
                              boxShadow: m.isLatest ? '0 0 10px rgba(16, 185, 129, 0.7)' : 'none',
                              marginTop: '3px',
                              flexShrink: 0,
                            }}
                          />

                          {/* Milestone Box */}
                          <div
                            style={{
                              flex: 1,
                              padding: '10px 14px',
                              borderRadius: '6px',
                              background: m.isLatest
                                ? 'rgba(255, 255, 255, 0.06)'
                                : 'rgba(255, 255, 255, 0.02)',
                              border: m.isLatest
                                ? '1px solid rgba(212, 175, 55, 0.3)'
                                : '1px solid rgba(255, 255, 255, 0.05)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                            }}
                          >
                            <div style={{ fontSize: '10.5px', color: m.isLatest ? '#34d399' : '#94a3b8', fontWeight: 600 }}>
                              {m.isLatest ? '🌟 LATEST DISCOVERY' : `Milestone #${idx + 1}`}
                            </div>
                            <div style={{ fontSize: '12.5px', color: '#f1f5f9', lineHeight: 1.45 }}>
                              {m.text}
                            </div>
                          </div>
                        </div>
                      ))
                    })()}
                  </div>
                </div>

                {/* Campaign Rewards & Spoils */}
                <div
                  style={{
                    padding: '14px 18px',
                    borderRadius: '6px',
                    background: 'rgba(212, 175, 55, 0.05)',
                    border: '1px solid rgba(212, 175, 55, 0.25)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-gold)', letterSpacing: '0.6px' }}>
                    🎁 CAMPAIGN REWARDS & MILESTONE SPOILS
                  </div>
                  <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
                    <div
                      style={{
                        padding: '6px 12px',
                        borderRadius: '4px',
                        background: 'rgba(251, 191, 36, 0.12)',
                        border: '1px solid rgba(251, 191, 36, 0.3)',
                        fontSize: '12px',
                        color: '#fbbf24',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontWeight: 600,
                      }}
                    >
                      <span>⭐</span>
                      <span>Experience Points: <strong>+150 XP</strong></span>
                    </div>

                    <div
                      style={{
                        padding: '6px 12px',
                        borderRadius: '4px',
                        background: 'rgba(56, 189, 248, 0.12)',
                        border: '1px solid rgba(56, 189, 248, 0.3)',
                        fontSize: '12px',
                        color: '#38bdf8',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontWeight: 600,
                      }}
                    >
                      <span>✨</span>
                      <span>Heroic Inspiration: <strong>+1 d20 Reroll</strong></span>
                    </div>
                  </div>
                </div>

                {/* Interactive Action: Ask DM about this quest */}
                {onAskAboutQuest && selectedQuest.status === 'active' && (
                  <div
                    style={{
                      marginTop: 'auto',
                      paddingTop: '12px',
                      display: 'flex',
                      justifyContent: 'flex-end',
                      gap: '10px',
                    }}
                  >
                    <button
                      onClick={() => {
                        soundFX.playClick()
                        onAskAboutQuest(selectedQuest)
                        onClose()
                      }}
                      className="fantasy-button"
                      style={{
                        padding: '9px 18px',
                        fontSize: '13px',
                        background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.25) 0%, rgba(180, 120, 20, 0.3) 100%)',
                        borderColor: 'var(--border-gold)',
                        color: '#fbbf24',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        boxShadow: '0 0 12px rgba(212, 175, 55, 0.3)',
                      }}
                    >
                      <span>🗣️</span>
                      <span>Ask Dungeon Master about this Quest</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div
                style={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#64748b',
                  gap: '12px',
                }}
              >
                <span style={{ fontSize: '42px', opacity: 0.4 }}>📜</span>
                <div style={{ fontSize: '15px', color: '#94a3b8', fontWeight: 600 }}>Select a Quest</div>
                <div style={{ fontSize: '12px' }}>Choose any quest from the list on the left to inspect details.</div>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Footer Hint */}
        <div
          style={{
            padding: '8px 22px',
            borderTop: '1px solid rgba(255, 255, 255, 0.06)',
            fontSize: '11px',
            color: '#64748b',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'rgba(8, 10, 16, 0.95)',
          }}
        >
          <span>💡 Tip: Quests dynamically update as you speak with NPCs, discover environmental mechanisms, and examine curiosities.</span>
          <span style={{ color: '#475569' }}>Press <strong style={{ color: '#94a3b8' }}>[J]</strong> anytime in game to toggle Journal</span>
        </div>
      </div>
    </div>
  )
}
